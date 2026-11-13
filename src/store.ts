import { create } from 'zustand'
import type { Dataset, ErrorCode, SettingsInput, SettingsView } from '../shared/types'

export interface UiError {
  code: ErrorCode
  message: string
}

interface State {
  ready: boolean
  settings: SettingsView | null
  dataset: Dataset | null
  syncing: boolean
  syncError: UiError | null
  settingsOpen: boolean
  init: () => Promise<void>
  sync: () => Promise<void>
  saveSettings: (input: SettingsInput) => Promise<UiError | null>
  openSettings: (open: boolean) => void
}

let initialized = false

export const useStore = create<State>((set, get) => ({
  ready: false,
  settings: null,
  dataset: null,
  syncing: false,
  syncError: null,
  settingsOpen: false,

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
  }
}))
