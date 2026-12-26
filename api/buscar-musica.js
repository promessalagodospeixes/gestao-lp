import { sessaoConferida } from './_auth.js'

export default async function handler(req, res) {
  // Só para quem está logado: senão qualquer um na internet usaria o servidor
  // da igreja para fazer buscas (e gastaria a cota do plano).
  if (!(await sessaoConferida(req))) return res.status(401).json({ error: 'Sessão expirada. Entre de novo.' })

  const { artista = '', nome = '', busca, genius_q } = req.query

  // Modo autocomplete não usado mais (voltou para iTunes no frontend)
  if (busca) return res.status(200).json({ sugestoes: [] })

  const q = nome || genius_q || ''
  if (!q) return res.status(400).json({ error: 'Missing query' })

  // Busca letra, YouTube, cifra, bateria e BPM em paralelo
  const [lyrics, yt, cf, bat, bpm] = await Promise.all([
    buscarLetraCompleto(artista, q),
    buscarYouTube(`${artista} ${q}`.trim()),
    buscarCifraClub(artista, q),
    buscarBateria(artista, q),
    buscarBpm(artista, q),
  ])

  return res.status(200).json({ lyrics: lyrics || null, yt: yt || null, cf: cf || null, bat: bat || null, bpm: bpm || null })
}

// Sugestões do Vagalume — só aparecem músicas que TÊM letra
async function buscarSugestoes(q) {
  try {
    const enc = encodeURIComponent(q)
    // Busca na página de resultados do Vagalume
    const r = await fetch(`https://www.vagalume.com.br/search/index.php?q=${enc}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(6000)
    })
    const html = await r.text()
    // Extrai links de música: /artista/musica.html
    const matches = [...html.matchAll(/href="(\/[a-z0-9-]+\/[a-z0-9-]+\.html)"/g)]
    const vistos = new Set()
    const resultados = []
    for (const m of matches) {
      const path = m[1]
      if (vistos.has(path)) continue
      vistos.add(path)
      // Extrai artista e música do path: /aline-barros/autor-da-vida.html
      const partes = path.replace('.html','').split('/').filter(Boolean)
      if (partes.length < 2) continue
      const artistaSlug = partes[0]
      const musicaSlug = partes[1]
      const toLabel = (s) => s.replace(/-/g,' ').replace(/\b\w/g,c=>c.toUpperCase())
      resultados.push({ nome: toLabel(musicaSlug), artista: toLabel(artistaSlug), url: `https://www.vagalume.com.br${path}` })
      if (resultados.length >= 8) break
    }
    return resultados
  } catch { return [] }
}

// Decodifica entidades HTML: &amp; &#39; &#x27; &quot; &nbsp; etc.
function decodeHtml(str) {
  return str
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
}

// Remove sufixos que atrapalham a busca: (Ao Vivo), [Acústico], feat. X, etc.
function limparNome(nome) {
  return nome
    .replace(/\s*[\(\[][^\)\]]*[\)\]]/g, '') // remove parênteses/colchetes e conteúdo
    .replace(/\s*-\s*(ao vivo|acustico|acústico|playback|instrumental|remix|cover|live|versão.*)/gi, '')
    .replace(/\s*feat\.?.*/gi, '')
    .trim()
}

async function buscarLetraCompleto(artista, nome) {
  const nomeLimpo = limparNome(nome)
  // Se artista tem múltiplos (& ou ,), tenta cada um
  const artistas = artista
    ? [...new Set([artista, ...artista.split(/[&,]/).map(a => a.trim()).filter(a => a.length > 2)])]
    : ['']

  for (const art of artistas) {
    const [vag, ovh] = await Promise.all([
      buscarVagalume(art, nomeLimpo),
      buscarLetra(art, nomeLimpo),
    ])
    if (vag) return vag
    if (ovh) return ovh
    const letras = await buscarLetras(art, nomeLimpo)
    if (letras) return letras
  }
  // Tenta só com o nome (sem artista)
  const soNome = await buscarVagalume('', nomeLimpo) || await buscarLetra('', nomeLimpo)
  if (soNome) return soNome
  if (process.env.GENIUS_TOKEN) return await buscarGenius(`${artistas[0]} ${nomeLimpo}`.trim(), process.env.GENIUS_TOKEN)
  return null
}

// Vagalume — tenta API primeiro, depois raspa a página
async function buscarVagalume(artista, nome) {
  try {
    const q = encodeURIComponent(`${artista} ${nome}`.trim())
    const r = await fetch(`https://api.vagalume.com.br/search.php?apikey=guest&q=${q}`, {
      signal: AbortSignal.timeout(6000)
    })
    const d = await r.json()
    // Tenta letra direta da API
    const letra = d?.mus?.[0]?.text || d?.mus?.[0]?.lyrics
    if (letra && letra.length > 20) return letra.trim()
    // Fallback: raspa a página do Vagalume
    const songUrl = d?.mus?.[0]?.url
    if (songUrl) return await rasparVagalume(songUrl)
    // Tenta construir URL diretamente com slug
    // Apostrofos e aspas são REMOVIDOS (não viram hífen): Minh'alma → minhalma
    const slug = (s) => s.toLowerCase()
      .replace(/[''`]/g, '')           // remove apóstrofos antes de tudo
      .normalize('NFD').replace(/[̀-ͯ]/g, '') // remove acentos
      .replace(/[^a-z0-9]+/g, '-')    // não-alfanumérico → hífen
      .replace(/^-|-$/g, '')           // remove hífens das extremidades
    const urlDireta = `https://www.vagalume.com.br/${slug(artista)}/${slug(nome)}.html`
    return await rasparVagalume(urlDireta)
  } catch { return null }
}

async function rasparVagalume(url) {
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(7000)
    })
    if (!r.ok) return null
    const html = await r.text()
    const jsonMatch = html.match(/"lyrics"\s*:\s*"((?:[^"\\]|\\.)*)"/i) ||
                      html.match(/,l\s*:\s*"((?:[^"\\]|\\.)*)"/i) ||
                      html.match(/track_text['"]\s*:\s*['"]([^'"]{20,})['"]/i)
    if (jsonMatch) {
      const raw = decodeHtml(jsonMatch[1].replace(/\\n/g,'\n').replace(/\\r/g,'').replace(/\\'/g,"'").replace(/\\"/g,'"').replace(/\\\\/g,'\\'))
      if (raw.length > 20) return raw.trim()
    }
    const m = html.match(/<div[^>]+id=["']?lyrics["']?[^>]*>([\s\S]*?)<\/div>/i)
    if (m) {
      const t = decodeHtml(m[1].replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]+>/g,'')).trim()
      if (t.length > 20) return t
    }
    return null
  } catch { return null }
}

// letras.mus.br — tenta URL direta primeiro, depois busca
async function buscarLetras(artista, nome) {
  const slug = (s) => s.toLowerCase().replace(/[''`]/g,'').normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')
  // Tenta URL direta
  const urlDireta = `https://www.letras.mus.br/${slug(artista)}/${slug(nome)}/`
  const direta = await rasparLetras(urlDireta)
  if (direta) return direta
  // Busca nos resultados
  try {
    const q = encodeURIComponent(`${artista} ${nome}`.trim())
    const sr = await fetch(`https://www.letras.mus.br/pesquisar/?q=${q}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(6000)
    })
    const html = await sr.text()
    const urlMatch = html.match(/href="(\/[a-z0-9-]+\/[a-z0-9-]+\/)"/)
    if (!urlMatch) return null
    return await rasparLetras(`https://www.letras.mus.br${urlMatch[1]}`)
  } catch { return null }
}

async function rasparLetras(url) {
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(6000)
    })
    if (!r.ok) return null
    const html = await r.text()
    const m = html.match(/<div[^>]+class="[^"]*lyric-original[^"]*"[^>]*>([\s\S]*?)<\/div>/) ||
              html.match(/<div[^>]+class="[^"]*cnt-lrc[^"]*"[^>]*>([\s\S]*?)<\/div>/)
    if (!m) return null
    const t = decodeHtml(m[1].replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]+>/g,'')).trim()
    return t.length > 20 ? t : null
  } catch { return null }
}

// Busca link da cifra no Cifra Club — tenta URL direta primeiro
async function buscarCifraClub(artista, nome) {
  const slug = (s) => s.toLowerCase().replace(/[''`]/g,'').normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')
  const nomeLimpo = limparNome(nome)
  const artPrincipal = artista.split(/[&,]/)[0].trim()
  const alvoMusica = slug(nomeLimpo)
  const alvoArtista = slug(artPrincipal)

  // Tenta URL direta SEM seguir redirect: quando a música não existe, o
  // Cifra Club redireciona para a página do artista — isso NÃO serve
  const urlDireta = `https://www.cifraclub.com.br/${alvoArtista}/${alvoMusica}/`
  try {
    const r = await fetch(urlDireta, { method:'HEAD', redirect:'manual', signal: AbortSignal.timeout(5000) })
    if (r.status === 200) return urlDireta
  } catch {}

  // Busca: só aceita resultado cujo slug BATE com a música procurada
  try {
    const q = encodeURIComponent(`${artPrincipal} ${nomeLimpo}`)
    const r = await fetch(`https://www.cifraclub.com.br/busca/?q=${q}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(7000)
    })
    const html = await r.text()
    const skip = /^\/(estilos|busca|top|cifras|videos|artistas|albuns|tabs|pro|playlist|usuario)\//
    const cands = []
    for (const m of html.matchAll(/href="(?:https?:\/\/www\.cifraclub\.com\.br)?(\/[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*\/)"/g)) {
      if (!skip.test(m[1]) && !cands.includes(m[1])) cands.push(m[1])
    }
    const partes = (p) => { const seg = p.split('/').filter(Boolean); return { a: seg[0]||'', s: seg[1]||'' } }
    // 1º artista+música exatos; 2º música exata; 3º música parecida (contém)
    const best =
      cands.find(p => { const {a,s} = partes(p); return a===alvoArtista && s===alvoMusica }) ||
      cands.find(p => partes(p).s === alvoMusica) ||
      cands.find(p => { const s = partes(p).s; return s.length>4 && (s.includes(alvoMusica) || alvoMusica.includes(s)) })
    // Melhor sem link do que link errado (página de artista/outra música)
    return best ? `https://www.cifraclub.com.br${best}` : null
  } catch { return null }
}

// BPM: songbpm.com (URL direta por slug) primeiro, Deezer como fallback
async function buscarBpm(artista, nome) {
  const nomeLimpo = limparNome(nome)
  const artPrincipal = (artista||'').split(/[&,]/)[0].trim()

  // 1. songbpm.com — página direta /@artista/musica
  if (artPrincipal) {
    const slugB = (s) => s.toLowerCase().replace(/[''`]/g,'').normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')
    try {
      const r = await fetch(`https://songbpm.com/@${slugB(artPrincipal)}/${slugB(nomeLimpo)}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
        signal: AbortSignal.timeout(6000)
      })
      if (r.ok) {
        const html = await r.text()
        const m = html.match(/(\d{2,3})\s*(?:<[^>]+>)*\s*BPM/i)
        const v = m && parseInt(m[1])
        if (v && v >= 40 && v <= 250) return String(v)
      }
    } catch {}
  }

  // 2. Deezer — só aceita faixa cujo título bate
  const normB = (s) => (s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,' ').trim()
  const alvo = normB(nomeLimpo)
  if (!alvo) return null
  const bate = (titulo) => {
    const t = normB(titulo)
    if (t === alvo) return true
    return alvo.split(' ').length >= 2 && alvo.length >= 8 && (t.includes(alvo) || alvo.includes(t))
  }
  try {
    const q = encodeURIComponent(`${artPrincipal} ${nomeLimpo}`.trim())
    const r = await fetch(`https://api.deezer.com/search?q=${q}&limit=8`, { signal: AbortSignal.timeout(6000) })
    if (!r.ok) return null
    const d = await r.json()
    const cands = (d.data||[]).filter(t => bate(t.title || t.title_short)).slice(0, 4)
    for (const t of cands) {
      try {
        const det = await (await fetch(`https://api.deezer.com/track/${t.id}`, { signal: AbortSignal.timeout(5000) })).json()
        if (det.bpm && det.bpm > 40) return String(Math.round(det.bpm))
      } catch {}
    }
    return null
  } catch { return null }
}

// Recurso para o baterista: partitura com player no Songsterr; se a música
// não existir lá (comum em gospel BR), cai para um drum cover no YouTube
async function buscarBateria(artista, nome) {
  const nomeLimpo = limparNome(nome)
  const artPrincipal = (artista||'').split(/[&,]/)[0].trim()

  // 1. Songsterr — API pública de busca; só aceita se o título bater
  try {
    const q = encodeURIComponent(`${artPrincipal} ${nomeLimpo}`.trim())
    const r = await fetch(`https://www.songsterr.com/api/songs?pattern=${q}&size=5`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(6000)
    })
    if (r.ok) {
      const lista = await r.json()
      const norm = (s) => (s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,' ').trim()
      const alvo = norm(nomeLimpo)
      // Regra rígida: título igual, ou contendo a música quando o nome tem
      // 2+ palavras e 8+ letras (evita "Pai" casar com "Paint It Black")
      const hit = (Array.isArray(lista)?lista:[]).find(s => {
        const t = norm(s.title)
        if (t === alvo) return true
        return alvo.split(' ').length >= 2 && alvo.length >= 8 && t.includes(alvo)
      })
      if (hit?.songId) {
        const slugSt = `${hit.artist?.name||''} ${hit.title}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')
        return `https://www.songsterr.com/a/wsa/${slugSt}-drum-tab-s${hit.songId}`
      }
    }
  } catch {}

  // 2. Fallback: drum cover no YouTube
  return await buscarYouTubeQuery(`${artPrincipal} ${nomeLimpo} drum cover bateria`)
}

async function buscarYouTubeQuery(q) {
  try {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`
    const r = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' },
      signal: AbortSignal.timeout(7000)
    })
    const html = await r.text()
    const match = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/)
    if (match) return `https://www.youtube.com/watch?v=${match[1]}`
    return null
  } catch { return null }
}

// Busca primeiro resultado do YouTube sem API key
async function buscarYouTube(q) {
  try {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q + ' letra')}`
    const r = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' },
      signal: AbortSignal.timeout(7000)
    })
    const html = await r.text()
    // Extrai o primeiro videoId do JSON embutido na página
    const match = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/)
    if (match) return `https://www.youtube.com/watch?v=${match[1]}`
    return null
  } catch { return null }
}

// lyrics.ovh — gratuito, sem autenticação
async function buscarLetra(artista, nome) {
  try {
    const a = encodeURIComponent((artista || '').trim())
    const n = encodeURIComponent(nome.trim())
    const url = artista
      ? `https://api.lyrics.ovh/v1/${a}/${n}`
      : `https://api.lyrics.ovh/v1/-/${n}`
    const r = await fetch(url, { signal: AbortSignal.timeout(6000) })
    if (!r.ok) return null
    const d = await r.json()
    const letra = d.lyrics?.trim()
    return letra && letra.length > 20 ? letra : null
  } catch { return null }
}

// Genius scraping como último recurso
async function buscarGenius(q, token) {
  try {
    const sr = await fetch(`https://api.genius.com/search?q=${encodeURIComponent(q)}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(6000)
    })
    const sd = await sr.json()
    const hit = sd.response?.hits?.[0]?.result
    if (!hit) return null

    const pr = await fetch(hit.url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'text/html',
      },
      signal: AbortSignal.timeout(8000)
    })
    const html = await pr.text()
    const parts = html.split('data-lyrics-container="true"')
    if (parts.length < 2) return null

    const lyrics = parts.slice(1).map(part => {
      const block = part.substring(part.indexOf('>') + 1)
      return block
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;/g, "'")
        .split('\n').map(l => l.trim())
        .filter((l, i, arr) => l || (arr[i-1] && arr[i+1]))
        .join('\n').trim()
    }).filter(Boolean).join('\n\n')

    return lyrics || null
  } catch { return null }
}
