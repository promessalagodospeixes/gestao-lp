// Espaço de Trabalho: um quadro por evento/assunto (Ano Novo, aniversário da
// igreja, Café e Conexão...). Dentro dele: pessoas puxadas, tarefas, conversa e
// arquivos (foto e PDF).
//
// Quem enxerga o quê — conferido AQUI, a cada chamada:
//   • pastor e secretário: todos os espaços;
//   • os demais: só os espaços em que foram puxados (ou que abriram).
// Quem abre um espaço: pastor, secretário e líder de ministério.
// Quem gerencia (editar, puxar/tirar gente, apagar): pastor, secretário e quem abriu.
// Quem está dentro: cria e move tarefa, escreve na conversa e anexa arquivo.
//
// (Não é uma função própria da Vercel — o plano limita a quantidade. É chamado
// pelo /api/db quando a ação começa com "et_".)
import { banco } from './_auth.js'
import { enviarEmail, sleep } from './_resend.js'

const SITE = 'https://gestao.promessalagodospeixes.com.br'
const STATUS_TAREFA = new Set(['fazer', 'fazendo', 'pronto'])
const STATUS_QUADRO = new Set(['ativo', 'concluido'])
// ~3 MB de arquivo (em base64 fica ~4 MB; o servidor não recebe mais que isso por vez)
const MAX_ARQUIVO = 4_200_000
const MAX_ANEXOS_QUADRO = 80
const ANEXO_SEM_ARQUIVO = 'id,quadro_id,tarefa_id,mensagem_id,nome,tipo,tamanho,enviado_por_id,enviado_por_nome,criado_em'

const ehAdmin = (s) => ['pastor', 'secretario'].includes(s?.perfil)
const lista = async (q) => { const r = await banco(q); return r.ok ? r.json() : [] }
const inteiro = (v) => { const n = parseInt(v, 10); return Number.isInteger(n) && n > 0 ? n : null }
const texto = (v, max) => { const t = String(v == null ? '' : v).trim().slice(0, max); return t || null }
const dataOk = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null)
const esc = (s) => String(s == null ? '' : s).replace(/[<>&"]/g, (m) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[m]))
const arr = (x) => {
  if (Array.isArray(x)) return x
  try { const a = JSON.parse(x || '[]'); return Array.isArray(a) ? a : [] } catch { return [] }
}
const primeiroNome = (n) => {
  const p = String(n || '').trim().split(/\s+/)[0] || ''
  return p ? p[0].toUpperCase() + p.slice(1).toLowerCase() : ''
}
const dataBR = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '')

// O "eu" é o cadastro de membro de quem está logado.
const meuId = (s) => inteiro(s?.membro_id ?? (s?.tabela === 'membros' ? s?.id : null))

async function ehLider(sessao) {
  if (!sessao?.nome) return false
  const l = await lista(`lideranca?membro_nome=eq.${encodeURIComponent(sessao.nome)}&select=ministerio`)
  return l.some((x) => !!x.ministerio)
}

const participantesDe = (q) => arr(q?.participantes).map(Number).filter(Boolean)
const gerencia = (s, q) => ehAdmin(s) || (meuId(s) != null && Number(q.criado_por_id) === meuId(s))
const participa = (s, q) => gerencia(s, q) || (meuId(s) != null && participantesDe(q).includes(meuId(s)))

async function quadroDe(id) {
  const n = inteiro(id)
  if (!n) return null
  return (await lista(`et_quadros?id=eq.${n}&select=*&limit=1`))[0] || null
}

// Tipo REAL do arquivo, pelos primeiros bytes (o rótulo do navegador às vezes mente).
function tipoReal(dataUrl) {
  const s = String(dataUrl || '')
  const corpo = s.slice(s.indexOf(',') + 1)
  if (corpo.startsWith('JVBER')) return 'application/pdf'
  if (corpo.startsWith('/9j/')) return 'image/jpeg'
  if (corpo.startsWith('iVBOR')) return 'image/png'
  if (corpo.startsWith('R0lGOD')) return 'image/gif'
  if (corpo.startsWith('UklGR')) return 'image/webp'
  return null
}

// Confere e normaliza um anexo vindo do navegador. Devolve { erro } ou a linha pronta.
function prepararAnexo(entrada) {
  const bruto = String(entrada?.arquivo || '')
  if (!bruto.startsWith('data:') || bruto.indexOf(';base64,') < 0) return { erro: 'Arquivo inválido.' }
  if (bruto.length > MAX_ARQUIVO) return { erro: 'Arquivo grande demais (máximo 3 MB). Se for PDF, tente uma versão menor.' }
  const tipo = tipoReal(bruto)
  if (!tipo) return { erro: 'Só aceito foto (JPG/PNG) ou PDF.' }
  const corpo = bruto.slice(bruto.indexOf(',') + 1)
  if (!/^[A-Za-z0-9+/=\s]+$/.test(corpo.slice(0, 2000))) return { erro: 'Arquivo inválido.' }
  const padrao = tipo === 'application/pdf' ? 'documento.pdf' : 'foto.jpg'
  return {
    nome: texto(entrada?.nome, 120) || padrao,
    tipo,
    tamanho: Math.round(corpo.length * 0.75),
    arquivo: `data:${tipo};base64,${corpo}`,
  }
}

// ── E-mails (só dois: "você foi puxado" e "você recebeu uma tarefa") ──
function moldura(titulo, corpoHtml) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#1c2732">
  <div style="background:#0f857a;color:#fff;padding:18px 22px;border-radius:12px 12px 0 0;font-size:17px;font-weight:bold">${esc(titulo)}</div>
  <div style="border:1px solid #dde3ec;border-top:none;padding:22px;border-radius:0 0 12px 12px;font-size:15px;line-height:1.55">
    ${corpoHtml}
    <p style="margin:22px 0 6px"><a href="${SITE}" style="background:#0f857a;color:#fff;text-decoration:none;padding:11px 20px;border-radius:9px;font-weight:bold;display:inline-block">Abrir o sistema</a></p>
    <p style="font-size:12.5px;color:#7a8590;margin:14px 0 0">No menu, toque em <b>Espaço de Trabalho</b>.</p>
  </div>
  <p style="font-size:12px;color:#8a949e;text-align:center;margin-top:14px">Promessa Lago dos Peixes</p>
</div>`
}

async function avisar(idsMembro, montar) {
  const token = process.env.RESEND_API_KEY
  const ids = [...new Set(idsMembro.map(Number).filter(Boolean))].slice(0, 15)
  if (!token || !ids.length) return 0
  const pessoas = await lista(`membros?id=in.(${ids.join(',')})&select=id,nome,email,ativo`)
  let enviados = 0
  for (const p of pessoas) {
    if (!p.email || p.ativo === false) continue
    const { assunto, html } = montar(p)
    const r = await enviarEmail(token, p.email, assunto, html, 2).catch(() => ({ ok: false }))
    if (r.ok) enviados++
    await sleep(520)
  }
  return enviados
}

const avisarPuxados = (ids, q, quem) => avisar(ids, (p) => ({
  assunto: `Você foi incluído(a): ${q.titulo}`,
  html: moldura('Espaço de Trabalho', `
    <p>Paz, ${esc(primeiroNome(p.nome))}!</p>
    <p><b>${esc(primeiroNome(quem))}</b> te incluiu no espaço de trabalho <b>${esc(q.titulo)}</b>${q.data_evento ? ` (dia ${esc(dataBR(q.data_evento))})` : ''}.</p>
    <p>É por lá que a equipe vai combinar o que precisa ser feito, quem faz cada coisa e até quando.</p>`),
}))

const avisarTarefa = (id, q, t, quem) => avisar([id], (p) => ({
  assunto: `Tarefa para você: ${t.titulo}`,
  html: moldura('Nova tarefa para você', `
    <p>Paz, ${esc(primeiroNome(p.nome))}!</p>
    <p><b>${esc(primeiroNome(quem))}</b> te passou uma tarefa em <b>${esc(q.titulo)}</b>:</p>
    <p style="background:#eef1f6;border-radius:10px;padding:13px 15px;margin:14px 0"><b>${esc(t.titulo)}</b>${t.prazo ? `<br><span style="color:#566069">Prazo: ${esc(dataBR(t.prazo))}</span>` : ''}${t.descricao ? `<br><span style="color:#566069">${esc(t.descricao)}</span>` : ''}</p>`),
}))

// ───────────────────────────────────────────────────────────────────────────
export async function espacoTrabalho(req, res, sessao, renovado) {
  const b = req.body || {}
  const acao = String(b.acao || '')
  const eu = meuId(sessao)
  const fim = (corpo, status = 200) => res.status(status).json({ ...corpo, ...(renovado ? { token: renovado } : {}) })
  const negar = (msg = 'Você não participa deste espaço.') => res.status(403).json({ erro: msg })
  const ruim = (msg) => res.status(400).json({ erro: msg })
  const falhou = () => res.status(500).json({ erro: 'Não foi possível salvar. Tente de novo.' })
  const gravar = async (caminho, metodo, corpo) => {
    const r = await banco(caminho, { method: metodo, headers: { Prefer: 'return=representation' }, body: JSON.stringify(corpo) })
    if (!r.ok) { console.error('espaco', acao, r.status, (await r.text()).slice(0, 200)); return null }
    return (await r.json())[0] || null
  }

  try {
    // ── Lista dos espaços que EU posso ver ──
    if (acao === 'et_listar') {
      const todos = await lista('et_quadros?select=*&order=data_evento.asc.nullslast,id.desc&limit=500')
      const meus = todos.filter((q) => participa(sessao, q))
      const ids = meus.map((q) => q.id)
      const tarefas = ids.length
        ? await lista(`et_tarefas?quadro_id=in.(${ids.join(',')})&select=id,quadro_id,titulo,status,responsavel_id,responsaveis,prazo&limit=5000`)
        : []
      const quadros = meus.map((q) => {
        const ts = tarefas.filter((t) => t.quadro_id === q.id)
        return {
          ...q, participantes: participantesDe(q),
          total: ts.length, prontas: ts.filter((t) => t.status === 'pronto').length,
          gerencio: gerencia(sessao, q),
        }
      })
      const minhas = eu == null ? [] : tarefas
        .filter((t) => (Array.isArray(t.responsaveis) ? t.responsaveis.map(Number) : []).includes(eu) && t.status !== 'pronto')
        .map((t) => ({ ...t, quadro_titulo: meus.find((q) => q.id === t.quadro_id)?.titulo || '' }))
        .sort((a, c) => String(a.prazo || '9999').localeCompare(String(c.prazo || '9999')))
      return fim({ quadros, minhas, eu, podeCriar: ehAdmin(sessao) || (await ehLider(sessao)) })
    }

    // ── Abrir um espaço (tudo menos o conteúdo dos arquivos, que é pesado) ──
    if (acao === 'et_abrir') {
      const q = await quadroDe(b.quadro_id)
      if (!q) return res.status(404).json({ erro: 'Espaço não encontrado.' })
      if (!participa(sessao, q)) return negar()
      const [tarefas, mensagens, anexos] = await Promise.all([
        lista(`et_tarefas?quadro_id=eq.${q.id}&select=*&order=prazo.asc.nullslast,id.asc&limit=2000`),
        lista(`et_mensagens?quadro_id=eq.${q.id}&select=*&order=criado_em.asc&limit=3000`),
        lista(`et_anexos?quadro_id=eq.${q.id}&select=${ANEXO_SEM_ARQUIVO}&order=criado_em.asc&limit=1000`),
      ])
      return fim({ quadro: { ...q, participantes: participantesDe(q), gerencio: gerencia(sessao, q) }, tarefas, mensagens, anexos, eu })
    }

    // ── Criar / editar o espaço ──
    if (acao === 'et_quadro_salvar') {
      const titulo = texto(b.titulo, 120)
      if (!titulo) return ruim('Dê um nome ao espaço.')
      const status = STATUS_QUADRO.has(b.status) ? b.status : 'ativo'
      // Só entra quem existe e está ativo no cadastro.
      const pedidos = [...new Set(arr(b.participantes).map(Number).filter(Boolean))].slice(0, 200)
      const validos = pedidos.length
        ? (await lista(`membros?id=in.(${pedidos.join(',')})&select=id,ativo`)).filter((m) => m.ativo !== false).map((m) => Number(m.id))
        : []
      const base = {
        titulo, descricao: texto(b.descricao, 2000), data_evento: dataOk(b.data_evento), status,
        participantes: validos, atualizado_em: new Date().toISOString(),
      }
      const id = inteiro(b.id)
      if (id) {
        const antes = await quadroDe(id)
        if (!antes) return res.status(404).json({ erro: 'Espaço não encontrado.' })
        if (!gerencia(sessao, antes)) return negar('Só quem abriu o espaço, o secretário ou o pastor podem alterá-lo.')
        const salvo = await gravar(`et_quadros?id=eq.${id}`, 'PATCH', base)
        if (!salvo) return falhou()
        const ja = new Set(participantesDe(antes))
        const novos = validos.filter((x) => !ja.has(x) && x !== eu)
        const avisados = await avisarPuxados(novos, salvo, sessao.nome)
        return fim({ ok: true, quadro: { ...salvo, participantes: validos }, avisados })
      }
      if (!ehAdmin(sessao) && !(await ehLider(sessao))) return negar('Só a liderança pode abrir um espaço de trabalho.')
      const salvo = await gravar('et_quadros', 'POST', { ...base, criado_por_id: eu, criado_por_nome: sessao.nome || null })
      if (!salvo) return falhou()
      const avisados = await avisarPuxados(validos.filter((x) => x !== eu), salvo, sessao.nome)
      return fim({ ok: true, quadro: { ...salvo, participantes: validos }, avisados })
    }

    if (acao === 'et_quadro_apagar') {
      const q = await quadroDe(b.id)
      if (!q) return res.status(404).json({ erro: 'Espaço não encontrado.' })
      if (!gerencia(sessao, q)) return negar('Só quem abriu o espaço, o secretário ou o pastor podem apagá-lo.')
      const r = await banco(`et_quadros?id=eq.${q.id}`, { method: 'DELETE' })
      if (!r.ok) return falhou()
      await banco('auditoria', {
        method: 'POST',
        body: JSON.stringify({ usuario_nome: sessao.nome || 'Sistema', usuario_id: sessao.id || null, acao: 'EXCLUIU', detalhes: `[Espaço de Trabalho] Apagou o espaço "${q.titulo}"` }),
      }).catch(() => {})
      return fim({ ok: true })
    }

    // ── Daqui para baixo, tudo acontece DENTRO de um espaço em que eu participo ──
    const q = await quadroDe(b.quadro_id)
    if (!q) return res.status(404).json({ erro: 'Espaço não encontrado.' })
    if (!participa(sessao, q)) return negar()
    const tocar = () => banco(`et_quadros?id=eq.${q.id}`, { method: 'PATCH', body: JSON.stringify({ atualizado_em: new Date().toISOString() }) }).catch(() => {})
    const dentro = new Set([...participantesDe(q), Number(q.criado_por_id)].filter(Boolean))
    // Todos do espaço VEEM todas as tarefas. Mexer numa tarefa (editar, mudar de
    // coluna, comentar, anexar) é só de quem está nela, de quem a criou e de quem
    // cuida do espaço (quem abriu, secretário, pastor).
    const mexeNaTarefa = (t) => gerencia(sessao, q) || Number(t.criado_por_id) === eu ||
      (Array.isArray(t.responsaveis) ? t.responsaveis.map(Number) : []).includes(eu)
    const SO_DA_TAREFA = 'Só quem está nesta tarefa (ou quem cuida do espaço) pode mexer nela.'

    if (acao === 'et_tarefa_salvar') {
      const titulo = texto(b.titulo, 160)
      if (!titulo) return ruim('Escreva o que precisa ser feito.')
      const status = STATUS_TAREFA.has(b.status) ? b.status : 'fazer'
      // Uma tarefa pode ter várias pessoas. responsavel_id/_nome guardam a primeira
      // (só para leitura rápida); a lista de verdade é `responsaveis`.
      const pedidos = Array.isArray(b.responsaveis) ? b.responsaveis : (b.responsavel_id ? [b.responsavel_id] : [])
      const respIds = [...new Set(pedidos.map(inteiro).filter(Boolean))].slice(0, 30)
      let respId = null, respNome = null
      if (respIds.length) {
        const ms = await lista(`membros?id=in.(${respIds.join(',')})&select=id,nome,ativo&limit=40`)
        for (const rid of respIds) {
          const m = ms.find((x) => Number(x.id) === rid)
          if (!m || m.ativo === false) return ruim('Responsável não encontrado.')
          // Responsável tem que estar no espaço (ou ser da liderança, que vê tudo).
          if (!dentro.has(rid) && !ehAdmin(sessao)) return ruim('Essa pessoa ainda não foi puxada para este espaço.')
        }
        respId = respIds[0]
        respNome = ms.find((x) => Number(x.id) === respId)?.nome || null
      }
      const base = {
        titulo, descricao: texto(b.descricao, 2000), responsavel_id: respId, responsavel_nome: respNome, responsaveis: respIds,
        prazo: dataOk(b.prazo), status,
      }
      const id = inteiro(b.id)
      let salvo, antes = null
      if (id) {
        antes = (await lista(`et_tarefas?id=eq.${id}&quadro_id=eq.${q.id}&select=*&limit=1`))[0]
        if (!antes) return res.status(404).json({ erro: 'Tarefa não encontrada.' })
        if (!mexeNaTarefa(antes)) return negar(SO_DA_TAREFA)
        base.concluida_em = status === 'pronto' ? (antes.concluida_em || new Date().toISOString()) : null
        salvo = await gravar(`et_tarefas?id=eq.${id}&quadro_id=eq.${q.id}`, 'PATCH', base)
      } else {
        base.concluida_em = status === 'pronto' ? new Date().toISOString() : null
        salvo = await gravar('et_tarefas', 'POST', { ...base, quadro_id: q.id, criado_por_id: eu, criado_por_nome: sessao.nome || null })
      }
      if (!salvo) return falhou()
      tocar()
      let avisados = 0
      // Avisa só quem entrou agora na tarefa (não repete para quem já estava nela).
      if (status !== 'pronto') {
        const jaEstavam = new Set((Array.isArray(antes?.responsaveis) ? antes.responsaveis : []).map(Number))
        for (const rid of respIds) {
          if (rid === eu || jaEstavam.has(rid)) continue
          avisados += await avisarTarefa(rid, q, salvo, sessao.nome)
        }
      }
      return fim({ ok: true, tarefa: salvo, avisados })
    }

    // Só mudar de coluna (o toque rápido no cartão): não mexe no resto nem manda e-mail.
    if (acao === 'et_tarefa_status') {
      const id = inteiro(b.id)
      if (!id || !STATUS_TAREFA.has(b.status)) return ruim('Pedido inválido.')
      const alvo = (await lista(`et_tarefas?id=eq.${id}&quadro_id=eq.${q.id}&select=id,criado_por_id,responsaveis&limit=1`))[0]
      if (!alvo) return res.status(404).json({ erro: 'Tarefa não encontrada.' })
      if (!mexeNaTarefa(alvo)) return negar(SO_DA_TAREFA)
      const salvo = await gravar(`et_tarefas?id=eq.${id}&quadro_id=eq.${q.id}`, 'PATCH', {
        status: b.status, concluida_em: b.status === 'pronto' ? new Date().toISOString() : null,
      })
      if (!salvo) return res.status(404).json({ erro: 'Tarefa não encontrada.' })
      tocar()
      return fim({ ok: true, tarefa: salvo })
    }

    if (acao === 'et_tarefa_apagar') {
      const id = inteiro(b.id)
      const t = id ? (await lista(`et_tarefas?id=eq.${id}&quadro_id=eq.${q.id}&select=id,criado_por_id&limit=1`))[0] : null
      if (!t) return res.status(404).json({ erro: 'Tarefa não encontrada.' })
      if (!gerencia(sessao, q) && Number(t.criado_por_id) !== eu) return negar('Só quem criou a tarefa ou quem cuida do espaço pode apagá-la.')
      const r = await banco(`et_tarefas?id=eq.${id}`, { method: 'DELETE' })
      if (!r.ok) return falhou()
      return fim({ ok: true })
    }

    // ── Conversa (com ou sem arquivo junto) ──
    if (acao === 'et_msg') {
      const txt = texto(b.texto, 4000)
      const anexo = b.anexo ? prepararAnexo(b.anexo) : null
      if (anexo?.erro) return ruim(anexo.erro)
      if (!txt && !anexo) return ruim('Escreva algo ou anexe um arquivo.')
      const tarefaId = inteiro(b.tarefa_id)
      if (tarefaId) {
        const alvo = (await lista(`et_tarefas?id=eq.${tarefaId}&quadro_id=eq.${q.id}&select=id,criado_por_id,responsaveis&limit=1`))[0]
        if (!alvo) return ruim('Tarefa não encontrada.')
        if (!mexeNaTarefa(alvo)) return negar(SO_DA_TAREFA)
      }
      if (anexo) {
        const qtd = (await lista(`et_anexos?quadro_id=eq.${q.id}&select=id&limit=${MAX_ANEXOS_QUADRO + 1}`)).length
        if (qtd >= MAX_ANEXOS_QUADRO) return ruim(`Este espaço já tem ${MAX_ANEXOS_QUADRO} arquivos. Apague algum antes de anexar outro.`)
      }
      const msg = await gravar('et_mensagens', 'POST', { quadro_id: q.id, tarefa_id: tarefaId, autor_id: eu, autor_nome: sessao.nome || null, texto: txt })
      if (!msg) return falhou()
      let anexoSalvo = null
      if (anexo) {
        const r = await banco(`et_anexos?select=${ANEXO_SEM_ARQUIVO}`, {
          method: 'POST', headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ ...anexo, quadro_id: q.id, tarefa_id: tarefaId, mensagem_id: msg.id, enviado_por_id: eu, enviado_por_nome: sessao.nome || null }),
        })
        if (!r.ok) {
          // sem o arquivo a mensagem perde o sentido: desfaz, para não ficar recado "vazio"
          if (!txt) await banco(`et_mensagens?id=eq.${msg.id}`, { method: 'DELETE' }).catch(() => {})
          return res.status(500).json({ erro: 'Não foi possível guardar o arquivo.' })
        }
        anexoSalvo = (await r.json())[0] || null
      }
      tocar()
      return fim({ ok: true, mensagem: msg, anexo: anexoSalvo })
    }

    if (acao === 'et_msg_apagar') {
      const id = inteiro(b.id)
      const m = id ? (await lista(`et_mensagens?id=eq.${id}&quadro_id=eq.${q.id}&select=id,autor_id&limit=1`))[0] : null
      if (!m) return res.status(404).json({ erro: 'Mensagem não encontrada.' })
      if (!gerencia(sessao, q) && Number(m.autor_id) !== eu) return negar('Só quem escreveu pode apagar.')
      const r = await banco(`et_mensagens?id=eq.${id}`, { method: 'DELETE' })
      if (!r.ok) return falhou()
      return fim({ ok: true })
    }

    // ── Arquivo: o conteúdo vem só quando a pessoa toca para ver ──
    if (acao === 'et_anexo') {
      const id = inteiro(b.id)
      const a = id ? (await lista(`et_anexos?id=eq.${id}&quadro_id=eq.${q.id}&select=id,nome,tipo,arquivo&limit=1`))[0] : null
      if (!a) return res.status(404).json({ erro: 'Arquivo não encontrado.' })
      return fim({ arquivo: a.arquivo, nome: a.nome, tipo: a.tipo })
    }

    if (acao === 'et_anexo_apagar') {
      const id = inteiro(b.id)
      const a = id ? (await lista(`et_anexos?id=eq.${id}&quadro_id=eq.${q.id}&select=id,enviado_por_id,mensagem_id&limit=1`))[0] : null
      if (!a) return res.status(404).json({ erro: 'Arquivo não encontrado.' })
      if (!gerencia(sessao, q) && Number(a.enviado_por_id) !== eu) return negar('Só quem enviou pode apagar.')
      const r = await banco(`et_anexos?id=eq.${id}`, { method: 'DELETE' })
      if (!r.ok) return falhou()
      // Recado que era só o arquivo não fica para trás, vazio.
      if (a.mensagem_id) {
        const m = (await lista(`et_mensagens?id=eq.${a.mensagem_id}&select=id,texto&limit=1`))[0]
        if (m && !m.texto) await banco(`et_mensagens?id=eq.${m.id}`, { method: 'DELETE' }).catch(() => {})
      }
      return fim({ ok: true })
    }

    return ruim('ação inválida')
  } catch (e) {
    console.error('espaco erro', acao, e)
    return res.status(500).json({ erro: 'Erro no servidor.' })
  }
}
