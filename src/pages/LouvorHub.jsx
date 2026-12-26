import { useState } from 'react'
import { Music4, Disc3 } from 'lucide-react'
import EscalaLouvor from './EscalaLouvor.jsx'
import Musicas from './Musicas.jsx'

// Equipe de Louvor: área própria, separada de Culto. Abas: Escala + Músicas.
export default function LouvorHub() {
  const [aba, setAba] = useState(() => localStorage.getItem('gestao-lp-louvor-aba') || 'escala')
  const troca = (id) => { setAba(id); localStorage.setItem('gestao-lp-louvor-aba', id) }
  const TABS = [
    { id: 'escala', label: 'Escala', icon: Music4 },
    { id: 'musicas', label: 'Músicas', icon: Disc3 },
  ]
  return (
    <div>
      <div className="h-scroll" style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4, marginBottom: 18, borderBottom: '1px solid var(--bd)' }}>
        {TABS.map(t => {
          const on = aba === t.id; const Ic = t.icon
          return (
            <button key={t.id} onClick={() => troca(t.id)} style={{
              display: 'flex', alignItems: 'center', gap: 7, background: 'transparent', border: 'none',
              borderBottom: `2px solid ${on ? 'var(--cy)' : 'transparent'}`, color: on ? 'var(--cy)' : 'var(--g)',
              fontWeight: 700, fontSize: 13.5, padding: '9px 12px', cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap', flexShrink: 0,
            }}><Ic size={16} /> {t.label}</button>
          )
        })}
      </div>
      {aba === 'escala' && <EscalaLouvor />}
      {aba === 'musicas' && <Musicas />}
    </div>
  )
}
