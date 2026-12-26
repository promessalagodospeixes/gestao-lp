import { useState } from 'react'
import SeloEnvio, { ultimoEnvio } from '../components/SeloEnvio.jsx'
import ConfDot, { statusConf, corConf } from '../components/ConfDot.jsx'
import ContatoRapido from '../components/ContatoRapido.jsx'
import SeletorPessoa from '../components/SeletorPessoa.jsx'
import { PresencaDoDia } from './Chamada.jsx'
import { ClipboardList } from 'lucide-react'
import { useStore } from '../lib/store.jsx'
import { dbUpsert, dbInsert, dbDelete, getToken } from '../lib/supabase.js'
import { MESES, getSabDom, getCultosOrdenados, cultoNomeDe, cultoLabelDe, fmtBR, isPastor, isAdmin, isCafeConexao, waLink, MSG_ESCALA, MSG_GRUPO_CULTO, nomeDisp, grupoFuncao } from '../lib/utils.js'
import { MonthNav, Btn, BtnGroup, Modal, FG, FormGrid, Tabs, Menu, centralizarNaFileira } from '../components/UI.jsx'
import { Sun, Moon, Sparkles, Save, Map, FileDown, Send, Printer, Trash2, Mail, MessageCircle, Check, ChevronRight, Plus } from 'lucide-react'

const FNS_SAB = [{k:'dir',l:'Direção'},{k:'voc',l:'Vocal Solo'},{k:'mor',l:'Mordomia'},{k:'por',l:'Portaria'},{k:'ord',l:'Ordenado do Dia'}]
const FNS_DOM = [{k:'dir',l:'Direção'},{k:'mor',l:'Mordomia'},{k:'por',l:'Portaria'},{k:'ord',l:'Ordenado do Dia'}]

export default function EscalaCulto() {
  const { state, dispatch } = useStore()
  const { escalas, funcoes, membros, escalaPreg, ocorrencias, confirmacoes, cultosEspeciais, enviosEmail, user } = state
  const now = new Date()
  const [mes, setMes] = useState(now.getMonth())
  const [ano, setAno] = useState(now.getFullYear())
  const [saving, setSaving] = useState(false)
  const [modalWA, setModalWA] = useState(false)
  const [msgVersao, setMsgVersao] = useState(0)
  const [filtroWA, setFiltroWA] = useState('mes')
  const [modalMapa, setModalMapa] = useState(false)
  const [modalConf, setModalConf] = useState(null)
  const [modalGrupoCulto, setModalGrupoCulto] = useState(false)
  const [cultosAbertos, setCultosAbertos] = useState({}) // cultos fechados por padrão
  const [copiadoCulto, setCopiadoCulto] = useState(false)
  const [diaSlotWA, setDiaSlotWA] = useState('')
  const [confResp, setConfResp] = useState('sim')
  const [ocItens, setOcItens] = useState([])
  const [savingConf, setSavingConf] = useState(false)
  const [selSlot, setSelSlot] = useState('') // dia selecionado no seletor de datas
  const [presAberta, setPresAberta] = useState(false) // seção de presença do dia
  // Cultos especiais (Ceia, Vigília...)
  const [modalEsp, setModalEsp] = useState(false)
  const [espForm, setEspForm] = useState({ nome:'', data:'', hora:'', substitui:false, cancela:false })
  const [espSaving, setEspSaving] = useState(false)
  // Aviso de saída: quando se troca/remove alguém que já pode ter recebido e-mail
  const [avisoSaida, setAvisoSaida] = useState(null) // {nome, email, funcao, data, rotuloDia}
  const [savingSaida, setSavingSaida] = useState(false)

  const enviarAvisoSaida = async () => {
    const a = avisoSaida; if (!a) return
    if (!a.email) { dispatch({type:'TOAST',value:'⚠ Sem e-mail cadastrado — avise por outro meio.'}); return }
    setSavingSaida(true)
    const linha = `${fmtBR(a.data)} ${a.rotuloDia} — ${a.funcao}`
    try {
      const r = await fetch('/api/send-email', { method:'POST', headers:{'Content-Type':'application/json',Authorization:`Bearer ${getToken()}`},
        body: JSON.stringify({ pessoas:[{nome:a.nome,email:a.email,linhas:[linha]}], tipo:'saiu', mes, ano, escopo:'saiu', usuario:user?.nome }) })
      const d = await r.json(); window.dispatchEvent(new Event('email-enviado'))
      dispatch({type:'TOAST',value: d.enviados ? `✅ Avisado que saiu da escala!` : '⚠ Falha ao enviar.'})
    } catch { dispatch({type:'TOAST',value:'⚠ Erro ao enviar.'}) }
    setSavingSaida(false); setAvisoSaida(null)
  }

  const salvarEsp = async () => {
    if (!espForm.data) { dispatch({type:'TOAST',value:'⚠ Informe a data.'}); return }
    if (!espForm.cancela && !espForm.nome) { dispatch({type:'TOAST',value:'⚠ Informe o nome.'}); return }
    // Substituir OU cancelar: a data precisa cair num sábado ou domingo (dia de culto padrão)
    if (espForm.substitui || espForm.cancela) {
      const dw = new Date(espForm.data+'T00:00:00').getDay()
      if (dw !== 6 && dw !== 0) { dispatch({type:'TOAST',value:'⚠ Essa data precisa ser um sábado ou domingo (dia de culto).'}); return }
    }
    setEspSaving(true)
    const row = { nome:(espForm.nome.trim() || 'Sem culto'), data:espForm.data, hora:espForm.cancela?null:(espForm.hora||null), substitui:(espForm.substitui||espForm.cancela), cancela:espForm.cancela }
    const novo = await dbInsert('cultos_especiais', row)
    dispatch({ type:'SET', key:'cultosEspeciais', value:[...(cultosEspeciais||[]), {...(novo||{id:Date.now()}), ...row}] })
    setEspSaving(false)
    setEspForm({ nome:'', data:'', hora:'', substitui:false, cancela:false })
    dispatch({type:'TOAST',value: espForm.cancela ? '🚫 Dia marcado sem culto.' : '⭐ Culto especial criado!'})
  }

  // Escala flexível do culto extra: [{funcao, nome}] — pessoa do cadastro ou digitada
  const espEscalaDe = (ce) => {
    if (!ce) return []
    try {
      const a = typeof ce.escala === 'string' ? JSON.parse(ce.escala || '[]') : (ce.escala || [])
      return Array.isArray(a) ? a : []
    } catch { return [] }
  }
  const setEspEscala = (id, arr) => {
    dispatch({ type:'SET', key:'cultosEspeciais', value:(cultosEspeciais||[]).map(x=>x.id===id?{...x, escala: arr}:x) })
  }
  const salvarEspEscala = async (ce) => {
    await dbUpsert('cultos_especiais', { id: ce.id, nome: ce.nome, data: ce.data, hora: ce.hora||null, substitui: ce.substitui, escala: JSON.stringify(espEscalaDe(ce)) }, 'id')
    dispatch({ type:'TOAST', value:'Dia salvo!' })
  }

  const excluirEsp = async (ce) => {
    if (!window.confirm(`Remover o culto especial "${ce.nome}" de ${fmtBR(ce.data)}? A escala lançada nele deixa de aparecer.`)) return
    await dbDelete('cultos_especiais', ce.id)
    dispatch({ type:'SET', key:'cultosEspeciais', value:(cultosEspeciais||[]).filter(x=>x.id!==ce.id) })
    dispatch({type:'TOAST',value:'🗑 Culto especial removido.'})
  }

  const hoje = new Date(); hoje.setHours(0,0,0,0)

  const ocorrenciasSlot = (slot) => (ocorrencias||[]).filter(o=>o.ano===ano&&o.mes===mes+1&&o.slot===slot&&(o.tipo==='culto'||!o.tipo))

  const abrirConfirmacao = (slot, data, tipo, s, fns) => {
    const existentes = ocorrenciasSlot(slot)
    const reais = existentes.filter(o=>o.funcao!=='_confirmado')
    setModalConf({ slot, data, tipo, s, fns })
    setConfResp(reais.length ? 'nao' : 'sim')
    setOcItens(reais.length ? reais.map(o=>({funcao:o.funcao||'',nome_original:o.nome_original||'',substituto:o.substituto||'',motivo:o.motivo||''})) : [])
  }

  const addOcItem = () => setOcItens(its=>[...its,{funcao:'',nome_original:'',substituto:'',motivo:''}])
  const setOcItem = (i,campo,val) => setOcItens(its=>its.map((o,idx)=>idx===i?{...o,[campo]:val}:o))
  const setOcFuncao = (i,lbl) => setOcItens(its=>its.map((o,idx)=>{
    if (idx!==i) return o
    const fn = modalConf.fns.find(f=>f.l===lbl)
    return { ...o, funcao:lbl, nome_original: fn ? (modalConf.s[fn.k]||'') : o.nome_original }
  }))
  const rmOcItem = (i) => setOcItens(its=>its.filter((_,idx)=>idx!==i))

  const salvarConfirmacao = async () => {
    const { slot } = modalConf
    setSavingConf(true)
    const existentes = ocorrenciasSlot(slot)
    // Confirmações não são ocorrências: apagar/criar não deve poluir a auditoria.
    await Promise.all(existentes.map(o=>dbDelete('ocorrencias', o.id, null, { semAudit: o.funcao==='_confirmado' })))
    let novos = []
    // Confirmar é confirmar: marca SEMPRE o dia como confirmado, tenha havido
    // ocorrência ou não. A ocorrência é um detalhe a mais, não substitui a confirmação.
    const rowConf = { ano, mes:mes+1, slot, tipo:'culto', funcao:'_confirmado', nome_original:null, substituto:null, motivo:null }
    const novoConf = await dbInsert('ocorrencias', rowConf, null, { semAudit: true })
    novos.push(novoConf || { id:Date.now(), ...rowConf })
    if (confResp !== 'sim') {
      for (const it of ocItens) {
        if (!it.funcao) continue
        const row = { ano, mes:mes+1, slot, tipo:'culto', funcao:it.funcao, nome_original:it.nome_original||null, substituto:it.substituto||null, motivo:it.motivo||null }
        const novo = await dbInsert('ocorrencias', row)
        novos.push(novo || { id:Date.now()+Math.random(), ...row })
      }
    }
    const restantes = (ocorrencias||[]).filter(o=>!(o.ano===ano&&o.mes===mes+1&&o.slot===slot&&(o.tipo==='culto'||!o.tipo)))
    dispatch({ type:'SET', key:'ocorrencias', value:[...restantes, ...novos] })
    setSavingConf(false); setModalConf(null)
    dispatch({ type:'TOAST', value:'✅ Confirmação registrada!' })
  }

  const chM = (d) => { let m=mes+d,a=ano; if(m>11){m=0;a++} if(m<0){m=11;a--} setMes(m);setAno(a) }
  const ch = `${ano}-${mes}`
  const esc = escalas[ch] || {}
  const { sabs, doms } = getSabDom(mes, ano)

  const fnMbs = (nome) => {
    const f = (funcoes||[]).find(x=>x.nome===nome)
    return f && (f.membros||[]).length ? f.membros : []
  }

  // Quem é CADASTRADO em alguma função do culto — usado no aviso de conflito
  // para não dar alarme falso com quem confirmou por outra escala (EB/Louvor).
  const NOMES_FN_CULTO = ['Direção','Vocal Solo','Mordomia','Portaria','Ordenado do Dia']
  const registradosCulto = (() => {
    const s = new Set()
    ;(funcoes||[]).forEach(f => { if (NOMES_FN_CULTO.includes(f.nome)) (f.membros||[]).forEach(n=>s.add(n)) })
    return s
  })()

  // Cultos do mês incluindo os especiais (substituições e extras) e os dias "sem culto" (card vermelho)
  const cultosMes = getCultosOrdenados(mes, ano, cultosEspeciais, true)

  const getPregador = (data, cultoNome) => (escalaPreg||[]).find(p => p.data === data && p.culto === cultoNome)

  const getPregadorDoSlot = (slot) => {
    const c = cultosMes.find(x => `${x.tipo}-${x.idx}` === slot)
    if (!c) return null
    return getPregador(c.data.toISOString().slice(0,10), cultoNomeDe(c))?.pregador || null
  }

  const setVal = (slot, fn, val) => {
    const prev = (esc[slot]||{})[fn]||''
    if (val && val !== prev) {
      // Bloqueia se a pessoa é o pregador deste culto
      const pregadorDoDia = getPregadorDoSlot(slot)
      if (pregadorDoDia && pregadorDoDia === val) {
        if (!window.confirm(`⚠ ${val} está escalado(a) para PREGAR neste culto. Forçar mesmo assim?`)) return
      }
      const slotData = esc[slot]||{}
      const jaUsado = Object.entries(slotData).some(([f,v])=>v===val&&f!==fn)
      if (jaUsado && !window.confirm(`⚠ ${val} já tem outra função neste culto. Forçar?`)) return
      if (fn !== 'voc') {
        const lvCh = `lv-${ano}-${mes}`
        const lvEsc = (state.escalasLv||{})[lvCh]||{}
        const slotType = slot.startsWith('sab') ? 'sab' : 'dom'
        const slotIdx = slot.split('-')[1]
        const lvSlot = `${slotType}-${slotIdx}`
        const inLv = Object.entries(lvEsc).some(([k,v])=>{
          if (k.startsWith(lvSlot) && v === val) return true
          if (k === lvSlot && v?.inst) return Object.values(v.inst).includes(val)
          return false
        })
        if (inLv && !window.confirm(`⚠ ${val} está na equipe de louvor neste dia. Forçar?`)) return
      }
    }
    const novoEsc = { ...escalas, [ch]: { ...esc, [slot]: { ...(esc[slot]||{}), [fn]: val } } }
    dispatch({ type:'SET', key:'escalas', value:novoEsc })
    // Trocou/removeu alguém que estava escalado: oferece avisar que ele saiu —
    // mas SÓ quando há risco real de ele ter sido notificado deste dia. Enquanto
    // a escala está sendo montada (nada enviado, nada confirmado), trocar nome
    // não deve disparar aviso nenhum.
    if (prev && prev !== val && prev !== 'CAFÉ E CONEXÃO') {
      const lb = {dir:'Direção',voc:'Vocal Solo',mor:'Mordomia',por:'Portaria',ord:'Ordenado do Dia'}
      const ehSab = slot.startsWith('sab')
      const d = ehSab ? sabs[parseInt(slot.split('-')[1])] : doms[parseInt(slot.split('-')[1])]
      const mb = (membros||[]).find(m=>m.nome===prev)
      // Risco real = a escala deste mês já foi enviada por e-mail, OU a pessoa já
      // confirmou presença neste exato dia (aí ela recebeu e precisa saber da troca).
      const mesEnviado = !!ultimoEnvio(enviosEmail, 'culto', `${ano}-${mes+1}`)
      const dataStr = d ? d.toISOString().slice(0,10) : ''
      const jaConfirmou = (confirmacoes||[]).some(x => x.membro_nome===prev && x.status==='confirmado' && String(x.data).slice(0,10)===dataStr)
      if (d && (mesEnviado || jaConfirmou)) setAvisoSaida({ nome: prev, email: mb?.email||'', funcao: lb[fn]||fn, data: d, rotuloDia: ehSab?'Sáb':'Dom' })
    }
  }

  const gerarAuto = () => {
    const seed = Math.floor(Math.random() * 9973)
    const dir=fnMbs('Direção'),voc=fnMbs('Vocal Solo'),mor=fnMbs('Mordomia'),por=fnMbs('Portaria'),ord=fnMbs('Ordenado do Dia')
    const novoSlots = {}

    // Rastreia quem foi escalado por último em cada função para evitar repetição consecutiva
    const prev = { dir:'', voc:'', mor:'', por:'', ord:'' }

    const pickFn = (lista, fnKey, usados, off) => {
      if (!lista.length) return ''
      // Prefere quem não foi usado no culto anterior nesta função
      const pool = lista.filter(p => !usados.includes(p) && p !== prev[fnKey])
      const fallback = lista.filter(p => !usados.includes(p))
      const final = pool.length ? pool : (fallback.length ? fallback : lista)
      for(let i=0;i<final.length;i++){const p=final[(seed+off+i)%final.length];if(p)return p}
      return final[0]||''
    }

    // Processa todos os cultos em ordem cronológica (sab+dom intercalados)
    getCultosOrdenados(mes, ano, cultosEspeciais).forEach((c, gi) => {
      const { tipo, idx, data } = c
      if (c.esp || c.cancelado) return // culto especial ou dia sem culto: não gera automático
      const u = []
      const cafe = tipo==='sab' && isCafeConexao(data)
      // Exclui pregador da geração automática
      const pregDoDia = getPregador(data.toISOString().slice(0,10), cultoNomeDe(c))?.pregador
      if (pregDoDia) u.push(pregDoDia)

      if (tipo === 'sab') {
        const pDir=pickFn(dir,'dir',u,gi);   u.push(pDir);   prev.dir=pDir
        const pVoc=cafe?'':pickFn(voc,'voc',u,gi); if(pVoc){u.push(pVoc); prev.voc=pVoc}
        const pMor=pickFn(mor,'mor',u,gi+1); u.push(pMor); prev.mor=pMor
        const pPor=pickFn(por,'por',u,gi+2); u.push(pPor); prev.por=pPor
        const pOrd=pickFn(ord,'ord',u,gi+3); prev.ord=pOrd
        novoSlots[`sab-${idx}`]={dir:pDir,voc:cafe?'CAFÉ E CONEXÃO':pVoc,mor:pMor,por:pPor,ord:pOrd}
      } else {
        const pDir=pickFn(dir,'dir',u,gi+2); u.push(pDir); prev.dir=pDir
        const pMor=pickFn(mor,'mor',u,gi+3); u.push(pMor); prev.mor=pMor
        const pPor=pickFn(por,'por',u,gi+4); u.push(pPor); prev.por=pPor
        const pOrd=pickFn(ord,'ord',u,gi+5); prev.ord=pOrd
        novoSlots[`dom-${idx}`]={dir:pDir,mor:pMor,por:pPor,ord:pOrd}
      }
    })

    dispatch({ type:'SET', key:'escalas', value:{...escalas,[ch]:novoSlots} })
    dispatch({ type:'TOAST', value:'✨ Escala gerada! Revise se necessário.' })
  }

  const salvar = async () => {
    setSaving(true)
    const rows = Object.entries(esc).map(([slot,s])=>({ano,mes:mes+1,slot,dir:s.dir||null,voc:s.voc||null,mor:s.mor||null,por:s.por||null,ord:s.ord||null}))
    await Promise.all(rows.map(r=>dbUpsert('escalas',r,'ano,mes,slot')))
    setSaving(false)
    dispatch({ type:'TOAST', value:'Escala salva!' })
  }

  const salvarSlot = async (slot) => {
    const s = esc[slot] || {}
    await dbUpsert('escalas', {ano, mes:mes+1, slot, dir:s.dir||null, voc:s.voc||null, mor:s.mor||null, por:s.por||null, ord:s.ord||null}, 'ano,mes,slot')
    dispatch({ type:'TOAST', value:'Dia salvo!' })
  }

  // Build WA people list
  const getPessoasEscaladas = () => {
    const map = {}
    const lb = {dir:'Direção',voc:'Vocal Solo',mor:'Mordomia',por:'Portaria',ord:'Ordenado do Dia'}
    const addFn = (nome, fn, data) => {
      if (!nome || nome === 'CAFÉ E CONEXÃO') return
      if (!map[nome]) map[nome] = { nome, tel:'', fns:[] }
      map[nome].fns.push(`${fn} — ${fmtBR(new Date(data+'T00:00:00'))}`)
    }
    sabs.forEach((d,i)=>{const s=esc[`sab-${i}`]||{};Object.entries(s).forEach(([k,v])=>{if(lb[k])addFn(v,lb[k],d.toISOString().slice(0,10))})})
    doms.forEach((d,i)=>{const s=esc[`dom-${i}`]||{};Object.entries(s).forEach(([k,v])=>{if(lb[k])addFn(v,lb[k],d.toISOString().slice(0,10))})})
    // Cultos especiais extras — funções livres cadastradas no card
    cultosMes.filter(c=>c.esp).forEach(c=>{espEscalaDe(c.esp).forEach(it=>{if(it.nome&&it.funcao)addFn(it.nome,`${it.funcao} (${c.esp?.nome||'Especial'})`,c.data.toISOString().slice(0,10))})})
    return Object.values(map).map(p=>{const mb=(membros||[]).find(m=>m.nome===p.nome);p.tel=mb?.tel||'';p.email=mb?.email||'';return p})
  }

  const Sel = ({slot,fn,opts,val,readOnly}) => {
    if (readOnly) return <div style={{flex:1,padding:'7px 8px',fontSize:12,color:val?'var(--w)':'var(--g)'}}>{val?nomeDisp(val,membros):'—'}</div>
    return (
      <select value={val||''} onChange={e=>setVal(slot,fn,e.target.value)} style={{flex:1,padding:'7px 8px',fontSize:12,background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:5,color:'var(--w)'}}>
        <option value="">— Selecionar —</option>
        {opts.map(n=><option key={n} value={n}>{nomeDisp(n, membros)}</option>)}
      </select>
    )
  }

  const CultoCard = ({data,tipo,idx,esp,cancelado,motivo}) => {
    const slot = `${tipo}-${idx}`
    // Dia marcado como "sem culto": card vermelho com o motivo (não gera escala)
    if (cancelado) {
      return (
        <div style={{background:'rgba(239,68,68,.08)',border:'1px solid rgba(239,68,68,.4)',borderRadius:10,padding:'11px 14px',marginBottom:12,display:'flex',alignItems:'center',gap:10,flexWrap:'wrap'}}>
          <span style={{background:'var(--red)',color:'#fff',fontSize:10.5,fontWeight:800,padding:'3px 8px',borderRadius:6,letterSpacing:'.03em',flexShrink:0}}>🚫 SEM CULTO</span>
          <div style={{flex:1,minWidth:0}}>
            <div style={{fontSize:13,fontWeight:700,color:'var(--w)'}}>{tipo==='sab'?'Sábado — Manhã':'Domingo — Noite'} · {fmtBR(data)}</div>
            {motivo && <div style={{fontSize:11.5,color:'var(--red)',marginTop:2}}>{motivo}</div>}
          </div>
        </div>
      )
    }
    const s = esc[slot]||{}
    const fns = tipo==='dom'?FNS_DOM:FNS_SAB
    const dataStr = data.toISOString().slice(0,10)
    const cultoNome = cultoNomeDe({tipo, esp})
    const preg = getPregador(dataStr, cultoNome)
    const cafe = tipo==='sab' && !esp && isCafeConexao(data)
    const sub = esp
      ? `${esp.hora ? esp.hora + ' · ' : ''}${fmtBR(data)}`
      : (tipo==='sab' ? `${cafe?'☕ Café e Conexão · ':''}EB 9h · Culto 10h30 · ${fmtBR(data)}` : `18h00 · ${fmtBR(data)}`)
    // <= inclui o próprio dia do culto: dá para registrar faltas/ocorrências no
    // dia (o culto é às 10h30, mas você já sabe quem faltou), não só no dia seguinte.
    const passado = data <= hoje
    const ocs = ocorrenciasSlot(slot)
    const confirmado = ocs.length > 0
    const temOcorrencia = ocs.some(o=>o.funcao!=='_confirmado')

    // No modo "um dia por vez" (seletor de datas), o card do dia vem sempre aberto.
    const aberto = cultosAbertos[slot] !== false
    const nPreenchidos = (esp ? espEscalaDe(esp).filter(it=>it.nome).length : fns.filter(f=>s[f.k]).length) + (preg?1:0)

    // Conflito: alguém CONFIRMOU este dia/culto mas NÃO está mais entre os escalados
    // (foi trocado depois que já tinha recebido e-mail). Foi o caso Pâmela × Quézia.
    const nomesSlot = esp
      ? new Set(espEscalaDe(esp).map(it=>it.nome).filter(Boolean))
      : new Set(fns.map(f=>s[f.k]).filter(Boolean))
    if (preg?.pregador) nomesSlot.add(preg.pregador)
    const cultoConf = tipo==='sab' ? 'Sábado Manhã' : tipo==='dom' ? 'Domingo Noite' : null
    const conflitos = cultoConf
      ? (confirmacoes||[]).filter(x => x.status==='confirmado' && x.culto===cultoConf && String(x.data).slice(0,10)===dataStr && !nomesSlot.has(x.membro_nome) && registradosCulto.has(x.membro_nome))
      : []

    return (
      <div style={{background:'var(--s1)',border:`1px solid ${cafe?'rgba(245,158,11,.4)':'var(--bd)'}`,borderRadius:10,overflow:'hidden',marginBottom:12}}>
        <div onClick={()=>setCultosAbertos(p=>({...p,[slot]: p[slot]===false ? true : false}))} style={{background:cafe?'rgba(245,158,11,.08)':'var(--s2)',padding:'9px 14px',display:'flex',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',gap:8,cursor:'pointer'}}>
          <div style={{display:'flex',alignItems:'center',gap:8}}>
            <span style={{fontSize:11,color:'var(--cy)',display:'inline-flex',transform:aberto?'rotate(90deg)':'none',transition:'transform .15s'}}><ChevronRight size={15}/></span>
            <div>
              <div style={{display:'flex',alignItems:'center',gap:6,fontWeight:700,fontSize:13,letterSpacing:'-.01em',color:esp?'var(--yel)':cafe?'var(--yel)':'var(--w)'}}>
                {esp ? '⭐' : tipo==='sab'?<Sun size={14}/>:<Moon size={14}/>}
                {esp ? cultoLabelDe({tipo, esp}) : (tipo==='sab'?'Sábado — Manhã':'Domingo — Noite')}
                {esp && tipo!=='esp' ? ' (substitui o culto padrão)' : ''}{cafe?' — ☕ Café e Conexão':''}
              </div>
              <div style={{fontSize:10,color:cafe?'var(--yel)':'var(--cy)',marginTop:2}}>{fmtBR(data)}{!aberto && nPreenchidos>0 ? ` · ${nPreenchidos} escalado(s)` : ''}{!aberto && temOcorrencia ? ' · ⚠' : ''}{conflitos.length>0 ? <span style={{color:'var(--red)',fontWeight:700}}> · ⚠ conflito</span> : ''}</div>
            </div>
          </div>
          <div onClick={e=>e.stopPropagation()} style={{display:'flex',alignItems:'center',gap:8}}>
            {aberto && <div style={{fontSize:10,color:cafe?'var(--yel)':'var(--cy)'}}>{sub.replace(` · ${fmtBR(data)}`,'')}</div>}
            {aberto && isAdmin(user) && <Btn variant="outline" size="xs" onClick={()=>esp?salvarEspEscala(esp):salvarSlot(slot)}>Salvar dia</Btn>}
            {/* Confirmação sempre visível, mesmo com o culto fechado */}
            {passado && isAdmin(user) && (
              <Btn variant={confirmado?(temOcorrencia?'danger':'outline'):'wa'} size="xs" onClick={()=>abrirConfirmacao(slot,data,tipo,s,fns)}>
                {confirmado ? (temOcorrencia ? '⚠ Com ocorrência' : <><Check size={14}/> Confirmado</>) : '📋 Confirmar culto'}
              </Btn>
            )}
          </div>
        </div>
        {aberto && <div style={{padding:'9px 14px'}}>
          {conflitos.length>0 && (
            <div style={{background:'rgba(239,91,91,.12)',border:'1px solid var(--red)',borderRadius:8,padding:'9px 11px',marginBottom:9,fontSize:12,color:'var(--tx)'}}>
              <div style={{fontWeight:700,color:'var(--red)',marginBottom:3}}>⚠ Conflito de escala</div>
              {conflitos.map(x=><div key={x.id} style={{marginTop:2}}>
                <b>{nomeDisp(x.membro_nome,membros)}</b> confirmou este dia mas <b>não está mais escalado(a)</b> aqui. Avise que a escala mudou.
              </div>)}
            </div>
          )}
          {/* Pregador - read only for secretario */}
          {(() => { const ccP = corConf(statusConf(confirmacoes, preg?.pregador, data, {tipo})); return (
          <div className="esc-linha" style={{display:'flex',alignItems:'center',padding:'6px 8px',borderBottom:'1px solid var(--bd)',gap:9,background:ccP?.bg||'var(--cdim)',borderLeft:`3px solid ${ccP?.bd||'transparent'}`,borderRadius:ccP?6:0}}>
            <div className="esc-rot" style={{fontSize:9,fontWeight:700,color:'var(--cy)',letterSpacing:1,textTransform:'uppercase',width:90,flexShrink:0}}>Pregador</div>
            <div style={{fontSize:12,color:preg?'var(--w)':'var(--g)',fontWeight:preg?600:400,flex:1}}>{preg?nomeDisp(preg.pregador,membros):'Não definido'}</div>
            {preg && <ConfDot nome={preg.pregador} data={data} tipo={tipo} />}
            {preg && <ContatoRapido nome={preg.pregador} onEmail={({nome,email})=>enviarEmailIndividual({nome,email,fns:[`${fmtBR(data)} ${tipo==='sab'?'Sáb':'Dom'} — Pregação`]}, 'dia')} />}
            {isPastor(user) && <span style={{fontSize:9,color:'var(--g)'}}>gerenciar em Pregação</span>}
          </div>
          )})()}
          {esp
            ? (() => {
                // Culto extra: funções livres — "+ Adicionar função" com pessoa do
                // cadastro (datalist) ou nome digitado (terceiros/convidados)
                const itens = espEscalaDe(esp)
                const upd = (i, campo, val) => setEspEscala(esp.id, itens.map((it,j)=>j===i?{...it,[campo]:val}:it))
                return (
                  <div>
                    {itens.length===0 && <div style={{fontSize:11,color:'var(--g)',fontStyle:'italic',padding:'6px 0'}}>Nenhuma função adicionada ainda. Use o botão abaixo.</div>}
                    {itens.map((it,i)=>(
                      <div key={i} style={{display:'flex',alignItems:'center',padding:'5px 0',borderBottom:'1px solid var(--bd)',gap:6}}>
                        {isAdmin(user)
                          ? <>
                              <input value={it.funcao||''} onChange={e=>upd(i,'funcao',e.target.value)} placeholder="Função (ex: Recepção)" style={{width:150,flexShrink:0,padding:'6px 8px',fontSize:12}} />
                              <input list="membros-datalist" value={it.nome||''} onChange={e=>upd(i,'nome',e.target.value)} placeholder="Pessoa (cadastro ou digite)" style={{flex:1,padding:'6px 8px',fontSize:12}} />
                              <button onClick={()=>setEspEscala(esp.id, itens.filter((_,j)=>j!==i))} style={{padding:'4px 8px',background:'rgba(239,68,68,.1)',border:'1px solid rgba(239,68,68,.3)',borderRadius:5,color:'var(--red)',cursor:'pointer',fontSize:11}}>✕</button>
                            </>
                          : <>
                              <div style={{fontSize:9,fontWeight:600,color:'var(--g)',letterSpacing:1,textTransform:'uppercase',width:120,flexShrink:0}}>{it.funcao}</div>
                              <div style={{fontSize:12,color:'var(--tx)'}}>{nomeDisp(it.nome, membros)}</div>
                            </>
                        }
                      </div>
                    ))}
                    {isAdmin(user) && (
                      <div style={{marginTop:8}}>
                        <Btn variant="outline" size="xs" onClick={()=>setEspEscala(esp.id, [...itens, {funcao:'', nome:''}])}><Plus size={14}/> Adicionar função</Btn>
                      </div>
                    )}
                  </div>
                )
              })()
            : fns.map(f=>{
            const isCafe = cafe && f.k==='voc'
            const opts = fnMbs(f.l==='Vocal Solo'?'Vocal Solo':f.l)
            const isPregando = preg && s[f.k] && s[f.k] === preg.pregador
            const cc = corConf(statusConf(confirmacoes, s[f.k], data, {tipo}))
            return (
              <div key={f.k} className="esc-linha" style={{display:'flex',alignItems:'center',padding:'5px 8px',borderBottom:'1px solid var(--bd)',gap:9,opacity:isCafe?.5:1,background:cc?.bg||(isPregando?'rgba(239,68,68,.06)':''),borderLeft:`3px solid ${cc?.bd||'transparent'}`,borderRadius:cc?6:0}}>
                <div className="esc-rot" style={{fontSize:9,fontWeight:600,color:'var(--g)',letterSpacing:1,textTransform:'uppercase',width:90,flexShrink:0,lineHeight:1.3}}>{f.l}</div>
                {isCafe
                  ? <div style={{flex:1,fontSize:12,color:'var(--yel)'}}>☕ Café e Conexão</div>
                  : <>
                      {Sel({slot, fn:f.k, opts, val:s[f.k]})}
                      {isPregando && <span style={{fontSize:9,color:'var(--red)',fontWeight:700,flexShrink:0}}>⚠ PREGA</span>}
                      <ConfDot nome={s[f.k]} data={data} tipo={tipo} />
                      <ContatoRapido nome={s[f.k]} onEmail={({nome,email})=>enviarEmailIndividual({nome,email,fns:[`${fmtBR(data)} ${tipo==='sab'?'Sáb':'Dom'} — ${f.l}`]}, 'dia')} />
                    </>
                }
              </div>
            )
          })}
          {temOcorrencia && (
            <div style={{marginTop:9,background:'rgba(239,68,68,.07)',border:'1px solid rgba(239,68,68,.25)',borderRadius:7,padding:'8px 11px'}}>
              <div style={{fontSize:9,fontWeight:700,color:'var(--red)',letterSpacing:1,textTransform:'uppercase',marginBottom:5}}>⚠ Ocorrências registradas</div>
              {ocs.filter(o=>o.funcao!=='_confirmado').map(o=>(
                <div key={o.id} style={{fontSize:11,color:'var(--tx)',padding:'3px 0'}}>
                  <strong>{o.funcao}</strong>: {o.nome_original?nomeDisp(o.nome_original,membros):'—'} → substituído por {o.substituto?nomeDisp(o.substituto,membros):'—'}{o.motivo?` (${o.motivo})`:''}
                </div>
              ))}
            </div>
          )}
        </div>}
      </div>
    )
  }

  // Próximo FDS: slots dos cultos a partir de hoje
  const proximoFDSSlots = (() => {
    const hj = new Date(); hj.setHours(0,0,0,0)
    const cultos = getCultosOrdenados(mes, ano).filter(c => c.data >= hj && !c.cancelado)
    if (!cultos.length) return []
    const first = cultos[0]
    const slots = [`${first.tipo}-${first.idx}`]
    const partner = cultos.find(c => c.tipo !== first.tipo && Math.abs(c.data - first.data) <= 2*24*3600*1000)
    if (partner) slots.push(`${partner.tipo}-${partner.idx}`)
    return slots
  })()

  const enviarEmailEscala = async () => {
    const lb = {dir:'Direção',voc:'Vocal Solo',mor:'Mordomia',por:'Portaria',ord:'Ordenado do Dia'}
    const map = {}
    const add = (nome, linha) => {
      if (!nome || nome==='CAFÉ E CONEXÃO') return
      if (!map[nome]) map[nome] = []
      map[nome].push(linha)
    }
    sabs.forEach((d,i)=>{ const s=esc[`sab-${i}`]||{}; Object.entries(lb).forEach(([k,l])=>{ if(s[k]) add(s[k],`${d.toLocaleDateString('pt-BR')} Sáb — ${l}`) }) })
    doms.forEach((d,i)=>{ const s=esc[`dom-${i}`]||{}; Object.entries({dir:'Direção',mor:'Mordomia',por:'Portaria',ord:'Ordenado do Dia'}).forEach(([k,l])=>{ if(s[k]) add(s[k],`${d.toLocaleDateString('pt-BR')} Dom — ${l}`) }) })
    cultosMes.filter(c=>c.esp).forEach(c=>{ espEscalaDe(c.esp).forEach(it=>{ if(it.nome&&it.funcao) add(it.nome,`${c.data.toLocaleDateString('pt-BR')} ${c.esp?.nome||'Especial'} — ${it.funcao}`) }) })
    const pessoas = Object.entries(map).map(([nome,linhas])=>{
      const mb=(membros||[]).find(m=>m.nome===nome)
      return { nome, email:mb?.email||null, linhas }
    })
    const comEmail = pessoas.filter(p=>p.email).length
    if (!comEmail) { dispatch({type:'TOAST',value:'⚠ Nenhum membro escalado tem e-mail cadastrado.'}); return }
    dispatch({type:'TOAST',value:`✉ Enviando para ${comEmail} pessoa(s)...`})
    try {
      const r = await fetch('/api/send-email', {
        method:'POST', headers:{'Content-Type':'application/json',Authorization:`Bearer ${getToken()}`},
        body: JSON.stringify({ pessoas, tipo:'culto', mes, ano, escopo:'mes', usuario:user?.nome })
      })
      const d=await r.json();window.dispatchEvent(new Event('email-enviado'))
      dispatch({type:'TOAST',value:`✅ ${d.enviados} e-mail(s) enviado(s)!${d.semEmail?` (${d.semEmail} sem e-mail)`:''}`})
    } catch { dispatch({type:'TOAST',value:'⚠ Erro ao enviar e-mails.'}) }
  }

  const enviarEmailIndividual = async (p, escopoAtual) => {
    if (!p.email) { dispatch({type:'TOAST',value:`⚠ ${p.nome.split(' ')[0]} não tem e-mail cadastrado.`}); return }
    dispatch({type:'TOAST',value:`✉ Enviando para ${p.nome.split(' ')[0]}...`})
    try {
      const r = await fetch('/api/send-email', {
        method:'POST', headers:{'Content-Type':'application/json',Authorization:`Bearer ${getToken()}`},
        body: JSON.stringify({ pessoas:[{nome:p.nome,email:p.email,linhas:p.fns}], tipo:'culto', mes, ano, escopo:escopoAtual||filtroWA, usuario:user?.nome })
      })
      const d=await r.json();window.dispatchEvent(new Event('email-enviado'))
      dispatch({type:'TOAST',value: d.enviados ? `✅ E-mail enviado para ${p.nome.split(' ')[0]}!` : '⚠ Falha ao enviar.'})
    } catch { dispatch({type:'TOAST',value:'⚠ Erro ao enviar.'}) }
  }

  const todasPessoas = getPessoasEscaladas()
  // Ao filtrar por fim de semana ou por um dia, cada pessoa deve mostrar SÓ as
  // funções daquelas datas — não o mês inteiro. Isso vale para a tela, o e-mail
  // e os botões de confirmar (que saem das próprias linhas).
  const pessoas = filtroWA === 'fds'
    ? todasPessoas
        .map(p => ({ ...p, fns: p.fns.filter(fn => proximoFDSSlots.some(sl => {
          const d = sl.startsWith('sab') ? sabs[parseInt(sl.split('-')[1])] : doms[parseInt(sl.split('-')[1])]
          return d && fn.includes(fmtBR(d))
        })) }))
        .filter(p => p.fns.length)
    : filtroWA === 'dia' && diaSlotWA
      ? (() => {
          const d = diaSlotWA.startsWith('sab') ? sabs[parseInt(diaSlotWA.split('-')[1])] : doms[parseInt(diaSlotWA.split('-')[1])]
          if (!d) return todasPessoas
          const dstr = fmtBR(d)
          return todasPessoas
            .map(p => ({ ...p, fns: p.fns.filter(fn => fn.includes(dstr)) }))
            .filter(p => p.fns.length)
        })()
      : todasPessoas

  const tituloFDS = proximoFDSSlots.length ? (() => {
    return proximoFDSSlots.map(sl => {
      const d = sl.startsWith('sab') ? sabs[parseInt(sl.split('-')[1])] : doms[parseInt(sl.split('-')[1])]
      return d ? fmtBR(d) : ''
    }).filter(Boolean).join(' + ')
  })() : 'Nenhum FDS próximo'

  const msgPreview = MSG_ESCALA[msgVersao]
  const previewText = msgPreview('João', 'Sábado 07/06 — Direção\nDomingo 08/06 — Portaria')

  return (
    <div>
      <div className="no-print" style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:14,flexWrap:'wrap',gap:8}}>
        <MonthNav month={mes} year={ano} onPrev={()=>chM(-1)} onNext={()=>chM(1)} />
        <SeloEnvio tipo="culto" periodo={`${ano}-${mes + 1}`} />
        <BtnGroup>
          {isAdmin(user) && <Btn size="sm" onClick={salvar} disabled={saving}>{saving?'Salvando...':<><Save size={15}/> Salvar</>}</Btn>}
          {isAdmin(user) && <Btn variant="wa" size="sm" onClick={()=>setModalWA(true)}><Send size={15}/> Enviar Escala</Btn>}
          <Menu label="Mais" items={[
            isAdmin(user) && { label:'Gerar Auto', icon:<Sparkles size={15}/>, onClick:gerarAuto },
            { label:'Mapa Geral', icon:<Map size={15}/>, onClick:()=>setModalMapa(true) },
            { label:'Imprimir / PDF', icon:<FileDown size={15}/>, onClick:()=>window.print() },
            { label:'Mensagem p/ Grupo', icon:<MessageCircle size={14}/>, onClick:()=>{setCopiadoCulto(false);setModalGrupoCulto(true)} },
            isAdmin(user) && 'sep',
            isAdmin(user) && { label:'Culto Especial', icon:<span>⭐</span>, onClick:()=>setModalEsp(true) },
          ]} />
        </BtnGroup>
      </div>

      {/* Legenda das bolinhas de confirmação (do botão no e-mail semanal) */}
      <div className="no-print" style={{display:'flex',gap:14,flexWrap:'wrap',alignItems:'center',marginBottom:12,fontSize:11.5,color:'var(--g)'}}>
        <span style={{fontWeight:700,color:'var(--gl)'}}>Confirmação:</span>
        <span style={{display:'inline-flex',alignItems:'center',gap:5}}><span style={{width:9,height:9,borderRadius:99,background:'var(--grn)',border:'2px solid var(--grn)'}}/> confirmou</span>
        <span style={{display:'inline-flex',alignItems:'center',gap:5}}><span style={{width:9,height:9,borderRadius:99,background:'var(--red)',border:'2px solid var(--red)'}}/> não vai poder</span>
        <span style={{display:'inline-flex',alignItems:'center',gap:5}}><span style={{width:9,height:9,borderRadius:99,background:'var(--yel)',border:'2px solid var(--yel)'}}/> ainda não respondeu</span>
      </div>

      <div className="no-print">
        <datalist id="membros-datalist">
          {[...(membros||[])].map(m=>m.nome).sort().map(n=><option key={n} value={n}>{nomeDisp(n, membros)}</option>)}
        </datalist>
        {(() => {
          const slotId = (c) => `${c.tipo}-${c.idx}`
          const hojeStr = new Date().toISOString().slice(0,10)
          const sel = cultosMes.find(c => slotId(c) === selSlot)
            || cultosMes.find(c => c.data.toISOString().slice(0,10) >= hojeStr && !c.cancelado)
            || cultosMes[cultosMes.length-1]
          if (!cultosMes.length) return <div style={{color:'var(--g)',textAlign:'center',padding:'30px 0',fontSize:13}}>Nenhum culto em {MESES[mes]}.</div>
          const diaMes = (dt) => { const s=dt.toISOString().slice(0,10); const[,mm,dd]=s.split('-'); return `${dd}/${mm}` }
          return (
            <>
              {/* seletor de datas — dias em pílula */}
              <div className="h-scroll" style={{display:'flex',gap:7,overflowX:'auto',paddingBottom:6,marginBottom:14}}>
                {cultosMes.map(c=>{
                  const on = sel && slotId(sel)===slotId(c)
                  return (
                    <button key={slotId(c)} ref={on?centralizarNaFileira:undefined} onClick={()=>setSelSlot(slotId(c))} style={{
                      background: on?'var(--cy)':(c.cancelado?'rgba(214,69,69,.08)':'var(--s1)'),
                      color: on?'#fff':(c.cancelado?'var(--red)':(c.esp?'var(--cy)':'var(--gl)')),
                      border:`1px solid ${on?'var(--cy)':(c.cancelado?'rgba(214,69,69,.3)':(c.esp?'var(--cgl)':'var(--bd)'))}`,
                      borderRadius:14,padding:'7px 13px',fontSize:12.5,fontWeight:700,whiteSpace:'nowrap',cursor:'pointer',fontFamily:'inherit',flexShrink:0,textAlign:'center',lineHeight:1.3,
                    }}>
                      <span style={{fontSize:10,opacity:.8,display:'block'}}>{diaMes(c.data)}</span>
                      {c.cancelado?'🚫 sem culto':(c.esp?`⭐ ${c.esp.nome}`:(c.tipo==='sab'?'Sáb manhã':'Dom noite'))}
                    </button>
                  )
                })}
              </div>
              {sel && <div>{CultoCard({data:sel.data,tipo:sel.tipo,idx:sel.idx,esp:sel.esp,cancelado:sel.cancelado,motivo:sel.motivo})}</div>}
              {/* Presença do mesmo dia — na mesma tela da escala */}
              {sel && !sel.cancelado && (
                <div style={{marginTop:4,marginBottom:16}}>
                  <div onClick={()=>setPresAberta(a=>!a)} style={{display:'flex',alignItems:'center',gap:8,cursor:'pointer',background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:12,padding:'11px 14px',color:'var(--w)',fontWeight:700,fontSize:13.5}}>
                    <ClipboardList size={17} style={{color:'var(--cy)'}}/>
                    Presença deste dia
                    <span style={{marginLeft:'auto',fontSize:11,color:'var(--cy)',transform:presAberta?'rotate(90deg)':'none',transition:'transform .15s'}}><ChevronRight size={15}/></span>
                  </div>
                  {presAberta && (
                    <div style={{marginTop:12}}>
                      <PresencaDoDia
                        data={sel.data.toISOString().slice(0,10)}
                        culto={cultoNomeDe(sel)}
                        isSab={sel.tipo==='sab'}
                        rotulo={cultoLabelDe(sel)} />
                    </div>
                  )}
                </div>
              )}
            </>
          )
        })()}
      </div>

      {/* Mapa imprimível — oculto na tela, visível ao imprimir */}
      <div className="print-mapa">
        <h2>ESCALA DE CULTO — {MESES[mes].toUpperCase()} {ano}</h2>
        <table>
          <thead>
            <tr>{['Data','Pregador','Direção','Vocal Solo','Mordomia','Portaria','Ord. Dia'].map(h=><th key={h}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {getCultosOrdenados(mes,ano).filter(c=>!c.cancelado).map(c=>{
              const slot=`${c.tipo}-${c.idx}`
              const s=esc[slot]||{}
              const preg=getPregador(c.data.toISOString().slice(0,10),c.tipo)
              const cafe=c.tipo==='sab'&&isCafeConexao(c.data)
              return(
                <tr key={slot}>
                  <td><strong>{fmtBR(c.data)}</strong> {c.tipo==='sab'?'Sáb':'Dom'}</td>
                  <td>{preg?.pregador||'—'}</td>
                  <td>{s.dir?nomeDisp(s.dir,membros):'—'}</td>
                  <td>{cafe?'Café e Conexão':s.voc?nomeDisp(s.voc,membros):'—'}</td>
                  <td>{s.mor?nomeDisp(s.mor,membros):'—'}</td>
                  <td>{s.por?nomeDisp(s.por,membros):'—'}</td>
                  <td>{s.ord?nomeDisp(s.ord,membros):'—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Modal Mensagem para Grupo */}
      {modalGrupoCulto && (() => {
        const hj = new Date(); hj.setHours(0,0,0,0)
        const cultos = getCultosOrdenados(mes, ano).filter(c => !c.cancelado)
        const futuros = cultos.filter(c => c.data >= hj)
        const fdsSlots = futuros.length
          ? cultos.filter(c => Math.abs(c.data - futuros[0].data) <= 2*24*3600*1000)
          : cultos.slice(-2)
        const msgSlots = fdsSlots.map(c => {
          const slot = `${c.tipo}-${c.idx}`
          const s = esc[slot] || {}
          const preg = getPregador(c.data.toISOString().slice(0,10), c.tipo)
          return {
            tipo: c.tipo, data: c.data,
            label: c.tipo==='sab'?'Sabado Manha':'Domingo Noite',
            pregador: preg ? nomeDisp(preg.pregador, membros) : null,
            dir: s.dir ? nomeDisp(s.dir, membros) : null,
            voc: s.voc && s.voc !== 'CAFÉ E CONEXÃO' ? nomeDisp(s.voc, membros) : (s.voc==='CAFÉ E CONEXÃO'?'Cafe e Conexao':null),
            mor: s.mor ? nomeDisp(s.mor, membros) : null,
            por: s.por ? nomeDisp(s.por, membros) : null,
            ord: s.ord ? nomeDisp(s.ord, membros) : null,
          }
        })
        const texto = MSG_GRUPO_CULTO(msgSlots)
        const copiar = () => navigator.clipboard.writeText(texto).then(() => setCopiadoCulto(true))
        return (
          <Modal title="Mensagem para o grupo" onClose={()=>setModalGrupoCulto(false)} wide
            footer={<><Btn onClick={copiar} variant={copiadoCulto?'green':'cyan'}>{copiadoCulto?'Copiado!':'Copiar texto'}</Btn><Btn variant="outline" onClick={()=>setModalGrupoCulto(false)}>Fechar</Btn></>}>
            <div style={{fontSize:11,color:'var(--g)',marginBottom:10}}>
              Texto da escala do proximo FDS. Copie e cole no grupo do WhatsApp.
            </div>
            <textarea
              readOnly value={texto||'Nenhuma pessoa escalada para este FDS ainda.'}
              style={{width:'100%',minHeight:200,background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:8,padding:12,fontSize:12,color:'var(--tx)',lineHeight:1.8,resize:'vertical',fontFamily:'monospace',boxSizing:'border-box'}}
              onClick={e=>e.target.select()}
            />
          </Modal>
        )
      })()}

      {/* Mapa Geral */}
      {modalMapa && (
        <Modal title={`Mapa geral — ${MESES[mes]} ${ano}`} onClose={()=>setModalMapa(false)} wide
          footer={<><Btn variant="outline" size="sm" onClick={()=>window.print()}><Printer size={14}/> Imprimir</Btn><Btn variant="outline" onClick={()=>setModalMapa(false)}>Fechar</Btn></>}>
          {/* Celular: um cartão por culto, em vez de arrastar a tabela de lado */}
          <div className="so-celular">
            {getCultosOrdenados(mes,ano).filter(c=>!c.cancelado).map(c=>{
              const slot=`${c.tipo}-${c.idx}`
              const s=esc[slot]||{}
              const preg=getPregador(c.data.toISOString().slice(0,10),c.tipo)
              const cafe=c.tipo==='sab'&&isCafeConexao(c.data)
              const linhas=[
                ['Pregador', preg?.pregador||''],
                ['Direção', s.dir?nomeDisp(s.dir,membros):''],
                ['Vocal Solo', cafe?'☕ Café e Conexão':(s.voc?nomeDisp(s.voc,membros):'')],
                ['Mordomia', s.mor?nomeDisp(s.mor,membros):''],
                ['Portaria', s.por?nomeDisp(s.por,membros):''],
                ['Ord. do Dia', s.ord?nomeDisp(s.ord,membros):''],
              ]
              return (
                <div key={slot} style={{background:'var(--s1)',border:'1px solid var(--bd)',borderRadius:10,padding:'11px 13px',marginBottom:8}}>
                  <div style={{display:'flex',alignItems:'center',gap:6,marginBottom:7,paddingBottom:6,borderBottom:'1px solid var(--bd)'}}>
                    {c.tipo==='sab'?<Sun size={13} style={{color:'var(--yel)'}}/>:<Moon size={13} style={{color:'var(--cy)'}}/>}
                    <strong style={{fontSize:13,color:'var(--w)'}}>{fmtBR(c.data)}</strong>
                    <span style={{fontSize:11,color:'var(--g)'}}>{c.tipo==='sab'?'Sábado':'Domingo'}</span>
                  </div>
                  {linhas.map(([rot,val])=>(
                    <div key={rot} style={{display:'flex',justifyContent:'space-between',gap:10,fontSize:12,padding:'3px 0'}}>
                      <span style={{color:'var(--g)',flexShrink:0}}>{rot}</span>
                      <span style={{color:val?'var(--tx)':'var(--g)',textAlign:'right'}}>{val||'—'}</span>
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
          <div className="table-scroll so-computador">
            <table style={{width:'100%',borderCollapse:'collapse',fontSize:11,minWidth:600}}>
              <thead>
                <tr style={{background:'var(--s2)'}}>
                  {['Data','Pregador','Direção','Vocal Solo','Mordomia','Portaria','Ord. Dia'].map(h=>(
                    <th key={h} style={{padding:'7px 10px',textAlign:'left',color:'var(--cy)',fontFamily:'var(--font-display)',fontSize:10,letterSpacing:1,borderBottom:'2px solid var(--bd)',whiteSpace:'nowrap'}}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {getCultosOrdenados(mes,ano).filter(c=>!c.cancelado).map(c=>{
                  const slot=`${c.tipo}-${c.idx}`
                  const s=esc[slot]||{}
                  const preg=getPregador(c.data.toISOString().slice(0,10),c.tipo)
                  const cafe=c.tipo==='sab'&&isCafeConexao(c.data)
                  return(
                    <tr key={slot} style={{borderBottom:'1px solid var(--bd)',background:cafe?'rgba(245,158,11,.04)':''}}>
                      <td style={{padding:'7px 10px',whiteSpace:'nowrap'}}>
                        <span style={{fontWeight:600,color:'var(--w)'}}>{fmtBR(c.data)}</span>
                        <span style={{marginLeft:5,fontSize:10,color:c.tipo==='sab'?'var(--yel)':'var(--cy)',display:'inline-flex',alignItems:'center',gap:3}}>{c.tipo==='sab'?<><Sun size={10}/> Sáb</>:<><Moon size={10}/> Dom</>}</span>
                      </td>
                      <td style={{padding:'7px 10px',color:preg?'var(--w)':'var(--g)'}}>{preg?.pregador||'—'}</td>
                      <td style={{padding:'7px 10px',color:s.dir?'var(--tx)':'var(--g)'}}>{s.dir?nomeDisp(s.dir,membros):'—'}</td>
                      <td style={{padding:'7px 10px',color:cafe?'var(--yel)':s.voc?'var(--tx)':'var(--g)'}}>{cafe?'☕ Café':s.voc?nomeDisp(s.voc,membros):'—'}</td>
                      <td style={{padding:'7px 10px',color:s.mor?'var(--tx)':'var(--g)'}}>{s.mor?nomeDisp(s.mor,membros):'—'}</td>
                      <td style={{padding:'7px 10px',color:s.por?'var(--tx)':'var(--g)'}}>{s.por?nomeDisp(s.por,membros):'—'}</td>
                      <td style={{padding:'7px 10px',color:s.ord?'var(--tx)':'var(--g)'}}>{s.ord?nomeDisp(s.ord,membros):'—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Modal>
      )}

      {/* WhatsApp Modal */}
      {modalWA && (
        <Modal title={`Enviar escala — ${MESES[mes]} ${ano}`} onClose={()=>setModalWA(false)} wide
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
              {getCultosOrdenados(mes,ano).filter(c=>!c.cancelado).map(c=>(
                <option key={`${c.tipo}-${c.idx}`} value={`${c.tipo}-${c.idx}`}>{c.tipo==='sab'?'Sab':'Dom'} {fmtBR(c.data)}</option>
              ))}
            </select>
          )}
          <div style={{marginBottom:12}}>
            <label>Selecionar Mensagem</label>
            <select value={msgVersao} onChange={e=>setMsgVersao(parseInt(e.target.value))} style={{marginTop:4}}>
              <option value={0}>Aviso 1 — "Contamos com sua participação"</option>
              <option value={1}>Aviso 2 — "Que bom contar com você"</option>
              <option value={2}>Aviso 3 — "É uma alegria servir junto"</option>
              <option value={3}>🔔 Lembrete — "Esse FDS é você!"</option>
            </select>
          </div>
          <div style={{background:'var(--s2)',borderRadius:8,padding:12,fontSize:12,lineHeight:1.8,color:'var(--tx)',whiteSpace:'pre-wrap',borderLeft:'3px solid var(--cy)',marginBottom:14,maxHeight:130,overflowY:'auto'}}>{previewText}</div>
          {pessoas.length===0
            ? <div style={{color:'var(--g)',fontSize:13,textAlign:'center',padding:20}}>{filtroWA==='fds'?'Nenhum escalado para o próximo FDS.':'Nenhuma pessoa escalada neste mês ainda.'}</div>
            : <>
                {/* Botão enviar todos por email */}
                {pessoas.some(p=>p.email) && (
                  <div style={{marginBottom:12,display:'flex',justifyContent:'flex-end'}}>
                    <button onClick={async()=>{
                      const comEmail = pessoas.filter(p=>p.email)
                      dispatch({type:'TOAST',value:`✉ Enviando para ${comEmail.length} pessoa(s)...`})
                      try{
                        const r = await fetch('/api/send-email',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${getToken()}`},body:JSON.stringify({pessoas:comEmail.map(p=>({nome:p.nome,email:p.email,linhas:p.fns})),tipo:'culto',mes,ano,escopo:filtroWA,usuario:user?.nome})})
                        const d=await r.json();window.dispatchEvent(new Event('email-enviado'))
                        dispatch({type:'TOAST',value:`✅ ${d.enviados} e-mail(s) enviado(s)!${d.semEmail?` (${d.semEmail} sem e-mail)`:''}`})
                      }catch{dispatch({type:'TOAST',value:'⚠ Erro ao enviar.'})}
                    }} style={{display:'inline-flex',alignItems:'center',gap:5,padding:'7px 14px',borderRadius:7,border:'1px solid var(--cgl)',background:'var(--cdim)',color:'var(--cy)',cursor:'pointer',fontSize:12,fontWeight:600}}>
                      <Mail size={14}/> Enviar todos por email ({pessoas.filter(p=>p.email).length})
                    </button>
                  </div>
                )}
                {pessoas.map(p=>(
                  <div key={p.nome} style={{display:'flex',alignItems:'flex-start',gap:10,padding:'9px 0',borderBottom:'1px solid var(--bd)'}}>
                    <div style={{flex:1}}>
                      <div style={{fontSize:12,fontWeight:600,color:'var(--w)'}}>{p.nome}</div>
                      <div style={{fontSize:11,color:'var(--g)',marginTop:2}}>{p.fns.join(' · ')}</div>
                    </div>
                    <div style={{display:'flex',gap:5,flexShrink:0,alignItems:'center'}}>
                      {p.tel
                        ? <a href={waLink(p.tel, MSG_ESCALA[msgVersao](p.nome.split(' ')[0], p.fns.join('\n'), filtroWA))} target="_blank" rel="noopener" style={{display:'inline-flex',alignItems:'center',gap:4,padding:'5px 10px',background:'rgba(34,197,94,.12)',border:'1px solid rgba(34,197,94,.3)',borderRadius:6,color:'var(--grn)',textDecoration:'none',fontSize:11,fontWeight:600}}><MessageCircle size={14}/></a>
                        : <span style={{fontSize:10,color:'var(--g)'}}>sem tel</span>
                      }
                      <button onClick={()=>enviarEmailIndividual(p)} title={p.email?`Enviar email`:'Sem e-mail'}
                        style={{display:'inline-flex',alignItems:'center',padding:'5px 10px',borderRadius:6,border:`1px solid ${p.email?'var(--cgl)':'var(--bd)'}`,background:p.email?'var(--cdim)':'transparent',color:p.email?'var(--cy)':'var(--g)',cursor:p.email?'pointer':'default',fontSize:11,fontWeight:600}}>
                        <Mail size={14}/>
                      </button>
                    </div>
                  </div>
                ))}
              </>
          }
        </Modal>
      )}

      {/* Confirmação pós-culto */}
      {modalConf && (
        <Modal title={`Confirmar culto — ${fmtBR(modalConf.data)}`} onClose={()=>setModalConf(null)}
          footer={<><Btn variant="outline" onClick={()=>setModalConf(null)}>Cancelar</Btn><Btn onClick={salvarConfirmacao} disabled={savingConf}>{savingConf?'Salvando...':<><Save size={15}/> Salvar</>}</Btn></>}>
          <div style={{marginBottom:16}}>
            <label>Tudo ocorreu como planejado?</label>
            <div style={{display:'flex',gap:8,marginTop:6}}>
              <Btn variant={confResp==='sim'?'green':'outline'} onClick={()=>setConfResp('sim')}><Check size={14}/> Sim</Btn>
              <Btn variant={confResp==='nao'?'danger':'outline'} onClick={()=>setConfResp('nao')}>❌ Não</Btn>
            </div>
          </div>
          {confResp==='nao' && (
            <div>
              {ocItens.map((it,i)=>(
                <div key={i} style={{background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:8,padding:12,marginBottom:10}}>
                  <FormGrid>
                    <FG><label>Função</label>
                      <select value={it.funcao} onChange={e=>setOcFuncao(i,e.target.value)}>
                        <option value="">— Selecionar —</option>
                        {modalConf.fns.map(f=><option key={f.k}>{f.l}</option>)}
                      </select>
                    </FG>
                    <FG><label>Quem era escalado(a)</label><input value={it.nome_original} onChange={e=>setOcItem(i,'nome_original',e.target.value)} /></FG>
                    <FG><label>Quem substituiu</label>
                      <SeletorPessoa value={it.substituto} onChange={v=>setOcItem(i,'substituto',v)}
                        membros={membros} grupo={grupoFuncao(funcoes, it.funcao)} excluir={it.nome_original}
                        placeholder="— ninguém / não houve —" vazioLabel="— ninguém / não houve —" />
                    </FG>
                    <FG><label>Motivo</label><input value={it.motivo} onChange={e=>setOcItem(i,'motivo',e.target.value)} /></FG>
                  </FormGrid>
                  <div style={{textAlign:'right',marginTop:8}}><Btn variant="danger" size="xs" onClick={()=>rmOcItem(i)}><Trash2 size={14}/> Remover</Btn></div>
                </div>
              ))}
              <Btn variant="outline" size="sm" onClick={addOcItem}><Plus size={15}/> Adicionar ocorrência</Btn>
            </div>
          )}
        </Modal>
      )}

      {/* Cultos Especiais — criar/remover Ceia, Vigília, Ação de Graças... */}
      {modalEsp && (
        <Modal title="Cultos Especiais" onClose={()=>setModalEsp(false)} wide
          footer={<Btn variant="outline" onClick={()=>setModalEsp(false)}>Fechar</Btn>}>
          <div style={{fontSize:11,color:'var(--g)',marginBottom:10,lineHeight:1.6}}>
            <strong style={{color:'var(--tx)'}}>Substituir culto padrão</strong>: o sábado/domingo daquela data passa a ser este culto (ex: Ceia no lugar do culto de sábado).<br/>
            <strong style={{color:'var(--tx)'}}>Culto extra</strong>: cria um culto novo no mês (ex: Vigília na sexta), com escala, louvor e pregação próprios.<br/>
            <strong style={{color:'var(--red)'}}>Não vai ter culto</strong>: aquele sábado/domingo some das escalas (ex: 13/12 por causa da confraternização).
          </div>
          <FormGrid>
            <FG><label>{espForm.cancela?'Motivo (por quê não tem culto)':'Nome'}</label><input value={espForm.nome} onChange={e=>setEspForm({...espForm,nome:e.target.value})} placeholder={espForm.cancela?'Confraternização da igreja':'Ceia, Vigília, Ação de Graças...'} /></FG>
            <FG><label>Data</label><input type="date" value={espForm.data} onChange={e=>setEspForm({...espForm,data:e.target.value})} /></FG>
            {!espForm.cancela && <FG><label>Horário</label><input value={espForm.hora} onChange={e=>setEspForm({...espForm,hora:e.target.value})} placeholder="19h00" /></FG>}
            <FG>
              <label>Tipo</label>
              <select value={espForm.cancela?'cancel':espForm.substitui?'sub':'extra'} onChange={e=>{
                const v=e.target.value
                setEspForm({...espForm, substitui:(v==='sub'||v==='cancel'), cancela:v==='cancel'})
              }}>
                <option value="extra">Culto extra (dia novo)</option>
                <option value="sub">Substitui o culto padrão do dia</option>
                <option value="cancel">🚫 Não vai ter culto nesse dia</option>
              </select>
            </FG>
            <FG full><Btn onClick={salvarEsp} disabled={espSaving}>{espSaving?'Salvando...':(espForm.cancela?'🚫 Marcar dia sem culto':'⭐ Criar culto especial')}</Btn></FG>
          </FormGrid>
          {(cultosEspeciais||[]).length > 0 && (
            <div style={{marginTop:14}}>
              <div style={{fontSize:11,fontWeight:700,color:'var(--g)',marginBottom:6}}>Cadastrados</div>
              {[...(cultosEspeciais||[])].sort((a,b)=>a.data.localeCompare(b.data)).map(ce=>(
                <div key={ce.id} style={{display:'flex',alignItems:'center',gap:10,padding:'7px 10px',background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:8,marginBottom:6}}>
                  <span style={{fontSize:12,fontWeight:700,color:ce.cancela?'var(--red)':'var(--yel)'}}>{ce.cancela?'🚫':'⭐'} {ce.nome}</span>
                  <span style={{fontSize:11,color:'var(--tx)',flex:1}}>{fmtBR(ce.data)}{ce.hora?` · ${ce.hora}`:''} — {ce.cancela?'não vai ter culto':ce.substitui?'substitui o culto padrão':'culto extra'}</span>
                  <Btn variant="danger" size="xs" onClick={()=>excluirEsp(ce)}><Trash2 size={13}/></Btn>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}

      {avisoSaida && (
        <Modal title="Mudança na escala" onClose={()=>setAvisoSaida(null)}
          footer={<>
            <Btn variant="outline" onClick={()=>setAvisoSaida(null)}>Só fechar</Btn>
            {avisoSaida.email && <Btn onClick={enviarAvisoSaida} disabled={savingSaida}>{savingSaida?'Enviando...':<><Mail size={15}/> Avisar {avisoSaida.nome.split(' ')[0]} por e-mail</>}</Btn>}
          </>}>
          <p style={{fontSize:13,color:'var(--tx)',lineHeight:1.6,margin:'0 0 10px'}}>
            Você tirou <b style={{color:'var(--w)'}}>{nomeDisp(avisoSaida.nome,membros)}</b> da função <b style={{color:'var(--w)'}}>{avisoSaida.funcao}</b> do dia <b style={{color:'var(--w)'}}>{fmtBR(avisoSaida.data)}</b>.
          </p>
          {avisoSaida.email
            ? <p style={{fontSize:12.5,color:'var(--gl)',lineHeight:1.6,margin:0}}>Se essa pessoa <b>já recebeu e-mail</b> desse dia, é bom avisar que mudou — senão ela pode aparecer no culto achando que ainda é dela (foi o que houve com a Pâmela). Quer mandar o aviso de "você saiu da escala"?</p>
            : <p style={{fontSize:12.5,color:'var(--yel)',lineHeight:1.6,margin:0}}>⚠ Essa pessoa não tem e-mail cadastrado. Avise por WhatsApp ou pessoalmente que a escala mudou.</p>}
        </Modal>
      )}
    </div>
  )
}
