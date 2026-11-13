import type { ServerItem } from '../../shared/types'
import { distribution } from '../lib/data'

function BarGroup({ title, rows, total, color }: { title: string; rows: [string, number][]; total: number; color: string }) {
  return (
    <div className="stat-box">
      <h3>{title}</h3>
      <div className="bars">
        {rows.map(([key, val]) => {
          const pct = Math.round((val / total) * 100)
          return (
            <div className="bar-row" key={key}>
              <div className="bar-info">
                <span>{key}</span>
                <span>
                  {val} titik ({pct}%)
                </span>
              </div>
              <div className="track" role="img" aria-label={`${key}: ${pct}%`}>
                <div className="fill" style={{ width: `${pct}%`, background: color }} />
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function StatsView({ items }: { items: ServerItem[] }) {
  const total = items.length
  return (
    <div className="stats">
      <BarGroup title="Distribusi per Produk" rows={distribution(items, (i) => i.produk)} total={total} color="var(--accent-blue)" />
      <BarGroup title="Distribusi Tipe Server" rows={distribution(items, (i) => i.server || 'Belum Ditentukan')} total={total} color="var(--accent-green)" />
      <BarGroup title="Distribusi Versi Aplikasi" rows={distribution(items, (i) => i.versi || 'Tanpa Versi')} total={total} color="var(--accent-purple)" />
    </div>
  )
}
