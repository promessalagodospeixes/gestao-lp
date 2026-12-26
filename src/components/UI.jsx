// Reusable UI components
import { useEffect, useState, useRef } from 'react'

// Menu suspenso ("setinha"): junta vários botões de ação num só lugar.
// items: [{ label, icon, onClick, danger }]  — um item null/false é ignorado (separador se === 'sep')
export function Menu({ label = 'Opções', items = [], align = 'right' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const fora = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', fora)
    return () => document.removeEventListener('mousedown', fora)
  }, [open])
  const lista = items.filter(Boolean)
  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-block' }}>
      <button onClick={() => setOpen(o => !o)} style={{
        display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--s1)', border: '1px solid var(--bd)',
        borderRadius: 11, color: 'var(--tx)', padding: '8px 13px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
      }}>
        {label} <span style={{ fontSize: 10, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }}>▾</span>
      </button>
      {open && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 6px)', [align]: 0, zIndex: 60, minWidth: 210,
          background: 'var(--s1)', border: '1px solid var(--bd)', borderRadius: 12, boxShadow: 'var(--sh-2)', padding: 6,
        }}>
          {lista.map((it, i) => it === 'sep'
            ? <div key={i} style={{ height: 1, background: 'var(--bd)', margin: '5px 4px' }} />
            : (
              <button key={i} onClick={() => { setOpen(false); it.onClick?.() }} disabled={it.disabled} style={{
                width: '100%', display: 'flex', alignItems: 'center', gap: 9, background: 'transparent', border: 'none',
                borderRadius: 8, color: it.danger ? 'var(--red)' : 'var(--tx)', padding: '9px 10px', fontSize: 13, fontWeight: 600,
                cursor: it.disabled ? 'default' : 'pointer', fontFamily: 'inherit', textAlign: 'left', opacity: it.disabled ? .5 : 1,
              }}
                onMouseEnter={e => { if (!it.disabled) e.currentTarget.style.background = 'var(--s3)' }}
                onMouseLeave={e => { e.currentTarget.style.background = 'transparent' }}>
                {it.icon && <span style={{ display: 'inline-flex', color: it.danger ? 'var(--red)' : 'var(--cy)' }}>{it.icon}</span>}
                {it.label}
              </button>
            ))}
        </div>
      )}
    </div>
  )
}

// Numa fileira que rola de lado (dias do mês), traz o item escolhido para o meio
// da fileira. Só mexe na rolagem horizontal da própria fileira, nunca na página.
export function centralizarNaFileira(el) {
  const p = el?.parentElement
  if (!p) return
  const desvio = el.getBoundingClientRect().left - p.getBoundingClientRect().left - (p.clientWidth - el.offsetWidth) / 2
  p.scrollLeft += desvio
}

export function Card({ children, style }) {
  return <div style={{ background:'var(--s1)', border:'1px solid var(--bd)', borderRadius:18, overflow:'hidden', marginBottom:14, boxShadow:'var(--sh-1)', ...style }}>{children}</div>
}

export function CardHeader({ title, subtitle, actions }) {
  return (
    <div style={{ background:'var(--s2)', padding:'12px 16px', display:'flex', alignItems:'center', justifyContent:'space-between', borderBottom:'1px solid var(--bd)' }}>
      <div>
        <div style={{ fontFamily:'var(--font-display)', fontWeight:800, fontSize:14, letterSpacing:'-.01em', color:'var(--w)' }}>{title}</div>
        {subtitle && <div style={{ fontSize:11, color:'var(--g)', marginTop:2 }}>{subtitle}</div>}
      </div>
      {actions && <div style={{ display:'flex', gap:6 }}>{actions}</div>}
    </div>
  )
}

export function CardBody({ children, style }) {
  return <div style={{ padding:'13px 16px', ...style }}>{children}</div>
}

export function FuncaoRow({ label, children }) {
  return (
    <div style={{ display:'flex', alignItems:'center', padding:'10px 0', borderBottom:'1px solid var(--bd)', gap:12 }}>
      <div style={{ fontSize:10.5, fontWeight:600, color:'var(--g)', letterSpacing:'.3px', textTransform:'uppercase', width:96, flexShrink:0, lineHeight:1.3 }}>{label}</div>
      <div style={{ flex:1 }}>{children}</div>
    </div>
  )
}

export function Btn({ children, onClick, variant='cyan', size='sm', style, disabled }) {
  const variants = {
    cyan: { background:'var(--cy)', color:'#fff', border:'none' },
    outline: { background:'var(--s1)', color:'var(--tx)', border:'1px solid var(--bd)' },
    danger: { background:'var(--s1)', color:'var(--red)', border:'1px solid rgba(214,69,69,.4)' },
    green: { background:'var(--grn)', color:'#fff', border:'none' },
    wa: { background:'rgba(30,135,93,.09)', color:'var(--grn)', border:'1px solid rgba(30,135,93,.32)' },
  }
  const sizes = {
    xs: { padding:'5px 10px', fontSize:11 },
    sm: { padding:'8px 13px', fontSize:12.5 },
    md: { padding:'9px 16px', fontSize:13 },
  }
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`btn-${variant}`}
      style={{ fontFamily:'inherit', fontWeight:700, borderRadius:11, whiteSpace:'nowrap', cursor:disabled?'not-allowed':'pointer', opacity:disabled?.55:1, display:'inline-flex', alignItems:'center', justifyContent:'center', gap:6, ...variants[variant], ...sizes[size], ...style }}
    >
      {children}
    </button>
  )
}

export function BtnGroup({ children }) {
  return <div style={{ display:'flex', gap:8, flexWrap:'wrap', alignItems:'center' }}>{children}</div>
}

export function SecHeader({ title, actions }) {
  return (
    <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:16, flexWrap:'wrap', gap:10 }}>
      <div style={{ fontFamily:'var(--font-display)', fontWeight:800, fontSize:18, color:'var(--w)', letterSpacing:'-.01em' }}>{title}</div>
      {actions}
    </div>
  )
}

export function MonthNav({ month, year, onPrev, onNext, onSetMonth, onSetYear, anoMin = 2023 }) {
  const MESES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro']
  // Quando a tela passa onSetMonth/onSetYear, o mês e o ano viram escolha direta —
  // sem precisar clicar ‹ dezenas de vezes para chegar a um ano lá atrás.
  const escolheDireto = onSetMonth && onSetYear
  const anoAtual = new Date().getFullYear()
  const anos = []
  for (let a = anoAtual + 1; a >= anoMin; a--) anos.push(a)

  return (
    <div style={{ display:'flex', alignItems:'center', gap:8 }}>
      <button onClick={onPrev} style={navBtn}>‹</button>
      {escolheDireto ? (
        <div style={{ display:'flex', gap:6 }}>
          <select value={month} onChange={e=>onSetMonth(Number(e.target.value))}
            style={{ ...selNav, minWidth:110 }}>
            {MESES.map((m,i)=><option key={i} value={i}>{m}</option>)}
          </select>
          <select value={year} onChange={e=>onSetYear(Number(e.target.value))}
            style={{ ...selNav, minWidth:80 }}>
            {anos.map(a=><option key={a} value={a}>{a}</option>)}
          </select>
        </div>
      ) : (
        <div style={{ fontFamily:'var(--font-display)', fontWeight:800, fontSize:16, color:'var(--w)', letterSpacing:'-.01em', minWidth:150, textAlign:'center' }}>{MESES[month]} {year}</div>
      )}
      <button onClick={onNext} style={navBtn}>›</button>
    </div>
  )
}
const selNav = { background:'var(--s1)', border:'1px solid var(--bd)', color:'var(--w)', height:36, borderRadius:9, cursor:'pointer', fontSize:14, fontWeight:600, padding:'0 8px', width:'auto' }
const navBtn = { background:'var(--s1)', border:'1px solid var(--bd)', color:'var(--tx)', width:36, height:36, borderRadius:10, cursor:'pointer', fontSize:17, fontFamily:'inherit', flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center' }

export function Tag({ children, color='gray' }) {
  const colors = {
    cyan: { background:'var(--cdim)', color:'var(--cy)', border:'1px solid var(--cgl)' },
    gray: { background:'var(--s2)', color:'var(--gl)', border:'1px solid var(--bd)' },
    green: { background:'rgba(30,135,93,.10)', color:'var(--grn)', border:'1px solid rgba(30,135,93,.3)' },
    yellow: { background:'rgba(216,162,74,.12)', color:'var(--yel)', border:'1px solid rgba(216,162,74,.3)' },
    red: { background:'rgba(239,91,91,.12)', color:'var(--red)', border:'1px solid rgba(239,91,91,.3)' },
    orange: { background:'rgba(216,162,74,.12)', color:'var(--yel)', border:'1px solid rgba(216,162,74,.3)' },
  }
  return <span style={{ display:'inline-block', padding:'3px 10px', borderRadius:999, fontSize:10, fontWeight:700, letterSpacing:'.3px', textTransform:'uppercase', margin:1, ...colors[color] }}>{children}</span>
}

export function FormGrid({ children }) {
  // usa classe .form-grid (index.css) para colapsar em 1 coluna no celular
  return <div className="form-grid">{children}</div>
}

export function FG({ children, full, style }) {
  return <div style={{ display:'flex', flexDirection:'column', gap:5, ...(full ? { gridColumn:'1/-1' } : {}), ...style }}>{children}</div>
}

export function Modal({ id, title, onClose, children, footer, wide }) {
  useEffect(() => {
    // Trava o fundo enquanto QUALQUER modal está aberto (senão o toque "vaza" e rola a tela de trás).
    // Registro por instância (Set): não "dessincroniza" como um contador, então o scroll
    // nunca fica preso. Ao fechar o último modal, destrava SEMPRE o .gestao-content que existe
    // agora (reconsulta o DOM), curando qualquer trava que tenha sobrado.
    if (!Modal._open) Modal._open = new Set()
    const token = {}
    const el = document.querySelector('.gestao-content')
    // Trava via CLASSE (não mexe no estilo inline). Mexer no inline apagava o
    // overflowY:auto que o React pôs, e o React não repunha — a página ficava
    // sem rolar até dar refresh. Com classe, destravar devolve o scroll sempre.
    if (Modal._open.size === 0 && el) { Modal._savedTop = el.scrollTop; el.classList.add('modal-lock') }
    Modal._open.add(token)
    return () => {
      Modal._open.delete(token)
      if (Modal._open.size === 0) {
        const top = Modal._savedTop || 0
        document.querySelectorAll('.gestao-content').forEach(n => n.classList.remove('modal-lock'))
        requestAnimationFrame(() => { const c = document.querySelector('.gestao-content'); if (c) c.scrollTop = top })
      }
    }
  }, [])
  return (
    <div className="ui-ov" style={styles.ov} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ui-mo" style={{ ...styles.mo, ...(wide ? { width:580 } : {}) }} onClick={(e) => e.stopPropagation()}>
        <div style={styles.hdr}>
          <div style={styles.htitle}>{title}</div>
          <button style={styles.close} onClick={onClose}>✕</button>
        </div>
        {children}
        {footer && <div style={{ display:'flex', justifyContent:'flex-end', gap:8, marginTop:18 }}>{footer}</div>}
      </div>
    </div>
  )
}
const styles = {
  ov: { position:'fixed', inset:0, background:'rgba(16,24,32,.48)', backdropFilter:'blur(3px)', WebkitBackdropFilter:'blur(3px)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:500 },
  mo: { background:'var(--s1)', border:'1px solid var(--bd)', borderRadius:18, padding:24, width:520, maxWidth:'96vw', maxHeight:'92vh', overflowY:'auto', overscrollBehavior:'contain', WebkitOverflowScrolling:'touch', boxShadow:'0 30px 70px -28px rgba(16,24,32,.5)' },
  hdr: { display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:18 },
  htitle: { fontFamily:'var(--font-display)', fontWeight:800, fontSize:18, letterSpacing:'-.01em', color:'var(--w)' },
  close: { background:'var(--s2)', border:'none', color:'var(--gl)', fontSize:13, cursor:'pointer', width:32, height:32, borderRadius:99, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0, fontFamily:'inherit' },
}

export function Empty({ icon, text }) {
  return (
    <div style={{ textAlign:'center', padding:'40px 18px', color:'var(--g)' }}>
      <div style={{ fontSize:34, marginBottom:10, opacity:.7 }}>{icon}</div>
      <p style={{ fontSize:13 }}>{text}</p>
    </div>
  )
}

export function Divider() {
  return <div style={{ height:1, background:'var(--bd)', margin:'14px 0' }} />
}

export function StatCard({ label, value, sub, color }) {
  return (
    <div style={{ background:'var(--s1)', border:'1px solid var(--bd)', borderRadius:16, padding:'18px 20px', boxShadow:'var(--sh-1)' }}>
      <div style={{ fontSize:12, color:'var(--g)', letterSpacing:'.2px', fontWeight:600 }}>{label}</div>
      <div style={{ fontFamily:'var(--font-display)', fontWeight:800, fontSize:32, color:color||'var(--w)', lineHeight:1.1, marginTop:6, letterSpacing:'-.02em' }}>{value}</div>
      {sub && <div style={{ fontSize:12, color:'var(--g)', marginTop:3 }}>{sub}</div>}
    </div>
  )
}

export function Tabs({ tabs, active, onChange }) {
  return (
    <div className="h-scroll" style={{ display:'flex', borderBottom:'1px solid var(--bd)', marginBottom:16, gap:2, overflowX:'auto', WebkitOverflowScrolling:'touch' }}>
      {tabs.map(t => (
        <div
          key={t.id}
          onClick={() => onChange(t.id)}
          className="ui-tab"
          style={{ padding:'10px 14px', fontSize:13, fontWeight:active===t.id?700:600, cursor:'pointer', marginBottom:-1, borderBottom:`2px solid ${active===t.id?'var(--cy)':'transparent'}`, color:active===t.id?'var(--cy)':'var(--gl)', transition:'color .15s', flexShrink:0, whiteSpace:'nowrap' }}
        >
          {t.label}
        </div>
      ))}
    </div>
  )
}
