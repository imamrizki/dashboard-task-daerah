import { describe, expect, it, vi } from 'vitest'
import type { Note } from '../shared/notes'

const note = (over: Partial<Note> = {}): Note => ({
  id: 'n1',
  title: 'SETUP PASSWORD',
  body: 'rahasia',
  pinned: false,
  archived: false,
  locked: false,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...over
})

describe('notesStore: memuat ulang tidak menimpa perubahan yang belum tersimpan', () => {
  it('kunci yang dipasang tepat setelah vault dibuka tetap tersimpan', async () => {
    vi.useFakeTimers()
    let disk = [note()]
    const saved: Note[] = []
    vi.stubGlobal('window', {
      addEventListener: () => {},
      matchMedia: () => ({ matches: false }),
      api: {
        notes: {
          list: async () => ({ ok: true, data: disk }),
          save: async (n: Note) => {
            saved.push(n)
            return { ok: true, data: n }
          }
        }
      }
    })
    const { useNotes } = await import('./notesStore')
    await useNotes.getState().load()

    // Urutan saat vault dibuka: kunci dipasang (tertunda), lalu daftar dimuat ulang dari disk yang masih lama.
    useNotes.getState().edit('n1', { locked: true })
    await useNotes.getState().load()
    expect(useNotes.getState().notes[0]!.locked).toBe(true)

    await vi.runAllTimersAsync()
    expect(saved.at(-1)?.locked).toBe(true)
    expect(saved.at(-1)?.body).toBe('rahasia')

    // Catatan tersegel yang disematkan: isi dari disk dipakai, bukan isi kosong yang tersegel.
    disk = [note({ locked: true, body: '', sealed: true })]
    await useNotes.getState().load()
    useNotes.getState().edit('n1', { pinned: true })
    disk = [note({ locked: true })]
    await useNotes.getState().load()
    expect(useNotes.getState().notes[0]).toMatchObject({ pinned: true, body: 'rahasia', sealed: undefined })
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
})
