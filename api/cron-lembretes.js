import { sessaoDaRequisicao } from './_auth.js'
import { enviarEmail, sleep } from './_resend.js'
// Cron diário: verifica lembretes automáticos cadastrados no banco e envia os que vencem hoje
// e também parabeniza os aniversariantes do dia (avisando pastor/secretário).

import { createClient } from '@supabase/supabase-js'
import { registrarEnvio } from './_registrar-envio.js'
import { processarAniversariosHoje } from './_aniversario.js'
import { digestRecusasPendentes } from './_avisar-recusa.js'

const SUPABASE_URL = 'https://mynektdohwpzfbmgfunp.supabase.co'
// Chave de servidor: a publica nao le mais nada desde que o banco foi fechado (RLS).
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || ''
const sb = createClient(SUPABASE_URL, SUPABASE_KEY)

export default async function handler(req, res) {
  // Disparo automático da Vercel, ou um administrador logado testando.
  // Com CRON_SECRET configurado, só aceita a chamada da Vercel que traz a senha
  // secreta; sem ela, mantém o jeito antigo para não parar os robôs.
  const segredoCron = process.env.CRON_SECRET
  const auth = req.headers['authorization'] || ''
  const ehCronDaVercel = segredoCron
    ? auth === `Bearer ${segredoCron}`
    : ((req.headers['x-vercel-cron'] || '') !== '' || /vercel-cron/i.test(req.headers['user-agent'] || ''))
  const sessao = sessaoDaRequisicao(req)
  const ehAdmin = ['pastor','secretario'].includes(sessao?.perfil)
  if (!ehCronDaVercel && !ehAdmin) return res.status(401).json({ erro: 'Sem permissão.' })
  const dry = req.query?.dry === '1'
  const token = process.env.RESEND_API_KEY
  if (!token && !dry) return res.status(500).json({ error: 'RESEND_API_KEY não configurado' })

  const agora = new Date()
  // dia da semana: 0=dom, 1=seg, ..., 6=sab (JS getDay)
  const hoje = agora.getDay()

  // data de hoje em Brasília (o servidor roda em UTC)
  const hojeISO = new Date(agora.getTime() - 3 * 3600000).toISOString().slice(0, 10)

  const { data: lembretes } = await sb.from('lembretes').select('*').eq('ativo', true)
  if (!lembretes?.length) {
    // Mesmo sem lembretes cadastrados, os aniversários do dia precisam sair.
    let aniver = { aniversariantes: [], enviados: 0, falhas: [] }
    if (!dry) {
      try {
        aniver = await processarAniversariosHoje(sb, token)
        if (aniver.aniversariantes.length) {
          await registrarEnvio({
            tipo: 'aniversario', escopo: 'dia', ref: hojeISO,
            detalhe: aniver.aniversariantes.join(' · '),
            enviados: aniver.enviados, erros: aniver.falhas.length, origem: 'automatico',
          })
        }
      } catch { /* não derruba o cron */ }
    }
    let recusasAvisadas = 0
    if (!dry) { try { recusasAvisadas = await digestRecusasPendentes() } catch { /* não derruba o cron */ } }
    return res.status(200).json({ message: 'Nenhum lembrete ativo', enviados: aniver.enviados, aniversariantes: aniver.aniversariantes, recusasAvisadas })
  }

  const deveFirarHoje = (lem) => {
    // Aviso de uma vez só: sai na data marcada e nunca mais.
    if (lem.periodicidade === 'uma_vez') {
      if (lem.ultimo_envio) return false
      return !!lem.data_envio && String(lem.data_envio).slice(0, 10) === hojeISO
    }
    if (lem.dia_semana !== hoje) return false
    if (lem.periodicidade === 'semanal') return true
    const ultimo = lem.ultimo_envio ? new Date(lem.ultimo_envio) : null
    if (!ultimo) return true // nunca enviou
    const diasDesde = Math.floor((agora - ultimo) / 86400000)
    if (lem.periodicidade === 'quinzenal') return diasDesde >= 13
    if (lem.periodicidade === 'mensal') return diasDesde >= 27
    return false
  }

  const hoje_lembretes = lembretes.filter(deveFirarHoje)

  if (dry) {
    return res.status(200).json({
      dry: true,
      hoje: agora.toISOString(),
      dia_semana: hoje,
      total_ativos: lembretes.length,
      disparando_hoje: hoje_lembretes.map(l => ({
        id: l.id,
        titulo: l.titulo,
        periodicidade: l.periodicidade,
        destinatarios: (l.destinatarios || []).length,
      })),
    })
  }

  let totalEnviados = 0
  const erros = []

  // Busca todos os emails atuais de uma vez
  const todosNomes = hoje_lembretes.flatMap(l => (Array.isArray(l.destinatarios) ? l.destinatarios : []).map(d => d.nome)).filter(Boolean)
  const { data: membrosData } = await sb.from('membros').select('nome, email').in('nome', todosNomes)
  const emailAtual = Object.fromEntries((membrosData || []).map(m => [m.nome, m.email]))

  for (const lem of hoje_lembretes) {
    const destinatarios = Array.isArray(lem.destinatarios) ? lem.destinatarios : []
    if (!destinatarios.length) continue

    for (let i = 0; i < destinatarios.length; i++) {
      const dest = destinatarios[i]
      const email = emailAtual[dest.nome] || dest.email
      if (!email) continue
      const html = buildLembreteHtml(dest.nome, lem.titulo, lem.mensagem)
      const r = await enviarEmail(token, email, lem.titulo, html)
      if (r.ok) totalEnviados++
      else erros.push(`${dest.nome} (${email}) — ${r.motivo}`)
      if (i < destinatarios.length - 1) await sleep(550)
    }

    // Aviso de uma vez só: encerra sozinho depois de sair
    const patch = { ultimo_envio: agora.toISOString() }
    if (lem.periodicidade === 'uma_vez') patch.ativo = false
    await sb.from('lembretes').update(patch).eq('id', lem.id)
  }

  if (hoje_lembretes.length) {
    await registrarEnvio({
      tipo: 'lembrete-diario',
      escopo: 'dia',
      ref: agora.toISOString().slice(0, 10),
      detalhe: hoje_lembretes.map(l => l.titulo).join(' · '),
      enviados: totalEnviados,
      erros: erros.length,
      origem: 'automatico',
    })
  }

  // Aniversariantes do dia: parabeniza cada um e avisa pastor/secretário.
  let aniver = { aniversariantes: [], enviados: 0, falhas: [] }
  try {
    aniver = await processarAniversariosHoje(sb, token)
    if (aniver.aniversariantes.length) {
      await registrarEnvio({
        tipo: 'aniversario', escopo: 'dia', ref: hojeISO,
        detalhe: aniver.aniversariantes.join(' · '),
        enviados: aniver.enviados, erros: aniver.falhas.length, origem: 'automatico',
      })
    }
  } catch (e) { erros.push(`aniversarios — ${e?.message || e}`) }

  // Rede de segurança: recusas de função que ficaram sem aviso na hora.
  let recusasAvisadas = 0
  try { recusasAvisadas = await digestRecusasPendentes() } catch (e) { erros.push(`recusas — ${e?.message || e}`) }

  return res.status(200).json({
    enviados: totalEnviados + aniver.enviados,
    erros, disparados: hoje_lembretes.length,
    aniversariantes: aniver.aniversariantes,
    recusasAvisadas,
  })
}


function buildLembreteHtml(nome, titulo, mensagem) {
  const primeiroNome = (nome || '').split(' ')[0] || nome
  const mensagemHtml = (mensagem || '').replace(/\n/g, '<br>')
  return `<!DOCTYPE html>
<html lang="pt-BR">
<body style="margin:0;padding:0;background:#f0f2f5;font-family:Arial,sans-serif">
  <div style="max-width:540px;margin:30px auto;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,.12)">
    <div style="background:#0d1117;padding:24px;text-align:center">
      <div style="color:#00bcd4;font-size:20px;font-weight:700;letter-spacing:3px;margin-bottom:4px">PROMESSA LAGO DOS PEIXES</div>
      <div style="color:#666;font-size:11px;letter-spacing:1px">Igreja Adventista da Promessa</div>
    </div>
    <div style="padding:28px 24px">
      <p style="font-size:16px;color:#222;margin:0 0 6px">Paz, <strong>${primeiroNome}</strong>!</p>
      <div style="background:#f8fafc;border-radius:10px;padding:16px;border-left:4px solid #00bcd4;margin:16px 0">
        <div style="font-size:13px;color:#333;line-height:1.7">${mensagemHtml}</div>
      </div>
      <p style="font-size:12px;color:#888;margin:0">Que Deus abençoe seu serviço!</p>
    </div>
    <div style="background:#f8fafc;border-top:1px solid #eee;padding:16px 24px;text-align:center">
      <div style="font-size:11px;color:#aaa">Promessa Lago dos Peixes — Estrada Austin-Queimados, 250 — Nova Iguaçu/RJ</div>
      <div style="font-size:11px;color:#aaa">iaplagodospeixes@gmail.com</div>
    </div>
  </div>
</body>
</html>`
}
