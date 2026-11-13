import type { HostRef, ServerItem } from '../../shared/types'

export type DbFilter = 'ALL' | '3306' | '1521'

export type CredFilter = 'ALL' | 'ready' | 'none'

export interface Filters {
  query: string
  product: string
  server: string
  db: DbFilter
  cred: CredFilter
}

export const EMPTY_FILTERS: Filters = { query: '', product: 'ALL', server: 'ALL', db: 'ALL', cred: 'ALL' }

export const hostLabel = (h: HostRef | null): string => (h ? `${h.host}:${h.port}` : '')

// Tanpa data DB dianggap MySQL (3306), sama seperti dashboard lama.
export const dbPort = (i: ServerItem): number => i.db?.port ?? 3306
export const dbEngine = (i: ServerItem): 'Oracle' | 'MySQL' => (dbPort(i) === 1521 ? 'Oracle' : 'MySQL')

// isReady hanya diberikan saat vault terbuka; tanpa itu filter kredensial diabaikan.
export function filterItems(items: ServerItem[], f: Filters, isReady?: (i: ServerItem) => boolean): ServerItem[] {
  const q = f.query.trim().toLowerCase()
  return items.filter((i) => {
    if (f.product !== 'ALL' && i.produk !== f.product) return false
    if (f.server !== 'ALL' && i.server !== f.server) return false
    if (f.db !== 'ALL' && String(dbPort(i)) !== f.db) return false
    if (isReady && f.cred !== 'ALL' && isReady(i) !== (f.cred === 'ready')) return false
    if (!q) return true
    const hay = [
      i.kota_kabupaten,
      i.kode_area,
      i.versi,
      i.server,
      i.ssh?.host,
      i.ssh?.port,
      i.db?.host,i.db?.port,
      i.am,
      i.nama,
      i.no_hp,
      i.add_ons,
      i.produk
    ]
      .filter((v) => v !== undefined && v !== null && v !== '')
      .join(' ')
      .toLowerCase()
    return hay.includes(q)
  })
}

export function groupByProduct(items: ServerItem[]): [string, ServerItem[]][] {
  const map = new Map<string, ServerItem[]>()
  for (const i of items) {
    const key = i.produk || 'LAINNYA'
    const list = map.get(key)
    if (list) list.push(i)
    else map.set(key, [i])
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b))
}

export interface Kpis {
  totalProduk: number
  totalDaerah: number
  topServer: { name: string; count: number; pct: number } | null
  mysql: number
  oracle: number
}

export function computeKpis(items: ServerItem[]): Kpis {
  const servers = new Map<string, number>()
  let oracle = 0
  for (const i of items) {
    const s = i.server || 'UNKNOWN'
    servers.set(s, (servers.get(s) ?? 0) + 1)
    if (dbPort(i) === 1521) oracle++
  }
  let top: Kpis['topServer'] = null
  for (const [name, count] of servers) {
    if (!top || count > top.count) top = { name, count, pct: Math.round((count / items.length) * 100) }
  }
  return {
    totalProduk: new Set(items.map((i) => i.produk)).size,
    totalDaerah: items.length,
    topServer: top,
    mysql: items.length - oracle,
    oracle
  }
}

export function distribution(items: ServerItem[], key: (i: ServerItem) => string): [string, number][] {
  const map = new Map<string, number>()
  for (const i of items) {
    const k = key(i)
    map.set(k, (map.get(k) ?? 0) + 1)
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}
