# Dashboard Akses Daerah & Server

Proyek dashboard visual berbasis web mandiri (HTML, CSS, JS) untuk mengelola dan memantau koneksi server SSH serta Database daerah berdasarkan kategori produk aplikasi.

## 📁 Struktur Direktori Proyek

```
dashboard-daerah/
├── index.html                           # Halaman utama dashboard (modular)
├── dashboard-standalone.html            # Versi mandiri 1 file (all-in-one, 100% offline)
├── README.md                            # Panduan penggunaan proyek
├── server.js / lib/                     # Backend lokal (SFTP, vault, terminal)
├── launcher.vbs / stop-server.vbs       # Peluncur & penghenti aplikasi Windows
├── install-shortcut.bat / .ps1          # Pemasang shortcut Desktop/Start Menu
├── manifest.webmanifest, icons/         # PWA & ikon aplikasi
│
├── css/
│   └── styles.css                       # Desain antarmuka, variabel warna & tema
│
├── js/
│   ├── data.js                          # Dataset bawaan terintegrasi
│   └── app.js                           # Logika pencarian, filter, kartu, tabel & ekspor
│
└── data/
    ├── list-daerah-per-produk.json      # Dataset terkelompok berdasarkan key produk
    ├── list-daerah-ringkas.json         # Dataset ringkas datar (flat array)
    ├── list-daerah.json                 # Dataset mentah asli
    └── list-daerah-per-produk.ncx       # File profil koneksi untuk Navicat
```

## 🚀 Cara Menjalankan Offline

Ada 2 opsi menjalankan secara langsung:

1. **Opsi 1 (Sangat Direkomendasikan untuk Offline Langsung):**
   - Klik dua kali file `dashboard-standalone.html` atau `index.html`.
   - Data langsung tampil secara instan tanpa hambatan security browser.

2. **Opsi 2 (Menggunakan Local Web Server):**
   - Jalankan terminal di folder ini:
     ```bash
     python -m http.server 8000
     ```
   - Buka `http://localhost:8000` di browser.

## 🖥️ Jalankan sebagai Aplikasi Windows (shortcut / PWA)

Agar tidak perlu mencari folder dan menjalankan `start.bat`:

1. Klik dua kali **`install-shortcut.bat`**. Ia memasang shortcut **Dashboard Akses Daerah** di Desktop dan Start Menu (klik kanan > *Pin ke taskbar* bila perlu), plus **Hentikan Dashboard Akses Daerah** di Start Menu. Jawab *Y* bila ingin server berjalan otomatis (tersembunyi) setiap login Windows.
2. Buka shortcut tersebut. Peluncur (`launcher.vbs`) memastikan server lokal berjalan di latar belakang tanpa jendela konsol (menjalankannya bila belum), lalu membuka dashboard sebagai jendela aplikasi Edge/Chrome tanpa address bar. Log server ada di `data/server.log`.
3. Untuk menghentikan server (sekaligus mengunci vault dan menutup semua sesi SFTP), pakai shortcut *Hentikan Dashboard Akses Daerah* atau `stop-server.vbs`. Menutup jendela aplikasi saja tidak menghentikan server.
4. Hapus shortcut dengan `uninstall-shortcut.bat`.

**PWA.** Halaman ini juga PWA (`manifest.webmanifest` + ikon). Di Edge: menu ⋯ > *Aplikasi* > *Instal situs ini sebagai aplikasi* saat membuka `http://localhost:8765`. Perlu diingat PWA hanyalah jendela: server lokal tetap harus berjalan. Karena itu gunakan opsi *autostart* di langkah 1, atau buka lewat shortcut di atas yang menyalakan server otomatis. Tidak ada service worker/cache offline sengaja, karena token API diterbitkan ulang setiap server dimulai.

**Keamanan autostart.** Server hanya mendengarkan `127.0.0.1`, dan vault selalu terkunci saat server baru berjalan, jadi tidak ada kredensial yang terbuka sampai Anda memasukkan master password.

## 🔌 Remote: SFTP File Manager & Terminal SSH

Fitur ini butuh backend lokal kecil (Node.js 18+).

1. Klik dua kali `start.bat` (pertama kali otomatis `npm install`), atau jalankan `node server.js`.
2. Buka `http://localhost:8765` (server hanya mendengarkan `127.0.0.1`).
3. Di kartu/tabel server, klik **📁** (file manager SFTP) atau **⌨️** (buka terminal SSH lokal).

**Vault (password manager).** Kredensial disimpan terenkripsi (scrypt + AES-256-GCM) di `data/vault.enc`, dibuka dengan master password lewat tombol 🔐 Vault di header. Master password tidak bisa dipulihkan. Kredensial disimpan **per host (`ip:port`)**, jadi satu login berlaku untuk semua produk/daerah di server yang sama (245 entri daftar = 114 server unik).

Tombol 🔐 membuka manajer vault:
- Daftar semua server unik dengan status kredensial; filter berdasarkan pencarian, jenis server, produk, dan status (sudah/belum ada).
- **Isi massal:** centang server (atau "pilih semua yang tampil"), isi username/password/key, klik *Terapkan*. Kolom kosong tidak mengubah nilai lama.
- **🧪 Test koneksi:** uji login nyata ke server terpilih (atau semua yang tampil jika tidak ada yang dipilih) dengan kredensial tersimpan. Satu percobaan per server, tanpa membuka SFTP/shell, diproses 8 server sekaligus dan bisa dihentikan. Hasil per baris: ✔ Berhasil / ✘ Login gagal / ⚠ Tidak terjangkau / ⚠ Host key berubah. Hasilnya juga menandai kartu (hijau *Terverifikasi*, merah *Kredensial salah*) dan bisa difilter. Hasil hanya disimpan di memori halaman dan dihapus saat kredensial diubah. Perhatian: password salah tercatat sebagai login gagal di server, jadi hindari menjalankannya berulang pada kredensial yang sudah diketahui salah.
- Edit/hapus per server, tampilkan password (👁), **impor CSV** (`host[:port],username,password[,path_key]`; host tanpa port berlaku untuk semua port IP tersebut), ubah master password, kunci vault.

**Kartu server.** Kartu menampilkan hanya yang penting: nama daerah, area/versi/jenis server, host SSH, dan tombol **📁 File** / **⌨️ Terminal**. Kontak, DB, URL, dan catatan akses ada di lipatan *Detail*. Setelah vault dibuka, server yang sudah punya kredensial ditandai hijau (**✔ Siap konek**), dan ada filter *Semua Kredensial*. Titik di samping host menunjukkan keterjangkauan port SSH setelah klik **📡 Cek koneksi** (hanya tes TCP, tanpa login, jadi aman dari lockout).

**Vault wajib terbuka.** File Manager dan Terminal hanya bisa dibuka setelah vault dibuka: klik 📁/⌨️ saat terkunci akan meminta master password lebih dulu, dan aturan ini juga dipaksa di server (kredensial yang diketik manual pun ditolak bila vault terkunci). Vault **terkunci otomatis setelah 5 menit tanpa aktivitas** (ubah dengan variabel lingkungan `VAULT_IDLE_MIN`, mis. `set VAULT_IDLE_MIN=2` sebelum `node server.js`). Hitung mundur tampil di bar status, dan tombol 🔒 Kunci mengunci seketika. Sesi SFTP yang sudah terbuka tidak terputus saat vault terkunci.

**Memakai kredensial.** Setelah tersimpan dan vault terbuka, klik 📁 atau ⌨️ langsung konek tanpa dialog. Jika login gagal, dialog muncul dengan pesan errornya. **Shift+klik** memaksa dialog manual untuk mengisi/menyimpan kredensial satu server. Private key memakai format OpenSSH (bukan `.ppk`).

**File manager:** browse, upload (tombol atau drag & drop), download, buka file di VS Code (klik nama file atau ✏️; file diunduh ke folder temp dan setiap kali disimpan diunggah balik otomatis, maks 100 MB; butuh perintah `code` di PATH), file/folder baru, ganti nama, chmod, hapus (folder rekursif).

**Terminal:** membuka Windows Terminal (atau `cmd`) dengan `ssh -p PORT user@ip` dan **login otomatis** memakai kredensial dari vault (atau yang diketik di dialog). Mekanismenya `SSH_ASKPASS`: ssh memanggil `lib/askpass.cmd`, yang mengambil password sekali pakai dari server lokal lewat token acak berumur 60 detik. Password tidak ditulis ke disk, environment, atau command line. Host baru diterima otomatis (`StrictHostKeyChecking=accept-new`), tetapi host key yang berubah ditolak. Jika tidak ada password/passphrase tersimpan, ssh meminta password seperti biasa di terminal. Login dengan private key tanpa passphrase tidak butuh password sama sekali.

**Keamanan:** API dilindungi token acak per-proses dan pengecekan Host header; host key dicatat saat pertama konek (`data/known_hosts.json`) dan koneksi ditolak bila berubah. `list-daerah.json` sendiri masih berisi kredensial teks polos, jangan dibagikan.

## 🗄️ Import ke Navicat
Untuk mengimpor seluruh koneksi daerah ke aplikasi Navicat:
1. Buka Navicat / Navicat Premium.
2. Pilih menu **File** > **Import Connections...**
3. Arahkan ke file `data/list-daerah-per-produk.ncx`.
