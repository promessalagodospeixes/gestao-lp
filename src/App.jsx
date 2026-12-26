import { useEffect, useState } from 'react'
import { useStore } from './lib/store.jsx'
import { sb } from './lib/supabase.js'
import { loadAllData } from './lib/dataLoader.js'
import Login from './pages/Login.jsx'
import TrocarSenha from './pages/TrocarSenha.jsx'
import Layout from './components/Layout.jsx'

export default function App() {
  const { state, dispatch } = useStore()
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    // Auto-login from session storage
    const savedUser = localStorage.getItem('gestao-lp-user')
    if (savedUser) {
      const user = JSON.parse(savedUser)
      dispatch({ type: 'SET_USER', value: user })
      // ainda na senha padrão: só a tela de troca, sem buscar dados
      if (user.trocar_senha) { setChecking(false); return }
      loadAllData().then(data => {
        dispatch({ type: 'LOAD_ALL', data })
        setChecking(false)
      })
    } else {
      setChecking(false)
    }
  }, [])

  // Toast auto-dismiss
  useEffect(() => {
    if (state.toast) {
      const t = setTimeout(() => dispatch({ type: 'TOAST', value: null }), 3000)
      return () => clearTimeout(t)
    }
  }, [state.toast])

  if (checking) {
    return (
      <div className="splash">
        <div className="splash-orb" style={{ width: 460, height: 460, left: '-14%', top: '-16%', background: 'rgba(21,148,136,.28)', filter: 'blur(85px)', animation: 'splashOrb 7s ease-in-out infinite' }} />
        <div className="splash-orb" style={{ width: 420, height: 420, right: '-14%', bottom: '-16%', background: 'rgba(21,148,136,.22)', filter: 'blur(85px)', animation: 'splashOrb 9.5s ease-in-out infinite reverse' }} />
        <div className="splash-inner">
          <img className="splash-logo" src="/logo.png" alt="Promessa Lago dos Peixes" />
          <div className="splash-bar"><span /></div>
          <div className="splash-tag">Gestão LP</div>
        </div>
      </div>
    )
  }

  return (
    <>
      {state.loading && <div className="loading-bar" key={Date.now()} />}
      {state.toast && <div className="toast">{state.toast}</div>}
      {state.user ? (state.user.trocar_senha ? <TrocarSenha /> : <Layout />) : <Login />}
    </>
  )
}
