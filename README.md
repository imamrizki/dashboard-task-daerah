# Dashboard Akses Daerah & Server

Aplikasi desktop Windows (Electron + React) untuk melihat akses server/database daerah per produk, membuka terminal SSH
dan file manager SFTP, serta memantau task Redmine pribadi beserta SLA-nya.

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
- Kartu Poin mengikuti filter tanggal (task Bug Fix tidak dihitung).

**Monitoring SLA** (mengikuti *Pedoman SLA Tim Produksi V-TAX 2026*)
- Kolom SLA di tabel task: sisa waktu atau lewat berapa lama untuk tahapan yang sedang berjalan, dihitung dalam jam kerja
  (hari kerja, jam kerja, istirahat, dan hari libur bisa diatur).
- Tahapan per tracker (Support, Bug Fix, Enhancement/Development), siklus Test-Failed, dan status jeda (Pending, Feedback, FAT, …)
  yang menghentikan hitungan.
- Batas In Progress diambil dari **Estimasi waktu** (developer) atau **Estimasi Waktu Pengerjaan** (support), dengan cadangan
  kategori Poin atau 15 menit bila kosong.
- Setiap tahapan punya penanggung jawab (Developer, Tester/QA, Deployment, Support). Kartu dan notifikasi hanya menghitung
  pelanggaran pada peran Anda, sedangkan pelanggaran tim lain ditampilkan terpisah.
- Assign Time dihitung saat task berpindah dari grup tim ke orang, bukan saat masuk antrean grup.
- Opsi "kerjakan satu per satu": waktu Assigned → In Progress tidak dihitung selama Anda masih punya task lain yang In Progress
  (aturan tambahan di luar pedoman, bisa dimatikan).
- Panel SLA di detail task menampilkan tiap tahapan beserta mulai, selesai, siapa yang memindahkan status, durasi, batas, dan status lewat/tercapai.
- Notifikasi desktop saat tahapan peran Anda hampir habis dan saat lewat batas.
- Aturan diatur di Pengaturan → Task → Aturan SLA.

**Laporan SLA per Daerah** (tombol *Laporan SLA* di tab Task)
- Mengambil semua ticket proyek induk (bawaan `v-tax-implementation`) beserta subproject-nya pada rentang Created Date,
  untuk semua ticket atau task Anda saja.
- Menampilkan ringkasan per daerah dan tracker: jumlah ticket, pelanggaran, ticket yang lewat SLA, dan Test Failed.
  Juga ada grafik batas SLA dibanding rata-rata waktu aktual per tahapan.
- Ekspor Excel sesuai bagian 5 pedoman:
  - sheet *Ringkasan* dengan grafik batang;
  - satu sheet per daerah, dikelompokkan per tracker, berisi blok Status 1–8, Jumlah Test Failed, Total Waktu, dan Total Pengerjaan.
- Riwayat ticket disimpan di cache terenkripsi, sehingga penyusunan ulang lebih cepat. Batas satu laporan: 6.000 ticket dan rentang 1 tahun.

## Keamanan singkat

Credential API dan API key Redmine disimpan terenkripsi (DPAPI), request dibuat di proses utama saja, host key SSH
yang berubah ditolak sebelum password dikirim, dan renderer tidak punya akses jaringan.
