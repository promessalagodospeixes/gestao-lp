// Porta única de acesso ao banco. O navegador não fala mais direto com o Supabase:
// manda a operação para cá, o servidor confere quem é a pessoa e só então executa.
import { banco, temChave, sessaoConferida, tokenRenovado, guardarArquivo, urlPublica, montarCodigoRecibo, gerarHash } from './_auth.js'
import { enviarEmail } from './_resend.js'
import { htmlParabens, nomeBonito } from './_aniversario.js'
import { espacoTrabalho } from './_espaco.js'

// Tabelas que o sistema usa (lista fechada — nada fora disso é aceito)
const TABELAS = new Set([
  'membros', 'usuarios', 'gestores', 'funcoes', 'lideranca', 'agenda', 'avisos', 'musicas',
  'pregacoes', 'escala_preg', 'series', 'series_subtemas', 'financeiro', 'escalas', 'escalas_eb',
  'escalas_lv', 'setlists', 'ocorrencias', 'solicitacoes', 'devocionais', 'devocionais_respostas',
  'ministerios', 'atas', 'lembretes', 'cultos_especiais', 'site_config', 'envios_email',
  'fichas_membro', 'auditoria', 'eb_licoes', 'eb_aulas',
  'fin_contas', 'fin_meses', 'fin_contribuicoes', 'fin_despesas', 'fin_depositos', 'fin_config',
  'fin_notas',
  'cantina_lancamentos', 'cantina_notas',
  'confirmacoes', 'pedidos_oracao',
  'matriculas', 'presenca_eb', 'presenca_culto',
  'membros_registros',
])

// Só pastor e secretário mexem nessas
const SO_ADMIN = new Set(['membros', 'usuarios', 'gestores', 'lideranca', 'financeiro', 'atas', 'fichas_membro', 'site_config', 'ocorrencias', 'membros_registros'])

// Dados internos da liderança: fechados também para LER (só pastor/secretário).
// A escrita já é barrada acima; aqui a trava vale na consulta.
//  - usuarios: lista de contas do sistema
//  - ocorrencias: anotações internas sobre membros
//  - auditoria: o registro de quem fez o quê (a inserção continua liberada:
//    todo mundo grava o próprio rastro; só a LEITURA é da liderança)
//  - membros_registros: notificação e ordenação ministerial, histórico e
//    processo disciplinar de cada membro
const SO_ADMIN_SELECT = new Set(['usuarios', 'ocorrencias', 'auditoria', 'membros_registros'])

// Fechadas até para LER (trazem dado pessoal de terceiros): pedidos de oração do
// site guardam contato de quem pediu. Só pastor/secretário enxergam.
const SO_ADMIN_LEITURA = new Set(['pedidos_oracao'])

// Tesouraria: quem deu quanto é o dado mais sensível do sistema, então aqui a
// trava vale para LER também, não só para escrever.
// Quem entra NÃO está decidido no código: é o que o pastor configurou na aba
// Gestores (a página 'financeiro'). Consultado a cada acesso — tirou lá, caiu aqui.
const SO_TESOURARIA = new Set(['fin_contas', 'fin_meses', 'fin_contribuicoes', 'fin_despesas', 'fin_depositos', 'fin_config', 'fin_notas', 'cantina_lancamentos', 'cantina_notas', 'financeiro'])

// Quem pode mexer numa página é o que o pastor marcou na aba Gestores.
// Consultado a cada acesso: tirou lá, cai aqui na hora.
async function podePagina(sessao, pagina) {
  if (sessao?.perfil === 'pastor') return true
  const nome = sessao?.nome
  if (!nome) return false
  try {
    const r = await banco('gestores?select=permissoes&limit=1')
    if (!r.ok) return false
    const g = (await r.json())[0]
    const perms = g?.permissoes
      ? (typeof g.permissoes === 'object' ? g.permissoes : JSON.parse(g.permissoes || '{}'))
      : {}
    const paginas = perms[nome]
    return Array.isArray(paginas) && paginas.includes(pagina)
  } catch (e) {
    console.error('permissao', pagina, e)
    return false
  }
}

const podeTesouraria = (s) => podePagina(s, 'financeiro')
// Ninguém apaga pelo sistema (histórico é sagrado)
const NUNCA_APAGA = new Set(['auditoria', 'login_tentativas'])
// Campos que nunca voltam para o navegador
const CAMPOS_PROIBIDOS = ['senha', 'senha_hash']
// Dados pessoais que só a liderança (pastor/secretária) enxerga. Para os demais,
// o nome e o telefone continuam (precisam para contato nas escalas), mas CPF e
// endereço completo ficam escondidos.
// (trocar_senha entra aqui porque revela quem ainda está com a senha inicial.)
const SENSIVEL_PESSOAL = ['cpf', 'rg', 'endereco', 'numero', 'complemento', 'bairro', 'cep', 'tel_fixo', 'pcd', 'trocar_senha', 'lgpd_aceito', 'lgpd_aceito_em']
// Pastas de foto do site (lista fechada: ninguem inventa caminho)
const PASTAS_FOTO = new Set(['capa','agenda','familia','galeria','mensagens','reels','sobre'])

const ehAdmin = (s) => ['pastor', 'secretario'].includes(s?.perfil)

// Para quem não é da liderança nem tem a página Membros liberada, o cadastro
// dos outros volta só com o necessário para escala e contato.
const SENSIVEL_FICHA = ['nome_mae', 'nome_pai', 'naturalidade', 'estado_civil', 'profissao', 'escolaridade',
  'rg_emissor', 'inativo_motivo', 'inativo_obs', 'igreja_anterior', 'como_conheceu', 'batismo_local',
  'pastor_batismo', 'cidade', 'uf', 'pais', 'nacionalidade', 'curso', 'pais_promessistas', 'origem',
  'meio_alcance', 'origem_denominacao', 'recebido_em', 'batismo_es_data', 'membro_desde']

// ── Quem pode ESCREVER em cada tabela ──
// Pastor e secretário escrevem em tudo (menos o que tem trava própria). Para os
// demais, o servidor repete a mesma regra que a tela mostra — antes só a tela
// escondia o botão, e quem soubesse chamar o servidor direto conseguia alterar.
//   paginas: páginas liberadas pelo pastor em Gestores
//   perfis:  perfis que já nascem com esse direito
//   lider:   líder de ministério (cria evento do próprio ministério na agenda)
//   inserir: qualquer pessoa logada pode CRIAR (mas não alterar nem apagar)
const GESTOR_LOUVOR = ['gestor-vocal', 'gestor-instrumental']
const PAG_LOUVOR = ['escala-louvor', 'louvor', 'louvor-vocal', 'louvor-instrumental']
const ESCRITA = {
  escalas: {}, cultos_especiais: {}, escala_preg: {}, pregacoes: {}, series: {}, series_subtemas: {},
  avisos: {}, confirmacoes: {}, envios_email: {},
  escalas_lv: { paginas: PAG_LOUVOR, perfis: GESTOR_LOUVOR },
  setlists: { paginas: PAG_LOUVOR, perfis: GESTOR_LOUVOR },
  musicas: { paginas: ['musicas', ...PAG_LOUVOR], perfis: GESTOR_LOUVOR },
  escalas_eb: { paginas: ['escala-eb'], perfis: ['professor'] },
  eb_licoes: { paginas: ['escala-eb'], perfis: ['professor'] },
  eb_aulas: { paginas: ['escala-eb', 'chamada'], perfis: ['professor'] },
  devocionais: { perfis: ['professor'] },
  devocionais_respostas: { inserir: true },
  funcoes: { paginas: ['funcoes'] },
  lembretes: { paginas: ['funcoes'] },
  agenda: { lider: true },
  ministerios: { lider: true, paginas: ['lideranca'] },
  solicitacoes: { inserir: true },
  auditoria: { inserir: true, soInserir: true },
}

async function ehLiderMinisterio(sessao) {
  if (!sessao?.nome) return false
  try {
    const r = await banco(`lideranca?membro_nome=eq.${encodeURIComponent(sessao.nome)}&select=ministerio`)
    return r.ok && (await r.json()).some((l) => !!l.ministerio)
  } catch { return false }
}

async function podeEscrever(sessao, tabela, acao) {
  const regra = ESCRITA[tabela]
  if (!regra) return true // tabelas com trava própria (tesouraria, presença, SO_ADMIN...) já foram conferidas
  if (regra.soInserir && acao !== 'insert') return false
  if (regra.inserir && acao === 'insert') return true
  if (ehAdmin(sessao)) return true
  if (regra.perfis?.includes(sessao?.perfil)) return true
  for (const pg of regra.paginas || []) if (await podePagina(sessao, pg)) return true
  if (regra.lider && (await ehLiderMinisterio(sessao))) return true
  return false
}

// A ordem da consulta só aceita "coluna" ou "coluna.asc/desc" (uma ou mais,
// separadas por vírgula). Sem isso dava para pendurar filtros escondidos aqui.
const ORDEM_OK = /^[a-z_0-9]+(\.(asc|desc))?(,[a-z_0-9]+(\.(asc|desc))?)*$/

// Presença e matrícula (Escola Bíblica + culto). Frequência é dado sensível de
// pessoas, então a leitura também é fechada.
//  - ESCREVER (marcar chamada / matricular): admin ou quem tem a página 'chamada'.
//  - LER (painel de frequência): admin, ou a página 'frequencia', ou quem faz a chamada.
const PRESENCA = new Set(['matriculas', 'presenca_eb', 'presenca_culto'])
const podeChamada = async (s) => ehAdmin(s) || (await podePagina(s, 'chamada'))
const podeFrequencia = async (s) => ehAdmin(s) || (await podePagina(s, 'frequencia')) || (await podePagina(s, 'chamada'))

function limpar(dado) {
  if (Array.isArray(dado)) return dado.map(limpar)
  if (dado && typeof dado === 'object') {
    const copia = { ...dado }
    for (const c of CAMPOS_PROIBIDOS) delete copia[c]
    return copia
  }
  return dado
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'method' })
  if (!temChave()) return res.status(500).json({ erro: 'servidor sem SUPABASE_SERVICE_KEY' })

  const sessao = await sessaoConferida(req)
  if (!sessao) return res.status(401).json({ erro: 'Sessão expirada. Entre de novo.' })

  // Acesso encerrado na hora: se o membro foi inativado, a sessão aberta para de
  // valer na ação seguinte (não espera os 30 dias do token vencer).
  if (sessao.tabela === 'membros' && sessao.id != null && sessao.perfil !== 'pastor') {
    try {
      const rAtivo = await banco(`membros?id=eq.${encodeURIComponent(sessao.id)}&select=ativo&limit=1`)
      if (rAtivo.ok) {
        const linha = (await rAtivo.json())[0]
        if (linha && linha.ativo === false) {
          return res.status(401).json({ erro: 'Seu acesso foi encerrado. Procure o secretário ou o pastor da igreja.' })
        }
      }
    } catch { /* se a checagem falhar, não tranca o sistema para todos */ }
  }

  // vai junto na resposta quando estiver perto de vencer; o navegador guarda e segue logado
  const renovado = tokenRenovado(sessao)

  const { acao, tabela, filtros, dados, id, conflito, ordem, limite } = req.body || {}

  // Espaço de Trabalho (quadros por evento): tem as próprias travas, em _espaco.js.
  if (typeof acao === 'string' && acao.startsWith('et_')) return espacoTrabalho(req, res, sessao, renovado)

  // Parabenizar por e-mail (botão manual na aba Aniversariantes). Só pastor/secretário.
  if (acao === 'parabenizar') {
    if (!ehAdmin(sessao)) return res.status(403).json({ erro: 'Sem permissão.' })
    const mid = parseInt(req.body?.membro_id, 10)
    if (!Number.isInteger(mid)) return res.status(400).json({ erro: 'membro inválido' })
    const r = await banco(`membros?id=eq.${mid}&select=nome,email,ativo,nascimento&limit=1`)
    if (!r.ok) return res.status(500).json({ erro: 'Operação recusada pelo banco.' })
    const m = (await r.json())[0]
    if (!m) return res.status(404).json({ erro: 'Membro não encontrado.' })
    if (m.ativo === false) return res.status(400).json({ erro: 'Esse cadastro está inativo.' })
    if (!m.email) return res.status(400).json({ erro: `${nomeBonito(m.nome)} não tem e-mail cadastrado.` })
    const token = process.env.RESEND_API_KEY
    if (!token) return res.status(500).json({ erro: 'Envio de e-mail não configurado.' })
    const env = await enviarEmail(token, m.email, `🎉 Feliz aniversário, ${nomeBonito(m.nome).split(' ')[0]}!`, htmlParabens(m))
    if (!env.ok) return res.status(502).json({ erro: `Não foi possível enviar: ${env.motivo}` })
    return res.status(200).json({ ok: true, email: m.email, ...(renovado ? { token: renovado } : {}) })
  }

  // Foto do site: passa por aqui para o navegador não precisar de chave do Storage.
  // (Fica junto do banco porque o plano da Vercel limita o número de funções.)
  if (acao === 'foto') {
    if (!ehAdmin(sessao)) return res.status(403).json({ erro: 'Sem permissão para trocar fotos.' })
    const pasta = String(req.body.pasta || '')
    if (!PASTAS_FOTO.has(pasta)) return res.status(400).json({ erro: 'pasta inválida' })
    const base64 = String(req.body.base64 || '')
    if (!base64) return res.status(400).json({ erro: 'arquivo vazio' })
    const bytes = Buffer.from(base64, 'base64')
    if (!bytes.length) return res.status(400).json({ erro: 'arquivo inválido' })
    if (bytes.length > 6 * 1024 * 1024) return res.status(413).json({ erro: 'Foto muito grande (máx. 6 MB).' })
    const nome = `${pasta}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`
    const r = await guardarArquivo('site', nome, bytes, 'image/jpeg')
    if (!r.ok) {
      console.error('foto', r.status, (await r.text()).slice(0, 200))
      return res.status(500).json({ erro: 'Não foi possível salvar a foto.' })
    }
    return res.status(200).json({ ok: true, url: urlPublica('site', nome) })
  }

  // ── O próprio cadastro ──
  // O membro comum não escreve na tabela de membros (é da secretaria), mas pode
  // corrigir o PRÓPRIO contato e aceitar o termo de privacidade. O dono é o da
  // sessão — não existe jeito de mexer no cadastro de outra pessoa por aqui.
  if (acao === 'meu_perfil') {
    const meuId = sessao?.membro_id
    if (!meuId) return res.status(400).json({ erro: 'Sua conta não está ligada a um cadastro de membro.' })
    const entrada = (dados && typeof dados === 'object') ? dados : {}
    const patch = {}
    for (const c of ['tel', 'email', 'nome_exibicao']) {
      if (c in entrada) patch[c] = entrada[c] == null ? null : (String(entrada[c]).trim().slice(0, 160) || null)
    }
    if (entrada.lgpd_aceito === true) { patch.lgpd_aceito = true; patch.lgpd_aceito_em = new Date().toISOString() }
    if (!Object.keys(patch).length) return res.status(400).json({ erro: 'nada para salvar' })
    // Telefone e e-mail são o login: não podem ser iguais aos de outra pessoa.
    if (patch.tel || patch.email) {
      const so = (t) => String(t || '').replace(/\D/g, '')
      const ro = await banco('membros?select=id,tel,email&limit=5000')
      const outros = (ro.ok ? await ro.json() : []).filter((m) => String(m.id) !== String(meuId))
      if (patch.tel && so(patch.tel) && outros.some((m) => so(m.tel) === so(patch.tel))) {
        return res.status(400).json({ erro: 'Esse telefone já está no cadastro de outra pessoa.' })
      }
      if (patch.email && outros.some((m) => (m.email || '').toLowerCase() === patch.email.toLowerCase())) {
        return res.status(400).json({ erro: 'Esse e-mail já está no cadastro de outra pessoa.' })
      }
    }
    const ru = await banco(`membros?id=eq.${encodeURIComponent(meuId)}`, {
      method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch),
    })
    if (!ru.ok) return res.status(500).json({ erro: 'Não foi possível salvar.' })
    return res.status(200).json({ ok: true, dados: patch, ...(renovado ? { token: renovado } : {}) })
  }

  // ── Os dízimos da própria pessoa ──
  // O membro não enxerga a tesouraria, mas tem direito ao que é dele. Aqui o
  // filtro é o dono da sessão: não existe jeito de pedir os dízimos de outro.
  if (acao === 'meus_dizimos') {
    const meuId = sessao?.membro_id
    if (!meuId) return res.status(200).json({ dados: [], config: null })
    const [rc, rk, rcfg] = await Promise.all([
      banco(`fin_contribuicoes?membro_id=eq.${encodeURIComponent(meuId)}&codigo_recibo=not.is.null&select=id,data,mes_ref,valor,recibo,codigo_recibo,forma,conta_id,validado_em&order=data.desc&limit=2000`),
      banco('fin_contas?papel=eq.dizimo&lado=eq.R&select=id'),
      banco('fin_config?id=eq.1&select=igreja_codigo,igreja_nome,convencao_nome,convencao_cnpj,pastor_nome,tesoureiro_nome'),
    ])
    if (!rc.ok) return res.status(200).json({ dados: [], config: null })
    const todas = await rc.json()
    const idsDizimo = new Set((rk.ok ? await rk.json() : []).map((c) => c.id))
    const config = rcfg.ok ? (await rcfg.json())[0] || null : null
    // Só dízimo: oferta não tem dono, não gera recibo nominal.
    const dados = todas.filter((c) => idsDizimo.has(c.conta_id))
    return res.status(200).json({ dados, config, ...(renovado ? { token: renovado } : {}) })
  }

  // ── Assinar o mês ──
  // Igual à ata: duas assinaturas. O tesoureiro assina que conferiu, o pastor
  // assina que aprovou. Com as duas, o mês fecha e os recibos nascem.
  // A trava mora aqui, no servidor — a tela só mostra o que já foi decidido.
  if (acao === 'assinar_mes') {
    if (!(await podeTesouraria(sessao))) return res.status(403).json({ erro: 'Sem permissão.' })
    const ref = String(req.body.ref || '')
    if (!/^\d{4}-\d{2}-01$/.test(ref)) return res.status(400).json({ erro: 'mês inválido' })

    const rm = await banco(`fin_meses?ref=eq.${ref}&select=*`)
    const mes = rm.ok ? (await rm.json())[0] : null
    if (!mes) return res.status(400).json({ erro: 'Mês ainda não existe. Lance algo antes.' })
    if (mes.status === 'fechado') return res.status(400).json({ erro: 'Mês já está fechado.' })

    const ehPastor = sessao.perfil === 'pastor'
    const campo = ehPastor ? 'assinatura_pastor' : 'assinatura_tesoureiro'
    if (mes[campo]) return res.status(400).json({ erro: 'Você já assinou este mês.' })

    const agora = new Date().toISOString()
    const patch = { [campo]: agora, [`${campo}_nome`]: sessao.nome || null }

    // Com as duas assinaturas, fecha.
    const pastorOk = ehPastor ? agora : mes.assinatura_pastor
    const tesourOk = ehPastor ? mes.assinatura_tesoureiro : agora
    const fechou = !!(pastorOk && tesourOk)
    if (fechou) { patch.status = 'fechado'; patch.fechado_em = agora; patch.fechado_por = sessao.id || null }

    const ru = await banco(`fin_meses?ref=eq.${ref}`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch),
    })
    if (!ru.ok) return res.status(500).json({ erro: 'Não foi possível assinar.' })
    const atualizado = (await ru.json())[0]
    return res.status(200).json({
      ok: true, mes: atualizado, fechou,
      quem: ehPastor ? 'pastor' : 'tesoureiro',
      ...(renovado ? { token: renovado } : {}),
    })
  }

  // ── Reabrir o mês: SÓ O PASTOR ──
  // Às vezes precisa ajustar depois de fechado. Mas quem destrava é só ele:
  // não adianta o tesoureiro querer mexer sozinho no que já foi aprovado.
  if (acao === 'reabrir_mes') {
    if (sessao?.perfil !== 'pastor') {
      return res.status(403).json({ erro: 'Só o pastor pode reabrir um mês fechado.' })
    }
    const ref = String(req.body.ref || '')
    if (!/^\d{4}-\d{2}-01$/.test(ref)) return res.status(400).json({ erro: 'mês inválido' })
    const motivo = String(req.body.motivo || '').trim()
    if (motivo.length < 5) return res.status(400).json({ erro: 'Escreva o motivo da reabertura.' })

    const ru = await banco(`fin_meses?ref=eq.${ref}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        status: 'aberto',
        assinatura_pastor: null, assinatura_pastor_nome: null,
        assinatura_tesoureiro: null, assinatura_tesoureiro_nome: null,
        fechado_em: null, fechado_por: null,
        reaberto_em: new Date().toISOString(),
        reaberto_por_nome: sessao.nome || null,
        reaberto_motivo: motivo,
      }),
    })
    if (!ru.ok) return res.status(500).json({ erro: 'Não foi possível reabrir.' })
    // Fica registrado na auditoria: reabrir mês fechado não passa despercebido.
    await banco('auditoria', {
      method: 'POST',
      body: JSON.stringify({
        usuario_nome: sessao.nome || 'Sistema', usuario_id: sessao.id || null,
        acao: 'REABRIU', detalhes: `[Financeiro] Reabriu ${ref} — motivo: ${motivo}`,
      }),
    }).catch(() => {})
    return res.status(200).json({ ok: true, mes: (await ru.json())[0], ...(renovado ? { token: renovado } : {}) })
  }

  // ── Panorama dos dizimistas ──
  // Quem dízima, quem parou, quem nunca deu. Cruza os dízimos (só os que têm
  // dono, membro_id) com o cadastro de membros. Dado sensível: fechado como o resto.
  if (acao === 'panorama_dizimistas') {
    if (!(await podeTesouraria(sessao))) return res.status(403).json({ erro: 'Sem permissão.' })
    const [rc, rk, rm] = await Promise.all([
      banco('fin_contribuicoes?select=membro_id,mes_ref,valor,estornado_em,conta_id&limit=100000'),
      banco('fin_contas?papel=eq.dizimo&lado=eq.R&select=id'),
      banco('membros?select=id,nome,ativo,batizado,tel&limit=5000'),
    ])
    const idsDizimo = new Set((rk.ok ? await rk.json() : []).map((c) => c.id))
    const contrib = (rc.ok ? await rc.json() : [])
      .filter((c) => c.membro_id && !c.estornado_em && idsDizimo.has(c.conta_id))
    const membros = rm.ok ? await rm.json() : []

    const porMembro = new Map()
    for (const c of contrib) {
      if (!porMembro.has(c.membro_id)) porMembro.set(c.membro_id, { meses: new Set(), total: 0, ultimo: null })
      const g = porMembro.get(c.membro_id)
      g.meses.add(String(c.mes_ref).slice(0, 7))
      g.total += Number(c.valor) || 0
      if (!g.ultimo || c.mes_ref > g.ultimo) g.ultimo = c.mes_ref
    }

    const dados = membros.map((m) => {
      const g = porMembro.get(m.id)
      return {
        id: m.id, nome: m.nome, ativo: m.ativo, batizado: m.batizado, tel: m.tel || null,
        meses_com_dizimo: g ? g.meses.size : 0,
        total: g ? Math.round(g.total * 100) / 100 : 0,
        ultimo_mes: g ? g.ultimo : null,
      }
    })
    return res.status(200).json({ dados, ...(renovado ? { token: renovado } : {}) })
  }

  // ── Estornar um recibo já emitido ──
  // Não apaga (a pessoa tem o papel, a Região tem a via). Marca como cancelado,
  // com motivo, e para de contar. Fica no histórico e no cadastro da pessoa.
  if (acao === 'estornar') {
    if (!(await podeTesouraria(sessao))) return res.status(403).json({ erro: 'Sem permissão.' })
    const alvo = req.body.id
    const motivo = String(req.body.motivo || '').trim()
    if (!alvo) return res.status(400).json({ erro: 'sem id' })
    if (motivo.length < 5) return res.status(400).json({ erro: 'Escreva o motivo do estorno.' })

    const rc = await banco(`fin_contribuicoes?id=eq.${encodeURIComponent(alvo)}&select=codigo_recibo,mes_ref,valor`)
    const c = rc.ok ? (await rc.json())[0] : null
    if (!c) return res.status(404).json({ erro: 'lançamento não encontrado' })

    // Só faz sentido estornar o que já virou recibo. O resto edita/apaga normal.
    if (!c.codigo_recibo) return res.status(400).json({ erro: 'Ainda não é recibo. Use editar ou apagar.' })

    const ru = await banco(`fin_contribuicoes?id=eq.${encodeURIComponent(alvo)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        estornado_em: new Date().toISOString(),
        estornado_por: sessao.id || null,
        estorno_motivo: motivo,
      }),
    })
    if (!ru.ok) return res.status(500).json({ erro: 'Não foi possível estornar.' })
    await banco('auditoria', {
      method: 'POST',
      body: JSON.stringify({
        usuario_nome: sessao.nome || 'Sistema', usuario_id: sessao.id || null,
        acao: 'ESTORNOU', detalhes: `[Financeiro] Estornou recibo ${c.codigo_recibo} (${c.mes_ref}) — motivo: ${motivo}`,
      }),
    }).catch(() => {})
    return res.status(200).json({ ok: true, contribuicao: (await ru.json())[0], ...(renovado ? { token: renovado } : {}) })
  }

  // ── Validar o mês: é aqui que os recibos nascem ──
  // Enquanto o mês está aberto, nada tem código. Quando o tesoureiro confere
  // tudo e valida, cada dízimo ganha um número sequencial (continuando o talão)
  // e um código que não se repete e não se transfere.
  if (acao === 'validar_recibos') {
    if (!(await podeTesouraria(sessao))) return res.status(403).json({ erro: 'Sem permissão.' })
    const ref = String(req.body.ref || '')
    if (!/^\d{4}-\d{2}-01$/.test(ref)) return res.status(400).json({ erro: 'mês inválido' })

    const rcfg = await banco('fin_config?id=eq.1&select=*')
    const cfg = rcfg.ok ? (await rcfg.json())[0] : null
    if (!cfg) return res.status(500).json({ erro: 'Configuração da igreja não encontrada.' })

    const rk = await banco('fin_contas?papel=eq.dizimo&lado=eq.R&select=id')
    const idsDizimo = new Set((rk.ok ? await rk.json() : []).map((c) => c.id))

    const rc = await banco(`fin_contribuicoes?mes_ref=eq.${ref}&codigo_recibo=is.null&select=id,valor,membro_id,nome,conta_id,recibo&order=id`)
    const pendentes = (rc.ok ? await rc.json() : []).filter((c) => idsDizimo.has(c.conta_id))
    if (!pendentes.length) return res.status(200).json({ ok: true, gerados: 0 })

    const competencia = ref.slice(0, 4) + ref.slice(5, 7)
    let numero = Number(cfg.proximo_recibo) || 1
    const agora = new Date().toISOString()
    let gerados = 0

    for (const c of pendentes) {
      const codigo = montarCodigoRecibo({
        igreja: cfg.igreja_codigo, competencia, numero,
        membroId: c.membro_id, valor: c.valor,
      })
      const r = await banco(`fin_contribuicoes?id=eq.${c.id}&codigo_recibo=is.null`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        // O campo `recibo` é o número do talão de papel da Região e fica como
        // está. A numeração do sistema é outra, de propósito: 6 dígitos, fora
        // da faixa regional, para nunca colidir com o talão de outra igreja.
        body: JSON.stringify({
          codigo_recibo: codigo,
          validado_em: agora,
          validado_por: sessao.id || null,
        }),
      })
      if (r.ok && (await r.json()).length) { numero++; gerados++ }
    }

    await banco('fin_config?id=eq.1', { method: 'PATCH', body: JSON.stringify({ proximo_recibo: numero }) })
    return res.status(200).json({ ok: true, gerados, proximo: numero, ...(renovado ? { token: renovado } : {}) })
  }

  // ── Arquivar o ano: apaga só as FOTOS das notas daquele ano ──
  // A chave/link fica (é texto, pesa nada). A foto some para liberar espaço,
  // depois que a pessoa já baixou o PDF do ano. Nada é apagado sozinho: só
  // acontece quando o financeiro pede aqui, e fica registrado na auditoria.
  if (acao === 'limpar_notas_ano') {
    if (!(await podeTesouraria(sessao))) return res.status(403).json({ erro: 'Sem permissão.' })
    const anoAlvo = parseInt(req.body.ano, 10)
    if (!anoAlvo || anoAlvo < 2020 || anoAlvo > 2100) return res.status(400).json({ erro: 'ano inválido' })
    const ru = await banco(`fin_notas?ano=eq.${anoAlvo}&foto=not.is.null`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ foto: null }),
    })
    if (!ru.ok) return res.status(500).json({ erro: 'Não foi possível limpar as fotos.' })
    const limpas = (await ru.json()).length
    await banco('auditoria', {
      method: 'POST',
      body: JSON.stringify({
        usuario_nome: sessao.nome || 'Sistema', usuario_id: sessao.id || null,
        acao: 'ARQUIVOU', detalhes: `[Financeiro] Apagou ${limpas} foto(s) de nota de ${anoAlvo} (chaves mantidas)`,
      }),
    }).catch(() => {})
    return res.status(200).json({ ok: true, limpas, ...(renovado ? { token: renovado } : {}) })
  }

  if (!TABELAS.has(tabela)) return res.status(400).json({ erro: 'tabela não permitida' })

  // Tesouraria é fechada por completo: nem ler.
  if (SO_TESOURARIA.has(tabela) && !(await podeTesouraria(sessao))) {
    return res.status(403).json({ erro: 'Sem permissão.' })
  }

  // Pedidos de oração: fechado para ler e escrever (só pastor/secretário).
  if (SO_ADMIN_LEITURA.has(tabela) && !ehAdmin(sessao)) {
    return res.status(403).json({ erro: 'Sem permissão.' })
  }

  // Foto da nota fiscal, UMA de cada vez (sob demanda). As fotos são pesadas
  // (vários MB); nunca voltam na listagem do mês — só quando a pessoa clica para
  // ver. (O cliente manda tabela:'fin_notas', então a trava de tesouraria acima vale.)
  if (acao === 'nota_foto') {
    const did = parseInt(req.body?.despesa_id, 10)
    if (!Number.isInteger(did)) return res.status(400).json({ erro: 'despesa inválida' })
    const rf = await banco(`fin_notas?despesa_id=eq.${did}&select=foto&limit=1`)
    if (!rf.ok) return res.status(500).json({ erro: 'Operação recusada pelo banco.' })
    const row = (await rf.json())[0]
    return res.status(200).json({ foto: row?.foto || null, ...(renovado ? { token: renovado } : {}) })
  }

  // Foto da nota da CANTINA (mesma ideia do oficial, sob demanda). A cantina é
  // fechada pela mesma permissão do financeiro (SO_TESOURARIA), conferida abaixo.
  if (acao === 'cantina_nota_foto') {
    if (!(await podeTesouraria(sessao))) return res.status(403).json({ erro: 'Sem permissão.' })
    const lid = parseInt(req.body?.lancamento_id, 10)
    if (!Number.isInteger(lid)) return res.status(400).json({ erro: 'lançamento inválido' })
    const rf = await banco(`cantina_notas?lancamento_id=eq.${lid}&select=foto&limit=1`)
    if (!rf.ok) return res.status(500).json({ erro: 'Operação recusada pelo banco.' })
    const row = (await rf.json())[0]
    return res.status(200).json({ foto: row?.foto || null, ...(renovado ? { token: renovado } : {}) })
  }

  const escrita = ['insert', 'update', 'upsert', 'delete'].includes(acao)
  // Secretaria (atas): quem escreve é quem o pastor liberou em Gestores.
  if (escrita && tabela === 'atas') {
    if (!ehAdmin(sessao) && !(await podePagina(sessao, 'atas'))) {
      return res.status(403).json({ erro: 'Você não tem permissão para alterar isso.' })
    }
  } else if (escrita && SO_ADMIN.has(tabela) && !ehAdmin(sessao)) {
    return res.status(403).json({ erro: 'Você não tem permissão para alterar isso.' })
  }
  // Demais tabelas: a mesma regra da tela, agora conferida aqui também.
  if ((escrita || acao === 'updateOnde') && !(await podeEscrever(sessao, tabela, acao))) {
    return res.status(403).json({ erro: 'Você não tem permissão para alterar isso.' })
  }
  // Senha nunca entra em texto: se vier no cadastro (tela Usuários), o servidor
  // guarda só o embaralhado. E ninguém grava um "senha_hash" pronto por aqui.
  if (escrita && dados && typeof dados === 'object') {
    for (const d of (Array.isArray(dados) ? dados : [dados])) {
      if (!d || typeof d !== 'object') continue
      delete d.senha_hash
      if ('senha' in d) {
        const texto = String(d.senha || '')
        delete d.senha
        if (texto && (tabela === 'usuarios' || tabela === 'membros')) {
          d.senha_hash = gerarHash(texto)
          d.trocar_senha = true
        }
      }
    }
  }
  if (acao === 'delete' && NUNCA_APAGA.has(tabela)) {
    return res.status(403).json({ erro: 'Este registro não pode ser apagado.' })
  }
  // Fechamento e assinatura só mudam pelas ações próprias (assinar_mes /
  // reabrir_mes), que conferem quem é. Pela via comum, esses campos são intocáveis.
  if (tabela === 'fin_meses' && ['update', 'insert', 'upsert'].includes(acao)) {
    const proibidos = ['status', 'assinatura_pastor', 'assinatura_pastor_nome',
      'assinatura_tesoureiro', 'assinatura_tesoureiro_nome', 'fechado_em', 'fechado_por']
    const corpo = Array.isArray(dados) ? dados : [dados || {}]
    if (corpo.some(d => proibidos.some(c => c in (d || {})))) {
      return res.status(403).json({ erro: 'O fechamento do mês só muda pela assinatura.' })
    }
  }
  // Recibo entregue não some nem muda de valor. A pessoa já tem o papel na mão
  // e a Região já recebeu a via dela — apagar aqui criaria um buraco na numeração.
  if (tabela === 'fin_contribuicoes' && ['delete', 'update'].includes(acao)) {
    const r = await banco(`fin_contribuicoes?id=eq.${encodeURIComponent(id)}&select=codigo_recibo`)
    const atual = r.ok ? (await r.json())[0] : null
    if (atual?.codigo_recibo) {
      return res.status(403).json({
        erro: `Recibo ${atual.codigo_recibo} já foi emitido. Para corrigir, lance um estorno — não apague.`,
      })
    }
  }
  // Dados pessoais completos: só admin lê fichas
  if (acao === 'select' && tabela === 'fichas_membro' && !ehAdmin(sessao)) {
    return res.status(403).json({ erro: 'Sem permissão.' })
  }
  // Leitura restrita à liderança (contas, ocorrências, auditoria).
  if (acao === 'select' && SO_ADMIN_SELECT.has(tabela) && !ehAdmin(sessao)) {
    return res.status(403).json({ erro: 'Sem permissão.' })
  }
  // Atas (secretaria): lê quem é admin ou tem a página 'atas' liberada em Gestores.
  if (acao === 'select' && tabela === 'atas' && !ehAdmin(sessao) && !(await podePagina(sessao, 'atas'))) {
    return res.status(403).json({ erro: 'Sem permissão.' })
  }
  // Presença e matrícula: escreve quem faz a chamada; lê quem vê a frequência.
  // O professor faz a chamada da própria Escola Bíblica (presenca_eb);
  // culto e matrícula continuam com admin ou quem o pastor liberou em 'chamada'.
  if (PRESENCA.has(tabela)) {
    const ehProf = sessao?.perfil === 'professor'
    if (escrita) {
      const ok = (tabela === 'presenca_eb' && ehProf) || (await podeChamada(sessao))
      if (!ok) return res.status(403).json({ erro: 'Sem permissão para registrar presença.' })
    }
    if (acao === 'select' && !ehProf && !(await podeFrequencia(sessao))) {
      return res.status(403).json({ erro: 'Sem permissão.' })
    }
  }

  try {
    let caminho = tabela
    let opcoes = {}

    if (acao === 'select') {
      const partes = ['select=*']
      // Só aceita nomes de coluna de verdade como filtro (evita injetar outros
      // parâmetros na consulta). O valor já vai codificado.
      // Também não deixa filtrar por senha nem (para quem não é liderança) por
      // CPF/endereço: mesmo sem ver o campo, o filtro serviria para "adivinhar".
      const pessoal = tabela === 'membros' || tabela === 'usuarios'
      Object.entries(filtros || {}).forEach(([k, v]) => {
        if (!/^[a-z_0-9]+$/.test(k)) return
        if (CAMPOS_PROIBIDOS.includes(k)) return
        if (pessoal && !ehAdmin(sessao) && (SENSIVEL_PESSOAL.includes(k) || SENSIVEL_FICHA.includes(k))) return
        partes.push(`${k}=eq.${encodeURIComponent(v)}`)
      })
      if (ordem) {
        if (!ORDEM_OK.test(String(ordem))) return res.status(400).json({ erro: 'ordem inválida' })
        partes.push(`order=${ordem}`)
      }
      partes.push(`limit=${Math.min(Number(limite) || 5000, 5000)}`)
      caminho += `?${partes.join('&')}`
    } else if (acao === 'insert') {
      opcoes = { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(dados) }
    } else if (acao === 'update') {
      caminho += `?id=eq.${encodeURIComponent(id)}`
      opcoes = { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(dados) }
    } else if (acao === 'upsert') {
      caminho += `?on_conflict=${encodeURIComponent(conflito || 'id')}`
      opcoes = {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify(dados),
      }
    } else if (acao === 'updateOnde') {
      // troca em massa por um campo (usado ao renomear alguém em todas as escalas)
      if (!ehAdmin(sessao)) return res.status(403).json({ erro: 'Sem permissão.' })
      const campo = String(req.body.campo || '')
      if (!/^[a-z_0-9]+$/.test(campo)) return res.status(400).json({ erro: 'campo inválido' })
      caminho += `?${campo}=eq.${encodeURIComponent(req.body.valor)}`
      opcoes = { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(dados) }
    } else if (acao === 'delete') {
      caminho += `?id=eq.${encodeURIComponent(id)}`
      opcoes = { method: 'DELETE' }
    } else {
      return res.status(400).json({ erro: 'ação inválida' })
    }

    const r = await banco(caminho, opcoes)
    if (!r.ok) {
      const detalhe = await r.text()
      // O detalhe técnico fica só no log do servidor — nunca volta para o navegador.
      console.error('db', acao, tabela, r.status, detalhe.slice(0, 200))
      return res.status(r.status).json({ erro: 'Operação recusada pelo banco.' })
    }
    if (acao === 'delete') return res.status(200).json({ ok: true, ...(renovado ? { token: renovado } : {}) })
    const corpo = await r.json().catch(() => [])
    let saida = limpar(corpo)
    // fin_notas: a foto é pesada (MBs). Na listagem do mês ela NÃO volta — só o
    // aviso de que existe (tem_foto). A foto em si vem sob demanda (ação 'nota_foto').
    if (acao === 'select' && (tabela === 'fin_notas' || tabela === 'cantina_notas')) {
      saida = (Array.isArray(saida) ? saida : [saida]).map(row => {
        if (!row || typeof row !== 'object') return row
        const { foto, ...resto } = row
        return { ...resto, tem_foto: !!(foto && String(foto).length > 40) }
      })
    }
    // Membros/usuários: para quem não é liderança, apaga CPF e endereço da resposta.
    // Confirmações: o motivo de quem avisou que não vai é assunto da liderança e
    // de quem monta escala. O membro comum vê só o próprio.
    if (acao === 'select' && tabela === 'confirmacoes' && ['membro', 'aluno', undefined, null].includes(sessao?.perfil)) {
      saida = (Array.isArray(saida) ? saida : [saida]).map(row =>
        (row && typeof row === 'object' && row.membro_nome !== sessao.nome) ? { ...row, motivo: null } : row)
    }
    // Quem também não tem a página Membros liberada vê só o básico (nome, contato,
    // aniversário, disponibilidade) — nada de filiação, estado civil, profissão etc.
    // A própria pessoa sempre vê o cadastro dela inteiro.
    if (acao === 'select' && !ehAdmin(sessao) && (tabela === 'membros' || tabela === 'usuarios')) {
      const temMembros = await podePagina(sessao, 'membros')
      const esconder = temMembros ? SENSIVEL_PESSOAL : [...SENSIVEL_PESSOAL, ...SENSIVEL_FICHA]
      saida = (Array.isArray(saida) ? saida : [saida]).map(row => {
        if (!row || typeof row !== 'object') return row
        if (tabela === 'membros' && sessao.membro_id != null && String(row.id) === String(sessao.membro_id)) return row
        const c = { ...row }
        for (const k of esconder) delete c[k]
        return c
      })
    }
    return res.status(200).json({ dados: saida, ...(renovado ? { token: renovado } : {}) })
  } catch (e) {
    console.error('db erro', e)
    return res.status(500).json({ erro: 'Erro no servidor.' })
  }
}
