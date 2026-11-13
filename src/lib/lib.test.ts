import { describe, expect, it } from 'vitest'
import type { ServerItem } from '../../shared/types'
import { normalizeItems } from '../../electron/services/normalize'
import { csvCell, toCsv } from './csv'
import { EMPTY_FILTERS, computeKpis, dbEngine, distribution, filterItems, groupByProduct } from './data'
import { splitLinks } from './links'

const mk = (over: Record<string, unknown>) => over
const items: ServerItem[] = normalizeItems([
  mk({ kota_kabupaten: 'KAB. A', kode_area: '1', produk: 'PBB-P2', versi: 'V3', server: 'VM IDC', ip_port_ssh_akses_tv_production: 'IP : 10.0.0.1 PORT : 22', ip_port_db_production: 'IP : localhost PORT : 3306', nama: 'Budi' }),
  mk({ kota_kabupaten: 'KAB. B', kode_area: '2', produk: 'BPHTB', versi: '', server: 'DINAS', ip_port_ssh_akses_tv_production: 'IP : 10.0.0.2 PORT : 2222', ip_port_db_production: 'IP : localhost PORT : 1521' }),
  mk({ kota_kabupaten: 'KAB. C', kode_area: '3', produk: 'PBB-P2', server: 'VM IDC', no_hp: '+62 812-1' })
])

describe('filterItems', () => {
  it('tanpa filter mengembalikan semua', () => expect(filterItems(items, EMPTY_FILTERS)).toHaveLength(3))
  it('filter produk, server, dan engine DB', () => {
    expect(filterItems(items, { ...EMPTY_FILTERS, product: 'PBB-P2' })).toHaveLength(2)
    expect(filterItems(items, { ...EMPTY_FILTERS, server: 'DINAS' }).map((i) => i.kota_kabupaten)).toEqual(['KAB. B'])
    expect(filterItems(items, { ...EMPTY_FILTERS, db: '1521' })).toHaveLength(1)
    // tanpa data DB dihitung MySQL
    expect(filterItems(items, { ...EMPTY_FILTERS, db: '3306' })).toHaveLength(2)
  })
  it('pencarian teks bebas (host, PIC, port, tidak sensitif huruf)', () => {
    expect(filterItems(items, { ...EMPTY_FILTERS, query: '10.0.0.2' })).toHaveLength(1)
    expect(filterItems(items, { ...EMPTY_FILTERS, query: 'bUdI' })).toHaveLength(1)
    expect(filterItems(items, { ...EMPTY_FILTERS, query: '2222' })).toHaveLength(1)
    expect(filterItems(items, { ...EMPTY_FILTERS, query: 'tidak-ada' })).toHaveLength(0)
  })
})

describe('agregasi', () => {
  it('groupByProduct terurut', () => {
    expect(groupByProduct(items).map(([p, l]) => `${p}:${l.length}`)).toEqual(['BPHTB:1', 'PBB-P2:2'])
  })
  it('computeKpis', () => {
    const k = computeKpis(items)
    expect(k).toMatchObject({ totalProduk: 2, totalDaerah: 3, mysql: 2, oracle: 1 })
    expect(k.topServer).toEqual({ name: 'VM IDC', count: 2, pct: 67 })
    expect(computeKpis([]).topServer).toBeNull()
  })
  it('distribution urut menurun', () => {
    expect(distribution(items, (i) => i.server)).toEqual([['VM IDC', 2], ['DINAS', 1]])
  })
  it('dbEngine', () => expect(items.map(dbEngine)).toEqual(['MySQL', 'Oracle', 'MySQL']))
})

describe('csv', () => {
  it('escape kutip, koma, dan baris baru', () => {
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('x\ny')).toBe('"x\ny"')
  })
  it('mencegah formula injection tanpa merusak nomor telepon', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)")
    expect(csvCell('@cmd')).toBe("'@cmd")
    expect(csvCell('-cmd|x')).toBe("'-cmd|x")
    expect(csvCell('+62 812-1')).toBe('+62 812-1')
    expect(csvCell('0812-1954')).toBe('0812-1954')
  })
  it('toCsv: header, CRLF tunggal, urutan per produk', () => {
    const csv = toCsv(groupByProduct(items))
    const lines = csv.split('\r\n')
    expect(lines[0]).toBe('No,Produk,Kota_Kabupaten,Kode_Area,Versi,Server,AM,PIC,No_HP,SSH_IP,SSH_Port,DB_IP,DB_Port')
    expect(lines[1]).toBe('1,BPHTB,KAB. B,2,,DINAS,,,,10.0.0.2,2222,localhost,1521')
    expect(lines).toHaveLength(5)
    expect(csv.includes('\r\r')).toBe(false)
  })
})

describe('splitLinks', () => {
  it('mengenali URL dan memangkas tanda baca di ujung', () => {
    expect(splitLinks('buka https://a.id/x, lalu (http://10.0.0.1:8053/kjp/).')).toEqual([
      { text: 'buka ' },
      { text: 'https://a.id/x', href: 'https://a.id/x' },
      { text: ', lalu (' },
      { text: 'http://10.0.0.1:8053/kjp/', href: 'http://10.0.0.1:8053/kjp/' },
      { text: ').' }
    ])
  })
  it('teks tanpa URL tetap utuh; skema berbahaya tidak jadi tautan', () => {
    expect(splitLinks('tanpa url')).toEqual([{ text: 'tanpa url' }])
    expect(splitLinks('javascript:alert(1) file:///c:/x')).toEqual([{ text: 'javascript:alert(1) file:///c:/x' }])
  })
})
