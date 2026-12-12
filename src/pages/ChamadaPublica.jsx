import { useState } from 'react'

// Página pública: chamada do culto por link direcionado.
// A pessoa abre o link (?t=token), digita a própria data de nascimento
// (2 tentativas) e marca quem faltou. Fica registrado quem fez a chamada.
const token = new URLSearchParams(window.location.search).get('t') || ''

const brDate = (d) => (d ? String(d).split('-').reverse().join('/') : '')
const iniciais = (n) => { const p = String(n || '').trim().split(/\s+/); return ((p[0]?.[0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() }

async function api(body) {
  const r = await fetch('/api/atualizar', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.erro || 'Algo deu errado.')
  return j
}

export default function ChamadaPublica() {
  const [fase, setFase] = useState('nasc') // nasc | lista | pronto
  const [nascimento, setNascimento] = useState('')
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(false)
  const [info, setInfo] = useState(null) // { culto, data, quem, lista, ja }
  const [faltas, setFaltas] = useState(() => new Set())
  const [resumo, setResumo] = useState(null)

  const entrar = async () => {
    setErro(''); setCarregando(true)
    try {
      const j = await api({ acao: 'chamada_abrir', token, nascimento })
      const iniciais = new Set()
      Object.entries(j.ja || {}).forEach(([id, pres]) => { if (pres === false) iniciais.add(String(id)) })
      setFaltas(iniciais)
      setInfo(j); setFase('lista')
    } catch (e) { setErro(e.message) }
    setCarregando(false)
  }

  const toggle = (id) => setFaltas(s => { const n = new Set(s); n.has(String(id)) ? n.delete(String(id)) : n.add(String(id)); return n })

  const salvar = async () => {
    setErro(''); setCarregando(true)
    try {
      const j = await api({ acao: 'chamada_salvar', token, nascimento, faltas: [...faltas] })
      setResumo(j); setFase('pronto')
    } catch (e) { setErro(e.message) }
    setCarregando(false)
  }

  if (!token) return <Shell><P>Link inválido. Peça um novo a quem te enviou.</P></Shell>

  if (fase === 'pronto') return (
    <Shell>
      <div style={{ fontSize: 46, textAlign: 'center' }}>✅</div>
      <h1 style={st.h1}>Chamada enviada!</h1>
      <P>Obrigado! A presença do <b>{info.culto}</b> de <b>{brDate(info.data)}</b> foi registrada —
        <b> {resumo.presentes} presente(s)</b> e {resumo.faltas} falta(s). A liderança já vê no sistema.</P>
    </Shell>
  )

  if (fase === 'lista' && info) {
    const presentes = info.lista.length - faltas.size
    return (
      <Shell wide>
        <div style={{ textAlign: 'center', marginBottom: 6 }}>
          <div style={st.badge}>{info.culto}</div>
          <h1 style={st.h1}>Chamada · {brDate(info.data)}</h1>
          <P style={{ marginTop: 2 }}>Olá, {String(info.quem).split(' ')[0]}! Toque em <b style={{ color: '#d64545' }}>quem faltou</b>. O resto conta presente.</P>
        </div>
        <div style={{ display: 'flex', gap: 8, margin: '12px 0' }}>
          <Stat n={presentes} label="Presentes" cor="#2a9d6f" />
          <Stat n={faltas.size} label="Faltas" cor="#d64545" />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {info.lista.map(m => {
            const faltou = faltas.has(String(m.id))
            return (
              <div key={m.id} onClick={() => toggle(m.id)} style={st.linha(faltou)}>
                <div style={st.av}>{iniciais(m.nome)}</div>
                <div style={{ flex: 1, minWidth: 0, fontSize: 14.5, fontWeight: 600, color: '#141a21', lineHeight: 1.25 }}>{m.nome}</div>
                {faltou ? <div style={st.faltou}>Faltou</div> : <div style={st.ok}>✓</div>}
              </div>
            )
          })}
        </div>
        {erro && <P style={{ color: '#d64545' }}>{erro}</P>}
        <button onClick={salvar} disabled={carregando} style={st.btn}>{carregando ? 'Salvando…' : `Salvar chamada · ${info.lista.length} pessoas`}</button>
      </Shell>
    )
  }

  return (
    <Shell>
      <h1 style={st.h1}>Chamada do culto</h1>
      <P>Para confirmar que é você, digite a sua <b>data de nascimento</b>.</P>
      <input type="date" value={nascimento} onChange={e => setNascimento(e.target.value)} style={st.input} />
      {erro && <P style={{ color: '#d64545' }}>{erro}</P>}
      <button onClick={entrar} disabled={carregando || !nascimento} style={st.btn}>{carregando ? 'Verificando…' : 'Entrar'}</button>
      <P style={{ fontSize: 12, color: '#828c96', marginTop: 14 }}>São 2 tentativas. Depois disso o link bloqueia e você precisa pedir um novo.</P>
    </Shell>
  )
}

function Shell({ children, wide }) {
  return (
    <div style={{ minHeight: '100vh', background: '#eef1f5', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '28px 16px', fontFamily: 'system-ui,-apple-system,Segoe UI,Roboto,sans-serif' }}>
      <div style={{ background: '#fff', border: '1px solid rgba(18,26,33,.10)', borderRadius: 18, boxShadow: '0 10px 40px -18px rgba(0,0,0,.25)', padding: '26px 22px', width: '100%', maxWidth: wide ? 560 : 400 }}>
        <div style={{ textAlign: 'center', fontWeight: 800, letterSpacing: 2, color: '#159488', fontSize: 13, marginBottom: 14 }}>PROMESSA LAGO DOS PEIXES</div>
        {children}
      </div>
    </div>
  )
}
const P = ({ children, style }) => <p style={{ fontSize: 14, color: '#2b343d', lineHeight: 1.6, textAlign: 'center', ...style }}>{children}</p>
function Stat({ n, label, cor }) {
  return (
    <div style={{ flex: 1, background: '#f4f6f9', border: '1px solid rgba(18,26,33,.08)', borderRadius: 14, padding: '11px 8px', textAlign: 'center' }}>
      <div style={{ fontSize: 22, fontWeight: 800, color: cor, lineHeight: 1 }}>{n}</div>
      <div style={{ fontSize: 10, fontWeight: 700, color: '#828c96', textTransform: 'uppercase', letterSpacing: '.4px', marginTop: 5 }}>{label}</div>
    </div>
  )
}
const st = {
  h1: { fontSize: 20, fontWeight: 800, color: '#141a21', textAlign: 'center', margin: '4px 0 8px' },
  badge: { display: 'inline-block', background: 'rgba(21,148,136,.12)', color: '#159488', border: '1px solid rgba(21,148,136,.3)', borderRadius: 999, padding: '3px 12px', fontSize: 11, fontWeight: 700 },
  input: { width: '100%', marginTop: 14, background: '#fff', border: '1px solid rgba(18,26,33,.16)', borderRadius: 11, padding: '12px', fontSize: 16, color: '#141a21', colorScheme: 'light' },
  btn: { width: '100%', marginTop: 16, background: '#159488', color: '#fff', border: 'none', borderRadius: 14, padding: '14px', fontSize: 15, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' },
  linha: (f) => ({ display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer', background: f ? 'rgba(214,69,69,.08)' : '#fff', border: `1px solid ${f ? 'rgba(214,69,69,.30)' : 'rgba(18,26,33,.10)'}`, borderRadius: 14, padding: '10px 12px' }),
  av: { width: 38, height: 38, borderRadius: '50%', background: '#159488', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 13, flexShrink: 0 },
  faltou: { fontSize: 12, fontWeight: 800, color: '#fff', background: '#d64545', padding: '7px 13px', borderRadius: 999, flexShrink: 0 },
  ok: { width: 32, height: 32, borderRadius: '50%', border: '2px solid #2a9d6f', background: 'rgba(42,157,111,.12)', color: '#2a9d6f', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, flexShrink: 0 },
}
