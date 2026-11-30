import { create } from 'zustand'
import type { RedmineSettingsInput, RedmineSettingsView, RedmineSnapshot, RedmineState } from '../shared/types'
import type { Bucket } from '../shared/redmine'
import type { TaskCount } from './lib/tasks'
import { useStore } from './store'

// Halaman utama (menu sidebar). Aplikasi selalu dibuka di Dashboard.
export type Mode = 'home' | 'servers' | 'tasks' | 'report' | 'notes'

function readPref(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writePref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* penyimpanan tidak tersedia: abaikan */
  }
}

interface RmStore {
  loaded: boolean
  settings: RedmineSettingsView | null
  snapshot: RedmineSnapshot | null
  state: RedmineState | null
  refreshing: boolean
  detailId: number | null

  mode: Mode
  // Task yang modalnya terbuka saat menu ditinggalkan, per menu asal.
  parked: Partial<Record<Mode, number | null>>
  // Sidebar diciutkan (hanya ikon); disimpan per komputer.
  navCollapsed: boolean
  bucket: Bucket
  query: string
  // Filter ke satu kartu server ("kode|PRODUK"), diisi saat badge task di kartu diklik.
  areaKey: string | null
  counts: Record<string, TaskCount>

  init: () => Promise<void>
  refresh: () => Promise<void>
  saveSettings: (input: RedmineSettingsInput) => Promise<{ message: string } | null>
  openSettings: (open: boolean) => void
  openTask: (id: number | null) => void
  setMode: (mode: Mode) => void
  toggleNav: () => void
  setBucket: (b: Bucket) => void
  setQuery: (q: string) => void
  setAreaKey: (key: string | null) => void
  showTasksFor: (key: string) => void
  setCounts: (c: Record<string, TaskCount>) => void
}

let initialized = false

export const useRm = create<RmStore>((set, get) => ({
  loaded: false,
  settings: null,
  snapshot: null,
  state: null,
  refreshing: false,
  detailId: null,

  mode: 'home',
  parked: {},
  navCollapsed: readPref('navCollapsed') === '1',
  bucket: 'mine',
  query: '',
  areaKey: null,
  counts: {},

  // Dipanggil sekali: muat pengaturan + cache, lalu berlangganan event dari main process (polling di latar belakang).
  async init() {
    if (initialized) return
    initialized = true
    const [s, snap, st] = await Promise.all([window.api.redmine.settings.get(), window.api.redmine.snapshot(), window.api.redmine.state()])
    set({ loaded: true, settings: s.ok ? s.data : null, snapshot: snap.ok ? snap.data : null, state: st.ok ? st.data : null })
    window.api.redmine.onSnapshot((snapshot) => set({ snapshot }))
    window.api.redmine.onState((state) => set({ state }))
    // Klik notifikasi desktop: buka tab Task dan detail task terkait.
    window.api.redmine.onFocus((id) => {
      const { mode, detailId, parked } = get()
      set({ mode: 'tasks', detailId: id, parked: mode === 'tasks' ? parked : { ...parked, [mode]: detailId, tasks: null } })
    })
  },

  async refresh() {
    if (get().refreshing) return
    set({ refreshing: true })
    const r = await window.api.redmine.refresh()
    set({ refreshing: false })
    if (r.ok) set({ snapshot: r.data })
    else useStore.getState().showToast(r.message)
  },

  async saveSettings(input) {
    const r = await window.api.redmine.settings.save(input)
    if (!r.ok) return { message: r.message }
    set({ settings: r.data })
    return null
  },

  // Pengaturan Redmine kini tab "Task" di modal Pengaturan terpadu (state modalnya ada di store utama).
  openSettings(open) {
    useStore.getState().openSettings(open, open ? 'task' : undefined)
  },

  openTask(id) {
    set({ detailId: id })
  },

  // Berpindah menu menyembunyikan modal task yang sedang terbuka; modal itu dibuka lagi saat kembali ke menu asalnya.
  setMode(mode) {
    const { mode: from, detailId, parked } = get()
    if (mode === from) return
    const next = { ...parked, [from]: detailId }
    const restore = next[mode] ?? null
    delete next[mode]
    set({ mode, detailId: restore, parked: next })
  },

  toggleNav() {
    const navCollapsed = !get().navCollapsed
    writePref('navCollapsed', navCollapsed ? '1' : '0')
    set({ navCollapsed })
  },

  setBucket(bucket) {
    set({ bucket })
  },

  setQuery(query) {
    set({ query })
  },

  setAreaKey(areaKey) {
    set({ areaKey })
  },

  showTasksFor(key) {
    set({ mode: 'tasks', bucket: 'mine', areaKey: key, query: '' })
  },

  setCounts(counts) {
    set({ counts })
  }
}))
