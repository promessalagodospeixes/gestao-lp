import { SecHeader } from '../components/UI.jsx'
import { FileText, Download, Palette, BookOpen } from 'lucide-react'

// Documentos oficiais da Convenção (Igreja Adventista da Promessa).
// Para adicionar documentos da igreja local depois, basta incluir um novo
// grupo ou novos itens abaixo (titulo + url + opcional descr).
const GRUPOS = [
  {
    sec: 'Documentos da Convenção',
    icon: FileText,
    descr: 'Estatutos, regimentos, regulamentos e pareceres oficiais da IAP.',
    itens: [
      { titulo: 'Manual da Igreja Adventista da Promessa', url: 'https://promessistas.org/wp-content/uploads/2025/08/4-MANUAL-DA-IGREJA-v4.pdf' },
      { titulo: 'Código de Ética Pastoral', url: 'https://promessistas.org/wp-content/uploads/2025/08/3-CODIGO-DE-ETICA-PASTORAL_v4.pdf' },
      { titulo: 'Regulamento Eleitoral', url: 'https://promessistas.org/wp-content/uploads/2025/08/9-REGULAMENTO-ELEITORAL_v4.pdf' },
      { titulo: 'Regulamento da Igreja Local (mantida pela DCR)', url: 'https://promessistas.org/wp-content/uploads/2025/08/2-REGULAMENTO-IAPs-LOCAIS-MANTIDAS-PELAS-DCRs_v4.pdf' },
      { titulo: 'Estatuto Social da Convenção Geral', url: 'https://promessistas.org/wp-content/uploads/2025/08/7-ESTATUTO-DA-CONVENCAO-GERAL_v4.pdf' },
      { titulo: 'Estatuto Social da Convenção Regional', url: 'https://promessistas.org/wp-content/uploads/2025/08/5-ESTATUTO-DA-CONVENCAO-REGIONAL_v4.pdf' },
      { titulo: 'Regimento Interno da Convenção Geral', url: 'https://promessistas.org/wp-content/uploads/2025/08/8-REGIMENTO-DA-CONVENCAO-GERAL_V4.pdf' },
      { titulo: 'Regimento Interno da Convenção Regional', url: 'https://promessistas.org/wp-content/uploads/2025/08/6-REGIMENTO-DA-CONVENCAO-REGIONAL_v4.pdf' },
      { titulo: 'Plano Diretor da Educação Promessista (CEAP)', url: 'https://promessistas.org/wp-content/uploads/2024/01/Ebook_Plano-Diretor-da-Educacao-Promessista-CEAP.pdf' },
      { titulo: 'Parecer da Câmara Teológica 2024 — Eclesiologia', url: 'https://promessistas.org/wp-content/uploads/2024/10/PARECER-DA-CAMARA-TEOLOGICA-2024-ECLESIOLOGIA.pdf' },
      { titulo: 'Câmara Teológica 2024 — Texto de Eclesiologia aprovado', url: 'https://promessistas.org/wp-content/uploads/2024/10/Camara-Teologica-2024-TEXTO-ECLESIOLOGIA-APROVADO.pdf' },
    ],
  },
  {
    sec: 'Marca e Logotipos',
    icon: Palette,
    descr: 'Manual da marca e logos oficiais para uso em materiais da igreja.',
    itens: [
      { titulo: 'Manual da Marca (Identidade Visual)', url: 'https://promessistas.org/wp-content/uploads/2024/01/Manual-de-Identidade-Visual-Igreja-Adventista-da-Promessa.pdf' },
      { titulo: 'Logo oficial da IAP (Português)', url: 'https://drive.google.com/drive/folders/1Hq8Rb3AV3qRUbswJVjiRBfW3ExFBIa0k', drive: true },
      { titulo: 'Logotipos dos Ministérios (CG)', url: 'https://drive.google.com/drive/folders/18EzjL6BG6vd--IoUPeNxKzKa-lzn1_EY', drive: true },
    ],
  },
  {
    sec: 'Igrejas Vivas',
    icon: BookOpen,
    descr: 'Conheça o programa Igrejas Vivas — guia prático para a igreja local.',
    itens: [
      { titulo: 'E-book Igrejas Vivas', url: 'https://promessistas.org/wp-content/uploads/2026/01/EBOOK-IGREJAS-VIVAS.pdf' },
    ],
  },
]

export default function Downloads() {
  return (
    <div>
      <SecHeader title="Downloads de Documentos" />

      <div style={{ fontSize: 13, color: 'var(--g)', marginBottom: 18, lineHeight: 1.5 }}>
        Documentos oficiais da Igreja Adventista da Promessa para consulta e download.
        Toque em um item para abrir o arquivo numa nova aba.
      </div>

      {GRUPOS.map(grupo => {
        const Icon = grupo.icon
        return (
          <div key={grupo.sec} style={{ marginBottom: 26 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 4 }}>
              <Icon size={18} style={{ color: 'var(--cy)' }} />
              <div style={{ fontWeight: 800, fontSize: 15, color: 'var(--w)' }}>{grupo.sec}</div>
            </div>
            {grupo.descr && (
              <div style={{ fontSize: 12, color: 'var(--g)', marginBottom: 10, marginLeft: 27 }}>{grupo.descr}</div>
            )}

            <div style={{ display: 'grid', gap: 9 }}>
              {grupo.itens.map(item => (
                <a
                  key={item.url}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: 'flex', alignItems: 'center', gap: 12,
                    background: 'var(--s1)', border: '1px solid var(--bd)', borderRadius: 11,
                    padding: '13px 15px', textDecoration: 'none', color: 'inherit',
                  }}
                >
                  <div style={{
                    flexShrink: 0, width: 38, height: 38, borderRadius: 9,
                    background: 'var(--cdim)', border: '1px solid var(--cgl)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                    <FileText size={18} style={{ color: 'var(--cy)' }} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--w)' }}>{item.titulo}</div>
                    <div style={{ fontSize: 11, color: 'var(--g)' }}>{item.drive ? 'Pasta no Google Drive' : 'Documento PDF'}</div>
                  </div>
                  <Download size={17} style={{ color: 'var(--cy)', flexShrink: 0 }} />
                </a>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
