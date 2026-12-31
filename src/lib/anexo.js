// Anexos (foto e PDF) — o mesmo jeito que foi acertado no Financeiro, num lugar só:
//  • foto de iPhone (HEIC) é convertida e comprimida (fotoParaDataURL);
//  • o tipo é descoberto pelo CONTEÚDO, não pelo rótulo (que às vezes vem trocado);
//  • PDF abre em aba nova por Blob (data: dentro da página o Chrome não mostra).
import { fotoParaDataURL } from './fotoSite.js'

// ~3 MB de arquivo: é o que cabe numa chamada ao servidor depois de virar texto.
export const MAX_ANEXO_BYTES = 3 * 1024 * 1024

export function tipoRealAnexo(dataUrl) {
  const s = String(dataUrl || '')
  const corpo = s.slice(s.indexOf(',') + 1)
  if (corpo.startsWith('JVBER')) return 'application/pdf'
  if (corpo.startsWith('/9j/')) return 'image/jpeg'
  if (corpo.startsWith('iVBOR')) return 'image/png'
  if (corpo.startsWith('R0lGOD')) return 'image/gif'
  if (corpo.startsWith('UklGR')) return 'image/webp'
  return null
}

export function corrigeAnexo(dataUrl) {
  const real = tipoRealAnexo(dataUrl)
  if (!real || !dataUrl) return dataUrl
  const s = String(dataUrl); const i = s.indexOf(',')
  return i < 0 ? dataUrl : `data:${real};base64,` + s.slice(i + 1)
}

export const ehPdfAnexo = (dataUrl) => {
  const real = tipoRealAnexo(dataUrl)
  return real ? real === 'application/pdf' : String(dataUrl || '').startsWith('data:application/pdf')
}

// Lê o arquivo escolhido e devolve { nome, arquivo } pronto para enviar,
// ou { erro } com uma frase que a pessoa entende.
export async function lerAnexo(file) {
  if (!file) return { erro: 'Nenhum arquivo escolhido.' }
  const nome = (file.name || '').toLowerCase()
  const ehPdf = file.type === 'application/pdf' || nome.endsWith('.pdf')
  const ehImagem = (file.type || '').startsWith('image/') || /\.(jpe?g|png|gif|webp|heic|heif)$/.test(nome)
  if (!ehPdf && !ehImagem) return { erro: 'Só dá para anexar foto ou PDF.' }
  if (ehPdf && file.size > MAX_ANEXO_BYTES) {
    return { erro: `Esse PDF tem ${(file.size / 1048576).toFixed(1)} MB. O máximo é 3 MB — tente uma versão menor.` }
  }
  try {
    // Foto: 1600px / qualidade 0.75 — dá para ler um cartaz ou uma lista sem pesar.
    const arquivo = corrigeAnexo(await fotoParaDataURL(file, 1600, 0.75))
    if (!tipoRealAnexo(arquivo)) return { erro: 'Não consegui ler esse arquivo. Tente outra foto ou um PDF.' }
    if (arquivo.length > 4_200_000) return { erro: 'Arquivo grande demais (máximo 3 MB).' }
    let nomeFinal = file.name || (ehPdf ? 'documento.pdf' : 'foto.jpg')
    // a foto é convertida para JPG: o nome acompanha, senão baixa com a extensão errada
    if (tipoRealAnexo(arquivo) === 'image/jpeg' && !/\.jpe?g$/i.test(nomeFinal)) {
      nomeFinal = nomeFinal.replace(/\.[a-z0-9]{2,5}$/i, '') + '.jpg'
    }
    return { nome: nomeFinal, arquivo }
  } catch {
    return { erro: 'Não consegui ler esse arquivo. Tente outra foto ou um PDF.' }
  }
}

// Abre o PDF numa aba nova. Devolve false quando o navegador bloqueia a aba —
// aí quem chamou mostra o PDF dentro da própria tela.
export function abrirPdf(dataUrl) {
  try {
    const bin = atob(String(dataUrl).split(',')[1])
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
    const w = window.open(url, '_blank')
    setTimeout(() => URL.revokeObjectURL(url), 60000)
    return !!w
  } catch { return false }
}

export const tamanhoLegivel = (b) => {
  const n = Number(b) || 0
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`
  return `${Math.max(1, Math.round(n / 1024))} KB`
}
