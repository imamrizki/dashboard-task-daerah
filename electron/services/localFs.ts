// Panel lokal file manager (kiri, seperti WinSCP): daftar folder, buat folder, ganti nama, hapus ke Recycle Bin, dan buka berkas.
// Renderer tidak pernah membaca isi berkas lokal; transfer dilakukan langsung oleh proses utama (lihat SftpManager).
import { existsSync, promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, parse, resolve, sep } from 'node:path'
import type { LocalEntry, LocalListing } from '../../shared/types'
import { copyName } from '../../shared/copyName'
import { AppError } from './errors'

// Berkas yang bisa menjalankan kode bila "dibuka": tidak dibuka dari aplikasi ini.
const EXECUTABLE = new Set([
  '.exe', '.com', '.bat', '.cmd', '.ps1', '.psm1', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh', '.msi', '.msp', '.scr',
  '.lnk', '.url', '.hta', '.cpl', '.jar', '.reg', '.pif', '.application', '.appref-ms', '.msc', '.gadget', '.inf', '.sys', '.dll'
])

// Karakter yang tidak boleh ada di nama berkas Windows.
export const BAD_WIN_NAME = /[<>:"/\\|?*\u0000-\u001f]/

function abs(p: unknown, what = 'Path'): string {
  if (typeof p !== 'string' || p.trim() === '' || p.includes('\0')) throw new AppError('INVALID', `${what} tidak valid.`)
  const r = resolve(p.trim())
  if (!isAbsolute(r)) throw new AppError('INVALID', `${what} harus absolut.`)
  return r
}

const isRoot = (p: string) => parse(p).root === p || dirname(p) === p

function fsError(e: unknown, path: string): AppError {
  const code = (e as NodeJS.ErrnoException).code
  if (code === 'ENOENT') return new AppError('LOCAL', `Tidak ditemukan: ${path}`)
  if (code === 'EACCES' || code === 'EPERM') return new AppError('LOCAL', `Akses ditolak: ${path}`)
  if (code === 'EEXIST') return new AppError('LOCAL', `Sudah ada: ${path}`)
  if (code === 'ENOTDIR') return new AppError('LOCAL', `Bukan folder: ${path}`)
  if (code === 'EBUSY') return new AppError('LOCAL', `Sedang dipakai program lain: ${path}`)
  return new AppError('LOCAL', (e as Error).message || 'Operasi folder lokal gagal.')
}

export const home = (): string => homedir()

// Drive yang ada (Windows). A: dan B: dilewati agar tidak memicu akses floppy.
export function drives(): string[] {
  if (process.platform !== 'win32') return ['/']
  const out: string[] = []
  for (let c = 67; c <= 90; c++) {
    const d = `${String.fromCharCode(c)}:\\`
    if (existsSync(d)) out.push(d)
  }
  return out
}

export async function list(path?: string): Promise<LocalListing> {
  const dir = typeof path === 'string' && path.trim() ? abs(path) : homedir()
  try {
    const st = await fs.stat(dir)
    if (!st.isDirectory()) throw new AppError('LOCAL', `Bukan folder: ${dir}`)
    const dirents = await fs.readdir(dir, { withFileTypes: true })
    const entries: LocalEntry[] = await Promise.all(
      dirents.map(async (d) => {
        const link = d.isSymbolicLink()
        try {
          const s = await fs.stat(join(dir, d.name))
          return { name: d.name, dir: s.isDirectory(), link, size: s.isDirectory() ? 0 : s.size, mtime: s.mtimeMs }
        } catch {
          // Berkas sistem yang terkunci atau tautan rusak: tetap tampil tanpa ukuran/waktu.
          return { name: d.name, dir: d.isDirectory(), link, size: 0, mtime: 0 }
        }
      })
    )
    entries.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) : a.dir ? -1 : 1))
    return { path: dir, parent: isRoot(dir) ? null : dirname(dir), entries }
  } catch (e) {
    throw e instanceof AppError ? e : fsError(e, dir)
  }
}

export async function mkdir(path: string): Promise<void> {
  const p = abs(path)
  try {
    await fs.mkdir(p)
  } catch (e) {
    throw fsError(e, p)
  }
}

// Ganti nama di folder yang sama; gagal bila nama tujuan sudah ada (Windows menimpa berkas tanpa bertanya).
export async function rename(from: string, name: string): Promise<void> {
  const src = abs(from)
  if (typeof name !== 'string' || !name.trim() || BAD_WIN_NAME.test(name) || name === '.' || name === '..') throw new AppError('INVALID', 'Nama baru tidak valid.')
  const dest = join(dirname(src), name.trim())
  if (existsSync(dest) && dest.toLowerCase() !== src.toLowerCase()) throw new AppError('LOCAL', `"${name}" sudah ada.`)
  try {
    await fs.rename(src, dest)
  } catch (e) {
    throw fsError(e, src)
  }
}

// Pindahkan berkas/folder ke folder lain (seret ke baris folder di panel lokal). Berhenti di galat pertama;
// yang sudah dipindah tetap dipindah. Nama yang sudah ada di tujuan tidak ditimpa.
export async function move(paths: string[], destDir: string): Promise<{ moved: number }> {
  if (!Array.isArray(paths) || paths.length === 0 || paths.length > 500) throw new AppError('INVALID', 'Daftar berkas tidak valid.')
  const dest = abs(destDir, 'Folder tujuan')
  const lower = (p: string) => p.toLowerCase()
  let moved = 0
  for (const raw of paths) {
    const src = abs(raw)
    if (isRoot(src)) throw new AppError('INVALID', 'Drive tidak bisa dipindahkan.')
    if (lower(dirname(src)) === lower(dest)) continue // sudah di folder tujuan
    if (lower(dest) === lower(src) || lower(dest).startsWith(lower(src) + sep))
      throw new AppError('INVALID', `"${basename(src)}" tidak bisa dipindahkan ke dalam dirinya sendiri.`)
    const target = join(dest, basename(src))
    if (existsSync(target)) throw new AppError('LOCAL', `"${basename(src)}" sudah ada di ${dest}.`)
    try {
      await fs.rename(src, target)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EXDEV') throw new AppError('LOCAL', 'Tidak bisa memindahkan antar-drive.')
      throw fsError(e, src)
    }
    moved++
  }
  return { moved }
}

// Salin berkas/folder (Ctrl+C lalu Ctrl+V di panel lokal). Di folder yang sama dibuat "nama (salinan)";
// di folder lain nama yang sudah ada tidak ditimpa. Mengembalikan nama hasil salinan.
export async function copy(paths: string[], destDir: string): Promise<{ copied: string[] }> {
  if (!Array.isArray(paths) || paths.length === 0 || paths.length > 500) throw new AppError('INVALID', 'Daftar berkas tidak valid.')
  const dest = abs(destDir, 'Folder tujuan')
  const lower = (p: string) => p.toLowerCase()
  let taken: Set<string>
  try {
    taken = new Set((await fs.readdir(dest)).map(lower))
  } catch (e) {
    throw fsError(e, dest)
  }
  const copied: string[] = []
  for (const raw of paths) {
    const src = abs(raw)
    if (isRoot(src)) throw new AppError('INVALID', 'Drive tidak bisa disalin.')
    if (lower(dest) === lower(src) || lower(dest).startsWith(lower(src) + sep))
      throw new AppError('INVALID', `"${basename(src)}" tidak bisa disalin ke dalam dirinya sendiri.`)
    let name = basename(src)
    if (taken.has(lower(name))) {
      if (lower(dirname(src)) !== lower(dest)) throw new AppError('LOCAL', `"${name}" sudah ada di ${dest}.`)
      const isDir = (await fs.stat(src).catch(() => null))?.isDirectory() ?? false
      name = copyName(name, (n) => taken.has(lower(n)), isDir)
    }
    try {
      await fs.cp(src, join(dest, name), { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true })
    } catch (e) {
      throw fsError(e, src)
    }
    taken.add(lower(name))
    copied.push(name)
  }
  return { copied }
}

// Hapus ke Recycle Bin (bisa dikembalikan), bukan hapus permanen.
export async function trash(paths: string[], trashItem: (p: string) => Promise<void>): Promise<void> {
  if (!Array.isArray(paths) || paths.length === 0 || paths.length > 500) throw new AppError('INVALID', 'Daftar berkas tidak valid.')
  for (const raw of paths) {
    const p = abs(raw)
    if (isRoot(p)) throw new AppError('INVALID', 'Drive/root tidak boleh dihapus.')
    try {
      await trashItem(p)
    } catch (e) {
      throw fsError(e, p)
    }
  }
}

// Buka berkas dengan aplikasi bawaan Windows; berkas yang bisa menjalankan kode ditolak.
export async function open(path: string, openPath: (p: string) => Promise<string>): Promise<void> {
  const p = abs(path)
  if (EXECUTABLE.has(extname(p).toLowerCase())) throw new AppError('INVALID', 'Berkas program/skrip tidak dibuka dari file manager demi keamanan. Buka lewat Explorer bila memang perlu.')
  const err = await openPath(p)
  if (err) throw new AppError('LOCAL', err)
}
