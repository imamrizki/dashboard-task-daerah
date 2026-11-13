// Tipe yang dipakai bersama oleh main process dan renderer.

export type AuthMode = 'basic' | 'json' | 'form'

export interface ApiSettings {
  endpoint: string
  username: string
  authMode: AuthMode
  pageParam: string
  limitParam: string
  pageSize: number
  timeoutSec: number
  autoSync: boolean
}

// Yang dikirim ke renderer: password tidak pernah ikut, hanya penanda apakah sudah tersimpan.
export interface SettingsView extends ApiSettings {
  hasPassword: boolean
}

// password: undefined = pertahankan yang tersimpan, null = hapus, string = ganti.
export interface SettingsInput extends ApiSettings {
  password?: string | null
}

export const DEFAULT_SETTINGS: ApiSettings = {
  endpoint: 'http://vtax-sync-tool-v3.test/api/listakses',
  username: '',
  authMode: 'basic',
  pageParam: 'page',
  limitParam: 'limit',
  pageSize: 100,
  timeoutSec: 30,
  autoSync: true
}

export const RAW_FIELDS = [
  'kota_kabupaten',
  'kode_area',
  'produk',
  'versi',
  'am',
  'server',
  'nama',
  'no_hp',
  'add_ons',
  'url_aplikasi_publik',
  'url_cek_tagihan',
  'tahun_bayar_terakhir',
  'ip_port_publik_cetak_massal',
  'url_aplikasi_lokal_server',
  'ip_port_ssh_akses_tv_production',
  'ip_port_db_production',
  'jam_backup_db',
  'production',
  'staging',
  'repository',
  'url_devel',
  'url_staging',
  'git_flow',
  'status_git'
] as const

export type RawField = (typeof RAW_FIELDS)[number]

export interface HostRef {
  host: string
  port: number
}

// Semua field berupa string (null dari API menjadi ''). Nilai password di teks bebas sudah di-mask.
export type ServerItem = Record<RawField, string> & {
  id: string
  ssh: HostRef | null
  db: HostRef | null
  // Kunci kredensial di vault: "host:port" SSH.
  hostId: string | null
  // Jumlah field yang berisi teks kredensial yang di-mask.
  maskedFields: number
}

export interface Dataset {
  version: 1
  syncedAt: string
  total: number
  items: ServerItem[]
}

export type ErrorCode =
  | 'INVALID'
  | 'NOT_CONFIGURED'
  | 'AUTH'
  | 'HTTP'
  | 'NETWORK'
  | 'TIMEOUT'
  | 'BAD_RESPONSE'
  | 'PAGING'
  | 'INCOMPLETE'
  | 'STORAGE'
  | 'FORBIDDEN'
  | 'VAULT_LOCKED'
  | 'VAULT_AUTH'
  | 'SSH_AUTH'
  | 'SSH_HOSTKEY'
  | 'SSH_CONNECT'
  | 'UNKNOWN'

export type Result<T> = { ok: true; data: T } | { ok: false; code: ErrorCode; message: string }

export interface TestInfo {
  total: number
}

// ---- Vault kredensial SSH (kunci entri = "host:port" SSH) ----

export interface VaultState {
  exists: boolean
  unlocked: boolean
  // Sisa waktu sebelum auto-lock (ms); 0 bila terkunci.
  msLeft: number
}

// Tanpa rahasia: hanya penanda apakah password/passphrase ada.
export interface VaultEntry {
  id: string
  username: string
  hasPassword: boolean
  privateKeyPath: string
  hasPassphrase: boolean
}

// Kolom kosong/undefined mempertahankan nilai lama.
export interface VaultPatch {
  username?: string
  password?: string
  privateKeyPath?: string
  passphrase?: string
}

export interface VaultReveal {
  username: string
  password: string
  passphrase: string
}

export type TestStatus = 'ok' | 'auth' | 'unreachable' | 'hostkey' | 'error' | 'nocred'

export interface TestResult {
  status: TestStatus
  ms?: number
  message?: string
}

export interface HostProbe {
  ip: string
  port: number
}
