import { useMemo, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { waLink } from '../lib/utils.js'
import { Card, CardBody, Empty } from '../components/UI.jsx'
import { MessageCircle, Search } from 'lucide-react'

const CORES = ['#2bb8b0', '#4b8ad6', '#c98a2b', '#8a6bd6', '#39a06b', '#d06a6a']
const corDe = (s) => CORES[[...String(s || '')].reduce((a, c) => a + c.charCodeAt(0), 0) % CORES.length]
const iniciais = (n) => { const p = String(n || '').trim().split(/\s+/); return ((p[0]?.[0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() }
const primeiroNome = (n) => String(n || '').trim().split(/\s+/).slice(0, 2).join(' ')
const ddmm = (iso) => { if (!iso) return '—'; const [a, m, d] = iso.slice(0, 10).split('-'); return `${d}/${m}` }

// estágios de cuidado
const STATUS = {
  fiel: { label: 'Fiel', cor: 'var(--grn)', bg: 'rgba(52,179,122,.12)', bd: 'rgba(52,179,122,.3)' },
  esfriando: { label: 'Esfriando', cor: '#d8a24a', bg: 'rgba(216,162,74,.12)', bd: 'rgba(216,162,74,.3)' },
  sumiu: { label: 'Sumiu', cor: '#ef5b5b', bg: 'rgba(239,91,91,.12)', bd: 'rgba(239,91,91,.3)' },
  convidado: { label: 'Convidado', cor: 'var(--cy)', bg: 'rgba(43,184,176,.12)', bd: 'rgba(43,184,176,.3)' },
}
const ORDEM = { sumiu: 0, esfriando: 1, convidado: 2, fiel: 3 }

const msgPara = (nome, status) => {
  const p = primeiroNome(nome)
  if (status === 'sumiu') return `Paz, ${p}! Sentimos muito a sua falta na igreja. Está tudo bem? Queremos te ver por aí 🙏`
  if (status === 'esfriando') return `Paz, ${p}! Que saudade de você nos cultos. Te esperamos neste fim de semana 💛`
  if (status === 'convidado') return `Paz, ${p}! Foi uma alegria ter você com a gente. Será que te vejo de novo no próximo culto? 😊`
  return `Paz, ${p}! Obrigado por fazer parte da nossa família 🙌`
}

export default function Frequencia() {
  const { state } = useStore()
  const { membros, presencaCulto, presencaEB } = state
  const [filtro, setFiltro] = useState('atencao')  // atencao | todos | fiel | esfriando | sumiu | convidado
  const [busca, setBusca] = useState('')

  const ativos = useMemo(() => (membros || []).filter(m => m.ativo !== false), [membros])

  // todos os eventos de culto que tiveram chamada (mais recentes primeiro)
  const eventos = useMemo(() => {
    const set = new Set((presencaCulto || []).map(p => `${p.data}|${p.culto}`))
    return [...set].sort().reverse()
  }, [presencaCulto])

  const stats = useMemo(() => {
    // indexa presença de culto por membro
    const porMembro = {}
    ;(presencaCulto || []).forEach(p => {
      const k = String(p.membro_id)
      ;(porMembro[k] = porMembro[k] || []).push(p)
    })
    const ebPresente = {}  // última data presente na EB
    ;(presencaEB || []).forEach(p => { if (p.presente) { const k = String(p.membro_id); if (!ebPresente[k] || p.data > ebPresente[k]) ebPresente[k] = p.data } })

    const ult6 = eventos.slice(0, 6)
    return ativos.map(m => {
      const linhas = porMembro[String(m.id)] || []
      const total = linhas.length
      const presentes = linhas.filter(p => p.presente).length
      const freq = total ? presentes / total : null
      // última presença (culto ou EB)
      let ultima = null
      linhas.forEach(p => { if (p.presente && (!ultima || p.data > ultima)) ultima = p.data })
      const ultEB = ebPresente[String(m.id)]
      if (ultEB && (!ultima || ultEB > ultima)) ultima = ultEB
      // faltas seguidas (dos eventos mais recentes)
      const porEvento = {}
      linhas.forEach(p => { porEvento[`${p.data}|${p.culto}`] = p.presente })
      let seguidas = 0
      for (const ev of ult6) { if (porEvento[ev] === false) seguidas++; else if (porEvento[ev] === true) break }

      let status
      if (m.situacao === 'Convidado') status = 'convidado'
      else if (total < 2 && freq === null) status = 'esfriando'
      else if (seguidas >= 4 || (freq !== null && freq < 0.3 && total >= 3)) status = 'sumiu'
      else if (seguidas >= 2 || (freq !== null && freq < 0.6)) status = 'esfriando'
      else status = 'fiel'

      return { m, freq, total, presentes, ultima, seguidas, status }
    })
  }, [ativos, presencaCulto, presencaEB, eventos])

  const resumo = useMemo(() => {
    const r = { fiel: 0, esfriando: 0, sumiu: 0, convidado: 0 }
    stats.forEach(s => { r[s.status]++ })
    const comFreq = stats.filter(s => s.freq !== null)
    const media = comFreq.length ? Math.round(comFreq.reduce((a, s) => a + s.freq, 0) / comFreq.length * 100) : 0
    return { ...r, media }
  }, [stats])

  const lista = useMemo(() => {
    let l = stats
    if (filtro === 'atencao') l = l.filter(s => s.status === 'sumiu' || s.status === 'esfriando')
    else if (filtro !== 'todos') l = l.filter(s => s.status === filtro)
    if (busca) l = l.filter(s => String(s.m.nome).toLowerCase().includes(busca.toLowerCase()))
    return [...l].sort((a, b) => (ORDEM[a.status] - ORDEM[b.status]) || (String(a.m.nome).localeCompare(String(b.m.nome))))
  }, [stats, filtro, busca])

  if (!eventos.length && !(presencaEB || []).length) {
    return <Empty icon="📊" text="Ainda não há chamadas registradas. Faça a chamada da Escola Bíblica ou do Culto e a frequência aparece aqui." />
  }

  const Chip = ({ id, children }) => (
    <button onClick={() => setFiltro(id)} style={{
      background: filtro === id ? 'var(--cy)' : 'var(--s1)', color: filtro === id ? '#fff' : 'var(--gl)',
      border: `1px solid ${filtro === id ? 'var(--cy)' : 'var(--bd)'}`, borderRadius: 999, padding: '7px 13px',
      fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap', flexShrink: 0,
    }}>{children}</button>
  )

  return (
    <div style={{ maxWidth: 680, margin: '0 auto' }}>
      {/* resumo */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
        <Big n={`${resumo.media}%`} label="Presença média" cor="var(--cy)" />
        <Big n={resumo.sumiu} label="Sumiram" cor="var(--red)" />
        <Big n={resumo.esfriando} label="Esfriando" cor="var(--yel)" />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--s1)', border: '1px solid var(--bd)', borderRadius: 12, padding: '9px 12px', marginBottom: 12 }}>
        <Search size={16} style={{ color: 'var(--g)' }} />
        <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Procurar pessoa…"
          style={{ background: 'transparent', border: 'none', color: 'var(--w)', fontSize: 13.5, flex: 1 }} />
      </div>

      <div className="h-scroll" style={{ display: 'flex', gap: 7, overflowX: 'auto', paddingBottom: 6, marginBottom: 14 }}>
        <Chip id="atencao">⚠ Atenção ({resumo.sumiu + resumo.esfriando})</Chip>
        <Chip id="todos">Todos ({stats.length})</Chip>
        <Chip id="fiel">Fiéis ({resumo.fiel})</Chip>
        <Chip id="esfriando">Esfriando ({resumo.esfriando})</Chip>
        <Chip id="sumiu">Sumiram ({resumo.sumiu})</Chip>
        <Chip id="convidado">Convidados ({resumo.convidado})</Chip>
      </div>

      {lista.length === 0 ? (
        <Empty icon="✅" text="Ninguém nesse grupo." />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {lista.map(({ m, freq, total, ultima, seguidas, status }) => {
            const st = STATUS[status]
            return (
              <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 12, background: 'var(--s1)', border: '1px solid var(--bd)', borderRadius: 16, padding: '11px 13px' }}>
                <div style={{ position: 'relative', flexShrink: 0 }}>
                  <div style={{ width: 42, height: 42, borderRadius: '50%', background: corDe(m.nome), color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 14 }}>{iniciais(m.nome)}</div>
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--w)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{primeiroNome(m.nome)}</div>
                  <div style={{ display: 'flex', gap: 10, fontSize: 11, color: 'var(--g)', marginTop: 3 }}>
                    <span>{freq === null ? 'sem dados' : `${Math.round(freq * 100)}% presença`}</span>
                    <span>·</span>
                    <span>última: {ddmm(ultima)}</span>
                    {seguidas >= 2 && <><span>·</span><span style={{ color: 'var(--red)' }}>{seguidas} faltas seguidas</span></>}
                  </div>
                </div>
                <span style={{ fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.3px', color: st.cor, background: st.bg, border: `1px solid ${st.bd}`, borderRadius: 8, padding: '4px 8px', flexShrink: 0 }}>{st.label}</span>
                {m.tel && (
                  <a href={waLink(m.tel, msgPara(m.nome, status))} target="_blank" rel="noreferrer"
                    style={{ width: 36, height: 36, borderRadius: '50%', background: 'rgba(52,179,122,.14)', border: '1px solid rgba(52,179,122,.35)', color: 'var(--grn)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, textDecoration: 'none' }}
                    title="Chamar no WhatsApp"><MessageCircle size={17} /></a>
                )}
              </div>
            )
          })}
        </div>
      )}

      <Card style={{ borderRadius: 16, marginTop: 16 }}>
        <CardBody style={{ padding: 14, fontSize: 11.5, color: 'var(--g)', lineHeight: 1.6 }}>
          <b style={{ color: 'var(--gl)' }}>Como lemos:</b> <span style={{ color: '#ef5b5b' }}>Sumiu</span> = 4+ faltas seguidas ou menos de 30% de presença ·
          <span style={{ color: '#d8a24a' }}> Esfriando</span> = 2+ faltas seguidas ou menos de 60% ·
          <span style={{ color: 'var(--grn)' }}> Fiel</span> = presença alta ·
          <span style={{ color: 'var(--cy)' }}> Convidado</span> = visitante a conquistar. O botão verde abre o WhatsApp com uma mensagem pronta (dá pra editar antes de enviar).
        </CardBody>
      </Card>
    </div>
  )
}

function Big({ n, label, cor }) {
  return (
    <div style={{ flex: 1, background: 'var(--s1)', border: '1px solid var(--bd)', borderRadius: 16, padding: '14px 8px', textAlign: 'center' }}>
      <div style={{ fontSize: 26, fontWeight: 800, color: cor, lineHeight: 1 }}>{n}</div>
      <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--g)', textTransform: 'uppercase', letterSpacing: '.4px', marginTop: 6 }}>{label}</div>
    </div>
  )
}
