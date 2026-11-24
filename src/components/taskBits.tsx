// Potongan tampilan task yang dipakai bersama halaman Task dan Dashboard.
import { slaBadge, slaKind } from '../../shared/sla'
import type { TaskRow } from '../lib/tasks'

export const fmtDateTime = (iso: string) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))
export const fmtDue = (d: string | null) => (d ? d.split('-').reverse().join('/') : '-')
// Jam deploy: "16:00" dipotong dari "16:00:00"; teks lain (mis. "Bebas") ditampilkan apa adanya.
export const fmtTime = (t: string) => (/^\d{1,2}:\d{2}/.test(t) ? t.slice(0, 5) : t.trim())

// Warna badge tracker: Bug Fix merah, Support kuning, lainnya (Enhancement dst.) hijau.
export const trackerClass = (t: string) => (/bug/i.test(t) ? 'badge-bad' : /support/i.test(t) ? 'badge-warn' : 'badge-ok')

export function SlaCell({ row, s }: { row: TaskRow; s: Parameters<typeof slaBadge>[1] }) {
  if (!row.sla)
    return (
      <span
        className="muted"
        title={!slaKind(row.issue.tracker) ? 'Tracker tidak diatur pedoman SLA' : 'Riwayat status belum diambil (menyusul di sinkron berikutnya)'}
      >
        -
      </span>
    )
  const b = slaBadge(row.sla, s)
  return (
    <span className={`badge ${b.cls}`} title={b.title}>
      {b.text}
    </span>
  )
}

export function Kpi({
  title,
  value,
  sub,
  color,
  onClick,
  hint
}: {
  title: string
  value: number | string
  sub: string
  color: string
  onClick?: () => void
  hint?: string
}) {
  const style = { '--accent-c': color } as React.CSSProperties
  const body = (
    <>
      <div className="kpi-title">{title}</div>
      <div className="kpi-value">{value}</div>
      <div className="kpi-sub">{sub}</div>
    </>
  )
  return onClick ? (
    <button type="button" className="kpi kpi-link" style={style} onClick={onClick} title={hint}>
      {body}
    </button>
  ) : (
    <div className="kpi" style={style} title={hint}>
      {body}
    </div>
  )
}
