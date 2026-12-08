// Laporan SLA per Project/Daerah (Pedoman bagian 5): baris detail per ticket, ringkasan per daerah × jenis tracker,
// dan rata-rata durasi aktual per tahapan dibanding batasnya. Logika murni; diuji di slaReport.test.ts.
import { evaluateSla, slaKind, workMinutes, type SlaKind } from './sla'
import type { RmIssue, SlaSettings } from './types'

export type ReportKind = SlaKind | 'other'

export const REPORT_KINDS: ReportKind[] = ['support', 'bug', 'dev', 'other']

export const KIND_LABEL: Record<ReportKind, string> = {
  support: 'Support',
  bug: 'Bug Fix',
  dev: 'Enhancement/Development',
  other: 'Lainnya'
}

export interface ReportStatus {
  name: string
  at: string
  // Menit kerja sejak status sebelumnya (status pertama: sejak ticket dibuat).
  minutes: number
}

export interface ReportRow {
  id: number
  projectId: number
  project: string
  subject: string
  assignee: string
  tracker: string
  kind: ReportKind
  status: string
  priority: string
  updated: string
  startDate: string | null
  dueDate: string | null
  doneRatio: number
  estimated: number | null
  created: string
  category: string
  assignTime: string | null
  deployTime: string | null
  statuses: ReportStatus[]
  // Perubahan ke status Deployed: "Test-Passed → Deployed · nama".
  deployed: string
  testFailed: number
  totalMinutes: number | null
  workMinutes: number | null
  // Jumlah tahapan yang melewati batas (semua peran) dan tahapan yang sedang berjalan namun sudah lewat.
  breaches: number
  // Sedang di Test-Passed tanpa Tanggal Deploy: tahap Test-Passed → Deployed belum dihitung.
  unscheduled: boolean
  // false = riwayat tidak bisa diambil; SLA tidak dihitung.
  hasLog: boolean
}

export interface ReportRequest {
  // Id atau identifier proyek induk (bawaan: v-tax-implementation).
  project: string
  from: string
  to: string
  scope: 'all' | 'mine'
}

export interface ReportProgress {
  phase: 'issues' | 'logs' | 'build'
  done: number
  total: number
  // Riwayat yang dipakai dari cache (tanpa permintaan ke Redmine).
  cached?: number
}

export const DEFAULT_REPORT_PROJECT = 'v-tax-implementation'

// Validasi permintaan laporan; mengembalikan pesan galat atau null.
export function checkReportRequest(r: ReportRequest): string | null {
  const date = /^\d{4}-\d{2}-\d{2}$/
  if (!r || typeof r !== 'object') return 'Permintaan laporan tidak valid.'
  if (typeof r.project !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,99}$/i.test(r.project.trim())) return 'Proyek harus berupa id atau identifier Redmine.'
  if (typeof r.from !== 'string' || typeof r.to !== 'string' || !date.test(r.from) || !date.test(r.to)) return 'Tanggal laporan tidak valid.'
  if (r.from > r.to) return 'Tanggal awal melewati tanggal akhir.'
  if ((Date.parse(r.to) - Date.parse(r.from)) / 86_400_000 > 366) return 'Rentang laporan maksimal 1 tahun.'
  if (r.scope !== 'all' && r.scope !== 'mine') return 'Cakupan laporan tidak valid.'
  return null
}

export interface KindCount {
  tickets: number
  // Tahapan yang melewati batas.
  breaches: number
  // Ticket dengan minimal satu pelanggaran.
  breachedTickets: number
  testFailed: number
}

export interface ReportGroup {
  projectId: number
  project: string
  counts: Record<ReportKind, KindCount>
  total: KindCount
}

export interface StageAvg {
  kind: SlaKind
  no: number
  label: string
  // Batas rata-rata (tahap 3 bergantung kategori/estimasi tiap ticket).
  limit: number
  avg: number
  count: number
  over: number
}

export interface SlaReport {
  generatedAt: string
  from: string
  to: string
  scope: 'all' | 'mine'
  project: string
  rows: ReportRow[]
  groups: ReportGroup[]
  stageAvg: StageAvg[]
  // Ticket yang riwayatnya gagal diambil.
  missingLogs: number
  // Ticket Test-Passed yang belum punya Tanggal Deploy (tahap 6 belum dihitung).
  unscheduled: number
}

const zero = (): KindCount => ({ tickets: 0, breaches: 0, breachedTickets: 0, testFailed: 0 })

const add = (a: KindCount, b: KindCount) => {
  a.tickets += b.tickets
  a.breaches += b.breaches
  a.breachedTickets += b.breachedTickets
  a.testFailed += b.testFailed
}

// Status 1..n: perubahan status berurutan, diawali "Assigned" pada Assign Time (Redmine tidak punya status Assigned).
export function statusSequence(issue: RmIssue, s: SlaSettings, assignTime: string | null): ReportStatus[] {
  const created = Date.parse(issue.createdOn)
  const list: { name: string; t: number; at: string }[] = []
  if (assignTime) {
    const t = Math.max(Date.parse(assignTime), created)
    list.push({ name: 'Assigned', t, at: new Date(t).toISOString() })
  }
  for (const e of issue.log ?? []) {
    if (e.field !== 'status') continue
    const t = Date.parse(e.at)
    if (!Number.isNaN(t)) list.push({ name: e.to, t: Math.max(t, created), at: e.at })
  }
  list.sort((a, b) => a.t - b.t)
  let prev = created
  return list.map((x) => {
    const minutes = Math.round(workMinutes(prev, x.t, s))
    prev = x.t
    return { name: x.name, at: x.at, minutes }
  })
}

export function buildReport(
  issues: RmIssue[],
  s: SlaSettings,
  now: number,
  groupIds: readonly number[],
  meta: Pick<SlaReport, 'from' | 'to' | 'scope' | 'project'>
): SlaReport {
  // Laporan mengikuti pedoman apa adanya: aturan tambahan "kerjakan satu per satu" tidak dipakai.
  const sla: SlaSettings = { ...s, queueOne: false }
  const rows: ReportRow[] = []
  const groups = new Map<number, ReportGroup>()
  const stageMap = new Map<string, { kind: SlaKind; no: number; label: string; limit: number; sum: number; count: number; over: number }>()
  let missingLogs = 0

  for (const i of issues) {
    const kind: ReportKind = slaKind(i.tracker) ?? 'other'
    const hasLog = i.log !== undefined
    if (!hasLog && kind !== 'other') missingLogs++
    const r = kind === 'other' || !hasLog ? null : evaluateSla(i, i.log, sla, now, groupIds)
    const assignTime = r?.assignTime ?? null
    const dep = (i.log ?? []).find((e) => e.field === 'status' && /^deployed$/i.test(e.to.trim()))
    const row: ReportRow = {
      id: i.id,
      projectId: i.projectId,
      project: i.projectName,
      subject: i.subject,
      assignee: i.assignedTo?.name ?? '',
      tracker: i.tracker,
      kind,
      status: i.status.name,
      priority: i.priority.name,
      updated: i.updatedOn,
      startDate: i.startDate,
      dueDate: i.dueDate,
      doneRatio: i.doneRatio,
      estimated: i.estimatedHours,
      created: i.createdOn,
      category: r?.category.label ?? '',
      assignTime,
      deployTime: r?.deployTime ?? null,
      statuses: hasLog ? statusSequence(i, sla, assignTime) : [],
      deployed: dep ? `${dep.from} → ${dep.to}${dep.by ? ` · ${dep.by}` : ''}` : '',
      testFailed: r?.testFailed ?? 0,
      totalMinutes: r?.totalMinutes ?? null,
      workMinutes: r?.workMinutes ?? null,
      breaches: r?.breaches ?? 0,
      unscheduled: r?.active?.unscheduled ?? false,
      hasLog
    }
    rows.push(row)

    let g = groups.get(i.projectId)
    if (!g) {
      g = {
        projectId: i.projectId,
        project: i.projectName,
        counts: { support: zero(), bug: zero(), dev: zero(), other: zero() },
        total: zero()
      }
      groups.set(i.projectId, g)
    }
    const c: KindCount = { tickets: 1, breaches: row.breaches, breachedTickets: row.breaches > 0 ? 1 : 0, testFailed: row.testFailed }
    add(g.counts[kind], c)
    add(g.total, c)

    // Rata-rata hanya dari tahapan yang sudah selesai, tidak dilewati, punya batas, dan benar-benar dihitung
    // (Test-Passed → Deployed tanpa jadwal deploy bernilai 0 menit dan akan menurunkan rata-rata).
    for (const st of r?.stages ?? []) {
      if (st.end === null || st.skipped || st.limit === null || st.unscheduled) continue
      const key = `${r!.kind}:${st.no}`
      const a = stageMap.get(key) ?? { kind: r!.kind, no: st.no, label: st.label, limit: 0, sum: 0, count: 0, over: 0 }
      a.limit += st.limit
      a.sum += st.minutes
      a.count++
      if (st.over) a.over++
      stageMap.set(key, a)
    }
  }

  const kindOrder = (k: ReportKind) => REPORT_KINDS.indexOf(k)
  rows.sort((a, b) => a.project.localeCompare(b.project) || kindOrder(a.kind) - kindOrder(b.kind) || a.id - b.id)
  const stageAvg: StageAvg[] = [...stageMap.values()]
    .map((a) => ({ kind: a.kind, no: a.no, label: a.label, limit: a.limit / a.count, avg: a.sum / a.count, count: a.count, over: a.over }))
    .sort((a, b) => kindOrder(a.kind) - kindOrder(b.kind) || a.no - b.no)

  return {
    generatedAt: new Date(now).toISOString(),
    ...meta,
    rows,
    groups: [...groups.values()].sort((a, b) => a.project.localeCompare(b.project)),
    stageAvg,
    missingLogs,
    unscheduled: rows.filter((x) => x.unscheduled).length
  }
}
