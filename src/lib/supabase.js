// Acesso ao banco pelo servidor (/api/db). O navegador não tem mais chave do banco:
// toda operação leva o token da sessão e é conferida no servidor.
import { createClient } from '@supabase/supabase-js'

const SUPABASE_URL = 'https://mynektdohwpzfbmgfunp.supabase.co'
// Chave pública, usada só para o Storage (fotos do site, que são públicas mesmo).
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im15bmVrdGRvaHdwemZibWdmdW5wIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA3NTcwMjQsImV4cCI6MjA5NjMzMzAyNH0.mhQIXbVgWkpVxvcOXs80KIoqSphde9juPLlZJJrkOhs'

export const sbStorage = createClient(SUPABASE_URL, SUPABASE_KEY)
// Compatibilidade: telas antigas que usam sb.storage continuam funcionando.
export const sb = sbStorage

export const getToken = () => localStorage.getItem('gestao-lp-token') || ''
export const setToken = (t) => t ? localStorage.setItem('gestao-lp-token', t) : localStorage.removeItem('gestao-lp-token')

const TABLE_LABEL = {
  membros: 'Membros', lideranca: 'Liderança', agenda: 'Agenda', avisos: 'Avisos',
  financeiro: 'Financeiro', funcoes: 'Registro de Funções', gestores: 'Gestores',
  musicas: 'Músicas', escalas: 'Escala Culto', escalas_eb: 'Escala EB',
  escalas_lv: 'Escala Louvor', escala_preg: 'Escala Pregação', devocional: 'Devocional',
  solicitacoes: 'Solicitações', usuarios: 'Usuários', series: 'Séries',
  series_subtemas: 'Subtemas', fichas_membro: 'Fichas de membro',
  ocorrencias: 'Ocorrências',
  cantina_lancamentos: 'Cantina', cantina_notas: 'Cantina (nota)',
  matriculas: 'Matrícula', presenca_eb: 'Presença EB', presenca_culto: 'Presença Culto',
}

const getUser = () => {
  try { return JSON.parse(localStorage.getItem('gestao-lp-user')) } catch { return null }
}

// Conversa com o servidor
async function chamar(corpo) {
  const r = await fetch('/api/db', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify(corpo),
  })
  if (r.status === 401) {
    // sessão expirou: volta para o login sem deixar tela quebrada
    localStorage.removeItem('gestao-lp-token')
    localStorage.removeItem('gestao-lp-user')
    window.location.reload()
    return { erro: 'sessão expirada' }
  }
  const resp = await r.json().catch(() => ({ erro: 'resposta inválida' }))
  // o servidor renova a sessão sozinho enquanto a pessoa usa o sistema
  if (resp && resp.token) setToken(resp.token)
  return resp
}

const audit = async (acao, tabela, desc) => {
  const u = getUser()
  if (!u) return
  const label = TABLE_LABEL[tabela] || tabela
  try {
    await chamar({
      acao: 'insert', tabela: 'auditoria',
      dados: {
        usuario_nome: u.nome || 'Sistema', usuario_id: u.id || null,
        acao, detalhes: desc ? `[${label}] ${desc}` : `[${label}]`,
      },
    })
  } catch { /* auditoria nunca derruba a ação principal */ }
}

export const dbGet = async (table, filters = {}) => {
  const r = await chamar({ acao: 'select', tabela: table, filtros: filters })
  if (r.erro) { console.error('dbGet', table, r.erro); return [] }
  return r.dados || []
}

// A foto de uma nota fiscal, carregada só na hora de ver (são pesadas, vários MB).
export const dbNotaFoto = async (despesaId) => {
  const r = await chamar({ acao: 'nota_foto', tabela: 'fin_notas', despesa_id: despesaId })
  if (r.erro) { console.error('dbNotaFoto', r.erro); return null }
  return r.foto || null
}

// Parabeniza um membro por e-mail (botão da aba Aniversariantes). Só pastor/secretário.
export const dbParabenizar = async (membroId) => {
  const r = await chamar({ acao: 'parabenizar', membro_id: membroId })
  return r || { erro: 'sem resposta' }
}

// A foto da nota da cantina (sob demanda, igual à do oficial).
export const dbCantinaNotaFoto = async (lancamentoId) => {
  const r = await chamar({ acao: 'cantina_nota_foto', tabela: 'cantina_notas', lancamento_id: lancamentoId })
  if (r.erro) { console.error('dbCantinaNotaFoto', r.erro); return null }
  return r.foto || null
}

export const dbInsert = async (table, row, auditDesc = null, opts = {}) => {
  const r = await chamar({ acao: 'insert', tabela: table, dados: row })
  if (r.erro) { console.error('dbInsert', table, r.erro); return null }
  const novo = Array.isArray(r.dados) ? r.dados[0] : r.dados
  // Ações internas (ex.: confirmar escala) não são "ocorrências" — não poluem a auditoria.
  if (!opts.semAudit) audit('CRIOU', table, auditDesc || (row.titulo || row.nome || row.desc || ''))
  return novo
}

export const dbUpdate = async (table, id, row, auditDesc = null) => {
  const r = await chamar({ acao: 'update', tabela: table, id, dados: row })
  if (r.erro) { console.error('dbUpdate', table, r.erro); return { _err: r.erro } }
  audit('EDITOU', table, auditDesc || (row.titulo || row.nome || row.desc || `id ${id}`))
  return { id, ...row }
}

export const dbUpsert = async (table, row, conflict, auditDesc = null) => {
  const r = await chamar({ acao: 'upsert', tabela: table, dados: row, conflito: conflict })
  if (r.erro) { console.error('dbUpsert', table, r.erro); return null }
  const novo = Array.isArray(r.dados) ? r.dados[0] : r.dados
  audit('SALVOU', table, auditDesc || (row.titulo || row.nome || ''))
  return novo
}

export const dbDelete = async (table, id, auditDesc = null, opts = {}) => {
  const r = await chamar({ acao: 'delete', tabela: table, id })
  if (r.erro) { console.error('dbDelete', table, r.erro); return false }
  if (!opts.semAudit) audit('EXCLUIU', table, auditDesc || `id ${id}`)
  return true
}

// Para as telas que faziam sb.from('x').select() direto
export const dbSelect = (table, filtros = {}, extra = {}) =>
  chamar({ acao: 'select', tabela: table, filtros, ...extra }).then(r => r.dados || [])

// Atualiza vários registros por um campo (ex.: trocar o nome de alguém em todas as escalas)
export const dbUpdateOnde = async (table, campo, valor, row) => {
  const r = await chamar({ acao: 'updateOnde', tabela: table, campo, valor, dados: row })
  if (r.erro) { console.error('dbUpdateOnde', table, r.erro); return false }
  return true
}

// O próprio cadastro: contato e aceite do termo de privacidade (qualquer pessoa logada).
export const meuPerfil = (dados) => chamar({ acao: 'meu_perfil', dados })

// ── Tesouraria ──
// Emite os recibos do mês (só quem tem o Financeiro liberado consegue).
export const emitirRecibos = (ref) => chamar({ acao: 'validar_recibos', ref })

// Os dízimos da própria pessoa, para a aba Financeiro do cadastro dela.
// O servidor filtra pelo dono da sessão — não há como pedir os de outro.
export const meusDizimos = () => chamar({ acao: 'meus_dizimos' })

// Assina o mês (o servidor sabe se você é pastor ou tesoureiro).
export const assinarMes = (ref) => chamar({ acao: 'assinar_mes', ref })
// Reabre um mês fechado — só o pastor, e com motivo.
export const reabrirMes = (ref, motivo) => chamar({ acao: 'reabrir_mes', ref, motivo })

// Estorna um recibo já emitido (só tesouraria/pastor), com motivo.
export const estornarRecibo = (id, motivo) => chamar({ acao: 'estornar', id, motivo })

// Panorama de quem dízima / parou / nunca deu (só tesouraria/pastor).
export const panoramaDizimistas = () => chamar({ acao: 'panorama_dizimistas' })

// Arquiva um ano: apaga só as fotos das notas daquele ano (a chave/link fica).
export const limparNotasAno = (ano) => chamar({ acao: 'limpar_notas_ano', ano })

// Espaço de Trabalho (quadros por evento). O servidor confere, a cada chamada,
// se a pessoa participa daquele espaço.
export const espaco = (acao, corpo = {}) => chamar({ acao, ...corpo })
