import { describe, expect, it, vi } from 'vitest'

vi.mock('../store', () => ({ applyTheme: vi.fn(), useStore: vi.fn() }))
const { fmTargetFromHash } = await import('./FmWindow')

const t = { hostId: 'h1', host: '10.0.0.1', port: 22, label: 'KAB. X (h1)', forceCreds: true }
const hash = (v: unknown) => `#fm=${encodeURIComponent(JSON.stringify(v))}`

describe('fmTargetFromHash', () => {
  it('membaca target dari hash', () => {
    expect(fmTargetFromHash(hash(t))).toEqual(t)
  })
  it('forceCreds selain true menjadi false', () => {
    expect(fmTargetFromHash(hash({ ...t, forceCreds: 'ya' }))?.forceCreds).toBe(false)
  })
  it('null untuk jendela utama atau hash rusak', () => {
    expect(fmTargetFromHash('')).toBeNull()
    expect(fmTargetFromHash('#fm=%7Bxx')).toBeNull()
    expect(fmTargetFromHash(hash({ hostId: 'h1' }))).toBeNull()
  })
})
