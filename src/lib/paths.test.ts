import { describe, expect, it } from 'vitest'
import { baseName, breadcrumbs, fmtSize, joinPath, parentPath } from './paths'

describe('paths', () => {
  it('joinPath / parentPath / baseName', () => {
    expect(joinPath('/home/tim', 'a.txt')).toBe('/home/tim/a.txt')
    expect(joinPath('/', 'etc')).toBe('/etc')
    expect(parentPath('/home/tim')).toBe('/home')
    expect(parentPath('/home')).toBe('/')
    expect(parentPath('/')).toBe('/')
    expect(parentPath('/a/b/')).toBe('/a')
    expect(baseName('/a/b/c.txt')).toBe('c.txt')
    expect(baseName('/')).toBe('/')
  })

  it('breadcrumbs', () => {
    expect(breadcrumbs('/')).toEqual([{ label: '/', path: '/' }])
    expect(breadcrumbs('/var/www')).toEqual([
      { label: '/', path: '/' },
      { label: 'var', path: '/var' },
      { label: 'www', path: '/var/www' }
    ])
  })

  it('fmtSize', () => {
    expect(fmtSize(0)).toBe('0 B')
    expect(fmtSize(1023)).toBe('1023 B')
    expect(fmtSize(1536)).toBe('1.5 KB')
    expect(fmtSize(5 * 1024 * 1024)).toBe('5.0 MB')
    expect(fmtSize(250 * 1024 * 1024)).toBe('250 MB')
  })
})
