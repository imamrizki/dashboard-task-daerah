import { describe, expect, it } from 'vitest'
import type { RmIssue, ServerItem } from '../../shared/types'
import { serverItemFor } from './tasks'

const item = (o: Partial<ServerItem>) => ({ kode_area: '', kota_kabupaten: '', produk: '', ...o }) as ServerItem
const issue = (projectName: string, product: string) => ({ projectId: 1, projectName, product }) as RmIssue

describe('serverItemFor', () => {
  const items = [
    item({ kode_area: '1607', kota_kabupaten: 'KAB. BANYUASIN', produk: 'PDL', url_staging: 'a' }),
    item({ kode_area: '1607', kota_kabupaten: 'KAB. BANYUASIN', produk: 'BPHTB', url_staging: 'b' }),
    item({ kode_area: '1671', kota_kabupaten: 'KOTA PALEMBANG', produk: 'PDL', url_staging: 'c' })
  ]
  it('mencocokkan daerah dan produk', () => {
    expect(serverItemFor(issue('16.07 - BANYUASIN KAB.', '01. BPHTB'), items, {})?.url_staging).toBe('b')
  })
  it('memakai satu-satunya baris daerah bila produk tidak cocok', () => {
    expect(serverItemFor(issue('16.71 - PALEMBANG KOTA', ''), items, {})?.url_staging).toBe('c')
  })
  it('null bila daerah punya beberapa produk dan tidak ada yang cocok', () => {
    expect(serverItemFor(issue('16.07 - BANYUASIN KAB.', ''), items, {})).toBeNull()
  })
  it('null bila daerah tidak terpetakan', () => {
    expect(serverItemFor(issue('99.99 - ENTAH', 'PDL'), items, {})).toBeNull()
  })
})
