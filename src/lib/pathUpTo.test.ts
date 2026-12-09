import { describe, expect, it } from 'vitest'
import { pathUpTo } from './paths'

describe('pathUpTo (Ctrl+klik di kolom path)', () => {
  const remote = '/DATA/var/www/pdl/PATDA-V1/reklame/lapor/1671'
  it('server: sampai akhir folder yang diklik', () => {
    expect(pathUpTo(remote, remote.indexOf('PATDA') + 2, '/')).toBe('/DATA/var/www/pdl/PATDA-V1')
    expect(pathUpTo(remote, remote.indexOf('/reklame'), '/')).toBe('/DATA/var/www/pdl/PATDA-V1')
    expect(pathUpTo(remote, remote.length, '/')).toBe(remote)
    expect(pathUpTo(remote, 0, '/')).toBe('/')
  })
  it('lokal Windows: sampai akhir folder; drive menjadi "C:\\"', () => {
    const local = 'C:\\Users\\imam\\.kerjaan-mba\\original'
    expect(pathUpTo(local, local.indexOf('imam') + 1, '\\')).toBe('C:\\Users\\imam')
    expect(pathUpTo(local, 1, '\\')).toBe('C:\\')
  })
})
