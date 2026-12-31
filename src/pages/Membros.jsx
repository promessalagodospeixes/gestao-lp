import { useEffect, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { dbInsert, dbUpdate, dbDelete, getToken, dbParabenizar } from '../lib/supabase.js'
import RegistrosMembro from '../components/RegistrosMembro.jsx'
import { cascadeRenomear } from '../lib/cascadeRename.js'
import { isAdmin, normalizar, toUpperName, primeiroUltimo, fmtBR, cpfValido, cpfMascara, cepMascara, buscaCep } from '../lib/utils.js'
import { podeExcluirOuSolicitar } from '../lib/solicitacoes.js'
import { SecHeader, Btn, Modal, FormGrid, FG, Tag, Empty } from '../components/UI.jsx'
import MunicipiosDatalist from '../components/Municipios.jsx'
import { Plus, Pencil, Trash2, ChevronRight, Link2, Check, Send, MoreVertical, Copy, XCircle, KeyRound } from 'lucide-react'

const BASE = 'https://gestao.promessalagodospeixes.com.br'
const LINK_FICHA = BASE + '/ficha'

// Campos gravados no banco (a tela inteira gira em torno desta lista)
const CAMPOS = [
  'nome', 'nome_exibicao', 'tel', 'email', 'situacao', 'obs',
  'nascimento', 'genero', 'estado_civil', 'naturalidade', 'cpf', 'rg', 'rg_emissor',
  'profissao', 'escolaridade', 'nome_mae', 'nome_pai',
  'cep', 'endereco', 'numero', 'complemento', 'bairro', 'cidade', 'uf',
  'batizado', 'batismo_data', 'batismo_local', 'pastor_batismo',
  'ativo', 'inativo_motivo', 'inativo_obs', 'inativo_em',
  'batismo_es', 'igreja_anterior', 'como_conheceu',
  // os mesmos campos da ficha oficial (Promessa Mais)
  'pcd', 'nacionalidade', 'tel_fixo', 'pais', 'curso', 'pais_promessistas',
  'origem', 'meio_alcance', 'origem_denominacao', 'recebido_em', 'batismo_es_data', 'membro_desde',
]
const DATAS = ['nascimento', 'batismo_data', 'inativo_em', 'recebido_em', 'batismo_es_data', 'membro_desde']

const empty = CAMPOS.reduce((a, c) => ({ ...a, [c]: '' }), { situacao: 'Membro', ativo: true })

// Listas iguais às da ficha oficial (Promessa Mais), para os dois cadastros baterem.
const ESCOLARIDADE = ['Analfabeto', 'Lê e escreve', 'Ensino Fundamental Incompleto', 'Ensino Fundamental Completo',
  'Ensino Médio Incompleto', 'Ensino Médio Completo', 'Superior Incompleto', 'Superior Completo', 'Pós-graduação',
  'Mestrado', 'Doutorado', 'Pós-doutorado']
const PCD = ['Nenhum', 'Deficiência Física', 'Deficiência Visual', 'Deficiência Intelectual', 'Deficiência Múltipla',
  'Deficiência Auditiva', 'Autismo', 'TDAH', 'Outros']
const ORIGEM = ['Frequentador', 'Batismo', 'Recebimento', 'Reintegrado']
const MEIO_ALCANCE = ['Culto público', 'Base missionária', 'Pequeno grupo', 'Serviço voluntário', 'Nascimento']
const DENOMINACAO = ['Igreja Neopentecostal', 'Igreja Reformada', 'Pentecostal', 'Sabatista', 'Igreja Católica', 'Outras Religiões']
// Motivos de saida — a conferir com a lista do sistema geral da Promessa
const MOTIVOS_INATIVO = ['Mudou de igreja', 'Mudou de cidade', 'Falecimento', 'Afastamento disciplinar',
  'Afastou-se por conta própria', 'Perdeu o contato', 'Outro']

const ESTADO_CIVIL = ['Solteiro(a)', 'Casado(a)', 'União Estável', 'Separado(a)', 'Divorciado(a)', 'Viúvo(a)']

// data do banco (2005-12-31) <-> input type=date
const paraInput = (v) => (v ? String(v).slice(0, 10) : '')
const hoje = () => new Date().toISOString().slice(0, 10)

export default function Membros() {
  const { state, dispatch } = useStore()
  const { membrosTodos, funcoes, user } = state
  const membros = membrosTodos || []

  // Guarda a lista completa e, junto, a versão só-ativos que o resto do sistema usa.
  const guardar = (completa) => {
    dispatch({ type: 'SET', key: 'membrosTodos', value: completa })
    dispatch({ type: 'SET', key: 'membros', value: completa.filter(m => m.ativo !== false) })
  }
  const [q, setQ] = useState('')
  const [modal, setModal] = useState(false)
  const [form, setForm] = useState(empty)
  const [editId, setEditId] = useState(null)
  const [loading, setLoading] = useState(false)
  const [aberto, setAberto] = useState(null)
  const [copiado, setCopiado] = useState(false)
  const [gerando, setGerando] = useState(null)
  const [menu, setMenu] = useState(null)
  const [situacao, setSituacao] = useState({})
  const [fSituacao, setFSituacao] = useState('todos')  // todos | Membro | Frequentador
  const [fEstado, setFEstado] = useState('ativos')     // ativos | inativos | todos
  const [vista, setVista] = useState('lista')          // lista | aniver
  const [aniPeriodo, setAniPeriodo] = useState('dia')  // dia | semana | mes | ano
  const [parabens, setParabens] = useState(null)       // id de quem está sendo parabenizado

  // Em que pé está o link de cada pessoa: enviado, aberto, respondido…
  const chamarLink = (corpo) => fetch('/api/atualizar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify(corpo),
  }).then(async r => ({ ok: r.ok, d: await r.json().catch(() => ({})) }))

  const carregarSituacao = async () => {
    if (!isAdmin(user)) return
    const { ok, d } = await chamarLink({ acao: 'situacao' })
    if (ok) setSituacao(d.situacao || {})
  }
  useEffect(() => { carregarSituacao() }, [user?.id])

  // Link pessoal: a pessoa abre, confirma a data de nascimento e corrige o próprio cadastro.
  // Se ela já tem um link vivo, o servidor devolve o MESMO — copiar ou reenviar nunca
  // derruba um link que já está com ela.
  const obterLink = async (m) => {
    if (!m.nascimento) {
      dispatch({ type: 'TOAST', value: '⚠ Preencha a data de nascimento primeiro — é ela que a pessoa digita para abrir.' })
      return null
    }
    setGerando(m.id)
    try {
      const { ok, d } = await chamarLink({ acao: 'gerar', membro_id: m.id })
      if (!ok) { dispatch({ type: 'TOAST', value: '⚠ ' + (d.erro || 'Não foi possível gerar o link.') }); return null }
      carregarSituacao()
      return { url: `${BASE}/atualizar?c=${d.token}`, reaproveitado: d.reaproveitado }
    } catch (e) {
      dispatch({ type: 'TOAST', value: '⚠ Erro de conexão.' }); return null
    } finally { setGerando(null) }
  }

  const copiarLinkPessoal = async (m) => {
    setMenu(null)
    const r = await obterLink(m); if (!r) return
    try { await navigator.clipboard.writeText(r.url) } catch (e) { window.prompt('Copie o link:', r.url); return }
    dispatch({ type: 'TOAST', value: r.reaproveitado ? '🔗 Link copiado (o mesmo que já estava com a pessoa).' : '🔗 Link copiado!' })
  }

  const enviarLinkPessoal = async (m) => {
    setMenu(null)
    const r = await obterLink(m); if (!r) return
    const texto = `Oi, ${primeiroUltimo(m.nome).split(' ')[0]}! A igreja está atualizando o cadastro dos membros. Confira os seus dados neste link (é só seu e vale 3 dias): ${r.url}`
    await navigator.clipboard.writeText(texto).catch(() => {})
    dispatch({ type: 'TOAST', value: '🔗 Mensagem copiada! Cole no WhatsApp da pessoa.' })
    window.open('https://wa.me/?text=' + encodeURIComponent(texto), '_blank', 'noopener')
  }

  // Gera um link NOVO de propósito (o antigo deixa de valer na hora)
  // Esqueceu a senha e não tem e-mail: volta para a senha padrão e destrava.
  const redefinirSenha = async (m) => {
    setMenu(null)
    if (!window.confirm(`Redefinir a senha de ${primeiroUltimo(m.nome)}?

A senha volta a ser 123456 e o acesso é desbloqueado. Ao entrar, a pessoa é obrigada a criar uma senha nova.`)) return
    try {
      const r = await fetch('/api/senha', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({ acao: 'resetar', alvoId: m.id, alvoTabela: 'membros' }),
      })
      const d = await r.json().catch(() => ({}))
      dispatch({ type: 'TOAST', value: r.ok ? `🔑 Senha de ${primeiroUltimo(m.nome)} voltou para 123456.` : '⚠ ' + (d.erro || 'Não foi possível.') })
    } catch { dispatch({ type: 'TOAST', value: '⚠ Erro de conexão.' }) }
  }

  const novoLinkPessoal = async (m) => {
    setMenu(null)
    if (!window.confirm(`Gerar um link novo para ${primeiroUltimo(m.nome)}?

O link que já foi enviado deixa de funcionar.`)) return
    setGerando(m.id)
    try {
      const { ok, d } = await chamarLink({ acao: 'gerar', membro_id: m.id, novo: true })
      if (!ok) { dispatch({ type: 'TOAST', value: '⚠ ' + (d.erro || 'Não foi possível.') }); return }
      carregarSituacao()
      await navigator.clipboard.writeText(`${BASE}/atualizar?c=${d.token}`).catch(() => {})
      dispatch({ type: 'TOAST', value: '🔗 Link novo copiado! O anterior não vale mais.' })
    } finally { setGerando(null) }
  }

  const copiarLink = () => {
    navigator.clipboard.writeText(LINK_FICHA).then(() => {
      setCopiado(true); setTimeout(() => setCopiado(false), 2500)
      dispatch({ type: 'TOAST', value: '🔗 Link copiado! Cole no WhatsApp da pessoa.' })
    }).catch(() => dispatch({ type: 'TOAST', value: '⚠ Copie o link na mão: ' + LINK_FICHA }))
  }

  const ativos = membros.filter(m => m.ativo !== false)
  const inativos = membros.filter(m => m.ativo === false)
  const conta = (f) => membros.filter(f).length

  const lista = membros.filter(m => {
    if (fEstado === 'ativos' && m.ativo === false) return false
    if (fEstado === 'inativos' && m.ativo !== false) return false
    if (fSituacao !== 'todos' && m.situacao !== fSituacao) return false
    if (q && !normalizar(m.nome).includes(normalizar(q))) return false
    return true
  })

  // ── Aniversariantes ──
  const MES_ABREV = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ']
  const hojeMes = new Date().getMonth() + 1, hojeDia = new Date().getDate()
  const mesDia = (m) => { const [, mm, dd] = String(m.nascimento || '').slice(0, 10).split('-').map(Number); return { mm, dd } }
  const idadeQueFaz = (m) => { const a = Number(String(m.nascimento || '').slice(0, 4)); return a ? (new Date().getFullYear() - a) : null }
  const noPeriodo = (m) => {
    const { mm, dd } = mesDia(m); if (!mm) return false
    if (aniPeriodo === 'ano') return true
    if (aniPeriodo === 'mes') return mm === hojeMes
    if (aniPeriodo === 'dia') return mm === hojeMes && dd === hojeDia
    const base = new Date(); base.setHours(0, 0, 0, 0) // semana = hoje + próximos 6 dias
    for (let i = 0; i < 7; i++) { const d = new Date(base); d.setDate(base.getDate() + i); if (d.getMonth() + 1 === mm && d.getDate() === dd) return true }
    return false
  }
  const aniverLista = membros
    .filter(m => m.ativo !== false)
    .filter(m => fSituacao === 'todos' || m.situacao === fSituacao)
    .filter(m => m.nascimento && noPeriodo(m))
    .filter(m => !q || normalizar(m.nome).includes(normalizar(q)))
    .sort((a, b) => { const A = mesDia(a), B = mesDia(b); return (A.mm - B.mm) || (A.dd - B.dd) || a.nome.localeCompare(b.nome) })

  const parabenizar = async (m) => {
    setParabens(m.id)
    const r = await dbParabenizar(m.id)
    setParabens(null)
    if (r?.ok) dispatch({ type: 'TOAST', value: `🎂 Parabéns enviado para ${m.nome}!` })
    else dispatch({ type: 'TOAST', value: '⚠ ' + (r?.erro || 'Não foi possível enviar.') })
  }

  const getFuncoesMembro = (nome) => (funcoes || []).filter(f => (f.membros || []).includes(nome))

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const [cepStatus, setCepStatus] = useState('') // '' | 'buscando' | 'ok' | 'erro'
  const onCep = async (valor) => {
    const d = valor.replace(/\D/g, '').slice(0, 8)
    set('cep', cepMascara(d))
    if (d.length !== 8) { setCepStatus(''); return }
    setCepStatus('buscando')
    const r = await buscaCep(d)
    if (!r) { setCepStatus('erro'); return }
    setForm(f => ({
      ...f, cep: cepMascara(d),
      endereco: r.endereco || f.endereco || '',
      bairro: r.bairro || f.bairro || '',
      cidade: r.cidade || f.cidade || '',
      uf: r.uf || f.uf || '',
    }))
    setCepStatus('ok')
  }
  const cpfRuim = String(form.cpf || '').length === 11 && !cpfValido(form.cpf)

  // A regra da igreja: batizado = Membro, não batizado = Frequentador.
  const conflito =
    form.batizado === 'sim' && form.situacao === 'Frequentador'
      ? 'Está marcado como batizado — pela regra, deveria ser Membro.'
      : form.batizado === 'nao' && form.situacao === 'Membro'
        ? 'Está marcado como não batizado — pela regra, deveria ser Frequentador.'
        : ''

  const abrir = (m = null) => {
    if (m) {
      const f = {}
      CAMPOS.forEach(c => {
        if (c === 'batizado') f[c] = m[c] === true ? 'sim' : m[c] === false ? 'nao' : ''
        else if (c === 'ativo') f[c] = m[c] !== false
        else if (c === 'batismo_es') f[c] = !!m[c]
        else if (c === 'pais_promessistas') f[c] = m[c] === true ? 'sim' : m[c] === false ? 'nao' : ''
        else if (DATAS.includes(c)) f[c] = paraInput(m[c])
        else f[c] = m[c] ?? ''
      })
      setForm(f)
    } else setForm(empty)
    setEditId(m?.id || null)
    setModal(true)
  }

  const onNomeBlur = (e) => {
    const n = toUpperName(e.target.value)
    setForm(f => ({ ...f, nome: n, nome_exibicao: f.nome_exibicao || primeiroUltimo(n) }))
  }

  const salvar = async () => {
    const convidado = form.situacao === 'Convidado'
    if (!form.nome) { dispatch({ type: 'TOAST', value: '⚠ Nome obrigatório.' }); return }
    if (!form.nascimento) { dispatch({ type: 'TOAST', value: '⚠ Data de nascimento obrigatória.' }); return }
    // Convidado é cadastro leve: só nome + nascimento. O resto da ficha só quando virar frequentador/membro.
    if (!convidado) {
      if (!form.tel) { dispatch({ type: 'TOAST', value: '⚠ Telefone obrigatório.' }); return }
      if (!form.naturalidade || !form.naturalidade.trim()) { dispatch({ type: 'TOAST', value: '⚠ Naturalidade obrigatória (cidade onde nasceu).' }); return }
    }
    const cpfLimpo = String(form.cpf || '').replace(/[^0-9]/g, '')
    if (cpfLimpo && !cpfValido(cpfLimpo)) { dispatch({ type: 'TOAST', value: '⚠ CPF não confere.' }); return }
    const repetido = cpfLimpo && membros.find(m => m.id !== editId && String(m.cpf || '').replace(/[^0-9]/g, '') === cpfLimpo)
    if (repetido) { dispatch({ type: 'TOAST', value: `⚠ Esse CPF já é de ${repetido.nome}.` }); return }
    if (form.ativo === false && !form.inativo_motivo) {
      dispatch({ type: 'TOAST', value: '⚠ Diga o motivo da saída — é isso que gera a estatística depois.' }); return
    }
    setLoading(true)
    const nomeNovo = toUpperName(form.nome)
    const row = {}
    CAMPOS.forEach(c => {
      if (c === 'nome') row[c] = nomeNovo
      else if (c === 'batizado' || c === 'pais_promessistas') row[c] = form[c] === 'sim' ? true : form[c] === 'nao' ? false : null
      else if (c === 'batismo_es') row[c] = !!form[c]
      else if (c === 'ativo') row[c] = form[c] !== false
      else if (c === 'situacao') row[c] = form[c] || 'Membro'
      else if (c === 'cpf') row[c] = cpfLimpo || null
      else row[c] = form[c] === '' ? null : form[c]
    })
    if (editId) {
      const nomeAntigo = membros.find(m => m.id === editId)?.nome || ''
      await dbUpdate('membros', editId, row)
      if (nomeAntigo && nomeAntigo !== nomeNovo) {
        dispatch({ type: 'TOAST', value: '🔄 Atualizando referências...' })
        const { funcoesAtualizadas, gestoresAtualizado } = await cascadeRenomear(nomeAntigo, nomeNovo)
        if (funcoesAtualizadas) dispatch({ type: 'SET', key: 'funcoes', value: funcoesAtualizadas })
        if (gestoresAtualizado) dispatch({ type: 'SET', key: 'gestores', value: gestoresAtualizado })
      }
      guardar(membros.map(m => m.id === editId ? { ...m, ...row } : m))
    } else {
      const novo = await dbInsert('membros', row)
      guardar([...membros, { ...(novo || { id: Date.now() }), ...row }])
    }
    setLoading(false); setModal(false)
    dispatch({ type: 'TOAST', value: editId ? '✅ Membro atualizado!' : '✅ Cadastrado!' })
  }

  const excluir = async (id, nome) => {
    const ok = await podeExcluirOuSolicitar(user, dispatch, { tabela: 'membros', registroId: id, descricao: `Excluir membro "${nome}"` })
    if (!ok) return
    await dbDelete('membros', id, nome)
    guardar(membros.filter(m => m.id !== id))
    dispatch({ type: 'TOAST', value: '🗑 Removido.' })
  }

  // Traduz o estado do link pessoal em algo legível
  const etiquetaLink = (id) => {
    const s = situacao[id]
    if (!s || s.cancelado) return null
    if (s.respondeu_em) return { cor: 'green', txt: `respondeu ${fmtBR(s.respondeu_em.slice(0, 10))}` }
    if (s.bloqueado) return { cor: 'red', txt: 'link bloqueado (errou a data 3x)' }
    if (s.vencido) return { cor: 'gray', txt: 'link venceu' }
    if (s.abriu) return { cor: 'yellow', txt: 'abriu, não respondeu' }
    return { cor: 'yellow', txt: `link enviado ${fmtBR(s.enviado_em.slice(0, 10))}` }
  }

  // Ficha resumida que abre ao clicar no membro
  const Detalhe = ({ m }) => {
    const fns = getFuncoesMembro(m.nome)
    const endereco = [m.endereco, m.numero, m.complemento].filter(Boolean).join(', ')
    const local = [m.bairro, m.cidade, m.uf].filter(Boolean).join(' - ')
    const linhas = [
      ['Nascimento', m.nascimento ? fmtBR(paraInput(m.nascimento)) : ''],
      ['Gênero', m.genero], ['Estado civil', m.estado_civil], ['Nacionalidade', m.nacionalidade], ['Naturalidade', m.naturalidade],
      ['CPF', m.cpf ? cpfMascara(m.cpf) : ''], ['RG', [m.rg, m.rg_emissor].filter(Boolean).join(' / ')],
      ['Profissão', m.profissao], ['Escolaridade', m.escolaridade], ['Curso', m.curso],
      ['PCD', m.pcd && m.pcd !== 'Nenhum' ? m.pcd : ''],
      ['Mãe', m.nome_mae], ['Pai', m.nome_pai],
      ['Pais promessistas', m.pais_promessistas === true ? 'Sim' : m.pais_promessistas === false ? 'Não' : ''],
      ['Telefone fixo', m.tel_fixo],
      ['Endereço', endereco], ['Bairro / Cidade', local], ['CEP', m.cep], ['País', m.pais],
      ['Batizado', m.batizado === true ? 'Sim' : m.batizado === false ? 'Não' : ''],
      ['Data do batismo', m.batismo_data ? fmtBR(paraInput(m.batismo_data)) : ''],
      ['Local do batismo', m.batismo_local], ['Pastor oficiante', m.pastor_batismo],
      ['Batismo no Espírito Santo', m.batismo_es ? ['Sim', m.batismo_es_data ? fmtBR(paraInput(m.batismo_es_data)) : ''].filter(Boolean).join(' · ') : ''],
      ['Como chegou', [m.origem, m.meio_alcance, m.origem_denominacao].filter(Boolean).join(' · ')],
      ['Recebido em', m.recebido_em ? fmtBR(paraInput(m.recebido_em)) : ''],
      ['Membro desde', m.membro_desde ? fmtBR(paraInput(m.membro_desde)) : ''],
      ['Igreja anterior', m.igreja_anterior], ['Como conheceu', m.como_conheceu],
      ['Funções', fns.length ? fns.map(f => f.nome).join(', ') : 'Nenhuma'],
      ['Saiu da igreja', m.ativo === false ? [m.inativo_motivo, m.inativo_em ? fmtBR(paraInput(m.inativo_em)) : '', m.inativo_obs].filter(Boolean).join(' · ') : ''],
    ].filter(([, v]) => v)
    if (!linhas.length) return <div style={{ fontSize: 11.5, color: 'var(--g)', padding: '2px 0 10px' }}>Sem informações adicionais. Clique no lápis para preencher.</div>
    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,190px),1fr))', gap: '6px 16px', padding: '4px 0 10px' }}>
        {linhas.map(([rot, v]) => (
          <div key={rot} style={{ fontSize: 12, borderBottom: '1px solid var(--bd)', padding: '5px 0' }}>
            <span style={{ color: 'var(--g)', fontSize: 10, textTransform: 'uppercase', letterSpacing: '.05em' }}>{rot}</span>
            <div style={{ color: 'var(--w)' }}>{v}</div>
          </div>
        ))}
      </div>
    )
  }

  const semFicha = membros.filter(m => !m.nascimento).length
  const respostas = Object.values(situacao).reduce((a, s) => {
    if (s.cancelado) return a
    a.enviados++
    if (s.respondeu_em) a.responderam++
    else if (s.bloqueado || s.vencido) a.problema++
    else a.aguardando++
    return a
  }, { enviados: 0, responderam: 0, aguardando: 0, problema: 0 })

  return (
    <div>
      <SecHeader title={`Membros (${ativos.length})`} actions={isAdmin(user) && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Btn variant="outline" onClick={copiarLink}>{copiado ? <Check size={15} /> : <Link2 size={15} />} {copiado ? 'Copiado!' : 'Link de cadastro'}</Btn>
          <Btn onClick={() => abrir()}><Plus size={15} /> Adicionar</Btn>
        </div>
      )} />
      {isAdmin(user) && respostas.enviados > 0 && (
        <div style={{ background: 'var(--s1)', border: '1px solid var(--bd)', borderRadius: 10, padding: '10px 14px', marginBottom: 8, fontSize: 12, color: 'var(--tx)', lineHeight: 1.7 }}>
          <strong style={{ color: 'var(--w)' }}>Conferência de cadastro:</strong>{' '}
          <span style={{ color: 'var(--grn)' }}>{respostas.responderam} já responderam</span>
          {respostas.aguardando > 0 && <> · <span style={{ color: 'var(--yel)' }}>{respostas.aguardando} aguardando</span></>}
          {respostas.problema > 0 && <> · <span style={{ color: 'var(--red)' }}>{respostas.problema} com link vencido ou bloqueado</span></>}
          <span style={{ color: 'var(--g)' }}> (de {respostas.enviados} enviados)</span>
        </div>
      )}
      {isAdmin(user) && (
        <div style={{ background: 'var(--s1)', border: '1px solid var(--bd)', borderRadius: 10, padding: '10px 14px', marginBottom: 12, fontSize: 11.5, color: 'var(--g)', lineHeight: 1.6 }}>
          Para a pessoa se cadastrar sozinha, mande o link <strong style={{ color: 'var(--cy)', wordBreak: 'break-all' }}>{LINK_FICHA}</strong> — ela preenche a ficha e você aprova em <strong style={{ color: 'var(--w)' }}>Solicitações</strong>.
        </div>
      )}
      <input placeholder="🔍 Buscar membro..." value={q} onChange={e => setQ(e.target.value)} style={{ marginBottom: 8 }} />
      {isAdmin(user) && (
        <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
          <Chip ativo={vista === 'lista'} onClick={() => setVista('lista')}>👥 Lista</Chip>
          <Chip ativo={vista === 'aniver'} onClick={() => setVista('aniver')}>🎂 Aniversariantes</Chip>
        </div>
      )}
      {vista === 'lista' && isAdmin(user) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12, alignItems: 'center' }}>
          <Chip ativo={fSituacao === 'todos'} onClick={() => setFSituacao('todos')}>Todos ({membros.length})</Chip>
          <Chip ativo={fSituacao === 'Membro'} onClick={() => setFSituacao('Membro')}>Membros ({conta(m => m.situacao === 'Membro')})</Chip>
          <Chip ativo={fSituacao === 'Frequentador'} onClick={() => setFSituacao('Frequentador')}>Frequentadores ({conta(m => m.situacao === 'Frequentador')})</Chip>
          <Chip ativo={fSituacao === 'Convidado'} onClick={() => setFSituacao('Convidado')}>Convidados ({conta(m => m.situacao === 'Convidado')})</Chip>
          <span style={{ width: 1, height: 20, background: 'var(--bd)', margin: '0 3px' }} />
          <Chip ativo={fEstado === 'ativos'} onClick={() => setFEstado('ativos')}>Ativos ({ativos.length})</Chip>
          <Chip ativo={fEstado === 'inativos'} onClick={() => setFEstado('inativos')} alerta>Inativos ({inativos.length})</Chip>
          <Chip ativo={fEstado === 'todos'} onClick={() => setFEstado('todos')}>Todos</Chip>
        </div>
      )}
      {vista === 'aniver' && (
        <div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10, alignItems: 'center' }}>
            <Chip ativo={aniPeriodo === 'dia'} onClick={() => setAniPeriodo('dia')}>Hoje</Chip>
            <Chip ativo={aniPeriodo === 'semana'} onClick={() => setAniPeriodo('semana')}>Próx. 7 dias</Chip>
            <Chip ativo={aniPeriodo === 'mes'} onClick={() => setAniPeriodo('mes')}>Este mês</Chip>
            <Chip ativo={aniPeriodo === 'ano'} onClick={() => setAniPeriodo('ano')}>Ano todo</Chip>
            <span style={{ width: 1, height: 20, background: 'var(--bd)', margin: '0 3px' }} />
            <Chip ativo={fSituacao === 'todos'} onClick={() => setFSituacao('todos')}>Todos</Chip>
            <Chip ativo={fSituacao === 'Membro'} onClick={() => setFSituacao('Membro')}>Membros</Chip>
            <Chip ativo={fSituacao === 'Frequentador'} onClick={() => setFSituacao('Frequentador')}>Frequentadores</Chip>
          </div>
          <div style={{ fontSize: 11, color: 'var(--g)', marginBottom: 10 }}>
            {aniverLista.length} {aniverLista.length === 1 ? 'aniversariante' : 'aniversariantes'}
          </div>
          {aniverLista.length === 0 ? <Empty icon="🎂" text="Ninguém faz aniversário nesse período." /> : aniverLista.map(m => {
            const { mm, dd } = mesDia(m); const idade = idadeQueFaz(m); const ehHoje = mm === hojeMes && dd === hojeDia
            return (
              <div key={m.id} style={{ background: 'var(--s1)', border: '1px solid var(--bd)', borderRadius: 10, padding: '12px 15px', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ width: 42, textAlign: 'center', flexShrink: 0 }}>
                  <div style={{ fontSize: 17, fontWeight: 700, color: ehHoje ? 'var(--grn)' : 'var(--cy)' }}>{String(dd || '').padStart(2, '0')}</div>
                  <div style={{ fontSize: 9, color: 'var(--g)' }}>{mm ? MES_ABREV[mm - 1] : ''}</div>
                </div>
                <div style={{ flex: 1, minWidth: 130 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--w)' }}>
                    {m.nome}{ehHoje && <span style={{ color: 'var(--grn)', fontSize: 11, marginLeft: 6 }}>🎉 hoje</span>}
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--g)', marginTop: 3, display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                    <Tag color={m.situacao === 'Membro' ? 'cyan' : m.situacao === 'Convidado' ? 'green' : 'gray'}>{m.situacao}</Tag>
                    {idade != null ? `faz ${idade} anos` : ''}{m.email ? '' : ' · sem e-mail'}
                  </div>
                </div>
                {isAdmin(user) && (m.email
                  ? <Btn variant="green" size="sm" disabled={parabens === m.id} onClick={() => parabenizar(m)}>{parabens === m.id ? 'Enviando...' : '🎂 Parabenizar'}</Btn>
                  : <span style={{ fontSize: 10, color: 'var(--g)' }}>sem e-mail</span>)}
              </div>
            )
          })}
        </div>
      )}
      {vista === 'lista' && (<>
      <div style={{ fontSize: 11, color: 'var(--g)', marginBottom: 10 }}>
        Mostrando {lista.length} {lista.length === 1 ? 'pessoa' : 'pessoas'}
      </div>
      {lista.length === 0 ? <Empty icon="👥" text="Nenhum membro encontrado." /> : lista.map(m => {
        const open = aberto === m.id
        return (
          <div key={m.id} style={{ background: 'var(--s1)', border: '1px solid var(--bd)', borderRadius: 14, padding: '12px 15px', marginBottom: 8, boxShadow: 'var(--sh-1)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
              <div style={{ width: 34, height: 34, borderRadius: '50%', background: 'var(--s2)', border: '2px solid var(--bd)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 12, color: 'var(--cy)', flexShrink: 0 }}>{m.nome[0]}</div>
              <div style={{ flex: 1, minWidth: 0, cursor: 'pointer' }} onClick={() => setAberto(open ? null : m.id)}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--w)', display: 'flex', alignItems: 'center', gap: 5, opacity: m.ativo === false ? 0.55 : 1 }}>
                  <ChevronRight size={13} style={{ color: 'var(--g)', flexShrink: 0, transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }} />
                  <span className="nome-quebra" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.nome}</span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, marginTop: 3 }}>
                  <Tag color={m.situacao === 'Membro' ? 'cyan' : m.situacao === 'Convidado' ? 'green' : 'gray'}>{m.situacao}</Tag>
                  {m.ativo === false && <Tag color="red">Inativo{m.inativo_motivo ? ' · ' + m.inativo_motivo : ''}</Tag>}
                  {/* as funções saíram daqui para não poluir — aparecem ao abrir a ficha */}
                  {(() => { const e = etiquetaLink(m.id); return e ? <Tag color={e.cor}>{e.txt}</Tag> : null })()}
                </div>
                <div style={{ fontSize: 10, color: 'var(--g)', marginTop: 2 }}>
                  {m.tel || 'sem tel'}{m.email ? ' · ' + m.email : ''}
                  {m.nascimento ? ' · nasc. ' + fmtBR(paraInput(m.nascimento)) : ''}
                  {m.obs ? ' · ' + m.obs : ''}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                {isAdmin(user) && (
                  <div style={{ position: 'relative' }}>
                    <Btn variant="outline" size="xs" title="Link de atualização de cadastro"
                      disabled={gerando === m.id} onClick={() => setMenu(menu === m.id ? null : m.id)}>
                      <MoreVertical size={14} />
                    </Btn>
                    {menu === m.id && (
                      <>
                        {/* clicar fora fecha */}
                        <div onClick={() => setMenu(null)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
                        <div style={estMenu.caixa}>
                          <div style={estMenu.cabeca}>Link de atualização</div>
                          <button style={estMenu.item} onClick={() => copiarLinkPessoal(m)}>
                            <Copy size={13} /> Copiar link
                          </button>
                          <button style={estMenu.item} onClick={() => enviarLinkPessoal(m)}>
                            <Send size={13} /> Enviar pelo WhatsApp
                          </button>
                          <button style={{ ...estMenu.item, color: 'var(--red)' }} onClick={() => novoLinkPessoal(m)}>
                            <XCircle size={13} /> Gerar link novo
                          </button>
                          <div style={estMenu.cabeca}>Acesso ao sistema</div>
                          <button style={estMenu.item} onClick={() => redefinirSenha(m)}>
                            <KeyRound size={13} /> Redefinir senha
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}
                {isAdmin(user) && <Btn variant="outline" size="xs" onClick={() => abrir(m)}><Pencil size={14} /></Btn>}
                {isAdmin(user) && <Btn variant="danger" size="xs" onClick={() => excluir(m.id, m.nome)}><Trash2 size={14} /></Btn>}
              </div>
            </div>
            {open && <Detalhe m={m} />}
          </div>
        )
      })}
      </>)}

      {modal && (
        <Modal title={editId ? 'Editar Membro' : 'Cadastro de Membro'} onClose={() => setModal(false)} wide
          footer={<><Btn variant="outline" onClick={() => setModal(false)}>Cancelar</Btn><Btn onClick={salvar} disabled={loading}>{loading ? 'Salvando...' : 'Salvar'}</Btn></>}>

          <Titulo>Identificação</Titulo>
          <FormGrid>
            <FG full><label>Nome Completo *</label><input value={form.nome} onChange={e => set('nome', e.target.value)} onBlur={onNomeBlur} placeholder="Nome como consta no cadastro" /></FG>
            <FG full>
              <label>Nome de Exibição <span style={{ fontWeight: 400, color: 'var(--g)', fontSize: 10 }}>(como aparece nas escalas)</span></label>
              <input value={form.nome_exibicao} onChange={e => set('nome_exibicao', e.target.value)} placeholder={form.nome ? primeiroUltimo(form.nome) : 'Preenchido automaticamente ao digitar o nome'} />
            </FG>
            <FG><label>Data de nascimento *</label><input type="date" value={form.nascimento} onChange={e => set('nascimento', e.target.value)} /></FG>
            <FG><label>Gênero</label><select value={form.genero} onChange={e => set('genero', e.target.value)}><option value="">—</option><option>Feminino</option><option>Masculino</option></select></FG>
            <FG><label>Estado civil</label><select value={form.estado_civil} onChange={e => set('estado_civil', e.target.value)}><option value="">—</option>{ESTADO_CIVIL.map(x => <option key={x}>{x}</option>)}</select></FG>
            <FG><label>Naturalidade *</label><input value={form.naturalidade} onChange={e => set('naturalidade', e.target.value)} placeholder="Cidade onde nasceu" list="municipios-br" /></FG>
            <FG><label>Nacionalidade</label><select value={form.nacionalidade} onChange={e => set('nacionalidade', e.target.value)}><option value="">—</option><option>Brasileiro(a)</option><option>Outro País</option></select></FG>
            <FG>
              <label>CPF</label>
              <input value={cpfMascara(form.cpf)} onChange={e => set('cpf', e.target.value.replace(/[^0-9]/g, '').slice(0, 11))}
                inputMode="numeric" placeholder="000.000.000-00" style={cpfRuim ? { borderColor: 'var(--red)' } : undefined} />
              {cpfRuim && <div style={{ fontSize: 10, color: 'var(--red)' }}>CPF não confere — confira os números.</div>}
            </FG>
            <FG><label>RG</label><input value={form.rg} onChange={e => set('rg', e.target.value)} /></FG>
            <FG><label>Órgão emissor</label><input value={form.rg_emissor} onChange={e => set('rg_emissor', e.target.value)} placeholder="DETRAN, IFP/RJ..." /></FG>
            <FG><label>Profissão</label><input value={form.profissao} onChange={e => set('profissao', e.target.value)} /></FG>
            <FG full><label>Escolaridade</label><select value={form.escolaridade} onChange={e => set('escolaridade', e.target.value)}><option value="">—</option>{ESCOLARIDADE.map(x => <option key={x}>{x}</option>)}</select></FG>
            <FG><label>Curso</label><input value={form.curso} onChange={e => set('curso', e.target.value)} placeholder="Ex.: Enfermagem, Direito..." /></FG>
            <FG><label>PCD <span style={{ fontWeight: 400, color: 'var(--g)', fontSize: 10 }}>(pessoa com deficiência)</span></label><select value={form.pcd} onChange={e => set('pcd', e.target.value)}><option value="">—</option>{PCD.map(x => <option key={x}>{x}</option>)}</select></FG>
            <FG><label>Nome da mãe</label><input value={form.nome_mae} onChange={e => set('nome_mae', e.target.value)} /></FG>
            <FG><label>Nome do pai</label><input value={form.nome_pai} onChange={e => set('nome_pai', e.target.value)} /></FG>
            <FG full><label>Pai ou mãe é promessista?</label><select value={form.pais_promessistas} onChange={e => set('pais_promessistas', e.target.value)}><option value="">—</option><option value="sim">Sim</option><option value="nao">Não</option></select></FG>
          </FormGrid>

          <MunicipiosDatalist />
          <Titulo>Contato</Titulo>
          <FormGrid>
            <FG><label>Celular *</label><input value={form.tel} onChange={e => set('tel', e.target.value)} placeholder="21 99999-9999" /></FG>
            <FG><label>Telefone fixo</label><input value={form.tel_fixo} onChange={e => set('tel_fixo', e.target.value)} placeholder="21 2222-2222" /></FG>
            <FG><label>Email</label><input type="email" value={form.email} onChange={e => set('email', e.target.value)} /></FG>
          </FormGrid>

          <Titulo>Endereço</Titulo>
          <FormGrid>
            <FG><label>CEP</label><input value={form.cep} onChange={e => onCep(e.target.value)} inputMode="numeric" maxLength={9} placeholder="00000-000" />
              {cepStatus === 'buscando' && <small style={{ color: '#8b949e' }}>Buscando endereço…</small>}
              {cepStatus === 'ok' && <small style={{ color: '#2dd4bf' }}>✓ Endereço preenchido pelo CEP.</small>}
              {cepStatus === 'erro' && <small style={{ color: '#f85149' }}>CEP não encontrado.</small>}
            </FG>
            <FG><label>Rua</label><input value={form.endereco} onChange={e => set('endereco', e.target.value)} /></FG>
            <FG><label>Número</label><input value={form.numero} onChange={e => set('numero', e.target.value)} /></FG>
            <FG><label>Complemento</label><input value={form.complemento} onChange={e => set('complemento', e.target.value)} placeholder="Casa 1, apto..." /></FG>
            <FG><label>Bairro</label><input value={form.bairro} onChange={e => set('bairro', e.target.value)} /></FG>
            <FG><label>Cidade</label><input value={form.cidade} onChange={e => set('cidade', e.target.value)} /></FG>
            <FG><label>UF</label><input value={form.uf} onChange={e => set('uf', e.target.value.toUpperCase().slice(0, 2))} maxLength={2} /></FG>
            <FG><label>País</label><input value={form.pais} onChange={e => set('pais', e.target.value)} placeholder="Brasil" /></FG>
          </FormGrid>

          <Titulo>Está na igreja hoje?</Titulo>
          <FormGrid>
            <FG full>
              <label>Situação atual</label>
              <select value={form.ativo ? 'ativo' : 'inativo'} onChange={e => {
                const a = e.target.value === 'ativo'
                setForm(f => ({ ...f, ativo: a, ...(a ? { inativo_motivo: '', inativo_obs: '', inativo_em: '' } : { inativo_em: f.inativo_em || hoje() }) }))
              }}>
                <option value="ativo">Ativo — participa da igreja</option>
                <option value="inativo">Inativo — saiu ou se afastou</option>
              </select>
            </FG>
            {!form.ativo && (<>
              <FG>
                <label>Motivo da saída *</label>
                <select value={form.inativo_motivo || ''} onChange={e => set('inativo_motivo', e.target.value)}>
                  <option value="">— escolha —</option>
                  {MOTIVOS_INATIVO.map(x => <option key={x}>{x}</option>)}
                </select>
              </FG>
              <FG><label>Desde quando</label><input type="date" value={form.inativo_em || ''} onChange={e => set('inativo_em', e.target.value)} /></FG>
              <FG full>
                <label>Detalhe <span style={{ fontWeight: 400, color: 'var(--g)', fontSize: 10 }}>(opcional)</span></label>
                <input value={form.inativo_obs || ''} onChange={e => set('inativo_obs', e.target.value)} placeholder="Para qual igreja foi, para onde mudou..." />
              </FG>
            </>)}
          </FormGrid>

          <Titulo>Vida na igreja</Titulo>
          <FormGrid>
            <FG full>
              <label>Situação</label>
              <select value={form.situacao} onChange={e => set('situacao', e.target.value)}><option>Convidado</option><option>Frequentador</option><option>Membro</option></select>
              <div style={{ fontSize: 10, color: 'var(--g)' }}>
                A regra é o batismo: quem é <strong>batizado nas águas</strong> é Membro; quem participa mas ainda não foi batizado é Frequentador (crianças e quem aceitou Jesus há pouco).
              </div>
              {conflito && <div style={{ fontSize: 10.5, color: 'var(--yel)' }}>⚠ {conflito}</div>}
            </FG>
            <FG><label>Batizado nas águas</label><select value={form.batizado} onChange={e => set('batizado', e.target.value)}><option value="">—</option><option value="sim">Sim</option><option value="nao">Não</option></select></FG>
            <FG><label>Data do batismo</label><input type="date" value={form.batismo_data} onChange={e => set('batismo_data', e.target.value)} /></FG>
            <FG><label>Local do batismo</label><input value={form.batismo_local} onChange={e => set('batismo_local', e.target.value)} /></FG>
            <FG><label>Pastor oficiante</label><input value={form.pastor_batismo} onChange={e => set('pastor_batismo', e.target.value)} /></FG>
            <FG full style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" id="bes" checked={!!form.batismo_es} onChange={e => set('batismo_es', e.target.checked)} style={{ width: 16, height: 16, margin: 0 }} />
              <label htmlFor="bes" style={{ margin: 0, cursor: 'pointer' }}>Batizado no Espírito Santo</label>
            </FG>
            {form.batismo_es && <FG full><label>Data do batismo no Espírito Santo</label><input type="date" value={form.batismo_es_data} onChange={e => set('batismo_es_data', e.target.value)} /></FG>}
            <FG><label>Como chegou à igreja</label><select value={form.origem} onChange={e => set('origem', e.target.value)}><option value="">—</option>{ORIGEM.map(x => <option key={x}>{x}</option>)}</select></FG>
            <FG><label>Por onde foi alcançado</label><select value={form.meio_alcance} onChange={e => set('meio_alcance', e.target.value)}><option value="">—</option>{MEIO_ALCANCE.map(x => <option key={x}>{x}</option>)}</select></FG>
            {form.origem === 'Recebimento' && <FG full><label>Veio de qual tipo de igreja</label><select value={form.origem_denominacao} onChange={e => set('origem_denominacao', e.target.value)}><option value="">—</option>{DENOMINACAO.map(x => <option key={x}>{x}</option>)}</select></FG>}
            <FG><label>Data de recebimento</label><input type="date" value={form.recebido_em} onChange={e => set('recebido_em', e.target.value)} /></FG>
            <FG><label>Membro desde</label><input type="date" value={form.membro_desde} onChange={e => set('membro_desde', e.target.value)} /></FG>
            <FG><label>Igreja anterior</label><input value={form.igreja_anterior} onChange={e => set('igreja_anterior', e.target.value)} /></FG>
            <FG><label>Como conheceu a igreja</label><input value={form.como_conheceu} onChange={e => set('como_conheceu', e.target.value)} /></FG>
            <FG full><label>Observações</label><input value={form.obs} onChange={e => set('obs', e.target.value)} placeholder="Plantão, restrições..." /></FG>
          </FormGrid>

          {isAdmin(user) && (editId
            ? <RegistrosMembro membroId={editId} autor={user?.nome} aviso={(t) => dispatch({ type: 'TOAST', value: t })} />
            : <div style={{ fontSize: 11.5, color: 'var(--g)', marginTop: 14 }}>Notificação, ordenação, histórico e processo disciplinar aparecem aqui depois de salvar o cadastro.</div>)}
        </Modal>
      )}
    </div>
  )
}

function Titulo({ children }) {
  return <div style={{ fontSize: 10.5, fontWeight: 800, color: 'var(--cy)', textTransform: 'uppercase', letterSpacing: '.07em', margin: '16px 0 8px', paddingBottom: 5, borderBottom: '1px solid var(--bd)' }}>{children}</div>
}

const estMenu = {
  caixa: {
    position: 'absolute', top: '100%', right: 0, marginTop: 4, zIndex: 41,
    background: 'var(--s2)', border: '1px solid var(--bd)', borderRadius: 10,
    boxShadow: '0 12px 30px rgba(0,0,0,.45)', minWidth: 208, overflow: 'hidden', padding: 4,
  },
  cabeca: {
    fontSize: 9.5, fontWeight: 800, color: 'var(--g)', textTransform: 'uppercase',
    letterSpacing: '.07em', padding: '7px 10px 5px',
  },
  item: {
    display: 'flex', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left',
    background: 'transparent', border: 'none', borderRadius: 7, padding: '9px 10px',
    fontSize: 12.5, color: 'var(--w)', cursor: 'pointer', fontFamily: 'inherit',
  },
}

function Chip({ children, ativo, alerta, onClick }) {
  return (
    <button onClick={onClick} style={{
      background: ativo ? (alerta ? 'rgba(239,91,91,.15)' : 'var(--cdim)') : 'transparent',
      border: '1px solid ' + (ativo ? (alerta ? 'rgba(239,91,91,.45)' : 'var(--cgl)') : 'var(--bd)'),
      color: ativo ? (alerta ? 'var(--red)' : 'var(--cy)') : 'var(--g)',
      borderRadius: 99, padding: '5px 12px', fontSize: 11.5, fontWeight: ativo ? 700 : 500,
      cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap',
    }}>{children}</button>
  )
}