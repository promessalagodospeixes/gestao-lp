// Troca de senha. A pessoa autenticada muda a própria senha;
// pastor e secretário podem redefinir a de outra pessoa.
import { banco, temChave, gerarHash, conferirHash, sessaoConferida, senhaPendente, chaveBloqueio, liberarBloqueio } from './_auth.js'

const MIN = 6

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'method' })
  if (!temChave()) return res.status(500).json({ erro: 'servidor sem chave' })

  const sessao = await sessaoConferida(req, { senhaPendenteOk: true })
  if (!sessao) return res.status(401).json({ erro: 'Sessão expirada. Entre de novo.' })

  const { senhaAtual, senhaNova, alvoId, alvoTabela } = req.body || {}

  // ── Pastor/secretário devolve alguém para a senha padrão ──
  // Para quem esqueceu a senha e não tem e-mail: volta para 123456, destrava o
  // acesso e a pessoa é obrigada a criar a própria senha ao entrar.
  if (req.body?.acao === 'resetar') {
    if (!['pastor', 'secretario'].includes(sessao.perfil)) return res.status(403).json({ erro: 'Só o pastor ou o secretário redefinem a senha de alguém.' })
    if (!alvoId) return res.status(400).json({ erro: 'Faltou dizer de quem.' })
    const tab = alvoTabela === 'usuarios' ? 'usuarios' : 'membros'
    const idAlvo = encodeURIComponent(alvoId)
    const ra = await banco(`${tab}?id=eq.${idAlvo}&select=nome${tab === 'usuarios' ? ',perfil' : ''}`)
    const alvo = ra.ok ? (await ra.json())[0] : null
    if (!alvo) return res.status(404).json({ erro: 'Cadastro não encontrado.' })
    if (sessao.perfil !== 'pastor') {
      let ehPastor = alvo.perfil === 'pastor'
      if (!ehPastor) {
        const rl = await banco(`lideranca?membro_nome=eq.${encodeURIComponent(alvo.nome || '')}&select=cargo`)
        const cargos = rl.ok ? await rl.json() : []
        ehPastor = cargos.some((l) => /pastor/i.test(Array.isArray(l.cargo) ? l.cargo.join(' ') : String(l.cargo || '')))
      }
      if (ehPastor) return res.status(403).json({ erro: 'Só o pastor redefine a própria senha.' })
    }
    const rr = await banco(`${tab}?id=eq.${idAlvo}`, { method: 'PATCH', body: JSON.stringify({ senha_hash: null, senha: null, trocar_senha: true }) })
    if (!rr.ok) return res.status(500).json({ erro: 'Não foi possível redefinir.' })
    await liberarBloqueio(chaveBloqueio(tab, alvoId))
    return res.status(200).json({ ok: true })
  }
  if (!senhaNova || String(senhaNova).length < MIN) {
    return res.status(400).json({ erro: `A senha precisa ter pelo menos ${MIN} caracteres.` })
  }
  if (['123456', '000000', 'senha1', '111111'].includes(String(senhaNova))) {
    return res.status(400).json({ erro: 'Essa senha é fácil demais. Escolha outra.' })
  }

  // Quem ainda não criou a própria senha só pode trocar a dele — não redefine a de ninguém.
  if (alvoId && String(alvoId) !== String(sessao.id) && await senhaPendente(sessao)) {
    return res.status(403).json({ erro: 'Crie a sua senha primeiro.' })
  }

  const ehAdmin = ['pastor', 'secretario'].includes(sessao.perfil)
  const redefinindoOutro = alvoId && String(alvoId) !== String(sessao.id)
  if (redefinindoOutro && !ehAdmin) {
    return res.status(403).json({ erro: 'Você só pode trocar a sua própria senha.' })
  }

  const tabela = redefinindoOutro ? (alvoTabela === 'usuarios' ? 'usuarios' : 'membros') : (sessao.tabela === 'usuarios' ? 'usuarios' : 'membros')
  const id = encodeURIComponent(redefinindoOutro ? alvoId : sessao.id)

  // A senha do pastor só o próprio pastor redefine. Sem isso, o secretário
  // conseguiria trocar a senha do pastor e entrar no lugar dele.
  if (redefinindoOutro && sessao.perfil !== 'pastor') {
    const ra = await banco(`${tabela}?id=eq.${id}&select=nome${tabela === 'usuarios' ? ',perfil' : ''}`)
    const alvo = ra.ok ? (await ra.json())[0] : null
    if (!alvo) return res.status(404).json({ erro: 'Cadastro não encontrado.' })
    let ehPastor = alvo.perfil === 'pastor'
    if (!ehPastor) {
      const rl = await banco(`lideranca?membro_nome=eq.${encodeURIComponent(alvo.nome || '')}&select=cargo`)
      const cargos = rl.ok ? await rl.json() : []
      ehPastor = cargos.some((l) => /pastor/i.test(Array.isArray(l.cargo) ? l.cargo.join(' ') : String(l.cargo || '')))
    }
    if (ehPastor) return res.status(403).json({ erro: 'Só o pastor redefine a própria senha.' })
  }

  // Trocando a própria: confere a senha atual
  if (!redefinindoOutro) {
    const r0 = await banco(`${tabela}?id=eq.${id}&select=senha,senha_hash`)
    const [pessoa] = r0.ok ? await r0.json() : []
    if (!pessoa) return res.status(404).json({ erro: 'Cadastro não encontrado.' })
    const ok = pessoa.senha_hash
      ? conferirHash(senhaAtual, pessoa.senha_hash)
      : String(senhaAtual) === String(pessoa.senha || '123456')
    if (!ok) return res.status(401).json({ erro: 'Senha atual incorreta.' })
  }

  const r = await banco(`${tabela}?id=eq.${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ senha_hash: gerarHash(senhaNova), trocar_senha: false, senha: null }),
  })
  if (!r.ok) return res.status(500).json({ erro: 'Não foi possível salvar a nova senha.' })
  // senha nova (trocada pela pessoa ou redefinida pela liderança): destrava o acesso
  await liberarBloqueio(chaveBloqueio(tabela, redefinindoOutro ? alvoId : sessao.id))
  return res.status(200).json({ ok: true })
}
