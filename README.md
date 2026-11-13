# Dashboard Akses Daerah & Server (Electron + React)

Aplikasi desktop Windows untuk memantau akses server/DB daerah per produk. Data diambil dari API
(`/api/listakses`), tampil read-only. Kredensial SSH/DB nantinya hanya disimpan di vault terenkripsi.

> Kode versi web lama (server Node + vanilla JS) dipindah ke `legacy/` sebagai acuan selama migrasi.
> Folder `data/` di root hanya sisa data lama (diabaikan git, tidak dipakai aplikasi baru).

## Instalasi (pengguna)

Dua berkas hasil build ada di `release/` (lihat *Membangun installer* di bawah):

- **`DashboardAksesDaerah-<versi>-Setup.exe`**: installer per-pengguna (tanpa hak administrator). Dapat memilih folder,
  membuat shortcut Desktop dan Start Menu. Tidak butuh Node.js atau runtime lain.
- **`DashboardAksesDaerah-<versi>-Portable.exe`**: satu berkas tanpa instalasi (mengekstrak ke folder temp tiap dijalankan,
  jadi start sedikit lebih lambat).

Data pengguna (pengaturan, password API terenkripsi, cache, vault, `known_hosts.json`) ada di
`%APPDATA%\Dashboard Akses Daerah\` untuk kedua varian, dan **tidak dihapus saat uninstall**. Hapus folder itu manual bila ingin
menghapus semuanya. Memasang versi baru di atas versi lama tidak menghapus data.

Installer **belum ditandatangani** (tidak ada sertifikat code signing), jadi Windows SmartScreen dapat menampilkan
"Windows protected your PC": pilih *More info* lalu *Run anyway*. Untuk menghilangkannya, tanda tangani dengan sertifikat
code signing (isi `CSC_LINK`/`CSC_KEY_PASSWORD` sebelum `npm run dist`).

Persyaratan PC pengguna: Windows 10/11 x64. Untuk fitur Terminal butuh **OpenSSH Client** (fitur opsional Windows; di Windows 10/11
umumnya sudah ada). **Windows Terminal** opsional; tanpanya terminal dibuka di jendela `cmd`. Untuk "Edit di VS Code" perintah `code` harus ada di PATH.

## Membangun installer

```bash
npm install
npm run dist       # electron-vite build + installer NSIS + portable -> release/
npm run dist:dir   # hanya folder tak terkompresi release/win-unpacked (untuk uji cepat)
```

Konfigurasi di `electron-builder.yml`. Catatan penting:

- `askpass.js` disalin ke `resources/` di luar asar (`extraResources`); helper login otomatis terminal memanggilnya lewat
  `ELECTRON_RUN_AS_NODE`, jadi fuse **`runAsNode` harus tetap aktif**. Fuse lain dikencangkan (integritas asar, hanya muat dari asar,
  `NODE_OPTIONS` dan `--inspect` dimatikan).
- Ikon `resources/icon.ico` multi-ukuran dibuat dari `resources/icon-512.png` dengan `scripts/make-ico.ps1`.
- `appId` (`id.web.mba.dashboard-daerah`) juga diset di `electron/main/index.ts` (`setAppUserModelId`); ubah keduanya bersamaan.
- Pertama kali build, electron-builder mengunduh toolchain NSIS (butuh internet).

## Menjalankan (pengembangan)

```bash
npm install
node node_modules/electron/install.js   # bila binary Electron belum terunduh (dist/ kosong)
npm run dev        # mode pengembangan (HMR)
npm run build      # build produksi ke out/
npm start          # jalankan hasil build
npm run typecheck
npm test
```

Butuh Node.js >= 22.12.

## Arsitektur

```
electron/
  main/        window, single-instance, pembatasan navigasi
  preload/     contextBridge -> window.api (satu-satunya jembatan renderer <-> main)
  ipc/         handler IPC (validasi pengirim, hasil selalu Result<T>)
  services/    apiClient (HTTP + paginasi), normalize (parsing + masking), settings, storage (safeStorage), sync
shared/        tipe & kontrak IPC bersama
src/           renderer React (tanpa akses jaringan; CSP connect-src 'none' di build produksi)
legacy/        aplikasi web lama (acuan port vault/SFTP/terminal)
```

## Sumber data

- Endpoint, username, password, cara kirim credential (HTTP Basic / body JSON / form), nama parameter
  halaman & limit diatur di **Pengaturan**. Default: `https://monitoringv3.v-tax.id/api/listakses`, HTTP Basic.
- Request dibuat di main process (`net.fetch`). Credential tidak pernah di URL, dan redirect tidak diikuti.
- Sinkron mengambil semua halaman; dataset lama baru diganti jika seluruhnya berhasil.
- HTTP 401 menghentikan sinkron tanpa retry (server menunda credential salah 0,5 detik).
- Password API disimpan dengan `safeStorage` (DPAPI) di `secrets.enc`. Dataset di-cache terenkripsi
  (`dataset.enc`) dan baris `PASS/Password: ...` di teks bebas di-mask sebelum disimpan.
- Lokasi data: `%APPDATA%\Dashboard Akses Daerah\`.

## Vault kredensial SSH

- Header **🔐 Vault**: pertama kali membuat vault dengan master password (min. 8 karakter, tidak bisa dipulihkan).
  Format file `vault.enc` (scrypt + AES-256-GCM) sama dengan dashboard lama, jadi vault lama bisa disalin ke
  `%APPDATA%\Dashboard Akses Daerah\vault.enc` dan dibuka dengan master password yang sama.
- Kredensial disimpan **per host (`ip:port` SSH)**: satu login berlaku untuk semua produk/daerah di server yang sama.
- **Auto-lock** setelah 5 menit tanpa aktivitas (ubah dengan variabel lingkungan `VAULT_IDLE_MIN`), saat layar Windows
  dikunci, dan saat komputer tidur. Hitung mundur tampil di tombol Vault.
- Manajer vault: filter (pencarian, jenis server, produk, status), isi massal (kolom kosong tidak mengubah nilai lama),
  impor CSV `host[:port],username,password[,path_key]` (host tanpa port berlaku untuk semua port IP tersebut),
  tampilkan kredensial sementara (👁, 10 detik), hapus, ubah master password.
- **🧪 Test koneksi**: satu percobaan login per server (tanpa SFTP/shell), 8 server sekaligus, bisa dihentikan.
  Hasil: Berhasil / Login gagal / Tidak terjangkau / Host key berubah. Hasil hanya di memori dan dihapus bila kredensial
  berubah. Login gagal tercatat di server, jadi hindari mengulang pada kredensial yang sudah diketahui salah.
- **Host key** dicatat saat pertama konek (`known_hosts.json`); jika berubah, koneksi ditolak **sebelum password dikirim**.
  Gunakan "lupakan" di manajer vault hanya bila server memang diganti.
- **📡 Cek koneksi** di toolbar: tes TCP ke port SSH (tanpa login, aman dari lockout). Kartu yang sudah punya
  kredensial ditandai "Siap konek"; filter *Kredensial* aktif saat vault terbuka.

## File manager SFTP

- Tombol **📁 File** di kartu/tabel server. Butuh vault terbuka: bila terkunci, aplikasi meminta master password dulu
  lalu melanjutkan membuka file manager. Kredensial diambil dari vault; bila belum ada atau ditolak, muncul form
  kredensial manual (opsi *simpan ke vault* hanya berlaku setelah login terbukti berhasil).
  **Shift+klik** langsung membuka form manual.
- Fitur: jelajah (dobel-klik, breadcrumb, ketik path), folder/berkas baru, ganti nama, chmod (satu atau banyak),
  hapus (folder rekursif; tautan simbolik dihapus sebagai tautan, isi targetnya tidak disentuh), unggah (tombol atau
  seret & lepas, berkas saja), unduh (dialog simpan), dan **Edit di VS Code**.
- **Edit di VS Code**: berkas diunduh ke folder temp, dibuka dengan perintah `code` (harus ada di PATH), dan setiap
  disimpan diunggah balik otomatis (maks. 100 MB). Folder temp dihapus saat sesi ditutup atau aplikasi keluar.
- Pengaman: host key berubah ditolak sebelum password dikirim; hapus hanya menerima path absolut dan menolak `/`;
  sesi idle 20 menit ditutup otomatis; maksimal 10 sesi terbuka.

## Terminal SSH

- Tombol **⌨️ Terminal** di kartu/tabel membuka **Windows Terminal** (atau `cmd` bila tidak ada) dengan `ssh.exe`
  bawaan Windows (perlu fitur opsional *OpenSSH Client*). Butuh vault terbuka; bila terkunci, master password diminta dulu.
  Shift+klik membuka dialog kredensial manual. Tanpa password tersimpan, ssh meminta sendiri di terminal.
- **Login otomatis** lewat `SSH_ASKPASS`: ssh memanggil `askpass.cmd`, yang menjalankan `resources/askpass.js` dengan
  runtime Electron (`ELECTRON_RUN_AS_NODE`, jadi **tidak perlu Node.js terpasang**). Helper mengambil password dari proses
  aplikasi lewat **named pipe** acak: token sekali pakai, tiap jenis (password/passphrase) hanya sekali, kedaluwarsa 60 detik.
  Password **tidak pernah** ditulis ke disk, environment, atau command line. Berkas launcher `.cmd` sementara hanya memuat
  nama pipe + token, dan menghapus dirinya sendiri.
- Prompt lain (mis. konfirmasi yes/no host key) tidak dijawab otomatis. Host key baru diterima (`accept-new`), host key
  yang berubah ditolak oleh ssh. Catatan: ssh memakai `~/.ssh/known_hosts` sendiri, terpisah dari `known_hosts.json`
  yang dipakai tes koneksi dan SFTP.
- Salah password tidak diulang otomatis (satu kali per jenis), sehingga tidak menghabiskan percobaan login di server.

## Status migrasi

| Fase | Status |
|---|---|
| 0-1 Scaffold Electron + Vite + React + TS, IPC | selesai |
| 2 Layanan sinkron, pengaturan, cache terenkripsi | selesai |
| 3 UI lengkap (KPI, filter, kartu/tabel/statistik, tema, ekspor CSV, tautan, salin) | selesai |
| 4 Vault + tes koneksi | selesai |
| 5 File manager SFTP | selesai |
| 6 Terminal SSH (Windows Terminal + login otomatis) | selesai |
| 7 Packaging (installer NSIS + portable) | selesai |
