import type { ServerItem } from '../../shared/types'
import type { DbFilter } from '../lib/data'
import { productColor } from '../lib/productColors'
import { useStore, type View } from '../store'

const VIEWS: { id: View; label: string }[] = [
  { id: 'cards', label: '📑 Kartu' },
  { id: 'table', label: '📋 Tabel' },
  { id: 'stats', label: '📈 Statistik' }
]

export function Toolbar({ items, shown }: { items: ServerItem[]; shown: number }) {
  const { filters, view, setFilter, setView } = useStore()

  const servers = [...new Set(items.map((i) => i.server).filter(Boolean))].sort()
  const products = new Map<string, number>()
  for (const i of items) products.set(i.produk, (products.get(i.produk) ?? 0) + 1)
  const productList = [...products.entries()].sort(([a], [b]) => a.localeCompare(b))

  return (
    <>
      <section className="toolbar">
        <input
          className="search"
          type="search"
          placeholder="Cari daerah, kode area, IP SSH, IP DB, versi, PIC…"
          value={filters.query}
          onChange={(e) => setFilter({ query: e.target.value })}
          aria-label="Cari"
        />
        <select value={filters.server} onChange={(e) => setFilter({ server: e.target.value })} aria-label="Filter server">
          <option value="ALL">Semua Server</option>
          {servers.map((s) => (
            <option key={s} value={s}>
              Server: {s}
            </option>
          ))}
        </select>
        <select value={filters.db} onChange={(e) => setFilter({ db: e.target.value as DbFilter })} aria-label="Filter engine database">
          <option value="ALL">Semua Engine DB</option>
          <option value="3306">MySQL (Port 3306)</option>
          <option value="1521">Oracle (Port 1521)</option>
        </select>
        <div className="segmented" role="tablist" aria-label="Tampilan">
          {VIEWS.map((v) => (
            <button key={v.id} role="tab" aria-selected={view === v.id} className={view === v.id ? 'active' : ''} onClick={() => setView(v.id)}>
              {v.label}
            </button>
          ))}
        </div>
        <span className="muted count">
          {shown} dari {items.length}
        </span>
      </section>

      <section className="pills" aria-label="Filter produk">
        <button className={`pill ${filters.product === 'ALL' ? 'active' : ''}`} onClick={() => setFilter({ product: 'ALL' })}>
          Semua Produk <span className="pill-badge">{items.length}</span>
        </button>
        {productList.map(([p, n]) => (
          <button
            key={p}
            className={`pill ${filters.product === p ? 'active' : ''}`}
            style={{ '--pill-c': productColor(p) } as React.CSSProperties}
            onClick={() => setFilter({ product: p })}
          >
            {p} <span className="pill-badge">{n}</span>
          </button>
        ))}
      </section>
    </>
  )
}
