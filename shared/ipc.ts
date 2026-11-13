import type {
  Dataset,
  HostProbe,
  Result,
  SettingsInput,
  SettingsView,
  TestInfo,
  TestResult,
  VaultEntry,
  VaultPatch,
  VaultReveal,
  VaultState
} from './types'

// Kontrak API yang diekspos preload sebagai window.api.
export interface Api {
  settings: {
    get(): Promise<Result<SettingsView>>
    save(input: SettingsInput): Promise<Result<SettingsView>>
    test(input: SettingsInput): Promise<Result<TestInfo>>
  }
  sync: {
    run(): Promise<Result<Dataset>>
  }
  dataset: {
    get(): Promise<Result<Dataset | null>>
  }
  shell: {
    openExternal(url: string): Promise<Result<true>>
  }
  clipboard: {
    writeText(text: string): Promise<Result<true>>
  }
  files: {
    // Menampilkan dialog simpan native. saved=false bila pengguna membatalkan.
    saveCsv(csv: string): Promise<Result<{ saved: boolean; path?: string }>>
  }
  vault: {
    // Polling status tidak dihitung sebagai aktivitas (agar auto-lock tetap berjalan).
    state(): Promise<Result<VaultState>>
    // Membuka vault; bila belum ada, membuatnya dengan password tersebut (min. 8 karakter).
    unlock(password: string): Promise<Result<VaultState>>
    lock(): Promise<Result<VaultState>>
    list(): Promise<Result<VaultEntry[]>>
    reveal(id: string): Promise<Result<VaultReveal>>
    bulkSet(ids: string[], patch: VaultPatch): Promise<Result<{ count: number }>>
    importEntries(entries: (VaultPatch & { id: string })[]): Promise<Result<{ count: number; skipped: string[] }>>
    remove(ids: string[]): Promise<Result<true>>
    changePassword(oldPassword: string, newPassword: string): Promise<Result<true>>
    // Satu percobaan login per host (tanpa SFTP/shell); maksimal 16 id per panggilan.
    test(ids: string[]): Promise<Result<Record<string, TestResult>>>
    forgetHostKey(id: string): Promise<Result<true>>
  }
  hosts: {
    // Cek TCP saja (tanpa login), aman dari lockout.
    check(hosts: HostProbe[]): Promise<Result<Record<string, boolean>>>
  }
}
