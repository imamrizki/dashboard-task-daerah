import { beforeEach, describe, expect, it, vi } from 'vitest'

// Penyimpanan dan vault dipalsukan: berkas di memori, status vault bisa diatur per tes.
let stored: unknown = null
let unlocked = false
vi.mock('./storage', () => ({
  readEncrypted: () => stored,
  writeEncrypted: (_f: string, v: unknown) => {
    stored = JSON.parse(JSON.stringify(v))
  }
}))
vi.mock('./vaultService', () => ({
  state: () => ({ exists: true, unlocked, msLeft: 0 }),
  touch: vi.fn()
}))

const at = '2026-12-01T00:00:00.000Z'
const note = (p: Record<string, unknown> = {}) => ({ id: 'n1', title: 'Rahasia', body: 'password: abc', pinned: false, archived: false, locked: false, createdAt: at, updatedAt: at, ...p })

async function svc() {
  vi.resetModules()
  return import('./notesService')
}

describe('catatan terkunci', () => {
  beforeEach(() => {
    stored = null
    unlocked = true
  })

  it('isi tidak dikirim selama vault tertutup', async () => {
    const N = await svc()
    N.save(note({ locked: true }))
    unlocked = false
    const [n] = N.list()
    expect(n.body).toBe('')
    expect(n.sealed).toBe(true)
    unlocked = true
    expect(N.list()[0].body).toBe('password: abc')
  })

  it('mengunci dan membuka kunci butuh vault terbuka', async () => {
    const N = await svc()
    N.save(note())
    unlocked = false
    expect(() => N.save(note({ locked: true }))).toThrow(/vault/i)
    unlocked = true
    N.save(note({ locked: true }))
    unlocked = false
    expect(() => N.save(note({ locked: false, body: '' }))).toThrow(/vault/i)
  })

  it('saat tersegel hanya sematan/arsip yang berubah, isi lama tetap', async () => {
    const N = await svc()
    N.save(note({ locked: true }))
    unlocked = false
    const r = N.save(note({ locked: true, body: '', title: 'diubah', pinned: true, sealed: true }))
    expect(r.body).toBe('')
    unlocked = true
    const [n] = N.list()
    expect(n).toMatchObject({ body: 'password: abc', title: 'Rahasia', pinned: true })
    // Salinan tersegel yang disimpan setelah vault terbuka tetap tidak menimpa isi.
    N.save(note({ locked: true, body: '', sealed: true, archived: true }))
    expect(N.list()[0]).toMatchObject({ body: 'password: abc', archived: true })
  })

  it('hapus catatan terkunci butuh vault terbuka', async () => {
    const N = await svc()
    N.save(note({ locked: true }))
    unlocked = false
    expect(() => N.remove('n1')).toThrow(/vault/i)
    unlocked = true
    N.remove('n1')
    expect(N.list()).toHaveLength(0)
  })
})
