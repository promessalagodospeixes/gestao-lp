// Autenticação do sistema: senha com hash e token de sessão assinado.
// Nada aqui vai para o navegador — só roda no servidor da Vercel.
import crypto from 'crypto'

const SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || ''
export const SUPABASE_URL = 'https://mynektdohwpzfbmgfunp.supabase.co'

// Segredo para assinar o token. Usa o próprio segredo do servidor.
const SEGREDO = process.env.APP_JWT_SECRET || SERVICE_KEY.slice(-48)

export const temChave = () => !!SERVICE_KEY

// ── Acesso ao banco com a chave mestra (ignora RLS) ──
export async function banco(caminho, opcoes = {}) {
  return fetch(`${SUPABASE_URL}/rest/v1/${caminho}`, {
    ...opcoes,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json',
      ...(opcoes.headers || {}),
    },
  })
}

// Sobe um arquivo para o Storage com a chave de servidor.
// O navegador não fala mais direto com o Storage: senão qualquer um trocaria as fotos do site.
export async function guardarArquivo(balde, caminho, bytes, tipo) {
  return fetch(`${SUPABASE_URL}/storage/v1/object/${balde}/${caminho}`, {
    method: 'POST',
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': tipo || 'image/jpeg',
      'cache-control': '31536000',
      'x-upsert': 'true',
    },
    body: bytes,
  })
}

export const urlPublica = (balde, caminho) =>
  `${SUPABASE_URL}/storage/v1/object/public/${balde}/${caminho}`

// ── Senha: hash com scrypt (nativo, sem biblioteca externa) ──
export function gerarHash(senha) {
  const sal = crypto.randomBytes(16).toString('hex')
  const dig = crypto.scryptSync(String(senha), sal, 32).toString('hex')
  return `scrypt$${sal}$${dig}`
}

export function conferirHash(senha, hash) {
  if (!hash || !hash.startsWith('scrypt$')) return false
  const [, sal, dig] = hash.split('$')
  const teste = crypto.scryptSync(String(senha), sal, 32).toString('hex')
  // comparação em tempo constante evita descobrir a senha por tentativa cronometrada
  const a = Buffer.from(teste, 'hex')
  const b = Buffer.from(dig, 'hex')
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

// ── Token de sessão (JWT curtinho, assinado) ──
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')

export const HORAS_SESSAO = 24 * 30 // 30 dias: ninguém quer refazer login toda hora

export function criarToken(dados, horas = HORAS_SESSAO) {
  const corpo = { ...dados, exp: Math.floor(Date.now() / 1000) + horas * 3600 }
  const cabeca = b64({ alg: 'HS256', typ: 'JWT' })
  const carga = b64(corpo)
  const assinatura = crypto.createHmac('sha256', SEGREDO).update(`${cabeca}.${carga}`).digest('base64url')
  return `${cabeca}.${carga}.${assinatura}`
}

export function lerToken(token) {
  try {
    const partes = String(token || '').split('.')
    // Exatamente 3 pedaços: qualquer coisa pendurada depois invalida o token
    // (senão dava para colar texto malicioso no fim de um link válido).
    if (partes.length !== 3) return null
    const [cabeca, carga, assinatura] = partes
    if (!cabeca || !carga || !assinatura) return null
    const esperada = crypto.createHmac('sha256', SEGREDO).update(`${cabeca}.${carga}`).digest('base64url')
    const a = Buffer.from(assinatura)
    const b = Buffer.from(esperada)
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
    const dados = JSON.parse(Buffer.from(carga, 'base64url').toString())
    if (!dados.exp || dados.exp < Math.floor(Date.now() / 1000)) return null
    return dados
  } catch (e) {
    return null
  }
}

// Pega a sessão do cabeçalho Authorization: Bearer <token>
// Só vale token de SESSÃO. Os links de e-mail (confirmar presença, redefinir
// senha) também são assinados, mas trazem a marca `k` e servem só para aquilo:
// não abrem o sistema.
export function sessaoDaRequisicao(req) {
  const cab = req.headers?.authorization || req.headers?.Authorization || ''
  const dados = lerToken(cab.replace(/^Bearer\s+/i, ''))
  if (!dados || dados.k) return null
  return dados
}

// ── Perfil conferido AO VIVO ──
// O token guarda o perfil de quando a pessoa entrou. Se ela deixou de ser
// secretário(a) ou pastor, o token antigo não pode continuar mandando: aqui a
// liderança é conferida no cadastro de hoje (com 1 minuto de memória para não
// pesar). Quem perdeu o cargo cai para "membro" na ação seguinte.
const CARGO_ADMIN = {
  Pastor: 'pastor',
  'Secretário': 'secretario', 'Secretária': 'secretario', Secretario: 'secretario',
}
const memoriaPerfil = new Map()
const listaCargos = (c) => {
  if (!c) return []
  if (Array.isArray(c)) return c
  try { const a = JSON.parse(c); return Array.isArray(a) ? a : [c] } catch { return [c] }
}

async function aindaEh(sessao) {
  const chave = `${sessao.tabela}|${sessao.id}|${sessao.nome}|${sessao.perfil}`
  const guardado = memoriaPerfil.get(chave)
  if (guardado && guardado.ate > Date.now()) return guardado.ok
  let ok = false
  try {
    const nome = encodeURIComponent(sessao.nome || '')
    const [rl, rg, ru] = await Promise.all([
      banco(`lideranca?membro_nome=eq.${nome}&select=cargo`),
      sessao.perfil === 'secretario' ? banco('gestores?select=secretario&limit=1') : null,
      sessao.tabela === 'usuarios' ? banco(`usuarios?id=eq.${encodeURIComponent(sessao.id)}&select=perfil&limit=1`) : null,
    ])
    if (!rl.ok) return true // banco fora do ar: não tranca a liderança por engano
    for (const l of await rl.json()) {
      if (listaCargos(l.cargo).some((c) => CARGO_ADMIN[c] === sessao.perfil)) ok = true
    }
    if (!ok && rg?.ok) ok = (await rg.json())[0]?.secretario === sessao.nome
    if (!ok && ru?.ok) ok = (await ru.json())[0]?.perfil === sessao.perfil
  } catch { return true }
  memoriaPerfil.set(chave, { ok, ate: Date.now() + 60 * 1000 })
  return ok
}

// Enviar e-mail em nome da igreja não é para qualquer membro logado: só a
// liderança, os gestores/professores e quem o pastor liberou alguma página.
export async function podeEnviarEmail(sessao) {
  if (!sessao) return false
  if (['pastor', 'secretario', 'tesoureiro', 'professor', 'gestor-vocal', 'gestor-instrumental'].includes(sessao.perfil)) return true
  try {
    const r = await banco('gestores?select=permissoes&limit=1')
    if (!r.ok) return false
    const g = (await r.json())[0]
    const perms = g?.permissoes ? (typeof g.permissoes === 'object' ? g.permissoes : JSON.parse(g.permissoes || '{}')) : {}
    const paginas = perms[sessao.nome]
    return Array.isArray(paginas) && paginas.length > 0
  } catch { return false }
}

// ── Senha inicial: sem trocar, a sessão não vale ──
// Quem ainda está na senha padrão (123456), ou teve a senha redefinida pela
// liderança, só consegue fazer UMA coisa: criar a própria senha (api/senha).
// Qualquer outra chamada volta como "sessão expirada" — inclusive de quem já
// estava com o sistema aberto no celular. Assim a troca no primeiro acesso é
// obrigatória de verdade, não só uma tela que dá para pular.
// Só guardamos na memória quem JÁ tem senha própria (1 min); quem está pendente
// é conferido sempre, para liberar na hora em que a pessoa cria a senha.
const memoriaSenha = new Map()
export async function senhaPendente(sessao) {
  if (!sessao?.id) return false
  const tabela = sessao.tabela === 'usuarios' ? 'usuarios' : 'membros'
  const chave = `${tabela}|${sessao.id}`
  if ((memoriaSenha.get(chave) || 0) > Date.now()) return false
  try {
    const r = await banco(`${tabela}?id=eq.${encodeURIComponent(sessao.id)}&select=senha_hash,trocar_senha&limit=1`)
    if (!r.ok) return false // banco fora do ar: não derruba todo mundo por engano
    const p = (await r.json())[0]
    if (!p) return false
    const pendente = !p.senha_hash || p.trocar_senha === true
    if (!pendente) memoriaSenha.set(chave, Date.now() + 60 * 1000)
    return pendente
  } catch { return false }
}

export async function sessaoConferida(req, { senhaPendenteOk = false } = {}) {
  const sessao = sessaoDaRequisicao(req)
  if (!sessao) return null
  if (!senhaPendenteOk && await senhaPendente(sessao)) return null
  if (!['pastor', 'secretario'].includes(sessao.perfil)) return sessao
  return (await aindaEh(sessao)) ? sessao : { ...sessao, perfil: 'membro' }
}

// Renova a sessão de quem está usando o sistema: passada a metade da validade,
// devolve um token novinho. Quem usa toda semana nunca mais vê a tela de login;
// quem some de vez fica sem sessão depois de 30 dias parado.
export function tokenRenovado(sessao) {
  if (!sessao?.exp) return null
  const faltam = sessao.exp - Math.floor(Date.now() / 1000)
  if (faltam > (HORAS_SESSAO * 3600) / 2) return null
  const { exp, iat, ...dados } = sessao
  return criarToken(dados)
}

// ── Bloqueio por senha errada ──
// 3 erros seguidos travam o acesso daquela pessoa. Destrava quando ela cria uma
// senha nova pelo link do e-mail, quando o secretário redefine, ou sozinho
// depois de 24 horas (para ninguém ficar trancado para sempre).
export const MAX_ERROS_SENHA = 3
export const chaveBloqueio = (tabela, id) => `p:${tabela === 'usuarios' ? 'usuarios' : 'membros'}:${id}`
export async function errosDeSenha(chave) {
  const desde = new Date(Date.now() - 24 * 3600 * 1000).toISOString()
  const r = await banco(`login_tentativas?login=eq.${encodeURIComponent(chave)}&sucesso=is.false&created_at=gte.${desde}&select=id`)
  return r.ok ? (await r.json()).length : 0
}
export const liberarBloqueio = (chave) =>
  banco(`login_tentativas?login=eq.${encodeURIComponent(chave)}&sucesso=is.false`, { method: 'DELETE' }).catch(() => {})

// Só dígitos, para comparar telefone/CPF digitado de jeitos diferentes
export const soDigitos = (t) => String(t || '').replace(/\D/g, '')

// Confere os dois dígitos verificadores do CPF.
export const cpfValido = (v) => {
  const d = soDigitos(v)
  if (d.length !== 11) return false
  if (d.split('').every((c) => c === d[0])) return false
  for (const par of [[9, 10], [10, 11]]) {
    let soma = 0
    for (let i = 0; i < par[0]; i++) soma += Number(d[i]) * (par[1] - i)
    let resto = (soma * 10) % 11
    if (resto === 10) resto = 0
    if (resto !== Number(d[par[0]])) return false
  }
  return true
}

// ── Recibo: código único e conferível ──
// Formato: 511-202607-100001-A7K2
// O último pedaço é assinado com o segredo do servidor. Serve para conferir
// depois se um recibo apresentado é mesmo o que o sistema emitiu — o PDF
// qualquer um edita, o verificador não sai sem a chave.
export function verificadorRecibo(partes) {
  return crypto.createHmac('sha256', SEGREDO).update(String(partes))
    .digest('base64url').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 4)
}

export function montarCodigoRecibo({ igreja, competencia, numero, membroId, valor }) {
  const base = `${igreja}-${competencia}-${String(numero).padStart(6, '0')}`
  return `${base}-${verificadorRecibo(`${base}|${membroId || 0}|${Number(valor).toFixed(2)}`)}`
}
