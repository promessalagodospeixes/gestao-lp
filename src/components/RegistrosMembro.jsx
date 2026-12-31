// Registros do membro que a ficha oficial (Promessa Mais) também guarda:
// notificação ministerial, ordenação ministerial, histórico e processo disciplinar.
// Cada um pode ter vários lançamentos. Só pastor e secretário leem e escrevem
// (a trava é do servidor: tabela membros_registros em api/db.js).
import { useState, useEffect, useCallback } from 'react'
import { dbGet, dbInsert, dbUpdate, dbDelete } from '../lib/supabase.js'
import { Btn } from './UI.jsx'
import { Plus, Pencil, Trash2, ChevronDown, ChevronRight } from 'lucide-react'

const TIPOS = [
  {
    id: 'notificacao', nome: 'Notificação ministerial', rotTitulo: 'Situação',
    opcoes: ['Membro Ativo', 'Membro em Disciplina', 'Frequentador'], rotInicio: 'Início', rotTermino: 'Término', rotObs: 'Observação',
  },
  {
    id: 'ordenacao', nome: 'Ordenação ministerial', rotTitulo: 'Função',
    opcoes: ['Pastor Tempo Parcial', 'Pastor Tempo Integral', 'Missionária Tempo Parcial', 'Missionária Tempo Integral',
      'Presbítero', 'Diácono(isa)', 'Jubilado(a)'], rotInicio: 'Início', rotTermino: 'Término', rotObs: 'Observação',
  },
  { id: 'historico', nome: 'Histórico do membro', rotTitulo: 'Assunto', rotInicio: 'Data', rotObs: 'O que aconteceu' },
  { id: 'disciplina', nome: 'Processo disciplinar', rotTitulo: 'Assunto', rotInicio: 'Data da portaria', rotTermino: 'Conclusão', rotObs: 'Descrição' },
]

const dataBR = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '')
const campo = { width: '100%', boxSizing: 'border-box' }
const VAZIO = { titulo: '', inicio: '', termino: '', obs: '' }

export default function RegistrosMembro({ membroId, autor, aviso }) {
  const [lista, setLista] = useState(null)
  const [aberto, setAberto] = useState(null) // tipo aberto
  const [form, setForm] = useState(null) // { tipo, id?, ...campos }
  const [salvando, setSalvando] = useState(false)

  const carregar = useCallback(async () => {
    setLista(await dbGet('membros_registros', { membro_id: membroId }))
  }, [membroId])
  useEffect(() => { carregar() }, [carregar])

  const salvar = async (t) => {
    if (!form.titulo.trim() && !form.obs.trim()) { aviso('⚠ Preencha pelo menos um campo.'); return }
    setSalvando(true)
    const row = {
      membro_id: membroId, tipo: t.id, titulo: form.titulo.trim() || null,
      inicio: form.inicio || null, termino: form.termino || null, obs: form.obs.trim() || null,
    }
    const desc = `${t.nome} — membro ${membroId}`
    const r = form.id
      ? await dbUpdate('membros_registros', form.id, row, desc)
      : await dbInsert('membros_registros', { ...row, criado_por: autor || null }, desc)
    setSalvando(false)
    if (!r || r._err) { aviso('⚠ Não consegui salvar. Tente de novo.'); return }
    setForm(null); aviso('✅ Registro salvo.'); carregar()
  }
  const apagar = async (t, r) => {
    if (!window.confirm(`Apagar este registro de "${t.nome}"?`)) return
    if (!(await dbDelete('membros_registros', r.id, `${t.nome} — membro ${membroId}`))) { aviso('⚠ Não consegui apagar.'); return }
    carregar()
  }

  return (
    <div style={{ marginTop: 18 }}>
      <div style={{ fontSize: 10.5, fontWeight: 800, color: 'var(--cy)', textTransform: 'uppercase', letterSpacing: '.07em', paddingBottom: 5, borderBottom: '1px solid var(--bd)' }}>
        Registros do membro
      </div>
      <div style={{ fontSize: 11, color: 'var(--g)', margin: '6px 0 10px' }}>
        Só o pastor e o secretário veem esta parte. Cada registro é gravado na hora, sem precisar do "Salvar" lá embaixo.
      </div>
      {lista === null && <div style={{ fontSize: 12, color: 'var(--g)' }}>Carregando…</div>}
      {lista !== null && TIPOS.map((t) => {
        const itens = lista.filter((r) => r.tipo === t.id).sort((a, b) => String(b.inicio || '').localeCompare(String(a.inicio || '')))
        const on = aberto === t.id
        const editando = form && form.tipo === t.id
        return (
          <div key={t.id} style={{ border: '1px solid var(--bd)', borderRadius: 12, marginBottom: 8, overflow: 'hidden' }}>
            <div onClick={() => { setAberto(on ? null : t.id); setForm(null) }}
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '11px 12px', cursor: 'pointer', background: on ? 'var(--s2)' : 'transparent' }}>
              {on ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--w)', flex: 1 }}>{t.nome}</span>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: itens.length ? 'var(--cy)' : 'var(--g)' }}>{itens.length || 'nenhum'}</span>
            </div>
            {on && (
              <div style={{ padding: 12, borderTop: '1px solid var(--bd)' }}>
                {itens.map((r) => (
                  <div key={r.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '8px 0', borderBottom: '1px solid var(--bd)' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--w)', wordBreak: 'break-word' }}>{r.titulo || '—'}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--g)' }}>
                        {[r.inicio && `${t.rotInicio}: ${dataBR(r.inicio)}`, t.rotTermino && r.termino && `${t.rotTermino}: ${dataBR(r.termino)}`].filter(Boolean).join(' · ')}
                      </div>
                      {r.obs && <div style={{ fontSize: 12.5, color: 'var(--tx)', marginTop: 3, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{r.obs}</div>}
                    </div>
                    <Btn variant="outline" size="xs" onClick={() => setForm({ tipo: t.id, id: r.id, titulo: r.titulo || '', inicio: String(r.inicio || '').slice(0, 10), termino: String(r.termino || '').slice(0, 10), obs: r.obs || '' })}><Pencil size={13} /></Btn>
                    <Btn variant="danger" size="xs" onClick={() => apagar(t, r)}><Trash2 size={13} /></Btn>
                  </div>
                ))}
                {!editando && (
                  <div style={{ marginTop: itens.length ? 10 : 0 }}>
                    <Btn variant="outline" size="sm" onClick={() => setForm({ tipo: t.id, ...VAZIO })}><Plus size={14} /> Adicionar</Btn>
                  </div>
                )}
                {editando && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,170px),1fr))', gap: 10, marginTop: 10, background: 'var(--s2)', borderRadius: 10, padding: 12 }}>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label style={{ fontSize: 11.5 }}>{t.rotTitulo}</label>
                      {t.opcoes
                        ? <select style={campo} value={form.titulo} onChange={(e) => setForm({ ...form, titulo: e.target.value })}><option value="">— escolha —</option>{t.opcoes.map((x) => <option key={x}>{x}</option>)}</select>
                        : <input style={campo} value={form.titulo} maxLength={160} onChange={(e) => setForm({ ...form, titulo: e.target.value })} />}
                    </div>
                    <div>
                      <label style={{ fontSize: 11.5 }}>{t.rotInicio}</label>
                      <input type="date" style={campo} value={form.inicio} onChange={(e) => setForm({ ...form, inicio: e.target.value })} />
                    </div>
                    {t.rotTermino && (
                      <div>
                        <label style={{ fontSize: 11.5 }}>{t.rotTermino}</label>
                        <input type="date" style={campo} value={form.termino} onChange={(e) => setForm({ ...form, termino: e.target.value })} />
                      </div>
                    )}
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label style={{ fontSize: 11.5 }}>{t.rotObs}</label>
                      <textarea style={{ ...campo, minHeight: 64, resize: 'vertical' }} value={form.obs} maxLength={3000} onChange={(e) => setForm({ ...form, obs: e.target.value })} />
                    </div>
                    <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                      <Btn variant="outline" size="sm" onClick={() => setForm(null)}>Cancelar</Btn>
                      <Btn size="sm" onClick={() => salvar(t)} disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar registro'}</Btn>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
