// Aviso automático de RECUSA de função.
// Quando alguém responde "não poderei" (pelo e-mail semanal ou dentro do sistema),
// a liderança é avisada NA HORA por e-mail, para já buscar quem cubra.
//
// Quem recebe:
//   • Pastor(es)  — SEMPRE (fica por dentro de todos os setores)
//   • Secretário  — SEMPRE (a recusa é de um culto)
//   • Gestor(es) de música — só se a pessoa está na escala de louvor do mês
//   • Gestor de EB — se estiver definido em gestores.gestor_eb (EB não passa por
//     este fluxo hoje, mas o campo já fica pronto)
import { banco } from './_auth.js'
import { enviarEmail } from './_resend.js'
import { registrarEnvio } from './_registrar-envio.js'

const lista = async (q) => { const r = await banco(q); return r.ok ? r.json() : [] }

const cargos = (c) => {
  if (!c) return []
  if (Array.isArray(c)) return c
  try { const a = JSON.parse(c); return Array.isArray(a) ? a : [c] } catch { return [c] }
}
const arr = (x) => {
  if (!x) return []
  if (Array.isArray(x)) return x
  try { const a = JSON.parse(x); return Array.isArray(a) ? a : [] } catch { return [] }
}
const esc = (s) => String(s == null ? '' : s).replace(/[<>&]/g, (m) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[m]))

export async function avisarRecusa({ data, culto, nome, motivo }) {
  try {
    const token = process.env.RESEND_API_KEY
    if (!token || !nome || !data || !culto) return

    const [lideranca, gestoresArr, membros, usuarios] = await Promise.all([
      lista('lideranca?select=nome,membro_nome,cargo,email'),
      lista('gestores?select=*&limit=1'),
      lista('membros?select=nome,email'),
      lista('usuarios?select=nome,email'),
    ])
    const g = gestoresArr[0] || {}

    // e-mail por nome (lideranca tem e-mail proprio; senao membros/usuarios)
    const emailDe = {}
    const add = (n, e) => { if (n && e && !emailDe[n]) emailDe[n] = e }
    lideranca.forEach((l) => add(l.membro_nome || l.nome, l.email))
    membros.forEach((m) => add(m.nome, m.email))
    usuarios.forEach((u) => add(u.nome, u.email))

    const dest = new Map() // email -> {nome,email}
    const addDest = (n) => { const e = emailDe[n]; if (e && !dest.has(e)) dest.set(e, { nome: n, email: e }) }

    // Pastor(es) — sempre
    lideranca.forEach((l) => { if (cargos(l.cargo).some((c) => /pastor/i.test(c))) addDest(l.membro_nome || l.nome) })
    // Secretário — sempre
    if (g.secretario) addDest(g.secretario)
    // Gestores de música — só se a pessoa está na escala de louvor do mês
    const ano = String(data).slice(0, 4)
    const mesN = parseInt(String(data).slice(5, 7), 10)
    const lv = await lista(`escalas_lv?ano=eq.${ano}&or=(mes.eq.${mesN},mes.eq.${mesN - 1})&select=vocal,instrumental`)
    if (JSON.stringify(lv).includes(nome)) {
      ;[...arr(g.vocal), ...arr(g.instrumental)].forEach(addDest)
    }
    // Gestor de EB — se definido (campo novo); não é gatilho de culto, fica pronto
    if (g.gestor_eb) addDest(g.gestor_eb)

    if (!dest.size) return

    const primeiro = String(nome).split(' ')[0]
    const quando = `${culto} · ${String(data).split('-').reverse().join('/')}`
    const assunto = `⚠ ${primeiro} não poderá — ${quando}`
    const corpo = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:22px">
      <h2 style="color:#b23b3b;font-size:17px;margin:0 0 10px">Recusa de presença na escala</h2>
      <p style="font-size:14px;color:#333;line-height:1.6"><strong>${esc(nome)}</strong> avisou que <strong>não poderá</strong> estar no <strong>${esc(quando)}</strong>.</p>
      ${motivo ? `<p style="font-size:14px;color:#333;line-height:1.6;background:#faf3f3;border-left:3px solid #d99;padding:8px 12px">Motivo: <em>${esc(motivo)}</em></p>` : `<p style="font-size:13px;color:#888">Sem motivo informado.</p>`}
      <p style="font-size:13px;color:#555;line-height:1.6">Vale a pena já organizar quem cobre essa função.</p>
      <p style="font-size:12px;color:#999;margin-top:18px">Aviso automático — Gestão LP · Promessa Lago dos Peixes</p>
    </div>`

    let enviados = 0
    const falhas = []
    const pessoas = []
    for (const d of dest.values()) {
      const r = await enviarEmail(token, d.email, assunto, corpo)
      if (r.ok) { enviados++; pessoas.push(d.nome) } else falhas.push({ nome: d.nome, email: d.email, motivo: r.motivo })
    }
    await registrarEnvio({
      tipo: 'recusa', ref: `${data}|${culto}`, detalhe: `${nome}${motivo ? ' — ' + motivo : ''}`,
      enviados, falhas, pessoas, origem: 'automatico', usuario: nome,
    })

    // marca a recusa como já avisada (o robô diário só pega as que ficaram sem aviso)
    if (enviados > 0) {
      const q = `data=eq.${encodeURIComponent(data)}&culto=eq.${encodeURIComponent(culto)}&membro_nome=eq.${encodeURIComponent(nome)}&status=eq.nao_pode`
      await banco(`confirmacoes?${q}`, {
        method: 'PATCH', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ avisado_em: new Date().toISOString() }),
      }).catch(() => {})
    }
  } catch (e) {
    console.error('avisarRecusa falhou:', e?.message)
  }
}

// Robô diário: rede de segurança. Pega recusas de cultos futuros que
// ficaram SEM aviso (ex.: o envio na hora falhou) e avisa a liderança.
export async function digestRecusasPendentes() {
  try {
    const token = process.env.RESEND_API_KEY
    if (!token) return 0
    const hoje = new Date().toISOString().slice(0, 10)
    const pend = await lista(`confirmacoes?status=eq.nao_pode&avisado_em=is.null&data=gte.${hoje}&select=data,culto,membro_nome,motivo&order=data.asc`)
    let n = 0
    for (const r of pend) {
      await avisarRecusa({ data: r.data, culto: r.culto, nome: r.membro_nome, motivo: r.motivo })
      n++
    }
    return n
  } catch (e) {
    console.error('digestRecusasPendentes falhou:', e?.message)
    return 0
  }
}
