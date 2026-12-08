import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startMockSftp, type MockSftp } from '../../test-utils/mockSftp.mjs'
import { AppError } from './errors'
import { SftpManager } from './sftp'
import type { KnownHostsStore } from './ssh'

let srv: MockSftp
let mgr: SftpManager
let tmp: string
let known: Record<string, string>
let launched: string[]
const store: KnownHostsStore = { load: () => ({ ...known }), save: (h) => (known = { ...h }) }

beforeEach(async () => {
  known = {}
  launched = []
  srv = await startMockSftp()
  tmp = mkdtempSync(join(tmpdir(), 'sftp-test-'))
  mgr = new SftpManager({ known: store, editDir: join(tmp, 'edit'), launchEditor: (p) => void launched.push(p), pollMs: 50 })
})
afterEach(async () => {
  mgr.closeAll()
  await srv.close()
  rmSync(tmp, { recursive: true, force: true })
})

const open = () => mgr.connect({ host: '127.0.0.1', port: srv.port, username: 'tim', password: 'pw-benar' }, 'tim@mock')
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p
  } catch (e) {
    return (e as AppError).code
  }
  return null
}
const until = async (fn: () => boolean, ms = 4000) => {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    if (fn()) return true
    await new Promise((r) => setTimeout(r, 40))
  }
  return false
}

describe('koneksi & list', () => {
  it('connect mengembalikan sid dan home; list: folder dulu, urut natural, mode oktal, tautan ke folder', async () => {
    srv.put('/home/tim/b.txt', 'hello', 0o600)
    srv.put('/home/tim/a10.txt', 'x')
    srv.put('/home/tim/a2.txt', 'x')
    srv.mkdirp('/home/tim/zdir')
    srv.link('/home/tim/lnk', '/home/tim/zdir')
    srv.link('/home/tim/rusak', '/tidak/ada')
    const s = await open()
    expect(s.home).toBe('/home/tim')
    const l = await mgr.list(s.sid, '.')
    expect(l.path).toBe('/home/tim')
    expect(l.entries.map((e) => e.name)).toEqual(['lnk', 'zdir', 'a2.txt', 'a10.txt', 'b.txt', 'rusak'])
    expect(l.entries.find((e) => e.name === 'lnk')).toMatchObject({ dir: true, link: true })
    expect(l.entries.find((e) => e.name === 'rusak')).toMatchObject({ dir: false, link: true })
    expect(l.entries.find((e) => e.name === 'b.txt')).toMatchObject({ mode: '0600', size: 5, dir: false })
  })

  it('login salah -> SSH_AUTH; sesi tidak ada -> NO_SESSION', async () => {
    expect(await codeOf(mgr.connect({ host: '127.0.0.1', port: srv.port, username: 'tim', password: 'salah' }, 'x'))).toBe('SSH_AUTH')
    expect(await codeOf(mgr.list('tidak-ada', '/'))).toBe('NO_SESSION')
    expect(mgr.count()).toBe(0)
  })

  it('disconnect menutup sesi', async () => {
    const s = await open()
    mgr.disconnect(s.sid)
    expect(mgr.count()).toBe(0)
    expect(await codeOf(mgr.list(s.sid, '/'))).toBe('NO_SESSION')
  })
})

describe('operasi berkas', () => {
  it('mkdir, touch (tanpa menimpa), rename, chmod', async () => {
    const { sid } = await open()
    await mgr.mkdir(sid, '/home/tim/baru')
    expect(srv.exists('/home/tim/baru')).toBe(true)
    expect(await codeOf(mgr.mkdir(sid, '/home/tim/baru'))).toBe('SFTP')

    await mgr.touch(sid, '/home/tim/baru/kosong.txt')
    expect(srv.read('/home/tim/baru/kosong.txt')).toBe('')
    srv.put('/home/tim/ada.txt', 'isi lama')
    expect(await codeOf(mgr.touch(sid, '/home/tim/ada.txt'))).toBe('SFTP')
    expect(srv.read('/home/tim/ada.txt')).toBe('isi lama')

    await mgr.rename(sid, '/home/tim/ada.txt', '/home/tim/baru/ganti.txt')
    expect(srv.exists('/home/tim/ada.txt')).toBe(false)
    expect(srv.read('/home/tim/baru/ganti.txt')).toBe('isi lama')

    await mgr.chmod(sid, '/home/tim/baru/ganti.txt', '640')
    expect(srv.mode('/home/tim/baru/ganti.txt')).toBe(0o640)
    expect(await codeOf(mgr.chmod(sid, '/home/tim/baru/ganti.txt', '999'))).toBe('INVALID')
    expect(await codeOf(mgr.chmod(sid, '/home/tim/baru/ganti.txt', 'rwx'))).toBe('INVALID')
  })

  it('listing memuat pemilik/grup dan chown menerima nama yang dikenal atau angka', async () => {
    const { sid } = await open()
    srv.put('/home/tim/o.txt', 'x')
    srv.setOwner('/home/tim/o.txt', 33, 33)
    srv.put('/home/tim/p.txt', 'x')
    const l = await mgr.list(sid, '/home/tim')
    const o = l.entries.find((e) => e.name === 'o.txt')!
    expect(o).toMatchObject({ uid: 33, gid: 33, owner: 'www-data', group: 'www-data' })
    expect(l.entries.find((e) => e.name === 'p.txt')).toMatchObject({ owner: 'tim', group: 'tim' })

    await mgr.chown(sid, '/home/tim/p.txt', 'www-data', '')
    expect(srv.owner('/home/tim/p.txt')).toEqual([33, 1000])
    await mgr.chown(sid, '/home/tim/p.txt', '', '0')
    expect(srv.owner('/home/tim/p.txt')).toEqual([33, 0])
    expect(await codeOf(mgr.chown(sid, '/home/tim/p.txt', 'orang-asing', ''))).toBe('INVALID')
    expect(await codeOf(mgr.chown(sid, '/home/tim/p.txt', '', ''))).toBe('INVALID')
    expect(await codeOf(mgr.chown(sid, '/home/tim/p.txt', 'a;b', ''))).toBe('INVALID')
  })

  it('hapus rekursif; tautan dihapus sebagai tautan; root ditolak', async () => {
    srv.put('/home/tim/proj/a/b/c.txt', 'x')
    srv.put('/home/tim/proj/d.txt', 'x')
    srv.put('/home/tim/aman/penting.txt', 'jangan hilang')
    srv.link('/home/tim/proj/lnk', '/home/tim/aman')
    const { sid } = await open()
    await mgr.remove(sid, ['/home/tim/proj'])
    expect(srv.exists('/home/tim/proj')).toBe(false)
    expect(srv.exists('/home/tim/proj/a/b/c.txt')).toBe(false)
    // isi target tautan tidak ikut terhapus
    expect(srv.read('/home/tim/aman/penting.txt')).toBe('jangan hilang')

    expect(await codeOf(mgr.remove(sid, ['/']))).toBe('INVALID')
    // '/home/..' dinormalisasi ke '/' dan ditolak sebelum menyentuh server
    expect(await codeOf(mgr.remove(sid, ['/home/..']))).toBe('INVALID')
    expect(srv.exists('/home/tim')).toBe(true)
    expect(await codeOf(mgr.remove(sid, []))).toBe('INVALID')
    expect(await codeOf(mgr.remove(sid, ['.']))).toBe('INVALID')
    expect(await codeOf(mgr.remove(sid, ['relatif/file']))).toBe('INVALID')
    expect(srv.exists('/home/tim')).toBe(true)
  })

  it('izin ditolak server -> galat SFTP dengan pesan', async () => {
    srv.mkdirp('/root')
    const { sid } = await open()
    expect(await codeOf(mgr.mkdir(sid, '/root/x'))).toBe('SFTP')
  })

  it('path tidak valid ditolak', async () => {
    const { sid } = await open()
    expect(await codeOf(mgr.mkdir(sid, ''))).toBe('INVALID')
    expect(await codeOf(mgr.mkdir(sid, 'a\0b'))).toBe('INVALID')
  })
})

describe('transfer', () => {
  it('unduh, tidak bisa unduh folder, tidak meninggalkan berkas setengah jadi', async () => {
    srv.put('/home/tim/data.bin', Buffer.from([0, 1, 2, 250, 251, 252]))
    const { sid } = await open()
    const out = join(tmp, 'out.bin')
    await mgr.download(sid, '/home/tim/data.bin', out)
    expect([...readFileSync(out)]).toEqual([0, 1, 2, 250, 251, 252])
    expect(await codeOf(mgr.download(sid, '/home/tim', join(tmp, 'dir')))).toBe('INVALID')
    expect(await codeOf(mgr.download(sid, '/home/tim/tidak-ada', join(tmp, 'x')))).toBe('SFTP')
    expect(existsSync(join(tmp, 'x'))).toBe(false)
  })

  it('unggah beberapa berkas: sukses, folder kosong dibuat, file lokal tak ada dilaporkan', async () => {
    const { sid } = await open()
    const big = Buffer.alloc(300_000, 'abc')
    writeFileSync(join(tmp, 'kecil.txt'), 'halo')
    writeFileSync(join(tmp, 'besar.bin'), big)
    mkdirSync(join(tmp, 'folder'))
    const r = await mgr.upload(sid, '/home/tim', [join(tmp, 'kecil.txt'), join(tmp, 'besar.bin'), join(tmp, 'folder'), join(tmp, 'hantu.txt')])
    expect(r.done).toEqual(['kecil.txt', 'besar.bin'])
    expect(r.failed.map((f) => f.name)).toEqual(['hantu.txt'])
    expect(srv.nodes.get('/home/tim/folder')?.type).toBe('dir')
    expect(srv.read('/home/tim/kecil.txt')).toBe('halo')
    expect(srv.nodes.get('/home/tim/besar.bin')?.data?.equals(big)).toBe(true)
  })

  it('unggah folder bertingkat ke server (folder yang sudah ada dipakai ulang)', async () => {
    const { sid } = await open()
    const src = join(tmp, 'proj')
    mkdirSync(join(src, 'sub', 'dalam'), { recursive: true })
    writeFileSync(join(src, 'a.php'), 'A')
    writeFileSync(join(src, 'sub', 'b.js'), 'B')
    writeFileSync(join(src, 'sub', 'dalam', 'c.css'), 'C')
    srv.mkdirp('/home/tim/proj/sub')
    const r = await mgr.upload(sid, '/home/tim', [src])
    expect(r.failed).toEqual([])
    expect(r.done.sort()).toEqual(['a.php', 'b.js', 'c.css'])
    expect(srv.read('/home/tim/proj/a.php')).toBe('A')
    expect(srv.read('/home/tim/proj/sub/b.js')).toBe('B')
    expect(srv.read('/home/tim/proj/sub/dalam/c.css')).toBe('C')
    expect(mgr.transfers(sid).filter((t) => t.op === 'upload')).toHaveLength(3)
  })

  it('unduh berkas dan folder bertingkat ke folder lokal; nama yang tidak didukung Windows dilaporkan', async () => {
    srv.put('/home/tim/web/index.php', 'I')
    srv.put('/home/tim/web/inc/db.php', 'D')
    srv.mkdirp('/home/tim/web/kosong')
    srv.put('/home/tim/web/bad:name.txt', 'X')
    srv.put('/home/tim/satu.txt', 'S')
    const { sid } = await open()
    const dest = join(tmp, 'unduh')
    mkdirSync(dest)
    const r = await mgr.downloadTo(sid, ['/home/tim/web', '/home/tim/satu.txt'], dest)
    expect(r.done.sort()).toEqual(['db.php', 'index.php', 'satu.txt'])
    expect(r.failed.map((f) => f.name)).toEqual(['/home/tim/web/bad:name.txt'])
    expect(readFileSync(join(dest, 'web', 'index.php'), 'utf8')).toBe('I')
    expect(readFileSync(join(dest, 'web', 'inc', 'db.php'), 'utf8')).toBe('D')
    expect(existsSync(join(dest, 'web', 'kosong'))).toBe(true)
    expect(readFileSync(join(dest, 'satu.txt'), 'utf8')).toBe('S')
    // Folder lokal tidak ada / path relatif ditolak.
    expect(await codeOf(mgr.downloadTo(sid, ['/home/tim/satu.txt'], join(tmp, 'tidak-ada')))).toBe('LOCAL')
    expect(await codeOf(mgr.downloadTo(sid, ['/home/tim/satu.txt'], 'relatif'))).toBe('INVALID')
  })

  it('antrean transfer mencatat unggah/unduh/edit/simpan beserta byte, status, dan bisa dibersihkan', async () => {
    srv.put('/home/tim/data.bin', Buffer.alloc(200_000, 7))
    srv.put('/home/tim/app.conf', 'v1')
    const { sid } = await open()
    writeFileSync(join(tmp, 'a.txt'), 'halo')
    await mgr.upload(sid, '/home/tim', [join(tmp, 'a.txt'), join(tmp, 'hantu.txt')])
    await mgr.download(sid, '/home/tim/data.bin', join(tmp, 'd.bin'))
    await mgr.edit(sid, '/home/tim/app.conf')
    writeFileSync(launched[0], 'v2 diedit')
    expect(await until(() => mgr.transfers(sid).some((t) => t.op === 'save' && t.status === 'done'))).toBe(true)

    const q = mgr.transfers(sid)
    expect(q.map((t) => [t.op, t.name, t.status])).toEqual([
      ['upload', 'a.txt', 'done'],
      ['upload', 'hantu.txt', 'error'],
      ['download', 'data.bin', 'done'],
      ['edit', 'app.conf', 'done'],
      ['save', 'app.conf', 'done']
    ])
    expect(q[0]).toMatchObject({ size: 4, transferred: 4, dest: '/home/tim/a.txt' })
    expect(q[1].error).toBeTruthy()
    expect(q[2]).toMatchObject({ size: 200_000, transferred: 200_000, source: '/home/tim/data.bin' })
    expect(q[4]).toMatchObject({ size: 9, transferred: 9, dest: '/home/tim/app.conf' })
    expect(q.every((t) => t.endedAt! >= t.startedAt)).toBe(true)

    mgr.clearTransfers(sid)
    expect(mgr.transfers(sid)).toEqual([])
    // Banyak transfer + menunggu unggah balik: beri waktu lebih saat seluruh tes berjalan paralel.
  }, 20_000)
})

describe('edit di editor eksternal', () => {
  it('unduh ke temp, buka editor, dan unggah balik tiap kali disimpan', async () => {
    srv.put('/home/tim/app.conf', 'v1')
    const { sid } = await open()
    await mgr.edit(sid, '/home/tim/app.conf')
    expect(launched).toHaveLength(1)
    const local = launched[0]
    expect(local).toBe(join(tmp, 'edit', 'tim@mock', 'home', 'tim', 'app.conf'))
    expect(readFileSync(local, 'utf8')).toBe('v1')

    writeFileSync(local, 'v2 diedit')
    expect(await until(() => srv.read('/home/tim/app.conf') === 'v2 diedit')).toBe(true)
    expect(await until(() => mgr.events(sid).some((e) => e.ok && e.path === '/home/tim/app.conf'))).toBe(true)

    writeFileSync(local, 'v3 lagi')
    expect(await until(() => srv.read('/home/tim/app.conf') === 'v3 lagi')).toBe(true)
  })

  it('folder ditolak; editor tidak ada -> NO_VSCODE dan tidak ada pengawasan tersisa', async () => {
    srv.put('/home/tim/a.txt', 'x')
    const { sid } = await open()
    expect(await codeOf(mgr.edit(sid, '/home/tim'))).toBe('INVALID')

    const m2 = new SftpManager({
      known: store,
      editDir: join(tmp, 'edit2'),
      launchEditor: () => {
        throw new AppError('NO_VSCODE', 'VS Code tidak ditemukan.')
      },
      pollMs: 50
    })
    const s2 = await m2.connect({ host: '127.0.0.1', port: srv.port, username: 'tim', password: 'pw-benar' }, 'x')
    expect(await codeOf(m2.edit(s2.sid, '/home/tim/a.txt'))).toBe('NO_VSCODE')
    m2.closeAll()
  })

  it('path lokal mengikuti nama server dan path di server', async () => {
    srv.put('/var/www/app/x.php', '<?php')
    const s = await mgr.connect({ host: '127.0.0.1', port: srv.port, username: 'tim', password: 'pw-benar' }, 'tim@mock', 'KAB. CONTOH (10.0.0.1:22)')
    await mgr.edit(s.sid, '/var/www/app/x.php')
    expect(launched[0]).toBe(join(tmp, 'edit', 'KAB. CONTOH (10.0.0.1_22)', 'var', 'www', 'app', 'x.php'))
  })

  it('file manager ditutup: berkas tetap diawasi dan disimpan lewat sambungan ulang di latar', async () => {
    srv.put('/home/tim/a.txt', 'x')
    const { sid } = await open()
    await mgr.edit(sid, '/home/tim/a.txt')
    const local = launched[0]
    mgr.disconnect(sid)
    expect(mgr.count()).toBe(0)
    expect(existsSync(local)).toBe(true)

    writeFileSync(local, 'diedit setelah ditutup')
    expect(await until(() => srv.read('/home/tim/a.txt') === 'diedit setelah ditutup')).toBe(true)
    // Sesi latar tidak dihitung sebagai sesi file manager.
    expect(mgr.count()).toBe(0)
    writeFileSync(local, 'lagi')
    expect(await until(() => srv.read('/home/tim/a.txt') === 'lagi')).toBe(true)

    // Keluar aplikasi: pengawasan berhenti dan folder temp dihapus.
    mgr.closeAll()
    expect(existsSync(local)).toBe(false)
  })
})

describe('idle & batas', () => {
  it('sesi idle ditutup otomatis', async () => {
    const m = new SftpManager({ known: store, editDir: join(tmp, 'e3'), launchEditor: () => undefined, idleMs: 100 })
    m.startIdleTimer()
    const s = await m.connect({ host: '127.0.0.1', port: srv.port, username: 'tim', password: 'pw-benar' }, 'x')
    expect(m.count()).toBe(1)
    expect(await until(() => m.count() === 0, 3000)).toBe(true)
    expect(await codeOf(m.list(s.sid, '/'))).toBe('NO_SESSION')
    m.closeAll()
  })
})
