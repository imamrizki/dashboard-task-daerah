import type { ServerItem, VaultEntry } from '../../shared/types'

// Satu baris = satu host SSH unik (kunci kredensial di vault), dipakai bersama oleh banyak daerah/produk.
export interface HostRow {
  id: string
  daerah: string[]
  products: string[]
  servers: string[]
  inList: boolean
  entry?: VaultEntry
}

export const isReadyEntry = (e?: VaultEntry): boolean => !!e && !!e.username && (e.hasPassword || !!e.privateKeyPath)

const byHost = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true })

export function buildHostRows(items: ServerItem[], entries: Record<string, VaultEntry>): HostRow[] {
  const map = new Map<string, { daerah: Set<string>; products: Set<string>; servers: Set<string> }>()
  for (const i of items) {
    if (!i.hostId) continue
    let r = map.get(i.hostId)
    if (!r) map.set(i.hostId, (r = { daerah: new Set(), products: new Set(), servers: new Set() }))
    r.daerah.add(i.kota_kabupaten)
    r.products.add(i.produk)
    if (i.server) r.servers.add(i.server)
  }
  const rows: HostRow[] = [...map.entries()].map(([id, r]) => ({
    id,
    daerah: [...r.daerah].sort(),
    products: [...r.products].sort(),
    servers: [...r.servers].sort(),
    inList: true,
    entry: entries[id]
  }))
  // Kredensial untuk host yang tidak (lagi) ada di daftar tetap ditampilkan agar bisa dikelola/dihapus.
  for (const [id, entry] of Object.entries(entries)) {
    if (!map.has(id)) rows.push({ id, daerah: [], products: [], servers: [], inList: false, entry })
  }
  return rows.sort((a, b) => byHost(a.id, b.id))
}

export type RowStatus = 'ALL' | 'has' | 'none'

export interface RowFilter {
  query: string
  server: string
  product: string
  status: RowStatus
}

export function filterRows(rows: HostRow[], f: RowFilter): HostRow[] {
  const q = f.query.trim().toLowerCase()
  return rows.filter((r) => {
    if (f.server !== 'ALL' && !r.servers.includes(f.server)) return false
    if (f.product !== 'ALL' && !r.products.includes(f.product)) return false
    const ready = isReadyEntry(r.entry)
    if (f.status === 'has' && !ready) return false
    if (f.status === 'none' && ready) return false
    if (!q) return true
    return r.id.toLowerCase().includes(q) || r.daerah.some((d) => d.toLowerCase().includes(q)) || (r.entry?.username ?? '').toLowerCase().includes(q)
  })
}
