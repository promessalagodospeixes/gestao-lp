// Espaço de Trabalho — um quadro por evento/assunto da igreja.
// Dentro de cada espaço: pessoas puxadas, tarefas (A fazer / Fazendo / Pronto),
// conversa e arquivos (foto e PDF).
// Quem vê: pastor e secretário veem todos; os demais só os espaços em que estão.
// (A regra mora no servidor — api/_espaco.js. Esta tela só mostra o que voltou.)
import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { useStore } from '../lib/store.jsx'
import { espaco } from '../lib/supabase.js'
import { primeiroUltimo, normalizar } from '../lib/utils.js'
import { lerAnexo, abrirPdf, corrigeAnexo, ehPdfAnexo, tamanhoLegivel } from '../lib/anexo.js'
import { Card, CardBody, Btn, Modal, Tag, Empty, Tabs } from '../components/UI.jsx'
import {
  Plus, ArrowLeft, CalendarDays, Users, Paperclip, Send, Trash2, Pencil, Check, ChevronRight,
  FileText, Image as ImageIcon, ListChecks, MessageCircle, FolderOpen, X, Search, CircleCheck, RotateCcw,
} from 'lucide-react'

const COLUNAS = [
  { id: 'fazer', nome: 'A fazer', cor: 'var(--gl)' },
  { id: 'fazendo', nome: 'Fazendo', cor: 'var(--yel)' },
  { id: 'pronto', nome: 'Pronto', cor: 'var(--grn)' },
]

const hojeISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) }
const dataBR = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '')
const diasAte = (iso) => {
  if (!iso) return null
  const a = new Date(String(iso).slice(0, 10) + 'T12:00:00'), b = new Date(hojeISO() + 'T12:00:00')
  return Math.round((a - b) / 86400000)
}
const quando = (iso) => {
  const d = diasAte(iso)
  if (d == null) return ''
  if (d === 0) return 'é hoje'
  if (d === 1) return 'é amanhã'
  if (d > 1) return `faltam ${d} dias`
  if (d === -1) return 'foi ontem'
  return `há ${-d} dias`
}
const horaBR = (iso) => {
  try {
    const d = new Date(iso)
    const dia = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
    return `${dia} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
  } catch { return '' }
}

const campo = { width: '100%', background: 'var(--field)', border: '1px solid var(--bd)', borderRadius: 10, padding: '10px 12px', fontSize: 14, color: 'var(--w)', fontFamily: 'inherit', boxSizing: 'border-box' }
const rotulo = { fontSize: 12, color: 'var(--gl)', fontWeight: 600, display: 'block', marginBottom: 5 }

export default function EspacoTrabalho() {
  const { state, dispatch } = useStore()
  const aviso = useCallback((t) => dispatch({ type: 'TOAST', value: t }), [dispatch])
  const [dados, setDados] = useState(null) // { quadros, minhas, eu, podeCriar }
  const [erro, setErro] = useState('')
  const [aberto, setAberto] = useState(null) // id do espaço aberto
  const [filtro, setFiltro] = useState('ativo')
  const [editando, setEditando] = useState(null) // null | {} (novo) | quadro

  const carregar = useCallback(async () => {
    const r = await espaco('et_listar')
    if (r?.erro) { setErro(r.erro); return }
    setErro(''); setDados(r)
  }, [])
  useEffect(() => { carregar() }, [carregar])

  const pessoas = useMemo(() => (state.membros || []).slice().sort((a, b) => a.nome.localeCompare(b.nome)), [state.membros])
  const nomeDe = useCallback((id) => {
    const m = pessoas.find((p) => Number(p.id) === Number(id))
    return m ? (m.nome_exibicao || primeiroUltimo(m.nome)) : '—'
  }, [pessoas])

  if (aberto) {
    return <Quadro id={aberto} pessoas={pessoas} nomeDe={nomeDe} aviso={aviso} lideranca={state.lideranca || []}
      voltar={() => { setAberto(null); carregar() }} />
  }

  if (erro) return <Card><CardBody><Empty icon="⚠" text={erro} /></CardBody></Card>
  if (!dados) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--g)', fontSize: 13 }}>Carregando…</div>

  const lista = dados.quadros.filter((q) => q.status === filtro)
  const nConcl = dados.quadros.filter((q) => q.status === 'concluido').length

  return (
    <div style={{ maxWidth: 1100, margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontSize: 13, color: 'var(--gl)', lineHeight: 1.5 }}>
            Cada evento ou assunto da igreja tem o seu espaço: quem está envolvido, o que precisa ser feito e a conversa — tudo num lugar só.
          </div>
        </div>
        {dados.podeCriar && <Btn size="md" onClick={() => setEditando({})}><Plus size={16} /> Novo espaço</Btn>}
      </div>

      {dados.minhas.length > 0 && (
        <Card style={{ borderRadius: 18, marginBottom: 16, borderColor: 'var(--cgl)' }}>
          <CardBody style={{ padding: 16 }}>
            <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--w)', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
              <ListChecks size={17} style={{ color: 'var(--cy)' }} /> Minhas tarefas
              <span style={{ background: 'var(--cy)', color: '#fff', borderRadius: 99, fontSize: 11, padding: '1px 8px' }}>{dados.minhas.length}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {dados.minhas.slice(0, 8).map((t) => {
                const d = diasAte(t.prazo)
                return (
                  <div key={t.id} onClick={() => setAberto(t.quadro_id)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', background: 'var(--s2)', borderRadius: 12, cursor: 'pointer' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--w)', wordBreak: 'break-word' }}>{t.titulo}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--g)', marginTop: 2 }}>{t.quadro_titulo}</div>
                    </div>
                    {t.prazo && <span style={{ fontSize: 11.5, fontWeight: 700, color: d < 0 ? 'var(--red)' : d <= 2 ? 'var(--yel)' : 'var(--gl)', whiteSpace: 'nowrap' }}>{d < 0 ? 'atrasada' : dataBR(t.prazo).slice(0, 5)}</span>}
                    <ChevronRight size={16} style={{ color: 'var(--g)', flexShrink: 0 }} />
                  </div>
                )
              })}
            </div>
          </CardBody>
        </Card>
      )}

      {nConcl > 0 && (
        <Tabs active={filtro} onChange={setFiltro} tabs={[{ id: 'ativo', label: 'Em andamento' }, { id: 'concluido', label: `Concluídos (${nConcl})` }]} />
      )}

      {lista.length === 0 ? (
        <Card style={{ borderRadius: 18 }}><CardBody>
          <Empty icon="🗂️" text={filtro === 'concluido' ? 'Nenhum espaço concluído.' : (dados.podeCriar ? 'Nenhum espaço aberto ainda. Toque em "Novo espaço" para começar.' : 'Você ainda não foi incluído em nenhum espaço de trabalho.')} />
        </CardBody></Card>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(270px,1fr))', gap: 14 }}>
          {lista.map((q) => {
            const pct = q.total ? Math.round((q.prontas / q.total) * 100) : 0
            const d = diasAte(q.data_evento)
            // quem abriu também conta, mesmo sem estar na lista de puxados
            const nPessoas = new Set([...q.participantes, Number(q.criado_por_id)].filter(Boolean)).size
            return (
              <div key={q.id} onClick={() => setAberto(q.id)} className="et-card"
                style={{ background: 'var(--s1)', border: '1px solid var(--bd)', borderRadius: 18, padding: 18, cursor: 'pointer', boxShadow: 'var(--sh-1)', display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                  <div style={{ flex: 1, minWidth: 0, fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: 17, color: 'var(--w)', lineHeight: 1.25, wordBreak: 'break-word' }}>{q.titulo}</div>
                  {q.status === 'concluido' && <Tag color="green">Concluído</Tag>}
                </div>
                {q.data_evento && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: 'var(--gl)' }}>
                    <CalendarDays size={15} style={{ color: 'var(--cy)' }} />
                    <b style={{ color: 'var(--tx)' }}>{dataBR(q.data_evento)}</b>
                    {q.status === 'ativo' && <span style={{ color: d != null && d >= 0 && d <= 7 ? 'var(--yel)' : 'var(--g)', fontWeight: 600 }}>· {quando(q.data_evento)}</span>}
                  </div>
                )}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--g)', marginBottom: 5 }}>
                    <span>{q.total ? `${q.prontas} de ${q.total} tarefas prontas` : 'Nenhuma tarefa ainda'}</span>
                    {q.total > 0 && <b style={{ color: 'var(--tx)' }}>{pct}%</b>}
                  </div>
                  <div style={{ height: 7, background: 'var(--s3)', borderRadius: 99, overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: pct === 100 ? 'var(--grn)' : 'var(--cy)', borderRadius: 99, transition: 'width .3s' }} />
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--g)' }}>
                  <Users size={14} /> {nPessoas} {nPessoas === 1 ? 'pessoa' : 'pessoas'}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {editando && (
        <ModalQuadro quadro={editando} pessoas={pessoas} lideranca={state.lideranca || []} eu={dados.eu} aviso={aviso}
          fechar={() => setEditando(null)}
          salvo={(q) => { setEditando(null); carregar(); if (!editando.id) setAberto(q.id) }} />
      )}
      <style>{`@media (hover:hover){.et-card{transition:transform .15s, box-shadow .15s}.et-card:hover{transform:translateY(-2px);box-shadow:var(--sh-2)}}`}</style>
    </div>
  )
}

// ─────────────────────────── Criar / editar o espaço ───────────────────────────
function ModalQuadro({ quadro, pessoas, lideranca, eu, aviso, fechar, salvo }) {
  const novo = !quadro.id
  const [f, setF] = useState({
    titulo: quadro.titulo || '', descricao: quadro.descricao || '', data_evento: quadro.data_evento ? String(quadro.data_evento).slice(0, 10) : '',
    status: quadro.status || 'ativo',
  })
  const [sel, setSel] = useState(() => new Set((quadro.participantes || []).map(Number)))
  const [busca, setBusca] = useState('')
  const [salvando, setSalvando] = useState(false)

  // "Puxar um ministério" = puxar quem lidera aquele ministério (cadastro de Liderança).
  const grupos = useMemo(() => {
    const mapa = new Map()
    for (const l of lideranca) {
      if (!l.ministerio || !l.membro_nome) continue
      const m = pessoas.find((p) => p.nome === l.membro_nome)
      if (!m) continue
      if (!mapa.has(l.ministerio)) mapa.set(l.ministerio, [])
      mapa.get(l.ministerio).push(Number(m.id))
    }
    return [...mapa.entries()].map(([nome, ids]) => ({ nome: nome.replace(/^Ministério (de |dos |das |do |da )?/i, '').replace(/\s*\(a\)/i, ''), ids }))
      .sort((a, b) => a.nome.localeCompare(b.nome))
  }, [lideranca, pessoas])

  const alternar = (id) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const puxarGrupo = (g) => setSel((s) => {
    const n = new Set(s); const todos = g.ids.every((i) => n.has(i))
    g.ids.forEach((i) => (todos ? n.delete(i) : n.add(i))); return n
  })
  const filtradas = pessoas.filter((p) => !busca || normalizar(p.nome).includes(normalizar(busca)))
  const escolhidas = pessoas.filter((p) => sel.has(Number(p.id)))

  const salvar = async () => {
    if (!f.titulo.trim()) { aviso('⚠ Dê um nome ao espaço.'); return }
    setSalvando(true)
    const r = await espaco('et_quadro_salvar', { id: quadro.id, ...f, participantes: [...sel] })
    setSalvando(false)
    if (r?.erro) { aviso('⚠ ' + r.erro); return }
    aviso(novo ? `✅ Espaço criado${r.avisados ? ` — ${r.avisados} pessoa(s) avisada(s) por e-mail` : ''}.` : `✅ Salvo${r.avisados ? ` — ${r.avisados} nova(s) pessoa(s) avisada(s) por e-mail` : ''}.`)
    salvo(r.quadro)
  }

  return (
    <Modal wide title={novo ? 'Novo espaço de trabalho' : 'Editar espaço'} onClose={fechar}
      footer={<><Btn variant="outline" size="md" onClick={fechar}>Cancelar</Btn><Btn size="md" onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : (novo ? 'Criar espaço' : 'Salvar')}</Btn></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div>
          <label style={rotulo}>Nome do evento ou assunto</label>
          <input style={campo} value={f.titulo} maxLength={120} placeholder="Ex.: Aniversário da igreja" onChange={(e) => setF({ ...f, titulo: e.target.value })} />
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 160px' }}>
            <label style={rotulo}>Data (se tiver)</label>
            <input type="date" style={campo} value={f.data_evento} onChange={(e) => setF({ ...f, data_evento: e.target.value })} />
          </div>
          {!novo && (
            <div style={{ flex: '1 1 160px' }}>
              <label style={rotulo}>Situação</label>
              <select style={campo} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
                <option value="ativo">Em andamento</option>
                <option value="concluido">Concluído</option>
              </select>
            </div>
          )}
        </div>
        <div>
          <label style={rotulo}>Do que se trata (opcional)</label>
          <textarea style={{ ...campo, minHeight: 70, resize: 'vertical' }} value={f.descricao} maxLength={2000} onChange={(e) => setF({ ...f, descricao: e.target.value })} />
        </div>

        <div>
          <label style={rotulo}>Quem participa {sel.size > 0 && <span style={{ color: 'var(--cy)' }}>· {sel.size} escolhida(s)</span>}</label>
          {grupos.length > 0 && (
            <div style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 11.5, color: 'var(--g)', marginBottom: 6 }}>Puxar o líder de um ministério:</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {grupos.map((g) => {
                  const on = g.ids.every((i) => sel.has(i))
                  return <button key={g.nome} type="button" onClick={() => puxarGrupo(g)}
                    style={{ border: `1px solid ${on ? 'var(--cy)' : 'var(--bd)'}`, background: on ? 'var(--cdim)' : 'var(--s1)', color: on ? 'var(--cy)' : 'var(--tx)', borderRadius: 99, padding: '6px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
                    {on && '✓ '}{g.nome}</button>
                })}
              </div>
            </div>
          )}
          {escolhidas.length > 0 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
              {escolhidas.map((p) => (
                <span key={p.id} onClick={() => alternar(Number(p.id))} style={{ background: 'var(--cdim)', color: 'var(--cy)', borderRadius: 99, padding: '5px 10px', fontSize: 12, fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  {p.nome_exibicao || primeiroUltimo(p.nome)} <X size={12} />
                </span>
              ))}
            </div>
          )}
          <div style={{ position: 'relative', marginBottom: 8 }}>
            <Search size={15} style={{ position: 'absolute', left: 11, top: 12, color: 'var(--g)' }} />
            <input style={{ ...campo, paddingLeft: 34 }} placeholder="Buscar pessoa pelo nome…" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
          <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--bd)', borderRadius: 12 }}>
            {filtradas.map((p) => {
              const on = sel.has(Number(p.id))
              return (
                <div key={p.id} onClick={() => alternar(Number(p.id))} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderBottom: '1px solid var(--bd)', cursor: 'pointer', background: on ? 'var(--cdim)' : 'transparent' }}>
                  <span style={{ width: 20, height: 20, borderRadius: 6, border: `2px solid ${on ? 'var(--cy)' : 'var(--bd)'}`, background: on ? 'var(--cy)' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{on && <Check size={13} color="#fff" strokeWidth={3} />}</span>
                  <span style={{ fontSize: 13, color: 'var(--w)', wordBreak: 'break-word' }}>{p.nome}{Number(p.id) === Number(eu) && <span style={{ color: 'var(--g)' }}> (você)</span>}</span>
                </div>
              )
            })}
            {filtradas.length === 0 && <div style={{ padding: 14, fontSize: 12.5, color: 'var(--g)', textAlign: 'center' }}>Ninguém com esse nome.</div>}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--g)', marginTop: 8, lineHeight: 1.5 }}>
            Só quem estiver marcado aqui enxerga este espaço (além do pastor e do secretário). Quem for incluído recebe um e-mail avisando.
          </div>
        </div>
      </div>
    </Modal>
  )
}

// ─────────────────────────── Um espaço aberto ───────────────────────────
function Quadro({ id, pessoas, nomeDe, aviso, lideranca, voltar }) {
  const [d, setD] = useState(null) // { quadro, tarefas, mensagens, anexos, eu }
  const [erro, setErro] = useState('')
  const [aba, setAba] = useState('tarefas')
  const [editar, setEditar] = useState(false)
  const [tarefa, setTarefa] = useState(null) // null | {} (nova) | tarefa
  const [ver, setVer] = useState(null) // { arquivo, nome } em tela cheia

  const carregar = useCallback(async () => {
    const r = await espaco('et_abrir', { quadro_id: id })
    if (r?.erro) { setErro(r.erro); return }
    setErro(''); setD(r)
  }, [id])
  useEffect(() => { carregar() }, [carregar])

  // Abre um anexo: foto na própria tela; PDF em aba nova (se o navegador barrar, mostra aqui).
  const abrirAnexo = useCallback(async (a) => {
    aviso('Abrindo o arquivo…')
    const r = await espaco('et_anexo', { quadro_id: id, id: a.id })
    if (r?.erro || !r?.arquivo) { aviso('⚠ Não consegui abrir o arquivo.'); return }
    const arq = corrigeAnexo(r.arquivo)
    if (ehPdfAnexo(arq) && abrirPdf(arq)) return
    setVer({ arquivo: arq, nome: r.nome })
  }, [id, aviso])

  const apagarAnexo = async (a) => {
    if (!window.confirm(`Apagar o arquivo "${a.nome}"?`)) return
    const r = await espaco('et_anexo_apagar', { quadro_id: id, id: a.id })
    if (r?.erro) { aviso('⚠ ' + r.erro); return }
    carregar()
  }

  if (erro) return (
    <div>
      <Btn variant="outline" onClick={voltar}><ArrowLeft size={15} /> Voltar</Btn>
      <Card style={{ marginTop: 12 }}><CardBody><Empty icon="⚠" text={erro} /></CardBody></Card>
    </div>
  )
  if (!d) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--g)', fontSize: 13 }}>Carregando…</div>

  const q = d.quadro
  const eu = Number(d.eu)
  // quem pode receber tarefa: os puxados + quem abriu
  const idsDentro = [...new Set([...q.participantes, Number(q.criado_por_id)].filter(Boolean))]
  const dentro = pessoas.filter((p) => idsDentro.includes(Number(p.id)))
  const prontas = d.tarefas.filter((t) => t.status === 'pronto').length
  const msgsGerais = d.mensagens.filter((m) => !m.tarefa_id)

  const apagarQuadro = async () => {
    if (!window.confirm(`Apagar o espaço "${q.titulo}" inteiro?\n\nAs tarefas, a conversa e os arquivos vão junto e não tem como desfazer.`)) return
    const r = await espaco('et_quadro_apagar', { id: q.id })
    if (r?.erro) { aviso('⚠ ' + r.erro); return }
    aviso('Espaço apagado.'); voltar()
  }

  return (
    <div style={{ maxWidth: 1100, margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <Btn variant="outline" onClick={voltar}><ArrowLeft size={15} /> Espaços</Btn>
        <div style={{ flex: 1 }} />
        {q.gerencio && <Btn variant="outline" onClick={() => setEditar(true)}><Pencil size={14} /> Editar</Btn>}
        {q.gerencio && <Btn variant="danger" onClick={apagarQuadro}><Trash2 size={14} /></Btn>}
      </div>

      <Card style={{ borderRadius: 18, marginBottom: 14 }}>
        <CardBody style={{ padding: 18 }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 180, fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: 22, color: 'var(--w)', lineHeight: 1.2, wordBreak: 'break-word' }}>{q.titulo}</div>
            {q.status === 'concluido' && <Tag color="green">Concluído</Tag>}
          </div>
          {q.data_evento && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, color: 'var(--gl)', marginTop: 8 }}>
              <CalendarDays size={16} style={{ color: 'var(--cy)' }} /> <b style={{ color: 'var(--tx)' }}>{dataBR(q.data_evento)}</b>
              {q.status === 'ativo' && <span>· {quando(q.data_evento)}</span>}
            </div>
          )}
          {q.descricao && <div style={{ fontSize: 13.5, color: 'var(--tx)', marginTop: 10, lineHeight: 1.55, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{q.descricao}</div>}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12 }}>
            {dentro.map((p) => (
              <span key={p.id} style={{ background: 'var(--s2)', border: '1px solid var(--bd)', borderRadius: 99, padding: '4px 10px', fontSize: 12, color: 'var(--tx)', fontWeight: 600 }}>
                {p.nome_exibicao || primeiroUltimo(p.nome)}{Number(p.id) === Number(q.criado_por_id) && <span style={{ color: 'var(--g)', fontWeight: 500 }}> · abriu</span>}
              </span>
            ))}
            {dentro.length === 0 && <span style={{ fontSize: 12.5, color: 'var(--g)' }}>Ninguém foi puxado ainda.{q.gerencio && ' Toque em Editar para incluir as pessoas.'}</span>}
          </div>
        </CardBody>
      </Card>

      <Tabs active={aba} onChange={setAba} tabs={[
        { id: 'tarefas', label: `Tarefas${d.tarefas.length ? ` (${prontas}/${d.tarefas.length})` : ''}` },
        { id: 'conversa', label: `Conversa${msgsGerais.length ? ` (${msgsGerais.length})` : ''}` },
        { id: 'arquivos', label: `Arquivos${d.anexos.length ? ` (${d.anexos.length})` : ''}` },
      ]} />

      {aba === 'tarefas' && (
        <Tarefas d={d} nomeDe={nomeDe} eu={eu} aviso={aviso} recarregar={carregar} abrir={setTarefa} />
      )}
      {aba === 'conversa' && (
        <Conversa quadroId={id} mensagens={msgsGerais} anexos={d.anexos} eu={eu} gerencio={q.gerencio} nomeDe={nomeDe} aviso={aviso}
          recarregar={carregar} abrirAnexo={abrirAnexo} />
      )}
      {aba === 'arquivos' && (
        <Arquivos quadroId={id} anexos={d.anexos} tarefas={d.tarefas} eu={eu} gerencio={q.gerencio} aviso={aviso}
          recarregar={carregar} abrirAnexo={abrirAnexo} apagarAnexo={apagarAnexo} />
      )}

      {editar && (
        <ModalQuadro quadro={q} pessoas={pessoas} lideranca={lideranca} eu={eu} aviso={aviso}
          fechar={() => setEditar(false)} salvo={() => { setEditar(false); carregar() }} />
      )}
      {tarefa && (
        <ModalTarefa quadroId={id} tarefa={tarefa} dentro={dentro} d={d} eu={eu} gerencio={q.gerencio} nomeDe={nomeDe} aviso={aviso}
          abrirAnexo={abrirAnexo} apagarAnexo={apagarAnexo}
          fechar={() => setTarefa(null)} salvo={() => { setTarefa(null); carregar() }} recarregar={carregar} />
      )}

      {ver && (
        <div onClick={() => setVer(null)} style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,.9)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 16, cursor: 'zoom-out' }}>
          {ehPdfAnexo(ver.arquivo)
            ? <iframe title={ver.nome || 'arquivo'} src={ver.arquivo} onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: 820, height: '88%', border: 'none', borderRadius: 8, background: '#fff' }} />
            : <img src={ver.arquivo} alt={ver.nome || 'arquivo'} style={{ maxWidth: '100%', maxHeight: '88%', objectFit: 'contain', borderRadius: 8 }} />}
          <div style={{ display: 'flex', gap: 10, marginTop: 12 }} onClick={(e) => e.stopPropagation()}>
            <a href={ver.arquivo} download={ver.nome || 'arquivo'} style={{ background: '#fff', color: '#141a21', borderRadius: 10, padding: '9px 16px', fontSize: 13, fontWeight: 700, textDecoration: 'none' }}>Baixar</a>
            <button onClick={() => setVer(null)} style={{ background: 'rgba(255,255,255,.14)', color: '#fff', border: 'none', borderRadius: 10, padding: '9px 16px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Fechar</button>
          </div>
        </div>
      )}
    </div>
  )
}

// ─────────────────────────── Tarefas ───────────────────────────
function Tarefas({ d, nomeDe, eu, aviso, recarregar, abrir }) {
  const [movendo, setMovendo] = useState(null)
  const mover = async (t, status, e) => {
    e.stopPropagation()
    setMovendo(t.id)
    const r = await espaco('et_tarefa_status', { quadro_id: d.quadro.id, id: t.id, status })
    setMovendo(null)
    if (r?.erro) { aviso('⚠ ' + r.erro); return }
    recarregar()
  }
  const nAnexos = (t) => d.anexos.filter((a) => a.tarefa_id === t.id).length
  const nMsgs = (t) => d.mensagens.filter((m) => m.tarefa_id === t.id && m.texto).length

  return (
    <div>
      <div style={{ marginBottom: 12 }}>
        <Btn size="md" onClick={() => abrir({})}><Plus size={16} /> Nova tarefa</Btn>
      </div>
      {d.tarefas.length === 0 && (
        <Card style={{ borderRadius: 18 }}><CardBody><Empty icon="📝" text="Nenhuma tarefa ainda. Comece listando o que precisa ser feito e quem cuida de cada coisa." /></CardBody></Card>
      )}
      {d.tarefas.length > 0 && (
        <div className="et-colunas">
          {COLUNAS.map((c) => {
            const itens = d.tarefas.filter((t) => t.status === c.id)
            return (
              <div key={c.id} style={{ background: 'var(--s2)', borderRadius: 16, padding: 10, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 6px 10px', fontSize: 12.5, fontWeight: 800, color: 'var(--tx)', textTransform: 'uppercase', letterSpacing: '.06em' }}>
                  <span style={{ width: 9, height: 9, borderRadius: 99, background: c.cor }} /> {c.nome}
                  <span style={{ color: 'var(--g)', fontWeight: 600 }}>{itens.length}</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {itens.map((t) => {
                    const dias = diasAte(t.prazo)
                    const atrasada = t.status !== 'pronto' && dias != null && dias < 0
                    const resp = (Array.isArray(t.responsaveis) ? t.responsaveis : []).map(Number)
                    const minha = resp.includes(eu)
                    const quem = resp.map((r) => (r === eu ? 'Você' : nomeDe(r)))
                    const posso = d.quadro.gerencio || minha || Number(t.criado_por_id) === eu
                    return (
                      <div key={t.id} onClick={() => abrir(t)} style={{ background: 'var(--s1)', border: `1px solid ${minha && t.status !== 'pronto' ? 'var(--cgl)' : 'var(--bd)'}`, borderRadius: 13, padding: 12, cursor: 'pointer', boxShadow: 'var(--sh-1)', opacity: movendo === t.id ? .5 : 1 }}>
                        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--w)', lineHeight: 1.35, wordBreak: 'break-word', textDecoration: t.status === 'pronto' ? 'line-through' : 'none', opacity: t.status === 'pronto' ? .65 : 1 }}>{t.titulo}</div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 8, fontSize: 11.5, color: 'var(--g)' }}>
                          <span style={{ fontWeight: 700, color: resp.length ? (minha ? 'var(--cy)' : 'var(--tx)') : 'var(--yel)' }}>{resp.length ? quem.join(', ') : 'Sem responsável'}</span>
                          {t.prazo && <span style={{ color: atrasada ? 'var(--red)' : 'var(--g)', fontWeight: atrasada ? 700 : 500 }}>{atrasada ? `atrasada (${dataBR(t.prazo).slice(0, 5)})` : `até ${dataBR(t.prazo).slice(0, 5)}`}</span>}
                          {nAnexos(t) > 0 && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><Paperclip size={12} />{nAnexos(t)}</span>}
                          {nMsgs(t) > 0 && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><MessageCircle size={12} />{nMsgs(t)}</span>}
                        </div>
                        {posso && <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                          {t.status === 'fazer' && <button style={acaoBtn} onClick={(e) => mover(t, 'fazendo', e)}>Comecei</button>}
                          {t.status !== 'pronto' && <button style={{ ...acaoBtn, background: 'rgba(30,135,93,.10)', color: 'var(--grn)', borderColor: 'rgba(30,135,93,.3)' }} onClick={(e) => mover(t, 'pronto', e)}><CircleCheck size={13} /> Pronto</button>}
                          {t.status === 'pronto' && <button style={acaoBtn} onClick={(e) => mover(t, 'fazer', e)}><RotateCcw size={12} /> Reabrir</button>}
                        </div>}
                      </div>
                    )
                  })}
                  {itens.length === 0 && <div style={{ fontSize: 12, color: 'var(--g)', padding: '6px 6px 10px' }}>—</div>}
                </div>
              </div>
            )
          })}
        </div>
      )}
      <style>{`.et-colunas{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;align-items:start}@media (max-width:820px){.et-colunas{grid-template-columns:1fr}}`}</style>
    </div>
  )
}
const botaoVaga = { width: 42, height: 42, flexShrink: 0, borderRadius: 10, border: '1px solid var(--bd)', background: 'var(--s1)', color: 'var(--g)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }
const acaoBtn = { display: 'inline-flex', alignItems: 'center', gap: 4, border: '1px solid var(--bd)', background: 'var(--s1)', color: 'var(--tx)', borderRadius: 9, padding: '6px 10px', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }

function ModalTarefa({ quadroId, tarefa, dentro, d, eu, gerencio, nomeDe, aviso, abrirAnexo, apagarAnexo, fechar, salvo, recarregar }) {
  const nova = !tarefa.id
  const [f, setF] = useState({
    titulo: tarefa.titulo || '', descricao: tarefa.descricao || '', responsaveis: (Array.isArray(tarefa.responsaveis) ? tarefa.responsaveis : []).map(Number),
    prazo: tarefa.prazo ? String(tarefa.prazo).slice(0, 10) : '', status: tarefa.status || 'fazer',
  })
  // "Quem faz": um campo por pessoa; o botão + abre mais um campo.
  const [vagas, setVagas] = useState(() => (f.responsaveis.length ? f.responsaveis.map(String) : ['']))
  const trocarVaga = (n, v) => setVagas(vagas.map((x, k) => (k === n ? v : x)))
  const [salvando, setSalvando] = useState(false)
  const msgs = nova ? [] : d.mensagens.filter((m) => m.tarefa_id === tarefa.id)
  const podeApagar = !nova && (gerencio || Number(tarefa.criado_por_id) === eu)
  // Todos veem; só mexe quem está na tarefa, quem criou ou quem cuida do espaço.
  const posso = nova || gerencio || Number(tarefa.criado_por_id) === eu || (Array.isArray(tarefa.responsaveis) ? tarefa.responsaveis : []).map(Number).includes(eu)

  const salvar = async () => {
    if (!f.titulo.trim()) { aviso('⚠ Escreva o que precisa ser feito.'); return }
    setSalvando(true)
    const r = await espaco('et_tarefa_salvar', { quadro_id: quadroId, id: tarefa.id, ...f, responsaveis: vagas.filter(Boolean).map(Number) })
    setSalvando(false)
    if (r?.erro) { aviso('⚠ ' + r.erro); return }
    aviso(`✅ Tarefa salva${r.avisados ? ` — ${r.avisados} pessoa(s) avisada(s) por e-mail` : ''}.`)
    salvo()
  }
  const apagar = async () => {
    if (!window.confirm('Apagar esta tarefa? Os comentários e arquivos dela vão junto.')) return
    const r = await espaco('et_tarefa_apagar', { quadro_id: quadroId, id: tarefa.id })
    if (r?.erro) { aviso('⚠ ' + r.erro); return }
    salvo()
  }

  return (
    <Modal wide title={nova ? 'Nova tarefa' : 'Tarefa'} onClose={fechar}
      footer={<>
        {podeApagar && <Btn variant="danger" size="md" onClick={apagar} style={{ marginRight: 'auto' }}><Trash2 size={14} /></Btn>}
        <Btn variant="outline" size="md" onClick={fechar}>Fechar</Btn>
        {posso && <Btn size="md" onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</Btn>}
      </>}>
      {!posso && <div style={{ background: 'var(--s2)', border: '1px solid var(--bd)', borderRadius: 10, padding: '9px 12px', fontSize: 12.5, color: 'var(--gl)', marginBottom: 12 }}>Você pode acompanhar esta tarefa. Só quem está nela (ou quem cuida do espaço) pode alterar e comentar.</div>}
      <fieldset disabled={!posso} style={{ border: 'none', padding: 0, margin: 0, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 13 }}>
        <div>
          <label style={rotulo}>O que precisa ser feito</label>
          <input style={campo} value={f.titulo} maxLength={160} placeholder="Ex.: Encomendar o bolo" onChange={(e) => setF({ ...f, titulo: e.target.value })} />
        </div>
        <div>
          <label style={rotulo}>Quem faz</label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {vagas.map((v, n) => (
              <div key={n} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <select style={{ ...campo, flex: 1 }} value={v} onChange={(e) => trocarVaga(n, e.target.value)}>
                  <option value="">— ninguém ainda —</option>
                  {dentro.filter((p) => String(p.id) === v || !vagas.includes(String(p.id))).map((p) => (
                    <option key={p.id} value={p.id}>{p.nome_exibicao || primeiroUltimo(p.nome)}{Number(p.id) === eu ? ' (você)' : ''}</option>
                  ))}
                </select>
                {vagas.length > 1 && (
                  <button type="button" title="tirar esta pessoa" onClick={() => setVagas(vagas.filter((_, k) => k !== n))} style={botaoVaga}><X size={17} /></button>
                )}
                {n === vagas.length - 1 && vagas.length < dentro.length && (
                  <button type="button" title="colocar mais uma pessoa" onClick={() => setVagas([...vagas, ''])} style={{ ...botaoVaga, borderColor: 'var(--cy)', color: 'var(--cy)' }}><Plus size={18} /></button>
                )}
              </div>
            ))}
          </div>
        </div>
        <div>
          <label style={rotulo}>Até quando</label>
          <input type="date" style={{ ...campo, maxWidth: 220 }} value={f.prazo} onChange={(e) => setF({ ...f, prazo: e.target.value })} />
        </div>
        <div>
          <label style={rotulo}>Situação</label>
          <div style={{ display: 'flex', gap: 6 }}>
            {COLUNAS.map((c) => (
              <button key={c.id} type="button" onClick={() => setF({ ...f, status: c.id })}
                style={{ flex: 1, border: `1px solid ${f.status === c.id ? 'var(--cy)' : 'var(--bd)'}`, background: f.status === c.id ? 'var(--cdim)' : 'var(--s1)', color: f.status === c.id ? 'var(--cy)' : 'var(--tx)', borderRadius: 10, padding: '9px 6px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>{c.nome}</button>
            ))}
          </div>
        </div>
        <div>
          <label style={rotulo}>Detalhes (opcional)</label>
          <textarea style={{ ...campo, minHeight: 70, resize: 'vertical' }} value={f.descricao} maxLength={2000} onChange={(e) => setF({ ...f, descricao: e.target.value })} />
        </div>

      </fieldset>
      <div style={{ marginTop: 13 }}>
        {nova
          ? <div style={{ fontSize: 12, color: 'var(--g)' }}>Depois de salvar, dá para abrir a tarefa e anexar foto ou PDF e deixar comentários.</div>
          : (
            <div>
              <label style={rotulo}>Comentários e arquivos desta tarefa</label>
              <Conversa compacta quadroId={quadroId} tarefaId={tarefa.id} mensagens={msgs} anexos={d.anexos} eu={eu} gerencio={gerencio}
                nomeDe={nomeDe} aviso={aviso} recarregar={recarregar} abrirAnexo={abrirAnexo} somenteLer={!posso} />
            </div>
          )}
      </div>
    </Modal>
  )
}

// ─────────────────────────── Conversa (do espaço ou de uma tarefa) ───────────────────────────
function Conversa({ quadroId, tarefaId = null, mensagens, anexos, eu, gerencio, nomeDe, aviso, recarregar, abrirAnexo, compacta, somenteLer }) {
  const [texto, setTexto] = useState('')
  const [anexo, setAnexo] = useState(null) // { nome, arquivo }
  const [enviando, setEnviando] = useState(false)
  const [lendo, setLendo] = useState(false)
  const fimRef = useRef(null)
  const fileRef = useRef(null)
  const qtd = mensagens.length
  useEffect(() => { fimRef.current?.scrollIntoView({ block: 'nearest' }) }, [qtd])

  const escolher = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = '' // deixa escolher o mesmo arquivo de novo
    if (!file) return
    setLendo(true)
    const r = await lerAnexo(file)
    setLendo(false)
    if (r.erro) { aviso('⚠ ' + r.erro); return }
    setAnexo(r)
  }
  const enviar = async () => {
    if (!texto.trim() && !anexo) return
    setEnviando(true)
    const r = await espaco('et_msg', { quadro_id: quadroId, tarefa_id: tarefaId, texto, anexo })
    setEnviando(false)
    if (r?.erro) { aviso('⚠ ' + r.erro); return }
    setTexto(''); setAnexo(null); recarregar()
  }
  const apagar = async (m) => {
    if (!window.confirm('Apagar esta mensagem?')) return
    const r = await espaco('et_msg_apagar', { quadro_id: quadroId, id: m.id })
    if (r?.erro) { aviso('⚠ ' + r.erro); return }
    recarregar()
  }

  const corpo = (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: compacta ? 260 : 'none', overflowY: compacta ? 'auto' : 'visible', padding: compacta ? 2 : 0 }}>
        {mensagens.length === 0 && <div style={{ fontSize: 12.5, color: 'var(--g)', padding: compacta ? '4px 2px' : '24px 6px', textAlign: compacta ? 'left' : 'center' }}>{compacta ? 'Nenhum comentário ainda.' : 'Ninguém escreveu ainda. Use este espaço para combinar, avisar e registrar o que foi decidido.'}</div>}
        {mensagens.map((m) => {
          const minha = Number(m.autor_id) === eu
          const arqs = anexos.filter((a) => a.mensagem_id === m.id)
          return (
            <div key={m.id} style={{ alignSelf: minha ? 'flex-end' : 'flex-start', maxWidth: '88%', minWidth: 120 }}>
              <div style={{ fontSize: 11, color: 'var(--g)', marginBottom: 3, textAlign: minha ? 'right' : 'left' }}>
                <b style={{ color: 'var(--gl)' }}>{minha ? 'Você' : (m.autor_id ? nomeDe(m.autor_id) : primeiroUltimo(m.autor_nome))}</b> · {horaBR(m.criado_em)}
                {(minha || gerencio) && <span onClick={() => apagar(m)} title="apagar" style={{ marginLeft: 8, cursor: 'pointer', color: 'var(--g)' }}><Trash2 size={11} style={{ verticalAlign: '-1px' }} /></span>}
              </div>
              <div style={{ background: minha ? 'var(--cdim)' : 'var(--s2)', border: `1px solid ${minha ? 'var(--cgl)' : 'var(--bd)'}`, borderRadius: 14, padding: '10px 13px' }}>
                {m.texto && <div style={{ fontSize: 14, color: 'var(--w)', lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.texto}</div>}
                {arqs.map((a) => <ChipAnexo key={a.id} a={a} abrir={abrirAnexo} style={{ marginTop: m.texto ? 8 : 0 }} />)}
              </div>
            </div>
          )
        })}
        <div ref={fimRef} />
      </div>

      {!somenteLer && <div style={{ marginTop: 12, borderTop: '1px solid var(--bd)', paddingTop: 12 }}>
        {anexo && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--s2)', borderRadius: 10, padding: '8px 10px', marginBottom: 8, fontSize: 12.5, color: 'var(--tx)' }}>
            {ehPdfAnexo(anexo.arquivo) ? <FileText size={16} style={{ color: 'var(--red)' }} /> : <img src={anexo.arquivo} alt="" style={{ width: 34, height: 34, objectFit: 'cover', borderRadius: 6 }} />}
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{anexo.nome}</span>
            <X size={16} style={{ cursor: 'pointer', color: 'var(--g)' }} onClick={() => setAnexo(null)} />
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
          <input ref={fileRef} type="file" accept="image/*,.heic,.heif,application/pdf" style={{ display: 'none' }} onChange={escolher} />
          <button type="button" title="anexar foto ou PDF" onClick={() => fileRef.current?.click()} disabled={lendo}
            style={{ width: 42, height: 42, flexShrink: 0, borderRadius: 12, border: '1px solid var(--bd)', background: 'var(--s1)', color: 'var(--cy)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Paperclip size={18} />
          </button>
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={lendo ? 'Lendo o arquivo…' : (compacta ? 'Comentar…' : 'Escreva para a equipe…')} rows={1} maxLength={4000}
            style={{ ...campo, minHeight: 42, maxHeight: 140, resize: 'vertical', flex: 1 }} />
          <button type="button" onClick={enviar} disabled={enviando || lendo || (!texto.trim() && !anexo)}
            style={{ width: 42, height: 42, flexShrink: 0, borderRadius: 12, border: 'none', background: 'var(--cy)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: (enviando || lendo || (!texto.trim() && !anexo)) ? .5 : 1 }}>
            <Send size={17} />
          </button>
        </div>
        <div style={{ fontSize: 11, color: 'var(--g)', marginTop: 6 }}>📎 Foto ou PDF, até 3 MB.</div>
      </div>}
    </>
  )
  if (compacta) return <div style={{ border: '1px solid var(--bd)', borderRadius: 12, padding: 12 }}>{corpo}</div>
  return <Card style={{ borderRadius: 18 }}><CardBody style={{ padding: 16 }}>{corpo}</CardBody></Card>
}

function ChipAnexo({ a, abrir, style }) {
  const pdf = a.tipo === 'application/pdf'
  return (
    <div onClick={() => abrir(a)} style={{ display: 'flex', alignItems: 'center', gap: 9, background: 'var(--s1)', border: '1px solid var(--bd)', borderRadius: 10, padding: '8px 10px', cursor: 'pointer', ...style }}>
      {pdf ? <FileText size={18} style={{ color: 'var(--red)', flexShrink: 0 }} /> : <ImageIcon size={18} style={{ color: 'var(--cy)', flexShrink: 0 }} />}
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--w)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.nome}</div>
        <div style={{ fontSize: 10.5, color: 'var(--g)' }}>{pdf ? 'PDF' : 'Foto'} · {tamanhoLegivel(a.tamanho)} · tocar para abrir</div>
      </div>
    </div>
  )
}

// ─────────────────────────── Arquivos do espaço ───────────────────────────
function Arquivos({ quadroId, anexos, tarefas, eu, gerencio, aviso, recarregar, abrirAnexo, apagarAnexo }) {
  const fileRef = useRef(null)
  const [enviando, setEnviando] = useState(false)
  const escolher = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setEnviando(true)
    const lido = await lerAnexo(file)
    if (lido.erro) { setEnviando(false); aviso('⚠ ' + lido.erro); return }
    const r = await espaco('et_msg', { quadro_id: quadroId, anexo: lido })
    setEnviando(false)
    if (r?.erro) { aviso('⚠ ' + r.erro); return }
    aviso('✅ Arquivo anexado.'); recarregar()
  }
  return (
    <div>
      <input ref={fileRef} type="file" accept="image/*,.heic,.heif,application/pdf" style={{ display: 'none' }} onChange={escolher} />
      <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Btn size="md" onClick={() => fileRef.current?.click()} disabled={enviando}><Paperclip size={15} /> {enviando ? 'Enviando…' : 'Anexar foto ou PDF'}</Btn>
        <span style={{ fontSize: 11.5, color: 'var(--g)' }}>Até 3 MB por arquivo.</span>
      </div>
      {anexos.length === 0
        ? <Card style={{ borderRadius: 18 }}><CardBody><Empty icon={<FolderOpen size={34} />} text="Nenhum arquivo ainda. Orçamento, cartaz, lista, comprovante — tudo que for do evento pode ficar guardado aqui." /></CardBody></Card>
        : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(250px,1fr))', gap: 10 }}>
            {anexos.slice().reverse().map((a) => {
              const t = a.tarefa_id ? tarefas.find((x) => x.id === a.tarefa_id) : null
              return (
                <div key={a.id} style={{ background: 'var(--s1)', border: '1px solid var(--bd)', borderRadius: 14, padding: 10, boxShadow: 'var(--sh-1)' }}>
                  <ChipAnexo a={a} abrir={abrirAnexo} style={{ border: 'none', padding: '2px 2px 8px' }} />
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--g)', borderTop: '1px solid var(--bd)', paddingTop: 8 }}>
                    <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {primeiroUltimo(a.enviado_por_nome)} · {horaBR(a.criado_em)}{t ? ` · tarefa: ${t.titulo}` : ''}
                    </span>
                    {(gerencio || Number(a.enviado_por_id) === eu) && <Trash2 size={14} style={{ cursor: 'pointer', flexShrink: 0 }} onClick={() => apagarAnexo(a)} />}
                  </div>
                </div>
              )
            })}
          </div>
        )}
    </div>
  )
}
