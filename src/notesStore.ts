import { create } from 'zustand'
import { sortNotes, type Note } from '../shared/notes'
import type { TxTab } from './components/TextileEditor'
import { useStore } from './store'

type SaveState = 'idle' | 'saving' | 'saved' | 'error'

interface NotesStore {
  notes: Note[]
  loaded: boolean
  loadError: string | null
  selectedId: string | null
  query: string
  saveState: SaveState
  saveError: string | null
  // Tab editor (Edit/Pratinjau/Berdampingan), diingat per komputer.
  tab: TxTab
  setTab: (t: TxTab) => void
  load: () => Promise<void>
  select: (id: string | null) => void
  setQuery: (q: string) => void
  create: () => void
  edit: (id: string, patch: Partial<Pick<Note, 'title' | 'body' | 'pinned' | 'archived' | 'locked'>>) => void
  // Vault terkunci: isi catatan terkunci dibuang dari memori UI.
  seal: () => void
  // Daftar yang ditampilkan: catatan aktif atau arsip.
  view: 'active' | 'archived'
  setView: (v: 'active' | 'archived') => void
  remove: (id: string) => Promise<boolean>
  flush: () => Promise<void>
}

const SAVE_DELAY = 500
const timers = new Map<string, ReturnType<typeof setTimeout>>()
// Catatan baru yang belum pernah disimpan; dibuang bila ditinggalkan dalam keadaan kosong.
const fresh = new Set<string>()

const TAB_KEY = 'notes.tab'
function readTab(): TxTab {
  try {
    const v = localStorage.getItem(TAB_KEY)
    return v === 'preview' || v === 'split' ? v : 'edit'
  } catch {
    return 'edit'
  }
}

const isEmpty = (n: Note) => !n.title.trim() && !n.body.trim()

export const useNotes = create<NotesStore>((set, get) => {
  async function persist(id: string): Promise<void> {
    timers.delete(id)
    const note = get().notes.find((n) => n.id === id)
    if (!note) return
    const r = await window.api.notes.save(note)
    if (!r.ok) {
      set({ saveState: 'error', saveError: r.message })
      return
    }
    fresh.delete(id)
    // Pertahankan isi lokal (bisa sudah berubah lagi selama menyimpan), ambil hanya stempel waktu dari main.
    set((s) => ({
      notes: s.notes.map((n) => (n.id === id ? { ...n, createdAt: r.data.createdAt } : n)),
      saveState: timers.size === 0 ? 'saved' : 'saving',
      saveError: null
    }))
  }

  // Meninggalkan catatan baru yang masih kosong: buang tanpa menyimpan.
  function dropIfEmptyFresh(id: string | null): void {
    if (!id || !fresh.has(id)) return
    const n = get().notes.find((x) => x.id === id)
    if (n && isEmpty(n)) {
      clearTimeout(timers.get(id))
      timers.delete(id)
      fresh.delete(id)
      set((s) => ({ notes: s.notes.filter((x) => x.id !== id) }))
    }
  }

  return {
    notes: [],
    loaded: false,
    loadError: null,
    selectedId: null,
    query: '',
    saveState: 'idle',
    saveError: null,
    tab: readTab(),
    view: 'active',

    setView(view) {
      if (get().view === view) return
      dropIfEmptyFresh(get().selectedId)
      const first = sortNotes(get().notes).find((n) => n.archived === (view === 'archived'))
      set({ view, selectedId: first?.id ?? null })
    },

    setTab(tab) {
      set({ tab })
      try {
        localStorage.setItem(TAB_KEY, tab)
      } catch {
        /* abaikan */
      }
    },

    async load() {
      const r = await window.api.notes.list()
      if (!r.ok) {
        set({ loaded: true, loadError: r.message })
        return
      }
      // Perubahan lokal yang belum tersimpan (mis. kunci yang baru dipasang tepat setelah vault dibuka, atau catatan baru)
      // tidak boleh tertimpa daftar dari disk; isi catatan yang tadinya tersegel diambil dari disk.
      const local = new Map(get().notes.map((n) => [n.id, n]))
      const merged = r.data.map((n) => {
        const mine = local.get(n.id)
        if (!mine || !timers.has(n.id)) return n
        return { ...mine, body: mine.sealed ? n.body : mine.body, sealed: n.sealed }
      })
      const unsaved = get().notes.filter((n) => fresh.has(n.id) && !r.data.some((x) => x.id === n.id))
      set((s) => ({
        loaded: true,
        loadError: null,
        notes: [...unsaved, ...merged],
        selectedId: s.selectedId && (r.data.some((n) => n.id === s.selectedId) || unsaved.some((n) => n.id === s.selectedId)) ? s.selectedId : (r.data.find((n) => !n.archived)?.id ?? null)
      }))
    },

    select(id) {
      const prev = get().selectedId
      if (prev === id) return
      dropIfEmptyFresh(prev)
      set({ selectedId: id })
    },

    setQuery(query) {
      set({ query })
    },

    create() {
      dropIfEmptyFresh(get().selectedId)
      const now = new Date().toISOString()
      const note: Note = { id: crypto.randomUUID(), title: '', body: '', pinned: false, archived: false, locked: false, createdAt: now, updatedAt: now }
      fresh.add(note.id)
      set((s) => ({ notes: [note, ...s.notes], selectedId: note.id, query: '', view: 'active' }))
    },

    edit(id, patch) {
      set((s) => ({
        // Sematan/arsip tidak dihitung sebagai "diubah".
        notes: s.notes.map((n) =>
          n.id === id ? { ...n, ...patch, updatedAt: 'title' in patch || 'body' in patch ? new Date().toISOString() : n.updatedAt } : n
        ),
        saveState: 'saving'
      }))
      clearTimeout(timers.get(id))
      timers.set(
        id,
        setTimeout(() => void persist(id), SAVE_DELAY)
      )
    },

    seal() {
      for (const n of get().notes) {
        if (!n.locked) continue
        clearTimeout(timers.get(n.id))
        timers.delete(n.id)
      }
      set((s) => ({ notes: s.notes.map((n) => (n.locked ? { ...n, body: '', sealed: true } : n)) }))
    },

    async remove(id) {
      clearTimeout(timers.get(id))
      timers.delete(id)
      if (!fresh.delete(id)) {
        const r = await window.api.notes.remove(id)
        if (!r.ok) {
          set({ saveState: 'error', saveError: r.message })
          return false
        }
      }
      set((s) => {
        const notes = s.notes.filter((n) => n.id !== id)
        return { notes, selectedId: s.selectedId === id ? null : s.selectedId }
      })
      return true
    },

    async flush() {
      const ids = [...timers.keys()]
      ids.forEach((id) => clearTimeout(timers.get(id)))
      await Promise.all(ids.map((id) => persist(id)))
    }
  }
})

// Vault dibuka: muat ulang agar isi catatan terkunci tersedia. Vault terkunci: sembunyikan lagi isinya.
useStore.subscribe((s, prev) => {
  const now = s.vault?.unlocked ?? false
  const was = prev.vault?.unlocked ?? false
  if (now === was || !useNotes.getState().loaded) return
  if (now) void useNotes.getState().flush().then(() => useNotes.getState().load())
  else useNotes.getState().seal()
})

// Simpan perubahan yang masih tertunda saat jendela ditutup/dimuat ulang.
if (typeof window !== 'undefined') window.addEventListener('beforeunload', () => void useNotes.getState().flush())
