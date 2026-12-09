import { describe, expect, it } from 'vitest'
import { breadcrumbs, localCrumbs } from './paths'

describe('breadcrumb kolom path file manager', () => {
  it('server: setiap folder bisa diklik', () => {
    expect(breadcrumbs('/DATA/var/www').map((c) => c.path)).toEqual(['/', '/DATA', '/DATA/var', '/DATA/var/www'])
    expect(breadcrumbs('/')).toEqual([{ label: '/', path: '/' }])
  })
  it('lokal Windows: drive menjadi "C:\\"', () => {
    expect(localCrumbs('C:\\Users\\imam\\.kerjaan-mba')).toEqual([
      { label: 'C:', path: 'C:\\' },
      { label: 'Users', path: 'C:\\Users' },
      { label: 'imam', path: 'C:\\Users\\imam' },
      { label: '.kerjaan-mba', path: 'C:\\Users\\imam\\.kerjaan-mba' }
    ])
    expect(localCrumbs('d:\\')).toEqual([{ label: 'D:', path: 'D:\\' }])
  })
  it('lokal UNC', () => {
    expect(localCrumbs('\\\\nas\\data\\arsip').map((c) => c.path)).toEqual(['\\\\nas\\data', '\\\\nas\\data\\arsip'])
  })
})
