# Dashboard Akses Daerah & Server

Aplikasi desktop Windows (Electron + React) untuk melihat akses server/database daerah per produk, membuka terminal SSH
dan file manager SFTP, serta memantau task Redmine pribadi beserta SLA-nya.

## Instalasi

Persyaratan: Windows 10/11 x64. Tidak butuh Node.js. Untuk fitur Terminal butuh **OpenSSH Client** (fitur opsional Windows,
umumnya sudah ada). Windows Terminal opsional. "Edit di VS Code" butuh perintah `code` di PATH.

Unduh versi terbaru dari server pembaruan internal (jaringan kantor/VPN):

- **Installer (disarankan)**: `http://10.168.26.7/dashboard-daerah-update/DashboardAksesDaerah-<versi>-Setup.exe`.
  Dipasang per-pengguna tanpa hak administrator, bisa memilih folder, dan membuat shortcut. Versi ini **memperbarui diri sendiri**.
- **Portable**: `http://10.168.26.7/dashboard-daerah-update/DashboardAksesDaerah-<versi>-Portable.exe`.
  Satu berkas tanpa instalasi. Versi ini hanya memberi tahu bila ada versi baru; berkasnya diganti manual.

Versi terbaru yang ada di server tercantum di `http://10.168.26.7/dashboard-daerah-update/latest.yml` (baris `version:`).

Installer belum ditandatangani, jadi Windows SmartScreen dapat memperingatkan: pilih *More info* lalu *Run anyway*.
Data pengguna (pengaturan, vault, catatan, cache) ada di `%APPDATA%\Dashboard Akses Daerah\` dan tidak dihapus saat uninstall
maupun saat pembaruan.

### Pembaruan otomatis

- Aplikasi memeriksa server 15 detik setelah dibuka, lalu setiap 4 jam. Bisa juga diperiksa manual lewat item **Versi** di bagian
  bawah sidebar.
- Versi installer mengunduh pembaruan di latar belakang, lalu menampilkan banner **Mulai ulang & perbarui**. Bila diabaikan,
  pembaruan dipasang saat aplikasi ditutup.
- Versi Portable menampilkan banner **Unduh versi Portable**.
- Perangkat yang masih memakai versi **2.0.0 atau lebih lama** belum punya pemeriksa update: pasang installer terbaru sekali secara
  manual, setelah itu pembaruan berikutnya berjalan otomatis.

## Mode pengembangan

Persyaratan: Node.js >= 22.12 dan Git.

```bash
npm install
npm run dev          # menjalankan aplikasi dengan hot reload
npm run typecheck    # pemeriksaan TypeScript (main + renderer)
npm test             # unit test (vitest)
```

Catatan:

- Di mode pengembangan pemeriksa update **nonaktif** (hanya aktif di aplikasi hasil build). Item Versi di sidebar tampil sebagai
  `Versi x.y.z (dev)`, dan bila diklik hanya menampilkan pesan bahwa pemeriksaan pembaruan berjalan di aplikasi hasil instalasi.
- Bila `npm run dev` atau `npm test` gagal dengan Electron berjalan sebagai Node biasa, hapus variabel lingkungan
  `ELECTRON_RUN_AS_NODE` di terminal tersebut (`Remove-Item Env:ELECTRON_RUN_AS_NODE` di PowerShell).
- `npm run dist:dir` membangun aplikasi tanpa installer ke `release/win-unpacked/` untuk mencoba hasil build dengan cepat.

## Mode release

Rilis = membangun installer lalu mengunggahnya ke server pembaruan. Aplikasi di perangkat lain otomatis mendeteksinya.

| Item | Nilai |
| --- | --- |
| Alamat yang dibaca aplikasi | `http://10.168.26.7/dashboard-daerah-update/` (`publish.url` di `electron-builder.yml`) |
| Folder di server | `/var/www/updates/dashboard-daerah` |
| SSH | `root@10.168.26.7`, port `11184`, login dengan SSH key |
| Catatan rilis | `http://10.168.26.7/dashboard-daerah-update/changelog.html` (per versi: `#v2.1.12`), dibuat dari `CHANGELOG.md` |

### Persiapan (sekali per komputer)

1. Pastikan OpenSSH Client tersedia: `ssh -V`.
2. Public key Anda sudah terdaftar di `~/.ssh/authorized_keys` server. Uji dengan:
   ```powershell
   ssh -p 11184 -i $HOME\.ssh\<nama_key> root@10.168.26.7 "echo ok"
   ```
3. Bila key bukan key bawaan (`id_ed25519`/`id_rsa`), arahkan skrip ke key tersebut dengan salah satu cara:
   - setiap kali rilis: `$env:RELEASE_KEY = "$HOME\.ssh\<nama_key>"`, atau
   - permanen, tambahkan ke `~/.ssh/config`:
     ```
     Host 10.168.26.7
       Port 11184
       User root
       IdentityFile ~/.ssh/<nama_key>
       IdentitiesOnly yes
     ```

### Ringkas (salin ke PowerShell)

```powershell
cd "C:\Damelan\PT. VSI\MBA\dashboard-daerah"

# 1. Naikkan versi (patch: 2.1.1 -> 2.1.2; atau minor / major)
npm version patch --no-git-tag-version

# 1b. Tulis perubahan versi ini di bagian teratas CHANGELOG.md:  ## 2.1.2 · <tanggal>  lalu butir "- ..."

# 2. Arahkan ke SSH key (perlu di setiap terminal baru; lewati bila sudah diatur di ~/.ssh/config)
$env:RELEASE_KEY = "$HOME\.ssh\<nama_key>"

# 3. Bangun installer dan unggah ke server
npm run release

# 4. Commit dan push versi baru
git commit -am "Versi 2.1.2"
git push
```

- Rilis berhasil bila keluaran diakhiri `[release] SELESAI: versi … tersedia`. Bisa juga dicek dengan membuka
  `http://10.168.26.7/dashboard-daerah-update/latest.yml`.
- Lupa langkah 1b? `npm run release` langsung berhenti (sebelum build) karena versi ini belum punya catatan di `CHANGELOG.md`.
- Lupa langkah 1? Skrip menolak mengunggah karena versinya tidak lebih baru dari server, jadi tidak ada yang rusak.
- Build sudah jadi tetapi unggahan gagal (misalnya jaringan putus)? Jalankan `npm run release:upload` tanpa build ulang.

### Langkah rilis (rinci)

1. Pastikan semua perubahan sudah lolos `npm run typecheck` dan `npm test`, lalu di-commit.
2. **Naikkan versi** di `package.json`, misalnya `2.1.0` → `2.1.1`. Tanpa ini aplikasi lain tidak akan memperbarui, dan
   skrip rilis akan menolak mengunggah.
   ```bash
   npm version patch --no-git-tag-version   # atau minor / major
   ```
3. **Tulis catatan rilis** di bagian teratas `CHANGELOG.md`: judul `## <versi> · <tanggal>` lalu daftar perubahan (`- ...`,
   boleh **tebal** dan `kode`). Catatan ini tampil di `changelog.html` dan dibuka dari tombol "Lihat perubahan" di banner
   pembaruan aplikasi.
4. Bangun dan unggah sekaligus:
   ```powershell
   $env:RELEASE_KEY = "$HOME\.ssh\<nama_key>"   # bila perlu (lihat Persiapan)
   npm run release
   ```
   Perintah ini memeriksa catatan rilis versi ini di `CHANGELOG.md`, menjalankan `npm run dist` (hasil di `release/`), lalu
   `scripts/release.cjs` yang:
   - membuat `release/changelog.html` dari `CHANGELOG.md`;
   - memeriksa berkas di `release/` lengkap dan `latest.yml` sesuai versi `package.json`;
   - memeriksa versi di server lebih lama dari versi lokal;
   - mengunggah `Setup.exe`, `.blockmap`, `Portable.exe`, dan `changelog.html` lebih dulu, lalu **`latest.yml` paling akhir**, agar perangkat lain
     tidak melihat versi baru sebelum installernya lengkap;
   - memastikan lewat HTTP bahwa server sudah menyajikan versi dan ukuran installer yang benar.
5. Commit perubahan versi dan push, misalnya `git commit -am "Versi 2.1.1"`.
6. Periksa hasilnya: buka `http://10.168.26.7/dashboard-daerah-update/latest.yml`, lalu klik item **Versi** di sidebar pada
   aplikasi yang terpasang.

Bila installer sudah dibangun dan hanya perlu diunggah ulang, jalankan `npm run release:upload`. Tambahkan `-- --force` untuk
tetap mengunggah walau versi di server sama atau lebih baru (misalnya mengganti berkas yang rusak).

Variabel lingkungan opsional untuk skrip rilis: `RELEASE_SSH` (bawaan `root@10.168.26.7`), `RELEASE_PORT` (`11184`),
`RELEASE_DIR` (`/var/www/updates/dashboard-daerah`), `RELEASE_KEY` (berkas private key).

### Perawatan server

- Berkas versi lama tidak dihapus otomatis. Hapus manual di `/var/www/updates/dashboard-daerah`, tetapi jangan hapus berkas
  versi yang tercantum di `latest.yml`, dan jangan hapus `changelog.html`.
- Konfigurasi Apache ada di `/etc/httpd/conf.d/dashboard-daerah-update.conf` (Alias `/dashboard-daerah-update/`). Setelah
  mengubahnya, jalankan `systemctl reload httpd`.
- Membatalkan rilis yang bermasalah: unggah ulang `latest.yml` versi sebelumnya. Perangkat yang sudah terlanjur memperbarui tetap
  di versi baru sampai ada versi yang lebih tinggi, jadi perbaikan sebaiknya dirilis sebagai versi berikutnya.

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

**File manager SFTP** dua panel seperti WinSCP (kiri folder lokal, kanan server): transfer berkas dan folder dua arah dengan seret antarpanel (juga dari Explorer ke panel server), dengan antrean progres di bawah; pintasan F2 ganti nama, F7 folder baru, Delete hapus (lokal ke Recycle Bin), Backspace naik folder, Tab pindah panel; buat/ganti nama/hapus, ubah izin, dan edit berkas di VS Code dengan simpan otomatis (tetap tersimpan ke server walau file manager ditutup, sampai aplikasi ditutup; berkas sementara ditaruh di folder temp `dashboard-daerah-edit/<nama server>/<path di server>`).

**Terminal SSH**: membuka Windows Terminal dengan login otomatis dari vault (password tidak ditulis ke disk).
Server lama yang hanya menawarkan host key ssh-rsa/ssh-dss tetap didukung.

**Task Redmine**
- Menampilkan task yang ditugaskan ke Anda, dikelompokkan (Tugas saya, Menunggu, Selesai), dengan pencarian dan filter tanggal. Task tim (termasuk grup Anda)
  tampil di tab Pantau tim bila timnya dipilih di Pengaturan → Task → Pantau tim.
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

**Catatan**: catatan pribadi dengan editor Textile (tampilan berdampingan), sematkan, arsip, pencarian, dan salin ke beberapa
format (teks biasa, Markdown, WhatsApp, Textile, HTML). Tersimpan terenkripsi di komputer ini.

## Keamanan singkat

Credential API dan API key Redmine disimpan terenkripsi (DPAPI), request dibuat di proses utama saja, host key SSH
yang berubah ditolak sebelum password dikirim, dan renderer tidak punya akses jaringan.
