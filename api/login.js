// Login do sistema. A senha nunca sai daqui e o banco não é mais tocado pelo navegador.
import { banco, temChave, gerarHash, conferirHash, criarToken, lerToken, soDigitos, MAX_ERROS_SENHA, chaveBloqueio, errosDeSenha, liberarBloqueio } from './_auth.js'
import { enviarEmail } from './_resend.js'

const BASE_URL = 'https://gestao.promessalagodospeixes.com.br'
const SENHAS_FRACAS = ['123456', '000000', '111111', 'senha1', '123123']

const CARGO_PERFIL = {
  'Pastor': 'pastor',
  'Secretário': 'secretario', 'Secretária': 'secretario', 'Secretario': 'secretario',
  'Tesoureiro': 'tesoureiro', 'Tesoureira': 'tesoureiro',
  'Professor': 'professor', 'Professora': 'professor',
}

const cargosArray = (c) => {
  if (!c) return []
  if (Array.isArray(c)) return c
  try { const a = JSON.parse(c); return Array.isArray(a) ? a : [c] } catch { return [c] }
}

const lista = async (tabela, query = 'select=*') => {
  const r = await banco(`${tabela}?${query}`)
  return r.ok ? r.json() : []
}

// Descobre perfil, páginas extras e turmas de EB — mesmas regras de antes
async function montarPerfil(nome, perfilBase = 'membro') {
  let perfil = perfilBase
  let extraPages = []
  let ebTurmas = null

  const liderancaArr = await lista('lideranca')
  const lider = liderancaArr.find((l) => l.membro_nome === nome)
  if (perfil === 'membro' && lider) {
    for (const cargo of cargosArray(lider.cargo)) {
      if (CARGO_PERFIL[cargo]) { perfil = CARGO_PERFIL[cargo]; if (perfil === 'pastor') break }
    }
  }

  if (perfil !== 'pastor') {
    const g = (await lista('gestores'))[0]
    if (g?.secretario === nome) perfil = 'secretario'
    else if (g?.tesoureiro === nome) perfil = 'tesoureiro'
    else {
      try {
        const vArr = Array.isArray(g?.vocal) ? g.vocal : JSON.parse(g?.vocal || '[]')
        const iArr = Array.isArray(g?.instrumental) ? g.instrumental : JSON.parse(g?.instrumental || '[]')
        if (vArr.filter(Boolean).includes(nome)) perfil = 'gestor-vocal'
        else if (iArr.filter(Boolean).includes(nome)) perfil = 'gestor-instrumental'
      } catch (e) { /* mantém o perfil */ }
    }
    try {
      const perms = g?.permissoes ? (typeof g.permissoes === 'object' ? g.permissoes : JSON.parse(g.permissoes || '{}')) : {}
      extraPages = perms[nome] || []
      const ebList = Array.isArray(perms['~eb~']) ? perms['~eb~'] : []
      if (ebList.includes(nome) && !extraPages.includes('escala-eb')) extraPages = [...extraPages, 'escala-eb']
      ebTurmas = perms[`~eb~${nome}`] || null
    } catch (e) { extraPages = [] }
  }

  const useCustomNav = ['secretario', 'tesoureiro', 'gestor-vocal', 'gestor-instrumental'].includes(perfil)
  return { perfil, extraPages, useCustomNav, ministerioLider: lider?.ministerio || null, ebTurmas }
}

const registrar = (login, sucesso, ip) =>
  banco('login_tentativas', { method: 'POST', body: JSON.stringify({ login, sucesso, ip }) }).catch(() => {})

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'method' })
  if (!temChave()) return res.status(500).json({ erro: 'servidor sem SUPABASE_SERVICE_KEY' })

  const acao = req.body?.acao

  // ── "Esqueci minha senha": envia link de redefinição ──
  // Resposta SEMPRE genérica (200), para não revelar quem tem ou não cadastro.
  if (acao === 'esqueci') {
    const alvo = String(req.body.login || '').trim()
    if (alvo) {
      const dig = soDigitos(alvo)
      const casa = (p) => (dig && soDigitos(p.tel) === dig) || (dig && p.cpf && soDigitos(p.cpf) === dig) || (p.email && p.email.toLowerCase() === alvo.toLowerCase()) || (p.login && p.login === alvo)
      let pessoa = (await lista('usuarios')).find(casa); let tabela = 'usuarios'
      if (!pessoa) { pessoa = (await lista('membros')).find(casa); tabela = 'membros' }
      if (pessoa?.email && process.env.RESEND_API_KEY) {
        const token = criarToken({ k: 'reset', id: pessoa.id, tabela }, 2) // vale 2 horas
        const url = `${BASE_URL}/?reset=${encodeURIComponent(token)}`
        const nome = (pessoa.nome || '').split(' ')[0] || ''
        const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px">
          <h2 style="color:#111;font-size:18px">Redefinir sua senha</h2>
          <p style="font-size:14px;color:#444;line-height:1.6">Paz${nome ? ', ' + nome : ''}! Recebemos um pedido para redefinir sua senha no sistema da <strong>Promessa Lago dos Peixes</strong>.</p>
          <p style="font-size:14px;color:#444;line-height:1.6">Clique no botão abaixo para criar uma nova senha. O link vale por <strong>2 horas</strong>.</p>
          <p style="text-align:center;margin:26px 0"><a href="${url}" style="background:#17b3a3;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:700;font-size:14px">Criar nova senha</a></p>
          <p style="font-size:12px;color:#888;line-height:1.6">Se você não pediu isso, pode ignorar este e-mail — sua senha continua a mesma.</p>
        </div>`
        await enviarEmail(process.env.RESEND_API_KEY, pessoa.email, 'Redefinir sua senha — Promessa Lago dos Peixes', html)
      }
    }
    return res.status(200).json({ ok: true })
  }

  // ── Redefinir a senha a partir do link (token) ──
  if (acao === 'redefinir') {
    const dados = lerToken(req.body.token)
    if (!dados || dados.k !== 'reset') return res.status(400).json({ erro: 'Link inválido ou expirado. Peça um novo em "Esqueci minha senha".' })
    const senhaNova = String(req.body.senhaNova || '')
    if (senhaNova.length < 6) return res.status(400).json({ erro: 'A senha precisa de pelo menos 6 caracteres.' })
    if (SENHAS_FRACAS.includes(senhaNova)) return res.status(400).json({ erro: 'Essa senha é fácil demais. Escolha outra.' })
    const tabela = dados.tabela === 'usuarios' ? 'usuarios' : 'membros'
    const r = await banco(`${tabela}?id=eq.${encodeURIComponent(dados.id)}`, {
      method: 'PATCH', body: JSON.stringify({ senha_hash: gerarHash(senhaNova), trocar_senha: false, senha: null }),
    })
    if (!r.ok) return res.status(500).json({ erro: 'Não foi possível salvar a nova senha.' })
    await liberarBloqueio(chaveBloqueio(tabela, dados.id)) // senha nova: destrava o acesso
    return res.status(200).json({ ok: true })
  }

  const { login, senha } = req.body || {}
  if (!login || !senha) return res.status(400).json({ erro: 'Informe login e senha.' })

  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0] || null
  const alvo = String(login).trim()
  const digitos = soDigitos(alvo)

  const desde = new Date(Date.now() - 15 * 60 * 1000).toISOString()
  // Trava pela origem: quem fica testando a mesma senha em vários logins
  // diferentes (um erro por login) não era barrado pela trava acima.
  if (ip) {
    const doIp = await lista('login_tentativas', `ip=eq.${encodeURIComponent(ip)}&sucesso=is.false&created_at=gte.${desde}&select=id`)
    if (doIp.length >= 20) {
      return res.status(429).json({ erro: 'Muitas tentativas a partir desta rede. Aguarde 15 minutos e tente de novo.' })
    }
  }

  const casa = (p) => (
    (digitos && soDigitos(p.tel) === digitos) ||
    (digitos && p.cpf && soDigitos(p.cpf) === digitos) ||
    (p.email && p.email.toLowerCase() === alvo.toLowerCase()) ||
    (p.login && p.login === alvo)
  )

  // 1) tabela usuarios  2) tabela membros
  const usuarios = await lista('usuarios')
  let pessoa = usuarios.find(casa)
  let tabela = 'usuarios'
  if (!pessoa) {
    const membros = await lista('membros')
    pessoa = membros.find(casa)
    tabela = 'membros'
  }
  // 3 erros seguidos bloqueiam o acesso. A conta é por pessoa (não importa se
  // ela digitou telefone, CPF ou e-mail). Para um login que não existe a conta
  // é pelo texto digitado, com a mesma resposta — assim não dá para descobrir
  // quem tem cadastro.
  const chave = pessoa ? chaveBloqueio(tabela, pessoa.id) : `x:${digitos || alvo.toLowerCase()}`
  const BLOQUEADO = 'Acesso bloqueado depois de 3 tentativas erradas. Toque em "Esqueci minha senha" para receber um link no seu e-mail. Se não tiver e-mail cadastrado, fale com o secretário da igreja.'
  const errosAntes = await errosDeSenha(chave)
  if (errosAntes >= MAX_ERROS_SENHA) return res.status(423).json({ erro: BLOQUEADO, bloqueado: true })
  const errou = async () => {
    await registrar(chave, false, ip)
    const restam = MAX_ERROS_SENHA - (errosAntes + 1)
    if (restam <= 0) return res.status(423).json({ erro: BLOQUEADO, bloqueado: true })
    return res.status(401).json({ erro: `Login ou senha incorretos. Você ainda tem ${restam} tentativa${restam > 1 ? 's' : ''} antes de bloquear.` })
  }
  if (!pessoa) return errou()

  // Confere a senha: hash novo, senha antiga em texto, ou a padrão 123456
  let ok = false
  let precisaTrocar = false
  if (pessoa.senha_hash) {
    ok = conferirHash(senha, pessoa.senha_hash)
  } else {
    const antiga = pessoa.senha || '123456'
    ok = String(senha) === String(antiga)
    precisaTrocar = true // ainda está com senha fraca/padrão
  }
  if (!ok) return errou()
  if (errosAntes > 0) await liberarBloqueio(chave) // acertou: zera a contagem

  // Acesso encerrado: quem foi inativado não entra mais no sistema.
  if (pessoa.ativo === false) {
    await registrar(alvo, false, ip)
    return res.status(403).json({ erro: 'Seu acesso está inativo. Procure o secretário ou o pastor da igreja.' })
  }

  const perfilBase = tabela === 'usuarios' ? (pessoa.perfil || 'membro') : 'membro'
  const extra = await montarPerfil(pessoa.nome || '', perfilBase)
  await registrar(alvo, true, ip)

  const usuario = {
    id: pessoa.id,
    nome: pessoa.nome,
    nome_exibicao: pessoa.nome_exibicao || null,
    login: pessoa.tel || pessoa.login || alvo,
    membro_id: tabela === 'membros' ? pessoa.id : (pessoa.membro_id || null),
    lgpd_aceito: pessoa.lgpd_aceito || false,
    lgpd_aceito_em: pessoa.lgpd_aceito_em || null,
    trocar_senha: precisaTrocar || pessoa.trocar_senha === true,
    origem: tabela,
    ...extra,
  }

  const token = criarToken({ id: usuario.id, nome: usuario.nome, perfil: usuario.perfil, tabela, membro_id: usuario.membro_id })
  return res.status(200).json({ usuario, token })
}

// Troca de senha (a própria pessoa, já autenticada pelo login antigo)
export async function definirSenha(tabela, id, senhaNova) {
  const hash = gerarHash(senhaNova)
  await banco(`${tabela}?id=eq.${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ senha_hash: hash, trocar_senha: false, senha: null }),
  })
}
