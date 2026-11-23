# Dashboard Akses Daerah & Server

Aplikasi desktop Windows (Electron + React) untuk melihat akses server/database daerah per produk, membuka terminal SSH
dan file manager SFTP, serta memantau task Redmine pribadi.

## Instalasi

Persyaratan: Windows 10/11 x64. Tidak butuh Node.js. Untuk fitur Terminal butuh **OpenSSH Client** (fitur opsional Windows,
umumnya sudah ada). Windows Terminal opsional. "Edit di VS Code" butuh perintah `code` di PATH.

Ambil salah satu dari folder `release/`:

- **`DashboardAksesDaerah-<versi>-Setup.exe`**: installer per-pengguna (tanpa hak administrator), bisa memilih folder dan membuat shortcut.
- **`DashboardAksesDaerah-<versi>-Portable.exe`**: satu berkas tanpa instalasi.

Installer belum ditandatangani, jadi Windows SmartScreen dapat memperingatkan: pilih *More info* lalu *Run anyway*.
Data pengguna (pengaturan, vault, cache) ada di `%APPDATA%\Dashboard Akses Daerah\` dan tidak dihapus saat uninstall.

### Membangun installer

```bash
npm install
npm run dist       # installer NSIS + portable -> release/
```

### Pengembangan

```bash
npm install
npm run dev        # mode pengembangan
npm run typecheck
npm test
```

Butuh Node.js >= 22.12.

## Fungsi utama

**Pengaturan** (tombol di header): satu modal dengan tiga tab: **Server** (endpoint dan credential API), **Task** (URL dan API key Redmine,
notifikasi, tray), dan **Vault SSH**.

**Server**
- Mengambil daftar akses dari API (`/api/listakses`), tampil read-only dalam tampilan Kartu, Tabel, dan Statistik.
- Pencarian dan filter (produk, server, engine database, kredensial), ekspor CSV, tema gelap/terang.
- Cek koneksi: tes TCP ke port SSH tanpa login.

**Vault SSH**
- Menyimpan kredensial SSH per server, terenkripsi dengan master password (tidak bisa dipulihkan bila lupa).
- Terkunci otomatis setelah 5 menit tidak aktif, saat layar dikunci, dan saat komputer tidur.
- Isi massal, impor CSV, dan tes koneksi login.

**File manager SFTP**: jelajah, unggah/unduh, buat/ganti nama/hapus, ubah izin, dan edit berkas di VS Code dengan simpan otomatis.

**Terminal SSH**: membuka Windows Terminal dengan login otomatis dari vault (password tidak ditulis ke disk).
Server lama yang hanya menawarkan host key ssh-rsa/ssh-dss tetap didukung.

**Task Redmine**
- Menampilkan task yang ditugaskan ke Anda atau grup Anda, dikelompokkan (Tugas saya, Menunggu, Antrean tim, Selesai), dengan pencarian dan filter tanggal.
- Detail task bergaya Redmine: atribut, deskripsi, relasi dan subtask, lampiran, riwayat. Bisa diubah (status, properti, catat waktu, komentar) dengan konfirmasi sebelum dikirim.
- Notifikasi desktop untuk task baru, perubahan status, komentar, jatuh tempo, dan jadwal deploy. Berjalan di tray agar polling tetap aktif.
- Task dipetakan ke daerah, sehingga kartu server menampilkan jumlah task dan bisa langsung difilter.

## Keamanan singkat

Credential API dan API key Redmine disimpan terenkripsi (DPAPI), request dibuat di proses utama saja, host key SSH
yang berubah ditolak sebelum password dikirim, dan renderer tidak punya akses jaringan.
