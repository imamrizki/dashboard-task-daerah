import { describe, expect, it } from 'vitest'
import { copyName, shellQuote } from './copyName'

describe('copyName', () => {
  it('menambah "(salinan)" sebelum ekstensi, bernomor bila sudah ada', () => {
    const taken = new Set(['a.php'])
    expect(copyName('a.php', (n) => taken.has(n))).toBe('a (salinan).php')
    taken.add('a (salinan).php')
    expect(copyName('a.php', (n) => taken.has(n))).toBe('a (salinan 2).php')
  })
  it('folder dan dotfile tanpa pemisahan ekstensi', () => {
    expect(copyName('v1.2', () => false, true)).toBe('v1.2 (salinan)')
    expect(copyName('.env', () => false)).toBe('.env (salinan)')
  })
})

describe('shellQuote', () => {
  it('mengutip aman untuk shell', () => {
    expect(shellQuote('/a b/c')).toBe("'/a b/c'")
    expect(shellQuote("it's; rm -rf /")).toBe("'it'\\''s; rm -rf /'")
  })
})
