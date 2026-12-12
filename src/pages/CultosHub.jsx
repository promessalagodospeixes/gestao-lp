import { useMemo, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { CalendarCheck2, Music4, Disc3, Mic2, ClipboardCheck } from 'lucide-react'
import EscalaCulto from './EscalaCulto.jsx'
import EscalaLouvor from './EscalaLouvor.jsx'
import Musicas from './Musicas.jsx'
import Pregacao from './Pregacao.jsx'
import { CultoChamada } from './Chamada.jsx'

// Hub de Cultos: tudo que envolve o culto num lugar só, em abas.
// Escala · Louvor · Músicas · Pregação · Presença
export default function CultosHub() {
  const { state } = useStore()
  const { membros } = state
  const [aba, setAba] = useState(() => localStorage.getItem('gestao-lp-cultos-aba') || 'escala')
  const troca = (id) => { setAba(id); localStorage.setItem('gestao-lp-cultos-aba', id) }

  const ativos = useMemo(() => (membros || []).filter(m => m.ativo !== false), [membros])
  const porId = useMemo(() => Object.fromEntries(ativos.map(m => [String(m.id), m])), [ativos])

  const TABS = [
    { id: 'escala', label: 'Escala', icon: CalendarCheck2 },
    { id: 'louvor', label: 'Louvor', icon: Music4 },
    { id: 'musicas', label: 'Músicas', icon: Disc3 },
    { id: 'pregacao', label: 'Pregação', icon: Mic2 },
    { id: 'presenca', label: 'Presença', icon: ClipboardCheck },
  ]

  return (
    <div>
      {/* barra de abas */}
      <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4, marginBottom: 18, borderBottom: '1px solid var(--bd)' }}>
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
      {aba === 'louvor' && <EscalaLouvor />}
      {aba === 'musicas' && <Musicas />}
      {aba === 'pregacao' && <Pregacao />}
      {aba === 'presenca' && <div style={{ maxWidth: 680, margin: '0 auto' }}><CultoChamada porId={porId} ativos={ativos} /></div>}
    </div>
  )
}
