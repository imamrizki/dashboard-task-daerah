// Laporan Poin (terpisah dari Laporan SLA): jumlah Poin task per orang dan per Project/Daerah pada rentang tanggal.
// Bug Fix tidak berpoin (sama dengan hitungan Poin di menu Beranda/Task). Logika murni; diuji di pointReport.test.ts.
import type { RmIssue } from './types'

export type PointBasis = 'start' | 'created'

export const BASIS_LABEL: Record<PointBasis, string> = {
  start: 'Start date',
  created: 'Created Date'
}

export interface PointRequest {
  project: string
  from: string
  to: string
  scope: 'all' | 'mine'
  // Tanggal acuan rentang: Start date (bawaan, sama dengan pembagian Poin harian) atau Created Date.
  basis: PointBasis
}

// done: Deployed/Closed (status selesai di Pengaturan, kecuali Rejected); rejected: ditolak, poinnya tidak dihitung.
export type PointState = 'done' | 'open' | 'rejected'

export interface PointRow {
  id: number
  projectId: number
  project: string
  subject: string
  assignee: string
  tracker: string
  status: string
  state: PointState
  // 0 bila Poin kosong/tidak valid.
  points: number
  // Poin kosong (task belum diberi poin).
  missing: boolean
  startDate: string | null
  dueDate: string | null
  created: string
}

export interface PointSum {
  tickets: number
  // Poin dari task yang tidak ditolak.
  points: number
  done: number
  open: number
  // Task tanpa isian Poin.
  missing: number
  rejected: number
}

export interface PointGroup extends PointSum {
  key: string
  name: string
}

export interface PointReport {
  generatedAt: string
  project: string
  from: string
  to: string
  scope: 'all' | 'mine'
  basis: PointBasis
  rows: PointRow[]
  people: PointGroup[]
  areas: PointGroup[]
  total: PointSum
  // Bug Fix pada rentang ini (tidak berpoin, tidak masuk baris).
  bugFix: number
}

export const NO_ASSIGNEE = '(tanpa assignee)'

export function checkPointRequest(r: PointRequest): string | null {
  const date = /^\d{4}-\d{2}-\d{2}$/
  if (!r || typeof r !== 'object') return 'Permintaan laporan tidak valid.'
  if (typeof r.project !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,99}$/i.test(r.project.trim())) return 'Proyek harus berupa id atau identifier Redmine.'
  if (typeof r.from !== 'string' || typeof r.to !== 'string' || !date.test(r.from) || !date.test(r.to)) return 'Tanggal laporan tidak valid.'
  if (r.from > r.to) return 'Tanggal awal melewati tanggal akhir.'
  if ((Date.parse(r.to) - Date.parse(r.from)) / 86_400_000 > 366) return 'Rentang laporan maksimal 1 tahun.'
  if (r.scope !== 'all' && r.scope !== 'mine') return 'Cakupan laporan tidak valid.'
  if (r.basis !== 'start' && r.basis !== 'created') return 'Dasar tanggal laporan tidak valid.'
  return null
}

const round = (n: number) => Math.round(n * 100) / 100

// "2,5" atau "2.5" → 2.5; kosong/tidak valid → null.
export function parsePoints(v: string): number | null {
  const s = v.trim().replace(',', '.')
  if (s === '') return null
  const n = Number(s)
  return Number.isFinite(n) && n >= 0 ? n : null
}

export const isBugFixTracker = (tracker: string): boolean => /bug/i.test(tracker)

const zero = (): PointSum => ({ tickets: 0, points: 0, done: 0, open: 0, missing: 0, rejected: 0 })

function addRow(s: PointSum, r: PointRow): void {
  s.tickets++
  if (r.missing) s.missing++
  if (r.state === 'rejected') {
    s.rejected++
    return
  }
  s.points = round(s.points + r.points)
  if (r.state === 'done') s.done = round(s.done + r.points)
  else s.open = round(s.open + r.points)
}

export function buildPointReport(
  issues: RmIssue[],
  doneStatuses: string[],
  now: number,
  meta: Pick<PointReport, 'project' | 'from' | 'to' | 'scope' | 'basis'>
): PointReport {
  const doneSet = new Set(doneStatuses.map((s) => s.trim().toLowerCase()))
  const rows: PointRow[] = []
  let bugFix = 0
  for (const i of issues) {
    if (isBugFixTracker(i.tracker)) {
      bugFix++
      continue
    }
    const name = i.status.name.trim().toLowerCase()
    const state: PointState = /^reject/.test(name) ? 'rejected' : doneSet.has(name) ? 'done' : 'open'
    const p = parsePoints(i.points)
    rows.push({
      id: i.id,
      projectId: i.projectId,
      project: i.projectName,
      subject: i.subject,
      assignee: i.assignedTo?.name ?? '',
      tracker: i.tracker,
      status: i.status.name,
      state,
      points: p ?? 0,
      missing: p === null,
      startDate: i.startDate,
      dueDate: i.dueDate,
      created: i.createdOn
    })
  }
  rows.sort((a, b) => a.project.localeCompare(b.project) || a.id - b.id)

  const people = new Map<string, PointGroup>()
  const areas = new Map<string, PointGroup>()
  const total = zero()
  for (const r of rows) {
    const who = r.assignee || NO_ASSIGNEE
    const pk = who.toLowerCase()
    const pg = people.get(pk) ?? { key: pk, name: who, ...zero() }
    addRow(pg, r)
    people.set(pk, pg)
    const ak = String(r.projectId)
    const ag = areas.get(ak) ?? { key: ak, name: r.project, ...zero() }
    addRow(ag, r)
    areas.set(ak, ag)
    addRow(total, r)
  }

  return {
    generatedAt: new Date(now).toISOString(),
    ...meta,
    rows,
    // Orang: poin terbanyak dulu; tanpa assignee di akhir.
    people: [...people.values()].sort((a, b) => Number(a.name === NO_ASSIGNEE) - Number(b.name === NO_ASSIGNEE) || b.points - a.points || a.name.localeCompare(b.name)),
    areas: [...areas.values()].sort((a, b) => a.name.localeCompare(b.name)),
    total,
    bugFix
  }
}
