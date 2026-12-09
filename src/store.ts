import { create } from 'zustand'
import type { Dataset, FmTarget, ErrorCode, HostProbe, ServerItem, SettingsInput, SettingsView, TestResult, VaultEntry, VaultPatch, VaultState } from '../shared/types'
import { EMPTY_FILTERS, type Filters } from './lib/data'

export interface UiError {
  code: ErrorCode
  message: string
}

export type Verified = TestResult | { status: 'testing' }

// Navigasi di dalam modal Pengaturan (satu modal untuk server, task/Redmine, dan vault SSH).
export type SettingsTab = 'server' | 'task' | 'telegram' | 'vault'

export interface TerminalCreds {
  username?: string
  password?: string
  privateKeyPath?: string
  passphrase?: string
  save?: boolean
}

export interface PromptState {
  message: string
  value: string
  okText: string
  resolve: (v: string | null) => void
}

const TEST_BATCH = 8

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
  settingsTab: SettingsTab

  filters: Filters
  view: View
  theme: Theme
  toast: string | null

  vault: VaultState | null
  vaultAt: number
  entries: Record<string, VaultEntry>
  verified: Record<string, Verified>
  reach: Record<string, boolean>
  testing: { done: number; total: number } | null
  checking: boolean
  unlockOpen: boolean
  // Dijalankan setelah vault berhasil dibuka (mis. membuka file manager yang diminta saat terkunci).
  afterUnlock: (() => void) | null
  // Keterangan di dialog buka vault (mis. untuk catatan terkunci); null = teks bawaan kredensial SSH.
  unlockReason: string | null

  prompt: PromptState | null
  // Dialog kredensial untuk terminal (muncul bila belum ada username, atau Shift+klik).
  termDlg: { item: ServerItem; error?: string } | null
  openTerminal: (item: ServerItem, forceCreds?: boolean, creds?: TerminalCreds) => void
  closeTermDlg: () => void
  openFm: (item: ServerItem, forceCreds?: boolean) => void
  askText: (message: string, value?: string, okText?: string) => Promise<string | null>
  resolvePrompt: (v: string | null) => void

  refreshVault: () => Promise<void>
  openVault: () => void
  closeVaultDialogs: () => void
  unlockVault: (password: string) => Promise<UiError | null>
  lockVault: () => Promise<void>
  bulkSet: (ids: string[], patch: VaultPatch) => Promise<UiError | null>
  importEntries: (entries: (VaultPatch & { id: string })[]) => Promise<UiError | null>
  removeEntries: (ids: string[]) => Promise<void>
  runTests: (ids: string[]) => Promise<void>
  cancelTests: () => void
  checkReach: (hosts: HostProbe[]) => Promise<void>

  init: () => Promise<void>
  sync: () => Promise<void>
  saveSettings: (input: SettingsInput) => Promise<UiError | null>
  openSettings: (open: boolean, tab?: SettingsTab) => void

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
let cancelFlag = false

const toError = (r: { code: ErrorCode; message: string }): UiError => ({ code: r.code, message: r.message })

export const useStore = create<State>((set, get) => ({
  ready: false,
  settings: null,
  dataset: null,
  syncing: false,
  syncError: null,
  settingsOpen: false,
  settingsTab: 'server',

  filters: EMPTY_FILTERS,
  view: initialView(),
  theme: initialTheme(),
  toast: null,

  vault: null,
  vaultAt: 0,
  entries: {},
  verified: {},
  reach: {},
  testing: null,
  checking: false,
  unlockOpen: false,
  afterUnlock: null,
  unlockReason: null,
  prompt: null,

  // File manager dibuka di jendela baru (bisa beberapa server sekaligus).
  // Butuh vault terbuka; bila terkunci, minta master password dulu lalu lanjutkan.
  openFm(item, forceCreds = false) {
    if (!item.ssh || !item.hostId) return
    const target: FmTarget = {
      hostId: item.hostId,
      host: item.ssh.host,
      port: item.ssh.port,
      label: `${item.kota_kabupaten} (${item.hostId})`,
      forceCreds
    }
    const run = () =>
      void window.api.fm.open(target).then((r) => {
        if (!r.ok) get().showToast(r.message)
      })
    if (get().vault?.unlocked) run()
    else set({ unlockOpen: true, afterUnlock: run, unlockReason: null })
  },

  termDlg: null,

  // Terminal juga butuh vault terbuka. Hasilnya dilaporkan lewat toast (jendela terminal dibuka di luar aplikasi).
  openTerminal(item, forceCreds = false, creds) {
    if (!item.ssh || !item.hostId) return
    const { hostId, ssh } = item
    const run = async () => {
      if (forceCreds && !creds) return set({ termDlg: { item } })
      const r = await window.api.terminal.open({ hostId, host: ssh.host, port: ssh.port, label: item.kota_kabupaten, ...creds })
      if (r.ok) {
        set({ termDlg: null })
        get().showToast(r.data.auto ? `Terminal dibuka (${r.data.terminal}) dengan login otomatis` : `Terminal dibuka (${r.data.terminal}). Masukkan password di terminal.`)
      } else if (r.code === 'NEED_CREDS') {
        set({ termDlg: { item, error: creds ? r.message : undefined } })
      } else if (get().termDlg) {
        set({ termDlg: { item, error: r.message } })
      } else get().showToast(r.message)
    }
    if (get().vault?.unlocked) void run()
    else set({ unlockOpen: true, afterUnlock: () => void run(), unlockReason: null })
  },

  closeTermDlg() {
    set({ termDlg: null })
  },

  // window.prompt tidak didukung Electron, jadi dialog input dirender sendiri.
  askText(message, value = '', okText = 'OK') {
    return new Promise<string | null>((resolve) => set({ prompt: { message, value, okText, resolve } }))
  },

  resolvePrompt(v) {
    const p = get().prompt
    set({ prompt: null })
    p?.resolve(v)
  },

  // Dipanggil berkala (polling): sinkronkan status vault; saat terkunci, buang semua data kredensial dari memori UI.
  async refreshVault() {
    const r = await window.api.vault.state()
    if (!r.ok) return
    const wasUnlocked = get().vault?.unlocked ?? false
    set({ vault: r.data, vaultAt: Date.now() })
    if (!r.data.unlocked) {
      if (wasUnlocked || Object.keys(get().entries).length > 0) {
        set({ entries: {}, verified: {} })
        if (wasUnlocked) get().showToast('Vault terkunci')
      }
    } else if (!wasUnlocked) {
      const l = await window.api.vault.list()
      if (l.ok) set({ entries: Object.fromEntries(l.data.map((e) => [e.id, e])) })
    }
  },

  // Tombol Vault membuka modal Pengaturan di tab Vault SSH (form buka/buat vault tampil di sana bila masih terkunci).
  openVault() {
    set({ settingsOpen: true, settingsTab: 'vault' })
  },

  closeVaultDialogs() {
    set({ unlockOpen: false, afterUnlock: null, unlockReason: null })
  },

  async unlockVault(password) {
    const r = await window.api.vault.unlock(password)
    if (!r.ok) return toError(r)
    const l = await window.api.vault.list()
    const cont = get().afterUnlock
    set({
      vault: r.data,
      vaultAt: Date.now(),
      entries: l.ok ? Object.fromEntries(l.data.map((e) => [e.id, e])) : {},
      unlockOpen: false,
      afterUnlock: null,
      unlockReason: null
    })
    cont?.()
    return null
  },

  async lockVault() {
    const r = await window.api.vault.lock()
    cancelFlag = true
    set({ vault: r.ok ? r.data : get().vault, vaultAt: Date.now(), entries: {}, verified: {} })
    get().showToast('Vault dikunci')
  },

  async bulkSet(ids, patch) {
    const r = await window.api.vault.bulkSet(ids, patch)
    if (!r.ok) return toError(r)
    const l = await window.api.vault.list()
    // Hasil tes untuk host yang kredensialnya berubah tidak berlaku lagi.
    const verified = { ...get().verified }
    for (const id of ids) delete verified[id]
    set({ entries: l.ok ? Object.fromEntries(l.data.map((e) => [e.id, e])) : get().entries, verified })
    return null
  },

  async importEntries(entries) {
    const r = await window.api.vault.importEntries(entries)
    if (!r.ok) return toError(r)
    const l = await window.api.vault.list()
    const verified = { ...get().verified }
    for (const e of entries) delete verified[e.id]
    set({ entries: l.ok ? Object.fromEntries(l.data.map((e) => [e.id, e])) : get().entries, verified })
    get().showToast(`${r.data.count} kredensial diimpor${r.data.skipped.length ? `, ${r.data.skipped.length} dilewati` : ''}`)
    return null
  },

  async removeEntries(ids) {
    const r = await window.api.vault.remove(ids)
    if (!r.ok) return get().showToast(r.message)
    const entries = { ...get().entries }
    const verified = { ...get().verified }
    for (const id of ids) {
      delete entries[id]
      delete verified[id]
    }
    set({ entries, verified })
  },

  // Uji login nyata per batch kecil (maks 8 sekaligus); dapat dibatalkan di antara batch.
  async runTests(ids) {
    if (get().testing || ids.length === 0) return
    cancelFlag = false
    set((s) => ({
      testing: { done: 0, total: ids.length },
      verified: { ...s.verified, ...Object.fromEntries(ids.map((id) => [id, { status: 'testing' } as Verified])) }
    }))
    let done = 0
    for (let i = 0; i < ids.length && !cancelFlag; i += TEST_BATCH) {
      const batch = ids.slice(i, i + TEST_BATCH)
      const r = await window.api.vault.test(batch)
      if (!r.ok) {
        get().showToast(r.message)
        if (r.code === 'VAULT_LOCKED') void get().refreshVault()
        break
      }
      done += batch.length
      set((s) => ({ verified: { ...s.verified, ...r.data }, testing: { done, total: ids.length } }))
    }
    // Yang belum sempat diuji (dibatalkan/galat) kembali ke keadaan tanpa hasil.
    set((s) => {
      const verified = { ...s.verified }
      for (const id of ids) if (verified[id]?.status === 'testing') delete verified[id]
      return { verified, testing: null }
    })
  },

  cancelTests() {
    cancelFlag = true
  },

  async checkReach(hosts) {
    if (get().checking || hosts.length === 0) return
    set({ checking: true })
    const r = await window.api.hosts.check(hosts)
    if (r.ok) set((s) => ({ reach: { ...s.reach, ...r.data } }))
    else get().showToast(r.message)
    set({ checking: false })
  },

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
      settingsOpen: !!settings && !settings.hasPassword,
      settingsTab: 'server'
    })
    void get().refreshVault()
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

  openSettings(open, tab) {
    set(tab ? { settingsOpen: open, settingsTab: tab } : { settingsOpen: open })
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
