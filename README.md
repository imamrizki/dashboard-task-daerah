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

## Status migrasi

| Fase | Status |
|---|---|
| 0-1 Scaffold Electron + Vite + React + TS, IPC | selesai |
| 2 Layanan sinkron, pengaturan, cache terenkripsi | selesai |
| 3 UI lengkap (KPI, kartu, statistik, tema, ekspor CSV, tautan) | belum (UI sekarang minimal) |
| 4 Vault + tes koneksi | belum |
| 5 File manager SFTP | belum |
| 6 Terminal | belum |
| 7 Packaging (installer NSIS + portable) | belum |
