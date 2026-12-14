import { areaProductKey, bucketOf, buildAreaIndex, isDueToday, isOverdue, matchArea, productName, type Bucket, type MatchHow } from '../../shared/redmine'
import { evaluateSla, queueByIssue, type QueueInfo, type SlaResult } from '../../shared/sla'
import type { RedmineSettings, RmIssue, ServerItem } from '../../shared/types'

export interface TaskRow {
  issue: RmIssue
  bucket: Bucket
  overdue: boolean
  dueToday: boolean
  area: { code: string; how: MatchHow } | null
  // Kunci kartu server "kode|PRODUK"; null bila daerah belum terpetakan.
  key: string | null
  // null bila tracker di luar pedoman SLA, pemantauan dimatikan, atau riwayat belum diambil.
  sla: SlaResult | null
  // Rentang antre (aturan kerjakan satu per satu) beserta penyebabnya; null bila tidak pernah antre.
  queue: QueueInfo | null
}

export function buildRows(
  issues: RmIssue[],
  items: ServerItem[],
  s: RedmineSettings,
  today: string,
  now = Date.now(),
  groupIds: readonly number[] = [],
  meId?: number,
  past: readonly RmIssue[] = []
): TaskRow[] {
  const index = buildAreaIndex(items)
  const queue = s.sla.enabled ? queueByIssue([...issues, ...past], meId, s.sla, now) : new Map<number, QueueInfo>()
  return issues.map((issue) => {
    const bucket = bucketOf(issue, s)
    const area = matchArea(index, issue.projectId, issue.projectName, s.projectMap)
    return {
      issue,
      bucket,
      overdue: isOverdue(issue, bucket, today),
      dueToday: isDueToday(issue, bucket, today),
      area,
      key: area ? areaProductKey(area.code, productName(issue.product)) : null,
      sla: s.sla.enabled ? evaluateSla(issue, issue.log, s.sla, now, groupIds, queue.get(issue.id)?.intervals, meId) : null,
      queue: queue.get(issue.id) ?? null
    }
  })
}

export interface TaskCount {
  mine: number
  overdue: number
}

// Hitungan per kartu server; hanya task "giliran saya" (yang perlu tindakan).
export function countByKey(rows: TaskRow[]): Record<string, TaskCount> {
  const out: Record<string, TaskCount> = {}
  for (const r of rows) {
    if (!r.key || r.bucket !== 'mine') continue
    const c = (out[r.key] ??= { mine: 0, overdue: 0 })
    c.mine++
    if (r.overdue) c.overdue++
  }
  return out
}

export interface Unmapped {
  projectId: number
  name: string
  count: number
}

// Proyek yang task aktifnya belum bisa dipetakan ke daerah mana pun (untuk dikoreksi manual).
export function unmappedProjects(rows: TaskRow[]): Unmapped[] {
  const map = new Map<number, Unmapped>()
  for (const r of rows) {
    if (r.area || r.bucket === 'done') continue
    const u = map.get(r.issue.projectId) ?? { projectId: r.issue.projectId, name: r.issue.projectName, count: 0 }
    u.count++
    map.set(r.issue.projectId, u)
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

// Urutan tampilan: jatuh tempo paling awal dulu (tanpa due date di akhir), lalu prioritas tinggi, lalu terbaru diubah.
export function sortRows(rows: TaskRow[]): TaskRow[] {
  return [...rows].sort((a, b) => {
    const da = a.issue.dueDate ?? '9999-12-31'
    const db = b.issue.dueDate ?? '9999-12-31'
    if (da !== db) return da < db ? -1 : 1
    if (a.issue.priority.id !== b.issue.priority.id) return b.issue.priority.id - a.issue.priority.id
    return a.issue.updatedOn < b.issue.updatedOn ? 1 : -1
  })
}

// Task Bug Fix tidak dihitung Poin-nya.
export const isBugFix = (issue: RmIssue): boolean => /bug/i.test(issue.tracker)
export const sumPoints = (rows: TaskRow[]): number => rows.reduce((n, r) => (isBugFix(r.issue) ? n : n + (Number(r.issue.points) || 0)), 0)

// Task yang tahapan SLA peran saya sedang berjalan dan sudah lewat / hampir habis (tahapan tim lain tidak dihitung).
export const slaOver = (r: TaskRow): boolean => r.sla?.state === 'over' && r.sla.activeMine
export const slaWarn = (r: TaskRow): boolean => r.sla?.state === 'warn' && r.sla.activeMine
// Task yang punya minimal satu tahapan peran saya melebihi batas (sedang berjalan maupun yang sudah lewat).
export const slaBreached = (r: TaskRow): boolean => (r.sla?.myBreaches ?? 0) > 0

// Filter tanggal task mengacu ke Start date.
export type DateField = 'startDate'

// Tanggal (YYYY-MM-DD) dari bidang yang dipilih; null bila kosong.
export function rowDate(issue: RmIssue, field: DateField): string | null {
  const v = issue[field]
  return v ? v.slice(0, 10) : null
}

// Rentang inklusif; batas kosong = tanpa batas. Task tanpa tanggal pada bidang itu tidak lolos bila rentang aktif.
export function inDateRange(issue: RmIssue, field: DateField, from: string, to: string): boolean {
  if (!from && !to) return true
  const d = rowDate(issue, field)
  if (!d) return false
  return (!from || d >= from) && (!to || d <= to)
}

// Task terjadwal deploy pada tanggal tertentu yang belum selesai.
export function deploysOn(rows: TaskRow[], date: string): TaskRow[] {
  return rows.filter((r) => r.issue.deployDate.slice(0, 10) === date && r.bucket !== 'done' && r.bucket !== 'watch')
}

// Baris server daerah untuk sebuah task: daerah + produk yang sama. Bila produk task kosong atau tidak cocok (mis. Bug Fix
// tanpa isian produk), semua baris daerah itu dikembalikan supaya tautannya tetap bisa dibuka per produk.
// Kosong bila daerah belum terpetakan.
export function serverItemsFor(issue: RmIssue, items: ServerItem[], projectMap: Record<string, string>): ServerItem[] {
  const area = matchArea(buildAreaIndex(items), issue.projectId, issue.projectName, projectMap)
  if (!area) return []
  const inArea = items.filter((i) => i.kode_area === area.code)
  const key = areaProductKey(area.code, productName(issue.product))
  const exact = inArea.find((i) => areaProductKey(i.kode_area, i.produk) === key)
  return exact ? [exact] : inArea
}
