import { describe, expect, it } from 'vitest'
import type { VaultEntry } from '../../shared/types'
import { normalizeItems } from '../../electron/services/normalize'
import { EMPTY_FILTERS, filterItems } from './data'
import { buildHostRows, filterRows, isReadyEntry } from './hosts'
import { parseCredentialCsv, parseCsv } from './vaultCsv'

const entry = (id: string, over: Partial<VaultEntry> = {}): VaultEntry => ({ id, username: 'tim', hasPassword: true, privateKeyPath: '', hasPassphrase: false, ...over })

const items = normalizeItems([
  { kota_kabupaten: 'KAB. A', kode_area: '1', produk: 'PBB-P2', server: 'VM IDC', ip_port_ssh_akses_tv_production: 'IP : 10.0.0.1 PORT : 22' },
  { kota_kabupaten: 'KAB. A', kode_area: '1', produk: 'BPHTB', server: 'VM IDC', ip_port_ssh_akses_tv_production: 'IP : 10.0.0.1 PORT : 22' },
  { kota_kabupaten: 'KAB. B', kode_area: '2', produk: 'PBB-P2', server: 'DINAS', ip_port_ssh_akses_tv_production: 'IP : 10.0.0.2 PORT : 2222' },
  { kota_kabupaten: 'KAB. C', kode_area: '3', produk: 'PDL', server: 'DINAS' }
])

describe('isReadyEntry', () => {
  it('perlu username dan (password atau key)', () => {
    expect(isReadyEntry(undefined)).toBe(false)
    expect(isReadyEntry(entry('a:22'))).toBe(true)
    expect(isReadyEntry(entry('a:22', { username: '' }))).toBe(false)
    expect(isReadyEntry(entry('a:22', { hasPassword: false }))).toBe(false)
    expect(isReadyEntry(entry('a:22', { hasPassword: false, privateKeyPath: 'C:/k.pem' }))).toBe(true)
  })
})

describe('buildHostRows / filterRows', () => {
  const rows = buildHostRows(items, { '10.0.0.1:22': entry('10.0.0.1:22'), '9.9.9.9:22': entry('9.9.9.9:22') })

  it('gabung per host unik, urut numerik, dan sertakan kredensial yatim', () => {
    expect(rows.map((r) => r.id)).toEqual(['9.9.9.9:22', '10.0.0.1:22', '10.0.0.2:2222'].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })))
    const r1 = rows.find((r) => r.id === '10.0.0.1:22')!
    expect(r1.products).toEqual(['BPHTB', 'PBB-P2'])
    expect(r1.daerah).toEqual(['KAB. A'])
    expect(rows.find((r) => r.id === '9.9.9.9:22')?.inList).toBe(false)
  })

  it('filter status, server, produk, dan teks', () => {
    const f = { query: '', server: 'ALL', product: 'ALL', status: 'ALL' as const }
    expect(filterRows(rows, { ...f, status: 'has' })).toHaveLength(2)
    expect(filterRows(rows, { ...f, status: 'none' }).map((r) => r.id)).toEqual(['10.0.0.2:2222'])
    expect(filterRows(rows, { ...f, server: 'DINAS' }).map((r) => r.id)).toEqual(['10.0.0.2:2222'])
    expect(filterRows(rows, { ...f, product: 'BPHTB' }).map((r) => r.id)).toEqual(['10.0.0.1:22'])
    expect(filterRows(rows, { ...f, query: 'kab. b' }).map((r) => r.id)).toEqual(['10.0.0.2:2222'])
  })
})

describe('filter kredensial pada item', () => {
  const ready = (i: { hostId: string | null }) => i.hostId === '10.0.0.1:22'
  it('ready / none / diabaikan bila vault terkunci', () => {
    expect(filterItems(items, { ...EMPTY_FILTERS, cred: 'ready' }, ready)).toHaveLength(2)
    expect(filterItems(items, { ...EMPTY_FILTERS, cred: 'none' }, ready)).toHaveLength(2)
    expect(filterItems(items, { ...EMPTY_FILTERS, cred: 'ready' })).toHaveLength(4)
  })
})

describe('parseCsv / parseCredentialCsv', () => {
  it('kutip, pemisah ; dan tab, komentar dilewati', () => {
    expect(parseCsv('# komentar\n"a,b",c\n\nx;y')).toEqual([['a,b', 'c'], ['x', 'y']])
    expect(parseCsv('a\tb')).toEqual([['a', 'b']])
    expect(parseCsv('"say ""hi""",z')).toEqual([['say "hi"', 'z']])
  })

  it('host tanpa port berlaku untuk semua port IP di daftar; judul dilewati', () => {
    const ids = ['10.0.0.1:22', '10.0.0.1:2222', '10.0.0.2:22']
    const { entries } = parseCredentialCsv('host,username,password,key\n10.0.0.1,tim,pw\n10.0.0.2:22,adm,p2,C:/k.pem\n7.7.7.7,u,p', ids)
    expect(entries.map((e) => e.id)).toEqual(['10.0.0.1:22', '10.0.0.1:2222', '10.0.0.2:22', '7.7.7.7:22'])
    expect(entries[2]).toEqual({ id: '10.0.0.2:22', username: 'adm', password: 'p2', privateKeyPath: 'C:/k.pem' })
  })
})
