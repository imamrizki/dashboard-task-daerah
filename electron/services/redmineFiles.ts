// Lampiran task Redmine: pratinjau gambar, buka dengan aplikasi bawaan, dan simpan. Semua unduhan lewat proses utama.
import { BrowserWindow, dialog, shell } from 'electron'
import { mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isOpenableFile, isPreviewableImage, safeFileName } from '../../shared/redmine'
import { AppError } from './errors'
import * as C from './redmineClient'
import { activeConfig, electronFetch } from './redmineService'

const MAX_PREVIEW = 8 * 1024 * 1024
const MAX_FILE = 50 * 1024 * 1024
const TEMP_DIR = join(tmpdir(), 'dashboard-akses-redmine')

const checkId = (id: number): void => {
  if (!Number.isInteger(id) || id <= 0) throw new AppError('INVALID', 'Lampiran tidak valid.')
}

export async function preview(id: number): Promise<{ dataUrl: string }> {
  checkId(id)
  const { cfg } = activeConfig()
  const f = await C.downloadAttachment(cfg, electronFetch, id, MAX_PREVIEW)
  if (!isPreviewableImage(f.contentType)) throw new AppError('INVALID', 'Lampiran ini bukan gambar yang bisa dipratinjau.')
  return { dataUrl: `data:${f.contentType.trim().toLowerCase()};base64,${f.data.toString('base64')}` }
}

// Berkas sementara lebih lama dari 1 hari dibersihkan setiap kali ada yang dibuka.
function cleanTemp(): void {
  try {
    const limit = Date.now() - 24 * 3600_000
    for (const n of readdirSync(TEMP_DIR)) {
      const p = join(TEMP_DIR, n)
      if (statSync(p).mtimeMs < limit) unlinkSync(p)
    }
  } catch {
    // Folder belum ada atau berkas sedang dipakai: abaikan.
  }
}

export async function open(id: number): Promise<void> {
  checkId(id)
  const { cfg } = activeConfig()
  const f = await C.downloadAttachment(cfg, electronFetch, id, MAX_FILE)
  const name = safeFileName(f.filename, `lampiran-${id}`)
  // Hanya jenis dokumen/gambar yang dibuka; .exe, .bat, .lnk dan sejenisnya tidak pernah dijalankan dari sini.
  if (!isOpenableFile(name)) throw new AppError('INVALID', 'Jenis berkas ini tidak dibuka langsung demi keamanan. Gunakan Simpan.')
  mkdirSync(TEMP_DIR, { recursive: true })
  cleanTemp()
  const path = join(TEMP_DIR, `${id}-${name}`)
  writeFileSync(path, f.data)
  const err = await shell.openPath(path)
  if (err) throw new AppError('UNKNOWN', `Tidak bisa membuka berkas: ${err}`)
}

export async function save(win: BrowserWindow | null, id: number): Promise<{ saved: boolean; path?: string }> {
  checkId(id)
  const { cfg } = activeConfig()
  const f = await C.downloadAttachment(cfg, electronFetch, id, MAX_FILE)
  const opts = { title: 'Simpan lampiran', defaultPath: safeFileName(f.filename, `lampiran-${id}`) }
  const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
  if (r.canceled || !r.filePath) return { saved: false }
  writeFileSync(r.filePath, f.data)
  return { saved: true, path: r.filePath }
}
