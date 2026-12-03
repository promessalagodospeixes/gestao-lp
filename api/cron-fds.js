import { sessaoDaRequisicao, criarToken } from './_auth.js'
import { enviarEmail, sleep } from './_resend.js'
import { avisarLideresEventos } from './_lideres-eventos.js'

// Base pública do sistema — para os botões de confirmar presença do e-mail.
const BASE_URL = 'https://gestao.promessalagodospeixes.com.br'
// Cron automático: toda TERÇA-feira às 8h (Brasília) = 11h UTC.
// Terça e não segunda: assim o Gabriel tem a segunda para ajustar o que mudou no fim de semana.
// Envia a escala do próximo FDS para todos os escalados com email cadastrado

import { createClient } from '@supabase/supabase-js'
import { registrarEnvio } from './_registrar-envio.js'

const SUPABASE_URL = 'https://mynektdohwpzfbmgfunp.supabase.co'
// Chave de servidor: a publica nao le mais nada desde que o banco foi fechado (RLS).
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || ''
const sb = createClient(SUPABASE_URL, SUPABASE_KEY)

const MESES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro']
const MESES_A = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez']

export default async function handler(req, res) {
  // Disparo automático da Vercel, ou um administrador logado testando.
  // Com CRON_SECRET configurado, só aceita a chamada da Vercel que traz a senha
  // secreta (ninguém mais consegue imitar). Sem ela, mantém o jeito antigo para
  // não parar os robôs — mas o certo é configurar o CRON_SECRET na Vercel.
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

  // Modo "só líderes": dispara (ou simula) apenas o aviso de eventos para os
  // líderes de ministério, sem mandar a escala do FDS. Útil para testar.
  //   /api/cron-fds?lideres=1          → envia de verdade
  //   /api/cron-fds?lideres=1&dry=1    → só mostra quem receberia
  //   /api/cron-fds?lideres=1&dias=30  → muda a janela (padrão 15)
  if (req.query?.lideres === '1') {
    const dias = req.query?.dias ? Math.max(1, Math.min(90, parseInt(req.query.dias))) : 15
    try {
      const out = await avisarLideresEventos({ sb, token, dias, dry })
      return res.status(200).json(out)
    } catch (e) {
      return res.status(500).json({ erro: e.message })
    }
  }

  const agora = new Date()
  // Próximo sábado
  const diaSemana = agora.getDay() // 0=dom, 1=seg...
  const diasAteSab = diaSemana === 6 ? 7 : (6 - diaSemana)
  const proxSab = new Date(agora)
  proxSab.setDate(agora.getDate() + diasAteSab)
  proxSab.setHours(0,0,0,0)
  const proxDom = new Date(proxSab)
  proxDom.setDate(proxSab.getDate() + 1)

  const mes = proxSab.getMonth()    // 0-based
  const ano = proxSab.getFullYear()

  // O domingo pode cair no mês seguinte ao do sábado (virada de mês)
  const domMes = proxDom.getMonth()
  const domAno = proxDom.getFullYear()
  const mesmoMes = domMes === mes && domAno === ano

  // Busca dados do banco
  const [{ data: membros }, { data: escalasArr }, { data: escalasLvArr }, { data: escalaPreg }, { data: escalasEBArr }, { data: ebAulasArr }, { data: ebLicoesArr }, { data: subtemasArr }] = await Promise.all([
    sb.from('membros').select('*'),
    sb.from('escalas').select('*').eq('ano', ano).eq('mes', mes + 1),
    sb.from('escalas_lv').select('*').eq('ano', ano).eq('mes', mes + 1),
    sb.from('escala_preg').select('*'),
    sb.from('escalas_eb').select('*').eq('ano', ano).eq('mes', mes + 1),
    sb.from('eb_aulas').select('*'),
    sb.from('eb_licoes').select('*'),
    sb.from('series_subtemas').select('id, link1, link2'),
  ])
  // Se o domingo é de outro mês, busca as escalas desse mês também
  let escalasDomArr = escalasArr, escalasLvDomArr = escalasLvArr
  if (!mesmoMes) {
    const [{ data: e2 }, { data: lv2 }] = await Promise.all([
      sb.from('escalas').select('*').eq('ano', domAno).eq('mes', domMes + 1),
      sb.from('escalas_lv').select('*').eq('ano', domAno).eq('mes', domMes + 1),
    ])
    escalasDomArr = e2; escalasLvDomArr = lv2
  }

  const membroMap = {}
  ;(membros||[]).forEach(m => { membroMap[m.nome] = m })

  // Índice do sábado no seu mês e do domingo no mês DELE (podem diferir)
  const si = getSabs(mes, ano).findIndex(s => s.getDate() === proxSab.getDate())
  const di = getDoms(domMes, domAno).findIndex(d => d.getDate() === proxDom.getDate())

  if (si < 0) return res.status(200).json({ message: 'Sábado não encontrado no mês' })

  // Monta mapa de pessoa → linhas
  const pessoaLinhas = {}
  const addLinha = (nome, linha) => {
    if (!nome || nome === 'CAFÉ E CONEXÃO') return
    if (!pessoaLinhas[nome]) pessoaLinhas[nome] = []
    pessoaLinhas[nome].push(linha)
  }

  const fmtDt = (d) => `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}`
  const FNS = { dir:'Direção', voc:'Vocal Solo', mor:'Mordomia', por:'Portaria', ord:'Ordenado do Dia' }

  // Escala de culto
  const escMap = {}
  ;(escalasArr||[]).forEach(r => { escMap[r.slot] = r })

  // A pregação é independente da escala de culto: o pregador precisa ser avisado
  // mesmo que a escala de Direção/Mordomia/Portaria daquele mês ainda não tenha sido montada.
  // id do subtema -> links da série (fonte única dos links de pregação)
  const subtemaMap = {}
  ;(subtemasArr||[]).forEach(s => { subtemaMap[String(s.id)] = s })

  const avisarPregador = (data, culto, rotulo) => {
    const p = (escalaPreg||[]).find(x => x.data === data.toISOString().slice(0,10) && x.culto === culto)
    if (!p?.pregador) return
    const tema = p.tema ? ` — ${p.tema}` : ''
    const ref = p.referencia ? ` (${p.referencia})` : ''
    // O link do material/vídeo vem do SUBTEMA quando a pregação está ligada a uma
    // série (igual à tela). Fora de série, usa o que estiver na própria escala.
    const sub = p.subtema_id ? subtemaMap[String(p.subtema_id)] : null
    const lYoutube = (sub ? sub.link1 : p.link1) || ''
    const lRecurso = (sub ? sub.link2 : p.link2) || ''
    const links = []
    if (lRecurso) links.push(`<a href="${lRecurso}" style="color:#0a8f7a;font-weight:600">📁 Material de apoio</a>`)
    if (lYoutube) links.push(`<a href="${lYoutube}" style="color:#0a8f7a;font-weight:600">▶️ Vídeo</a>`)
    const linksTxt = links.length ? `<br><span style="font-size:12px;color:#555">${links.join(' &nbsp;·&nbsp; ')}</span>` : ''
    addLinha(p.pregador, `${fmtDt(data)} ${rotulo} — 🎙️ Pregação${tema}${ref}${linksTxt}`)
  }
  avisarPregador(proxSab, 'Sábado Manhã', 'Sáb')
  avisarPregador(proxDom, 'Domingo Noite', 'Dom')

  const sabSlot = escMap[`sab-${si}`]
  if (sabSlot) {
    Object.entries(FNS).forEach(([k,l]) => { if(sabSlot[k]) addLinha(sabSlot[k], `${fmtDt(proxSab)} Sáb — ${l}`) })
  }
  const escDomMap = {}
  ;(escalasDomArr||[]).forEach(r => { escDomMap[r.slot] = r })
  const domSlot = di >= 0 ? escDomMap[`dom-${di}`] : null
  if (domSlot) {
    const FNS_DOM = { dir:'Direção', mor:'Mordomia', por:'Portaria', ord:'Ordenado do Dia' }
    Object.entries(FNS_DOM).forEach(([k,l]) => { if(domSlot[k]) addLinha(domSlot[k], `${fmtDt(proxDom)} Dom — ${l}`) })
  }

  // Escola Bíblica (sábado 9h) — slot é o índice do sábado no mês
  // O professor precisa saber QUAL aula vai dar — sem isso um não sabe o que o outro deu
  const textoAula = (aulaId) => {
    if (!aulaId) return ''
    const a = (ebAulasArr||[]).find(x => String(x.id) === String(aulaId))
    if (!a) return ''
    const l = (ebLicoesArr||[]).find(x => x.id === a.licao_id)
    const ref = a.referencia ? ` — ${a.referencia}` : ''
    return ` | Aula: ${l ? l.nome + ' · ' : ''}${a.titulo}${ref}`
  }
  ;(escalasEBArr||[]).filter(r => String(r.slot) === String(si)).forEach(r => {
    const aula = textoAula(r.aula_id)
    if (r.prof) addLinha(r.prof, `${fmtDt(proxSab)} Sáb — 📖 Escola Bíblica: Professor (${r.classe})${aula}`)
    if (r.aux) addLinha(r.aux, `${fmtDt(proxSab)} Sáb — 📖 Escola Bíblica: Auxiliar (${r.classe})${aula}`)
  })

  // Escala de louvor — apenas os slots do PRÓXIMO FDS (não o mês inteiro)
  const lvRows = [
    ...(escalasLvArr||[]).filter(r => r.slot === `sab-${si}`),
    ...(di >= 0 ? (escalasLvDomArr||[]).filter(r => r.slot === `dom-${di}`) : []),
  ]
  lvRows.forEach(r => {
    const ehSab = r.slot.startsWith('sab')
    const dataFds = ehSab ? proxSab : proxDom
    const labelDia = ehSab ? 'Sáb' : 'Dom'
    let vocal = {}, inst = {}
    try { vocal = typeof r.vocal === 'object' ? (r.vocal||{}) : JSON.parse(r.vocal||'{}') } catch {}
    try { inst = typeof r.instrumental === 'object' ? (r.instrumental||{}) : JSON.parse(r.instrumental||'{}') } catch {}
    const INST_EMOJI = { Teclado:'🎹', Bateria:'🥁', Baixo:'🎸', Guitarra:'🎸', 'Violão':'🎸', Som:'🎚️', 'Telão':'🖥️', 'Mídia':'🎥', 'Iluminação':'💡', 'Fundo de Pregação':'🎹' }
    Object.values(vocal).forEach(nome => { if(nome) addLinha(nome, `${fmtDt(dataFds)} ${labelDia} — 🎤 Vocal (Louvor)`) })
    Object.entries(inst).forEach(([papel, val]) => {
      if (papel === '_n' || papel === '_vs') return // metadados, não instrumentos
      const arr = Array.isArray(val) ? val : [val]
      arr.forEach(x => { const n = x?.nome||x; if(n && typeof n === 'string') addLinha(n, `${fmtDt(dataFds)} ${labelDia} — ${INST_EMOJI[papel]||'🎸'} ${papel} (Louvor)`) })
    })
  })

  // Envia emails
  const escopoLabel = `FDS ${fmtDt(proxSab)}/${fmtDt(proxDom)} de ${MESES[mes]}`
  let enviados = 0, semEmail = 0

  const pessoas = []
  for (const [nome, linhas] of Object.entries(pessoaLinhas)) {
    const membro = membroMap[nome]
    if (!membro?.email) { semEmail++; continue }
    pessoas.push({ nome, email: membro.email, linhas })
  }

  if (dry) {
    return res.status(200).json({ dry: true, fds: escopoLabel, total: pessoas.length, semEmail, pessoas: pessoas.map(p => ({ nome: p.nome, email: p.email, linhas: p.linhas })) })
  }

  // Em quais cultos a pessoa está (para gerar um botão de confirmar por culto).
  const sabPref = `${fmtDt(proxSab)} Sáb`
  const domPref = `${fmtDt(proxDom)} Dom`
  const cultosDaPessoa = (linhas) => {
    const out = []
    if (linhas.some(l => l.startsWith(sabPref))) out.push({ data: proxSab.toISOString().slice(0, 10), culto: 'Sábado Manhã', rotulo: 'Sábado' })
    if (di >= 0 && linhas.some(l => l.startsWith(domPref))) out.push({ data: proxDom.toISOString().slice(0, 10), culto: 'Domingo Noite', rotulo: 'Domingo' })
    return out
  }

  // 1. Envia escala individual para cada membro escalado — em ritmo seguro, com
  //    repetição automática, e guardando quem falhou (e por quê).
  const falhas = []
  const okNomes = []
  for (let idx = 0; idx < pessoas.length; idx++) {
    const p = pessoas[idx]
    const assunto = `Sua escala do FDS — ${fmtDt(proxSab)} | Promessa Lago dos Peixes`
    // Um botão de confirmar por culto — o token é assinado com o nome, a data e o
    // culto, então cada pessoa só confirma a si mesma.
    const confirmar = cultosDaPessoa(p.linhas).map(c => {
      const tk = criarToken({ k: 'conf', nome: p.nome, data: c.data, culto: c.culto }, 24 * 8)
      const url = (r) => `${BASE_URL}/api/atualizar?conf=${encodeURIComponent(tk)}&r=${r}`
      return { rotulo: c.rotulo, sim: url('sim'), nao: url('nao') }
    })
    const html = buildFdsEmail(p.nome.split(' ')[0], p.linhas, escopoLabel, confirmar)
    const r = await enviarEmail(token, p.email, assunto, html)
    if (r.ok) { enviados++; okNomes.push(p.nome) }
    else falhas.push({ nome: p.nome, email: p.email, motivo: r.motivo })
    if (idx < pessoas.length - 1) await sleep(550)
  }

  // 2. Lembrete para gestores enviarem a escala via WhatsApp
  const { data: gestoresData } = await sb.from('gestores').select('secretario, vocal, permissoes').limit(1).single()
  const gestoresLembrete = await montarGestoresLembrete(gestoresData, sb)
  const fds = `${fmtDt(proxSab)} (Sáb) e ${fmtDt(proxDom)} (Dom)`
  const assuntoLembrete = `⏰ Lembrete: enviar escala do FDS ${fmtDt(proxSab)} | Promessa Lago dos Peixes`
  for (const g of gestoresLembrete) {
    if (!g.email) continue
    const html = buildLembreteHtml(g.nome, fds)
    await enviarEmail(token, g.email, assuntoLembrete, html)
    await sleep(550)
  }

  // 3. Lembrete semanal para LÍDERES de ministério: eventos da Agenda do ministério
  //    deles nos próximos 15 dias. Roda junto com o FDS, toda terça.
  let lideresRes = { enviados: 0 }
  try { lideresRes = await avisarLideresEventos({ sb, token, agora, dias: 15 }) }
  catch (e) { lideresRes = { enviados: 0, erro: e.message } }

  await registrarEnvio({
    tipo: 'fds-automatico',
    escopo: 'fds',
    ref: proxSab.toISOString().slice(0, 10),
    detalhe: `FDS ${escopoLabel}`,
    enviados,
    semEmail,
    falhas,
    pessoas: okNomes,
    origem: 'automatico',
  })

  return res.status(200).json({ enviados, semEmail, falhas, fds: escopoLabel, lembretesGestores: gestoresLembrete.length, lideresEventos: lideresRes })
}

function getSabs(mes, ano) {
  const sabs = []
  const days = new Date(ano, mes + 1, 0).getDate()
  for (let i = 1; i <= days; i++) {
    const d = new Date(ano, mes, i)
    if (d.getDay() === 6) sabs.push(d)
  }
  return sabs
}

function getDoms(mes, ano) {
  const doms = []
  const days = new Date(ano, mes + 1, 0).getDate()
  for (let i = 1; i <= days; i++) {
    const d = new Date(ano, mes, i)
    if (d.getDay() === 0) doms.push(d)
  }
  return doms
}

function buildFdsEmail(primeiroNome, linhas, escopoLabel, confirmar = []) {
  const linhasHtml = linhas.map(l =>
    `<div style="font-size:14px;color:#333;padding:6px 0;border-bottom:1px solid #eee">📅 ${l}</div>`
  ).join('')

  // Botões de confirmar presença — um par por culto. Verde: confirmo. Cinza: não vou poder.
  const confirmarHtml = confirmar.length ? `
      <div style="margin:0 0 20px">
        <p style="font-size:13px;color:#222;font-weight:700;margin:0 0 10px">Você vai poder?</p>
        ${confirmar.map(c => `
        <div style="margin-bottom:10px">
          ${confirmar.length > 1 ? `<div style="font-size:12px;color:#888;margin-bottom:5px">${c.rotulo}</div>` : ''}
          <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%"><tr>
            <td style="padding-right:5px;width:50%">
              <a href="${c.sim}" style="display:block;text-align:center;background:#22a06b;color:#fff;text-decoration:none;font-size:14px;font-weight:700;padding:12px 0;border-radius:9px">✅ Confirmo</a>
            </td>
            <td style="padding-left:5px;width:50%">
              <a href="${c.nao}" style="display:block;text-align:center;background:#eef1f4;color:#444;text-decoration:none;font-size:14px;font-weight:700;padding:12px 0;border-radius:9px">Não vou poder</a>
            </td>
          </tr></table>
        </div>`).join('')}
      </div>` : ''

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
      <p style="font-size:13px;color:#555;margin:0 0 20px;line-height:1.6">
        Passando para te lembrar que <strong>esse final de semana é você</strong>! Confirme sua presença e fique atento ao horário.
      </p>
      <div style="background:#f8fafc;border-radius:10px;padding:16px;border-left:4px solid #00bcd4;margin-bottom:20px">
        ${linhasHtml}
      </div>
      ${confirmarHtml}
      <p style="font-size:12px;color:#888;margin:0 0 6px">Qualquer dúvida ou imprevisto, entre em contato com a secretaria com antecedência.</p>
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

// Monta lista de gestores (secretário + vocais) com emails do banco
async function montarGestoresLembrete(gestoresData, sb) {
  if (!gestoresData) return []
  const nomes = new Set()
  if (gestoresData.secretario) nomes.add(gestoresData.secretario)
  try {
    const vocal = Array.isArray(gestoresData.vocal) ? gestoresData.vocal : JSON.parse(gestoresData.vocal || '[]')
    vocal.filter(Boolean).forEach(n => nomes.add(n))
  } catch {}
  if (!nomes.size) return []
  const { data: membros } = await sb.from('membros').select('nome,email,nome_exibicao').in('nome', [...nomes])
  return (membros || []).filter(m => m.email).map(m => ({
    nome: (m.nome_exibicao || m.nome).split(' ')[0],
    email: m.email,
  }))
}

function buildLembreteHtml(nome, fds) {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<body style="margin:0;padding:0;background:#f0f2f5;font-family:Arial,sans-serif">
  <div style="max-width:540px;margin:30px auto;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,.12)">
    <div style="background:#0d1117;padding:24px;text-align:center">
      <div style="color:#00bcd4;font-size:20px;font-weight:700;letter-spacing:3px;margin-bottom:4px">PROMESSA LAGO DOS PEIXES</div>
      <div style="color:#666;font-size:11px;letter-spacing:1px">Igreja Adventista da Promessa</div>
    </div>
    <div style="padding:28px 24px">
      <p style="font-size:16px;color:#222;margin:0 0 6px">Paz, <strong>${nome}</strong>!</p>
      <p style="font-size:13px;color:#555;margin:0 0 18px;line-height:1.6">
        Lembrete: o final de semana <strong>${fds}</strong> está chegando. As escalas já foram enviadas automaticamente por e-mail, mas não esqueça de notificar também pelo WhatsApp quem não recebeu.
      </p>
      <div style="background:#f8fafc;border-radius:10px;padding:14px;border-left:4px solid #00bcd4;margin-bottom:20px">
        <div style="font-size:13px;color:#333;font-weight:600;margin-bottom:8px">O que fazer:</div>
        <div style="font-size:13px;color:#555;padding:5px 0;border-bottom:1px solid #eee">✅ Acesse o sistema de gestão</div>
        <div style="font-size:13px;color:#555;padding:5px 0;border-bottom:1px solid #eee">✅ Confira quem está sem e-mail cadastrado</div>
        <div style="font-size:13px;color:#555;padding:5px 0">✅ Envie a escala via WhatsApp para essas pessoas</div>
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
