# Dashboard Akses Daerah & Server (Electron + React)

Aplikasi desktop Windows untuk memantau akses server/DB daerah per produk. Data diambil dari API
(`/api/listakses`), tampil read-only. Kredensial SSH/DB nantinya hanya disimpan di vault terenkripsi.

> Kode versi web lama (server Node + vanilla JS) dipindah ke `legacy/` sebagai acuan selama migrasi.
> Folder `data/` di root hanya sisa data lama (diabaikan git, tidak dipakai aplikasi baru).

## Menjalankan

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
  halaman & limit diatur di **Pengaturan**. Default: `http://vtax-sync-tool-v3.test/api/listakses`, HTTP Basic.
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

## Status migrasi

| Fase | Status |
|---|---|
| 0-1 Scaffold Electron + Vite + React + TS, IPC | selesai |
| 2 Layanan sinkron, pengaturan, cache terenkripsi | selesai |
| 3 UI lengkap (KPI, filter, kartu/tabel/statistik, tema, ekspor CSV, tautan, salin) | selesai |
| 4 Vault + tes koneksi | selesai |
| 5 File manager SFTP | selesai |
| 6 Terminal | belum |
| 7 Packaging (installer NSIS + portable) | belum |
