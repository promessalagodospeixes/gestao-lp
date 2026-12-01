export const MESES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro']
export const MESES_A = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez']
export const DIAS = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb']

export const PERFIL_LABEL = {
  pastor: 'Pastor',
  secretario: 'Secretário',
  tesoureiro: 'Tesoureiro',
  'gestor-vocal': 'Gestor',
  'gestor-instrumental': 'Gestor',
  professor: 'Professor EB',
  aluno: 'Aluno EB',
  membro: 'Membro',
}

export const DISP_LABEL = {
  semanal: 'Semanal',
  'quinzenal-sab': 'Quinzenal Sáb',
  'quinzenal-dom': 'Quinzenal Dom',
  'quinzenal-alt': 'Quinzenal Alt',
  mensal: 'Mensal',
  bimestral: 'Bimestral',
  trimestral: 'Trimestral',
  livre: 'Livre',
}

export const DISP_OPTS = [
  ['semanal','Semanal'],
  ['quinzenal-sab','Quinzenal Sábados'],
  ['quinzenal-dom','Quinzenal Domingos'],
  ['quinzenal-alt','Quinzenal Alternado'],
  ['mensal','Mensal'],
  ['bimestral','Bimestral'],
  ['trimestral','Trimestral'],
  ['livre','Livre'],
]

export const fmtBR = (d) => {
  if (!d) return ''
  const date = typeof d === 'string' ? new Date(d + 'T00:00:00') : d
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

export const getSabDom = (month, year) => {
  const sabs = [], doms = []
  const days = new Date(year, month + 1, 0).getDate()
  for (let i = 1; i <= days; i++) {
    const d = new Date(year, month, i)
    if (d.getDay() === 6) sabs.push(d)
    if (d.getDay() === 0) doms.push(d)
  }
  return { sabs, doms }
}

// Saturdays and Sundays interleaved in chronological order, keeping each item's
// original index (sab-N / dom-N) so it still maps to the right escala slot
export const getCultosOrdenados = (month, year, especiais = [], incluirCancelados = false) => {
  const { sabs, doms } = getSabDom(month, year)
  const doMes = (especiais || []).filter(e => {
    const d = new Date(e.data + 'T00:00:00')
    return d.getMonth() === month && d.getFullYear() === year
  })
  const espDe = (data) => doMes.find(e => e.substitui && !e.cancela && e.data === data.toISOString().slice(0, 10))
  // Dia marcado como "sem culto": CONTINUA na lista, mas com tarja (cancelado + motivo)
  const cancelDe = (data) => doMes.find(e => e.cancela && e.data === data.toISOString().slice(0, 10))
  const comCancel = (data, base) => {
    const cc = cancelDe(data)
    return cc ? { ...base, esp: null, cancelado: true, motivo: cc.nome || '' } : base
  }
  const itens = [
    // Cultos padrão; se um especial SUBSTITUI o dia, o card ganha nome/hora dele.
    // Se o dia estiver CANCELADO, vem marcado (cancelado/motivo) em vez de sumir.
    ...sabs.map((data, idx) => comCancel(data, { data, tipo: 'sab', idx, esp: espDe(data) || null })),
    ...doms.map((data, idx) => comCancel(data, { data, tipo: 'dom', idx, esp: espDe(data) || null })),
    // Cultos EXTRAS (vigília, ceia fora do padrão...) viram cards próprios
    ...doMes.filter(e => !e.substitui && !e.cancela).map(e => ({
      data: new Date(e.data + 'T00:00:00'), tipo: 'esp', idx: e.id, esp: e,
    })),
  ]
  itens.sort((a, b) => a.data - b.data)
  // Por padrão, dias "sem culto" não aparecem (Pregação, Louvor, Dashboard etc.).
  // A Escala de Culto passa incluirCancelados=true pra mostrar o card vermelho.
  return incluirCancelados ? itens : itens.filter(c => !c.cancelado)
}

// Nome interno do culto (usado em setlists/pregação): extras usam o nome próprio;
// substituições mantêm o nome padrão para não quebrar registros existentes
export const cultoNomeDe = (c) => c.tipo === 'esp' ? (c.esp?.nome || 'Culto Especial') : (c.tipo === 'sab' ? 'Sábado Manhã' : 'Domingo Noite')

// Rótulo exibido nas telas e mensagens
export const cultoLabelDe = (c) => {
  if (c.esp) return `${c.esp.nome}${c.esp.hora ? ` · ${c.esp.hora}` : ''}`
  return c.tipo === 'sab' ? 'Sábado — Manhã' : 'Domingo — Noite'
}

// Check if date is first Saturday of the month (Café e Conexão)
export const isCafeConexao = (date) => {
  const d = typeof date === 'string' ? new Date(date + 'T00:00:00') : date
  if (d.getDay() !== 6) return false
  // First saturday = day <= 7
  return d.getDate() <= 7
}

export const nextWeekend = () => {
  const hoje = new Date()
  hoje.setHours(0, 0, 0, 0)
  let d = new Date(hoje)
  while (d.getDay() !== 6 && d.getDay() !== 0) d.setDate(d.getDate() + 1)
  const sab = d.getDay() === 6 ? d : new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1)
  const dom = new Date(sab.getFullYear(), sab.getMonth(), sab.getDate() + 1)
  return { sab, dom }
}

export const isAdmin = (user) => ['pastor', 'secretario'].includes(user?.perfil)
export const isPastor = (user) => user?.perfil === 'pastor'
export const isGestorLouvor = (user) => ['pastor', 'secretario', 'gestor-vocal', 'gestor-instrumental'].includes(user?.perfil)

// Detecta qual ministério o usuário lidera a partir dos cargos na Liderança (legado)
export const detectarMinisterio = (cargos) => {
  const t = (Array.isArray(cargos) ? cargos.join(' ') : cargos || '').toLowerCase()
  if (t.includes('mca') || t.includes('criança') || t.includes('infantil')) return 'Ministério das Crianças'
  if (t.includes('jovem') || t.includes('juventude') || t.includes(' mj')) return 'Ministério Jovem'
  if (t.includes('homem') || t.includes(' mh')) return 'Ministério dos Homens'
  if (t.includes('mulher') || t.includes('feminino') || t.includes(' mm')) return 'Ministério das Mulheres'
  if (t.includes('louvor') || t.includes('musical')) return 'Ministério de Louvor'
  if (t.includes('intercess') || t.includes('oração')) return 'Ministério de Intercessão'
  if (t.includes('escola') || t.includes('bíblica') || t.includes('biblica') || t.includes(' eb')) return 'Escola Bíblica'
  return null
}
// Pastor e Tesoureiro: acesso ao módulo Financeiro
export const isFinanceiro = (user) => ['pastor', 'tesoureiro'].includes(user?.perfil)

// Um líder pode acumular mais de um cargo. `cargo` é salvo como JSON (array)
// mas registros antigos guardam uma string única — aceita os dois formatos.
export const cargosArray = (cargo) => {
  if (Array.isArray(cargo)) return cargo
  if (!cargo) return []
  try {
    const parsed = JSON.parse(cargo)
    return Array.isArray(parsed) ? parsed : [cargo]
  } catch {
    return [cargo]
  }
}

export const waLink = (tel, msg) => {
  const num = (tel || '').replace(/\D/g, '')
  const formatted = num.length === 11 ? '55' + num : num.length === 10 ? '55' + num : num
  return `https://wa.me/${formatted}?text=${encodeURIComponent(msg)}`
}

// Normalize string for accent-insensitive search
// Retorna "Primeiro Último" com Title Case
export const primeiroUltimo = (nomeCompleto) => {
  const toTitle = s => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()
  const parts = String(nomeCompleto ?? '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return ''
  if (parts.length <= 2) return parts.map(toTitle).join(' ')
  return `${toTitle(parts[0])} ${toTitle(parts[parts.length - 1])}`
}

// Retorna nome_exibicao do membro se definido, senão primeiroUltimo
// membros = array de membros do estado global
export const nomeDisp = (nomeCompleto, membros = []) => {
  if (!nomeCompleto) return ''
  const m = membros.find(x => x.nome === nomeCompleto)
  return m?.nome_exibicao || primeiroUltimo(nomeCompleto)
}

export const normalizar = (str) => {
  return (str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

// Dada uma fun\u00e7\u00e3o (ex: "Dire\u00e7\u00e3o", "Teclado", "Vocal 1", "Professor Infantil"),
// devolve os NOMES dos membros que fazem essa fun\u00e7\u00e3o, segundo o Registro de Fun\u00e7\u00f5es.
// Casa de forma flex\u00edvel: ignora acento/caixa e aceita prefixo nos dois sentidos
// ("Vocal 1" casa com a fun\u00e7\u00e3o "Vocal"; "Teclado" casa com "Teclado").
export const grupoFuncao = (funcoes = [], label = '') => {
  const b = normalizar(label).trim()
  if (!b) return []
  const nomes = new Set()
  for (const f of (funcoes || [])) {
    const a = normalizar(f?.nome).trim()
    if (a && (b === a || b.startsWith(a + ' ') || a.startsWith(b + ' ') || b.startsWith(a) || a.startsWith(b))) {
      for (const n of (f.membros || [])) nomes.add(n)
    }
  }
  return [...nomes]
}

// Máscara de CEP: 00000-000
export const cepMascara = (v) => {
  const d = (v || '').replace(/\D/g, '').slice(0, 8)
  return d.length > 5 ? d.slice(0, 5) + '-' + d.slice(5) : d
}

// Busca o CEP no ViaCEP (grátis, sem chave) e devolve rua/bairro/cidade/UF.
// Devolve null se o CEP não existir ou a consulta falhar.
export async function buscaCep(cep) {
  const d = (cep || '').replace(/\D/g, '')
  if (d.length !== 8) return null
  try {
    const r = await fetch(`https://viacep.com.br/ws/${d}/json/`)
    if (!r.ok) return null
    const j = await r.json()
    if (!j || j.erro) return null
    return {
      endereco: j.logradouro || '',
      bairro: j.bairro || '',
      cidade: j.localidade || '',
      uf: (j.uf || '').toUpperCase(),
    }
  } catch { return null }
}

// Always uppercase names
export const toUpperName = (str) => (str || '').toUpperCase()

// WhatsApp messages — escopo: 'mes' | 'fds' | 'dia'
export const MSG_ESCALA = [
  (nome, escala, escopo='mes') => {
    const intro = escopo==='dia' ? `Você está escalado(a) para o seguinte compromisso:`
      : escopo==='fds' ? `Segue sua escalação para o próximo final de semana. Contamos com você:`
      : `Só passando pra te avisar que esse mês contamos com a sua participação. Veja abaixo os dias em que você está escalado(a):`
    return `Paz, ${nome}!\n\n${intro}\n\n${escala}\n\nQualquer dúvida ou necessidade de troca, fale com a gente. Que Deus abençoe seu serviço!`
  },
  (nome, escala, escopo='mes') => {
    const intro = escopo==='dia' ? `Confirmando sua escalação para este dia:`
      : escopo==='fds' ? `Que bom contar com você neste final de semana! Segue sua escalação:`
      : `Que bom contar com você esse mês. Segue abaixo sua participação na escala:`
    return `Olá, ${nome}!\n\n${intro}\n\n${escala}\n\nEstamos juntos! Qualquer coisa é só chamar.`
  },
  (nome, escala, escopo='mes') => {
    const intro = escopo==='dia' ? `Sua escalação para este dia:`
      : escopo==='fds' ? `É uma alegria servir junto com você neste final de semana:`
      : `Passando pra compartilhar sua escala desse mês. É uma alegria servir junto com você:`
    return `Oi, ${nome}!\n\n${intro}\n\n${escala}\n\nConte com nossas orações. Deus abençoe seu serviço!`
  },
  (nome, escala) => {
    return `Paz, ${nome}!\n\nPassando pra te lembrar que esse final de semana é você! Confirme sua presença e fique atento ao horário.\n\n${escala}\n\nQualquer dúvida ou imprevisto, fale com a gente com antecedência. Deus abençoe seu serviço!`
  },
]

// WhatsApp messages for Escola Bíblica schedule
export const MSG_EB = [
  (nome, escala, escopo='mes') => {
    const intro = escopo==='dia' ? `Você está escalado(a) na Escola Bíblica para o seguinte sábado:` : `Passando pra avisar sobre sua escala na Escola Bíblica esse mês:`
    return `Paz, ${nome}!\n\n${intro}\n\n${escala}\n\nQualquer dúvida ou necessidade de troca, é só chamar. Que Deus abençoe seu serviço!`
  },
  (nome, escala, escopo='mes') => {
    const intro = escopo==='dia' ? `Confirmando sua participação na Escola Bíblica:` : `Segue sua participação na Escola Bíblica esse mês:`
    return `Olá, ${nome}!\n\n${intro}\n\n${escala}\n\nContamos com você! Qualquer coisa é só falar com a gente.`
  },
  (nome, escala, escopo='mes') => {
    const intro = escopo==='dia' ? `Sua escalação na Escola Bíblica:` : `É uma alegria contar com você na Escola Bíblica. Veja sua escala desse mês:`
    return `Oi, ${nome}!\n\n${intro}\n\n${escala}\n\nDeus abençoe! Conte com nossas orações.`
  },
  (nome, escala) => {
    return `Paz, ${nome}!\n\nPassando pra te lembrar que esse sábado é você na Escola Bíblica! Confirme sua presença e nos avise caso precise de troca.\n\n${escala}\n\nQue Deus abençoe seu serviço!`
  },
]

export const MSG_LV = [
  (nome, escala, escopo='mes') => {
    const intro = escopo==='dia' ? `Seguem as informações para o seu serviço no dia:` : escopo==='fds' ? `Segue sua escalação de louvor para o próximo final de semana:` : `Passando pra compartilhar sua escala de louvor nesse mês. Contamos com você:`
    return `Paz, ${nome}!\n\n${intro}\n\n${escala}\n\nQualquer dúvida ou necessidade de troca, fale com a gente. Que Deus abençoe seu serviço!`
  },
  (nome, escala, escopo='mes') => {
    const intro = escopo==='dia' ? `Você está escalado(a) para o dia de hoje na equipe de louvor:` : escopo==='fds' ? `Que alegria ter você na equipe neste final de semana!` : `Que alegria ter você na equipe de louvor! Segue sua participação esse mês:`
    return `Olá, ${nome}!\n\n${intro}\n\n${escala}\n\nEstamos juntos! Qualquer coisa é só chamar.`
  },
  (nome, escala, escopo='mes') => {
    const intro = escopo==='dia' ? `Sua escalação de louvor para hoje:` : escopo==='fds' ? `É uma honra servir ao Senhor com você neste final de semana!` : `É uma honra servir ao Senhor com você! Veja abaixo sua escala de louvor desse mês:`
    return `Oi, ${nome}!\n\n${intro}\n\n${escala}\n\nConte com nossas orações. Deus te abençoe!`
  },
  (nome, escala) => {
    return `Paz, ${nome}!\n\nPassando pra te lembrar que esse final de semana é você na equipe de louvor! Confirme sua presença e fique atento ao horário.\n\n${escala}\n\nEstamos juntos! Deus te abençoe!`
  },
]

// Formatação do WhatsApp: *negrito* e _itálico_
export const MSG_PREG = (nome, data, tema, serie, linkYt, linkRec, obs) => {
  let msg = `Paz, ${nome}!\n\nVocê está confirmado(a) para pregar no dia *${data}*.\n`
  if (serie) msg += `\n*Série:* ${serie}`
  if (tema) msg += `\n*Tema:* _${tema}_`
  if (linkYt) msg += `\n▶️ *YouTube:* ${linkYt}`
  if (linkRec) msg += `\n📎 *Material:* ${linkRec}`
  if (obs) msg += `\n\n${obs}`
  msg += `\n\nQue Deus te use poderosamente!`
  return msg
}

// Mensagem completa para o grupo — suporta setlist, solos vocais e músicas por instrumentista
// slot.vocal = [{disp, solos: 'todos' | [1,2] | undefined}]
// slot.inst  = {papel: [{disp, louvores:[1,2]}]}
// slot.musicas = [{nome}] (em ordem)
// Usa formatação do WhatsApp: *negrito* e _itálico_
export const MSG_GRUPO_LV = (slots, secao = 'completo') => {
  const linhas = []
  slots.forEach(s => {
    linhas.push(`*=== ${s.label.toUpperCase()} — ${fmtBR(s.data)} ===*`)

    if (secao !== 'instrumental' && s.vocal.length) {
      linhas.push('')
      linhas.push('*VOCAL*')
      s.vocal.forEach(v => {
        let linha = `  ${v.disp}`
        if (v.solos === 'todos') {
          linha += ' _(solo em todos)_'
        } else if (Array.isArray(v.solos) && v.solos.length) {
          const nms = v.solos.map(n => s.musicas?.[n-1]?.nome || `L${n}`).filter(Boolean)
          linha += nms.length ? ` _(solo: ${nms.join(', ')})_` : ` _(solo: L${v.solos.join(', L')})_`
        }
        linhas.push(linha)
      })
    }

    if (secao !== 'vocal') {
      const instEntries = Object.entries(s.inst)
      if (instEntries.length) {
        linhas.push('')
        linhas.push('*INSTRUMENTAL*')
        linhas.push('')
        instEntries.forEach(([papel, pessoas]) => {
          pessoas.forEach(p => {
            let linha = `*${papel}:* ${p.disp}`
            const total = s.musicas?.length || 0
            if (p.louvores?.length && total && p.louvores.length >= total) {
              // Marcou todos os louvores do setlist = (todos)
              linha += ' _(todos)_'
            } else if (p.louvores?.length) {
              const nms = p.louvores.map(n => s.musicas?.[n-1]?.nome || `L${n}`).filter(Boolean)
              linha += nms.length ? ` — _${nms.join(', ')}_` : ` — _L${p.louvores.join(', L')}_`
            } else if (pessoas.length === 1 && papel !== 'Fundo de Pregação') {
              // Uma pessoa só no instrumento = toca todos os louvores
              // (Fundo de Pregação é vaga única sem músicas — não leva "(todos)")
              linha += ' _(todos)_'
            }
            linhas.push(linha)
          })
        })
      }
    }

    if (s.musicas?.length) {
      linhas.push('')
      linhas.push('*MUSICAS DO DIA*')
      s.musicas.forEach((m, i) => {
        const info = [m.tomIg||m.tom_ig ? `Tom ${m.tomIg||m.tom_ig}` : null, m.bpm ? `${m.bpm} BPM` : null].filter(Boolean)
        linhas.push(`*${i+1}.* ${m.nome}${info.length ? ` (${info.join(' · ')})` : ''}`)
      })
    }

    linhas.push('')
  })
  return linhas.join('\n').trim()
}

// Formatação do WhatsApp: *negrito* e _itálico_
export const MSG_GRUPO_CULTO = (slots) => {
  const linhas = []
  slots.forEach(s => {
    linhas.push(`*=== ${s.label.toUpperCase()} — ${fmtBR(s.data)} ===*`)
    linhas.push('')
    if (s.pregador) linhas.push(`🎙️ *Pregação:* ${s.pregador}`)
    if (s.dir) linhas.push(`*Direção:* ${s.dir}`)
    if (s.voc) linhas.push(`*Vocal Solo:* ${s.voc}`)
    if (s.mor) linhas.push(`*Mordomia:* ${s.mor}`)
    if (s.por) linhas.push(`*Portaria:* ${s.por}`)
    if (s.ord) linhas.push(`*Ordenado do Dia:* ${s.ord}`)
    linhas.push('')
  })
  return linhas.join('\n').trim()
}

// ── CPF ──
// Confere os dois dígitos verificadores. Pega erro de digitação e número inventado.
export const cpfValido = (v) => {
  const d = String(v || '').replace(/\D/g, '')
  if (d.length !== 11) return false
  if (d.split('').every((c) => c === d[0])) return false
  for (const [qtd, peso] of [[9, 10], [10, 11]]) {
    let soma = 0
    for (let i = 0; i < qtd; i++) soma += Number(d[i]) * (peso - i)
    let resto = (soma * 10) % 11
    if (resto === 10) resto = 0
    if (resto !== Number(d[qtd])) return false
  }
  return true
}

// 000.000.000-00 enquanto a pessoa digita
export const cpfMascara = (v) => {
  const d = String(v || '').replace(/\D/g, '').slice(0, 11)
  if (d.length <= 3) return d
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
}

// ── Data digitada (dd/mm/aaaa) ──
// Para quem tem dificuldade com o seletor de calendário: digita só os números.
export const dataParaBR = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''))
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

// Vai colocando a barra conforme digita: 1 → 12 → 12/0 → 12/07 → 12/07/2013
export const dataMascara = (txt) => {
  const d = String(txt || '').replace(/\D/g, '').slice(0, 8)
  if (d.length <= 2) return d
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`
}

// Devolve aaaa-mm-dd, ou '' se a data estiver incompleta ou não existir (31/02)
export const dataParaISO = (txt) => {
  const d = String(txt || '').replace(/\D/g, '')
  if (d.length !== 8) return ''
  const dia = +d.slice(0, 2), mes = +d.slice(2, 4), ano = +d.slice(4)
  if (mes < 1 || mes > 12 || dia < 1 || ano < 1900 || ano > 2100) return ''
  const data = new Date(ano, mes - 1, dia)
  if (data.getDate() !== dia || data.getMonth() !== mes - 1 || data.getFullYear() !== ano) return ''
  return `${d.slice(4)}-${d.slice(2, 4)}-${d.slice(0, 2)}`
}
