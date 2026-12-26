import { useState } from 'react'
import { CalendarCheck2, Mic2 } from 'lucide-react'
import EscalaCulto from './EscalaCulto.jsx'
import Pregacao from './Pregacao.jsx'

// Hub de Cultos: tudo que envolve o culto num lugar só, em abas.
// Registro de Culto (escala + presença no mesmo dia) · Pregação
export default function CultosHub() {
  const [aba, setAba] = useState(() => localStorage.getItem('gestao-lp-cultos-aba') || 'escala')
  const troca = (id) => { setAba(id); localStorage.setItem('gestao-lp-cultos-aba', id) }

  const TABS = [
    { id: 'escala', label: 'Registro de Culto', icon: CalendarCheck2 },
    { id: 'pregacao', label: 'Pregação', icon: Mic2 },
  ]

  return (
    <div>
      {/* barra de abas */}
      <div className="h-scroll" style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4, marginBottom: 18, borderBottom: '1px solid var(--bd)' }}>
        {TABS.map(t => {
          const on = aba === t.id
          const Ic = t.icon
          return (
            <button key={t.id} onClick={() => troca(t.id)} style={{
              display: 'flex', alignItems: 'center', gap: 7, background: 'transparent', border: 'none',
              borderBottom: `2px solid ${on ? 'var(--cy)' : 'transparent'}`, color: on ? 'var(--cy)' : 'var(--g)',
              fontWeight: 700, fontSize: 13.5, padding: '9px 12px', cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap', flexShrink: 0,
            }}><Ic size={16} /> {t.label}</button>
          )
        })}
      </div>

      {aba === 'escala' && <EscalaCulto />}
      {aba === 'pregacao' && <Pregacao />}
    </div>
  )
}
