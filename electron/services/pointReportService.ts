// Laporan Poin: ambil ticket proyek induk pada rentang Start date / Created Date, jumlahkan Poin per orang dan per daerah,
// lalu ekspor ke Excel. Terpisah dari Laporan SLA dan tidak mengambil riwayat ticket, jadi cepat.
import { BrowserWindow, dialog } from 'electron'
import { writeFileSync } from 'node:fs'
import { buildPointReport, checkPointRequest, type PointReport, type PointRequest } from '../../shared/pointReport'
import { AppError } from './errors'
import * as C from './redmineClient'
import { activeConfig, electronFetch, identity } from './redmineService'
import { pointWorkbook } from './pointReportXlsx'

const MAX_ISSUES = 6000

let running = false
let last: PointReport | null = null

export async function generate(req: PointRequest): Promise<PointReport> {
  const bad = checkPointRequest(req)
  if (bad) throw new AppError('INVALID', bad)
  if (running) throw new AppError('BUSY', 'Laporan Poin sedang disusun.')
  running = true
  try {
    const { settings, cfg } = activeConfig()
    const project = req.project.trim()
    const who = await identity(cfg)
    const issues = await C.listProjectIssues(cfg, electronFetch, who.me.id, {
      project,
      from: req.from,
      to: req.to,
      mine: req.scope === 'mine',
      maxIssues: MAX_ISSUES,
      dateField: req.basis === 'start' ? 'start_date' : 'created_on'
    })
    last = buildPointReport(issues, settings.doneStatuses, Date.now(), { project, from: req.from, to: req.to, scope: req.scope, basis: req.basis })
    return last
  } finally {
    running = false
  }
}

export async function exportXlsx(win: BrowserWindow | null): Promise<{ saved: boolean; path?: string }> {
  if (!last) throw new AppError('INVALID', 'Susun laporan Poin terlebih dahulu.')
  const buf = pointWorkbook(last)
  const opts = {
    title: 'Simpan laporan Poin',
    defaultPath: `Laporan Poin ${last.project} ${last.from} sd ${last.to}.xlsx`,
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
