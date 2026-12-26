import { useState, useMemo } from 'react'
import SeloEnvio from '../components/SeloEnvio.jsx'
import AvisoSaida from '../components/AvisoSaida.jsx'
import ConfDot, { statusConf, corConf } from '../components/ConfDot.jsx'
import ContatoRapido from '../components/ContatoRapido.jsx'
import SeletorPessoa from '../components/SeletorPessoa.jsx'
import { useStore } from '../lib/store.jsx'
import { dbUpsert, dbInsert, dbDelete, dbUpdate, getToken } from '../lib/supabase.js'
import { podeExcluirOuSolicitar } from '../lib/solicitacoes.js'
import { getSabDom, getCultosOrdenados, cultoNomeDe, cultoLabelDe, fmtBR, isCafeConexao, normalizar, waLink, MSG_LV, MSG_GRUPO_LV, MESES, primeiroUltimo, nomeDisp, isAdmin, grupoFuncao } from '../lib/utils.js'
import { MonthNav, Btn, BtnGroup, Modal, FormGrid, FG, Tag, Menu, centralizarNaFileira } from '../components/UI.jsx'
import { Plus, Trash2, FileDown, Sparkles, Map, Check, ChevronRight, Minus, Mail, MessageCircle, Printer, Music4, Sun, Moon, Guitar, Users, ClipboardList, Pencil, Lock, Unlock } from 'lucide-react'

// As seções agora são DINÂMICAS, montadas a partir do Registro de Funções:
// cat 'louvor' = Instrumental (2 vagas + números de louvor)
// cat 'sonoplastia' = Sonoplastia e Comunicação (1 pessoa, sem números)
// Emoji de cada função (não existe emoji de contrabaixo — cordas usam 🎸)
const INST_EMOJI = { Teclado:'🎹', Bateria:'🥁', Baixo:'🎸', Guitarra:'🎸', 'Violão':'🎸', Som:'🎚️', 'Telão':'🖥️', 'Mídia':'🎥', 'Iluminação':'💡', 'Fundo de Pregação':'🎹' }

// Normaliza valor do instrumental para [{nome, louvores:[]}]
const normInst = (val) => {
  const mk = (v) => {
    if (!v) return {nome:'',louvores:[]}
    if (typeof v === 'string') return {nome:v, louvores:[]}
    return {nome:v?.nome||'', louvores:Array.isArray(v?.louvores)?v.louvores:[]}
  }
  if (!val || val === '') return [mk(null), mk(null)]
  if (typeof val === 'string') return [mk(val), mk(null)]
  if (Array.isArray(val)) {
    const arr = val.map(mk)
    while (arr.length < 2) arr.push(mk(null))
    return arr.slice(0,2)
  }
  return [mk(null), mk(null)]
}

function MsgGrupoModal({ esc, mes, ano, membros, musicas, setlists, cultosEspeciais, confirmacoes, ordem, unicos, copiado, setCopiado, onClose }) {
  // Quem avisou que NÃO vai poder (bolinha vermelha) sai da mensagem do grupo.
  const recusou = (nome, c) => statusConf(confirmacoes, nome, c.data, { tipo: c.tipo }) === 'nao_pode'
  const [escopo, setEscopo] = useState('fds')   // 'mes' | 'fds' | 'dia'
  const [diaSlot, setDiaSlot] = useState('')
  const [secao, setSecao] = useState('completo') // 'completo' | 'vocal' | 'instrumental'

  const hj = new Date(); hj.setHours(0,0,0,0)
  const cultos = getCultosOrdenados(mes, ano, cultosEspeciais)
  const { sabs, doms } = getSabDom(mes, ano)

  // Determina quais cultos mostrar
  const cultosSelecionados = (() => {
    if (escopo === 'mes') return cultos
    if (escopo === 'dia' && diaSlot) return cultos.filter(c => `${c.tipo}-${c.idx}` === diaSlot)
    // fds: próximo FDS ou último se todos passados
    const futuros = cultos.filter(c => c.data >= hj)
    const base = futuros.length ? futuros[0] : cultos[cultos.length-1]
    return base ? cultos.filter(c => Math.abs(c.data - base.data) <= 2*24*3600*1000) : []
  })()

  // Monta slots ricos com vocal+solos, inst+louvores e setlist
  const msgSlots = cultosSelecionados.map(c => {
    const slot = `${c.tipo}-${c.idx}`
    const inst = esc[slot]?.inst || {}
    const vocalSolos = esc[slot]?.vocalSolos || {}
    const cultoNome = cultoNomeDe(c)
    const sl = (setlists||[]).find(s => s.data === c.data.toISOString().slice(0,10) && s.culto === cultoNome)
    const slMusicas = sl ? (sl.musicas||[]).map(id => (musicas||[]).find(m => m.id === id)).filter(Boolean) : []

    const vocal = [1,2,3,4,5,6].map(n => esc[`${slot}-v${n}`]).filter(Boolean).filter(nome => !recusou(nome, c)).map(nome => ({
      disp: nomeDisp(nome, membros),
      solos: vocalSolos[nome],
    }))

    const instMap = {}
    // Ordena pelas seções (instrumental → sonoplastia) e inclui qualquer papel extra
    const papeis = [...new Set([...(ordem||[]), ...Object.keys(inst)])]
    papeis.forEach(papel => {
      // Vaga única: só a 1ª pessoa
      const ehUnico = (unicos||[]).includes(papel) || papel === 'Fundo de Pregação'
      const arr = ehUnico ? normInst(inst[papel]).slice(0,1) : normInst(inst[papel])
      const pessoas = arr.filter(x => x.nome && !recusou(x.nome, c)).map(x => ({
        disp: nomeDisp(x.nome, membros),
        louvores: x.louvores || [],
        papel,
      }))
      if (pessoas.length) instMap[papel] = pessoas
    })

    return {
      tipo: c.tipo,
      data: c.data,
      label: c.esp ? cultoLabelDe(c) : (c.tipo === 'sab' ? 'Sabado Manha' : 'Domingo Noite'),
      vocal,
      inst: instMap,
      musicas: slMusicas,
    }
  })

  const texto = MSG_GRUPO_LV(msgSlots, secao)
  const copiar = () => navigator.clipboard.writeText(texto).then(() => setCopiado(true))

  const chipStyle = (active) => ({
    flex:1, padding:'7px', borderRadius:7, cursor:'pointer', fontSize:11, fontWeight:600,
    border: `2px solid ${active?'var(--cy)':'var(--bd)'}`,
    background: active ? 'var(--cdim)' : 'var(--s2)',
    color: active ? 'var(--cy)' : 'var(--g)',
  })

  return (
    <Modal title="Mensagem para o grupo" onClose={onClose} wide
      footer={<><Btn onClick={copiar} variant={copiado?'green':'cyan'}>{copiado?'Copiado!':'Copiar texto'}</Btn><Btn variant="outline" onClick={onClose}>Fechar</Btn></>}>
      <div style={{display:'flex',gap:6,marginBottom:10}}>
        {[['fds','Proximo FDS'],['dia','Dia especifico'],['mes','Todo o mes']].map(([v,l])=>(
          <button key={v} onClick={()=>setEscopo(v)} style={chipStyle(escopo===v)}>{l}</button>
        ))}
      </div>
      <div style={{display:'flex',gap:6,marginBottom:10}}>
        {[['completo','Completo'],['vocal','🎤 Só Vocal'],['instrumental','🎸 Só Instrumental']].map(([v,l])=>(
          <button key={v} onClick={()=>setSecao(v)} style={chipStyle(secao===v)}>{l}</button>
        ))}
      </div>
      {escopo==='dia' && (
        <select value={diaSlot} onChange={e=>setDiaSlot(e.target.value)} style={{width:'100%',marginBottom:10,padding:'7px 8px',fontSize:12}}>
          <option value="">— Selecionar culto —</option>
          {cultos.map(c=>(
            <option key={`${c.tipo}-${c.idx}`} value={`${c.tipo}-${c.idx}`}>{c.esp?c.esp.nome:(c.tipo==='sab'?'Sab':'Dom')} {fmtBR(c.data)}</option>
          ))}
        </select>
      )}
      <div style={{fontSize:10,color:'var(--g)',marginBottom:8}}>
        Copie o texto e cole no grupo do WhatsApp. Solos vocais e musicas por instrumentista aparecem automaticamente quando configurados.
      </div>
      <textarea
        readOnly value={texto||'Nenhuma pessoa escalada para este periodo.'}
        style={{width:'100%',minHeight:260,background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:8,padding:12,fontSize:11,color:'var(--tx)',lineHeight:1.7,resize:'vertical',fontFamily:'monospace',boxSizing:'border-box'}}
        onClick={e=>e.target.select()}
      />
    </Modal>
  )
}

export default function EscalaLouvor() {
  const { state, dispatch } = useStore()
  const { escalasLv, funcoes, membros, musicas, setlists, ocorrencias, confirmacoes, cultosEspeciais, escalaPreg, user } = state
  // Mensagem (tema + texto) que vai ser pregada no dia — vem da Pregação.
  // Serve para a equipe escolher louvores que combinem com a palavra.
  const pregDoDia = (dataISO, cultoNome) => (escalaPreg||[]).find(p => p.data===dataISO && p.culto===cultoNome && (p.tema||p.referencia)) || null
  const _extraPages = user?.extraPages || []
  const _isGestorLouvor = user?.perfil === 'gestor-vocal' || user?.perfil === 'gestor-instrumental'
  const _temPerms = _extraPages.length > 0
  // Gestores salvos antes dos flags louvor-vocal/louvor-instrumental (têm escala-louvor mas nenhum flag)
  // ganham acesso completo por retrocompatibilidade
  const _hasLouvorPage = _extraPages.includes('escala-louvor')
  const _hasVocalFlag = _extraPages.includes('louvor-vocal')
  const _hasInstFlag = _extraPages.includes('louvor-instrumental')
  const _legacyGestor = _hasLouvorPage && !_hasVocalFlag && !_hasInstFlag
  const podeVocal = isAdmin(user) || (_isGestorLouvor && (_temPerms ? (_legacyGestor || _hasVocalFlag) : user?.perfil === 'gestor-vocal'))
  const podeInstrumental = isAdmin(user) || (_isGestorLouvor && (_temPerms ? (_legacyGestor || _hasInstFlag) : user?.perfil === 'gestor-instrumental'))
  const now = new Date()
  const [mes, setMes] = useState(now.getMonth())
  const [ano, setAno] = useState(now.getFullYear())
  const [vocExtra, setVocExtra] = useState({})   // vagas de vocal adicionadas na mão, por culto
  const [saving, setSaving] = useState(false)
  const [fechandoMes, setFechandoMes] = useState(false)
  const [modalSL, setModalSL] = useState(false)
  const [slForm, setSlForm] = useState({ id:null, data:'', culto:'Sábado Manhã', musicas:[], obs:'' })
  const [slBusca, setSlBusca] = useState('')
  const [slMusAberta, setSlMusAberta] = useState(null)   // música expandida dentro do modal de setlist
  const [slDrag, setSlDrag] = useState(null)             // índice da música sendo arrastada no setlist
  const [slDragOver, setSlDragOver] = useState(null)     // índice sobre o qual se está arrastando
  const [slLetraEdit, setSlLetraEdit] = useState(null)   // { id, texto } quando editando a letra ali mesmo
  const [slSalvandoLetra, setSlSalvandoLetra] = useState(false)
  const [slPrevMus, setSlPrevMus] = useState(null)       // música pré-visualizada na lista de busca (ver letra antes de marcar)
  const [slCatFiltro, setSlCatFiltro] = useState(null)   // filtro por momento no setlist (null = todos)
  // A letra está confirmada (cadeado)? Não deixa editar por aqui, igual na aba Músicas.
  const letraConfirmada = (m) => {
    const c = Array.isArray(m?.confirmados) ? m.confirmados : (()=>{ try { return JSON.parse(m?.confirmados||'[]') } catch { return [] } })()
    return c.includes('letra')
  }
  const salvarLetraSetlist = async (id, texto) => {
    setSlSalvandoLetra(true)
    const r = await dbUpdate('musicas', id, { letra: texto })
    setSlSalvandoLetra(false)
    if (r?._err) { dispatch({ type:'TOAST', value:'⚠ Não foi possível salvar a letra.' }); return }
    dispatch({ type:'SET', key:'musicas', value:(musicas||[]).map(x=>x.id===id?{...x,letra:texto}:x) })
    setSlLetraEdit(null)
    dispatch({ type:'TOAST', value:'✅ Letra salva.' })
  }
  const [modalWA, setModalWA] = useState(false)
  const [msgVersao, setMsgVersao] = useState(0)
  const [filtroWA, setFiltroWA] = useState('mes')
  const [filtroSecaoLv, setFiltroSecaoLv] = useState({ vocal: true, instrumental: true })
  const [cultosAbertos, setCultosAbertos] = useState({}) // cultos fechados por padrão
  const [selSlotLv, setSelSlotLv] = useState('') // dia selecionado no seletor de datas
  // Seções dinâmicas a partir do Registro de Funções
  // A SEÇÃO respeita a categoria escolhida no Registro de Funções.
  // O "Fundo de Pregação" tem regra própria onde quer que esteja:
  // vaga única, sem números de louvor.
  const instsMusica = (funcoes||[]).filter(f=>f.cat==='louvor' && f.nome!=='Vocal Equipe').map(f=>f.nome)
  const instsTecnica = (funcoes||[]).filter(f=>f.cat==='sonoplastia').map(f=>f.nome)
  const instsAll = [...instsMusica, ...instsTecnica]
  const isUnico = (papel) => instsTecnica.includes(papel) || papel === 'Fundo de Pregação'
  // Sufixo "(Tom X · Y BPM)" exibido junto ao nome das músicas
  const musInfo = (m) => {
    if (!m) return ''
    const p = [m.tomIg||m.tom_ig ? `Tom ${m.tomIg||m.tom_ig}` : null, m.bpm ? `${m.bpm} BPM` : null].filter(Boolean)
    return p.length ? ` (${p.join(' · ')})` : ''
  }
  // Momentos do culto (categoria da música): etiqueta colorida
  const catsDe = (m) => Array.isArray(m?.cat) ? m.cat : (m?.cat ? [m.cat] : [])
  const CORES_CAT = { 'Celebração':'#f59e0b', 'Ministração':'#5e81f4', 'Adoração':'#a855f7', 'Ceia':'#ef4444' }
  const catTags = (m) => catsDe(m).filter(Boolean).map(c=>(
    <span key={c} style={{fontSize:9.5,fontWeight:700,padding:'1px 6px',borderRadius:4,marginLeft:4,background:(CORES_CAT[c]||'#888')+'22',color:CORES_CAT[c]||'#aaa',border:`1px solid ${(CORES_CAT[c]||'#888')}55`,whiteSpace:'nowrap'}}>{c}</span>
  ))
  // Relatórios
  const [modalRel, setModalRel] = useState(false)
  const [relTipo, setRelTipo] = useState('louvores') // 'louvores' | 'pessoa'
  const [relAno, setRelAno] = useState(new Date().getFullYear())
  const [relMeses, setRelMeses] = useState([new Date().getMonth()])
  const [relPessoa, setRelPessoa] = useState('')
  const [relSecao, setRelSecao] = useState('ambos') // 'vocal' | 'instrumental' | 'ambos'
  const [modalMapa, setModalMapa] = useState(false)
  const [modalGrupo, setModalGrupo] = useState(false)
  const [copiado, setCopiado] = useState(false)
  const [diaSlotWA, setDiaSlotWA] = useState('')
  const [modalConfLv, setModalConfLv] = useState(null) // {slot, data, tipo}
  const [confRespLv, setConfRespLv] = useState('sim')
  const [ocItensLv, setOcItensLv] = useState([])
  const [ocMusLv, setOcMusLv] = useState([]) // trocas de música: {saiu, entrou, motivo}
  const [savingConfLv, setSavingConfLv] = useState(false)
  const [avisoSaidaLv, setAvisoSaidaLv] = useState(null)

  const hoje2 = new Date(); hoje2.setHours(0,0,0,0)

  // Trocou/removeu alguém de uma função do louvor: oferece avisar que saiu (pode
  // já ter recebido e-mail deste dia). Mesma proteção do culto/EB.
  const dispararSaidaLv = (slot, funcao, prevNome, novoNome) => {
    if (!prevNome || prevNome === novoNome) return
    const ehSab = slot.startsWith('sab')
    const d = ehSab ? sabs[parseInt(slot.split('-')[1])] : doms[parseInt(slot.split('-')[1])]
    const mb = (membros||[]).find(m=>m.nome===prevNome)
    if (d) setAvisoSaidaLv({ nome: prevNome, email: mb?.email||'', funcao, data: d, rotuloDia: ehSab?'Sáb':'Dom' })
  }

  const ocorrenciasLvSlot = (slot) => (ocorrencias||[]).filter(o=>o.ano===ano&&o.mes===mes+1&&o.slot===slot&&o.tipo==='louvor')

  const MARCA_MUS = '🎵 Música'
  const abrirConfLv = (slot, data, tipo) => {
    const ex = ocorrenciasLvSlot(slot)
    const reais = ex.filter(o=>o.funcao!=='_confirmado')
    const faltas = reais.filter(o=>o.funcao!==MARCA_MUS)
    const trocas = reais.filter(o=>o.funcao===MARCA_MUS)
    setConfRespLv(reais.length?'nao':'sim')
    setOcItensLv(faltas.map(o=>({funcao:o.funcao||'',nome_original:o.nome_original||'',substituto:o.substituto||'',motivo:o.motivo||''})))
    setOcMusLv(trocas.map(o=>({saiu:o.nome_original||'',entrou:o.substituto||'',motivo:o.motivo||''})))
    const dataStr = data instanceof Date ? data.toISOString().slice(0,10) : String(data).slice(0,10)
    const cultoNome = tipo==='sab' ? 'Sábado Manhã' : tipo==='dom' ? 'Domingo Noite' : null
    setModalConfLv({slot,data,tipo,dataStr,cultoNome})
  }

  const salvarConfLv = async () => {
    const {slot} = modalConfLv
    setSavingConfLv(true)
    const existentes = ocorrenciasLvSlot(slot)
    // Confirmações não são ocorrências: apagar/criar não deve poluir a auditoria.
    await Promise.all(existentes.map(o=>dbDelete('ocorrencias',o.id,null,{ semAudit: o.funcao==='_confirmado' })))
    let novos = []
    // Confirmar é confirmar: marca SEMPRE o dia como confirmado, tenha havido
    // ocorrência/troca ou não.
    const rowConf = {ano,mes:mes+1,slot,tipo:'louvor',funcao:'_confirmado',nome_original:null,substituto:null,motivo:null}
    const novoConf = await dbInsert('ocorrencias',rowConf,null,{ semAudit: true })
    novos.push(novoConf||{id:Date.now(),...rowConf})
    if (confRespLv!=='sim') {
      for (const it of ocItensLv) {
        if (!it.funcao) continue
        const row = {ano,mes:mes+1,slot,tipo:'louvor',funcao:it.funcao,nome_original:it.nome_original||null,substituto:it.substituto||null,motivo:it.motivo||null}
        const novo = await dbInsert('ocorrencias',row)
        novos.push(novo||{id:Date.now()+Math.random(),...row})
      }
      // Trocas de música: guardadas como ocorrência com função "🎵 Música"
      // (música que saiu → música que entrou), vinculadas ao dia e ao repertório.
      for (const m of ocMusLv) {
        if (!m.saiu && !m.entrou) continue
        const row = {ano,mes:mes+1,slot,tipo:'louvor',funcao:MARCA_MUS,nome_original:m.saiu||null,substituto:m.entrou||null,motivo:m.motivo||null}
        const novo = await dbInsert('ocorrencias',row)
        novos.push(novo||{id:Date.now()+Math.random(),...row})
      }
    }
    const restantes = (ocorrencias||[]).filter(o=>!(o.ano===ano&&o.mes===mes+1&&o.slot===slot&&o.tipo==='louvor'))
    dispatch({type:'SET',key:'ocorrencias',value:[...restantes,...novos]})
    setSavingConfLv(false); setModalConfLv(null)
    dispatch({type:'TOAST',value:'✅ Confirmação registrada!'})
  }

  const chM = (d) => { let m=mes+d,a=ano; if(m>11){m=0;a++} if(m<0){m=11;a--} setMes(m);setAno(a) }
  const ch = `lv-${ano}-${mes}`
  const esc = escalasLv[ch]||{}
  // Colunas de vocal que os relatórios/mapa precisam neste mês (padrão 3, até 6).
  // Cresce sozinho quando algum culto tem um 4º/5º/6º vocal.
  const nVocMes = (() => {
    let mx = 3
    getCultosOrdenados(mes, ano, cultosEspeciais).forEach(c => {
      for (let n = 6; n > mx; n--) { if (esc[`${c.tipo}-${c.idx}-v${n}`]) { mx = n; break } }
    })
    return Math.min(6, mx)
  })()
  const vocCols = Array.from({ length: nVocMes }, (_, i) => i + 1)
  const { sabs, doms } = getSabDom(mes, ano)

  // Only use registered members - never fallback
  const fnMbs = (nome) => {
    const f = (funcoes||[]).find(x=>x.nome===nome)
    return f && (f.membros||[]).length ? f.membros : []
  }

  // Retorna disponibilidade de um membro numa função
  const getDisp = (nomeFuncao, nomeMembro) => {
    const f = (funcoes||[]).find(x=>x.nome===nomeFuncao)
    return (f?.disponibilidades||{})[nomeMembro] || 'semanal'
  }

  // Verifica se membro está disponível para um slot específico
  const isDisponivel = (disp, tipo, idx) => {
    switch(disp) {
      case 'semanal':       return true
      case 'quinzenal-sab': return tipo === 'sab' && idx % 2 === 0
      case 'quinzenal-dom': return tipo === 'dom' && idx % 2 === 0
      case 'quinzenal-alt': return idx % 2 === 0
      case 'mensal':        return idx === 0
      case 'bimestral':     return idx === 0  // só 1x no mês
      case 'trimestral':    return idx === 0
      case 'livre':         return false       // só manual
      default:              return true
    }
  }

  // Membros disponíveis para um papel em um slot específico
  const fnMbsDisp = (nomeFuncao, tipo, idx) => {
    const f = (funcoes||[]).find(x=>x.nome===nomeFuncao)
    if (!f || !f.membros?.length) return []
    return f.membros.filter(nome => isDisponivel(getDisp(nomeFuncao, nome), tipo, idx))
  }

  // Roster de um slot: quem está escalado em cada função (vocais + instrumentos).
  // É isso que alimenta a confirmação — tudo vinculado, nada digitado na mão.
  const rosterLv = (slot) => {
    const out = []
    for (let n = 1; n <= 6; n++) { const nome = esc[`${slot}-v${n}`]; if (nome) out.push({ label: `Vocal ${n}`, nome }) }
    const inst = esc[slot]?.inst || {}
    Object.entries(inst).forEach(([papel, val]) => {
      const ppl = normInst(val).filter(x => x.nome)
      ppl.forEach((x, i) => out.push({ label: ppl.length > 1 ? `${papel} (${i + 1})` : papel, nome: x.nome }))
    })
    return out
  }

  // Quem é CADASTRADO em alguma função do louvor (vocal/instrumental/sonoplastia).
  // Usado no aviso de conflito para não acusar quem confirmou por outra escala.
  const registradosLouvor = (() => {
    const s = new Set()
    ;(funcoes||[]).forEach(f => { if (f.cat==='louvor' || f.cat==='sonoplastia') (f.membros||[]).forEach(n=>s.add(n)) })
    return s
  })()

  // Ao escolher a função, já traz quem estava escalado (nome_original).
  const setOcFuncaoLv = (i, lbl) => setOcItensLv(its => its.map((o, idx) => {
    if (idx !== i) return o
    const r = rosterLv(modalConfLv.slot).find(x => x.label === lbl)
    return { ...o, funcao: lbl, nome_original: r ? r.nome : o.nome_original }
  }))

  const vocais = fnMbs('Vocal Equipe')

  // Solo vocal: quais louvores cada vocal vai soar
  const getVocalSolos = (slot, nome) => (esc[slot]?.vocalSolos || {})[nome]
  const setVocalSolo = (slot, nome, n, checked) => {
    const cur = esc[slot] || {}
    const prev = cur.vocalSolos || {}
    const existing = Array.isArray(prev[nome]) ? prev[nome] : []
    const next = checked ? [...new Set([...existing, n])].sort((a,b)=>a-b) : existing.filter(x=>x!==n)
    dispatch({ type:'SET', key:'escalasLv', value:{...escalasLv,[ch]:{...esc,[slot]:{...cur,vocalSolos:{...prev,[nome]:next}}}} })
  }
  const setVocalTodos = (slot, nome) => {
    const cur = esc[slot] || {}
    const prev = cur.vocalSolos || {}
    const isTodos = prev[nome] === 'todos'
    dispatch({ type:'SET', key:'escalasLv', value:{...escalasLv,[ch]:{...esc,[slot]:{...cur,vocalSolos:{...prev,[nome]:isTodos?undefined:'todos'}}}} })
  }

  const setVoc = (slot, n, val) => {
    const key = `${slot}-v${n}`
    const prev = esc[key] || ''
    dispatch({ type:'SET', key:'escalasLv', value:{...escalasLv,[ch]:{...esc,[key]:val}} })
    dispararSaidaLv(slot, `Vocal ${n}`, prev, val)
  }

  const setInst = (slot, papel, idx, nome) => {
    const cur = esc[slot]||{}
    const arr = normInst((cur.inst||{})[papel])
    const prevNome = arr[idx]?.nome || ''
    arr[idx] = {...arr[idx], nome, louvores:[]}
    // Se mudar para 1 pessoa (limpa 2ª), reseta louvores da 1ª também
    if (idx === 1 && !nome) arr[0] = {...arr[0], louvores:[]}
    const instVal = arr.every(x=>!x.nome) ? '' : arr
    const inst = {...(cur.inst||{}), [papel]: instVal}
    dispatch({ type:'SET', key:'escalasLv', value:{...escalasLv,[ch]:{...esc,[slot]:{...cur,inst}}} })
    dispararSaidaLv(slot, papel, prevNome, nome)
  }

  const toggleLouvor = (slot, papel, idx, num) => {
    const cur = esc[slot]||{}
    const arr = normInst((cur.inst||{})[papel])
    const lvs = arr[idx].louvores
    arr[idx] = {...arr[idx], louvores: lvs.includes(num) ? lvs.filter(n=>n!==num) : [...lvs,num].sort((a,b)=>a-b)}
    const inst = {...(cur.inst||{}), [papel]: arr}
    dispatch({ type:'SET', key:'escalasLv', value:{...escalasLv,[ch]:{...esc,[slot]:{...cur,inst}}} })
  }

  const setNLouvores = (slot, tipo, n) => {
    const cur = esc[slot]||{}
    dispatch({ type:'SET', key:'escalasLv', value:{...escalasLv,[ch]:{...esc,[slot]:{...cur,nLouvores:n}}} })
  }

  const getNLouvores = (slot, tipo) => esc[slot]?.nLouvores || (tipo==='sab'?4:5)

  const gerarAuto = (modo = null) => {
    // modo: 'vocal' | 'instrumental' | null (usa perfil do usuário)
    const gerarVocal = modo === 'vocal' || (!modo && podeVocal)
    const gerarInstrumental = modo === 'instrumental' || (!modo && podeInstrumental)

    const seed = Math.floor(Math.random() * 9973)
    const smartPick = (lista, usadosVocal, usadosInst, lastUsed, off) => {
      if (!lista.length) return ''
      const pref = lista.filter(p => !usadosVocal.includes(p) && !usadosInst.includes(p) && !lastUsed.includes(p))
      const pool = pref.length ? pref : lista.filter(p => !usadosVocal.includes(p) && !usadosInst.includes(p))
      const final = pool.length ? pool : lista
      return final[(seed+off) % final.length] || ''
    }

    // Começa com cópia da escala atual: gerar só uma seção preserva a outra
    const novoEsc = {...esc}
    const lastVocUsed = []
    const lastInstUsed = {}

    const fillCulto = (slot, tipo, idx, nL) => {
      const slotAtual = esc[slot] || {}
      // Dia fechado (cadeado): o "Gerar" não mexe. novoEsc já tem a cópia intacta.
      if (slotAtual.fechado) return

      if (gerarVocal) {
        // Limpa vagas antigas de vocal antes de regenerar
        for(let n=1;n<=6;n++) delete novoEsc[`${slot}-v${n}`]
        const vocaisDisp = fnMbsDisp('Vocal Equipe', tipo, idx)
        const vU = []
        for(let n=1;n<=nL;n++){
          const p = smartPick(vocaisDisp, vU, [], lastVocUsed, idx*nL+n-1)
          novoEsc[`${slot}-v${n}`] = p
          if(p) vU.push(p)
        }
        lastVocUsed.length = 0
        lastVocUsed.push(...vU)
      }

      if (gerarInstrumental) {
        const instExistente = slotAtual.inst || {}
        if (!novoEsc[slot]) novoEsc[slot] = { inst: {...instExistente} }
        const iU = []
        const vUsados = Array.from({length:6},(_,n)=>novoEsc[`${slot}-v${n+1}`]).filter(Boolean)
        instsAll.forEach((papel,pi)=>{
          const ms = fnMbsDisp(papel, tipo, idx)
          if(!ms.length) return
          const last = lastInstUsed[papel] || []
          const p = smartPick(ms, vUsados, iU, last, idx+pi)
          if (p) {
            novoEsc[slot].inst[papel] = [{nome:p,obs:''},{nome:'',obs:''}]
            iU.push(p)
            lastInstUsed[papel] = [p]
          }
        })
      } else if (!novoEsc[slot]) {
        novoEsc[slot] = { inst: slotAtual.inst || {}, nLouvores: slotAtual.nLouvores, vocalSolos: slotAtual.vocalSolos }
      }
    }

    sabs.forEach((d,i) => fillCulto(`sab-${i}`, 'sab', i, 3))
    doms.forEach((_,i) => fillCulto(`dom-${i}`, 'dom', i, 3))

    dispatch({ type:'SET', key:'escalasLv', value:{...escalasLv,[ch]:novoEsc} })
    dispatch({ type:'TOAST', value:'✨ Louvor gerado!' })
  }


  const salvar = async () => {
    setSaving(true)
    const slots = {}
    Object.entries(esc).forEach(([k,v])=>{
      if(k.match(/-v\d+$/)){
        const slot=k.replace(/-v\d+$/,'')
        if(!slots[slot])slots[slot]={vocal:{}}
        slots[slot].vocal[k.match(/-v(\d+)$/)[1]]=v
      } else if(v&&typeof v==='object'&&(v.inst||v.nLouvores||v.vocalSolos||v.fechado)){
        if(!slots[k])slots[k]={vocal:{}}
        slots[k].inst=v.inst||{}
        if(v.nLouvores) slots[k].nLouvores=v.nLouvores
        if(v.vocalSolos) slots[k].vocalSolos=v.vocalSolos
        if(v.fechado) slots[k].fechado=true
      }
    })
    const rows = Object.entries(slots).map(([slot,s])=>{
      const instData = {...(s.inst||{})}
      if(s.nLouvores) instData._n = s.nLouvores
      if(s.vocalSolos && Object.keys(s.vocalSolos).length) instData._vs = s.vocalSolos
      if(s.fechado) instData._fechado = true
      return {ano,mes:mes+1,slot,vocal:JSON.stringify(s.vocal||{}),instrumental:JSON.stringify(instData)}
    })
    await Promise.all(rows.map(r=>dbUpsert('escalas_lv',r,'ano,mes,slot')))
    setSaving(false)
    dispatch({ type:'TOAST', value:'Louvor salvo!' })
  }

  // Monta a linha do banco para um slot. fechadoOverride permite forçar o estado
  // do cadeado (usado por "Fechar/Abrir dia" e "Fechar mês").
  const rowDoSlot = (slot, fechadoOverride) => {
    const vocal = {}
    for (let n=1; n<=9; n++) { const v = esc[`${slot}-v${n}`]; if(v) vocal[String(n)] = v }
    const cur = esc[slot] || {}
    const instData = {...(cur.inst||{})}
    if (cur.nLouvores) instData._n = cur.nLouvores
    if (cur.vocalSolos && Object.keys(cur.vocalSolos).length) instData._vs = cur.vocalSolos
    const fechado = fechadoOverride !== undefined ? fechadoOverride : !!cur.fechado
    if (fechado) instData._fechado = true
    return { ano, mes:mes+1, slot, vocal:JSON.stringify(vocal), instrumental:JSON.stringify(instData) }
  }

  const salvarSlot = async (slot) => {
    await dbUpsert('escalas_lv', rowDoSlot(slot), 'ano,mes,slot')
    dispatch({ type:'TOAST', value:'Dia salvo!' })
  }

  // Cadeado: fecha ou reabre um dia. Dia fechado não é alterado pelo "Gerar"
  // e fica somente-leitura até alguém reabrir.
  const setFechadoSlot = async (slot, fechado) => {
    const cur = esc[slot] || {}
    dispatch({ type:'SET', key:'escalasLv', value:{...escalasLv,[ch]:{...esc,[slot]:{...cur,fechado}}} })
    await dbUpsert('escalas_lv', rowDoSlot(slot, fechado), 'ano,mes,slot')
    dispatch({ type:'TOAST', value: fechado ? '🔒 Dia fechado.' : '🔓 Dia reaberto.' })
  }

  // Fecha/reabre o mês inteiro de uma vez.
  const fecharOuReabrirMes = async (fechar) => {
    const msg = fechar
      ? 'Fechar o mês inteiro? Todos os cultos ficam trancados (cadeado) e o "Gerar" deixa de mexer neles. Você pode reabrir um dia quando quiser.'
      : 'Reabrir o mês inteiro? Todos os cadeados serão abertos e os dias voltam a poder ser alterados.'
    if (!window.confirm(msg)) return
    setFechandoMes(true)
    const cultos = getCultosOrdenados(mes, ano, cultosEspeciais)
    const novoEsc = {...esc}
    cultos.forEach(c => { const slot = `${c.tipo}-${c.idx}`; novoEsc[slot] = {...(esc[slot]||{}), fechado:fechar} })
    dispatch({ type:'SET', key:'escalasLv', value:{...escalasLv,[ch]:novoEsc} })
    await Promise.all(cultos.map(c => dbUpsert('escalas_lv', rowDoSlot(`${c.tipo}-${c.idx}`, fechar), 'ano,mes,slot')))
    setFechandoMes(false)
    dispatch({ type:'TOAST', value: fechar ? '🔒 Mês fechado — todos os dias trancados.' : '🔓 Mês reaberto.' })
  }

  const abrirSetlist = (data, cultoNome) => {
    const dataStr = data.toISOString().slice(0,10)
    // Se já existe setlist para esse culto, abre para editar
    const existente = (setlists||[]).find(s=>s.data===dataStr&&s.culto===cultoNome)
    if (existente) {
      setSlForm({ id: existente.id, data: existente.data, culto: existente.culto, musicas: Array.isArray(existente.musicas)?existente.musicas:[], obs: existente.obs||'' })
    } else {
      setSlForm({ id: null, data: dataStr, culto: cultoNome, musicas: [], obs: '' })
    }
    setSlBusca(''); setSlPrevMus(null); setSlCatFiltro(null); setModalSL(true)
  }

  const moveMusica = (i, dir) => {
    const j = i + dir
    if (j < 0 || j >= slForm.musicas.length) return
    const arr = [...slForm.musicas];[arr[i], arr[j]] = [arr[j], arr[i]]
    setSlForm(f => ({...f, musicas: arr}))
  }
  // Arrastar com o mouse/dedo: move a música da posição `de` para a posição `para`
  const reordenaMusica = (de, para) => {
    if (de === para || de == null || para == null) return
    setSlForm(f => {
      const arr = [...f.musicas]
      const [item] = arr.splice(de, 1)
      arr.splice(para, 0, item)
      return {...f, musicas: arr}
    })
  }

  // Músicas usadas no fim de semana ANTERIOR à data (1 a 7 dias antes)
  const musicasFdsAnterior = (dataStr) => {
    const d = new Date(dataStr+'T00:00:00')
    const ids = new Set()
    ;(setlists||[]).forEach(s => {
      const sd = new Date(s.data+'T00:00:00')
      const diff = (d - sd) / 86400000
      if (diff >= 1 && diff <= 7) (s.musicas||[]).forEach(id => ids.add(id))
    })
    return ids
  }

  // Padrão da igreja: sábado 4 louvores, domingo 5
  const PADRAO_SETLIST = {
    'Sábado Manhã': ['Celebração','Ministração','Adoração','Adoração'],
    'Domingo Noite': ['Celebração','Celebração','Ministração','Adoração','Ministração'],
  }

  // Gera os setlists de TODOS os cultos do mês que ainda não têm setlist,
  // seguindo o padrão sábado/domingo e sem repetir músicas do FDS anterior
  const gerarMusicasMes = async () => {
    const cultos = getCultosOrdenados(mes, ano, cultosEspeciais)
    const porCat = (cat) => (musicas||[]).filter(m => (Array.isArray(m.cat)?m.cat:[m.cat]).some(c => normalizar(c||'')===normalizar(cat)))
    const todos = [...(setlists||[])] // acumula os gerados p/ regra do FDS anterior
    const novos = []
    const faltando = new Set()
    let pulados = 0
    for (const c of cultos) {
      const dataStr = c.data.toISOString().slice(0,10)
      const cultoNome = cultoNomeDe(c)
      // Não sobrescreve setlist já montado (compara só a parte da data, aaaa-mm-dd)
      if (todos.find(s=>String(s.data).slice(0,10)===dataStr&&s.culto===cultoNome)) { pulados++; continue }
      const d = new Date(dataStr+'T00:00:00')
      const usadas = new Set()
      todos.forEach(s => {
        const sd = new Date(String(s.data).slice(0,10)+'T00:00:00')
        const diff = (d - sd)/86400000
        if (diff>=1&&diff<=7) (s.musicas||[]).forEach(id=>usadas.add(id))
      })
      const padrao = PADRAO_SETLIST[cultoNome]||[]
      const escolhidas = []
      padrao.forEach(cat => {
        const pool = porCat(cat).filter(m=>!escolhidas.includes(m.id)&&!usadas.has(m.id))
        const pf = pool.length ? pool : porCat(cat).filter(m=>!escolhidas.includes(m.id))
        if (!pf.length) { faltando.add(cat); return }
        escolhidas.push(pf[Math.floor(Math.random()*pf.length)].id)
      })
      if (!escolhidas.length) continue
      const row = { data:dataStr, culto:cultoNome, musicas:JSON.stringify(escolhidas), obs:'' }
      const novo = await dbUpsert('setlists', row, 'data,culto')
      const rec = {...(novo||{id:Date.now()+Math.random()}), ...row, musicas:escolhidas}
      todos.push(rec); novos.push(rec)
    }
    if (novos.length) dispatch({type:'SET', key:'setlists', value:[...(setlists||[]), ...novos]})
    if (faltando.size) {
      dispatch({type:'TOAST', value:`⚠ Faltam músicas nas categorias: ${[...faltando].join(', ')}. Categorize no Repertório.`})
    } else if (!novos.length) {
      dispatch({type:'TOAST', value:'Todos os cultos do mês já têm setlist.'})
    } else {
      dispatch({type:'TOAST', value:`✨ ${novos.length} setlist(s) do mês gerado(s)!${pulados?` (${pulados} já existiam)`:''}`})
    }
  }

  const salvarSL = async () => {
    if(!slForm.data||!slForm.musicas.length){dispatch({type:'TOAST',value:'⚠ Selecione data e músicas.'});return}
    // Aviso: repetição de músicas do último fim de semana (pode forçar)
    const usadasAntes = musicasFdsAnterior(slForm.data)
    const repetidas = slForm.musicas.filter(id => usadasAntes.has(id))
    if (repetidas.length) {
      const nomes = repetidas.map(id => (musicas||[]).find(m=>m.id===id)?.nome || `#${id}`).join('\n• ')
      const ok = window.confirm(`⚠ ATENÇÃO: estas músicas já foram cantadas no último fim de semana:\n\n• ${nomes}\n\nDeseja salvar mesmo assim?`)
      if (!ok) return
    }
    const row={data:slForm.data,culto:slForm.culto,musicas:JSON.stringify(slForm.musicas),obs:slForm.obs}
    if (slForm.id) {
      // Editar existente
      await dbUpsert('setlists', {...row, id: slForm.id}, 'id')
      dispatch({type:'SET',key:'setlists',value:(setlists||[]).map(s=>s.id===slForm.id?{...s,...row,musicas:slForm.musicas}:s)})
      dispatch({type:'TOAST',value:'✅ Setlist atualizado!'})
    } else {
      // Upsert por (data,culto): se já existir setlist desse dia, atualiza — nunca duplica.
      const novo=await dbUpsert('setlists',row,'data,culto')
      const base=(setlists||[]).filter(s=>!(String(s.data).slice(0,10)===row.data && s.culto===row.culto))
      dispatch({type:'SET',key:'setlists',value:[...base,{...(novo||{id:Date.now()}),...row,musicas:slForm.musicas}]})
      dispatch({type:'TOAST',value:'🎵 Setlist salvo!'})
    }
    setModalSL(false);setSlForm({id:null,data:'',culto:'Sábado Manhã',musicas:[],obs:''});setSlBusca('')
  }

  // ── Relatórios ────────────────────────────────────────────────────────────
  // Pessoas que participam da equipe de louvor (Registro de Funções)
  const pessoasLouvor = useMemo(() => {
    const s = new Set()
    ;(funcoes||[]).filter(f=>f.cat==='louvor').forEach(f=>(f.membros||[]).forEach(n=>s.add(n)))
    return [...s].sort()
  }, [funcoes])

  const relResultado = useMemo(() => {
    if (!modalRel) return []
    const MARCA = '🎵 Música'
    // Ocorrências de louvor do mês (faltas, substituições e trocas de música),
    // ignorando a marca interna "_confirmado".
    const ocsDe = (m) => (ocorrencias||[]).filter(o=>o.ano===relAno && o.mes===m+1 && o.tipo==='louvor' && o.funcao!=='_confirmado')
    const cultosDe = (m) => getCultosOrdenados(m, relAno, cultosEspeciais)

    if (relTipo === 'louvores') {
      // Contagem de louvores REALMENTE cantados: parte do setlist, aplica as trocas
      // registradas na confirmação (o que saiu não conta, o que entrou conta) E deixa
      // a troca escrita no relatório — a música que entrou, de onde, e o porquê.
      const buscaMus = (nome) => (musicas||[]).find(x=>normalizar(x.nome)===normalizar(nome))
      const cont = {}   // chave: `id:<id>` ou `nome:<slug>` (música fora do repertório)
      const ent = (mus, nomeLivre) => {
        const key = mus ? `id:${mus.id}` : `nome:${normalizar(nomeLivre||'')}`
        if (!cont[key]) cont[key] = { mus, nomeLivre: mus ? null : nomeLivre, count:0, datas:[], entrou:[], saiu:[] }
        return cont[key]
      }
      const bump = (mus, data) => { const e = ent(mus); e.count++; e.datas.push(data) }
      relMeses.forEach(m => {
        const cultos = cultosDe(m)
        const trocasMes = ocsDe(m).filter(o=>o.funcao===MARCA)
        const slotDeSetlist = (s) => {
          const c = cultos.find(c => c.data.toISOString().slice(0,10)===String(s.data).slice(0,10) && cultoNomeDe(c)===s.culto)
          return c ? `${c.tipo}-${c.idx}` : null
        }
        ;(setlists||[]).forEach(s => {
          const d = new Date(String(s.data).slice(0,10)+'T00:00:00')
          if (d.getFullYear()!==relAno || d.getMonth()!==m) return
          const slot = slotDeSetlist(s)
          const trocas = slot ? trocasMes.filter(o=>o.slot===slot) : []
          const saiu = new Set(trocas.map(t=>normalizar(t.nome_original||'')).filter(Boolean))
          ;(s.musicas||[]).forEach(id => {
            const mm = (musicas||[]).find(x=>String(x.id)===String(id))
            if (!mm) return
            if (saiu.has(normalizar(mm.nome))) return   // essa música foi trocada → não foi cantada
            bump(mm, s.data)
          })
          // Registra cada troca nos dois lados (saiu ↔ entrou), com motivo.
          trocas.forEach(t => {
            const nomeSaiu = (t.nome_original||'').trim()
            const nomeEntrou = (t.substituto||'').trim()
            if (nomeEntrou) {
              const mm = buscaMus(nomeEntrou)
              const e = ent(mm, nomeEntrou)
              e.count++; e.datas.push(s.data)
              e.entrou.push({ data:s.data, de:nomeSaiu, motivo:t.motivo||'' })
            }
            if (nomeSaiu) {
              const ms = buscaMus(nomeSaiu)
              const e = ent(ms, nomeSaiu)           // aparece no relatório mesmo sem ter sido cantada
              e.saiu.push({ data:s.data, para:nomeEntrou, motivo:t.motivo||'' })
            }
          })
        })
      })
      return Object.values(cont)
        .filter(r => r.count>0 || r.entrou.length || r.saiu.length)
        .sort((a,b)=>b.count-a.count || (a.mus?.nome||a.nomeLivre||'').localeCompare(b.mus?.nome||b.nomeLivre||''))
    }
    // Relatório por pessoa — agora enxerga faltas e substituições
    if (!relPessoa) return []
    const rows = []
    relMeses.forEach(m => {
      const e = escalasLv?.[`lv-${relAno}-${m}`] || {}
      const { sabs, doms } = getSabDom(m, relAno)
      const dataDe = (slot) => { const i=parseInt(slot.split('-')[1]); return slot.startsWith('sab')?sabs[i]:doms[i] }
      const ocs = ocsDe(m).filter(o=>o.funcao!==MARCA)
      const faltasDaPessoa = ocs.filter(o=>o.nome_original===relPessoa)
      const entradasDaPessoa = ocs.filter(o=>o.substituto===relPessoa)
      // Casa a falta com o papel exato (vocal ou o instrumento), no mesmo culto.
      const achaFalta = (slot, papel) => faltasDaPessoa.find(o=>{
        if (o.slot!==slot) return false
        if (papel==='Vocal') return /^vocal/i.test(o.funcao||'')
        return (o.funcao||'').startsWith(papel)
      })
      Object.entries(e).forEach(([k, v]) => {
        const mv = k.match(/^((sab|dom)-\d+)-v\d+$/)
        if (mv) {
          if (v === relPessoa && relSecao !== 'instrumental') {
            const d = dataDe(mv[1]); if (!d) return
            const f = achaFalta(mv[1], 'Vocal')
            rows.push({ data:d, papel:'Vocal', status: f?'falta':'ok', substituto: f?.substituto||'', motivo: f?.motivo||'' })
          }
        } else if (v && typeof v === 'object' && relSecao !== 'vocal') {
          Object.entries(v.inst||{}).forEach(([papel, val]) => {
            normInst(val).forEach(x => {
              if (x.nome === relPessoa) {
                const d = dataDe(k); if (!d) return
                const f = achaFalta(k, papel)
                rows.push({ data:d, papel, status: f?'falta':'ok', substituto: f?.substituto||'', motivo: f?.motivo||'' })
              }
            })
          })
        }
      })
      // Dias em que ELA ENTROU no lugar de outra pessoa (substituição)
      entradasDaPessoa.forEach(o => {
        const ehVocal = /vocal/i.test(o.funcao||'')
        if (relSecao==='vocal' && !ehVocal) return
        if (relSecao==='instrumental' && ehVocal) return
        const d = dataDe(o.slot); if (!d) return
        rows.push({ data:d, papel:o.funcao||'—', status:'entrou', original:o.nome_original||'', motivo:o.motivo||'' })
      })
    })
    return rows.sort((a,b)=>a.data-b.data)
  }, [modalRel, relTipo, relAno, relMeses, relPessoa, relSecao, setlists, escalasLv, musicas, ocorrencias, cultosEspeciais])

  const excluirSL = async (id) => {
    const sl = (setlists||[]).find(s=>s.id===id)
    const ok = await podeExcluirOuSolicitar(user, dispatch, { tabela:'setlists', registroId:id, descricao:`Excluir setlist de ${sl ? fmtBR(sl.data)+' - '+sl.culto : ''}` })
    if (!ok) return
    await dbDelete('setlists', id)
    dispatch({type:'SET',key:'setlists',value:(setlists||[]).filter(s=>s.id!==id)})
    dispatch({type:'TOAST',value:'🗑 Setlist removido.'})
  }

  const musicasFiltradas = (musicas||[])
    .filter(m => !slBusca || normalizar(m.nome).includes(normalizar(slBusca)) || normalizar(m.artista||'').includes(normalizar(slBusca)))
    .filter(m => !slCatFiltro || catsDe(m).includes(slCatFiltro))

  const CultoCard = ({data,tipo,idx,esp}) => {
    const slot=`${tipo}-${idx}`
    const cafe = tipo==='sab' && !esp && isCafeConexao(data)
    // Vocal: padrão 3 vagas. Para escalar alguém a mais num culto específico,
    // quem edita clica no botão "+ Adicionar vocal" (até o limite de 6).
    let _maxVoc=0; for(let n=6;n>=1;n--){ if(esc[`${slot}-v${n}`]){ _maxVoc=n; break } }
    const nVocal = Math.min(6, Math.max(3, _maxVoc) + (vocExtra[slot]||0))
    const slData=data.toISOString().slice(0,10)
    const cultoNome = cultoNomeDe({tipo, esp})
    const sl=(setlists||[]).find(s=>s.data===slData&&s.culto===cultoNome)
    // Se há setlist salvo, a quantidade de louvores acompanha as músicas escolhidas
    const nLouvores = Math.max(getNLouvores(slot, tipo), (sl?.musicas||[]).length)
    // No modo "um dia por vez" (seletor de datas), o card do dia vem aberto por padrão.
    const aberto = cultosAbertos[slot] !== false
    const fechado = !!esc[slot]?.fechado
    // Resumo de quantas pessoas estão escaladas (mostrado quando fechado)
    const nVoc = [1,2,3,4,5,6].filter(n=>esc[`${slot}-v${n}`]).length
    const nInst = Object.values(esc[slot]?.inst||{}).reduce((a,v)=>a+normInst(v).filter(x=>x.nome).length,0)

    // Conflito: quem CONFIRMOU este culto mas não está mais na escala do louvor
    // (e é cadastrado no louvor — evita alarme falso do culto/EB).
    const cultoConfLv = tipo==='sab' ? 'Sábado Manhã' : tipo==='dom' ? 'Domingo Noite' : null
    const nomesSlotLv = new Set(rosterLv(slot).map(r=>r.nome))
    const conflitos = cultoConfLv
      ? (confirmacoes||[]).filter(x => x.status==='confirmado' && x.culto===cultoConfLv && String(x.data).slice(0,10)===slData && !nomesSlotLv.has(x.membro_nome) && registradosLouvor.has(x.membro_nome))
      : []

    // Renderiza uma função do instrumental/técnica (usado nas duas seções)
    const renderPapel = (papel) => {
      const ms=fnMbs(papel)
      if(!ms.length) return null
      const unico=isUnico(papel)
      const arr=normInst((esc[slot]?.inst||{})[papel])
      const dois=!unico&&!!(arr[0].nome && arr[1].nome)
      const slots2=arr.slice(0,unico?1:2)
      return(
        <div key={papel} style={{padding:'4px 0',borderBottom:'1px solid var(--bd)',opacity:podeInstrumental?1:.7}}>
          <div style={{fontSize:9,color:'var(--g)',marginBottom:3,fontWeight:600}}>{papel}</div>
          <div style={{display:'flex',gap:4}}>
            {slots2.map((item,idx)=>{
              const ccI = corConf(statusConf(confirmacoes, item.nome, data, {tipo}))
              return (
              <div key={idx} style={{flex:1,minWidth:0,background:ccI?.bg||'',borderLeft:ccI?`3px solid ${ccI.bd}`:'',borderRadius:ccI?6:0,padding:ccI?'2px 4px':0}}>
                {podeInstrumental
                  ? <div style={{display:'flex',alignItems:'center',gap:5}}>
                      <select value={item.nome} onChange={e=>setInst(slot,papel,idx,e.target.value)}
                        style={{width:'100%',padding:'4px 5px',fontSize:11,background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:5,color:'var(--w)'}}>
                        <option value="">—</option>
                        {ms.map(n=><option key={n} value={n}>{nomeDisp(n, membros)}</option>)}
                      </select>
                      <ConfDot nome={item.nome} data={data} tipo={tipo} />
                      <ContatoRapido nome={item.nome} onEmail={(info)=>enviarEmailPessoaLv({...info, data})} />
                    </div>
                  : <div style={{display:'flex',alignItems:'center',gap:5,padding:'4px 5px',fontSize:11,color:item.nome?'var(--tx)':'var(--g)'}}>{item.nome?nomeDisp(item.nome,membros):'—'}<ConfDot nome={item.nome} data={data} tipo={tipo} /><ContatoRapido nome={item.nome} onEmail={(info)=>enviarEmailPessoaLv({...info, data})} /></div>
                }
                {dois && item.nome && podeInstrumental && (
                  <div style={{display:'flex',flexWrap:'wrap',gap:2,marginTop:3}}>
                    {Array.from({length:nLouvores},(_,i)=>i+1).map(n=>{
                      const sel=item.louvores.includes(n)
                      const slMusNome = sl ? (musicas||[]).find(m=>m.id===(sl.musicas||[])[n-1])?.nome : null
                      return(
                        <button key={n} onClick={()=>toggleLouvor(slot,papel,idx,n)}
                          title={slMusNome ? `L${n}: ${slMusNome}` : `Louvor ${n}`}
                          style={{width:20,height:20,borderRadius:3,border:`1px solid ${sel?'var(--cy)':'var(--bd)'}`,
                            background:sel?'var(--cy)':'var(--s3)',color:sel?'#000':'var(--g)',
                            cursor:'pointer',fontSize:10,fontWeight:700,padding:0,lineHeight:1}}>
                          {n}
                        </button>
                      )
                    })}
                    {item.louvores.length===0&&<span style={{fontSize:8,color:'var(--g)',alignSelf:'center'}}>—</span>}
                  </div>
                )}
                {!dois && item.nome && idx===0 && !unico && (
                  <div style={{fontSize:8,color:'var(--g)',marginTop:2}}>todos os louvores</div>
                )}
              </div>
            )})}
          </div>
        </div>
      )
    }

    return(
      <div style={{background:'var(--s1)',border:`1px solid ${cafe?'rgba(245,158,11,.4)':'var(--bd)'}`,borderRadius:10,overflow:'hidden',marginBottom:12}}>
        <div onClick={()=>setCultosAbertos(p=>({...p,[slot]: p[slot]===false ? true : false}))} style={{background:cafe?'rgba(245,158,11,.08)':'var(--s2)',padding:'9px 14px',display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,flexWrap:'wrap',cursor:'pointer'}}>
          <div style={{fontSize:12,fontWeight:700,letterSpacing:'-.01em',color:cafe?'var(--yel)':'var(--w)',flex:1,display:'flex',alignItems:'center',gap:8}}>
            <span style={{color:'var(--cy)',display:'inline-flex',transform:aberto?'rotate(90deg)':'none',transition:'transform .15s'}}><ChevronRight size={15}/></span>
            <span style={{display:'inline-flex',alignItems:'center',gap:5,color:esp?'var(--yel)':undefined}}>{esp?<>⭐ {cultoLabelDe({tipo, esp})}</>:tipo==='sab'?<><Sun size={14}/> Sábado</>:<><Moon size={14}/> Domingo</>} — {fmtBR(data)}{cafe?' — ☕ Café e Conexão':''}</span>
            {!aberto && (nVoc+nInst>0) && <span style={{fontSize:9,color:'var(--g)',letterSpacing:0,fontWeight:400}}>🎤 {nVoc} · 🎸 {nInst}</span>}
            {fechado && <span style={{fontSize:9,color:'var(--rd)',fontWeight:700,letterSpacing:0,display:'inline-flex',alignItems:'center',gap:3}}><Lock size={11}/> Fechado</span>}
            {conflitos.length>0 && <span style={{fontSize:9,color:'var(--red)',fontWeight:700,letterSpacing:0}}>⚠ conflito</span>}
          </div>
          {(podeVocal||podeInstrumental) && <span onClick={e=>e.stopPropagation()} style={{display:'contents'}}>
            {aberto && !fechado && <Btn variant="outline" size="xs" onClick={()=>salvarSlot(slot)}>Salvar dia</Btn>}
            <Btn variant={fechado?'danger':'outline'} size="xs" onClick={()=>setFechadoSlot(slot,!fechado)}
              title={fechado?'Dia fechado — clique para reabrir e poder alterar':'Fechar o dia: trava a escala e o "Gerar" deixa de mexer nela'}>
              {fechado ? <><Lock size={13}/> Fechado</> : <><Unlock size={13}/> Fechar dia</>}
            </Btn>
          </span>}
          {/* Confirmação sempre visível, mesmo com o culto fechado */}
          {data <= hoje2 && isAdmin(user) && (() => {
            const ocs = ocorrenciasLvSlot(slot)
            const confirmado = ocs.some(o=>o.funcao==='_confirmado')
            const temOc = ocs.some(o=>o.funcao!=='_confirmado')
            return <span onClick={e=>e.stopPropagation()} style={{display:'contents'}}>
              <Btn variant={confirmado?(temOc?'danger':'outline'):'wa'} size="xs" onClick={()=>abrirConfLv(slot,data,tipo)}>
                {confirmado?(temOc?'⚠ Ocorrência':<><Check size={14}/> Confirmado</>):<><ClipboardList size={14}/> Confirmar</>}
              </Btn>
            </span>
          })()}
          <div onClick={e=>e.stopPropagation()} style={{display:aberto?'flex':'none',alignItems:'center',gap:5,flexShrink:0}}>
            {/* Contador de louvores: − N lv + */}
            <div style={{display:'flex',alignItems:'center',background:'var(--s3)',border:'1px solid var(--bd)',borderRadius:6,overflow:'hidden'}}>
              <button onClick={()=>setNLouvores(slot,tipo,Math.max((sl?.musicas||[]).length||1,nLouvores-1))}
                title={(sl?.musicas||[]).length ? `O setlist tem ${sl.musicas.length} músicas — não dá para reduzir abaixo disso` : undefined}
                style={{width:22,height:26,border:'none',background:'transparent',color:'var(--g)',cursor:'pointer',lineHeight:1,padding:0,display:'inline-flex',alignItems:'center',justifyContent:'center'}}><Minus size={13}/></button>
              <span title={(sl?.musicas||[]).length ? `Acompanha o setlist (${sl.musicas.length} músicas)` : undefined} style={{fontSize:11,fontWeight:700,color:'var(--cy)',minWidth:28,textAlign:'center',padding:'0 2px'}}>
                🎵 {nLouvores}
              </span>
              <button onClick={()=>setNLouvores(slot,tipo,Math.min(9,nLouvores+1))}
                style={{width:22,height:26,border:'none',background:'transparent',color:'var(--g)',cursor:'pointer',lineHeight:1,padding:0,display:'inline-flex',alignItems:'center',justifyContent:'center'}}><Plus size={13}/></button>
            </div>
            <button onClick={()=>abrirSetlist(data, cultoNome)}
              title={sl && sl.musicas?.length ? sl.musicas.map((id,i)=>{const m=(musicas||[]).find(x=>x.id===id);return `${i+1}. ${m?`${m.nome}${musInfo(m)}`:'?'}`}).join('\n') : undefined}
              style={{padding:'4px 10px',fontSize:11,background:sl?'rgba(16,185,129,.15)':'var(--s3)',border:`1px solid ${sl?'rgba(16,185,129,.5)':'var(--bd)'}`,borderRadius:6,color:sl?'var(--gr)':'var(--g)',cursor:'pointer',whiteSpace:'nowrap',display:'inline-flex',alignItems:'center',gap:4}}>
              {sl?<><Music4 size={14}/> Setlist</>:<><Plus size={15}/> Setlist</>}
            </button>
          </div>
        </div>
        {aberto && conflitos.length>0 && (
          <div style={{margin:'9px 14px 0',background:'rgba(239,91,91,.12)',border:'1px solid var(--red)',borderRadius:8,padding:'9px 11px',fontSize:12,color:'var(--tx)'}}>
            <div style={{fontWeight:700,color:'var(--red)',marginBottom:3}}>⚠ Conflito de escala</div>
            {conflitos.map(x=><div key={x.id+String(x.membro_nome)} style={{marginTop:2}}>
              <b>{nomeDisp(x.membro_nome,membros)}</b> confirmou este dia mas <b>não está mais escalado(a)</b> no louvor. Avise que mudou.
            </div>)}
          </div>
        )}
        {aberto && (() => {
          const preg = pregDoDia(slData, cultoNome)
          if (!preg) return null
          return (
            <div style={{margin:'0 14px',marginTop:11,background:'rgba(94,129,244,.10)',border:'1px solid rgba(94,129,244,.35)',borderRadius:8,padding:'8px 11px'}}>
              <div style={{fontSize:9,color:'#8aa0ff',letterSpacing:1,textTransform:'uppercase',fontWeight:700,marginBottom:3}}>📖 Mensagem do dia</div>
              <div style={{fontSize:13,fontWeight:700,color:'var(--w)'}}>{preg.tema || '(tema a definir)'}</div>
              {preg.referencia && <div style={{fontSize:12,color:'var(--cy)',marginTop:1}}>{preg.referencia}</div>}
              {preg.serie && <div style={{fontSize:10.5,color:'var(--g)',marginTop:2}}>Série: {preg.serie}{preg.pregador?` · Pregador: ${nomeDisp(preg.pregador,membros)}`:''}</div>}
            </div>
          )
        })()}
        {aberto && fechado && (podeVocal||podeInstrumental) && (
          <div style={{margin:'11px 14px 0',background:'rgba(239,68,68,.08)',border:'1px solid rgba(239,68,68,.35)',borderRadius:8,padding:'8px 11px',display:'flex',alignItems:'center',gap:8}}>
            <Lock size={14} style={{color:'var(--rd)',flexShrink:0}}/>
            <span style={{fontSize:11.5,color:'var(--tx)',flex:1}}>Dia <b style={{color:'var(--rd)'}}>fechado</b>. A escala está travada e o "Gerar" não mexe nela. Para alterar, clique em <b>Fechado</b> lá em cima para reabrir.</span>
          </div>
        )}
        {aberto && <div className="grid-2" style={{padding:'11px 14px',...(fechado?{pointerEvents:'none',opacity:.6}:{})}}>
            <div>
              <div style={{fontSize:9,color:podeVocal?'var(--cy)':'var(--g)',marginBottom:5,fontWeight:700}}>Vocal {!podeVocal&&<span style={{fontSize:8,color:'var(--g)'}}>(somente leitura)</span>}</div>
              {vocais.length===0 && <div style={{color:'var(--g)',fontSize:11,fontStyle:'italic'}}>Cadastre vocais no Registro de Funções</div>}
              {Array.from({length:nVocal},(_,i)=>{
                const nomeVoc = esc[`${slot}-v${i+1}`] || ''
                const solos = getVocalSolos(slot, nomeVoc)
                const isTodos = solos === 'todos'
                const ccV = corConf(statusConf(confirmacoes, nomeVoc, data, {tipo}))
                return (
                  <div key={i} style={{padding:'5px 8px',borderBottom:'1px solid var(--bd)',opacity:podeVocal?1:.7,background:ccV?.bg||'',borderLeft:`3px solid ${ccV?.bd||'transparent'}`,borderRadius:ccV?6:0}}>
                    <div style={{display:'flex',alignItems:'center',gap:8}}>
                      <div style={{fontSize:9,color:'var(--g)',width:60,flexShrink:0}}>Vocal {i+1}</div>
                      {podeVocal
                        ? <select value={nomeVoc} onChange={e=>setVoc(slot,i+1,e.target.value)} style={{flex:1,padding:'5px 8px',fontSize:11,background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:5,color:'var(--w)'}}><option value="">—</option>{vocais.map(n=><option key={n} value={n}>{nomeDisp(n, membros)}</option>)}</select>
                        : <div style={{flex:1,fontSize:11,color:nomeVoc?'var(--tx)':'var(--g)',padding:'5px 8px'}}>{nomeVoc?nomeDisp(nomeVoc,membros):'—'}</div>
                      }
                      <ConfDot nome={nomeVoc} data={data} tipo={tipo} />
                      <ContatoRapido nome={nomeVoc} onEmail={(info)=>enviarEmailPessoaLv({...info, data})} />
                    </div>
                    {nomeVoc && podeVocal && (
                      <div style={{display:'flex',gap:3,marginTop:4,marginLeft:68,flexWrap:'wrap',alignItems:'center'}}>
                        <span style={{fontSize:8,color:'var(--g)',marginRight:2}}>Solo:</span>
                        <button onClick={()=>setVocalTodos(slot,nomeVoc)} style={{padding:'2px 7px',borderRadius:4,border:`1px solid ${isTodos?'var(--cy)':'var(--bd)'}`,background:isTodos?'var(--cdim)':'transparent',color:isTodos?'var(--cy)':'var(--g)',cursor:'pointer',fontSize:9,fontWeight:600}}>Todos</button>
                        {Array.from({length:nLouvores},(_,j)=>j+1).map(n=>{
                          const sel = Array.isArray(solos) && solos.includes(n)
                          const slMusNome = sl ? (musicas||[]).find(m=>m.id===(sl.musicas||[])[n-1])?.nome : null
                          return <button key={n} onClick={()=>setVocalSolo(slot,nomeVoc,n,!sel)} title={slMusNome ? `L${n}: ${slMusNome}` : `Louvor ${n}`} style={{width:20,height:20,borderRadius:3,border:`1px solid ${sel?'var(--cy)':'var(--bd)'}`,background:sel?'var(--cy)':'transparent',color:sel?'#000':'var(--g)',cursor:'pointer',fontSize:10,fontWeight:700,padding:0,lineHeight:1}}>{n}</button>
                        })}
                      </div>
                    )}
                  </div>
                )
              })}
              {podeVocal && nVocal < 6 && (
                <button onClick={()=>setVocExtra(v=>({...v,[slot]:(v[slot]||0)+1}))}
                  style={{marginTop:6,padding:'4px 10px',fontSize:11,fontWeight:600,background:'transparent',border:'1px dashed var(--cgl)',borderRadius:6,color:'var(--cy)',cursor:'pointer',display:'inline-flex',alignItems:'center',gap:4}}>
                  <Plus size={12}/> Adicionar vocal
                </button>
              )}
              <div style={{fontSize:9,color:podeInstrumental?'var(--cy)':'var(--g)',margin:'14px 0 5px',fontWeight:700}}>Sonoplastia e Comunicação {!podeInstrumental&&<span style={{fontSize:8,color:'var(--g)'}}>(somente leitura)</span>}</div>
              {instsTecnica.map(renderPapel)}
            </div>
            <div>
              <div style={{fontSize:9,color:podeInstrumental?'var(--cy)':'var(--g)',marginBottom:5,fontWeight:700}}>Instrumental {!podeInstrumental&&<span style={{fontSize:8,color:'var(--g)'}}>(somente leitura)</span>}</div>
              {instsMusica.map(renderPapel)}
            </div>
          </div>}
      </div>
    )
  }

  // Próximo FDS
  const proximoFDSSlots = useMemo(() => {
    const hj = new Date(); hj.setHours(0,0,0,0)
    const cultos = getCultosOrdenados(mes, ano, cultosEspeciais).filter(c => c.data >= hj)
    if (!cultos.length) return []
    const first = cultos[0]
    const slots = [`${first.tipo}-${first.idx}`]
    const partner = cultos.find(c => c.tipo !== first.tipo && Math.abs(c.data - first.data) <= 2*24*3600*1000)
    if (partner) slots.push(`${partner.tipo}-${partner.idx}`)
    return slots
  }, [mes, ano])

  const tituloFDS = useMemo(() => {
    return proximoFDSSlots.map(sl => {
      const idx = parseInt(sl.split('-')[1])
      const d = sl.startsWith('esp') ? getCultosOrdenados(mes,ano,cultosEspeciais).find(c=>`${c.tipo}-${c.idx}`===sl)?.data : (sl.startsWith('sab') ? sabs[idx] : doms[idx])
      return d ? fmtBR(d) : ''
    }).filter(Boolean).join(' + ')
  }, [proximoFDSSlots, sabs, doms])

  // Compila escala por pessoa para o modal WhatsApp
  const todasPessoasLv = useMemo(() => { // eslint-disable-line
    const map = {}
    const addLine = (nome, linha) => {
      if (!nome) return
      if (!map[nome]) map[nome] = []
      map[nome].push(linha)
    }
    getCultosOrdenados(mes, ano, cultosEspeciais).forEach(c => {
      const slot = `${c.tipo}-${c.idx}`
      const dataBR = fmtBR(c.data)
      const tipoNome = c.esp ? c.esp.nome : (c.tipo === 'sab' ? 'Sábado' : 'Domingo')
      const linha = `📅 ${tipoNome} ${dataBR}`
      // Setlist do culto: converte números de louvor em NOMES de músicas
      const cultoNome = cultoNomeDe(c)
      const slCulto = (setlists||[]).find(s => s.data === c.data.toISOString().slice(0,10) && s.culto === cultoNome)
      const nomeLouvor = (n) => {
        const id = (slCulto?.musicas||[])[n-1]
        const m = id != null ? (musicas||[]).find(x=>x.id===id) : null
        return m ? m.nome : `L${n}`
      }
      // Vocais
      for (let n = 1; n <= 3; n++) {
        const nome = esc[`${slot}-v${n}`]
        if (nome) addLine(nome, `${linha} — 🎤 Vocal`)
      }
      // Instrumentais
      const inst = esc[slot]?.inst || {}
      const totalLouvores = (slCulto?.musicas?.length) || esc[slot]?.nLouvores || (c.tipo==='sab'?4:5)
      Object.entries(inst).forEach(([papel, val]) => {
        // Vaga única (Sonoplastia/Fundo): considera só a 1ª pessoa
        const arr = isUnico(papel) ? normInst(val).slice(0,1) : normInst(val)
        const dois = !isUnico(papel) && arr[0].nome && arr[1]?.nome
        arr.forEach(item => {
          if (item.nome) {
            // Marcou todos os louvores = "(todos)", em vez de listar um por um.
            // Fundo de Pregação não leva "(todos)" — é uma vaga única, sem músicas
            const marcouTodos = item.louvores.length >= totalLouvores
            const lvObs = papel === 'Fundo de Pregação' ? '' : (dois
              ? (item.louvores.length ? (marcouTodos ? ' (todos)' : ` (${item.louvores.map(nomeLouvor).join(', ')})`) : '')
              : ' (todos)')
            addLine(item.nome, `${linha} — ${INST_EMOJI[papel]||'🎸'} ${papel}${lvObs}`)
          }
        })
      })
    })
    // Busca telefone de cada pessoa
    return Object.entries(map).map(([nome, linhas]) => {
      const mb = (membros||[]).find(m => m.nome === nome)
      return { nome, tel: mb?.tel || null, email: mb?.email || null, linhas }
    }).sort((a,b) => a.nome.localeCompare(b.nome))
  }, [esc, mes, ano, membros, setlists, musicas])

  // Envia SÓ a escala DAQUELE DIA para a pessoa, pelo sistema (Resend), direto
  // do iconezinho de e-mail ao lado do nome — sem abrir o Outlook. (A escala do
  // mês inteiro é o outro botão, no "Enviar Escala".)
  const enviarEmailPessoaLv = async ({ nome, primeiro, data }) => {
    const p = todasPessoasLv.find(x => x.nome === nome)
    if (!p?.email) { dispatch({ type:'TOAST', value:'⚠ Sem e-mail cadastrado.' }); return }
    // Do apanhado do mês, fica só a(s) linha(s) do dia clicado (a data vem
    // completa, dd/mm/aaaa, então não pega outro dia).
    const diaBR = fmtBR(data)
    const linhasDia = (p.linhas || []).filter(l => l.includes(diaBR))
    if (!linhasDia.length) { dispatch({ type:'TOAST', value:'⚠ Essa pessoa não está escalada nesse dia.' }); return }
    dispatch({ type:'TOAST', value:`✉ Enviando para ${primeiro}...` })
    try {
      const r = await fetch('/api/send-email', {
        method:'POST',
        headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${getToken()}` },
        body: JSON.stringify({ pessoas:[{ nome:p.nome, email:p.email, linhas:linhasDia }], tipo:'louvor', mes, ano, escopo:'dia', usuario:user?.nome }),
      })
      const d = await r.json()
      window.dispatchEvent(new Event('email-enviado'))
      dispatch({ type:'TOAST', value: d.enviados ? `✅ E-mail do dia ${diaBR} enviado para ${primeiro}!` : '⚠ Falha ao enviar.' })
    } catch { dispatch({ type:'TOAST', value:'⚠ Erro ao enviar.' }) }
  }

  const pessoasLv = useMemo(() => {
    if (filtroWA === 'fds' && proximoFDSSlots.length) {
      return todasPessoasLv.filter(p =>
        p.linhas.some(linha => proximoFDSSlots.some(sl => {
          const idx = parseInt(sl.split('-')[1])
          const d = sl.startsWith('esp') ? getCultosOrdenados(mes,ano,cultosEspeciais).find(c=>`${c.tipo}-${c.idx}`===sl)?.data : (sl.startsWith('sab') ? sabs[idx] : doms[idx])
          return d && linha.includes(fmtBR(d))
        }))
      ).map(p => ({
        ...p,
        linhas: p.linhas.filter(linha => proximoFDSSlots.some(sl => {
          const idx = parseInt(sl.split('-')[1])
          const d = sl.startsWith('esp') ? getCultosOrdenados(mes,ano,cultosEspeciais).find(c=>`${c.tipo}-${c.idx}`===sl)?.data : (sl.startsWith('sab') ? sabs[idx] : doms[idx])
          return d && linha.includes(fmtBR(d))
        }))
      }))
    }
    if (filtroWA === 'dia' && diaSlotWA) {
      const idx = parseInt(diaSlotWA.split('-')[1])
      const d = diaSlotWA.startsWith('esp') ? getCultosOrdenados(mes,ano,cultosEspeciais).find(c=>`${c.tipo}-${c.idx}`===diaSlotWA)?.data : (diaSlotWA.startsWith('sab') ? sabs[idx] : doms[idx])
      if (!d) return todasPessoasLv
      const dataBR = fmtBR(d)
      return todasPessoasLv
        .filter(p => p.linhas.some(l => l.includes(dataBR)))
        .map(p => ({...p, linhas: p.linhas.filter(l => l.includes(dataBR))}))
    }
    return todasPessoasLv
  }, [todasPessoasLv, filtroWA, proximoFDSSlots, sabs, doms, diaSlotWA])

  // Filtro vocal/instrumental por seção
  const pessoasLvSecao = (() => {
    const { vocal, instrumental } = filtroSecaoLv
    if (vocal && instrumental) return pessoasLv
    return pessoasLv.map(p => ({
      ...p,
      // Linha de vocal tem 🎤; qualquer outra é de instrumental (cada instrumento tem seu emoji)
      linhas: p.linhas.filter(l => (vocal && l.includes('🎤')) || (instrumental && !l.includes('🎤')))
    })).filter(p => p.linhas.length > 0)
  })()

  const previewWA = MSG_LV[msgVersao]('Nome', 'Sabado 07/06 — Vocal\nDomingo 15/06 — Vocal', filtroWA)

  // Setlist do dia selecionado (para incluir na mensagem)
  const setlistDia = filtroWA === 'dia' && diaSlotWA ? (() => {
    const idx = parseInt(diaSlotWA.split('-')[1])
    const d = diaSlotWA.startsWith('esp') ? getCultosOrdenados(mes,ano,cultosEspeciais).find(c=>`${c.tipo}-${c.idx}`===diaSlotWA)?.data : (diaSlotWA.startsWith('sab') ? sabs[idx] : doms[idx])
    if (!d) return null
    const c0 = getCultosOrdenados(mes,ano,cultosEspeciais).find(c=>`${c.tipo}-${c.idx}`===diaSlotWA)
    const cultoNome = c0 ? cultoNomeDe(c0) : (diaSlotWA.startsWith('sab') ? 'Sábado Manhã' : 'Domingo Noite')
    return (setlists||[]).find(s => s.data === d.toISOString().slice(0,10) && s.culto === cultoNome) || null
  })() : null

  const buildMsgLv = (p) => {
    let escala = p.linhas.join('\n')
    if (setlistDia && setlistDia.musicas?.length) {
      const nomes = setlistDia.musicas.map((id,i) => {
        const m = (musicas||[]).find(x=>x.id===id)
        return m ? `${i+1}. ${m.nome}${musInfo(m)}` : null
      }).filter(Boolean)
      if (nomes.length) escala += `\n\nMusicas do dia:\n${nomes.join('\n')}`
    }
    return MSG_LV[msgVersao](p.nome.split(' ')[0], escala, filtroWA)
  }

  const mesSLs=(setlists||[]).filter(s=>{const d=new Date(s.data+'T00:00:00');return d.getMonth()===mes&&d.getFullYear()===ano})
    .sort((a,b)=>String(a.data).localeCompare(String(b.data)))

  return(
    <div>
      <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:14,flexWrap:'wrap',gap:8}}>
        <MonthNav month={mes} year={ano} onPrev={()=>chM(-1)} onNext={()=>chM(1)} />
        <SeloEnvio tipo="louvor" periodo={`${ano}-${mes + 1}`} />
        <BtnGroup>
          <Btn size="sm" onClick={salvar} disabled={saving}>{saving?'Salvando...':'Salvar Mês'}</Btn>
          <Btn variant="wa" size="sm" onClick={()=>setModalWA(true)}><Mail size={14}/> Enviar Escala</Btn>
          <Btn variant="wa" size="sm" onClick={()=>{setCopiado(false);setModalGrupo(true)}}><Users size={14}/> Msg do Grupo</Btn>
          {(() => {
            const cultosMes = getCultosOrdenados(mes,ano,cultosEspeciais)
            const mesTodoFechado = cultosMes.length>0 && cultosMes.every(c=>esc[`${c.tipo}-${c.idx}`]?.fechado)
            return (
              <Menu label="Mais" items={[
                podeVocal && { label: isAdmin(user)?'Gerar Vocal':'Gerar Auto', icon:<Sparkles size={15}/>, onClick:()=>gerarAuto(isAdmin(user)?'vocal':null) },
                isAdmin(user) && { label:'Gerar Instrumental', icon:<Guitar size={15}/>, onClick:()=>gerarAuto('instrumental') },
                (podeVocal||podeInstrumental) && { label:'Gerar Músicas', icon:<Music4 size={15}/>, onClick:gerarMusicasMes },
                (podeVocal||podeInstrumental) && 'sep',
                (podeVocal||podeInstrumental) && (mesTodoFechado
                  ? { label: fechandoMes?'...':'Reabrir Mês', icon:<Unlock size={15}/>, onClick:()=>fecharOuReabrirMes(false), disabled:fechandoMes }
                  : { label: fechandoMes?'...':'Fechar Mês', icon:<Lock size={15}/>, onClick:()=>fecharOuReabrirMes(true), disabled:fechandoMes }),
                { label:'Mapa Geral', icon:<Map size={15}/>, onClick:()=>setModalMapa(true) },
                { label:'Relatórios', icon:<FileDown size={15}/>, onClick:()=>setModalRel(true) },
              ]} />
            )
          })()}
        </BtnGroup>
      </div>
      {/* Legenda das bolinhas de confirmação (do botão no e-mail semanal) */}
      <div style={{display:'flex',gap:14,flexWrap:'wrap',alignItems:'center',marginBottom:12,fontSize:11.5,color:'var(--g)'}}>
        <span style={{fontWeight:700,color:'var(--gl)'}}>Confirmação:</span>
        <span style={{display:'inline-flex',alignItems:'center',gap:5}}><span style={{width:9,height:9,borderRadius:99,background:'var(--grn)',border:'2px solid var(--grn)'}}/> confirmou</span>
        <span style={{display:'inline-flex',alignItems:'center',gap:5}}><span style={{width:9,height:9,borderRadius:99,background:'var(--red)',border:'2px solid var(--red)'}}/> não vai poder</span>
        <span style={{display:'inline-flex',alignItems:'center',gap:5}}><span style={{width:9,height:9,borderRadius:99,background:'var(--yel)',border:'2px solid var(--yel)'}}/> ainda não respondeu</span>
      </div>
      {/* Seletor de datas — dias em pílula; abre só o dia escolhido */}
      {(() => {
        const cultosLv = getCultosOrdenados(mes,ano,cultosEspeciais)
        if (!cultosLv.length) return <div style={{color:'var(--g)',textAlign:'center',padding:'24px 0',fontSize:13}}>Nenhum culto em {MESES[mes]}.</div>
        const slotId = (c) => `${c.tipo}-${c.idx}`
        const hojeStr = new Date().toISOString().slice(0,10)
        const sel = cultosLv.find(c => slotId(c) === selSlotLv)
          || cultosLv.find(c => c.data.toISOString().slice(0,10) >= hojeStr) || cultosLv[cultosLv.length-1]
        const diaMes = (dt) => { const s=dt.toISOString().slice(0,10); const[,mm,dd]=s.split('-'); return `${dd}/${mm}` }
        return (
          <>
            <div className="h-scroll" style={{display:'flex',gap:7,overflowX:'auto',paddingBottom:6,marginBottom:14}}>
              {cultosLv.map(c=>{
                const on = sel && slotId(sel)===slotId(c)
                return (
                  <button key={slotId(c)} ref={on?centralizarNaFileira:undefined} onClick={()=>setSelSlotLv(slotId(c))} style={{
                    background:on?'var(--cy)':'var(--s1)', color:on?'#fff':(c.esp?'var(--cy)':'var(--gl)'),
                    border:`1px solid ${on?'var(--cy)':(c.esp?'var(--cgl)':'var(--bd)')}`,
                    borderRadius:14,padding:'7px 13px',fontSize:12.5,fontWeight:700,whiteSpace:'nowrap',cursor:'pointer',fontFamily:'inherit',flexShrink:0,textAlign:'center',lineHeight:1.3,
                  }}>
                    <span style={{fontSize:10,opacity:.8,display:'block'}}>{diaMes(c.data)}</span>
                    {c.esp?`⭐ ${c.esp.nome}`:(c.tipo==='sab'?'Sáb manhã':'Dom noite')}
                  </button>
                )
              })}
            </div>
            {sel && <div>{CultoCard({data:sel.data,tipo:sel.tipo,idx:sel.idx,esp:sel.esp})}</div>}
          </>
        )
      })()}

      {mesSLs.length>0&&<div style={{marginTop:16}}>
        <div style={{fontSize:16,fontWeight:800,letterSpacing:'-.01em',color:'var(--w)',marginBottom:10}}>Setlists</div>
        {mesSLs.map(s=>{
          const ms=(s.musicas||[]).map(id=>{const m=(musicas||[]).find(x=>x.id===id);return m?`${m.nome}${musInfo(m)}`:'?'})
          return<div key={s.id} style={{background:'var(--s1)',border:'1px solid var(--bd)',borderRadius:10,padding:12,marginBottom:8}}>
            <div style={{display:'flex',gap:9,marginBottom:6,flexWrap:'wrap',alignItems:'center'}}>
              <span style={{color:'var(--cy)',fontSize:12,fontWeight:700,flexShrink:0}}>{new Date(s.data+'T00:00:00').toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'})}</span>
              <strong style={{color:'var(--w)',flex:1}}>{s.culto}</strong>
              <button onClick={()=>excluirSL(s.id)} title="Excluir setlist" style={{background:'rgba(239,68,68,.1)',border:'1px solid rgba(239,68,68,.3)',borderRadius:5,color:'var(--rd)',cursor:'pointer',padding:'2px 8px',display:'inline-flex',alignItems:'center'}}><Trash2 size={14}/></button>
            </div>
            <div style={{display:'flex',flexWrap:'wrap',gap:4}}>{ms.map(m=><Tag key={m} color="cyan">🎵 {m}</Tag>)}</div>
            {s.obs&&<div style={{marginTop:4,fontSize:11,color:'var(--g)'}}>{s.obs}</div>}
          </div>
        })}
      </div>}

      {/* Mapa imprimível — oculto na tela, visível ao imprimir.
          Quando o modal de Relatórios está aberto, quem imprime é o relatório. */}
      {!modalRel && <div className="print-mapa">
        <h2>EQUIPE DE LOUVOR — {MESES[mes].toUpperCase()} {ano}</h2>
        <table>
          <thead>
            <tr>
              <th>Data</th>
              {vocCols.map(n=><th key={n}>V{n}</th>)}
              {instsAll.map(h=><th key={h}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {getCultosOrdenados(mes,ano,cultosEspeciais).map(c=>{
              const slot=`${c.tipo}-${c.idx}`
              const inst=esc[slot]?.inst||{}
              return(
                <tr key={slot}>
                  <td><strong>{fmtBR(c.data)}</strong> {c.tipo==='sab'?'Sáb':'Dom'}</td>
                  {vocCols.map(n=><td key={n}>{esc[`${slot}-v${n}`]||'—'}</td>)}
                  {instsAll.map(p=>{
                    const arr=normInst(inst[p])
                    const nomes=arr.map(x=>x.nome?x.nome.split(' ')[0]:null).filter(Boolean)
                    return <td key={p}>{nomes.length?nomes.join(' / '):'—'}</td>
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>}

      {/* Relatório imprimível — visível só na impressão, quando o modal está aberto */}
      {modalRel && <div className="print-mapa">
        <h2>
          {relTipo==='louvores' ? 'LOUVORES CANTADOS' : `RELATÓRIO — ${nomeDisp(relPessoa, membros).toUpperCase()}${relSecao==='vocal'?' (VOCAL)':relSecao==='instrumental'?' (INSTRUMENTAL)':''}`}
          {' — '}{[...relMeses].sort((a,b)=>a-b).map(m=>MESES[m]).join(', ').toUpperCase()} {relAno}
        </h2>
        {relTipo==='louvores'
          ? <table>
              <thead><tr><th>Vezes</th><th>Música</th><th>Tom</th><th>BPM</th><th>Artista</th><th>Datas</th><th>Trocas</th></tr></thead>
              <tbody>
                {relResultado.map((r,i)=>(
                  <tr key={r.mus?r.mus.id:`l-${i}`}>
                    <td><strong>{r.count}×</strong></td>
                    <td>{r.mus?r.mus.nome:r.nomeLivre}</td>
                    <td>{r.mus?(r.mus.tomIg||r.mus.tom_ig||'—'):'—'}</td>
                    <td>{r.mus?(r.mus.bpm||'—'):'—'}</td>
                    <td>{r.mus?(r.mus.artista||'—'):'—'}</td>
                    <td>{r.datas.map(d=>fmtBR(d)).join(', ')}</td>
                    <td>{[
                      ...r.entrou.map(e=>`Entrou ${fmtBR(e.data).slice(0,5)}${e.de?` no lugar de "${e.de}"`:''}${e.motivo?` (${e.motivo})`:''}`),
                      ...r.saiu.map(e=>`Saiu ${fmtBR(e.data).slice(0,5)}${e.para?` — trocada por "${e.para}"`:''}${e.motivo?` (${e.motivo})`:''}`)
                    ].join('; ')||'—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          : <table>
              <thead><tr><th>Data</th><th>Dia</th><th>Função</th><th>Situação</th></tr></thead>
              <tbody>
                {relResultado.map((r,i)=>(
                  <tr key={i}>
                    <td><strong>{fmtBR(r.data)}</strong></td>
                    <td>{r.data.getDay()===6?'Sábado':'Domingo'}</td>
                    <td>{r.papel}</td>
                    <td>{r.status==='falta'?`Faltou${r.substituto?` (entrou ${nomeDisp(r.substituto,membros)})`:' (vaga não coberta)'}`:r.status==='entrou'?`Entrou no lugar de ${r.original?nomeDisp(r.original,membros):'—'}`:'OK'}{r.motivo?` — ${r.motivo}`:''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
        }
      </div>}

      {/* Mapa Geral */}
      {modalMapa&&(
        <Modal title={`Mapa Geral — ${MESES[mes]} ${ano}`} onClose={()=>setModalMapa(false)} wide
          footer={<><Btn variant="outline" size="sm" onClick={()=>window.print()}><Printer size={14}/> Gerar PDF</Btn><Btn variant="outline" onClick={()=>setModalMapa(false)}>Fechar</Btn></>}>
          {/* Celular: um cartão por culto, em vez de arrastar a tabela de lado */}
          <div className="so-celular">
            {getCultosOrdenados(mes,ano,cultosEspeciais).map(c=>{
              const slot=`${c.tipo}-${c.idx}`
              const inst=esc[slot]?.inst||{}
              const vocais=[1,2,3,4,5,6].map(n=>esc[`${slot}-v${n}`]).filter(Boolean)
              const tocando=instsAll.map(p=>{
                const nomes=normInst(inst[p]).map(x=>x.nome?(x.obs?`${x.nome.split(' ')[0]} (${x.obs})`:x.nome.split(' ')[0]):null).filter(Boolean)
                return nomes.length?[p,nomes.join(' / ')]:null
              }).filter(Boolean)
              return (
                <div key={slot} style={{background:'var(--s1)',border:'1px solid var(--bd)',borderRadius:10,padding:'11px 13px',marginBottom:8}}>
                  <div style={{display:'flex',alignItems:'center',gap:6,marginBottom:7,paddingBottom:6,borderBottom:'1px solid var(--bd)'}}>
                    <span style={{fontSize:13}}>{c.tipo==='sab'?'☀':'🌙'}</span>
                    <strong style={{fontSize:13,color:'var(--w)'}}>{fmtBR(c.data)}</strong>
                    <span style={{fontSize:11,color:'var(--g)'}}>{c.tipo==='sab'?'Sábado':'Domingo'}</span>
                  </div>
                  <div style={{display:'flex',justifyContent:'space-between',gap:10,fontSize:12,padding:'3px 0'}}>
                    <span style={{color:'var(--g)',flexShrink:0}}>Vocal</span>
                    <span style={{color:vocais.length?'var(--tx)':'var(--g)',textAlign:'right'}}>{vocais.length?vocais.join(', '):'—'}</span>
                  </div>
                  {tocando.length
                    ? tocando.map(([p,nomes])=>(
                      <div key={p} style={{display:'flex',justifyContent:'space-between',gap:10,fontSize:12,padding:'3px 0'}}>
                        <span style={{color:'var(--g)',flexShrink:0}}>{p}</span>
                        <span style={{color:'var(--tx)',textAlign:'right'}}>{nomes}</span>
                      </div>
                    ))
                    : <div style={{fontSize:11.5,color:'var(--g)',padding:'3px 0'}}>Sem instrumental escalado</div>}
                </div>
              )
            })}
          </div>
          <div className="table-scroll so-computador">
            <table style={{width:'100%',borderCollapse:'collapse',fontSize:11,minWidth:700}}>
              <thead>
                <tr style={{background:'var(--s2)'}}>
                  {['Data',...vocCols.map(n=>`V${n}`),...instsAll].map(h=>(
                    <th key={h} style={{padding:'7px 8px',textAlign:'left',color:'var(--cy)',fontFamily:'var(--font-display)',fontSize:10,letterSpacing:1,borderBottom:'2px solid var(--bd)',whiteSpace:'nowrap'}}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {getCultosOrdenados(mes,ano,cultosEspeciais).map(c=>{
                  const slot=`${c.tipo}-${c.idx}`
                  const inst=esc[slot]?.inst||{}
                  return(
                    <tr key={slot} style={{borderBottom:'1px solid var(--bd)'}}>
                      <td style={{padding:'7px 8px',whiteSpace:'nowrap'}}>
                        <span style={{fontWeight:600,color:'var(--w)'}}>{fmtBR(c.data)}</span>
                        <span style={{marginLeft:5,fontSize:10,color:c.tipo==='sab'?'var(--yel)':'var(--cy)'}}>{c.tipo==='sab'?'☀':'🌙'}</span>
                      </td>
                      {vocCols.map(n=>(
                        <td key={n} style={{padding:'7px 8px',color:esc[`${slot}-v${n}`]?'var(--tx)':'var(--g)'}}>{esc[`${slot}-v${n}`]||'—'}</td>
                      ))}
                      {instsAll.map(p=>{
                        const arr=normInst(inst[p])
                        const nomes=arr.map(x=>x.nome?(x.obs?`${x.nome.split(' ')[0]} (${x.obs})`:x.nome.split(' ')[0]):null).filter(Boolean)
                        return <td key={p} style={{padding:'7px 8px',color:nomes.length?'var(--tx)':'var(--g)',fontSize:10}}>{nomes.length?nomes.join(' / '):'—'}</td>
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Modal>
      )}

      {/* Modal Mensagem para Grupo */}
      {modalGrupo&&<MsgGrupoModal esc={esc} mes={mes} ano={ano} membros={membros} musicas={musicas} setlists={setlists} cultosEspeciais={cultosEspeciais} confirmacoes={confirmacoes} ordem={instsAll} unicos={instsTecnica} copiado={copiado} setCopiado={setCopiado} onClose={()=>setModalGrupo(false)} />}

      {/* Modal confirmação Louvor */}
      {modalConfLv && (
        <Modal title={`Confirmar Louvor — ${fmtBR(modalConfLv.data)}`} onClose={()=>setModalConfLv(null)}
          footer={<><Btn variant="outline" onClick={()=>setModalConfLv(null)}>Cancelar</Btn><Btn onClick={salvarConfLv} disabled={savingConfLv}>{savingConfLv?'Salvando...':'Salvar'}</Btn></>}>
          <div style={{marginBottom:14}}>
            <label style={{fontSize:12,color:'var(--g)'}}>Tudo ocorreu como planejado?</label>
            <div style={{display:'flex',gap:8,marginTop:6}}>
              <Btn variant={confRespLv==='sim'?'green':'outline'} onClick={()=>setConfRespLv('sim')}><Check size={14}/> Sim</Btn>
              <Btn variant={confRespLv==='nao'?'danger':'outline'} onClick={()=>setConfRespLv('nao')}>❌ Não</Btn>
            </div>
          </div>
          {confRespLv==='nao' && (() => {
            const roster = rosterLv(modalConfLv.slot)
            const usados = ocItensLv.map(o=>o.funcao).filter(Boolean)
            const membrosOrd = [...(membros||[])].sort((a,b)=>a.nome.localeCompare(b.nome))
            return (
            <div>
              <div style={{fontSize:11.5,color:'var(--g)',marginBottom:10}}>Marque quem <b style={{color:'var(--red)'}}>faltou</b>. Escolha a função — o sistema já traz quem estava escalado — e, se houve, quem substituiu.</div>
              {ocItensLv.map((it,i)=>(
                <div key={i} style={{background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:8,padding:12,marginBottom:10}}>
                  <FormGrid>
                    <FG><label>Função (da escala)</label>
                      <select value={it.funcao} onChange={e=>setOcFuncaoLv(i,e.target.value)}>
                        <option value="">— escolher —</option>
                        {roster.map(r=><option key={r.label} value={r.label} disabled={usados.includes(r.label)&&r.label!==it.funcao}>{r.label} — {nomeDisp(r.nome,membros)}</option>)}
                      </select>
                    </FG>
                    <FG><label>Quem faltou</label><input value={it.nome_original?nomeDisp(it.nome_original,membros):''} readOnly placeholder="(escolha a função)" style={{opacity:.85,cursor:'default'}} /></FG>
                    <FG><label>Quem substituiu (se houve)</label>
                      <SeletorPessoa value={it.substituto} onChange={v=>setOcItensLv(its=>its.map((o,idx)=>idx===i?{...o,substituto:v}:o))}
                        membros={membros} grupo={grupoFuncao(funcoes, it.funcao)} excluir={it.nome_original}
                        placeholder="— ninguém (ficou vago) —" vazioLabel="— ninguém (ficou vago) —" />
                    </FG>
                    <FG><label>Motivo</label><input value={it.motivo} onChange={e=>setOcItensLv(its=>its.map((o,idx)=>idx===i?{...o,motivo:e.target.value}:o))} placeholder="Ex: trabalho, viagem, doente..." /></FG>
                  </FormGrid>
                  <div style={{textAlign:'right',marginTop:6}}><Btn variant="danger" size="xs" onClick={()=>setOcItensLv(its=>its.filter((_,idx)=>idx!==i))}><Trash2 size={14}/> Remover</Btn></div>
                </div>
              ))}
              <Btn variant="outline" size="sm" disabled={ocItensLv.length>=roster.length} onClick={()=>setOcItensLv(its=>[...its,{funcao:'',nome_original:'',substituto:'',motivo:''}])}><Plus size={15}/> Marcar quem faltou</Btn>
            </div>
            )
          })()}
          {confRespLv==='nao' && (() => {
            const dataStr = modalConfLv.dataStr
            const sl = (setlists||[]).find(s => String(s.data).slice(0,10)===dataStr && (!modalConfLv.cultoNome || s.culto===modalConfLv.cultoNome)) || (setlists||[]).find(s => String(s.data).slice(0,10)===dataStr)
            const nomeMus = (id) => (musicas||[]).find(m=>m.id===id)?.nome || ''
            const planoIds = sl ? (Array.isArray(sl.musicas)?sl.musicas:(()=>{try{return JSON.parse(sl.musicas||'[]')}catch{return[]}})()) : []
            const planejadas = planoIds.map(nomeMus).filter(Boolean)
            const repertorio = [...(musicas||[])].sort((a,b)=>a.nome.localeCompare(b.nome))
            return (
            <div style={{marginTop:16,borderTop:'1px solid var(--bd)',paddingTop:14}}>
              <div style={{fontSize:11,color:'var(--g)',letterSpacing:1,textTransform:'uppercase',marginBottom:6}}>Trocou alguma música?</div>
              <div style={{fontSize:11.5,color:'var(--g)',marginBottom:10}}>Se precisou mudar o repertório (falta de alguém, mudança de direção…), registre: o que <b style={{color:'var(--red)'}}>saiu</b> → o que <b style={{color:'var(--grn)'}}>entrou</b>.</div>
              {ocMusLv.map((m,i)=>(
                <div key={i} style={{background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:8,padding:12,marginBottom:10}}>
                  <FormGrid>
                    <FG><label>Música que saiu</label>
                      <select value={m.saiu} onChange={e=>setOcMusLv(a=>a.map((x,idx)=>idx===i?{...x,saiu:e.target.value}:x))}>
                        <option value="">— escolher —</option>
                        {m.saiu && !planejadas.includes(m.saiu) && <option value={m.saiu}>{m.saiu}</option>}
                        {planejadas.map(n=><option key={n} value={n}>{n}</option>)}
                      </select>
                    </FG>
                    <FG><label>Música que entrou</label>
                      <select value={m.entrou} onChange={e=>setOcMusLv(a=>a.map((x,idx)=>idx===i?{...x,entrou:e.target.value}:x))}>
                        <option value="">— escolher —</option>
                        {m.entrou && !repertorio.some(r=>r.nome===m.entrou) && <option value={m.entrou}>{m.entrou}</option>}
                        {repertorio.map(r=><option key={r.id} value={r.nome}>{r.nome}</option>)}
                      </select>
                    </FG>
                    <FG><label>Motivo</label><input value={m.motivo} onChange={e=>setOcMusLv(a=>a.map((x,idx)=>idx===i?{...x,motivo:e.target.value}:x))} placeholder="Ex: faltou o tecladista, mudança de direção..." /></FG>
                  </FormGrid>
                  <div style={{textAlign:'right',marginTop:6}}><Btn variant="danger" size="xs" onClick={()=>setOcMusLv(a=>a.filter((_,idx)=>idx!==i))}><Trash2 size={14}/> Remover</Btn></div>
                </div>
              ))}
              <Btn variant="outline" size="sm" onClick={()=>setOcMusLv(a=>[...a,{saiu:'',entrou:'',motivo:''}])}><Plus size={15}/> Registrar troca de música</Btn>
            </div>
            )
          })()}
        </Modal>
      )}

      {/* Modal WhatsApp — Enviar Escala */}
      {modalWA&&(
        <Modal title={`Enviar Escala de Louvor — ${MESES[mes]} ${ano}`} onClose={()=>setModalWA(false)} wide
          footer={<Btn variant="outline" onClick={()=>setModalWA(false)}>Fechar</Btn>}>
          {/* Filtro mês / FDS / Dia */}
          <div style={{display:'flex',gap:6,marginBottom:10,flexWrap:'wrap'}}>
            {[['mes','Todo o mes'],['fds','Proximo FDS'],['dia','Dia especifico']].map(([v,l])=>(
              <button key={v} onClick={()=>setFiltroWA(v)} style={{flex:1,padding:'7px',borderRadius:7,border:`2px solid ${filtroWA===v?'var(--cy)':'var(--bd)'}`,background:filtroWA===v?'var(--cdim)':'var(--s2)',color:filtroWA===v?'var(--cy)':'var(--g)',cursor:'pointer',fontSize:11,fontWeight:600,minWidth:80}}>
                {l}{v==='fds'&&filtroWA==='fds'&&tituloFDS?` (${tituloFDS})`:''}
              </button>
            ))}
          </div>
          {filtroWA==='dia'&&(
            <select value={diaSlotWA} onChange={e=>setDiaSlotWA(e.target.value)} style={{width:'100%',marginBottom:10,padding:'7px 8px',fontSize:12}}>
              <option value="">— Selecionar culto —</option>
              {getCultosOrdenados(mes,ano,cultosEspeciais).map(c=>(
                <option key={`${c.tipo}-${c.idx}`} value={`${c.tipo}-${c.idx}`}>{c.esp?c.esp.nome:(c.tipo==='sab'?'Sab':'Dom')} {fmtBR(c.data)}</option>
              ))}
            </select>
          )}
          {/* Filtro por seção */}
          <div style={{display:'flex',gap:10,marginBottom:12,padding:'8px 12px',background:'var(--s2)',borderRadius:8,border:'1px solid var(--bd)'}}>
            <span style={{fontSize:11,color:'var(--g)',alignSelf:'center',marginRight:4}}>Seção:</span>
            {[['vocal','🎤 Vocal'],['instrumental','🎸 Instrumental']].map(([k,l])=>(
              <label key={k} onClick={()=>setFiltroSecaoLv(f=>({...f,[k]:!f[k]}))} style={{display:'flex',alignItems:'center',gap:5,cursor:'pointer',fontSize:11,color:filtroSecaoLv[k]?'var(--cy)':'var(--g)',padding:'4px 8px',borderRadius:6,border:`1px solid ${filtroSecaoLv[k]?'var(--cy)':'var(--bd)'}`,background:filtroSecaoLv[k]?'var(--cdim)':'transparent'}}>
                <input type="checkbox" checked={filtroSecaoLv[k]} readOnly style={{accentColor:'var(--cy)',width:12,height:12}} />{l}
              </label>
            ))}
          </div>
          <div style={{marginBottom:12}}>
            <label>Selecionar Mensagem</label>
            <select value={msgVersao} onChange={e=>setMsgVersao(parseInt(e.target.value))} style={{marginTop:4}}>
              <option value={0}>Aviso 1 — "Contamos com você"</option>
              <option value={1}>Aviso 2 — "Que alegria ter você"</option>
              <option value={2}>Aviso 3 — "É uma honra servir"</option>
              <option value={3}>🔔 Lembrete — "Esse FDS é você!"</option>
            </select>
          </div>
          <div style={{background:'var(--s2)',borderRadius:8,padding:12,fontSize:12,lineHeight:1.8,color:'var(--tx)',whiteSpace:'pre-wrap',borderLeft:'3px solid var(--cy)',marginBottom:14,maxHeight:130,overflowY:'auto'}}>{previewWA}</div>
          {pessoasLvSecao.length===0
            ? <div style={{color:'var(--g)',fontSize:13,textAlign:'center',padding:20}}>{filtroWA==='fds'?'Nenhum escalado para o próximo FDS.':'Nenhuma pessoa escalada neste mês ainda.'}</div>
            : <>
              {pessoasLvSecao.some(p=>p.email) && (
                <div style={{marginBottom:12,display:'flex',justifyContent:'flex-end'}}>
                  <button onClick={async()=>{
                    const comEmail=pessoasLvSecao.filter(p=>p.email)
                    dispatch({type:'TOAST',value:`✉ Enviando para ${comEmail.length}...`})
                    try{const r=await fetch('/api/send-email',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${getToken()}`},body:JSON.stringify({pessoas:comEmail.map(p=>({nome:p.nome,email:p.email,linhas:p.linhas})),tipo:'louvor',mes,ano,escopo:filtroWA,usuario:user?.nome})});const d=await r.json();window.dispatchEvent(new Event('email-enviado'));dispatch({type:'TOAST',value:`✅ ${d.enviados} e-mail(s)!${d.semEmail?` (${d.semEmail} sem e-mail)`:''}`})}catch{dispatch({type:'TOAST',value:'⚠ Erro.'})}
                  }} style={{padding:'7px 14px',borderRadius:7,border:'1px solid var(--cgl)',background:'var(--cdim)',color:'var(--cy)',cursor:'pointer',fontSize:12,fontWeight:600,display:'inline-flex',alignItems:'center',gap:5}}>
                    <Mail size={14}/> Enviar todos por email ({pessoasLvSecao.filter(p=>p.email).length})
                  </button>
                </div>
              )}
              {pessoasLvSecao.map(p=>(
              <div key={p.nome} style={{display:'flex',alignItems:'flex-start',gap:10,padding:'10px 0',borderBottom:'1px solid var(--bd)'}}>
                <div style={{flex:1}}>
                  <div style={{fontSize:12,fontWeight:600,color:'var(--w)'}}>{p.nome}</div>
                  <div style={{fontSize:11,color:'var(--g)',marginTop:3,lineHeight:1.7}}>{p.linhas.map((l,i)=><div key={i}>{l}</div>)}</div>
                </div>
                <div style={{display:'flex',gap:5,flexShrink:0,alignItems:'center'}}>
                  {p.tel ? <a href={waLink(p.tel, buildMsgLv(p))} target="_blank" rel="noopener" style={{display:'inline-flex',alignItems:'center',gap:4,padding:'5px 10px',background:'rgba(34,197,94,.12)',border:'1px solid rgba(34,197,94,.3)',borderRadius:6,color:'var(--grn)',textDecoration:'none',fontSize:11,fontWeight:600}}><MessageCircle size={14}/></a> : <span style={{fontSize:10,color:'var(--g)'}}>sem tel</span>}
                  <button title={p.email?'Enviar email':'Sem e-mail cadastrado'} onClick={async()=>{
                    if(!p.email){dispatch({type:'TOAST',value:'⚠ Sem e-mail cadastrado.'});return}
                    dispatch({type:'TOAST',value:'✉ Enviando...'})
                    try{const r=await fetch('/api/send-email',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${getToken()}`},body:JSON.stringify({pessoas:[{nome:p.nome,email:p.email,linhas:p.linhas}],tipo:'louvor',mes,ano,escopo:filtroWA,usuario:user?.nome})});const d=await r.json();window.dispatchEvent(new Event('email-enviado'));dispatch({type:'TOAST',value:d.enviados?'✅ E-mail enviado!':'⚠ Falha.'})}
                    catch{dispatch({type:'TOAST',value:'⚠ Erro.'})}
                  }} style={{padding:'5px 10px',borderRadius:6,border:`1px solid ${p.email?'var(--cgl)':'var(--bd)'}`,background:p.email?'var(--cdim)':'transparent',color:p.email?'var(--cy)':'var(--g)',cursor:p.email?'pointer':'default',display:'inline-flex',alignItems:'center'}}><Mail size={14}/></button>
                </div>
              </div>
            ))}
            </>
          }
        </Modal>
      )}

      {modalSL&&<Modal title={slForm.id?"Editar Setlist":"Registrar Setlist"} onClose={()=>setModalSL(false)} wide
        footer={<>
          {slForm.id && <Btn variant="danger" onClick={()=>{excluirSL(slForm.id);setModalSL(false)}}><Trash2 size={14}/> Excluir</Btn>}
          <Btn variant="outline" onClick={()=>setModalSL(false)}>Cancelar</Btn>
          <Btn onClick={salvarSL}>Salvar</Btn>
        </>}>
        <FormGrid>
          <FG><label>Data</label><input type="date" value={slForm.data} onChange={e=>setSlForm({...slForm,data:e.target.value})}/></FG>
          <FG><label>Culto</label><select value={slForm.culto} onChange={e=>setSlForm({...slForm,culto:e.target.value})}><option>Sábado Manhã</option><option>Domingo Noite</option></select></FG>
          {(() => {
            const preg = slForm.data ? pregDoDia(slForm.data, slForm.culto) : null
            if (!preg) return null
            return (
              <FG full>
                <div style={{background:'rgba(94,129,244,.10)',border:'1px solid rgba(94,129,244,.35)',borderRadius:8,padding:'8px 11px'}}>
                  <div style={{fontSize:9,color:'#8aa0ff',letterSpacing:1,textTransform:'uppercase',fontWeight:700,marginBottom:3}}>📖 Mensagem do dia</div>
                  <div style={{fontSize:13,fontWeight:700,color:'var(--w)'}}>{preg.tema || '(tema a definir)'}</div>
                  {preg.referencia && <div style={{fontSize:12,color:'var(--cy)',marginTop:1}}>{preg.referencia}</div>}
                  {preg.serie && <div style={{fontSize:10.5,color:'var(--g)',marginTop:2}}>Série: {preg.serie}</div>}
                </div>
              </FG>
            )
          })()}
          <FG full>
            <label>Músicas ({slForm.musicas.length} selecionadas)</label>
            <div style={{fontSize:10,color:'var(--g)',marginBottom:4}}>
              Padrão {slForm.culto==='Sábado Manhã'?'sábado: Celebração, Ministração, Adoração, Adoração':'domingo: Celebração, Celebração, Ministração, Adoração, Ministração'} — sem repetir o último FDS
            </div>
            {slForm.musicas.length > 0 && (
              <div style={{background:'var(--s2)',border:'1px solid var(--cy)',borderRadius:7,padding:'8px 10px',marginBottom:8}}>
                <div style={{fontSize:9,color:'var(--cy)',letterSpacing:1,textTransform:'uppercase',marginBottom:6,fontWeight:700}}>Ordem das músicas (arraste pra mover, ou use ↑↓)</div>
                {slForm.musicas.map((id, i) => {
                  const m = (musicas||[]).find(x=>x.id===id)
                  if (!m) return null
                  const aberta = slMusAberta===id
                  const editando = slLetraEdit?.id===id
                  const travada = letraConfirmada(m)
                  return (
                    <div key={id}
                      onDragOver={e=>{e.preventDefault();if(slDragOver!==i)setSlDragOver(i)}}
                      onDrop={e=>{e.preventDefault();reordenaMusica(slDrag,i);setSlDrag(null);setSlDragOver(null)}}
                      style={{borderBottom:'1px solid var(--bd)',borderTop:slDragOver===i&&slDrag!==null&&slDrag!==i?'2px solid var(--cy)':'2px solid transparent',opacity:slDrag===i?.4:1}}>
                      <div style={{display:'flex',alignItems:'center',gap:6,padding:'4px 0'}}>
                        <span
                          draggable
                          onDragStart={e=>{setSlDrag(i);e.dataTransfer.effectAllowed='move'}}
                          onDragEnd={()=>{setSlDrag(null);setSlDragOver(null)}}
                          title="Arraste para reordenar"
                          style={{fontSize:13,color:'var(--g)',cursor:'grab',flexShrink:0,padding:'0 2px',touchAction:'none'}}>⠿</span>
                        <span style={{fontSize:12,fontWeight:700,color:'var(--cy)',width:22,flexShrink:0}}>{i+1}.</span>
                        <span onClick={()=>{setSlMusAberta(aberta?null:id);setSlLetraEdit(null)}} title="Ver/ajustar a letra" style={{fontSize:12,flex:1,color:'var(--tx)',cursor:'pointer',display:'flex',alignItems:'center',gap:5}}>
                          <ChevronRight size={13} style={{color:'var(--cy)',flexShrink:0,transform:aberta?'rotate(90deg)':'none',transition:'transform .15s'}} />
                          <span>{m.nome}{m.artista?` — ${m.artista}`:''}{catTags(m)}<span style={{color:'var(--cy)',fontSize:11}}>{musInfo(m)}</span></span>
                        </span>
                        <button onClick={()=>moveMusica(i,-1)} disabled={i===0} style={{padding:'1px 6px',background:'transparent',border:'1px solid var(--bd)',borderRadius:4,color:'var(--g)',cursor:'pointer',fontSize:11,opacity:i===0?.3:1}}>↑</button>
                        <button onClick={()=>moveMusica(i,1)} disabled={i===slForm.musicas.length-1} style={{padding:'1px 6px',background:'transparent',border:'1px solid var(--bd)',borderRadius:4,color:'var(--g)',cursor:'pointer',fontSize:11,opacity:i===slForm.musicas.length-1?.3:1}}>↓</button>
                        <button onClick={()=>setSlForm(f=>({...f,musicas:f.musicas.filter((_,j)=>j!==i)}))} style={{padding:'1px 6px',background:'rgba(239,68,68,.1)',border:'1px solid rgba(239,68,68,.3)',borderRadius:4,color:'var(--red)',cursor:'pointer',fontSize:10}}>✕</button>
                      </div>
                      {aberta && (
                        <div style={{background:'var(--s1)',border:'1px solid var(--bd)',borderRadius:7,padding:'8px 10px',margin:'2px 0 8px'}}>
                          <div style={{display:'flex',gap:6,flexWrap:'wrap',marginBottom:7}}>
                            {m.yt && <a href={m.yt} target="_blank" rel="noopener" style={{fontSize:11,color:'var(--cy)',textDecoration:'none',padding:'3px 8px',background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:5}}>▶ YouTube</a>}
                            {m.cf && <a href={m.cf} target="_blank" rel="noopener" style={{fontSize:11,color:'var(--cy)',textDecoration:'none',padding:'3px 8px',background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:5}}>🎸 Cifra</a>}
                            {m.bateria && <a href={m.bateria} target="_blank" rel="noopener" style={{fontSize:11,color:'var(--cy)',textDecoration:'none',padding:'3px 8px',background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:5}}>🥁 Bateria</a>}
                          </div>
                          {editando ? (
                            <>
                              <textarea value={slLetraEdit.texto} onChange={e=>setSlLetraEdit({id,texto:e.target.value})} style={{width:'100%',minHeight:160,fontSize:12,lineHeight:1.6,background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:6,color:'var(--w)',padding:'8px 10px',boxSizing:'border-box',fontFamily:'inherit'}} />
                              <div style={{display:'flex',gap:6,marginTop:6}}>
                                <Btn size="xs" disabled={slSalvandoLetra} onClick={()=>salvarLetraSetlist(id, slLetraEdit.texto)}>{slSalvandoLetra?'Salvando...':'Salvar letra'}</Btn>
                                <Btn size="xs" variant="outline" disabled={slSalvandoLetra} onClick={()=>setSlLetraEdit(null)}>Cancelar</Btn>
                              </div>
                            </>
                          ) : (
                            <>
                              {m.letra
                                ? <pre style={{fontSize:12,lineHeight:1.7,color:'var(--tx)',whiteSpace:'pre-wrap',maxHeight:280,overflowY:'auto',fontFamily:'inherit',margin:0}}>{m.letra}</pre>
                                : <div style={{fontSize:11,color:'var(--g)',fontStyle:'italic'}}>Sem letra cadastrada.</div>}
                              <div style={{marginTop:7}}>
                                {travada
                                  ? <span style={{fontSize:10.5,color:'var(--grn)',fontWeight:600}}>🔒 Letra confirmada (para alterar, destrave na aba Músicas)</span>
                                  : (podeVocal || podeInstrumental) && <Btn size="xs" variant="outline" onClick={()=>setSlLetraEdit({id,texto:m.letra||''})}><Pencil size={12}/> Editar letra</Btn>}
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
            <div style={{display:'flex',gap:4,flexWrap:'wrap',marginBottom:6}}>
              {[['Todos',null],...['Celebração','Ministração','Adoração','Ceia'].map(c=>[c,c])].map(([label,val])=>{
                const sel = slCatFiltro===val
                const cor = val ? (CORES_CAT[val]||'var(--cy)') : 'var(--cy)'
                return <button key={label} onClick={()=>setSlCatFiltro(val)}
                  style={{padding:'4px 10px',borderRadius:6,border:`1px solid ${sel?cor:'var(--bd)'}`,background:sel?cor+'22':'transparent',color:sel?cor:'var(--g)',cursor:'pointer',fontSize:11,fontWeight:600}}>{label}</button>
              })}
            </div>
            <div style={{display:'flex',gap:6,alignItems:'center',marginBottom:6}}>
              <input placeholder="🔍 Buscar música..." value={slBusca} onChange={e=>setSlBusca(e.target.value)} style={{flex:1,marginBottom:0}}/>
              <span style={{fontSize:10,color:'var(--g)',whiteSpace:'nowrap'}}>{musicasFiltradas.length} música{musicasFiltradas.length!==1?'s':''}</span>
            </div>
            <div style={{maxHeight:340,overflowY:'auto',background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:7}}>
              {musicasFiltradas.length===0
                ? <div style={{color:'var(--g)',fontSize:11,padding:10}}>Nenhuma música encontrada.</div>
                : musicasFiltradas.map(m=>{
                  const sel = slForm.musicas.includes(m.id)
                  const prev = slPrevMus===m.id
                  const toggle = ()=>setSlForm(f=>({...f,musicas:f.musicas.includes(m.id)?f.musicas.filter(x=>x!==m.id):[...f.musicas,m.id]}))
                  return (
                  <div key={m.id} style={{borderBottom:'1px solid var(--bd)'}}>
                    <div style={{display:'flex',alignItems:'center',gap:8,padding:'8px 12px',fontSize:12,color:sel?'var(--cy)':'var(--tx)',background:sel?'var(--cdim)':''}}>
                      <input type="checkbox" checked={sel} onChange={toggle} style={{accentColor:'var(--cy)',flexShrink:0,width:15,height:15}}/>
                      <span onClick={toggle} style={{flex:1,minWidth:0,lineHeight:1.4,wordBreak:'break-word',cursor:'pointer'}}>{m.nome}{m.artista?' — '+m.artista:''}{catTags(m)}<span style={{color:'var(--cy)',fontSize:11}}>{musInfo(m)}</span></span>
                      <button onClick={()=>setSlPrevMus(prev?null:m.id)} title="Ver a letra antes de escolher" style={{display:'flex',alignItems:'center',gap:3,padding:'3px 7px',background:prev?'var(--cdim)':'transparent',border:'1px solid var(--bd)',borderRadius:5,color:prev?'var(--cy)':'var(--g)',cursor:'pointer',fontSize:10.5,flexShrink:0}}><ChevronRight size={12} style={{transform:prev?'rotate(90deg)':'none',transition:'transform .15s'}}/> letra</button>
                    </div>
                    {prev && (
                      <div style={{background:'var(--s1)',border:'1px solid var(--bd)',borderRadius:7,padding:'8px 10px',margin:'0 12px 8px'}}>
                        <div style={{display:'flex',gap:6,flexWrap:'wrap',marginBottom:7}}>
                          {m.yt && <a href={m.yt} target="_blank" rel="noopener" style={{fontSize:11,color:'var(--cy)',textDecoration:'none',padding:'3px 8px',background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:5}}>▶ YouTube</a>}
                          {m.cf && <a href={m.cf} target="_blank" rel="noopener" style={{fontSize:11,color:'var(--cy)',textDecoration:'none',padding:'3px 8px',background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:5}}>🎸 Cifra</a>}
                          {m.bateria && <a href={m.bateria} target="_blank" rel="noopener" style={{fontSize:11,color:'var(--cy)',textDecoration:'none',padding:'3px 8px',background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:5}}>🥁 Bateria</a>}
                        </div>
                        {m.letra
                          ? <pre style={{fontSize:12,lineHeight:1.7,color:'var(--tx)',whiteSpace:'pre-wrap',maxHeight:240,overflowY:'auto',fontFamily:'inherit',margin:0}}>{m.letra}</pre>
                          : <div style={{fontSize:11,color:'var(--g)',fontStyle:'italic'}}>Sem letra cadastrada.</div>}
                        <div style={{marginTop:7}}>
                          <Btn size="xs" variant={sel?'outline':'cyan'} onClick={toggle}>{sel?'✓ Já está no setlist (clique p/ tirar)':'+ Adicionar ao setlist'}</Btn>
                        </div>
                      </div>
                    )}
                  </div>
                  )
                })
              }
            </div>
          </FG>
          <FG full><label>Observações</label><input value={slForm.obs} onChange={e=>setSlForm({...slForm,obs:e.target.value})}/></FG>
        </FormGrid>
      </Modal>}

      {modalRel && <Modal title="Relatórios do Louvor" onClose={()=>setModalRel(false)} wide
        footer={<>
          <Btn variant="outline" onClick={()=>window.print()} disabled={relResultado.length===0}><Printer size={14}/> Gerar PDF</Btn>
          <Btn variant="outline" onClick={()=>setModalRel(false)}>Fechar</Btn>
        </>}>
        {/* Tipo de relatório */}
        <div style={{display:'flex',gap:6,marginBottom:12}}>
          {[['louvores','Louvores cantados'],['pessoa','Por pessoa']].map(([v,l])=>(
            <button key={v} onClick={()=>setRelTipo(v)} style={{flex:1,padding:'8px',borderRadius:8,cursor:'pointer',fontSize:12,fontWeight:600,border:`2px solid ${relTipo===v?'var(--cy)':'var(--bd)'}`,background:relTipo===v?'var(--cdim)':'var(--s2)',color:relTipo===v?'var(--cy)':'var(--g)'}}>{l}</button>
          ))}
        </div>

        {/* Ano + meses */}
        <div style={{display:'flex',gap:8,alignItems:'center',marginBottom:8,flexWrap:'wrap'}}>
          <select value={relAno} onChange={e=>setRelAno(parseInt(e.target.value))} style={{width:100}}>
            {[relAno-2,relAno-1,relAno,relAno+1].filter((v,i,a)=>a.indexOf(v)===i).map(a=><option key={a} value={a}>{a}</option>)}
          </select>
          <div style={{display:'flex',flexWrap:'wrap',gap:4}}>
            {MESES.map((nomeMes,i)=>{
              const sel = relMeses.includes(i)
              return <button key={i} onClick={()=>setRelMeses(ms=>sel?ms.filter(x=>x!==i):[...ms,i])}
                style={{padding:'4px 9px',borderRadius:6,border:`1px solid ${sel?'var(--cy)':'var(--bd)'}`,background:sel?'var(--cdim)':'transparent',color:sel?'var(--cy)':'var(--g)',cursor:'pointer',fontSize:10,fontWeight:600}}>
                {nomeMes.slice(0,3)}
              </button>
            })}
          </div>
        </div>

        {/* Filtros do relatório por pessoa */}
        {relTipo==='pessoa' && (
          <div style={{display:'flex',gap:8,alignItems:'center',marginBottom:10,flexWrap:'wrap'}}>
            <select value={relPessoa} onChange={e=>setRelPessoa(e.target.value)} style={{flex:1,minWidth:180}}>
              <option value="">— Selecionar pessoa —</option>
              {pessoasLouvor.map(n=><option key={n} value={n}>{nomeDisp(n, membros)}</option>)}
            </select>
            <div style={{display:'flex',gap:4}}>
              {[['ambos','Tudo'],['vocal','Só Vocal'],['instrumental','Só Instrumental']].map(([v,l])=>(
                <button key={v} onClick={()=>setRelSecao(v)} style={{padding:'5px 10px',borderRadius:6,border:`1px solid ${relSecao===v?'var(--cy)':'var(--bd)'}`,background:relSecao===v?'var(--cdim)':'transparent',color:relSecao===v?'var(--cy)':'var(--g)',cursor:'pointer',fontSize:11,fontWeight:600}}>{l}</button>
              ))}
            </div>
          </div>
        )}

        {/* Resultado */}
        {relMeses.length===0
          ? <div style={{color:'var(--g)',fontSize:12,padding:14,textAlign:'center'}}>Selecione ao menos um mês.</div>
          : relTipo==='louvores'
            ? (relResultado.length===0
                ? <div style={{color:'var(--g)',fontSize:12,padding:14,textAlign:'center'}}>Nenhum setlist registrado no período.</div>
                : <div style={{maxHeight:340,overflowY:'auto',background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:8}}>
                    <div style={{padding:'7px 12px',fontSize:10,color:'var(--g)',borderBottom:'1px solid var(--bd)',fontWeight:700}}>
                      {relResultado.length} música(s) cantada(s) — {relResultado.reduce((a,r)=>a+r.count,0)} execuções
                    </div>
                    {relResultado.map((r,i)=>(
                      <div key={r.mus?r.mus.id:`l-${i}`} style={{padding:'7px 12px',borderBottom:'1px solid var(--bd)'}}>
                        <div style={{display:'flex',alignItems:'center',gap:10}}>
                          <span style={{fontSize:12,fontWeight:700,color:'var(--cy)',minWidth:26,textAlign:'center'}}>{r.count}×</span>
                          <span style={{fontSize:12,color:'var(--tx)',flex:1,minWidth:0}}>{r.mus?r.mus.nome:r.nomeLivre}{r.mus&&r.mus.artista?` — ${r.mus.artista}`:''}{r.mus&&<span style={{color:'var(--cy)',fontSize:11}}>{musInfo(r.mus)}</span>}</span>
                          <span style={{fontSize:10,color:'var(--g)',whiteSpace:'nowrap'}}>{r.datas.map(d=>fmtBR(d).slice(0,5)).join(', ')}</span>
                        </div>
                        {r.entrou.map((e,j)=>(
                          <div key={`e${j}`} style={{fontSize:10.5,color:'var(--gr)',marginLeft:36,marginTop:2}}>↑ entrou em {fmtBR(e.data).slice(0,5)}{e.de?` no lugar de "${e.de}"`:''}{e.motivo?` · ${e.motivo}`:''}</div>
                        ))}
                        {r.saiu.map((e,j)=>(
                          <div key={`s${j}`} style={{fontSize:10.5,color:'var(--rd)',marginLeft:36,marginTop:2}}>↓ saiu em {fmtBR(e.data).slice(0,5)}{e.para?` — trocada por "${e.para}"`:''}{e.motivo?` · ${e.motivo}`:''}</div>
                        ))}
                      </div>
                    ))}
                  </div>)
            : !relPessoa
              ? <div style={{color:'var(--g)',fontSize:12,padding:14,textAlign:'center'}}>Selecione uma pessoa.</div>
              : (relResultado.length===0
                  ? <div style={{color:'var(--g)',fontSize:12,padding:14,textAlign:'center'}}>Nenhuma participação encontrada no período.</div>
                  : <div style={{maxHeight:340,overflowY:'auto',background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:8}}>
                      <div style={{padding:'7px 12px',fontSize:10,color:'var(--g)',borderBottom:'1px solid var(--bd)',fontWeight:700}}>
                        {(() => { const faltou=relResultado.filter(r=>r.status==='falta').length; const foi=relResultado.length-faltou; return `${nomeDisp(relPessoa, membros)} — ${foi} participação(ões)${faltou?` · ${faltou} falta(s)`:''}` })()}
                      </div>
                      {relResultado.map((r,i)=>{
                        const cor = r.status==='falta' ? 'var(--rd)' : r.status==='entrou' ? 'var(--gr)' : 'var(--tx)'
                        return (
                        <div key={i} style={{display:'flex',alignItems:'center',gap:10,padding:'7px 12px',borderBottom:'1px solid var(--bd)'}}>
                          <span style={{fontSize:11,color:'var(--cy)',fontWeight:600,minWidth:88}}>{r.data.getDay()===6?'Sáb':'Dom'} {fmtBR(r.data)}</span>
                          <span style={{fontSize:12,color:cor}}>
                            {r.papel}
                            {r.status==='falta' && <span style={{color:'var(--rd)',fontWeight:600}}> — faltou{r.substituto?` (entrou ${nomeDisp(r.substituto,membros)})`:' (vaga não coberta)'}</span>}
                            {r.status==='entrou' && <span style={{color:'var(--gr)',fontWeight:600}}> — entrou no lugar de {r.original?nomeDisp(r.original,membros):'—'}</span>}
                            {r.motivo && <span style={{color:'var(--g)',fontSize:10.5}}> · {r.motivo}</span>}
                          </span>
                        </div>
                      )})}
                    </div>)
        }
      </Modal>}

      <AvisoSaida aviso={avisoSaidaLv} membros={membros} mes={mes} ano={ano} usuario={user?.nome} dispatch={dispatch} onClose={()=>setAvisoSaidaLv(null)} />
    </div>
  )
}
