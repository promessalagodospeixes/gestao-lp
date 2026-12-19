import { useState, useEffect } from 'react'
import { useStore } from '../lib/store.jsx'
import { MESES_A, DISP_OPTS, fmtBR, nextWeekend, getSabDom, getCultosOrdenados, cultoNomeDe, cultoLabelDe, waLink, nomeDisp, cargosArray } from '../lib/utils.js'
import { StatCard, Btn } from '../components/UI.jsx'
import { getToken, dbGet } from '../lib/supabase.js'
import { fecharMes } from '../lib/tesouraria.js'
import { Sun, Moon, Check, MessageCircle, ChevronDown, Music, Copy, X, Eye } from 'lucide-react'

export default function Dashboard() {
  const { state, dispatch } = useStore()
  const { user, membros, musicas, financeiro, escalas, escalasLv, escalasEB, escalaPreg, lideranca, agenda, funcoes, setlists, cultosEspeciais } = state
  const ehGestor = ['pastor','secretario'].includes(user?.perfil)
  const [verComoMembro, setVerComoMembro] = useState(false) // espelho: ver o painel como um membro vê
  const isAdmin = ehGestor && !verComoMembro
  const nome = user?.nome || ''
  const now = new Date()
  const [letraAberta, setLetraAberta] = useState(null) // 'itemIdx-numMusica' da letra expandida
  const [verLideranca, setVerLideranca] = useState(false)

  // ── Financeiro (admin) — lê a tesouraria real (fin_*) ─────────────────────
  const [finContrib, setFinContrib] = useState(null)
  const [finDesp, setFinDesp] = useState(null)
  const [finContas, setFinContas] = useState(null)
  const [finMeses, setFinMeses] = useState(null)
  useEffect(() => {
    if (!ehGestor) return
    let vivo = true
    Promise.all([dbGet('fin_contribuicoes'), dbGet('fin_despesas'), dbGet('fin_contas'), dbGet('fin_meses')])
      .then(([c, d, k, m]) => { if (vivo) { setFinContrib(c || []); setFinDesp(d || []); setFinContas(k || []); setFinMeses(m || []) } })
      .catch(() => {})
    return () => { vivo = false }
  }, [ehGestor])

  const ymDe = (v) => { const d = new Date(v); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') }
  const rotuloYm = (ym) => { const [a, m] = ym.split('-'); return `${MESES_A[Number(m) - 1]}/${a}` }
  const idsBaixa = new Set((finContas || []).filter(k => k.papel === 'baixa').map(k => k.id))
  const idConcessaoD = (finContas || []).find(k => k.papel === 'concessao' && k.lado === 'D')?.id
  // entradas = arrecadação real (dízimo + ofertas), sem a baixa de concessão
  const entradasMesRef = (ym) => (finContrib || [])
    .filter(c => !c.estornado_em && !c.apenas_registro && !idsBaixa.has(c.conta_id) && ymDe(c.mes_ref) === ym)
    .reduce((a, c) => a + (Number(c.valor) || 0), 0)
  // saídas = gastos reais, sem os 5% (concessão)
  const saidasMesRef = (ym) => (finDesp || [])
    .filter(d => d.conta_id !== idConcessaoD && ymDe(d.mes_ref) === ym)
    .reduce((a, d) => a + (Number(d.valor) || 0), 0)

  // último mês que tem movimento (pra não mostrar o mês atual vazio)
  const ultMesComDados = (() => {
    for (let i = 0; i < 18; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
      const ym = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
      if (entradasMesRef(ym) > 0.004 || saidasMesRef(ym) > 0.004) return ym
    }
    return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0')
  })()
  const saldo = entradasMesRef(ultMesComDados) - saidasMesRef(ultMesComDados)

  // Saldo do caixa local pela engine oficial: pega o último mês FECHADO e rola
  // para frente os meses seguintes que já têm lançamento.
  const caixaLocal = (() => {
    if (!finMeses || !finContas || !finContrib || !finDesp || !finMeses.length) return null
    const mesesOrd = finMeses.slice().sort((a, b) => new Date(a.ref) - new Date(b.ref))
    const ult = mesesOrd[mesesOrd.length - 1]
    const ultYm = ymDe(ult.ref)
    const base = fecharMes({ contas: finContas, contribuicoes: (finContrib || []).filter(x => ymDe(x.mes_ref) === ultYm), despesas: (finDesp || []).filter(x => ymDe(x.mes_ref) === ultYm), depositos: [], saldoAnterior: Number(ult.saldo_caixa_anterior || 0), historico: ult.historico })
    let saldoC = base.saldoCaixa, ref = ultYm
    const seguintes = [...new Set([...(finContrib || []), ...(finDesp || [])].map(x => ymDe(x.mes_ref)))].filter(y => y > ultYm).sort()
    for (const y of seguintes) {
      const cc = (finContrib || []).filter(x => ymDe(x.mes_ref) === y)
      const dd = (finDesp || []).filter(x => ymDe(x.mes_ref) === y)
      if (!cc.length && !dd.length) continue
      saldoC = fecharMes({ contas: finContas, contribuicoes: cc, despesas: dd, depositos: [], saldoAnterior: saldoC, historico: false }).saldoCaixa
      ref = y
    }
    return { valor: saldoC, ref }
  })()

  // ── Próximo FDS ───────────────────────────────────────────────────────────
  const { sab, dom } = nextWeekend()
  const sabKey = `${sab.getFullYear()}-${sab.getMonth()}`
  const domKey = `${dom.getFullYear()}-${dom.getMonth()}`
  const si = Math.max(0, getSabDom(sab.getMonth(), sab.getFullYear()).sabs.findIndex(s => s.getDate() === sab.getDate()))
  const di = Math.max(0, getSabDom(dom.getMonth(), dom.getFullYear()).doms.findIndex(s => s.getDate() === dom.getDate()))
  const eSab = (escalas[sabKey]||{})[`sab-${si}`] || {}
  const eDom = (escalas[domKey]||{})[`dom-${di}`] || {}
  const pregSab = (escalaPreg||[]).find(p => p.data === sab.toISOString().slice(0,10) && p.culto === 'Sábado Manhã')
  const pregDom = (escalaPreg||[]).find(p => p.data === dom.toISOString().slice(0,10) && p.culto === 'Domingo Noite')

  // ── Louvores do próximo FDS — TODO MUNDO vê (não só o time de louvor) ──
  const achaMusica = (id) => (musicas||[]).find(x => x.id === id || String(x.id) === String(id))
  const louvoresFDS = [
    { data: sab, culto: 'Sábado Manhã', rotulo: 'Sábado', tipo: 'sab' },
    { data: dom, culto: 'Domingo Noite', rotulo: 'Domingo', tipo: 'dom' },
  ].map(c => {
    const ds = c.data.toISOString().slice(0, 10)
    const sl = (setlists || []).find(s => String(s.data).slice(0, 10) === ds && s.culto === c.culto)
    const songs = (sl?.musicas || []).map(id => {
      const m = achaMusica(id)
      return m ? { nome: m.nome, artista: m.artista || '', yt: m.yt || '', letra: m.letra || '', tomIg: m.tomIg || m.tom_ig || '', cf: m.cf || m.cifra || '' } : null
    }).filter(Boolean)
    return { ...c, ds, songs }
  })
  const temLouvorFDS = louvoresFDS.some(c => c.songs.length)

  // Mensagem pronta para colar no grupo da igreja
  const montarMsgLouvor = () => {
    const linhas = ['🎵 *Louvores deste fim de semana*', '_Igreja Promessa — Lago dos Peixes_', '']
    louvoresFDS.forEach(c => {
      if (!c.songs.length) return
      linhas.push(`*${c.rotulo} (${fmtBR(c.data)})*`)
      c.songs.forEach((s, i) => {
        linhas.push(`${i + 1}. ${s.nome}${s.artista ? ' — ' + s.artista : ''}`)
        if (s.yt) linhas.push(`   ▶️ ${s.yt}`)
      })
      linhas.push('')
    })
    linhas.push('Que Deus abençoe o nosso louvor! 🙌')
    return linhas.join('\n')
  }
  const [msgAberta, setMsgAberta] = useState(null) // plano B: mostra o texto para copiar na mão
  const copiarLouvor = async () => {
    const texto = montarMsgLouvor()
    // 1) jeito moderno (nem todo navegador/contexto libera)
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(texto)
        dispatch({ type: 'TOAST', value: '🎵 Músicas copiadas! É só colar no grupo.' })
        return
      }
    } catch { /* cai no plano B */ }
    // 2) jeito antigo, com uma caixa de texto escondida
    try {
      const ta = document.createElement('textarea')
      ta.value = texto
      ta.style.position = 'fixed'; ta.style.opacity = '0'
      document.body.appendChild(ta); ta.focus(); ta.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(ta)
      if (ok) { dispatch({ type: 'TOAST', value: '🎵 Músicas copiadas! É só colar no grupo.' }); return }
    } catch { /* cai no plano C */ }
    // 3) mostra o texto para a pessoa selecionar e copiar na mão
    setMsgAberta(texto)
  }

  // Louvor do próximo FDS
  const getLouvorSlot = (data, tipo, idx) => {
    const ch = `lv-${data.getFullYear()}-${data.getMonth()}`
    const lv = escalasLv?.[ch] || {}
    const slot = `${tipo}-${idx}`
    const vocals = []
    for (let n = 1; n <= 6; n++) { const v = lv[`${slot}-v${n}`]; if (v) vocals.push(v) }
    return { vocals, inst: lv[slot]?.inst || {} }
  }
  const lvSab = getLouvorSlot(sab, 'sab', si)
  const lvDom = getLouvorSlot(dom, 'dom', di)

  // ── Agenda ────────────────────────────────────────────────────────────────
  const hoje = new Date(); hoje.setHours(0,0,0,0)
  const proxAgenda = (agenda||[]).filter(a => new Date(a.data+'T00:00:00') >= hoje)
    .sort((a,b)=>a.data.localeCompare(b.data)).slice(0,4)

  // ══════════════════════════════════════════════════════════════════════════
  // VISÃO ADMIN — escala completa
  // ══════════════════════════════════════════════════════════════════════════
  const fnLabels = { dir:'Direção', voc:'Vocal Solo', mor:'Mordomia', por:'Portaria', ord:'Ordenado' }

  const EscPrevAdmin = ({ esc, lvData, data, tipo, preg }) => {
    const fns = tipo === 'sab' ? ['dir','voc','mor','por','ord'] : ['dir','mor','por','ord']
    const { vocals, inst } = lvData
    const instArr = Object.entries(inst)
    return (
      <div style={{ background:'var(--s1)', border:'1px solid var(--bd)', borderRadius:10, overflow:'hidden' }}>
        <div style={{ background:'var(--s2)', padding:'8px 13px', display:'flex', alignItems:'center', justifyContent:'space-between' }}>
          <div style={{ display:'flex', alignItems:'center', gap:6, fontWeight:700, fontSize:12, letterSpacing:'-.01em', color:'var(--w)' }}>{tipo==='sab'?<Sun size={14}/>:<Moon size={14}/>}{tipo==='sab'?'Sábado':'Domingo'}</div>
          <div style={{ fontSize:10, color:'var(--cy)' }}>{fmtBR(data)}</div>
        </div>
        <div style={{ padding:'9px 13px' }}>
          <div style={{ display:'flex', alignItems:'center', padding:'4px 0', borderBottom:'1px solid var(--bd)', gap:8, fontSize:11 }}>
            <div style={{ width:80, fontSize:9, color:'var(--cy)', textTransform:'uppercase', letterSpacing:1, flexShrink:0, fontWeight:700 }}>Pregador</div>
            <div style={{ color: preg?'var(--w)':'var(--g)', fontWeight: preg?600:400 }}>{preg ? nomeDisp(preg.pregador,membros) : 'Não definido'}</div>
          </div>
          {fns.map(k => {
            const v = esc[k] || ''
            return (
              <div key={k} style={{ display:'flex', alignItems:'center', padding:'4px 0', borderBottom:'1px solid var(--bd)', gap:8, fontSize:11 }}>
                <div style={{ width:80, fontSize:9, color:'var(--g)', textTransform:'uppercase', letterSpacing:1, flexShrink:0 }}>{fnLabels[k]}</div>
                <div style={{ color:'var(--tx)' }}>{v ? nomeDisp(v,membros) : <span style={{color:'var(--g)'}}>—</span>}</div>
              </div>
            )
          })}
          {(vocals.length > 0 || instArr.length > 0) && (
            <div style={{ marginTop:8, paddingTop:8, borderTop:'1px solid var(--bd)' }}>
              <div style={{ fontSize:9, color:'var(--cy)', letterSpacing:2, textTransform:'uppercase', fontWeight:700, marginBottom:5 }}>Louvor</div>
              {vocals.length > 0 && (
                <div style={{ display:'flex', gap:8, padding:'3px 0', fontSize:11 }}>
                  <div style={{ width:80, fontSize:9, color:'var(--g)', textTransform:'uppercase', letterSpacing:1, flexShrink:0 }}>Vocais</div>
                  <div style={{ color:'var(--tx)', flexWrap:'wrap', display:'flex', gap:4 }}>
                    {vocals.map((v,i) => <span key={i}>{nomeDisp(v,membros)}{i<vocals.length-1?',':''}</span>)}
                  </div>
                </div>
              )}
              {instArr.map(([papel, v]) => {
                const nomes = Array.isArray(v) ? v.filter(x=>x?.nome).map(x=>nomeDisp(x.nome,membros)) : v ? [nomeDisp(v,membros)] : []
                if (!nomes.length) return null
                return (
                  <div key={papel} style={{ display:'flex', alignItems:'center', padding:'3px 0', gap:8, fontSize:11 }}>
                    <div style={{ width:80, fontSize:9, color:'var(--g)', textTransform:'uppercase', letterSpacing:1, flexShrink:0 }}>{papel}</div>
                    <div style={{ color:'var(--tx)' }}>{nomes.join(' / ')}</div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    )
  }

  // ══════════════════════════════════════════════════════════════════════════
  // VISÃO MEMBRO — só o que é dele
  // ══════════════════════════════════════════════════════════════════════════
  const minhasFuncoes = (funcoes||[]).filter(f => (f.membros||[]).includes(nome))

  // Verifica participação num culto específico
  const minhaParticipacao = (esc, lvData, tipo) => {
    const fns = tipo === 'sab' ? ['dir','voc','mor','por','ord'] : ['dir','mor','por','ord']
    const itens = []
    // Funções de culto
    fns.forEach(k => { if (esc[k] === nome) itens.push({ label: fnLabels[k], destaque: true }) })
    // Louvor — vocal
    if (lvData.vocals.includes(nome)) itens.push({ label: '🎤 Vocal', destaque: true })
    // Louvor — instrumental
    Object.entries(lvData.inst).forEach(([papel, v]) => {
      const estaInst = Array.isArray(v) ? v.some(x => x?.nome === nome) : v === nome
      if (estaInst) itens.push({ label: `🎸 ${papel}`, destaque: true })
    })
    return itens
  }

  const partSab = minhaParticipacao(eSab, lvSab, 'sab')
  const partDom = minhaParticipacao(eDom, lvDom, 'dom')
  const temFDS = partSab.length > 0 || partDom.length > 0

  // Pregação + Escola Bíblica do próximo FDS — para o membro TAMBÉM ver e confirmar
  const souPregSab = pregSab?.pregador === nome
  const souPregDom = pregDom?.pregador === nome
  const ebSabCh = escalasEB?.[`eb-${sab.getFullYear()}-${sab.getMonth()}`] || {}
  const minhaEBSab = []
  Object.entries(ebSabCh).forEach(([k, v]) => {
    const partes = k.split('-'); const idx = parseInt(partes.pop()); const classe = partes.join('-')
    if (idx !== si) return
    if (v?.prof === nome) minhaEBSab.push({ label: `📖 Professor (${classe})` })
    if (v?.aux === nome) minhaEBSab.push({ label: `📖 Auxiliar (${classe})` })
  })
  const itensSab = [...partSab, ...(souPregSab ? [{ label: '📢 Pregação' }] : []), ...minhaEBSab]
  const itensDom = [...partDom, ...(souPregDom ? [{ label: '📢 Pregação' }] : [])]
  const temFDSMembro = itensSab.length > 0 || itensDom.length > 0

  // ── Confirmação de presença DENTRO do sistema ──
  // Mesma coisa do botão do e-mail, mas aqui no painel: para quem não abre o
  // e-mail. Grava só pela própria pessoa (o backend usa o nome da sessão).
  const [confBusy, setConfBusy] = useState('')   // 'Sábado Manhã' | 'Domingo Noite' enquanto salva
  const [motivoDe, setMotivoDe] = useState(null)  // culto com a caixinha de motivo aberta
  const [motivoTxt, setMotivoTxt] = useState('')

  const minhaConf = (data, culto) => {
    const ds = data.toISOString().slice(0, 10)
    return (state.confirmacoes || []).find(x => x.membro_nome === nome && String(x.data).slice(0, 10) === ds && x.culto === culto)
  }

  const enviarConf = async (data, culto, vai, motivo = '') => {
    setConfBusy(culto)
    const ds = data.toISOString().slice(0, 10)
    try {
      const r = await fetch('/api/atualizar', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({ acao: 'conf_sistema', data: ds, culto, vai, motivo }),
      })
      const resp = await r.json().catch(() => ({}))
      if (!r.ok || !resp.ok) { dispatch({ type: 'TOAST', value: resp.erro || 'Não foi possível salvar. Tente de novo.' }); setConfBusy(''); return }
      // Atualiza a lista na hora, sem precisar recarregar a página
      const outras = (state.confirmacoes || []).filter(x => !(x.membro_nome === nome && String(x.data).slice(0, 10) === ds && x.culto === culto))
      dispatch({ type: 'SET', key: 'confirmacoes', value: [...outras, { membro_nome: nome, data: ds, culto, status: vai ? 'confirmado' : 'nao_pode', motivo: vai ? null : (motivo || null), via: 'sistema' }] })
      dispatch({ type: 'TOAST', value: vai ? '✅ Presença confirmada! A liderança já vê.' : '📩 Avisado. A liderança já sabe e vai buscar quem cubra.' })
    } catch { dispatch({ type: 'TOAST', value: 'Erro de conexão. Tente de novo.' }) }
    setConfBusy(''); setMotivoDe(null); setMotivoTxt('')
  }

  // Bloco de confirmação mostrado em cada culto do próximo FDS
  const BlocoConf = ({ data, tipo }) => {
    const culto = tipo === 'sab' ? 'Sábado Manhã' : 'Domingo Noite'
    const c = minhaConf(data, culto)
    const salvando = confBusy === culto
    const abrindoMotivo = motivoDe === culto
    return (
      <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--bd)' }}>
        {c?.status === 'confirmado' ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: 'var(--grn)' }}><Check size={15} /> Você confirmou presença</span>
            <button onClick={() => setMotivoDe(abrindoMotivo ? null : culto)} disabled={salvando} style={linkBtn}>Não vou poder mais</button>
          </div>
        ) : c?.status === 'nao_pode' ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: 'var(--red)' }}><X size={15} /> Você avisou que não vai poder{c.motivo ? ` — ${c.motivo}` : ''}</span>
            <button onClick={() => enviarConf(data, culto, true)} disabled={salvando} style={linkBtn}>Na verdade, vou</button>
          </div>
        ) : (
          <div>
            <div style={{ fontSize: 12, color: 'var(--g)', marginBottom: 7 }}>Você vai poder servir neste dia?</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Btn size="sm" onClick={() => enviarConf(data, culto, true)} disabled={salvando}><Check size={14} /> Confirmar presença</Btn>
              <Btn size="sm" variant="outline" onClick={() => setMotivoDe(abrindoMotivo ? null : culto)} disabled={salvando}>Não vou poder</Btn>
            </div>
          </div>
        )}
        {abrindoMotivo && (
          <div style={{ marginTop: 10 }}>
            <div style={{ fontSize: 12, color: 'var(--g)', marginBottom: 5 }}>Se quiser, conte o motivo (ajuda a liderança) — é opcional:</div>
            <textarea value={motivoTxt} onChange={e => setMotivoTxt(e.target.value)} rows={2} maxLength={300}
              placeholder="Ex.: estarei viajando" style={{ width: '100%', background: 'var(--s2)', border: '1px solid var(--bd)', borderRadius: 8, color: 'var(--w)', fontSize: 13, padding: '8px 10px', boxSizing: 'border-box', fontFamily: 'inherit' }} />
            <div style={{ display: 'flex', gap: 8, marginTop: 7 }}>
              <Btn size="sm" variant="outline" onClick={() => enviarConf(data, culto, false, motivoTxt)} disabled={salvando}>Confirmar que não vou</Btn>
              <Btn size="sm" variant="outline" onClick={() => { setMotivoDe(null); setMotivoTxt('') }} disabled={salvando}>Cancelar</Btn>
            </div>
          </div>
        )}
      </div>
    )
  }

  // Próxima escala de louvor (próximos 3 meses)
  const minhaEscalaLouvor = (() => {
    if (!nome) return []
    const resultado = []
    for (let offset = 0; offset < 3; offset++) {
      const d = new Date(now.getFullYear(), now.getMonth() + offset, 1)
      const ch = `lv-${d.getFullYear()}-${d.getMonth()}`
      const lv = escalasLv?.[ch] || {}
      getCultosOrdenados(d.getMonth(), d.getFullYear(), cultosEspeciais).forEach(c => {
        if (c.data < hoje) return
        const slot = `${c.tipo}-${c.idx}`
        const vocals = []
        for (let n = 1; n <= 6; n++) { const v = lv[`${slot}-v${n}`]; if (v) vocals.push(v) }
        const inst = lv[slot]?.inst || {}
        const estaVocal = vocals.includes(nome)
        // TODOS os instrumentos em que a pessoa está neste culto (pode ser mais de um)
        const meusPapeis = []
        Object.entries(inst).forEach(([papel, v]) => {
          const arr = Array.isArray(v) ? v : (v ? [{nome:v}] : [])
          const entry = arr.find(x => (typeof x === 'string' ? x : x?.nome) === nome)
          if (!entry) return
          const e = typeof entry === 'string' ? { nome: entry } : entry
          // Instrumento dividido = 2+ pessoas com nome preenchido
          const dividido = arr.filter(x => (typeof x === 'string' ? x : x?.nome)).length >= 2
          meusPapeis.push({
            papel,
            // null = toca todos; [] = nenhum; [n...] = os marcados.
            // Fundo de Pregação é vaga única sem músicas — nunca vira "todos"
            nums: papel === 'Fundo de Pregação' ? [] : (e.louvores?.length ? e.louvores : (dividido ? [] : null)),
          })
        })
        if (estaVocal || meusPapeis.length) {
          const cultoNome = cultoNomeDe(c)
          const dataStr = c.data.toISOString().slice(0,10)
          const sl = (setlists||[]).find(s=>s.data===dataStr&&s.culto===cultoNome)
          // Setlist completo do dia, com tom/BPM/links, numerado
          const setlistSongs = (sl?.musicas||[]).map((id,i)=>{
            const m = (musicas||[]).find(x=>x.id===id)
            return m ? { num:i+1, nome:m.nome, tomIg:m.tomIg||m.tom_ig||'', bpm:m.bpm||'', cf:m.cf||m.cifra||'', bateria:m.bateria||'', yt:m.yt||'', letra:m.letra||'' } : null
          }).filter(Boolean)
          // Combina os louvores de todos os instrumentos da pessoa
          const totalMusicas = setlistSongs.length
          let meusNums = [] // [] = nenhum; null = todos
          if (meusPapeis.some(p => p.nums === null)) meusNums = null
          else {
            const uniao = [...new Set(meusPapeis.flatMap(p => p.nums))].sort((a,b)=>a-b)
            // Se marcou todos os louvores do setlist, é "todos"
            meusNums = (totalMusicas && uniao.length >= totalMusicas) ? null : uniao
          }
          const songNames = Array.isArray(meusNums)
            ? meusNums.map(n=>setlistSongs.find(s=>s.num===n)?.nome).filter(Boolean)
            : []
          const vocalSolos = lv[slot]?.vocalSolos || {}
          const meusSolos = estaVocal ? vocalSolos[nome] : null
          let soloNames = []
          if (meusSolos && meusSolos !== 'todos' && Array.isArray(meusSolos) && sl?.musicas?.length) {
            soloNames = meusSolos.map(n=>setlistSongs.find(s=>s.num===n)?.nome).filter(Boolean)
          }
          const partes = []
          if (estaVocal) partes.push('Vocal')
          meusPapeis.forEach(p => partes.push(p.papel))
          resultado.push({
            data: c.data, tipo: c.tipo, cultoLabel: c.esp ? cultoLabelDe(c) : null,
            funcao: (meusPapeis.length ? 'Instrumental — ' : '') + partes.join(' + '),
            ehInst: meusPapeis.length > 0,
            setlistSongs,
            meusNums,
            songNames,
            soloNames,
            soloTodos: meusSolos === 'todos',
          })
        }
      })
    }
    return resultado
  })()

  // Próxima escala de culto (funções dir/voc/mor/por/ord)
  const minhaEscalaCulto = (() => {
    if (!nome) return []
    const resultado = []
    for (let offset = 0; offset < 3; offset++) {
      const d = new Date(now.getFullYear(), now.getMonth() + offset, 1)
      const ch = `${d.getFullYear()}-${d.getMonth()}`
      const esc = escalas[ch] || {}
      getCultosOrdenados(d.getMonth(), d.getFullYear(), cultosEspeciais).forEach(c => {
        if (c.data < hoje) return
        const slot = `${c.tipo}-${c.idx}`
        const s = esc[slot] || {}
        Object.entries(fnLabels).forEach(([k, label]) => {
          if (s[k] === nome) resultado.push({ data: c.data, tipo: c.tipo, cultoLabel: c.esp ? cultoLabelDe(c) : null, funcao: label })
        })
        // Funções livres dos cultos especiais (extras e substituições)
        if (c.esp) {
          let itens = []
          try { const a = typeof c.esp.escala === 'string' ? JSON.parse(c.esp.escala||'[]') : (c.esp.escala||[]); itens = Array.isArray(a)?a:[] } catch { itens = [] }
          itens.forEach(it => {
            if (it.nome === nome && it.funcao) resultado.push({ data: c.data, tipo: c.tipo, cultoLabel: cultoLabelDe(c), funcao: it.funcao })
          })
        }
      })
    }
    return resultado
  })()

  // Escola Bíblica — professor ou auxiliar
  const minhaEscalaEB = (() => {
    if (!nome) return []
    const resultado = []
    for (let offset = 0; offset < 3; offset++) {
      const d = new Date(now.getFullYear(), now.getMonth() + offset, 1)
      const eb = escalasEB?.[`eb-${d.getFullYear()}-${d.getMonth()}`] || {}
      const { sabs } = getSabDom(d.getMonth(), d.getFullYear())
      Object.entries(eb).forEach(([k, v]) => {
        const partes = k.split('-')
        const idx = parseInt(partes.pop())
        const classe = partes.join('-')
        const data = sabs[idx]
        if (!data || data < hoje) return
        if (v?.prof === nome) resultado.push({ data, tipo:'sab', funcao:`EB — Professor (${classe})` })
        if (v?.aux === nome) resultado.push({ data, tipo:'sab', funcao:`EB — Auxiliar (${classe})` })
      })
    }
    return resultado
  })()

  // Pregação
  const minhaEscalaPreg = (() => {
    if (!nome) return []
    const limite = new Date(now.getFullYear(), now.getMonth() + 3, 1)
    return (escalaPreg||[])
      .filter(p => p.pregador === nome && p.data)
      .map(p => ({ data: new Date(p.data+'T00:00:00'), tipo: p.culto==='Sábado Manhã'?'sab':'dom', funcao:'Pregação' }))
      .filter(p => p.data >= hoje && p.data < limite)
  })()

  const minhaEscalaCompleta = [...minhaEscalaCulto, ...minhaEscalaLouvor, ...minhaEscalaEB, ...minhaEscalaPreg]
    .sort((a, b) => a.data - b.data)

  const linkBtn = { background: 'none', border: 'none', color: 'var(--cy)', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'underline', padding: 0 }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div>
      {/* Espelho: o gestor pode ver exatamente como um membro enxerga o painel */}
      {ehGestor && (
        verComoMembro ? (
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:10, flexWrap:'wrap', background:'var(--cdim)', border:'1px solid var(--cy)', borderRadius:10, padding:'10px 14px', marginBottom:16 }}>
            <span style={{ fontSize:12.5, color:'var(--cy)', fontWeight:600 }}>👁 Você está vendo o painel como um <b>membro</b> vê.</span>
            <Btn size="sm" onClick={()=>setVerComoMembro(false)}>Voltar à visão de gestor</Btn>
          </div>
        ) : (
          <div style={{ display:'flex', justifyContent:'flex-end', marginBottom:14 }}>
            <Btn variant="outline" size="sm" onClick={()=>setVerComoMembro(true)}><Eye size={14}/> Ver como membro</Btn>
          </div>
        )
      )}

      {/* Plano B da cópia: a pessoa seleciona e copia na mão */}
      {msgAberta && (
        <div onClick={()=>setMsgAberta(null)} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.6)', zIndex:9998, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div onClick={e=>e.stopPropagation()} style={{ background:'var(--s1)', border:'1px solid var(--bd)', borderRadius:12, padding:16, maxWidth:440, width:'100%' }}>
            <div style={{ fontWeight:700, fontSize:14, color:'var(--w)', marginBottom:8 }}>Segure no texto, toque em "Selecionar tudo" e copie:</div>
            <textarea readOnly value={msgAberta} onFocus={e=>e.target.select()} style={{ width:'100%', height:220, fontSize:13, lineHeight:1.5 }} />
            <div style={{ display:'flex', justifyContent:'flex-end', marginTop:10 }}>
              <Btn variant="outline" size="sm" onClick={()=>setMsgAberta(null)}>Fechar</Btn>
            </div>
          </div>
        </div>
      )}

      {/* ── Louvores do próximo fim de semana — visível para TODOS ── */}
      {temLouvorFDS && (
        <div style={{ background:'var(--s1)', border:'1px solid var(--bd)', borderRadius:12, padding:'14px 16px', marginBottom:18 }}>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:10, flexWrap:'wrap', marginBottom:10 }}>
            <div style={{ display:'flex', alignItems:'center', gap:8, fontWeight:800, fontSize:16, color:'var(--w)', letterSpacing:'-.01em' }}>
              <Music size={17} style={{ color:'var(--cy)' }} /> Louvores do fim de semana
            </div>
            <Btn variant="outline" size="sm" onClick={copiarLouvor}><Copy size={14} /> Copiar para o grupo</Btn>
          </div>
          <div className="grid-2" style={{ gap:12 }}>
            {louvoresFDS.map(c => (
              <div key={c.tipo} style={{ background:'var(--s2)', border:'1px solid var(--bd)', borderRadius:10, overflow:'hidden' }}>
                <div style={{ background:'var(--cdim)', padding:'7px 12px', display:'flex', alignItems:'center', justifyContent:'space-between' }}>
                  <div style={{ display:'flex', alignItems:'center', gap:6, fontWeight:700, fontSize:12, color:'var(--cy)' }}>
                    {c.tipo==='sab'?<Sun size={13}/>:<Moon size={13}/>}{c.rotulo}
                  </div>
                  <div style={{ fontSize:11, color:'var(--cy)', fontWeight:600 }}>{fmtBR(c.data)}</div>
                </div>
                <div style={{ padding:'8px 12px' }}>
                  {c.songs.length === 0
                    ? <div style={{ fontSize:12, color:'var(--g)', fontStyle:'italic', padding:'4px 0' }}>Louvores ainda não escolhidos.</div>
                    : c.songs.map((s, i) => {
                      const chave = `fds-${c.tipo}-${i}`
                      const aberta = letraAberta === chave
                      return (
                        <div key={i}>
                          <div onClick={()=>s.letra && setLetraAberta(aberta?null:chave)} style={{ display:'flex', alignItems:'center', gap:7, padding:'3px 0', fontSize:13, cursor:s.letra?'pointer':'default' }}>
                            <span style={{ color:'var(--g)', fontWeight:700, minWidth:16 }}>{i+1}.</span>
                            <span style={{ color:'var(--w)', flex:1, minWidth:0 }}>
                              {s.nome}{s.tomIg && <span style={{ color:'var(--cy)', fontSize:11 }}> ({s.tomIg})</span>}
                            </span>
                            {s.yt && <a href={s.yt} target="_blank" rel="noopener" title="Assistir no YouTube" onClick={e=>e.stopPropagation()} style={{ textDecoration:'none', fontSize:13 }}>▶️</a>}
                            {s.cf && <a href={s.cf} target="_blank" rel="noopener" title="Cifra" onClick={e=>e.stopPropagation()} style={{ textDecoration:'none', fontSize:12 }}>🎸</a>}
                            {s.letra && <ChevronDown size={14} style={{ color:'var(--cy)', flexShrink:0, transform:aberta?'rotate(180deg)':'none', transition:'transform .15s' }} title="Ver letra" />}
                          </div>
                          {aberta && s.letra && (
                            <pre style={{ fontSize:12, lineHeight:1.8, color:'var(--tx)', whiteSpace:'pre-wrap', maxHeight:240, overflowY:'auto', fontFamily:'inherit', background:'var(--s1)', border:'1px solid var(--bd)', borderRadius:7, padding:'9px 11px', margin:'4px 0 6px' }}>{s.letra}</pre>
                          )}
                        </div>
                      )
                    })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── ADMIN ── */}
      {isAdmin && (
        <>
          {/* ── Gráficos ── */}
          {(() => {
            const META_MEMBROS = 150
            const totalMembros = membros.length
            const pctMembros = Math.min(100, Math.round((totalMembros / META_MEMBROS) * 100))
            const comFuncao = (membros||[]).filter(m => (funcoes||[]).some(f => (f.membros||[]).includes(m.nome))).length
            const semFuncao = totalMembros - comFuncao
            const entradas = entradasMesRef(ultMesComDados)
            const saidas = saidasMesRef(ultMesComDados)
            const maxFin = Math.max(entradas, saidas, 1)

            // Últimos 6 meses financeiro (tesouraria real)
            const mesesFin = Array.from({length:6},(_,i)=>{
              const d = new Date(now.getFullYear(), now.getMonth()-5+i, 1)
              const ym = d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')
              return { label: MESES_A[d.getMonth()], ent: entradasMesRef(ym), sai: saidasMesRef(ym) }
            })
            const maxMes = Math.max(...mesesFin.flatMap(m=>[m.ent,m.sai]), 1)

            const Card = ({title, children}) => (
              <div style={{background:'var(--s1)',border:'1px solid var(--bd)',borderRadius:12,padding:'14px 16px'}}>
                <div style={{fontSize:9,color:'var(--g)',letterSpacing:2,textTransform:'uppercase',marginBottom:12}}>{title}</div>
                {children}
              </div>
            )

            return (
              <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(280px,1fr))',gap:12,marginBottom:20}}>

                {/* Meta de Membros */}
                <Card title="Meta de Membros">
                  <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-end',marginBottom:8}}>
                    <div style={{fontFamily:'var(--font-display)',fontSize:36,color:'var(--cy)',lineHeight:1}}>{totalMembros}</div>
                    <div style={{textAlign:'right'}}>
                      <div style={{fontSize:11,color:'var(--g)'}}>Meta: {META_MEMBROS}</div>
                      <div style={{fontSize:18,fontWeight:700,color:'var(--cy)'}}>{pctMembros}%</div>
                    </div>
                  </div>
                  <div style={{background:'var(--s2)',borderRadius:99,height:10,overflow:'hidden'}}>
                    <div style={{width:`${pctMembros}%`,height:'100%',background:`linear-gradient(90deg, var(--cy), #00e5ff)`,borderRadius:99,transition:'width .5s'}} />
                  </div>
                  <div style={{display:'flex',justifyContent:'space-between',marginTop:6,fontSize:10,color:'var(--g)'}}>
                    <span>0</span><span>{Math.round(META_MEMBROS/2)}</span><span>{META_MEMBROS}</span>
                  </div>
                  <div style={{fontSize:11,color:'var(--g)',marginTop:8}}>Faltam <strong style={{color:'var(--w)'}}>{META_MEMBROS - totalMembros}</strong> para a meta</div>
                </Card>

                {/* Membros com função */}
                <Card title="Envolvimento na Igreja">
                  <div style={{display:'flex',alignItems:'center',gap:16}}>
                    <svg width={90} height={90} viewBox="0 0 36 36">
                      {(() => {
                        const pct = totalMembros > 0 ? comFuncao / totalMembros : 0
                        const r = 15.9, c = 18
                        const circ = 2 * Math.PI * r
                        const dash = pct * circ
                        return <>
                          <circle cx={c} cy={c} r={r} fill="none" stroke="var(--s2)" strokeWidth={3.8} />
                          <circle cx={c} cy={c} r={r} fill="none" stroke="var(--grn)" strokeWidth={3.8}
                            strokeDasharray={`${dash} ${circ}`} strokeLinecap="round"
                            transform={`rotate(-90 ${c} ${c})`} />
                          <text x={c} y={c+1} textAnchor="middle" dominantBaseline="middle" fontSize={7} fontWeight="bold" fill="var(--w)">{Math.round(pct*100)}%</text>
                        </>
                      })()}
                    </svg>
                    <div style={{flex:1}}>
                      <div style={{display:'flex',alignItems:'center',gap:6,marginBottom:6}}>
                        <div style={{width:10,height:10,borderRadius:'50%',background:'var(--grn)',flexShrink:0}} />
                        <span style={{fontSize:12,color:'var(--tx)'}}>Com função</span>
                        <span style={{marginLeft:'auto',fontSize:14,fontWeight:700,color:'var(--grn)'}}>{comFuncao}</span>
                      </div>
                      <div style={{display:'flex',alignItems:'center',gap:6}}>
                        <div style={{width:10,height:10,borderRadius:'50%',background:'var(--s2)',border:'1px solid var(--bd)',flexShrink:0}} />
                        <span style={{fontSize:12,color:'var(--tx)'}}>Sem função</span>
                        <span style={{marginLeft:'auto',fontSize:14,fontWeight:700,color:'var(--g)'}}>{semFuncao}</span>
                      </div>
                    </div>
                  </div>
                </Card>

                {/* Financeiro — último mês com movimento + caixa local */}
                <Card title={`Financeiro — ${rotuloYm(ultMesComDados)}`}>
                  {caixaLocal && (
                    <div style={{marginBottom:12,paddingBottom:12,borderBottom:'1px solid var(--bd)'}}>
                      <div style={{fontSize:9,color:'var(--cy)',letterSpacing:1,textTransform:'uppercase'}}>Caixa local</div>
                      <div style={{fontFamily:'var(--font-display)',fontSize:28,fontWeight:800,color:'var(--cy)',lineHeight:1.1}}>R${caixaLocal.valor.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})}</div>
                      <div style={{fontSize:10,color:'var(--g)'}}>saldo em {rotuloYm(caixaLocal.ref)}</div>
                    </div>
                  )}
                  <div className="grid-2" style={{gap:10,marginBottom:10}}>
                    <div>
                      <div style={{fontSize:9,color:'var(--grn)',letterSpacing:1,textTransform:'uppercase'}}>Entradas</div>
                      <div style={{fontSize:18,fontWeight:700,color:'var(--grn)'}}>R${entradas.toLocaleString('pt-BR',{minimumFractionDigits:0})}</div>
                    </div>
                    <div>
                      <div style={{fontSize:9,color:'var(--red)',letterSpacing:1,textTransform:'uppercase'}}>Saídas</div>
                      <div style={{fontSize:18,fontWeight:700,color:'var(--red)'}}>R${saidas.toLocaleString('pt-BR',{minimumFractionDigits:0})}</div>
                    </div>
                  </div>
                  <div style={{display:'flex',alignItems:'flex-end',gap:4,height:44}}>
                    {[{v:entradas,c:'var(--grn)'},{v:saidas,c:'var(--red)'}].map((b,i)=>(
                      <div key={i} style={{flex:1,display:'flex',flexDirection:'column',alignItems:'center',gap:3}}>
                        <div style={{width:'100%',background:b.c,borderRadius:'4px 4px 0 0',height:`${Math.max(4,(b.v/maxFin)*40)}px`,opacity:.85}} />
                        <div style={{fontSize:8,color:'var(--g)'}}>{i===0?'Ent':'Saí'}</div>
                      </div>
                    ))}
                  </div>
                  <div style={{marginTop:8,fontSize:11,color:saldo>=0?'var(--grn)':'var(--red)',fontWeight:600}}>
                    Saldo do mês: R${Math.abs(saldo).toLocaleString('pt-BR')} {saldo>=0?'positivo':'negativo'}
                  </div>
                </Card>

                {/* Histórico financeiro 6 meses */}
                <Card title="Histórico Financeiro (6 meses)">
                  <div style={{display:'flex',alignItems:'flex-end',gap:3,height:70,marginBottom:6}}>
                    {mesesFin.map((m,i)=>(
                      <div key={i} style={{flex:1,display:'flex',flexDirection:'column',alignItems:'center',gap:2}}>
                        <div style={{width:'100%',display:'flex',flexDirection:'column',justifyContent:'flex-end',height:60,gap:1}}>
                          <div style={{background:'var(--grn)',borderRadius:'3px 3px 0 0',height:`${Math.max(2,(m.ent/maxMes)*55)}px`,opacity:.8}} />
                          <div style={{background:'var(--red)',borderRadius:'3px 3px 0 0',height:`${Math.max(2,(m.sai/maxMes)*55)}px`,opacity:.8}} />
                        </div>
                        <div style={{fontSize:8,color:'var(--g)',textAlign:'center'}}>{m.label}</div>
                      </div>
                    ))}
                  </div>
                  <div style={{display:'flex',gap:10,fontSize:9,color:'var(--g)'}}>
                    <span><span style={{color:'var(--grn)'}}>■</span> Entradas</span>
                    <span><span style={{color:'var(--red)'}}>■</span> Saídas</span>
                  </div>
                </Card>

              </div>
            )
          })()}

          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(150px,1fr))', gap:11, marginBottom:18 }}>
            <StatCard label="Membros" value={membros.length} />
            <StatCard label="Músicas" value={musicas.length} />
            <StatCard label={`Saldo ${MESES_A[now.getMonth()]}`} value={'R$'+Math.round(saldo)} color={saldo>=0?'var(--grn)':'var(--red)'} />
          </div>
          <div style={{ fontWeight:800, fontSize:19, color:'var(--w)', letterSpacing:'-.01em', marginBottom:12 }}>Próximo fim de semana</div>
          <div className="grid-2" style={{ gap:14, marginBottom:18 }}>
            <EscPrevAdmin esc={eSab} lvData={lvSab} data={sab} tipo="sab" preg={pregSab} />
            <EscPrevAdmin esc={eDom} lvData={lvDom} data={dom} tipo="dom" preg={pregDom} />
          </div>

          {/* Você (pastor/secretária) também serve? Então confirme sua presença */}
          {(() => {
            const dias = [
              { data: sab, tipo: 'sab', part: partSab, preg: pregSab },
              { data: dom, tipo: 'dom', part: partDom, preg: pregDom },
            ].filter(d => d.part.length > 0 || d.preg?.pregador === nome)
            if (!dias.length) return null
            return (
              <div style={{ marginBottom:18 }}>
                <div style={{ fontWeight:800, fontSize:17, color:'var(--w)', letterSpacing:'-.01em', marginBottom:10 }}>Você também serve neste fim de semana</div>
                <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
                  {dias.map(({ data, tipo, part, preg }) => (
                    <div key={tipo} style={{ background:'var(--s1)', border:'1px solid var(--cy)', borderRadius:10, overflow:'hidden' }}>
                      <div style={{ background:'var(--cdim)', padding:'8px 14px', display:'flex', alignItems:'center', justifyContent:'space-between' }}>
                        <div style={{ display:'flex', alignItems:'center', gap:6, fontWeight:700, fontSize:12, color:'var(--cy)' }}>{tipo==='sab'?<Sun size={14}/>:<Moon size={14}/>}{tipo==='sab'?'Sábado':'Domingo'}</div>
                        <div style={{ fontSize:11, color:'var(--cy)', fontWeight:600 }}>{fmtBR(data)}</div>
                      </div>
                      <div style={{ padding:'10px 14px' }}>
                        {preg?.pregador === nome && (
                          <div style={{ display:'flex', alignItems:'center', gap:10, padding:'5px 0', borderBottom: part.length ? '1px solid var(--bd)' : 'none' }}>
                            <Check size={16} style={{ color:'var(--grn)', flexShrink:0 }} />
                            <span style={{ fontSize:14, fontWeight:700, color:'var(--cy)' }}>Pregação</span>
                          </div>
                        )}
                        {part.map((item, i) => (
                          <div key={i} style={{ display:'flex', alignItems:'center', gap:10, padding:'5px 0', borderBottom: i < part.length-1 ? '1px solid var(--bd)' : 'none' }}>
                            <Check size={16} style={{ color:'var(--grn)', flexShrink:0 }} />
                            <span style={{ fontSize:14, fontWeight:700, color:'var(--cy)' }}>{item.label}</span>
                          </div>
                        ))}
                        <BlocoConf data={data} tipo={tipo} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )
          })()}
        </>
      )}

      {/* ── MEMBRO ── */}
      {!isAdmin && (
        <>
          {/* Saudação */}
          <div style={{ background:'var(--s1)', border:'1px solid var(--bd)', borderRadius:12, padding:'16px 18px', marginBottom:18 }}>
            <div style={{ fontSize:11, color:'var(--g)', marginBottom:4 }}>Bem-vindo(a) de volta 👋</div>
            <div style={{ fontWeight:800, fontSize:20, color:'var(--w)', letterSpacing:'-.01em' }}>
              {user?.nome_exibicao || nome.split(' ')[0] || 'Membro'}
            </div>
            {minhasFuncoes.length > 0 && (
              <div style={{ display:'flex', flexWrap:'wrap', gap:5, marginTop:8 }}>
                {minhasFuncoes.map(f => (
                  <span key={f.id} style={{ fontSize:10, color:'var(--cy)', background:'var(--cdim)', padding:'3px 9px', borderRadius:5, border:'1px solid var(--cgl)' }}>{f.nome}</span>
                ))}
              </div>
            )}
          </div>

          {/* Minha participação no próximo FDS */}
          <div style={{ fontWeight:800, fontSize:17, color:'var(--w)', letterSpacing:'-.01em', marginBottom:10 }}>Próximo fim de semana</div>
          {!temFDSMembro
            ? <div style={{ background:'var(--s1)', border:'1px solid var(--bd)', borderRadius:10, padding:'14px 16px', color:'var(--g)', fontSize:13, marginBottom:18 }}>
                Você não está escalado(a) neste final de semana.
              </div>
            : (
              <div style={{ display:'flex', flexDirection:'column', gap:10, marginBottom:18 }}>
                {[{data:sab, tipo:'sab', part:itensSab}, {data:dom, tipo:'dom', part:itensDom}].map(({data, tipo, part}) => {
                  if (!part.length) return null
                  return (
                    <div key={tipo} style={{ background:'var(--s1)', border:'1px solid var(--cy)', borderRadius:10, overflow:'hidden' }}>
                      <div style={{ background:'var(--cdim)', padding:'8px 14px', display:'flex', alignItems:'center', justifyContent:'space-between' }}>
                        <div style={{ display:'flex', alignItems:'center', gap:6, fontWeight:700, fontSize:12, letterSpacing:'-.01em', color:'var(--cy)' }}>{tipo==='sab'?<Sun size={14}/>:<Moon size={14}/>}{tipo==='sab'?'Sábado':'Domingo'}</div>
                        <div style={{ fontSize:11, color:'var(--cy)', fontWeight:600 }}>{fmtBR(data)}</div>
                      </div>
                      <div style={{ padding:'10px 14px' }}>
                        {part.map((item, i) => (
                          <div key={i} style={{ display:'flex', alignItems:'center', gap:10, padding:'5px 0', borderBottom: i < part.length-1 ? '1px solid var(--bd)' : 'none' }}>
                            <Check size={16} style={{ color:'var(--grn)', flexShrink:0 }} />
                            <span style={{ fontSize:14, fontWeight:700, color:'var(--cy)' }}>{item.label}</span>
                          </div>
                        ))}
                        <BlocoConf data={data} tipo={tipo} />
                      </div>
                    </div>
                  )
                })}
              </div>
            )
          }

          {/* Minha escala completa */}
          {minhaEscalaCompleta.length > 0 && (
            <div style={{ marginBottom:18 }}>
              <div style={{ fontWeight:800, fontSize:17, color:'var(--w)', letterSpacing:'-.01em', marginBottom:10 }}>Minha escala</div>
              <div style={{ background:'var(--s1)', border:'1px solid var(--bd)', borderRadius:10, overflow:'hidden' }}>
                {minhaEscalaCompleta.map((item, i) => (
                  <div key={i} style={{ display:'flex', alignItems:'center', gap:12, padding:'10px 14px', borderBottom: i < minhaEscalaCompleta.length-1 ? '1px solid var(--bd)' : 'none' }}>
                    <div style={{ background:'var(--cdim)', border:'1px solid var(--cgl)', borderRadius:7, padding:'5px 9px', textAlign:'center', flexShrink:0, minWidth:44 }}>
                      <div style={{ fontFamily:'var(--font-display)', fontSize:18, color:'var(--cy)', lineHeight:1 }}>{item.data.getDate()}</div>
                      <div style={{ fontSize:8, color:'var(--cy)', letterSpacing:1, textTransform:'uppercase' }}>{MESES_A[item.data.getMonth()]}</div>
                    </div>
                    <div style={{ flex:1 }}>
                      <div style={{ fontSize:12, color:item.cultoLabel?'var(--yel)':'var(--g)' }}>{item.cultoLabel ? '⭐ '+item.cultoLabel : (item.tipo==='sab'?'Sábado Manhã':'Domingo Noite')}</div>
                      <div style={{ fontSize:14, fontWeight:700, color:'var(--w)', marginTop:2 }}>{item.funcao}</div>
                      {item.ehInst && item.meusNums === null && <div style={{fontSize:11,color:'var(--cy)',marginTop:2}}>Você toca todos os louvores</div>}
                      {item.songNames?.length > 0 && <div style={{fontSize:11,color:'var(--cy)',marginTop:2}}>Suas músicas: {item.songNames.join(', ')}</div>}
                      {item.soloTodos && <div style={{fontSize:11,color:'var(--cy)',marginTop:2}}>Solo em todos os louvores</div>}
                      {item.soloNames?.length > 0 && <div style={{fontSize:11,color:'var(--cy)',marginTop:2}}>Solo: {item.soloNames.join(', ')}</div>}
                      {/* Setlist do dia — o músico vê O QUE vai tocar, com tom, BPM e links */}
                      {item.setlistSongs?.length > 0 && (
                        <div style={{marginTop:6,background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:8,padding:'7px 10px'}}>
                          <div style={{fontSize:10,color:'var(--g)',fontWeight:700,marginBottom:4}}>Músicas do dia</div>
                          {item.setlistSongs.map(s => {
                            const minha = item.ehInst && (item.meusNums === null || item.meusNums.includes(s.num))
                            const info = [s.tomIg?`Tom ${s.tomIg}`:null, s.bpm?`${s.bpm} BPM`:null].filter(Boolean).join(' · ')
                            const chave = `${i}-${s.num}`
                            const aberta = letraAberta === chave
                            return (
                              <div key={s.num}>
                                <div onClick={()=>s.letra && setLetraAberta(aberta?null:chave)} style={{display:'flex',alignItems:'center',gap:6,padding:'2px 0',fontSize:12,cursor:s.letra?'pointer':'default'}}>
                                  <span style={{color:minha?'var(--cy)':'var(--g)',fontWeight:700,minWidth:16}}>{s.num}.</span>
                                  <span style={{color:minha?'var(--w)':'var(--tx)',fontWeight:minha?700:400,flex:1,minWidth:0}}>
                                    {s.nome}{info && <span style={{color:'var(--cy)',fontWeight:400,fontSize:11}}> ({info})</span>}
                                  </span>
                                  {s.yt && <a href={s.yt} target="_blank" rel="noopener" title="Ouvir" onClick={e=>e.stopPropagation()} style={{textDecoration:'none',fontSize:11}}>▶</a>}
                                  {s.cf && <a href={s.cf} target="_blank" rel="noopener" title="Cifra" onClick={e=>e.stopPropagation()} style={{textDecoration:'none',fontSize:11}}>🎸</a>}
                                  {s.bateria && <a href={s.bateria} target="_blank" rel="noopener" title="Bateria" onClick={e=>e.stopPropagation()} style={{textDecoration:'none',fontSize:11}}>🥁</a>}
                                  {s.letra && <ChevronDown size={14} style={{color:'var(--cy)',flexShrink:0,transform:aberta?'rotate(180deg)':'none',transition:'transform .15s'}} title="Ver letra" />}
                                </div>
                                {aberta && s.letra && (
                                  <pre style={{fontSize:12,lineHeight:1.8,color:'var(--tx)',whiteSpace:'pre-wrap',maxHeight:240,overflowY:'auto',fontFamily:'inherit',background:'var(--s1)',border:'1px solid var(--bd)',borderRadius:7,padding:'9px 11px',margin:'4px 0 6px'}}>{s.letra}</pre>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      )}
                      {(!item.setlistSongs || item.setlistSongs.length === 0) && item.funcao?.startsWith('Instrumental') && (
                        <div style={{fontSize:10,color:'var(--g)',marginTop:3,fontStyle:'italic'}}>Setlist do dia ainda não montado</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Sem escala */}
          {minhaEscalaCompleta.length === 0 && (
            <div style={{ background:'var(--s1)', border:'1px solid var(--bd)', borderRadius:10, padding:'14px 16px', color:'var(--g)', fontSize:12, marginBottom:18 }}>
              Nenhuma escala encontrada nos próximos meses.
            </div>
          )}
        </>
      )}

      {/* Liderança (todos veem) */}
      {lideranca && lideranca.length > 0 && (
        <div style={{ marginBottom:18 }}>
          {/* fechado por padrão: são muitas pessoas e ocupava a tela toda */}
          <div onClick={() => setVerLideranca(v => !v)}
            style={{ display:'flex', alignItems:'center', gap:8, cursor:'pointer', marginBottom: verLideranca ? 10 : 0,
              background:'var(--s1)', border:'1px solid var(--bd)', borderRadius:10, padding:'12px 15px' }}>
            <ChevronDown size={16} style={{ color:'var(--g)', flexShrink:0, transform: verLideranca ? 'none' : 'rotate(-90deg)', transition:'transform .15s' }} />
            <div style={{ fontWeight:800, fontSize:15, color:'var(--w)', letterSpacing:'-.01em', flex:1 }}>Liderança</div>
            <div style={{ fontSize:11, color:'var(--g)' }}>{lideranca.length} {lideranca.length === 1 ? 'pessoa' : 'pessoas'}</div>
          </div>
          {verLideranca && lideranca.map(l => (
            <div key={l.id} style={{ background:'var(--s1)', border:'1px solid var(--bd)', borderRadius:10, padding:'12px 15px', display:'flex', alignItems:'center', gap:12, marginBottom:8 }}>
              <div style={{ width:36, height:36, borderRadius:'50%', background:'var(--cdim)', border:'2px solid var(--cy)', display:'flex', alignItems:'center', justifyContent:'center', fontFamily:'var(--font-display)', fontSize:14, color:'var(--cy)', flexShrink:0 }}>{l.nome?.[0]||'?'}</div>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ fontSize:9, letterSpacing:2, textTransform:'uppercase', display:'flex', flexWrap:'wrap', gap:5, alignItems:'center' }}>
                  {l.investidura && <span style={{ color:'var(--yel)' }}>{l.investidura}</span>}
                  {cargosArray(l.cargo).filter(c => c !== l.investidura).map(c => <span key={c} style={{ color:'var(--g)' }}>{c}</span>)}
                  {l.ministerio && <span style={{ color:'var(--cy)' }}>Líder · {l.ministerio}</span>}
                </div>
                <div style={{ fontSize:13, fontWeight:700, color:'var(--w)', marginTop:1 }}>{l.nome}</div>
              </div>
              {(l.tel || (membros||[]).find(m=>m.nome===l.membro_nome)?.tel) && (
                <a href={waLink(l.tel || (membros||[]).find(m=>m.nome===l.membro_nome)?.tel, `Olá ${l.nome}!`)} target="_blank" rel="noopener"
                  style={{ display:'inline-flex', alignItems:'center', gap:5, padding:'5px 11px', background:'rgba(34,197,94,.12)', border:'1px solid rgba(34,197,94,.3)', borderRadius:6, color:'var(--grn)', textDecoration:'none', fontSize:11, fontWeight:600, flexShrink:0 }}>
                  <MessageCircle size={14}/> WhatsApp
                </a>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Agenda (todos veem) */}
      {proxAgenda.length > 0 && (
        <div>
          <div style={{ fontWeight:800, fontSize:17, color:'var(--w)', letterSpacing:'-.01em', marginBottom:10 }}>Próximos eventos</div>
          {proxAgenda.map(ev => {
            const d = new Date(ev.data+'T00:00:00')
            const local = ev.tipo === 'Igreja Local'
            const regional = ev.tipo === 'Evento Regional'
            const dateColor = local ? '#f97316' : 'var(--cy)'
            const dateBg = local ? 'rgba(249,115,22,.1)' : 'var(--cdim)'
            const dateBorder = local ? '1px solid rgba(249,115,22,.35)' : '1px solid var(--cgl)'
            const tipoColor = local ? '#f97316' : regional ? 'var(--g)' : 'var(--g)'
            return (
              <div key={ev.id} style={{ display:'flex', alignItems:'flex-start', gap:12, padding:'11px 0', borderBottom:'1px solid var(--bd)' }}>
                <div style={{ background:dateBg, border:dateBorder, borderRadius:8, padding:'5px 9px', textAlign:'center', flexShrink:0, minWidth:46 }}>
                  <div style={{ fontFamily:'var(--font-display)', fontSize:20, color:dateColor, lineHeight:1 }}>{d.getDate()}</div>
                  <div style={{ fontSize:8, color:dateColor, letterSpacing:2, textTransform:'uppercase' }}>{MESES_A[d.getMonth()]}</div>
                </div>
                <div style={{ flex:1 }}>
                  <div style={{ fontSize:13, fontWeight:600, color:'var(--w)' }}>{ev.titulo}</div>
                  <div style={{ fontSize:11, color:tipoColor, marginTop:2, fontWeight: local ? 600 : 400 }}>
                    {local ? '🏠 Igreja Local' : regional ? '🌐 Evento Regional' : ev.tipo}{ev.hora?' · '+ev.hora:''}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
