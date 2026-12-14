import type { PointReport, PointRequest } from './pointReport'
import type { TelegramInput, TelegramView } from './telegram'
import type {
  Dataset,
  FmTarget,
  HostProbe,
  RedmineSettingsInput,
  RedmineSettingsView,
  RedmineSnapshot,
  RedmineState,
  RedmineTestInfo,
  RedmineUpdate,
  UpdateState,
  Result,
  RmIssueDetail,
  RmIssueMeta,
  RmTeam,
  RmTeamMembers,
  SettingsInput,
  SettingsView,
  SftpConnectReq,
  SftpEvent,
  SftpTransfer,
  SftpListing,
  SftpSession,
  TestInfo,
  TestResult,
  TransferSummary,
  LocalListing,
  VaultEntry,
  VaultPatch,
  VaultReveal,
  VaultState
} from './types'
import type { Note } from './notes'
import type { ReportProgress, ReportRequest, SlaReport } from './slaReport'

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
    // Teks panjang (maks 1 MB); html diisi -> disalin sebagai format kaya (Word/Email) dengan teks biasa sebagai cadangan.
    writeRich(text: string, html?: string): Promise<Result<true>>
  }
  files: {
    // Menampilkan dialog simpan native. saved=false bila pengguna membatalkan.
    saveCsv(csv: string): Promise<Result<{ saved: boolean; path?: string }>>
    // Path lokal dari File hasil drag & drop (satu-satunya cara resmi di renderer ber-isolasi).
    pathFor(file: File): string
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
  // Panel lokal file manager. Hapus = ke Recycle Bin; open menolak berkas program/skrip.
  local: {
    list(path?: string): Promise<Result<LocalListing>>
    drives(): Promise<Result<{ drives: string[]; home: string }>>
    mkdir(path: string): Promise<Result<true>>
    rename(from: string, name: string): Promise<Result<true>>
    // Pindahkan ke folder lain di komputer ini (seret ke baris folder).
    move(paths: string[], dest: string): Promise<Result<{ moved: number }>>
    // Salin (Ctrl+C/Ctrl+V); di folder yang sama menjadi "nama (salinan)".
    copy(paths: string[], dest: string): Promise<Result<{ copied: string[] }>>
    trash(paths: string[]): Promise<Result<true>>
    open(path: string): Promise<Result<true>>
  }
  sftp: {
    // Butuh vault terbuka. Tanpa kredensial di vault/isian -> galat NEED_CREDS.
    connect(req: SftpConnectReq): Promise<Result<SftpSession>>
    disconnect(sid: string): Promise<Result<true>>
    list(sid: string, path: string): Promise<Result<SftpListing>>
    mkdir(sid: string, path: string): Promise<Result<true>>
    touch(sid: string, path: string): Promise<Result<true>>
    rename(sid: string, from: string, to: string): Promise<Result<true>>
    remove(sid: string, paths: string[]): Promise<Result<true>>
    // Salin di server lewat `cp -a` (SSH); di folder yang sama menjadi "nama (salinan)".
    copy(sid: string, paths: string[], dest: string): Promise<Result<{ copied: string[] }>>
    chmod(sid: string, path: string, mode: string): Promise<Result<true>>
    // owner/group: nama atau angka; string kosong = tidak diubah.
    chown(sid: string, path: string, owner: string, group: string): Promise<Result<true>>
    // Dialog simpan native.
    download(sid: string, remotePath: string): Promise<Result<{ saved: boolean; path?: string }>>
    // localPaths dihilangkan -> dialog pilih file native; diisi -> dari drag & drop.
    upload(sid: string, remoteDir: string, localPaths?: string[]): Promise<Result<TransferSummary>>
    // Unduh berkas/folder (rekursif) ke folder lokal (panel kiri), tanpa dialog.
    downloadTo(sid: string, remotePaths: string[], localDir: string): Promise<Result<TransferSummary>>
    // Unduh ke folder temp, buka di VS Code, unggah balik otomatis saat disimpan.
    edit(sid: string, remotePath: string): Promise<Result<true>>
    events(sid: string): Promise<Result<SftpEvent[]>>
    // Antrean transfer sesi ini (unggah, unduh, buka edit, simpan balik) beserta progresnya.
    transfers(sid: string): Promise<Result<SftpTransfer[]>>
    // Buang baris yang sudah selesai/gagal.
    clearTransfers(sid: string): Promise<Result<true>>
  }
  // Pembaruan aplikasi dari server internal.
  update: {
    state(): Promise<Result<UpdateState>>
    check(): Promise<Result<UpdateState>>
    // Setup: tutup aplikasi, pasang versi baru, buka lagi. Hanya bila status downloaded.
    install(): Promise<Result<true>>
    // Portable: buka tautan unduh berkas Portable terbaru di browser.
    downloadPortable(): Promise<Result<true>>
    onState(cb: (s: UpdateState) => void): () => void
  }
  // Catatan pribadi (terenkripsi di komputer ini). save menambah/mengganti berdasarkan id.
  notes: {
    list(): Promise<Result<Note[]>>
    save(note: Note): Promise<Result<Note>>
    remove(id: string): Promise<Result<true>>
  }
  fm: {
    // Membuka file manager server di jendela baru (bisa beberapa sekaligus).
    open(target: FmTarget): Promise<Result<true>>
  }
  terminal: {
    // Membuka Windows Terminal dengan ssh; login otomatis bila ada password/passphrase. Butuh vault terbuka.
    open(req: SftpConnectReq): Promise<Result<{ auto: boolean; terminal: string }>>
  }
  hosts: {
    // Cek TCP saja (tanpa login), aman dari lockout.
    check(hosts: HostProbe[]): Promise<Result<Record<string, boolean>>>
  }
  // Notifikasi task ke chat Telegram pribadi (token bot disimpan terenkripsi, tidak pernah dikirim ke tampilan).
  telegram: {
    get(): Promise<Result<TelegramView>>
    save(input: TelegramInput): Promise<Result<TelegramView>>
    // Cek token lalu kirim pesan percobaan ke chat ID.
    test(input: TelegramInput): Promise<Result<{ bot: string }>>
    // Chat ID dari pesan terakhir yang dikirim pengguna ke bot.
    detectChat(input: TelegramInput): Promise<Result<{ chatId: string; name: string }>>
  }
  redmine: {
    settings: {
      get(): Promise<Result<RedmineSettingsView>>
      save(input: RedmineSettingsInput): Promise<Result<RedmineSettingsView>>
      test(input: RedmineSettingsInput): Promise<Result<RedmineTestInfo>>
    }
    state(): Promise<Result<RedmineState>>
    // Snapshot tersimpan (cache terenkripsi); null bila belum pernah sinkron.
    snapshot(): Promise<Result<RedmineSnapshot | null>>
    // Ambil ulang dari server sekarang (tanpa menunggu jadwal polling).
    refresh(): Promise<Result<RedmineSnapshot>>
    issue(id: number): Promise<Result<RmIssueDetail>>
    // Nama tracker per nomor task (task yang tidak bisa dilihat tidak ada di hasil).
    trackers(ids: number[]): Promise<Result<Record<number, string>>>
    // Pratinjau gambar lampiran sebagai data URL (hanya png/jpeg/gif/webp/bmp, maks 8 MB).
    attachmentPreview(id: number): Promise<Result<{ dataUrl: string }>>
    // Buka lampiran dengan aplikasi bawaan Windows (hanya jenis dokumen/gambar yang aman).
    attachmentOpen(id: number): Promise<Result<true>>
    // Simpan lampiran lewat dialog simpan.
    attachmentSave(id: number): Promise<Result<{ saved: boolean; path?: string }>>
    // Pilihan untuk form edit (tracker, prioritas, anggota, versi, aktivitas, definisi custom field).
    meta(projectId: number): Promise<Result<RmIssueMeta>>
    // Grup Redmine yang bisa dipilih untuk Pantau tim.
    teams(): Promise<Result<RmTeam[]>>
    teamMembers(groupId: number): Promise<Result<RmTeamMembers>>
    // Edit task (properti, custom field, komentar, status, catatan waktu). Galat validasi Redmine dikembalikan apa adanya (code REJECTED).
    update(id: number, change: RedmineUpdate): Promise<Result<RmIssueDetail>>
    // Laporan SLA per daerah (Pedoman bagian 5): susun, batalkan, dan ekspor laporan terakhir ke Excel.
    report: {
      generate(req: ReportRequest): Promise<Result<SlaReport>>
      cancel(): Promise<Result<true>>
      exportXlsx(): Promise<Result<{ saved: boolean; path?: string }>>
      onProgress(cb: (p: ReportProgress) => void): () => void
    }
    // Laporan Poin per orang dan per daerah (terpisah dari Laporan SLA; tanpa riwayat, jadi cepat).
    points: {
      generate(req: PointRequest): Promise<Result<PointReport>>
      exportXlsx(): Promise<Result<{ saved: boolean; path?: string }>>
    }
    // Notifikasi percobaan, untuk memastikan toast Windows muncul.
    testNotify(): Promise<Result<true>>
    // Event dari main process; mengembalikan fungsi untuk berhenti berlangganan.
    onSnapshot(cb: (s: RedmineSnapshot) => void): () => void
    onState(cb: (s: RedmineState) => void): () => void
    onFocus(cb: (issueId: number) => void): () => void
  }
}
