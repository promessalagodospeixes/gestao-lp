import { useState, useEffect } from 'react'
import { useStore } from '../lib/store.jsx'
import { meuPerfil } from '../lib/supabase.js'
import { PERFIL_LABEL } from '../lib/utils.js'
import { Menu, User, LayoutDashboard, CalendarCheck2, ClipboardCheck, Users, Wallet, CalendarDays, Megaphone, Music4, BookOpen, MoreHorizontal } from 'lucide-react'
import Sidebar from './Sidebar.jsx'
import Dashboard from '../pages/Dashboard.jsx'
import EscalaCulto from '../pages/EscalaCulto.jsx'
import EscalaEB from '../pages/EscalaEB.jsx'
import EscalaLouvor from '../pages/EscalaLouvor.jsx'
import Pregacao from '../pages/Pregacao.jsx'
import Musicas from '../pages/Musicas.jsx'
import Devocional from '../pages/Devocional.jsx'
import RegistroFuncoes from '../pages/RegistroFuncoes.jsx'
import Agenda from '../pages/Agenda.jsx'
import Avisos from '../pages/Avisos.jsx'
import Membros from '../pages/Membros.jsx'
import Chamada from '../pages/Chamada.jsx'
import CultosHub from '../pages/CultosHub.jsx'
import LouvorHub from '../pages/LouvorHub.jsx'
import Frequencia from '../pages/Frequencia.jsx'
import Lideranca from '../pages/Lideranca.jsx'
import Financeiro from '../pages/Financeiro.jsx'
import Usuarios from '../pages/Usuarios.jsx'
import Solicitacoes from '../pages/Solicitacoes.jsx'
import Auditoria from '../pages/Auditoria.jsx'
import Ocorrencias from '../pages/Ocorrencias.jsx'
import Atas from '../pages/Atas.jsx'
import Downloads from '../pages/Downloads.jsx'
import Perfil from '../pages/Perfil.jsx'
import SitePublico from '../pages/SitePublico.jsx'
import MuralOracao from '../pages/MuralOracao.jsx'
import EspacoTrabalho from '../pages/EspacoTrabalho.jsx'

const TITLES = {
  dashboard: 'Dashboard',
  cultos: 'Cultos',
  louvor: 'Equipe de Louvor',
  'escala-culto': 'Escala de Culto',
  'escala-eb': 'Escola Bíblica',
  'escala-louvor': 'Equipe de Louvor',
  pregacao: 'Pregação',
  musicas: 'Músicas',
  devocional: 'Devocional',
  funcoes: 'Registro de Funções',
  espaco: 'Espaço de Trabalho',
  agenda: 'Agenda',
  avisos: 'Avisos',
  membros: 'Membros',
  chamada: 'Chamada',
  frequencia: 'Frequência',
  lideranca: 'Liderança',
  financeiro: 'Financeiro',
  usuarios: 'Usuários',
  solicitacoes: 'Solicitações',
  auditoria: 'Auditoria',
  ocorrencias: 'Ocorrências',
  atas: 'Secretaria',
  downloads: 'Downloads de Documentos',
  perfil: 'Meu Perfil',
  site: 'Site Público',
}

const PAGES = {
  dashboard: Dashboard,
  cultos: CultosHub,
  louvor: LouvorHub,
  'escala-culto': EscalaCulto,
  'escala-eb': EscalaEB,
  'escala-louvor': EscalaLouvor,
  pregacao: Pregacao,
  musicas: Musicas,
  devocional: Devocional,
  funcoes: RegistroFuncoes,
  espaco: EspacoTrabalho,
  agenda: Agenda,
  avisos: Avisos,
  membros: Membros,
  chamada: Chamada,
  frequencia: Frequencia,
  lideranca: Lideranca,
  financeiro: Financeiro,
  usuarios: Usuarios,
  solicitacoes: Solicitacoes,
  auditoria: Auditoria,
  ocorrencias: Ocorrencias,
  atas: Atas,
  downloads: Downloads,
  perfil: Perfil,
  site: SitePublico,
  oracao: MuralOracao,
}

// Barra inferior do celular: 4 atalhos principais por perfil + "Mais" (abre o menu completo).
const MOBILE_NAV = {
  pastor: [['dashboard', 'Início', LayoutDashboard], ['cultos', 'Cultos', CalendarCheck2], ['escala-eb', 'Escola', BookOpen], ['membros', 'Membros', Users]],
  secretario: [['dashboard', 'Início', LayoutDashboard], ['cultos', 'Cultos', CalendarCheck2], ['escala-eb', 'Escola', BookOpen], ['membros', 'Membros', Users]],
  tesoureiro: [['dashboard', 'Início', LayoutDashboard], ['financeiro', 'Financeiro', Wallet], ['agenda', 'Agenda', CalendarDays], ['avisos', 'Avisos', Megaphone]],
  'gestor-vocal': [['dashboard', 'Início', LayoutDashboard], ['escala-louvor', 'Louvor', Music4], ['musicas', 'Músicas', Music4], ['agenda', 'Agenda', CalendarDays]],
  'gestor-instrumental': [['dashboard', 'Início', LayoutDashboard], ['escala-louvor', 'Louvor', Music4], ['musicas', 'Músicas', Music4], ['agenda', 'Agenda', CalendarDays]],
  professor: [['dashboard', 'Início', LayoutDashboard], ['escala-eb', 'Escola', BookOpen], ['agenda', 'Agenda', CalendarDays], ['avisos', 'Avisos', Megaphone]],
  default: [['dashboard', 'Início', LayoutDashboard], ['agenda', 'Agenda', CalendarDays], ['avisos', 'Avisos', Megaphone], ['musicas', 'Músicas', Music4]],
}

const LGPD_KEY = 'gestao-lp-lgpd'

export default function Layout() {
  const { state, dispatch } = useStore()
  const [page, setPage_] = useState(() => localStorage.getItem('gestao-lp-page') || 'dashboard')
  const setPage = (p) => { setPage_(p); localStorage.setItem('gestao-lp-page', p) }
  const [sideOpen, setSideOpen] = useState(false)
  const [showLgpd, setShowLgpd] = useState(false)
  const user = state.user

  // Mesma conta do menu lateral: exclusões + fichas e correções esperando decisão
  const ehAdminLay = ['pastor', 'secretario'].includes(user?.perfil)
  const pendencias =
    (user?.perfil === 'pastor'
      ? (state.solicitacoes || []).filter(s => s.status === 'pendente').length
      : (state.solicitacoes || []).filter(s => s.status === 'pendente' && s.solicitante_id === user?.id).length)
    + (ehAdminLay ? (state.fichas || []).filter(f => f.status === 'pendente').length : 0)
  const Page = PAGES[page] || Dashboard
  const mobItems = MOBILE_NAV[user?.perfil] || MOBILE_NAV.default

  // Verifica se precisa mostrar modal LGPD — baseado no banco, não no dispositivo
  useEffect(() => {
    if (!user) return
    if (!user.lgpd_aceito) setShowLgpd(true)
  }, [user?.id])

  const aceitarLgpd = async () => {
    const agora = new Date().toISOString()
    setShowLgpd(false)
    const novoUser = { ...user, lgpd_aceito: true, lgpd_aceito_em: agora }
    dispatch({ type: 'SET_USER', value: novoUser })
    localStorage.setItem('gestao-lp-user', JSON.stringify(novoUser))
    // Salva no banco (tabela membros)
    if (user?.membro_id) {
      await meuPerfil({ lgpd_aceito: true })
    }
  }

  const logout = () => {
    localStorage.removeItem('gestao-lp-user')
    localStorage.removeItem('gestao-lp-token') // sair de verdade, sem deixar sessão órfã
    dispatch({ type: 'LOGOUT' })
  }

  return (
    <div className="app-root" style={{ display:'flex', height:'100vh', overflow:'hidden' }}>
      {/* Mobile overlay */}
      {sideOpen && (
        <div onClick={() => setSideOpen(false)}
          style={{ position:'fixed', inset:0, background:'rgba(16,24,32,.45)', backdropFilter:'blur(2px)', WebkitBackdropFilter:'blur(2px)', zIndex:150 }} />
      )}

      <div className="no-print">
        <Sidebar
          page={page}
          setPage={(p) => { setPage(p); setSideOpen(false) }}
          user={user}
          logout={logout}
          open={sideOpen}
        />
      </div>

      <div style={{ flex:1, display:'flex', flexDirection:'column', marginLeft:'var(--sb-width, 232px)', overflow:'hidden' }}>
        {/* Topbar */}
        <div className="no-print gestao-topbar" style={styles.topbar}>
          <div style={{ display:'flex', alignItems:'center', gap:12, minWidth:0, flex:1 }}>
            {/* no celular o menu fica fechado: a bolinha avisa que tem algo esperando */}
            <button onClick={() => setSideOpen(!sideOpen)} style={{ ...styles.menuBtn, position:'relative' }} className="mobile-only">
              <Menu size={20} strokeWidth={2} />
              {pendencias > 0 && (
                <span style={{ position:'absolute', top:-4, right:-4, background:'#f0883e', color:'#1a1005',
                  fontSize:10, fontWeight:800, minWidth:17, height:17, borderRadius:99, display:'flex',
                  alignItems:'center', justifyContent:'center', padding:'0 4px' }}>{pendencias}</span>
              )}
            </button>
            <div className="top-title" style={styles.title}>{TITLES[page] || page}</div>
          </div>
          <div style={{ display:'flex', alignItems:'center', gap:8, flexShrink:0, marginLeft:10 }}>
            <button onClick={() => setPage('perfil')} title="Meu Perfil" style={styles.perfilBtn}>
              <User size={16} strokeWidth={1.75} /> <span className="perfil-txt">Perfil</span>
            </button>
            <span style={styles.badge}>{PERFIL_LABEL[user?.perfil] || ''}</span>
          </div>
        </div>

        {/* Content */}
        <div className="gestao-content" style={styles.content}>
          <Page />
        </div>
      </div>

      {/* Barra inferior (só celular) — atalhos fixos no rodapé + "Mais" */}
      <nav className="mobile-botnav no-print">
        {mobItems.map(([id, label, Ic]) => {
          const active = page === id
          return (
            <button key={id} onClick={() => { setPage(id); setSideOpen(false) }}
              style={{ ...styles.botItem, color: active ? 'var(--cy)' : 'var(--g)' }}>
              <span style={{ ...styles.botPill, background: active ? 'var(--cdim)' : 'transparent' }}><Ic size={20} strokeWidth={active ? 2.2 : 1.8} /></span>
              <span style={{ ...styles.botLabel, fontWeight: active ? 700 : 600 }}>{label}</span>
            </button>
          )
        })}
        <button onClick={() => setSideOpen(true)} style={{ ...styles.botItem, color: sideOpen ? 'var(--cy)' : 'var(--g)', position: 'relative' }}>
          <span style={{ ...styles.botPill, background: sideOpen ? 'var(--cdim)' : 'transparent' }}><MoreHorizontal size={20} strokeWidth={1.8} /></span>
          <span style={styles.botLabel}>Mais</span>
          {pendencias > 0 && (
            <span style={{ position: 'absolute', top: 2, right: '50%', marginRight: -22, background: '#f0883e', color: '#1a1005',
              fontSize: 9, fontWeight: 800, minWidth: 15, height: 15, borderRadius: 99, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 3px' }}>{pendencias}</span>
          )}
        </button>
      </nav>

      {/* Modal LGPD */}
      {showLgpd && (
        <div style={{ position:'fixed', inset:0, background:'rgba(16,24,32,.55)', backdropFilter:'blur(3px)', zIndex:1000, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
          <div style={{ background:'var(--s1)', border:'1px solid var(--bd)', borderRadius:16, padding:'28px 24px', maxWidth:480, width:'100%' }}>
            <div style={{ fontFamily:'var(--font-display)', fontWeight:800, fontSize:18, color:'var(--w)', letterSpacing:'-.01em', marginBottom:14 }}>Aviso de Privacidade</div>
            <div style={{ fontSize:13, color:'var(--tx)', lineHeight:1.8, marginBottom:18 }}>
              <p style={{ marginBottom:10 }}>
                <strong style={{ color:'var(--w)' }}>Uso de Imagem:</strong> Ao participar das atividades da Promessa Lago dos Peixes, você concorda que fotos e vídeos poderão ser tirados durante os cultos e eventos para <strong>registro interno</strong> e <strong>divulgação nas redes sociais</strong> da igreja.
              </p>
              <p style={{ marginBottom:10 }}>
                <strong style={{ color:'var(--w)' }}>Dados Pessoais (LGPD):</strong> Seus dados (nome, telefone, e-mail, CPF) são coletados exclusivamente para fins de gestão eclesiástica e comunicação interna. Não compartilhamos seus dados com terceiros.
              </p>
              <p>
                Você pode solicitar a exclusão ou correção dos seus dados a qualquer momento entrando em contato com a secretaria da igreja.
              </p>
            </div>
            <button onClick={aceitarLgpd}
              style={{ background:'var(--cy)', color:'#fff', border:'none', borderRadius:10, padding:'12px 20px', fontSize:13, fontWeight:800, cursor:'pointer', width:'100%', fontFamily:'inherit' }}>
              Entendi e Concordo
            </button>
          </div>
        </div>
      )}

      <style>{`
        @supports (height: 100dvh) { .app-root { height: 100dvh !important; } }
        .mobile-botnav { display: none; }
        @media (max-width: 768px) {
          :root { --sb-width: 0px !important; }
          .mobile-only { display: flex !important; }
          .top-title { font-size: 18px !important; }
          .gestao-topbar { padding-left: 16px !important; padding-right: 14px !important; min-height: 58px !important; }
          .gestao-content { padding: 14px !important; padding-bottom: calc(76px + env(safe-area-inset-bottom)) !important; }
          .mobile-botnav {
            display: flex;
            position: fixed; left: 0; right: 0; bottom: 0; z-index: 180;
            background: rgba(255,255,255,.94); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
            border-top: 1px solid var(--bd); box-shadow: 0 -6px 20px -14px rgba(18,26,33,.35);
            padding: 6px 4px calc(6px + env(safe-area-inset-bottom));
            justify-content: space-around; align-items: stretch;
          }
        }
        @media (max-width: 420px) { .perfil-txt { display: none; } }
        @media (min-width: 769px) {
          .mobile-only { display: none !important; }
          :root { --sb-width: 232px; }
        }
      `}</style>
    </div>
  )
}

const styles = {
  topbar: { minHeight:64, background:'var(--s1)', borderBottom:'1px solid var(--bd)', display:'flex', alignItems:'center', justifyContent:'space-between', padding:'0 28px', paddingTop:'env(safe-area-inset-top)', flexShrink:0 },
  title: { fontFamily:'var(--font-display)', fontWeight:800, fontSize:21, letterSpacing:'-.015em', color:'var(--w)', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis', minWidth:0 },
  perfilBtn: { display:'flex', alignItems:'center', gap:8, height:38, padding:'0 14px', background:'var(--s1)', border:'1px solid var(--bd)', borderRadius:10, color:'var(--tx)', cursor:'pointer', fontSize:13, fontWeight:600, fontFamily:'inherit' },
  badge: { display:'flex', alignItems:'center', height:38, background:'var(--cdim)', color:'var(--cy)', fontSize:12, fontWeight:700, padding:'0 13px', borderRadius:10, letterSpacing:'.02em' },
  menuBtn: { background:'none', border:'none', color:'var(--gl)', cursor:'pointer', padding:'4px 4px 4px 0', alignItems:'center', justifyContent:'center' },
  content: { flex:1, overflowY:'auto', padding:24, WebkitOverflowScrolling:'touch' },
  botItem: { flex:1, background:'none', border:'none', cursor:'pointer', fontFamily:'inherit', display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:2, padding:'3px 2px', minHeight:52 },
  botLabel: { fontSize:10.5, fontWeight:600, letterSpacing:'.01em' },
  botPill: { display:'flex', alignItems:'center', justifyContent:'center', width:52, height:28, borderRadius:99, transition:'background .15s' },
}
