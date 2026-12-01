import { useEffect, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { dbGet, dbUpdate, dbDelete } from '../lib/supabase.js'
import { Btn, Empty } from '../components/UI.jsx'
import { HeartHandshake, Check, EyeOff, Globe, Archive, Trash2, User } from 'lucide-react'

// Mural de Oração — moderação. Os pedidos chegam do site como "novo" (privados).
// Aqui o pastor/secretário libera para o site (público), escolhe mostrar o nome
// ou não, arquiva ou exclui. Nada vai ao site sozinho.

function quando(iso) {
  try {
    const d = new Date(iso)
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) +
      ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  } catch { return '' }
}

export default function MuralOracao() {
  const { dispatch } = useStore()
  const [pedidos, setPedidos] = useState(null)
  const [salvando, setSalvando] = useState(null)

  const carregar = async () => {
    const r = await dbGet('pedidos_oracao')
    setPedidos((r || []).sort((a, b) => new Date(b.criado_em) - new Date(a.criado_em)))
  }
  useEffect(() => { carregar() }, [])

  const patch = async (p, dados, msg) => {
    setSalvando(p.id)
    const r = await dbUpdate('pedidos_oracao', p.id, dados, `Oração: ${(p.pedido || '').slice(0, 30)}`)
    setSalvando(null)
    if (r && !r._err) {
      setPedidos((l) => l.map((x) => (x.id === p.id ? { ...x, ...dados } : x)))
      if (msg) dispatch({ type: 'TOAST', value: msg })
    } else dispatch({ type: 'TOAST', value: '⚠ Não consegui salvar.' })
  }

  const excluir = async (p) => {
    if (!window.confirm('Excluir este pedido de oração de vez? Não dá pra desfazer.')) return
    const ok = await dbDelete('pedidos_oracao', p.id, 'Pedido de oração excluído')
    if (ok) { setPedidos((l) => l.filter((x) => x.id !== p.id)); dispatch({ type: 'TOAST', value: '🗑 Pedido excluído.' }) }
  }

  if (pedidos === null) return <div style={{ color: 'var(--g)', padding: 20 }}>Carregando pedidos…</div>

  const novos = pedidos.filter((p) => p.status === 'novo')
  const noMural = pedidos.filter((p) => p.status === 'aprovado' && p.publico)
  const arquivados = pedidos.filter((p) => p.status === 'arquivado' || (p.status === 'aprovado' && !p.publico))

  const Card = ({ p, zona }) => (
    <div style={{ background: 'var(--s1)', border: '1px solid var(--bd)', borderRadius: 10, padding: '12px 14px', marginBottom: 10 }}>
      <div style={{ fontSize: 13.5, color: 'var(--tx)', lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{p.pedido}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', margin: '9px 0 11px', fontSize: 11.5, color: 'var(--g)' }}>
        <span><User size={12} style={{ verticalAlign: -2 }} /> {p.nome || 'Anônimo'}</span>
        {p.contato && <span>📱 {p.contato}</span>}
        <span>🕒 {quando(p.criado_em)}</span>
        {p.oracoes > 0 && <span style={{ color: 'var(--grn)' }}>🙏 {p.oracoes} orando</span>}
      </div>

      {zona === 'novo' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <Btn size="xs" variant="green" disabled={salvando === p.id}
            onClick={() => patch(p, { status: 'aprovado', publico: true, mostrar_nome: !!p.nome, aprovado_em: new Date().toISOString() }, '✅ No mural do site!')}>
            <Globe size={13} /> Pôr no site
          </Btn>
          <Btn size="xs" variant="outline" disabled={salvando === p.id}
            onClick={() => patch(p, { status: 'arquivado' }, '📥 Guardado (só interno).')}>
            <Archive size={13} /> Só interno
          </Btn>
          <Btn size="xs" variant="danger" onClick={() => excluir(p)}><Trash2 size={13} /></Btn>
        </div>
      )}

      {zona === 'mural' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--gl)', cursor: 'pointer' }}>
            <input type="checkbox" checked={!!p.mostrar_nome} disabled={!p.nome}
              onChange={(e) => patch(p, { mostrar_nome: e.target.checked })} />
            Mostrar o nome {p.nome ? `(${String(p.nome).split(' ')[0]})` : '(sem nome)'}
          </label>
          <Btn size="xs" variant="outline" disabled={salvando === p.id}
            onClick={() => patch(p, { publico: false, status: 'arquivado' }, '🙈 Tirado do site.')}>
            <EyeOff size={13} /> Tirar do site
          </Btn>
          <Btn size="xs" variant="danger" onClick={() => excluir(p)}><Trash2 size={13} /></Btn>
        </div>
      )}

      {zona === 'arquivado' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <Btn size="xs" variant="wa" disabled={salvando === p.id}
            onClick={() => patch(p, { status: 'aprovado', publico: true, mostrar_nome: !!p.nome, aprovado_em: new Date().toISOString() }, '✅ No mural do site!')}>
            <Globe size={13} /> Pôr no site
          </Btn>
          <Btn size="xs" variant="danger" onClick={() => excluir(p)}><Trash2 size={13} /></Btn>
        </div>
      )}
    </div>
  )

  const Secao = ({ titulo, cor, itens, zona, vazio }) => (
    <div style={{ marginBottom: 26 }}>
      <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase', color: cor, marginBottom: 10 }}>
        {titulo} <span style={{ color: 'var(--g)' }}>· {itens.length}</span>
      </div>
      {itens.length === 0
        ? <div style={{ fontSize: 12.5, color: 'var(--g)', fontStyle: 'italic', paddingBottom: 6 }}>{vazio}</div>
        : itens.map((p) => <Card key={p.id} p={p} zona={zona} />)}
    </div>
  )

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <HeartHandshake size={22} style={{ color: 'var(--cy)' }} />
        <h1 style={{ fontSize: 20, fontWeight: 800, color: 'var(--w)', margin: 0 }}>Mural de Oração</h1>
      </div>
      <p style={{ fontSize: 12.5, color: 'var(--g)', lineHeight: 1.6, margin: '0 0 20px', maxWidth: 560 }}>
        Pedidos enviados pelo site. Eles chegam aqui <strong>em primeiro lugar</strong> — nada aparece no site
        sem você liberar. Ao pôr no site, mostra o pedido e, se você deixar, o primeiro nome (nunca o contato).
      </p>

      {pedidos.length === 0
        ? <Empty icon="🙏" text="Nenhum pedido de oração recebido ainda." />
        : <>
            <Secao titulo="🆕 Novos (aguardando você)" cor="var(--cy)" itens={novos} zona="novo"
              vazio="Nenhum pedido novo no momento." />
            <Secao titulo="🌐 No mural do site" cor="var(--grn)" itens={noMural} zona="mural"
              vazio="Nenhum pedido aparecendo no site." />
            <Secao titulo="🗄 Arquivados (só internos)" cor="var(--g)" itens={arquivados} zona="arquivado"
              vazio="Nada arquivado." />
          </>}
    </div>
  )
}
