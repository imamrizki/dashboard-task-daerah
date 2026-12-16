# Catatan Rilis Dashboard Akses Daerah

Setiap rilis wajib menambahkan bagian `## <versi> · <tanggal>` di atas bagian sebelumnya. `npm run release` menolak berjalan
bila versi di `package.json` belum punya bagian di berkas ini, lalu mengunggah versi HTML-nya ke
`http://10.168.26.7/dashboard-daerah-update/changelog.html`.

## 2.1.31 · 2026-12-16

- **Deskripsi task tampil utuh**: di detail task, tinggi kotak Deskripsi kini mengikuti panjang isinya, tanpa gulir di
  dalam kotak. Deskripsi panjang cukup digulir bersama modal.

## 2.1.30 · 2026-12-14

- **Pilih anggota tim di Pantau tim**: setiap tim terpilih punya daftar **Anggota** (tombol **Muat anggota**). Centang
  orang tertentu agar task terbuka yang ditugaskan ke mereka ikut tampil di tab Pantau tim, tanpa harus menyertakan
  semua anggota tim. Bila akun bukan admin Redmine, daftar anggota diambil dari orang yang memegang task terbuka tim itu.

## 2.1.29 · 2026-12-14

- **Pantau tim** (Pengaturan → Task → Pantau tim): pilih tim seperti "Team PBB BPHTB", "Team Add Ons" atau
  "Team PDL Retribusi" untuk memantau task yang ditugaskan ke tim tersebut di tab baru **Pantau tim** pada menu Tugas.
  Bisa juga ikut memantau task yang ditugaskan ke anggota tim. Grup yang Anda ikuti diberi tanda **grup saya** dan
  tampil paling depan di daftar pilihan.
- Tab **Antrean tim** dihapus: task grup kini hanya tampil di Pantau tim bila grupnya dipilih. Notifikasi "Task baru
  masuk ke tim yang dipantau" (desktop dan Telegram) menyebut nama timnya. Tautan di Beranda membuka tab Pantau tim.
- **Pengaturan Task dirapikan** menjadi kartu per bagian; uji koneksi ada di kartu Koneksi, peran dan hari kerja berupa pil.
- File manager: teks petunjuk seret/salin selalu tampil di baris sendiri di bawah toolbar.

## 2.1.28 · 2026-12-11

- **Tombol tautan daerah di semua tracker**: tombol Publik, Tagihan, Staging, Devel dan Repo di detail task kini juga
  muncul untuk Bug Fix dan tracker lain yang tidak mengisi Produk. Bila daerahnya punya beberapa produk, tautan
  ditampilkan per produk dengan label nama produknya.

## 2.1.27 · 2026-12-10

- **Perbaikan error saat "Mulai ulang & perbarui"**: dialog "A JavaScript error occurred in the main process
  (ENOTEMPTY)" tidak muncul lagi. Folder temp "Edit di VS Code" yang masih terkunci Windows kini tidak menggagalkan
  proses keluar aplikasi. Dialog mungkin masih muncul sekali saat memperbarui dari versi lama; tekan OK saja.

## 2.1.26 · 2026-12-10

- **Buka terminal dari file manager**: tombol **Terminal** di header file manager membuka terminal SSH langsung di folder
  server yang sedang dibuka. Klik kanan juga menyediakan **Buka terminal di sini** (ruang kosong) dan **Buka terminal di
  folder ini** (pada folder).
- Login otomatis memakai kredensial di vault. Folder dengan nama berkarakter khusus dibuka di folder home demi keamanan.

## 2.1.25 · 2026-12-09

- **Notifikasi Telegram ke chat pribadi** (Pengaturan → Telegram). Pembaruan task Redmine (task baru, perubahan status,
  komentar, jatuh tempo, jadwal deploy, SLA, antrean tim) dikirim lewat bot Telegram milik sendiri, lengkap dengan
  tautan ke task. Jenis yang dikirim dicentang terpisah dari notifikasi desktop; lebih dari 3 pembaruan sekaligus
  digabung menjadi satu pesan.
- Penyiapan dipandu di panel: buat bot lewat @BotFather, tempel token, tekan Start di bot, **Deteksi chat ID**, lalu
  **Kirim pesan uji**. Token bot disimpan terenkripsi.
- Opsi "kirim hanya bila komputer tidak dipakai minimal N menit": di depan komputer cukup notifikasi desktop, Telegram
  dipakai saat menjauh. Pesan hanya terkirim selama aplikasi berjalan (aktifkan "Tetap berjalan di tray").

## 2.1.24 · 2026-12-09

- **Perbaikan kunci catatan**: mengunci catatan saat vault masih tertutup (diminta master password dulu) kini benar-benar
  tersimpan. Sebelumnya status terkunci tertimpa saat daftar catatan dimuat ulang setelah vault dibuka, sehingga isi
  catatan tetap terlihat walau vault terkunci. Catatan yang sebelumnya gagal dikunci perlu dikunci ulang.
- Dialog master password di menu Catatan kini menjelaskan tujuannya (mengunci, membuka kunci, atau membuka catatan
  terkunci), bukan "membuka kredensial SSH".

## 2.1.23 · 2026-12-09

- **Kolom path file manager kini berupa breadcrumb**: arahkan kursor ke nama folder lalu klik untuk langsung membukanya,
  tanpa perlu menahan Ctrl. Klik ruang kosong di kolom path untuk mengetik path secara manual (Enter buka, Esc batal).
- **Menu klik kanan di file manager**. Di berkas/folder: Buka (atau Edit di VS Code untuk berkas server), Unggah ke
  server / Unduh ke folder lokal, Salin, Potong, Tempel, Ganti nama, chmod dan Owner (server), Salin path, dan Hapus.
  Di ruang kosong: Folder baru, Berkas baru (server), Tempel, Muat ulang, dan Salin path folder ini.

## 2.1.22 · 2026-12-09

- **Ctrl+klik di kolom path file manager** langsung membuka folder yang diklik: path dipotong sampai folder itu
  (mis. Ctrl+klik "PATDA-V1" pada `/DATA/.../PATDA-V1/reklame/lapor` membuka `/DATA/.../PATDA-V1`). Berlaku di panel
  lokal dan server; saat Ctrl ditahan, kursor berubah menjadi tangan sebagai penanda.

## 2.1.21 · 2026-12-09

- **Seret ke folder di file manager:** berkas/folder bisa diseret ke baris folder di panel yang sama untuk memindahkannya
  ke folder itu (baris `..` = ke folder induk), di panel lokal maupun server. Melepas di baris folder panel seberang
  langsung mengunggah/mengunduh ke dalam folder itu. Folder tujuan disorot saat diseret di atasnya.
- **Salin, Potong, Tempel di file manager** (Ctrl+C, Ctrl+X, Ctrl+V, juga tombol di toolbar). Di panel yang sama: salin
  menggandakan (di folder yang sama menjadi "nama (salinan)"), potong memindahkan. Antarpanel: salin = unggah/unduh,
  potong = transfer lalu sumbernya dihapus (lokal ke Recycle Bin) bila semua berhasil. Item yang dipotong tampil redup.
  Salin di server memakai `cp -a` lewat SSH.

## 2.1.20 · 2026-12-08

- **File manager server dibuka di jendela tersendiri**, seperti aplikasi baru, sehingga beberapa server bisa dibuka
  bersamaan (server yang sama pun bisa dibuka dua kali untuk dua folder). Judul jendela berisi nama daerah. Menutup
  jendela otomatis memutus koneksi ke server; jendela tetap terbuka walau dashboard utama ditutup.
- **Kunci catatan dengan master password vault:** tombol gembok di menu Catatan mengunci catatan tertentu. Isi catatan
  terkunci hanya bisa dilihat, disalin, diubah, dan dihapus setelah vault dibuka; judulnya tetap tampil di daftar dengan
  ikon gembok. Saat vault terkunci lagi (manual atau otomatis), isinya kembali tersembunyi.
- **Cari teks di editor catatan:** Ctrl+F (atau tombol kaca pembesar) di editor membuka bilah Cari. Semua kemunculan
  disorot di tab Edit, Pratinjau, dan Berdampingan; Enter/Shift+Enter untuk berikutnya/sebelumnya, Esc untuk menutup.
  Ctrl+F di luar editor tetap mencari di daftar catatan.
- **Tombol Tutup di tampilan gambar kini terbaca** (sebelumnya tampil sebagai kotak putih kosong); tampilan gambar dari
  riwayat dan deskripsi task juga bisa ditutup dengan Esc.

## 2.1.19 · 2026-12-08

- **Istilah "ticket" diganti "task" di semua halaman**, termasuk Laporan SLA, Laporan Poin, ekspor Excel kedua laporan,
  dan pesan galat, agar seragam dengan menu lain.

## 2.1.18 · 2026-12-08

- **Nomor task bisa diklik di semua menu** (Dashboard, Tugas, Rincian Poin, Laporan SLA/Poin, related issue) untuk
  membuka modal task. Rujukan `#12345` di catatan dan deskripsi juga selalu bisa diklik, termasuk di Pratinjau form Edit.
- **Gambar di riwayat task tidak lagi ditampilkan langsung:** cukup info berkas (nama dan ukuran); klik untuk melihat
  gambarnya dalam tampilan besar. Riwayat jadi lebih ringkas dan cepat dibuka. Deskripsi task tetap menampilkan gambar.
- **Tabel laporan bergaris penuh (bordered)** di Laporan SLA dan Laporan Poin agar lebih rapi dibaca.
- **Header modal task dirapikan:** judul dan tombol Edit/Server/Buka Redmine/Tutup sejajar dalam satu baris; nama daerah
  dan tombol tautan daerah di bawahnya.

## 2.1.17 · 2026-12-08

- **Menu Laporan kini punya dua laporan terpisah: Laporan SLA dan Laporan Poin**, masing-masing dengan form, hasil, dan
  ekspor Excel sendiri. Laporan Poin menjumlahkan Poin ticket per orang dan per daerah pada rentang Start date (atau
  Created Date): total, selesai (Deployed/Closed), berjalan, ticket Poin kosong, dan Rejected (poinnya tidak dihitung).
  Bug Fix tidak berpoin. Ekspor Excel berisi sheet Per Orang, Per Daerah, dan Detail. Pintasan Laporan Poin juga ada di
  Beranda.
- **Tempel dan seret gambar ke catatan task:** di form Edit task, gambar bisa ditempel (Ctrl+V), diseret, atau dipilih
  lewat tombol gambar di toolbar editor catatan/deskripsi. Teks `!nama.png!` disisipkan otomatis dan gambar tampil di
  Pratinjau; berkas diunggah ke Redmine saat Simpan. Berkas non-gambar disisipkan sebagai `attachment:nama`.
- **Tombol tautan daerah di modal task:** Publik, Tagihan, Staging, Devel, dan Repo tampil di bawah nama daerah, sekali
  klik langsung terbuka di browser. Tombol Server juga muncul untuk task yang dibuka dari related issue.

## 2.1.16 · 2026-12-08

- **Filter menu Server** dirapikan seperti menu Tugas: berada di atas kartu ringkasan dan menempel di bawah header saat
  halaman digulir. Pil produk kini satu baris yang bisa digeser (roda mouse), jumlah hasil di ujung kanan.
- **File manager:** tombol Unggah/Unduh dan F5 dihapus; transfer cukup dengan seret berkas/folder ke panel seberang (petunjuk
  di toolbar).
- Penanda seret-lepas diperbaiki: bingkai putus-putus tidak lagi tertinggal saat seret dibatalkan, panel asal tidak ikut
  menyala, dan panel tujuan menampilkan label "Lepas untuk mengunggah/mengunduh ke …".

## 2.1.15 · 2026-12-08

- **File manager dua panel seperti WinSCP:** kiri folder lokal, kanan folder server, dengan antrean transfer di bawah.
- Transfer **berkas dan folder (beserta isinya)** dua arah lewat tombol **Unggah →** / **← Unduh**, tombol F5, atau seret
  baris dari satu panel ke panel lain (juga seret berkas dari Explorer ke panel server). Konfirmasi bila nama sudah ada di
  tujuan; transfer berjalan di belakang dan panel tujuan dimuat ulang saat selesai.
- Panel lokal: pilihan drive, naik folder, home, muat ulang, isian path, buat folder, ganti nama, buka berkas dengan
  aplikasi bawaan (berkas program/skrip ditolak), dan hapus ke **Recycle Bin**.
- Kolom bisa diurutkan, pilih dengan Ctrl/Shift+klik, status ukuran terpilih di bawah tiap panel, folder lokal terakhir
  diingat.
- Pintasan: Enter buka, Backspace naik, F5 transfer, F2 ganti nama, F7 folder baru, Delete/F8 hapus, Ctrl+A pilih semua,
  Ctrl+R muat ulang, Tab pindah panel.

## 2.1.14 · 2026-12-08

- **Related issues dan Subtasks** di detail task kini tampil sebagai kartu: tracker, nomor (dengan salin tautan), dan status
  di baris atas; judul maksimal 2 baris; relasi, daerah, dan due date di bawah. Garis kiri berwarna sesuai tracker, task
  Closed tampil pudar.
- Tombol "Buka di Redmine" menjadi **Buka Redmine**.

## 2.1.13 · 2026-12-08

- **Label tautan task:** URL task Redmine di deskripsi, riwayat, dan catatan kini tampil sesuai tracker-nya, mis.
  `BUGFIX#146190` atau `ENHANCE#146195`. Teks di Redmine tetap URL utuh.
- **Salin tautan task:** ikon tautan di sebelah setiap nomor task (judul detail task, tabel Tugas, daftar Dashboard, daftar
  kartu ringkasan, Poin, task terkait, panel SLA, dan Laporan SLA) untuk menyalin URL task ke clipboard.
- **SLA pribadi:** task yang belum pernah di-assign ke saya (mis. masih di grup/antrean tim) atau sudah dikembalikan ke
  grup/orang lain tidak lagi dihitung sebagai pelanggaran saya; ditampilkan sebagai milik tim lain. Laporan per daerah tetap
  mengikuti pedoman.
- **Laporan SLA:** rata-rata tahap Test-Passed → Deployed tidak lagi ikut turun karena task tanpa jadwal deploy; ringkasan
  menampilkan jumlah ticket Test-Passed yang belum dijadwalkan deploy; penjelasan aturan laporan diperjelas.

## 2.1.12 · 2026-12-07

- **Catatan rilis** setiap versi kini bisa dibuka lewat URL
  http://10.168.26.7/dashboard-daerah-update/changelog.html (langsung ke satu versi dengan `#v<versi>`).
- Banner pembaruan punya tombol **Lihat perubahan** saat versi baru sedang diunduh, siap dipasang, atau tersedia (Portable).
- Sesudah aplikasi diperbarui, sekali tampil banner "Diperbarui ke versi …" dengan tautan ke catatan rilisnya.

## 2.1.11 · 2026-12-07

- **SLA Test-Passed → Deployed** kini membaca Tanggal Deploy dan Jam Deploy. Selama jadwal deploy belum diisi, tahapan ini
  tidak dihitung dan berstatus "Belum dijadwalkan deploy", tidak langsung dihitung sejak Test-Passed.
- Task yang sudah Deployed tanpa jadwal deploy tidak dianggap melanggar di tahap ini.
- Penjelasan "Cara menghitung" di panel SLA menyebutkan aturan jadwal deploy.

## 2.1.10 · 2026-12-04

- **Panel SLA** di detail task kini satu kartu seperti kartu task di atasnya: ringkasan, rincian antre, tabel tahapan, dan
  "Cara menghitung" berada di dalam kartu yang sama.
- Warna tepi kiri kartu mengikuti status SLA: hijau tercapai/aman, kuning hampir habis, merah lewat, ungu antre/jeda/tim lain.

## 2.1.9 · 2026-12-04

- **File manager:** file yang sedang diedit di VS Code tetap tersimpan ke server walau modal file manager sudah ditutup.
  Folder sementaranya dinamai seperti path di file manager (nama server + path server).
- **Antrean SLA per prioritas:** task dengan prioritas sama menunggu task yang sedang In Progress; task berprioritas lebih
  rendah yang In Progress tidak menahan task berprioritas lebih tinggi.
- **Assigned → In Progress** di pemantauan pribadi dihitung sejak task di-assign ke saya. Laporan per daerah tetap mengikuti
  pedoman.
- **Panel SLA baru:** ringkasan pelanggaran saya/tim lain, rincian waktu antre, tabel tahapan dengan PIC, waktu, bilah durasi
  terhadap batas, dan status. Support/Bug Fix menampilkan perpindahan status sesudah tahap SLA (Testing, Test Passed) sebagai
  informasi.
- Tautan task Redmine di deskripsi/catatan dibuka di dalam aplikasi, bukan di browser.
- Modal file manager tidak lagi tampil di menu lain saat berpindah menu.

## 2.1.8 · 2026-12-04

- Kartu ringkasan di Dashboard dan Tugas (Tugas Saya, Lewat SLA, Jatuh tempo, Deploy) bisa diklik untuk membuka daftar task-nya.
- Urutan jam di filter Jadwal Deploy diperbaiki.

## 2.1.7 · 2026-12-03

- SLA: aturan kerjakan satu per satu berdasarkan prioritas, estimasi, dan riwayat task.
- Peringatan bila ada lebih dari satu task In Progress sekaligus.

## 2.1.6 · 2026-12-03

- File manager membuka folder terakhir per login server.

## 2.1.5 · 2026-12-03

- File manager sejajar dengan modal lain; info item terpilih tampil di kanan baris path.

## 2.1.4 · 2026-12-03

- Antrean transfer di file manager (unggah, unduh, buka untuk edit, simpan) dengan progres.

## 2.1.3 · 2026-12-03

- Modal pengaturan dan toast sejajar dengan area konten seperti modal task.

## 2.1.2 · 2026-12-03

- Banner pembaruan menempel di atas saat halaman digulir.

## 2.1.0 · 2026-12-01

- Pembaruan otomatis dari server internal: versi Setup memperbarui sendiri, versi Portable diberi tautan unduh.
- Item versi di sidebar untuk memeriksa pembaruan; toast tampil di atas modal.
