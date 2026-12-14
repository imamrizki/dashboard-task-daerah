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
  | 'NEED_CREDS'
  | 'NO_SESSION'
  | 'NO_VSCODE'
  | 'TOO_LARGE'
  | 'SFTP'
  | 'LOCAL'
  | 'REJECTED'
  | 'CANCELLED'
  | 'BUSY'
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

// ---- SFTP ----

export interface SftpEntry {
  name: string
  dir: boolean
  link: boolean
  size: number
  mtime: number
  // Oktal 4 digit, mis. "0644".
  mode: string
  uid: number
  gid: number
  // Nama pemilik/grup (dari longname server); bila server tidak menyediakan, berisi angka uid/gid.
  owner: string
  group: string
}

// Panel lokal (kiri) file manager.
export interface LocalEntry {
  name: string
  dir: boolean
  link: boolean
  size: number
  mtime: number
}

export interface LocalListing {
  path: string
  // null = root drive.
  parent: string | null
  entries: LocalEntry[]
}

export interface SftpListing {
  path: string
  entries: SftpEntry[]
}

// Server yang dibuka di jendela file manager tersendiri.
export interface FmTarget {
  hostId: string
  host: string
  port: number
  label: string
  // Shift+klik: langsung minta kredensial manual.
  forceCreds: boolean
}

export interface SftpConnectReq {
  // Kunci vault; harus sama dengan `${host}:${port}`.
  hostId: string
  host: string
  port: number
  label?: string
  // Opsional: menimpa kredensial vault (isian manual).
  username?: string
  password?: string
  privateKeyPath?: string
  passphrase?: string
  // Simpan kredensial yang berhasil dipakai ke vault.
  save?: boolean
  // Hanya terminal: folder awal di server (mis. folder yang sedang dibuka di file manager).
  cwd?: string
}

export interface SftpSession {
  sid: string
  label: string
  home: string
}

export interface SftpEvent {
  path: string
  ok: boolean
  error?: string
  time: number
}

// Satu baris antrean transfer di file manager (mirip panel Queue WinSCP).
// upload/download: tombol Unggah/Unduh; edit: unduh untuk dibuka di VS Code; save: unggah balik saat berkas edit disimpan.
export type SftpTransferOp = 'upload' | 'download' | 'edit' | 'save'

export interface SftpTransfer {
  id: number
  op: SftpTransferOp
  name: string
  // Asal dan tujuan apa adanya (path lokal atau remote, tergantung arah).
  source: string
  dest: string
  size: number
  transferred: number
  status: 'running' | 'done' | 'error'
  error?: string
  startedAt: number
  endedAt?: number
}

export interface TransferSummary {
  done: string[]
  failed: { name: string; error: string }[]
}

export interface HostProbe {
  ip: string
  port: number
}

// ---- Redmine (monitoring task dengan API key pribadi) ----

export interface RedmineSettings {
  baseUrl: string
  pollMinutes: number
  timeoutSec: number
  // Notifikasi desktop dan perilaku latar belakang.
  notifyEnabled: boolean
  notifyAssigned: boolean
  notifyTeamQueue: boolean
  notifyStatus: boolean
  notifyComment: boolean
  notifyDue: boolean
  notifyDeploy: boolean
  // Pengingat deploy N menit sebelum Jam Deploy.
  deployLeadMin: number
  // Tutup jendela = tetap berjalan di tray (perlu agar notifikasi muncul).
  runInTray: boolean
  autoStart: boolean
  // Nama status (huruf kecil tidak berpengaruh). Status di luar dua daftar ini dianggap "giliran saya".
  waitingStatuses: string[]
  doneStatuses: string[]
  // Koreksi pemetaan manual: id proyek Redmine -> kode_area daerah.
  projectMap: Record<string, string>
  // Pantau tim: task yang ditugaskan ke grup berikut ikut diambil (di luar task saya/grup saya), tampil di tab "Pantau tim".
  watchEnabled: boolean
  watchTeams: RmOption[]
  // true = termasuk task yang sudah diambil anggota tim (filter Redmine "Assignee's group"), bukan hanya yang masih di grup.
  watchMembers: boolean
  // Orang tertentu di tim terpilih yang task terbukanya ikut dipantau (dipakai bila watchMembers mati).
  watchUsers: RmWatchUser[]
  // Pemantauan SLA sesuai Pedoman SLA Tim Produksi V-TAX.
  sla: SlaSettings
}

export interface SlaSettings {
  enabled: boolean
  // Notifikasi desktop saat tahapan task giliran saya hampir habis / lewat batas.
  notify: boolean
  // Peran saya: hanya pelanggaran pada tahapan peran ini yang dihitung di kartu/tag/notifikasi; tahapan tim lain tetap ditampilkan.
  myRoles: SlaRole[]
  // Developer mengerjakan satu task In Progress sekaligus: waktu antre di tahap Assigned → In Progress tidak dihitung
  // selama ada task lain milik saya yang berstatus In Progress (aturan tambahan di luar pedoman).
  queueOne: boolean
  // Hari kerja: 0 = Minggu ... 6 = Sabtu. Tim shift bisa menambahkan Sabtu/Minggu.
  workDays: number[]
  // Jam kerja "HH:MM"; istirahat dikurangkan (kosongkan keduanya bila tidak ada).
  workStart: string
  workEnd: string
  breakStart: string
  breakEnd: string
  // Hari libur (YYYY-MM-DD) yang tidak dihitung.
  holidays: string[]
  // Badge "hampir habis" saat waktu terpakai mencapai persentase ini dari batas.
  warnPercent: number
  // Status yang menghentikan sementara hitungan tahapan (menunggu pihak lain/FAT).
  pauseStatuses: string[]
  // Kategori Enhancement bila Estimated time kosong: Poin <= minorMax -> Minor, <= mediumMax -> Medium, selebihnya Major. null = belum dipetakan.
  poinMinorMax: number | null
  poinMediumMax: number | null
  // Kapasitas Poin per hari kerja; kelebihan poin task dibawa ke hari kerja berikutnya.
  pointsPerDay: number
}

// Satu perubahan dari riwayat task yang relevan untuk SLA. Untuk assignee, from/to berisi id (string kosong = tidak ada).
export interface SlaEvent {
  at: string
  // priority: nama prioritas (atau id bila namanya tidak diketahui).
  field: 'status' | 'assignee' | 'priority'
  from: string
  to: string
  // Nama pengguna yang melakukan perubahan (dari journal).
  by: string
}

// Penanggung jawab tahapan SLA: penugasan (lead), developer, tester/QA, deployment, support.
export type SlaRole = 'assign' | 'dev' | 'qa' | 'deploy' | 'support'

export interface RedmineSettingsView extends RedmineSettings {
  hasKey: boolean
}

// apiKey: undefined = pertahankan yang tersimpan, null = hapus, string = ganti.
export interface RedmineSettingsInput extends RedmineSettings {
  apiKey?: string | null
}

export const DEFAULT_REDMINE_SETTINGS: RedmineSettings = {
  baseUrl: 'https://redmine.recis.co.id',
  pollMinutes: 5,
  timeoutSec: 30,
  notifyEnabled: true,
  notifyAssigned: true,
  notifyTeamQueue: false,
  notifyStatus: true,
  notifyComment: true,
  notifyDue: true,
  notifyDeploy: true,
  deployLeadMin: 30,
  runInTray: true,
  autoStart: false,
  waitingStatuses: ['Ready to test', 'Testing', 'Request for FAT', 'FAT', 'Finish FAT', 'Resolved'],
  doneStatuses: ['Deployed', 'Closed', 'Rejected'],
  projectMap: {},
  watchEnabled: false,
  watchTeams: [],
  watchMembers: false,
  watchUsers: [],
  sla: {
    enabled: true,
    notify: true,
    myRoles: ['dev', 'deploy'],
    queueOne: true,
    workDays: [1, 2, 3, 4, 5],
    workStart: '08:00',
    workEnd: '17:00',
    breakStart: '12:00',
    breakEnd: '13:00',
    holidays: [],
    warnPercent: 80,
    pauseStatuses: ['Pending', 'Feedback', 'Request for FAT', 'FAT', 'Finish FAT'],
    poinMinorMax: null,
    poinMediumMax: null,
    pointsPerDay: 8
  }
}

export interface RmRef {
  id: number
  name: string
}

export interface RmIssue {
  id: number
  subject: string
  // Teks Textile mentah, dipotong 4000 karakter.
  description: string
  projectId: number
  projectName: string
  tracker: string
  trackerId: number
  status: RmRef
  priority: RmRef
  author: string
  assignedTo: RmRef | null
  // true bila ditugaskan langsung ke pengguna (bukan lewat grup).
  mine: boolean
  startDate: string | null
  dueDate: string | null
  doneRatio: number
  estimatedHours: number | null
  createdOn: string
  updatedOn: string
  version: string
  versionId: number | null
  // Custom field terpilih (kosong bila tidak ada).
  product: string
  points: string
  deployDate: string
  deployTime: string
  testFailedCycle: number
  // true bila diambil lewat kueri task tertutup (riwayat terbatas); tidak ikut deteksi perubahan/notifikasi.
  closed?: boolean
  // Semua custom field (termasuk yang kosong; id dipakai saat mengubah nilainya).
  fields: { id: number; name: string; value: string }[]
  // Riwayat status/assignee/prioritas untuk SLA; diambil terpisah dan di-cache per updatedOn (undefined = belum diambil).
  log?: SlaEvent[]
  // Versi format riwayat; riwayat versi lama diambil ulang.
  logV?: number
  // Hanya untuk task pantauan tim: tim yang dipantau (task ini bukan milik saya/grup saya). Tidak ikut notifikasi, SLA, maupun poin.
  watch?: RmOption
  // Hanya di snapshot.past: saat task terlihat keluar dari daftar saya (dipakai bila riwayat terakhirnya tidak bisa diambil).
  goneAt?: string
}

export interface RmStatus {
  id: number
  name: string
  closed: boolean
}

export interface RmJournal {
  id: number
  user: RmRef
  notes: string
  createdOn: string
  // Rincian perubahan field pada entri ini.
  changes: RmChange[]
}

// Satu perubahan field di riwayat. from/to kosong berarti nilai tidak ada (diisi / dihapus).
export interface RmChange {
  label: string
  from: string
  to: string
  // Nilai berupa id yang namanya diresolusi di renderer dari meta proyek.
  ref?: 'user' | 'priority' | 'tracker' | 'version' | 'project'
  // Teks panjang (mis. deskripsi): nilai tidak ditampilkan, cukup "diubah".
  long?: boolean
  // Lampiran: to = nama berkas baru, from = nama berkas yang dihapus.
  attachment?: boolean
}

export interface RmAttachment {
  id: number
  filename: string
  size: number
  contentType: string
  description: string
  author: string
  createdOn: string
}

// Task terkait (relasi) atau subtask pada halaman detail.
export interface RmRelated {
  id: number
  // "Related to", "Blocks", dst.; kosong untuk subtask.
  relation: string
  subject: string
  tracker: string
  projectName: string
  status: string
  closed: boolean
  dueDate: string | null
  doneRatio: number
}

export interface RmIssueDetail {
  issue: RmIssue
  related: RmRelated[]
  subtasks: RmRelated[]
  journals: RmJournal[]
  log: SlaEvent[]
  allowedStatuses: RmStatus[]
  // true bila Redmine tidak memberi daftar status yang diizinkan, sehingga yang ditampilkan adalah semua status.
  statusesFallback?: boolean
  attachments: RmAttachment[]
  // Peringatan tidak fatal setelah simpan (mis. task tersimpan tetapi pencatatan waktu gagal).
  warning?: string
}

export interface RmOption {
  id: number
  name: string
}

// Pilihan tim (grup Redmine) untuk Pantau tim; mine = grup yang saya ikuti.
export interface RmTeam extends RmOption {
  mine: boolean
}

// Anggota tim yang dipilih di Pantau tim; team = id grup asalnya.
export interface RmWatchUser extends RmOption {
  team: number
}

// Anggota satu grup. complete=false: Redmine menolak daftar anggota (bukan admin), jadi daftar diambil dari assignee task
// terbuka tim itu dan anggota tanpa task terbuka tidak terlihat.
export interface RmTeamMembers {
  members: RmOption[]
  complete: boolean
}

// Definisi custom field task. Hanya tersedia bila akun boleh membaca /custom_fields.json (biasanya admin).
export interface RmFieldDef {
  id: number
  name: string
  format: string
  required: boolean
  multiple: boolean
  options: string[] | null
}

// Pilihan untuk form edit task; bagian yang gagal diambil (mis. 403) berisi daftar kosong.
export interface RmIssueMeta {
  trackers: RmOption[]
  priorities: RmOption[]
  users: RmOption[]
  versions: RmOption[]
  activities: RmOption[]
  fieldDefs: RmFieldDef[] | null
}

export interface RedmineSnapshot {
  version: 1
  syncedAt: string
  me: RmRef
  issues: RmIssue[]
  // Id grup (antrean tim) milik pengguna: penugasan ke grup bukan Assign Time SLA.
  groupIds?: number[]
  // Task yang pernah di daftar saya lalu dioper ke orang lain / keluar dari rentang tab Selesai, beserta riwayatnya.
  // Hanya untuk aturan antrean SLA (periode saya sibuk tidak hilang saat task berpindah tangan); tidak ditampilkan.
  past?: RmIssue[]
}

export interface RedmineState {
  // Pengaturan lengkap berhasil dimuat dan ada API key.
  configured: boolean
  polling: boolean
  lastError: { code: ErrorCode; message: string } | null
}

export interface RedmineUpdate {
  notes?: string
  privateNotes?: boolean
  statusId?: number
  trackerId?: number
  subject?: string
  description?: string
  priorityId?: number
  // null = kosongkan
  assignedToId?: number | null
  fixedVersionId?: number | null
  startDate?: string | null
  dueDate?: string | null
  estimatedHours?: number | null
  doneRatio?: number
  // Nilai custom field yang berubah (mis. Tanggal Deploy).
  customFields?: { id: number; value: string }[]
  // Catatan waktu kerja; dikirim sebagai time entry terpisah setelah task tersimpan.
  timeEntry?: { hours: number; activityId: number; comments?: string }
  // Berkas baru (mis. gambar yang ditempel/diseret ke catatan); diunggah dulu, lalu dilampirkan bersama perubahan task.
  uploads?: RmUploadFile[]
}

export interface RmUploadFile {
  filename: string
  contentType: string
  data: Uint8Array
}

export interface RedmineTestInfo {
  user: string
  login: string
}

// ---- Pembaruan aplikasi (electron-updater, server generic) ----

export type UpdateStatus = 'disabled' | 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'downloaded' | 'error'

// Server pembaruan (sama dengan publish.url di electron-builder.yml) dan catatan rilis per versi (#v<versi>).
export const UPDATE_URL = 'http://10.168.26.7/dashboard-daerah-update/'
export const changelogUrl = (version?: string | null) => `${UPDATE_URL}changelog.html${version ? `#v${version}` : ''}`

export interface UpdateState {
  status: UpdateStatus
  current: string
  // Versi terbaru di server (bila diketahui).
  latest: string | null
  // Persen unduhan 0-100 saat status downloading.
  percent: number | null
  // Versi Portable tidak bisa memasang sendiri: hanya diberi tautan unduh.
  portable: boolean
  checkedAt: string | null
  error: string | null
}
