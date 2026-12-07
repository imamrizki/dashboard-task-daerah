// Mengunggah hasil `npm run dist` ke server pembaruan (dipanggil oleh `npm run release`).
// Urutan: Setup.exe + .blockmap + Portable.exe + changelog.html dulu, latest.yml PALING AKHIR, agar aplikasi di perangkat lain
// tidak melihat versi baru sebelum installernya lengkap di server.
// changelog.html dibuat dari CHANGELOG.md (scripts/changelog.cjs); rilis ditolak bila versi ini belum punya catatan.
//
// Pengaturan lewat variabel lingkungan (opsional):
//   RELEASE_SSH   tujuan SSH            (bawaan: root@10.168.26.7)
//   RELEASE_PORT  port SSH              (bawaan: 11184)
//   RELEASE_DIR   folder di server      (bawaan: /var/www/updates/dashboard-daerah)
//   RELEASE_KEY   berkas private key SSH (bawaan: key standar / ~/.ssh/config)
// Flag: --force  tetap unggah walau versi di server sama/lebih baru.
const { spawnSync } = require('node:child_process')
const { existsSync, readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')

const ROOT = join(__dirname, '..')
const SSH = process.env.RELEASE_SSH || 'root@10.168.26.7'
const PORT = process.env.RELEASE_PORT || '11184'
const DIR = (process.env.RELEASE_DIR || '/var/www/updates/dashboard-daerah').replace(/\/+$/, '')
const KEY = process.env.RELEASE_KEY ? process.env.RELEASE_KEY.replace(/^~(?=[\\/])/, require('node:os').homedir()) : ''
const force = process.argv.includes('--force')

// Alamat web yang dibaca aplikasi; diambil dari electron-builder.yml agar tidak ada dua sumber.
const builderYml = readFileSync(join(ROOT, 'electron-builder.yml'), 'utf8')
const URL_BASE = (/^\s*url:\s*(\S+)\s*$/m.exec(builderYml.slice(builderYml.indexOf('publish:'))) || [])[1]
if (!URL_BASE) fail('publish.url tidak ditemukan di electron-builder.yml')
const url = (name) => URL_BASE.replace(/\/?$/, '/') + name

const version = require(join(ROOT, 'package.json')).version
const files = {
  setup: `DashboardAksesDaerah-${version}-Setup.exe`,
  blockmap: `DashboardAksesDaerah-${version}-Setup.exe.blockmap`,
  portable: `DashboardAksesDaerah-${version}-Portable.exe`,
  changelog: 'changelog.html',
  latest: 'latest.yml'
}

function fail(msg) {
  console.error(`\n[release] GAGAL: ${msg}\n`)
  process.exit(1)
}

// Bandingkan versi x.y.z (tanpa pra-rilis).
function cmp(a, b) {
  const pa = String(a).split('.').map(Number)
  const pb = String(b).split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0)
  return 0
}

function scp(names) {
  const keyArgs = KEY ? ['-i', KEY, '-o', 'IdentitiesOnly=yes'] : []
  const args = ['-P', PORT, '-o', 'ConnectTimeout=15', ...keyArgs, ...names.map((n) => join(ROOT, 'release', n)), `${SSH}:${DIR}/`]
  console.log(`[release] scp ${names.join(', ')} -> ${SSH}:${DIR}/`)
  const r = spawnSync('scp', args, { stdio: 'inherit' })
  if (r.error) fail(`scp tidak bisa dijalankan (${r.error.message}). Pastikan OpenSSH Client terpasang di Windows.`)
  if (r.status !== 0) fail(`scp keluar dengan kode ${r.status}.`)
}

async function remoteVersion() {
  try {
    const res = await fetch(url(files.latest), { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return (/^version:\s*(\S+)/m.exec(await res.text()) || [])[1] || null
  } catch (e) {
    fail(`server pembaruan ${URL_BASE} tidak bisa dibuka (${e.message}).`)
  }
}

async function main() {
  // 0. Catatan rilis versi ini wajib ada; buat release/changelog.html.
  const cl = spawnSync(process.execPath, [join(__dirname, 'changelog.cjs')], { stdio: 'inherit' })
  if (cl.status !== 0) process.exit(1)

  // 1. Berkas lokal lengkap dan latest.yml cocok dengan versi package.json.
  for (const n of Object.values(files)) if (!existsSync(join(ROOT, 'release', n))) fail(`release/${n} tidak ada. Jalankan "npm run dist" dulu.`)
  const localYml = readFileSync(join(ROOT, 'release', files.latest), 'utf8')
  const ymlVersion = (/^version:\s*(\S+)/m.exec(localYml) || [])[1]
  if (ymlVersion !== version) fail(`release/latest.yml berisi versi ${ymlVersion}, padahal package.json ${version}. Jalankan ulang "npm run dist".`)

  // 2. Versi harus lebih baru dari yang ada di server (lupa menaikkan versi = perangkat lain tidak akan memperbarui).
  const remote = await remoteVersion()
  console.log(`[release] versi lokal ${version}, versi di server ${remote ?? '(belum ada)'}`)
  if (remote && cmp(version, remote) <= 0 && !force)
    fail(`versi ${version} tidak lebih baru dari versi di server (${remote}). Naikkan "version" di package.json, lalu "npm run dist" lagi. (--force untuk tetap mengunggah)`)

  // 3. Unggah: installer dulu, latest.yml terakhir.
  scp([files.setup, files.blockmap, files.portable, files.changelog])
  scp([files.latest])

  // 4. Pastikan server menyajikan berkas yang benar.
  const after = await remoteVersion()
  if (after !== version) fail(`setelah unggah, latest.yml di server masih versi ${after}.`)
  const head = await fetch(url(files.setup), { method: 'HEAD', signal: AbortSignal.timeout(10_000) })
  const size = statSync(join(ROOT, 'release', files.setup)).size
  if (!head.ok || Number(head.headers.get('content-length')) !== size)
    fail(`${files.setup} di server tidak cocok (HTTP ${head.status}, ukuran ${head.headers.get('content-length')} vs ${size}).`)

  const notes = await fetch(url(files.changelog), { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
  if (!notes.ok || !(await notes.text()).includes(`id="v${version}"`)) fail(`${files.changelog} di server belum memuat catatan versi ${version} (HTTP ${notes.status}).`)

  console.log(`\n[release] SELESAI: versi ${version} tersedia di ${URL_BASE}`)
  console.log(`[release] Catatan rilis: ${url(files.changelog)}#v${version}`)
  console.log('[release] Aplikasi di perangkat lain akan mendeteksinya dalam 15 detik setelah dibuka, atau maksimal 4 jam bila sedang berjalan.')
  console.log('[release] Berkas versi lama di server tidak dihapus otomatis; hapus manual bila perlu.\n')
}

main()
