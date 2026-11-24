// Laporan SLA per daerah: ambil semua ticket proyek induk (mis. V-TAX Implementation) pada rentang Created Date,
// ambil riwayat tiap ticket (paralel, di-cache per updatedOn), hitung SLA, lalu ekspor ke Excel.
import { BrowserWindow, dialog } from 'electron'
import { writeFileSync } from 'node:fs'
import { buildReport, checkReportRequest, type ReportProgress, type ReportRequest, type SlaReport } from '../../shared/slaReport'
import { slaKind } from '../../shared/sla'
import type { RmIssue, SlaEvent } from '../../shared/types'
import { AppError } from './errors'
import * as C from './redmineClient'
import { activeConfig, electronFetch, identity, loadSnapshot } from './redmineService'
import { readEncrypted, writeEncrypted } from './storage'
import { reportWorkbook } from './slaReportXlsx'

const CACHE_FILE = 'sla-report-cache.enc'
const MAX_ISSUES = 6000
const MAX_CACHE = 30_000
const CONCURRENCY = 6

interface CacheEntry {
  u: string
  log: SlaEvent[]
}

let cache: Map<number, CacheEntry> | null = null
let running: { cancelled: boolean } | null = null
let last: SlaReport | null = null

function loadCache(): Map<number, CacheEntry> {
  if (cache) return cache
  const raw = readEncrypted<Record<string, CacheEntry>>(CACHE_FILE)
  cache = new Map()
  if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) if (v && typeof v.u === 'string' && Array.isArray(v.log)) cache.set(Number(k), v)
  }
  return cache
}

function saveCache(c: Map<number, CacheEntry>): void {
  // Yang terbaru dimasukkan terakhir; bila melebihi batas, yang terlama dibuang.
  const entries = [...c.entries()].slice(-MAX_CACHE)
  try {
    writeEncrypted(CACHE_FILE, Object.fromEntries(entries))
  } catch {
    // Cache hanya mempercepat; gagal simpan tidak menggagalkan laporan.
  }
}

function progress(p: ReportProgress): void {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('redmine:report:progress', p)
}

const checkCancel = () => {
  if (running?.cancelled) throw new AppError('CANCELLED', 'Laporan dibatalkan.')
}

export async function generate(req: ReportRequest): Promise<SlaReport> {
  const bad = checkReportRequest(req)
  if (bad) throw new AppError('INVALID', bad)
  if (running) throw new AppError('BUSY', 'Laporan lain sedang disusun.')
  running = { cancelled: false }
  try {
    const { settings, cfg } = activeConfig()
    const project = req.project.trim()
    const who = await identity(cfg)
    progress({ phase: 'issues', done: 0, total: 0 })
    const issues = await C.listProjectIssues(
      cfg,
      electronFetch,
      who.me.id,
      { project, from: req.from, to: req.to, mine: req.scope === 'mine', maxIssues: MAX_ISSUES },
      (done, total) => {
        checkCancel()
        progress({ phase: 'issues', done, total })
      }
    )
    checkCancel()
    // Grup anggota proyek induk: penugasan ke grup belum dihitung sebagai Assign Time. Gagal (mis. 403) → pakai grup yang diketahui saja.
    const projectGroups = await C.listProjectGroups(cfg, electronFetch, project).catch((e: unknown) => {
      if (e instanceof AppError && e.code === 'AUTH') throw e
      return [] as number[]
    })
    const groupIds = [...new Set([...who.groups, ...projectGroups])]

    // Riwayat: cache laporan, lalu snapshot tab Task, sisanya diambil dari Redmine.
    const c = loadCache()
    const snap = new Map((loadSnapshot()?.issues ?? []).map((i) => [i.id, i]))
    const need: RmIssue[] = []
    let cached = 0
    for (const i of issues) {
      if (!slaKind(i.tracker)) continue
      const hit = c.get(i.id)
      const s = snap.get(i.id)
      if (hit && hit.u === i.updatedOn) i.log = hit.log
      else if (s?.log && s.updatedOn === i.updatedOn) i.log = s.log
      else need.push(i)
      if (i.log) cached++
    }
    let done = 0
    const total = need.length
    progress({ phase: 'logs', done, total, cached })
    const queue = [...need]
    let lastSent = 0
    const worker = async () => {
      for (let i = queue.shift(); i; i = queue.shift()) {
        checkCancel()
        try {
          i.log = await C.getIssueLog(cfg, electronFetch, i.id, who.statuses)
          c.delete(i.id)
          c.set(i.id, { u: i.updatedOn, log: i.log })
        } catch (e) {
          if (e instanceof AppError && e.code === 'AUTH') throw e
          // Ticket lain tetap dihitung; yang gagal ditandai "tanpa riwayat" di laporan.
        }
        done++
        if (Date.now() - lastSent > 150 || done === total) {
          lastSent = Date.now()
          progress({ phase: 'logs', done, total, cached })
        }
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(1, total)) }, worker))
    } finally {
      // Riwayat yang sudah terambil tetap disimpan, termasuk saat dibatalkan.
      if (total > 0) saveCache(c)
    }
    checkCancel()
    progress({ phase: 'build', done: 0, total: 0 })
    last = buildReport(issues, settings.sla, Date.now(), groupIds, { from: req.from, to: req.to, scope: req.scope, project })
    return last
  } finally {
    running = null
  }
}

export function cancel(): void {
  if (running) running.cancelled = true
}

export async function exportXlsx(win: BrowserWindow | null): Promise<{ saved: boolean; path?: string }> {
  if (!last) throw new AppError('INVALID', 'Susun laporan terlebih dahulu.')
  const buf = reportWorkbook(last)
  const opts = {
    title: 'Simpan laporan SLA',
    defaultPath: `Laporan SLA ${last.project} ${last.from} sd ${last.to}.xlsx`,
    filters: [{ name: 'Excel', extensions: ['xlsx'] }]
  }
  const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
  if (r.canceled || !r.filePath) return { saved: false }
  try {
    writeFileSync(r.filePath, buf)
  } catch (e) {
    const code = (e as { code?: string }).code
    throw new AppError(
      'STORAGE',
      code === 'EBUSY' || code === 'EPERM' ? 'Berkas sedang dibuka di aplikasi lain. Tutup dulu lalu simpan lagi.' : 'Berkas laporan gagal disimpan.'
    )
  }
  return { saved: true, path: r.filePath }
}
