import { describe, expect, it } from 'vitest'
import { buildReport, checkReportRequest, statusSequence } from './slaReport'
import { DEFAULT_REDMINE_SETTINGS, type RmIssue, type SlaEvent, type SlaSettings } from './types'

const S: SlaSettings = DEFAULT_REDMINE_SETTINGS.sla
// 23 Nov 2026 = Senin, waktu lokal.
const at = (day: number, h: number, m = 0) => new Date(2026, 10, day, h, m).getTime()
const iso = (day: number, h: number, m = 0) => new Date(at(day, h, m)).toISOString()
const st = (day: number, h: number, m: number, from: string, to: string, by = 'Dev'): SlaEvent => ({ at: iso(day, h, m), field: 'status', from, to, by })
const asg = (day: number, h: number, m: number, to = '5', from = ''): SlaEvent => ({ at: iso(day, h, m), field: 'assignee', from, to, by: 'Lead' })

function issue(p: Partial<RmIssue> = {}): RmIssue {
  return {
    id: 1,
    subject: 'x',
    description: '',
    projectId: 1,
    projectName: '32.05 - CIANJUR KAB.',
    tracker: 'Support',
    trackerId: 3,
    status: { id: 5, name: 'Closed' },
    priority: { id: 2, name: 'Normal' },
    author: 'a',
    assignedTo: { id: 5, name: 'Budi' },
    mine: false,
    startDate: '2026-11-23',
    dueDate: null,
    doneRatio: 100,
    estimatedHours: null,
    createdOn: iso(23, 9),
    updatedOn: iso(23, 10),
    version: '',
    versionId: null,
    product: '',
    points: '',
    deployDate: '',
    deployTime: '',
    testFailedCycle: 0,
    fields: [],
    ...p
  }
}

const meta = { from: '2026-11-01', to: '2026-11-30', scope: 'all' as const, project: 'v-tax-implementation' }

describe('laporan SLA', () => {
  it('urutan status diawali Assigned dengan durasi menit kerja dari status sebelumnya', () => {
    const i = issue({ log: [asg(23, 9, 5), st(23, 9, 12, 'New', 'In Progress'), st(23, 9, 40, 'In Progress', 'Closed')] })
    expect(statusSequence(i, S, iso(23, 9, 5))).toEqual([
      { name: 'Assigned', at: iso(23, 9, 5), minutes: 5 },
      { name: 'In Progress', at: iso(23, 9, 12), minutes: 7 },
      { name: 'Closed', at: iso(23, 9, 40), minutes: 28 }
    ])
  })

  it('ringkasan per daerah × tracker, Test Failed, dan rata-rata tahapan', () => {
    const ok = issue({ id: 1, log: [asg(23, 9, 5), st(23, 9, 12, 'New', 'In Progress'), st(23, 9, 20, 'In Progress', 'Closed')] })
    // Support lewat: In Progress → Closed 40 menit (batas 15).
    const late = issue({ id: 2, log: [asg(23, 9, 2), st(23, 9, 5, 'New', 'In Progress'), st(23, 9, 45, 'In Progress', 'Closed')] })
    const dev = issue({
      id: 3,
      projectId: 2,
      projectName: '53.10 - ENDE KAB.',
      tracker: 'Enhancement',
      estimatedHours: 1,
      log: [
        asg(23, 9, 0),
        st(23, 9, 5, 'New', 'In Progress'),
        st(23, 10, 0, 'In Progress', 'Ready to test'),
        st(23, 10, 5, 'Ready to test', 'Testing'),
        st(23, 10, 10, 'Testing', 'Test-Failed'),
        st(23, 10, 15, 'Test-Failed', 'In Progress'),
        st(23, 10, 45, 'In Progress', 'Ready to test')
      ],
      status: { id: 17, name: 'Ready to test' }
    })
    const meeting = issue({ id: 4, tracker: 'Meeting' })
    const noLog = issue({ id: 5, log: undefined })
    const r = buildReport([dev, late, ok, meeting, noLog], S, at(24, 9), [], meta)

    expect(r.groups.map((g) => g.project)).toEqual(['32.05 - CIANJUR KAB.', '53.10 - ENDE KAB.'])
    const cianjur = r.groups[0]!
    expect(cianjur.counts.support).toEqual({ tickets: 3, breaches: 1, breachedTickets: 1, testFailed: 0 })
    expect(cianjur.counts.other.tickets).toBe(1)
    expect(cianjur.total.tickets).toBe(4)
    // Tahap Ready to test → Testing masih berjalan sejak 10:45 dan sudah lewat 10 menit saat laporan disusun.
    expect(r.groups[1]!.counts.dev).toMatchObject({ tickets: 1, testFailed: 1, breaches: 1 })
    expect(r.missingLogs).toBe(1)

    // Baris: urut daerah, lalu jenis tracker, lalu nomor.
    expect(r.rows.map((x) => x.id)).toEqual([1, 2, 5, 4, 3])
    const devRow = r.rows.find((x) => x.id === 3)!
    expect(devRow.testFailed).toBe(1)
    expect(devRow.statuses.map((x) => x.name)).toEqual(['Assigned', 'In Progress', 'Ready to test', 'Testing', 'Test-Failed', 'In Progress', 'Ready to test'])
    expect(devRow.category).toBe('Enhancement Minor')
    expect(r.rows.find((x) => x.id === 5)!.hasLog).toBe(false)

    // Tahap 3 Support: (8 + 40) / 2 = 24 menit, batas 15.
    const s3 = r.stageAvg.find((x) => x.kind === 'support' && x.no === 3)!
    expect(s3).toMatchObject({ avg: 24, limit: 15, count: 2, over: 1 })
    // Tahap 3 Enhancement dua siklus: 55 dan 30 menit, batas 60 (estimasi 1 jam).
    expect(r.stageAvg.find((x) => x.kind === 'dev' && x.no === 3)).toMatchObject({ avg: 42.5, limit: 60, count: 2 })
  })

  it('Test-Passed → Deployed tanpa jadwal deploy tidak ikut rata-rata tahapan dan ditandai belum dijadwalkan', () => {
    const base = [
      asg(23, 9, 0),
      st(23, 9, 0, 'New', 'In Progress'),
      st(23, 10, 0, 'In Progress', 'Ready to test'),
      st(23, 10, 5, 'Ready to test', 'Testing'),
      st(23, 10, 10, 'Testing', 'Test-Passed')
    ]
    const dev = { tracker: 'Enhancement', trackerId: 9, estimatedHours: 2 }
    // Terjadwal 10:10, deploy 10:50 → 40 menit (lewat 30).
    const sched = issue({ id: 1, ...dev, status: { id: 13, name: 'Deployed' }, deployDate: '2026-11-23', deployTime: '10:10', log: [...base, st(23, 10, 50, 'Test-Passed', 'Deployed')] })
    // Deployed tanpa jadwal: tahap 6 = 0 menit, tidak boleh masuk rata-rata.
    const free = issue({ id: 2, ...dev, status: { id: 13, name: 'Deployed' }, log: [...base, st(23, 11, 0, 'Test-Passed', 'Deployed')] })
    // Masih Test-Passed tanpa jadwal.
    const wait = issue({ id: 3, ...dev, status: { id: 11, name: 'Test-Passed' }, log: base })
    const r = buildReport([sched, free, wait], S, at(24, 9), [], meta)
    expect(r.stageAvg.find((x) => x.kind === 'dev' && x.no === 6)).toMatchObject({ avg: 40, count: 1, over: 1 })
    expect(r.rows.map((x) => [x.id, x.unscheduled])).toEqual([
      [1, false],
      [2, false],
      [3, true]
    ])
    expect(r.unscheduled).toBe(1)
  })

  it('validasi permintaan', () => {
    const ok = { project: 'v-tax-implementation', from: '2026-11-01', to: '2026-11-30', scope: 'all' as const }
    expect(checkReportRequest(ok)).toBeNull()
    expect(checkReportRequest({ ...ok, project: '126' })).toBeNull()
    expect(checkReportRequest({ ...ok, project: '../x' })).not.toBeNull()
    expect(checkReportRequest({ ...ok, from: '2026-12-01' })).not.toBeNull()
    expect(checkReportRequest({ ...ok, from: '2025-01-01' })).not.toBeNull()
  })
})
