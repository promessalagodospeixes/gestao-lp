import { useMemo, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { dbInsert, dbUpdate, dbUpsert, dbDelete, getToken } from '../lib/supabase.js'
import { Card, CardHeader, CardBody, Btn, Tag, Modal, FG, Empty, centralizarNaFileira } from '../components/UI.jsx'
import { isAdmin, getCultosOrdenados, cultoNomeDe, cultoLabelDe, getSabDom, MESES } from '../lib/utils.js'
import { CalendarDays, UserPlus, Check, Search, GraduationCap, ClipboardCheck, Church, ChevronLeft, ChevronRight } from 'lucide-react'

const CLASSES = ['Nave', 'Crianças', 'Adolescentes', 'Juniores', 'Jovens']
const HAS_AUX = ['Nave', 'Crianças']
// 'YYYY-MM-DD' local de um objeto Date
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

// cor estável a partir do nome (avatar)
const CORES = ['#2bb8b0', '#4b8ad6', '#c98a2b', '#8a6bd6', '#39a06b', '#d06a6a']
const corDe = (s) => CORES[[...String(s || '')].reduce((a, c) => a + c.charCodeAt(0), 0) % CORES.length]
const iniciais = (nome) => {
  const p = String(nome || '').trim().split(/\s+/)
  return ((p[0]?.[0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase()
}
const primeiroNome = (n) => String(n || '').trim().split(/\s+/).slice(0, 2).join(' ')

// sábado de hoje ou o anterior
function sabadoRef() {
  const d = new Date()
  d.setDate(d.getDate() - ((d.getDay() + 1) % 7)) // volta até sábado (6)
  return d.toISOString().slice(0, 10)
}
const mesmoId = (a, b) => String(a) === String(b)

export default function Chamada({ soEB = false }) {
  const { state, dispatch } = useStore()
  const { user, membros, matriculas, presencaEB, ebLicoes, ebAulas, escalasEB, ocorrencias } = state
  const admin = isAdmin(user)

  const [modo, setModo] = useState('eb')  // eb | culto | matricula
  const [classe, setClasse] = useState('Nave')
  const [data, setData] = useState(sabadoRef())
  const [busca, setBusca] = useState('')
  const [addVis, setAddVis] = useState(false)
  const [salvando, setSalvando] = useState(false)

  const ativos = useMemo(() => (membros || []).filter(m => m.ativo !== false), [membros])
  const porId = useMemo(() => Object.fromEntries(ativos.map(m => [String(m.id), m])), [ativos])

  // matriculados da classe selecionada
  const matDaClasse = useMemo(
    () => (matriculas || []).filter(mt => mt.ativo !== false && mt.classe === classe),
    [matriculas, classe]
  )

  // presença já registrada nessa data+classe
  const presDia = useMemo(
    () => (presencaEB || []).filter(p => p.data === data && p.classe === classe),
    [presencaEB, data, classe]
  )
  const presPorMembro = useMemo(() => {
    const o = {}
    presDia.forEach(p => { o[String(p.membro_id)] = p })
    return o
  }, [presDia])

  // aula agendada para esse sábado + classe (liga a chamada à lição)
  const aulaHoje = useMemo(() => {
    const ids = (ebLicoes || []).filter(l => !l.classe || l.classe === classe).map(l => l.id)
    const cand = (ebAulas || []).filter(a => !a.cafe && a.data && String(a.data).slice(0, 10) === data && (!a.licao_id || ids.includes(a.licao_id)))
    return cand[0] || null
  }, [ebAulas, ebLicoes, data, classe])
  const licaoHoje = useMemo(
    () => aulaHoje ? (ebLicoes || []).find(l => l.id === aulaHoje.licao_id) : null,
    [aulaHoje, ebLicoes]
  )
  const [aulaDada, setAulaDada] = useState(true)

  // Escalados (professor/auxiliar) deste sábado+classe — confirmação feita AQUI (não na escala)
  const [ay, am] = data.split('-').map(Number)   // ano, mês (1–12)
  const mes0 = am - 1
  const sabIdx = useMemo(() => getSabDom(mes0, ay).sabs.findIndex(d => ymd(d) === data), [mes0, ay, data])
  const escDia = (escalasEB?.[`eb-${ay}-${mes0}`]?.[`${classe}-${sabIdx}`]) || {}
  const escalados = useMemo(() => {
    const b = []
    if (escDia.prof) b.push({ papel: 'Professor', nome: escDia.prof })
    if (HAS_AUX.includes(classe) && escDia.aux) b.push({ papel: 'Auxiliar', nome: escDia.aux })
    return b
  }, [escDia.prof, escDia.aux, classe])
  const temEscala = escalados.length > 0
  const [confItens, setConfItens] = useState([])
  const setConf = (i, patch) => setConfItens(arr => arr.map((x, idx) => idx === i ? { ...x, ...patch } : x))
  // "Teve aula?" derivado: alguém deu, ou alguém faltou mas teve substituto
  const aulaDadaCalc = temEscala
    ? (confItens.some(it => it.situacao === 'foi') || confItens.some(it => it.situacao === 'faltou' && String(it.substituto || '').trim()))
    : aulaDada

  // lista da chamada = matriculados + visitantes já lançados nesse dia
  const lista = useMemo(() => {
    const ids = new Set(matDaClasse.map(mt => String(mt.membro_id)))
    const base = matDaClasse.map(mt => porId[String(mt.membro_id)]).filter(Boolean)
    const visitantes = presDia
      .filter(p => p.visitante && !ids.has(String(p.membro_id)))
      .map(p => porId[String(p.membro_id)] || { id: p.membro_id, nome: p.nome })
    return [...base, ...visitantes]
      .filter(m => !busca || String(m.nome).toLowerCase().includes(busca.toLowerCase()))
      .sort((a, b) => String(a.nome).localeCompare(String(b.nome)))
  }, [matDaClasse, presDia, porId, busca])

  // estado local de presença: default presente, salvo o que já veio do banco
  const [marca, setMarca] = useState({})   // { membroId: {presente, motivo, visitante} }
  const chaveDia = `${data}|${classe}`
  const [diaCarregado, setDiaCarregado] = useState('')
  if (diaCarregado !== chaveDia) {
    // (re)inicializa quando muda data/classe
    const init = {}
    lista.forEach(m => {
      const reg = presPorMembro[String(m.id)]
      init[String(m.id)] = reg
        ? { presente: reg.presente, motivo: reg.motivo || '', visitante: !!reg.visitante }
        : { presente: true, motivo: '', visitante: false }
    })
    setMarca(init)
    setAulaDada(aulaHoje ? aulaHoje.confirmada !== false : true)
    // inicializa a confirmação do professor a partir da escala + ocorrências já salvas
    const ocDia = (ocorrencias || []).filter(o => o.ano === ay && o.mes === am && o.slot === String(sabIdx) && o.tipo === 'eb' && o.funcao === classe)
    setConfItens(escalados.map(b => {
      const r = ocDia.find(x => x.nome_original === b.nome)
      return { ...b, situacao: r ? (r.situacao || 'faltou') : 'foi', substituto: r?.substituto || '', motivo: r?.motivo || '' }
    }))
    setDiaCarregado(chaveDia)
  }

  const getM = (id) => marca[String(id)] || { presente: true, motivo: '', visitante: false }
  const toggle = (id) => setMarca(s => ({ ...s, [String(id)]: { ...getM(id), presente: !getM(id).presente } }))
  const setMotivo = (id, v) => setMarca(s => ({ ...s, [String(id)]: { ...getM(id), motivo: v } }))

  const presentes = lista.filter(m => getM(m.id).presente).length
  const faltas = lista.length - presentes
  const nVis = lista.filter(m => getM(m.id).visitante).length

  const salvarChamada = async () => {
    if (!lista.length) { dispatch({ type: 'TOAST', value: '⚠ Ninguém matriculado nessa classe ainda.' }); return }
    setSalvando(true)
    try {
      for (const m of lista) {
        const e = getM(m.id)
        await dbUpsert('presenca_eb', {
          data, classe, membro_id: m.id, nome: m.nome,
          presente: e.presente, motivo: e.presente ? null : (e.motivo || null),
          visitante: !!e.visitante, aula_id: aulaHoje?.id || null, registrado_por: user?.nome || null,
        }, 'data,classe,membro_id')
      }
      // confirmação da lição: trava a aula (ou libera se não foi dada)
      if (aulaHoje) {
        await dbUpdate('eb_aulas', aulaHoje.id, { confirmada: aulaDadaCalc, confirmada_em: aulaDadaCalc ? new Date().toISOString() : null })
        dispatch({ type: 'SET', key: 'ebAulas', value: (ebAulas || []).map(a => a.id === aulaHoje.id ? { ...a, confirmada: aulaDadaCalc } : a) })
      }
      // confirmação do professor/auxiliar (unificada com a escala) → grava em ocorrencias
      if (temEscala && sabIdx >= 0) {
        const existentes = (ocorrencias || []).filter(o => o.ano === ay && o.mes === am && o.slot === String(sabIdx) && o.tipo === 'eb' && o.funcao === classe)
        await Promise.all(existentes.map(o => dbDelete('ocorrencias', o.id, null, { semAudit: !(o.nome_original || o.substituto || o.motivo) })))
        const problemas = confItens.filter(it => it.situacao !== 'foi')
        const novosOc = []
        if (!problemas.length) {
          const row = { ano: ay, mes: am, slot: String(sabIdx), tipo: 'eb', funcao: classe, nome_original: null, substituto: null, motivo: null, situacao: null, aula_dada: true }
          const novo = await dbInsert('ocorrencias', row, null, { semAudit: true }); novosOc.push(novo || { id: Date.now(), ...row })
        } else {
          for (const it of problemas) {
            const row = { ano: ay, mes: am, slot: String(sabIdx), tipo: 'eb', funcao: classe, nome_original: it.nome || null, substituto: it.substituto || null, motivo: it.motivo || null, situacao: it.situacao, aula_dada: aulaDadaCalc }
            const novo = await dbInsert('ocorrencias', row); novosOc.push(novo || { id: Date.now() + Math.random(), ...row })
          }
        }
        const restoOc = (ocorrencias || []).filter(o => !(o.ano === ay && o.mes === am && o.slot === String(sabIdx) && o.tipo === 'eb' && o.funcao === classe))
        dispatch({ type: 'SET', key: 'ocorrencias', value: [...restoOc, ...novosOc] })
      }
      // atualiza o estado em memória (remove os antigos desse dia+classe e põe os novos)
      const novos = lista.map(m => {
        const e = getM(m.id)
        return { data, classe, membro_id: m.id, nome: m.nome, presente: e.presente, motivo: e.presente ? null : e.motivo, visitante: !!e.visitante }
      })
      const resto = (presencaEB || []).filter(p => !(p.data === data && p.classe === classe))
      dispatch({ type: 'SET', key: 'presencaEB', value: [...resto, ...novos] })
      dispatch({ type: 'TOAST', value: `✅ Chamada salva — ${presentes} presente(s), ${faltas} falta(s).` })
    } catch {
      dispatch({ type: 'TOAST', value: '⚠ Erro ao salvar a chamada.' })
    }
    setSalvando(false)
  }

  // ---- adicionar visitante (vira Convidado) ----
  const [visNome, setVisNome] = useState('')
  const [visNasc, setVisNasc] = useState('')
  const salvarVisitante = async () => {
    const nome = visNome.trim().toUpperCase()
    if (!nome) { dispatch({ type: 'TOAST', value: '⚠ Nome do visitante.' }); return }
    const novo = await dbInsert('membros', { nome, nascimento: visNasc || null, situacao: 'Convidado', ativo: true })
    const reg = novo || { id: Date.now(), nome }
    dispatch({ type: 'SET', key: 'membros', value: [...membros, { ...reg, nome, situacao: 'Convidado', ativo: true }] })
    // marca presente visitante no dia
    setMarca(s => ({ ...s, [String(reg.id)]: { presente: true, motivo: '', visitante: true } }))
    // insere já a presença (pra aparecer na lista mesmo antes de salvar tudo)
    dispatch({ type: 'SET', key: 'presencaEB', value: [...(presencaEB || []), { data, classe, membro_id: reg.id, nome, presente: true, visitante: true }] })
    setDiaCarregado('') // força recomputar a lista
    setVisNome(''); setVisNasc(''); setAddVis(false)
    dispatch({ type: 'TOAST', value: `✅ ${primeiroNome(nome)} entrou como convidado.` })
  }

  const dataBonita = (() => { const [a, m, d] = data.split('-'); return `${d}/${m}/${a}` })()

  return (
    <div style={{ maxWidth: 680, margin: '0 auto' }}>
      {/* seletor de modo */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <ModoBtn on={modo === 'eb'} onClick={() => setModo('eb')} icon={<ClipboardCheck size={16} />}>Escola Bíblica</ModoBtn>
        {!soEB && <ModoBtn on={modo === 'culto'} onClick={() => setModo('culto')} icon={<Church size={16} />}>Culto</ModoBtn>}
        {admin && <ModoBtn on={modo === 'matricula'} onClick={() => setModo('matricula')} icon={<GraduationCap size={16} />}>Matrícula</ModoBtn>}
      </div>

      {/* classe (só EB e matrícula usam classe) */}
      {modo !== 'culto' && (
        <div className="h-scroll" style={{ display: 'flex', gap: 7, overflowX: 'auto', paddingBottom: 6, marginBottom: 12 }}>
          {CLASSES.map(c => (
            <button key={c} onClick={() => setClasse(c)} style={pill(classe === c)}>{c}</button>
          ))}
        </div>
      )}

      {modo === 'eb' && (
        <>
          {/* data + resumo */}
          <Card style={{ borderRadius: 18 }}>
            <CardBody style={{ padding: 14 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, color: 'var(--gl)' }}>
                <CalendarDays size={18} style={{ color: 'var(--cy)' }} />
                <span>Sábado da aula</span>
                <input type="date" value={data} onChange={e => { setData(e.target.value); setDiaCarregado('') }}
                  style={{ marginLeft: 'auto', background: 'var(--s2)', border: '1px solid var(--bd)', borderRadius: 10, color: 'var(--w)', padding: '7px 10px', fontSize: 13 }} />
              </label>
              <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                <Stat n={presentes} label="Presentes" cor="var(--grn)" />
                <Stat n={faltas} label="Faltas" cor="var(--red)" />
                <Stat n={nVis} label="Visitantes" cor="var(--cy)" />
              </div>
            </CardBody>
          </Card>

          {(aulaHoje || temEscala) && (
            <Card style={{ borderRadius: 18, marginTop: 10 }}>
              <CardBody style={{ padding: 14 }}>
                {aulaHoje && (
                  <div style={{ marginBottom: temEscala ? 14 : 0 }}>
                    <div style={{ fontSize: 10, color: 'var(--g)', textTransform: 'uppercase', letterSpacing: '.5px', fontWeight: 700 }}>Aula de hoje{licaoHoje ? ` · ${licaoHoje.nome}` : ''}</div>
                    <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--w)', marginTop: 4 }}>{aulaHoje.titulo}</div>
                    {aulaHoje.referencia && <div style={{ fontSize: 12, color: 'var(--gl)', marginTop: 1 }}>{aulaHoje.referencia}</div>}
                  </div>
                )}

                {temEscala ? (
                  <>
                    <div style={{ fontSize: 11, color: 'var(--g)', textTransform: 'uppercase', letterSpacing: '.5px', fontWeight: 700, marginBottom: 8 }}>Quem deu a aula</div>
                    {confItens.map((it, i) => (
                      <div key={it.nome} style={{ marginBottom: 10 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 13.5, color: 'var(--w)', fontWeight: 600, flex: 1, minWidth: 120 }}>{it.papel}: {it.nome}</span>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button onClick={() => setConf(i, { situacao: 'foi' })} style={segBtn(it.situacao === 'foi', 'var(--grn)')}>Deu aula</button>
                            <button onClick={() => setConf(i, { situacao: 'faltou' })} style={segBtn(it.situacao === 'faltou', 'var(--red)')}>Faltou</button>
                          </div>
                        </div>
                        {it.situacao === 'faltou' && (
                          <input value={it.substituto} onChange={e => setConf(i, { substituto: e.target.value })} placeholder="quem substituiu? (opcional)"
                            style={{ marginTop: 6, width: '100%', background: 'var(--s2)', border: '1px solid var(--bd)', borderRadius: 10, color: 'var(--w)', padding: '7px 10px', fontSize: 12.5 }} />
                        )}
                      </div>
                    ))}
                    <div style={{ fontSize: 11.5, color: aulaDadaCalc ? 'var(--grn)' : 'var(--yel)', marginTop: 2, fontWeight: 600 }}>
                      {aulaDadaCalc ? '✓ Teve aula — ao salvar fica confirmada.' : '🚫 Ninguém deu a aula — a lição volta para a fila.'}
                    </div>
                  </>
                ) : aulaHoje && (
                  <>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 9, marginTop: 12, cursor: 'pointer', fontSize: 13.5, color: 'var(--w)', fontWeight: 600 }}>
                      <input type="checkbox" checked={aulaDada} onChange={e => setAulaDada(e.target.checked)} style={{ width: 18, height: 18, accentColor: 'var(--cy)' }} />
                      Esta aula foi dada hoje
                    </label>
                    <div style={{ fontSize: 11, color: aulaDada ? 'var(--grn)' : 'var(--g)', marginTop: 6 }}>
                      {aulaDada ? '✓ Ao salvar, a lição fica registrada como dada.' : 'Desmarcado: a aula não trava — pode ser remarcada para outro dia.'}
                    </div>
                  </>
                )}
              </CardBody>
            </Card>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '14px 2px 12px' }}>
            <div style={{ fontSize: 12, color: 'var(--g)' }}>Toque em quem <b style={{ color: 'var(--red)' }}>faltou</b>. O resto já conta presente.</div>
            <Btn variant="outline" size="sm" style={{ marginLeft: 'auto' }} onClick={() => setAddVis(true)}><UserPlus size={14} /> Visitante</Btn>
          </div>

          {lista.length === 0 ? (
            <Empty icon="🎓" text={`Ninguém matriculado em ${classe}. Use a aba Matrícula para incluir.`} />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {lista.map(m => {
                const e = getM(m.id)
                return (
                  <div key={m.id} onClick={() => toggle(m.id)} style={linha(e.presente)}>
                    <div style={avatar(corDe(m.nome))}>{iniciais(m.nome)}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--w)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {m.nome} {e.visitante && <Tag color="cyan">visitante</Tag>}
                      </div>
                      {!e.presente
                        ? <input value={e.motivo} onClick={ev => ev.stopPropagation()} onChange={ev => setMotivo(m.id, ev.target.value)} placeholder="motivo (opcional)"
                            style={{ marginTop: 3, background: 'transparent', border: 'none', borderBottom: '1px solid var(--bd)', color: 'var(--gl)', fontSize: 11.5, padding: '2px 0', width: '100%' }} />
                        : <div style={{ fontSize: 11.5, color: 'var(--g)', marginTop: 1 }}>Presente</div>}
                    </div>
                    {e.presente
                      ? <div style={marcaPresente}><Check size={16} /></div>
                      : <div style={marcaFalta}>Faltou</div>}
                  </div>
                )
              })}
            </div>
          )}

          {lista.length > 0 && (
            <div style={{ position: 'sticky', bottom: 10, marginTop: 16 }}>
              <button onClick={salvarChamada} disabled={salvando} style={btnSalvar}>
                {salvando ? 'Salvando…' : `Salvar chamada · ${lista.length} ${lista.length === 1 ? 'pessoa' : 'pessoas'}`}
              </button>
            </div>
          )}
        </>
      )}
      {modo === 'culto' && <Culto porId={porId} ativos={ativos} />}
      {modo === 'matricula' && <Matricula classe={classe} />}

      {addVis && (
        <Modal id="vis" title="Novo visitante" onClose={() => setAddVis(false)}
          footer={<><Btn variant="outline" onClick={() => setAddVis(false)}>Cancelar</Btn><Btn onClick={salvarVisitante}>Adicionar</Btn></>}>
          <p style={{ fontSize: 12.5, color: 'var(--g)', marginBottom: 12 }}>O visitante entra como <b>Convidado</b> (só nome e nascimento). Depois pode virar frequentador.</p>
          <FG full><label style={lbl}>Nome completo</label>
            <input value={visNome} onChange={e => setVisNome(e.target.value)} placeholder="Nome do visitante" /></FG>
          <FG full style={{ marginTop: 10 }}><label style={lbl}>Nascimento</label>
            <input type="date" value={visNasc} onChange={e => setVisNasc(e.target.value)} /></FG>
        </Modal>
      )}
    </div>
  )
}

// ---------------- Chamada do Culto ----------------
const iso = (d) => {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
  return z.toISOString().slice(0, 10)
}

export function CultoChamada({ ativos }) { return <Culto ativos={ativos} /> }

function Culto({ ativos }) {
  const { state } = useStore()
  const { cultosEspeciais } = state
  const hoje = new Date()
  const [mes, setMes] = useState(hoje.getMonth())
  const [ano, setAno] = useState(hoje.getFullYear())

  const cultos = useMemo(
    () => getCultosOrdenados(mes, ano, cultosEspeciais || []),
    [mes, ano, cultosEspeciais]
  )
  const [selData, setSelData] = useState('')
  const sel = useMemo(() => {
    if (!cultos.length) return null
    const achado = cultos.find(c => iso(c.data) === selData)
    if (achado) return achado
    const hojeIso = iso(new Date())
    return cultos.find(c => iso(c.data) >= hojeIso) || cultos[cultos.length - 1]
  }, [cultos, selData])

  const mudaMes = (d) => {
    let m = mes + d, a = ano
    if (m < 0) { m = 11; a-- } else if (m > 11) { m = 0; a++ }
    setMes(m); setAno(a); setSelData('')
  }
  const diaMes = (d) => { const [, mm, dd] = d.split('-'); return `${dd}/${mm}` }

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <button onClick={() => mudaMes(-1)} style={navBtn}><ChevronLeft size={18} /></button>
        <div style={{ flex: 1, textAlign: 'center', fontWeight: 800, fontSize: 15, color: 'var(--w)' }}>{MESES[mes]} {ano}</div>
        <button onClick={() => mudaMes(1)} style={navBtn}><ChevronRight size={18} /></button>
      </div>
      {cultos.length === 0 ? (
        <Empty icon="⛪" text={`Nenhum culto em ${MESES[mes]}. Monte a escala em Cultos → Registro de Culto.`} />
      ) : (
        <>
          <div className="h-scroll" style={{ display: 'flex', gap: 7, overflowX: 'auto', paddingBottom: 6, marginBottom: 12 }}>
            {cultos.map(c => {
              const di = iso(c.data)
              const on = sel && iso(sel.data) === di && cultoNomeDe(sel) === cultoNomeDe(c)
              return (
                <button key={di + cultoNomeDe(c)} ref={on ? centralizarNaFileira : undefined} onClick={() => setSelData(di)} style={cultoPill(on, !!c.esp)}>
                  <span style={{ fontSize: 10, opacity: .75, display: 'block' }}>{diaMes(di)}</span>
                  {c.esp ? `⭐ ${c.esp.nome}` : cultoLabelDe(c)}
                </button>
              )
            })}
          </div>
          {sel && <PresencaDoDia data={iso(sel.data)} culto={cultoNomeDe(sel)} isSab={sel.tipo === 'sab'} rotulo={cultoLabelDe(sel)} ativos={ativos} />}
        </>
      )}
    </>
  )
}

// Marcação de presença de UM culto (dia + culto já definidos).
// Usado na aba Presença e também dentro do Registro de Culto (mesmo dia da escala).
export function PresencaDoDia({ data, culto, isSab, rotulo, ativos }) {
  const { state, dispatch } = useStore()
  const { user, presencaCulto, presencaEB, membros } = state
  const [salvando, setSalvando] = useState(false)

  const lista = useMemo(() => {
    const base = ativos || (membros || []).filter(m => m.ativo !== false)
    return [...base].sort((a, b) => String(a.nome).localeCompare(String(b.nome)))
  }, [ativos, membros])

  const presentesEB = useMemo(() => {
    const s = new Set()
    if (isSab) (presencaEB || []).forEach(p => { if (p.data === data && p.presente) s.add(String(p.membro_id)) })
    return s
  }, [presencaEB, data, isSab])

  const jaSalvo = useMemo(() => {
    const o = {}
    ;(presencaCulto || []).filter(p => p.data === data && p.culto === culto).forEach(p => { o[String(p.membro_id)] = p })
    return o
  }, [presencaCulto, data, culto])

  const [marca, setMarca] = useState({})
  const chave = `${data}|${culto}`
  const [carregado, setCarregado] = useState('')
  if (carregado !== chave) {
    const init = {}
    lista.forEach(m => {
      const reg = jaSalvo[String(m.id)]
      init[String(m.id)] = reg ? { presente: reg.presente, motivo: reg.motivo || '' } : { presente: true, motivo: '' }
    })
    setMarca(init); setCarregado(chave)
  }
  const getM = (id) => marca[String(id)] || { presente: true, motivo: '' }
  const toggle = (id) => setMarca(s => ({ ...s, [String(id)]: { ...getM(id), presente: !getM(id).presente } }))
  const setMotivo = (id, v) => setMarca(s => ({ ...s, [String(id)]: { ...getM(id), motivo: v } }))

  const presentes = lista.filter(m => getM(m.id).presente).length
  const faltas = lista.length - presentes

  const salvar = async () => {
    setSalvando(true)
    try {
      for (const m of lista) {
        const e = getM(m.id)
        await dbUpsert('presenca_culto', {
          data, culto, membro_id: m.id, nome: m.nome,
          presente: e.presente, motivo: e.presente ? null : (e.motivo || null),
          origem: (isSab && presentesEB.has(String(m.id))) ? 'eb' : 'culto',
          registrado_por: user?.nome || null,
        }, 'data,culto,membro_id')
      }
      const novos = lista.map(m => { const e = getM(m.id); return { data, culto, membro_id: m.id, nome: m.nome, presente: e.presente, motivo: e.presente ? null : e.motivo } })
      const resto = (presencaCulto || []).filter(p => !(p.data === data && p.culto === culto))
      dispatch({ type: 'SET', key: 'presencaCulto', value: [...resto, ...novos] })
      dispatch({ type: 'TOAST', value: `✅ Presença salva — ${presentes} presente(s), ${faltas} falta(s).` })
    } catch {
      dispatch({ type: 'TOAST', value: '⚠ Erro ao salvar a presença.' })
    }
    setSalvando(false)
  }

  // ── Link direcionado ──
  const admin = isAdmin(user)
  const [linkAlvo, setLinkAlvo] = useState('')
  const [linkOut, setLinkOut] = useState(null)
  const [linkBusy, setLinkBusy] = useState(false)
  const gerarLink = async () => {
    if (!linkAlvo) return
    setLinkBusy(true); setLinkOut(null)
    try {
      const r = await fetch('/api/atualizar', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({ acao: 'chamada_gerar', membro_id: Number(linkAlvo), culto, data }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { dispatch({ type: 'TOAST', value: `⚠ ${j.erro || 'Não foi possível gerar o link.'}` }); setLinkBusy(false); return }
      setLinkOut({ url: `${window.location.origin}/chamada?t=${j.token}`, nome: j.nome })
    } catch { dispatch({ type: 'TOAST', value: '⚠ Erro ao gerar o link.' }) }
    setLinkBusy(false)
  }
  const copiarLink = () => { navigator.clipboard?.writeText(linkOut.url); dispatch({ type: 'TOAST', value: '✅ Link copiado!' }) }
  const waLink = () => {
    const primeiro = String(linkOut.nome).split(' ')[0]
    const msg = `Paz, ${primeiro}! Faz a chamada do ${culto} (${data.split('-').reverse().join('/')}) por aqui, por favor. É só abrir e digitar sua data de nascimento:\n${linkOut.url}`
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank')
  }

  return (
    <>
      <Card style={{ borderRadius: 18 }}>
        <CardBody style={{ padding: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13.5, color: 'var(--w)', fontWeight: 700 }}>
            <ClipboardCheck size={18} style={{ color: 'var(--cy)' }} />
            Presença · {rotulo || culto} · {data.split('-').reverse().join('/')}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <Stat n={presentes} label="Presentes" cor="var(--grn)" />
            <Stat n={faltas} label="Faltas" cor="var(--red)" />
          </div>
          {isSab && presentesEB.size > 0 && (
            <div style={{ fontSize: 11.5, color: 'var(--cy)', marginTop: 10 }}>↳ {presentesEB.size} já vieram da Escola Bíblica deste sábado.</div>
          )}
        </CardBody>
      </Card>

      {admin && (
        <Card style={{ borderRadius: 18 }}>
          <CardBody style={{ padding: 14 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--w)' }}>Mandar link pra alguém fazer esta chamada</div>
            <div style={{ fontSize: 11.5, color: 'var(--g)', marginTop: 3, marginBottom: 10 }}>A pessoa abre o link e confirma com a data de nascimento dela. Fica registrado quem fez.</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <select value={linkAlvo} onChange={e => { setLinkAlvo(e.target.value); setLinkOut(null) }} style={{ flex: 1, background: 'var(--s2)', border: '1px solid var(--bd)', borderRadius: 10, color: 'var(--w)', padding: '9px 10px', fontSize: 13 }}>
                <option value="">— escolha a pessoa —</option>
                {lista.map(m => <option key={m.id} value={m.id}>{m.nome}</option>)}
              </select>
              <Btn onClick={gerarLink} disabled={linkBusy || !linkAlvo}>{linkBusy ? '...' : 'Gerar'}</Btn>
            </div>
            {linkOut && (
              <div style={{ marginTop: 12, background: 'var(--s2)', border: '1px solid var(--cgl)', borderRadius: 12, padding: 12 }}>
                <div style={{ fontSize: 12, color: 'var(--gl)', marginBottom: 8 }}>Link para <b style={{ color: 'var(--w)' }}>{linkOut.nome}</b>:</div>
                <div style={{ fontSize: 11.5, color: 'var(--cy)', wordBreak: 'break-all', marginBottom: 10 }}>{linkOut.url}</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Btn variant="outline" size="sm" onClick={copiarLink}>Copiar</Btn>
                  <Btn size="sm" onClick={waLink}>Enviar no WhatsApp</Btn>
                </div>
              </div>
            )}
          </CardBody>
        </Card>
      )}

      <div style={{ fontSize: 12, color: 'var(--g)', margin: '4px 2px 12px' }}>Toque em quem <b style={{ color: 'var(--red)' }}>faltou</b>. O resto já conta presente.</div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {lista.map(m => {
          const e = getM(m.id)
          return (
            <div key={m.id} onClick={() => toggle(m.id)} style={linha(e.presente)}>
              <div style={avatar(corDe(m.nome))}>{iniciais(m.nome)}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--w)', lineHeight: 1.25 }}>{m.nome}</div>
                {!e.presente
                  ? <input value={e.motivo} onClick={ev => ev.stopPropagation()} onChange={ev => setMotivo(m.id, ev.target.value)} placeholder="motivo (opcional)"
                      style={{ marginTop: 3, background: 'transparent', border: 'none', borderBottom: '1px solid var(--bd)', color: 'var(--gl)', fontSize: 11.5, padding: '2px 0', width: '100%' }} />
                  : <div style={{ fontSize: 11.5, color: 'var(--g)', marginTop: 1 }}>Presente</div>}
              </div>
              {e.presente ? <div style={marcaPresente}><Check size={16} /></div> : <div style={marcaFalta}>Faltou</div>}
            </div>
          )
        })}
      </div>

      {lista.length > 0 && (
        <div style={{ position: 'sticky', bottom: 10, marginTop: 16 }}>
          <button onClick={salvar} disabled={salvando} style={btnSalvar}>
            {salvando ? 'Salvando…' : `Salvar presença · ${lista.length} pessoas`}
          </button>
        </div>
      )}
    </>
  )
}

// ---------------- Matrícula ----------------
// Idade (em anos, com casas) a partir da data de nascimento YYYY-MM-DD
function idadeAnos(nascimento) {
  const s = String(nascimento || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null
  const nasc = new Date(s + 'T00:00:00')
  if (isNaN(nasc)) return null
  return (Date.now() - nasc.getTime()) / (365.25 * 24 * 3600 * 1000)
}
// Classe sugerida pela idade (regra da igreja)
function classePorIdade(nascimento) {
  const anos = idadeAnos(nascimento)
  if (anos === null) return null
  if (anos < 1.5) return null         // bebê — ainda sem classe
  // Conta em anos completos: quem tem 15 anos e 6 meses ainda tem 15.
  const a = Math.floor(anos)
  if (a <= 6) return 'Crianças'       // 1,5–6
  if (a <= 11) return 'Juniores'      // 7–11
  if (a <= 15) return 'Adolescentes'  // 12–15
  if (a <= 29) return 'Jovens'        // 16–29
  return 'Nave'                       // 30+ adultos
}

function Matricula({ classe }) {
  const { state, dispatch } = useStore()
  const { membros, matriculas } = state
  const [busca, setBusca] = useState('')
  const [soForaDaIdade, setSoForaDaIdade] = useState(false)
  const ativos = useMemo(() => (membros || []).filter(m => m.ativo !== false).sort((a, b) => String(a.nome).localeCompare(String(b.nome))), [membros])
  const matDe = (id) => (matriculas || []).find(mt => mt.ativo !== false && mesmoId(mt.membro_id, id))

  const conta = (c) => (matriculas || []).filter(mt => mt.ativo !== false && mt.classe === c).length

  // grava a classe no banco (tabela matriculas) — a classe atual da pessoa
  const gravarClasse = async (m, novaClasse) => {
    const atual = matDe(m.id)
    if (atual && atual.classe === novaClasse) return
    if (!novaClasse) {
      if (atual) { await dbUpdate('matriculas', atual.id, { ativo: false }); dispatch({ type: 'SET', key: 'matriculas', value: matriculas.map(x => x.id === atual.id ? { ...x, ativo: false } : x) }) }
      return
    }
    if (atual) {
      await dbUpdate('matriculas', atual.id, { classe: novaClasse })
      dispatch({ type: 'SET', key: 'matriculas', value: matriculas.map(x => x.id === atual.id ? { ...x, classe: novaClasse } : x) })
    } else {
      const novo = await dbInsert('matriculas', { membro_id: m.id, classe: novaClasse })
      dispatch({ type: 'SET', key: 'matriculas', value: [...(matriculas || []), novo || { id: Date.now(), membro_id: m.id, classe: novaClasse, ativo: true }] })
    }
  }

  // Mudança manual: se a classe escolhida não bate com a idade, avisa e confirma.
  const setClasseDe = async (m, novaClasse) => {
    const sugerida = classePorIdade(m.nascimento)
    if (novaClasse && sugerida && novaClasse !== sugerida) {
      const a = idadeAnos(m.nascimento)
      const idadeTxt = a !== null ? `${Math.floor(a)} anos` : 'idade desconhecida'
      const ok = window.confirm(`Pela idade (${idadeTxt}), ${primeiroNome(m.nome)} deveria ficar na classe "${sugerida}".\n\nQuer mesmo matricular em "${novaClasse}"?`)
      if (!ok) return
    }
    await gravarClasse(m, novaClasse)
    dispatch({ type: 'TOAST', value: `✅ ${primeiroNome(m.nome)} → ${novaClasse || 'sem classe'}` })
  }

  // Botão: matricular todo mundo pela idade (só mexe em quem está vazio ou fora da idade)
  const [aplicando, setAplicando] = useState(false)
  const matricularPorIdade = async () => {
    const alvo = ativos.filter(m => { const sug = classePorIdade(m.nascimento); return sug && matDe(m.id)?.classe !== sug })
    if (!alvo.length) { dispatch({ type: 'TOAST', value: 'Tudo certo — ninguém para ajustar pela idade.' }); return }
    if (!window.confirm(`Matricular ${alvo.length} pessoa(s) na classe da idade delas? Isso ajusta quem está sem classe ou na classe errada.`)) return
    setAplicando(true)
    for (const m of alvo) await gravarClasse(m, classePorIdade(m.nascimento))
    setAplicando(false)
    dispatch({ type: 'TOAST', value: `✅ ${alvo.length} matriculado(s) pela idade.` })
  }

  // Busca acha qualquer pessoa (pra matricular). Sem busca: mostra só os da turma selecionada.
  const lista = ativos.filter(m => {
    if (busca) return String(m.nome).toLowerCase().includes(busca.toLowerCase())
    if (soForaDaIdade) { const sug = classePorIdade(m.nascimento); const at = matDe(m.id)?.classe || ''; return sug && at !== sug }
    return matDe(m.id)?.classe === classe
  })

  return (
    <>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        {CLASSES.map(c => <Tag key={c} color={c === classe ? 'cyan' : 'gray'}>{c}: {conta(c)}</Tag>)}
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <Btn onClick={matricularPorIdade} disabled={aplicando}>{aplicando ? 'Ajustando…' : '🎂 Matricular todos pela idade'}</Btn>
        <Btn variant={soForaDaIdade ? 'cyan' : 'outline'} onClick={() => setSoForaDaIdade(v => !v)}>{soForaDaIdade ? '✓ Só fora da idade' : 'Ver só fora da idade'}</Btn>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--s1)', border: '1px solid var(--bd)', borderRadius: 12, padding: '9px 12px', marginBottom: 12 }}>
        <Search size={16} style={{ color: 'var(--g)' }} />
        <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Procurar pessoa…"
          style={{ background: 'transparent', border: 'none', color: 'var(--w)', fontSize: 13.5, flex: 1 }} />
      </div>
      {!busca && !soForaDaIdade && (
        <div style={{ fontSize: 11.5, color: 'var(--g)', margin: '0 2px 10px' }}>
          Matriculados em <b style={{ color: 'var(--cy)' }}>{classe}</b>: {lista.length}. Para incluir alguém novo, busque pelo nome acima.
        </div>
      )}
      {lista.length === 0 ? (
        <Empty icon="🎓" text={busca ? 'Ninguém encontrado com esse nome.' : `Ninguém matriculado em ${classe} ainda. Busque o nome acima para incluir.`} />
      ) : (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {lista.map(m => {
          const at = matDe(m.id)
          const a = idadeAnos(m.nascimento)
          const sug = classePorIdade(m.nascimento)
          const fora = sug && at?.classe && at.classe !== sug
          const semIdade = a === null
          return (
            <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 12, background: 'var(--s1)', border: `1px solid ${fora ? 'rgba(176,125,38,.4)' : 'var(--bd)'}`, borderRadius: 14, padding: '9px 12px' }}>
              <div style={avatar(corDe(m.nome))}>{iniciais(m.nome)}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--w)', lineHeight: 1.25 }}>{m.nome}</div>
                <div style={{ fontSize: 11, color: 'var(--g)', marginTop: 1 }}>
                  {semIdade ? 'sem nascimento no cadastro' : `${Math.floor(a)} anos`}
                  {sug && <> · sugerida: <b style={{ color: fora ? 'var(--yel)' : 'var(--cy)' }}>{sug}</b></>}
                  {fora && <span style={{ color: 'var(--yel)', fontWeight: 700 }}> ⚠ fora da idade</span>}
                </div>
              </div>
              <select value={at?.classe || ''} onChange={e => setClasseDe(m, e.target.value)}
                style={{ flexShrink: 0, width: 124, background: 'var(--s2)', border: '1px solid var(--bd)', borderRadius: 10, color: at ? 'var(--cy)' : 'var(--g)', padding: '7px 9px', fontSize: 12.5, fontWeight: 600 }}>
                <option value="">— classe —</option>
                {CLASSES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          )
        })}
      </div>
      )}
    </>
  )
}

// ---------------- estilos ----------------
const lbl = { fontSize: 11, color: 'var(--g)', fontWeight: 600 }
const segBtn = (on, cor) => ({
  background: on ? cor : 'var(--s2)', color: on ? '#fff' : 'var(--gl)',
  border: `1px solid ${on ? cor : 'var(--bd)'}`, borderRadius: 9, padding: '6px 12px',
  fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap',
})
const pill = (on) => ({
  background: on ? 'var(--cy)' : 'var(--s1)', color: on ? '#fff' : 'var(--gl)',
  border: `1px solid ${on ? 'var(--cy)' : 'var(--bd)'}`, borderRadius: 999, padding: '8px 15px',
  fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0,
})
const linha = (presente) => ({
  display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer',
  background: presente ? 'var(--s1)' : 'rgba(239,91,91,.08)',
  border: `1px solid ${presente ? 'var(--bd)' : 'rgba(239,91,91,.28)'}`,
  borderRadius: 16, padding: '10px 12px', transition: 'background .12s',
})
const avatar = (cor) => ({ width: 40, height: 40, borderRadius: '50%', background: cor, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 14, flexShrink: 0 })
const marcaPresente = { width: 34, height: 34, borderRadius: '50%', border: '2px solid var(--grn)', background: 'rgba(52,179,122,.14)', color: 'var(--grn)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }
const marcaFalta = { fontSize: 12, fontWeight: 800, color: '#fff', background: 'var(--red)', padding: '7px 13px', borderRadius: 999, flexShrink: 0 }
const btnSalvar = { width: '100%', background: 'var(--cy)', color: '#fff', border: 'none', borderRadius: 16, padding: '15px', fontSize: 15, fontWeight: 800, fontFamily: 'inherit', cursor: 'pointer', boxShadow: '0 10px 24px -10px var(--cy)' }
const navBtn = { width: 40, height: 40, borderRadius: 12, background: 'var(--s1)', border: '1px solid var(--bd)', color: 'var(--gl)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }
const cultoPill = (on, esp) => ({
  background: on ? 'var(--cy)' : 'var(--s1)', color: on ? '#fff' : (esp ? 'var(--cy)' : 'var(--gl)'),
  border: `1px solid ${on ? 'var(--cy)' : (esp ? 'var(--cgl)' : 'var(--bd)')}`, borderRadius: 14, padding: '7px 13px',
  fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap', cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0, textAlign: 'center', lineHeight: 1.3,
})

function Stat({ n, label, cor }) {
  return (
    <div style={{ flex: 1, background: 'var(--s2)', border: '1px solid var(--bd)', borderRadius: 14, padding: '11px 8px', textAlign: 'center' }}>
      <div style={{ fontSize: 22, fontWeight: 800, color: cor, lineHeight: 1 }}>{n}</div>
      <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--g)', textTransform: 'uppercase', letterSpacing: '.4px', marginTop: 5 }}>{label}</div>
    </div>
  )
}
function ModoBtn({ on, onClick, icon, children }) {
  return (
    <button onClick={onClick} style={{
      display: 'flex', alignItems: 'center', gap: 7, background: on ? 'var(--cdim)' : 'transparent',
      border: `1px solid ${on ? 'var(--cgl)' : 'var(--bd)'}`, color: on ? 'var(--cy)' : 'var(--gl)',
      borderRadius: 12, padding: '9px 16px', fontSize: 13.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
    }}>{icon}{children}</button>
  )
}
