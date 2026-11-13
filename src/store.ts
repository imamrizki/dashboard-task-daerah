import { create } from 'zustand'
import type { Dataset, ErrorCode, SettingsInput, SettingsView } from '../shared/types'
import { EMPTY_FILTERS, type Filters } from './lib/data'

export interface UiError {
  code: ErrorCode
  message: string
}

export type View = 'cards' | 'table' | 'stats'
export type Theme = 'light' | 'dark'

const VIEWS: View[] = ['cards', 'table', 'stats']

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

function initialTheme(): Theme {
  const saved = readPref('theme')
  if (saved === 'light' || saved === 'dark') return saved
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

function initialView(): View {
  const saved = readPref('view') as View | null
  return saved && VIEWS.includes(saved) ? saved : 'cards'
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme
}

interface State {
  ready: boolean
  settings: SettingsView | null
  dataset: Dataset | null
  syncing: boolean
  syncError: UiError | null
  settingsOpen: boolean

  filters: Filters
  view: View
  theme: Theme
  toast: string | null

  init: () => Promise<void>
  sync: () => Promise<void>
  saveSettings: (input: SettingsInput) => Promise<UiError | null>
  openSettings: (open: boolean) => void

  setFilter: (patch: Partial<Filters>) => void
  resetFilters: () => void
  setView: (view: View) => void
  toggleTheme: () => void
  showToast: (msg: string) => void
  copy: (text: string, msg: string) => Promise<void>
  openLink: (url: string) => Promise<void>
  exportCsv: (csv: string) => Promise<void>
}

let initialized = false
let toastTimer: ReturnType<typeof setTimeout> | undefined

export const useStore = create<State>((set, get) => ({
  ready: false,
  settings: null,
  dataset: null,
  syncing: false,
  syncError: null,
  settingsOpen: false,

  filters: EMPTY_FILTERS,
  view: initialView(),
  theme: initialTheme(),
  toast: null,

  // Dipanggil sekali (aman terhadap StrictMode): muat pengaturan + cache, lalu sinkron otomatis satu kali.
  async init() {
    if (initialized) return
    initialized = true
    const [s, d] = await Promise.all([window.api.settings.get(), window.api.dataset.get()])
    const settings = s.ok ? s.data : null
    set({
      ready: true,
      settings,
      dataset: d.ok ? d.data : null,
      syncError: s.ok ? null : { code: s.code, message: s.message },
      settingsOpen: !!settings && !settings.hasPassword
    })
    if (settings?.autoSync && settings.hasPassword && settings.username) await get().sync()
  },

  async sync() {
    if (get().syncing) return
    set({ syncing: true, syncError: null })
    const r = await window.api.sync.run()
    if (r.ok) set({ syncing: false, dataset: r.data })
    else set({ syncing: false, syncError: { code: r.code, message: r.message } })
  },

  async saveSettings(input) {
    const r = await window.api.settings.save(input)
    if (!r.ok) return { code: r.code, message: r.message }
    set({ settings: r.data, syncError: null })
    return null
  },

  openSettings(open) {
    set({ settingsOpen: open })
  },

  setFilter(patch) {
    set((s) => ({ filters: { ...s.filters, ...patch } }))
  },

  resetFilters() {
    set({ filters: EMPTY_FILTERS })
  },

  setView(view) {
    writePref('view', view)
    set({ view })
  },

  toggleTheme() {
    const theme: Theme = get().theme === 'dark' ? 'light' : 'dark'
    writePref('theme', theme)
    applyTheme(theme)
    set({ theme })
  },

  showToast(msg) {
    clearTimeout(toastTimer)
    set({ toast: msg })
    toastTimer = setTimeout(() => set({ toast: null }), 2500)
  },

  async copy(text, msg) {
    const r = await window.api.clipboard.writeText(text)
    get().showToast(r.ok ? msg : r.message)
  },

  async openLink(url) {
    const r = await window.api.shell.openExternal(url)
    if (!r.ok) get().showToast(r.message)
  },

  async exportCsv(csv) {
    const r = await window.api.files.saveCsv(csv)
    if (!r.ok) get().showToast(r.message)
    else if (r.data.saved) get().showToast('CSV tersimpan.')
  }
}))
