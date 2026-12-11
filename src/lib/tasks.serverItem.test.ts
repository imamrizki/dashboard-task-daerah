import { describe, expect, it } from 'vitest'
import type { RmIssue, ServerItem } from '../../shared/types'
import { serverItemsFor } from './tasks'

const item = (o: Partial<ServerItem>) => ({ kode_area: '', kota_kabupaten: '', produk: '', ...o }) as ServerItem
const issue = (projectName: string, product: string) => ({ projectId: 1, projectName, product }) as RmIssue
const staging = (list: ServerItem[]) => list.map((i) => i.url_staging)

describe('serverItemsFor', () => {
  const items = [
    item({ kode_area: '1607', kota_kabupaten: 'KAB. BANYUASIN', produk: 'PDL', url_staging: 'a' }),
    item({ kode_area: '1607', kota_kabupaten: 'KAB. BANYUASIN', produk: 'BPHTB', url_staging: 'b' }),
    item({ kode_area: '1671', kota_kabupaten: 'KOTA PALEMBANG', produk: 'PDL', url_staging: 'c' })
  ]
  it('mencocokkan daerah dan produk', () => {
    expect(staging(serverItemsFor(issue('16.07 - BANYUASIN KAB.', '01. BPHTB'), items, {}))).toEqual(['b'])
  })
  it('memakai satu-satunya baris daerah bila produk tidak cocok', () => {
    expect(staging(serverItemsFor(issue('16.71 - PALEMBANG KOTA', ''), items, {}))).toEqual(['c'])
  })
  it('semua baris daerah bila produk task kosong (mis. Bug Fix) dan daerah punya beberapa produk', () => {
    expect(staging(serverItemsFor(issue('16.07 - BANYUASIN KAB.', ''), items, {}))).toEqual(['a', 'b'])
  })
  it('kosong bila daerah tidak terpetakan', () => {
    expect(serverItemsFor(issue('99.99 - ENTAH', 'PDL'), items, {})).toEqual([])
  })
})
