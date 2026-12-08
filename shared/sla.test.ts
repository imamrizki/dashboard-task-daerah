import { describe, expect, it } from 'vitest'
import { normalizeLog, sanitizeSla } from './redmine'
import { evaluateSla, inProgressNow, priorityRank, queueByIssue, fmtMinutes, parseEstimate, slaBadge, slaCategory, slaEvents, slaKind, workMinutes } from './sla'
import { buildRows, sumPoints } from '../src/lib/tasks'
import { DEFAULT_REDMINE_SETTINGS, type RmIssue, type SlaEvent, type SlaSettings } from './types'

const S: SlaSettings = DEFAULT_REDMINE_SETTINGS.sla
// 23 Nov 2026 = Senin. Waktu lokal agar tidak bergantung zona waktu mesin.
const at = (day: number, h: number, m = 0) => new Date(2026, 10, day, h, m).getTime()
const iso = (day: number, h: number, m = 0) => new Date(at(day, h, m)).toISOString()

function issue(p: Partial<RmIssue> = {}): RmIssue {
  return {
    id: 1,
    subject: 'x',
    description: '',
    projectId: 1,
    projectName: 'P',
    tracker: 'Support',
    trackerId: 3,
    status: { id: 1, name: 'New' },
    priority: { id: 2, name: 'Normal' },
    author: 'a',
    assignedTo: null,
    mine: true,
    startDate: null,
    dueDate: null,
    doneRatio: 0,
    estimatedHours: null,
    createdOn: iso(23, 9),
    updatedOn: iso(23, 9),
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
const st = (day: number, h: number, m: number, from: string, to: string, by = 'Dev'): SlaEvent => ({ at: iso(day, h, m), field: 'status', from, to, by })
const asg = (day: number, h: number, m: number, to = '5', from = ''): SlaEvent => ({ at: iso(day, h, m), field: 'assignee', from, to, by: 'Lead' })
const pri = (day: number, h: number, m: number, from: string, to: string): SlaEvent => ({ at: iso(day, h, m), field: 'priority', from, to, by: 'Lead' })
// Id pengguna "saya" pada data uji (sama dengan bawaan asg()).
const ME = 5

describe('workMinutes', () => {
  it('menghitung jam kerja, istirahat, akhir pekan, dan hari libur', () => {
    expect(workMinutes(at(23, 9), at(23, 11), S)).toBe(120)
    expect(workMinutes(at(23, 11, 30), at(23, 13, 30), S)).toBe(60)
    // Jumat 27 Nov 16:00 → Senin 30 Nov 09:00
    expect(workMinutes(at(27, 16), at(30, 9), S)).toBe(120)
    expect(workMinutes(at(24, 16), at(26, 9), { ...S, holidays: ['2026-11-25'] })).toBe(120)
    // Di luar jam kerja tidak dihitung; tanpa istirahat sehari 9 jam.
    expect(workMinutes(at(23, 18), at(23, 22), S)).toBe(0)
    expect(workMinutes(at(23, 0), at(24, 0), { ...S, breakStart: '', breakEnd: '' })).toBe(540)
    // Shift: Sabtu dihitung.
    expect(workMinutes(at(28, 8), at(28, 10), { ...S, workDays: [0, 1, 2, 3, 4, 5, 6] })).toBe(120)
  })

  it('format durasi', () => {
    expect(fmtMinutes(45)).toBe('45 mnt')
    expect(fmtMinutes(125)).toBe('2 j 5 mnt')
    expect(fmtMinutes(600)).toBe('1 hr 2 j')
  })
})

describe('kategori', () => {
  it('jenis tracker', () => {
    expect(slaKind('Support')).toBe('support')
    expect(slaKind('Bug Fix')).toBe('bug')
    expect(slaKind('Enhancement')).toBe('dev')
    expect(slaKind('Development')).toBe('dev')
    expect(slaKind('Meeting')).toBeNull()
  })

  it('membaca Estimasi Waktu Pengerjaan', () => {
    expect(parseEstimate('30 Menit')).toBe(30)
    expect(parseEstimate('1 Jam')).toBe(60)
    expect(parseEstimate('1,5 jam')).toBe(90)
    expect(parseEstimate('1 Jam 30 Menit')).toBe(90)
    expect(parseEstimate('2 Hari', S)).toBe(960)
    expect(parseEstimate('45')).toBe(45)
    expect(parseEstimate('')).toBeNull()
    expect(parseEstimate('-')).toBeNull()
  })

  it('Support dari Estimasi pengerjaan (cadangan 15/60 menit); Enhancement dari Estimasi waktu lalu Poin', () => {
    const kat = (v: string) => issue({ fields: [{ id: 9, name: 'Kategori Task', value: v }] })
    expect(slaCategory(kat('Permintaan Tarikan Data'), 'support', S).limit).toBe(60)
    expect(slaCategory(kat('Perubahan Data'), 'support', S).limit).toBe(15)
    const sup = issue({
      fields: [
        { id: 34, name: 'Tipe Task', value: 'Insiden Data' },
        { id: 24, name: 'Estimasi Waktu Pengerjaan', value: '30 Menit' }
      ]
    })
    expect(slaCategory(sup, 'support', S)).toMatchObject({ label: 'Insiden Data', limit: 30 })
    expect(slaCategory(issue({ estimatedHours: 4 }), 'dev', S)).toMatchObject({ label: 'Enhancement Minor', limit: 240 })
    expect(slaCategory(issue({ estimatedHours: 8 }), 'dev', S)).toMatchObject({ label: 'Enhancement Medium', limit: 480 })
    expect(slaCategory(issue({ estimatedHours: 30 }), 'dev', S)).toMatchObject({ label: 'Enhancement Major', limit: 1800 })
    expect(slaCategory(issue({ points: '3' }), 'dev', S).limit).toBeNull()
    expect(slaCategory(issue({ points: '3' }), 'dev', { ...S, poinMinorMax: 2, poinMediumMax: 5 })).toMatchObject({ label: 'Enhancement Medium' })
  })
})

describe('evaluateSla', () => {
  it('Support selesai dalam batas', () => {
    const r = evaluateSla(
      issue({ status: { id: 5, name: 'Closed' } }),
      [asg(23, 9, 5), st(23, 9, 12, 'New', 'In Progress'), st(23, 9, 25, 'In Progress', 'Closed')],
      S,
      at(23, 12)
    )!
    expect(r.stages.map((x) => [x.no, Math.round(x.minutes), x.over])).toEqual([
      [1, 5, false],
      [2, 7, false],
      [3, 13, false]
    ])
    expect(r.state).toBe('met')
    expect(r.totalMinutes).toBe(25)
    expect(r.assignTime).toBe(iso(23, 9, 5))
  })

  it('Bug Fix: tahap 3 berakhir saat Ready to test, Resolved sesudahnya hanya untuk Total Waktu (#145557)', () => {
    const log = [
      asg(24, 8, 51, '149', '248'),
      st(24, 8, 52, 'New', 'In Progress', 'Imam'),
      st(24, 10, 2, 'In Progress', 'Ready to test', 'Imam'),
      st(24, 10, 3, 'Ready to test', 'Testing', 'QA'),
      st(24, 10, 9, 'Testing', 'Test-Passed', 'QA'),
      st(24, 14, 34, 'Test-Passed', 'Resolved', 'Imam')
    ]
    const i = issue({ tracker: 'Bug Fix', createdOn: iso(24, 8, 46), status: { id: 3, name: 'Resolved' } })
    const r = evaluateSla(i, log, S, at(24, 15), [248])!
    expect(r.stages.map((x) => [x.no, Math.round(x.minutes), x.over, x.by])).toEqual([
      [1, 5, false, 'Lead'],
      [2, 1, false, 'Imam'],
      [3, 70, false, 'Imam']
    ])
    expect(r).toMatchObject({ state: 'met', breaches: 0, active: null })
    // Total Waktu tetap sampai Resolved: 08:46 → 14:34 dikurangi istirahat = 288 menit.
    expect(r.totalMinutes).toBe(288)

    // Gagal tes lalu dikerjakan ulang: siklus baru tahap 3, Test Failed tercatat.
    const again = evaluateSla(
      { ...i, status: { id: 2, name: 'In Progress' } },
      [...log.slice(0, 4), st(24, 10, 9, 'Testing', 'Test-Failed', 'QA'), st(24, 10, 20, 'Test-Failed', 'In Progress', 'Imam')],
      S,
      at(24, 10, 50),
      [248]
    )!
    expect(again.testFailed).toBe(1)
    expect(again.active).toMatchObject({ no: 3, cycle: 2, minutes: 30 })
    expect(again.state).toBe('ok')
  })

  it('Test-Passed → Deployed dihitung dari jadwal deploy (Tanggal + Jam Deploy)', () => {
    const base = issue({ tracker: 'Enhancement', estimatedHours: 4, status: { id: 11, name: 'Test-Passed' }, assignedTo: { id: 5, name: 'x' } })
    const log = [
      st(24, 8, 21, 'New', 'In Progress'),
      st(24, 11, 26, 'In Progress', 'Ready to test'),
      st(24, 11, 32, 'Ready to test', 'Testing', 'QA'),
      st(24, 11, 49, 'Testing', 'Test-Passed', 'QA')
    ]
    const sched = { ...base, deployDate: '2026-11-24', deployTime: '16:00:00' }
    // Sebelum jadwal: terjadwal, belum dihitung.
    const wait = evaluateSla(sched, log, S, at(24, 14))!
    expect(wait.state).toBe('scheduled')
    expect(wait.active).toMatchObject({ no: 6, minutes: 0, limit: 30, scheduled: iso(24, 16), role: 'deploy', mine: true })
    expect(slaBadge(wait, S).text).toBe('Jadwal deploy 24/11 16:00')
    // Sesudah jadwal: 30 menit sejak 16:00.
    expect(evaluateSla(sched, log, S, at(24, 16, 20))).toMatchObject({ state: 'ok', remaining: 10 })
    expect(evaluateSla(sched, log, S, at(24, 16, 26))).toMatchObject({ state: 'warn', remaining: 4 })
    expect(evaluateSla(sched, log, S, at(24, 16, 45))).toMatchObject({ state: 'over', remaining: -15 })
    // Deploy tepat waktu: tahap 6 = 10 menit.
    const done = evaluateSla(
      { ...sched, status: { id: 13, name: 'Deployed' } },
      [...log, st(24, 16, 10, 'Test-Passed', 'Deployed', 'Imam')],
      S,
      at(24, 16, 30)
    )!
    expect(done.stages.find((x) => x.no === 6)).toMatchObject({ minutes: 10, over: false, start: iso(24, 16) })

    // Jam "Bebas": batas sampai akhir jam kerja di tanggal deploy (11:49 → 17:00 = 251 menit kerja).
    const bebas = evaluateSla({ ...base, deployDate: '2026-11-24', deployTime: 'Bebas' }, log, S, at(24, 15))!
    expect(bebas.active).toMatchObject({ no: 6, limit: 251, scheduled: null })
    expect(bebas.state).toBe('ok')
    // Tanggal deploy besok: menunggu sampai jam kerja dimulai.
    expect(evaluateSla({ ...base, deployDate: '2026-11-25', deployTime: '' }, log, S, at(24, 15))).toMatchObject({ state: 'scheduled' })
    // Tanpa jadwal (Tanggal Deploy kosong): belum dihitung sampai jadwal deploy diisi.
    const none = evaluateSla(base, log, S, at(25, 13, 30))!
    expect(none.state).toBe('unscheduled')
    expect(none.active).toMatchObject({ no: 6, minutes: 0, unscheduled: true, over: false })
    expect(slaBadge(none, S).text).toBe('Belum dijadwalkan deploy')
    // Deployed tanpa jadwal: tahap 6 tidak dibebankan.
    const doneNone = evaluateSla({ ...base, status: { id: 13, name: 'Deployed' } }, [...log, st(25, 10, 0, 'Test-Passed', 'Deployed', 'Imam')], S, at(25, 11))!
    expect(doneNone.stages.find((x) => x.no === 6)).toMatchObject({ minutes: 0, over: false, unscheduled: true })
  })

  it('Bug Fix lewat 120 menit', () => {
    const r = evaluateSla(
      issue({ tracker: 'Bug Fix', status: { id: 3, name: 'Resolved' } }),
      [asg(23, 9, 0), st(23, 9, 5, 'New', 'In Progress'), st(23, 13, 15, 'In Progress', 'Resolved')],
      S,
      at(24, 9)
    )!
    expect(r.stages[2]).toMatchObject({ minutes: 190, limit: 120, over: true })
    expect(r).toMatchObject({ state: 'missed', breaches: 1 })
  })

  it('tahapan berjalan: sisa, hampir habis, dan lewat', () => {
    const i = issue({ status: { id: 2, name: 'In Progress' }, assignedTo: { id: 5, name: 'x' } })
    const log = [st(23, 9, 0, 'New', 'In Progress')]
    expect(evaluateSla(i, log, S, at(23, 9, 5))).toMatchObject({ state: 'ok', remaining: 10 })
    expect(evaluateSla(i, log, S, at(23, 9, 13))).toMatchObject({ state: 'warn' })
    const over = evaluateSla(i, log, S, at(23, 9, 20))!
    expect(over).toMatchObject({ state: 'over', remaining: -5 })
    // Assignee sejak dibuat dan langsung In Progress: tahap 1 dan 2 bernilai 0.
    expect(over.stages.slice(0, 2).map((x) => x.minutes)).toEqual([0, 0])
  })

  it('status yang dilewati ditandai dan status jeda tidak dihitung', () => {
    const i = issue({ status: { id: 2, name: 'In Progress' } })
    const r = evaluateSla(
      i,
      [st(23, 9, 10, 'New', 'In Progress'), st(23, 9, 12, 'In Progress', 'Pending'), st(23, 11, 0, 'Pending', 'In Progress')],
      S,
      at(23, 11, 5)
    )!
    expect(r.stages[1]).toMatchObject({ no: 2, skipped: true })
    expect(Math.round(r.active!.minutes)).toBe(7)
    const paused = evaluateSla(i, [st(23, 9, 10, 'New', 'In Progress'), st(23, 9, 12, 'In Progress', 'Feedback')], S, at(23, 15))!
    expect(paused).toMatchObject({ state: 'paused' })
    expect(Math.round(paused.active!.minutes)).toBe(2)
  })

  it('Enhancement dengan siklus Test-Failed dinilai per siklus', () => {
    const i = issue({ tracker: 'Enhancement', estimatedHours: 2, status: { id: 5, name: 'Closed' }, assignedTo: { id: 5, name: 'x' } })
    const log = [
      st(23, 9, 0, 'New', 'In Progress'),
      st(23, 10, 0, 'In Progress', 'Ready to test'),
      st(23, 10, 5, 'Ready to test', 'Testing'),
      st(23, 10, 30, 'Testing', 'Test-Failed'),
      st(23, 13, 0, 'Test-Failed', 'In Progress'),
      st(23, 14, 0, 'In Progress', 'Ready to test'),
      st(23, 14, 5, 'Ready to test', 'Testing'),
      st(23, 14, 10, 'Testing', 'Test-Passed'),
      st(23, 14, 20, 'Test-Passed', 'Deployed'),
      st(23, 14, 25, 'Deployed', 'Closed')
    ]
    const r = evaluateSla(i, log, S, at(24, 9))!
    expect(r.testFailed).toBe(1)
    const c2 = r.stages.filter((x) => x.cycle === 2).map((x) => x.no)
    expect(c2).toEqual([3, 4, 5, 6, 7])
    // Siklus 1: Testing → Test-Failed 25 menit melebihi 10 menit.
    expect(r.stages.find((x) => x.cycle === 1 && x.no === 5)).toMatchObject({ minutes: 25, over: true })
    // Pelanggaran ada di tahap tester, jadi bagi developer task ini tetap tercapai.
    expect(r).toMatchObject({ state: 'met', breaches: 1, myBreaches: 0, finished: true })
    expect(evaluateSla(i, log, { ...S, myRoles: ['qa'] }, at(24, 9))).toMatchObject({ state: 'missed', myBreaches: 1 })
    expect(r.deployTime).toBe(iso(23, 14, 20))
    expect(r.workMinutes).toBe(245) // 09:00 → 14:05 (305 menit) dikurangi istirahat 60 menit
  })

  it('pelanggaran dipisah per penanggung jawab: tahap tester/deploy tidak dihitung untuk developer', () => {
    const i = issue({ tracker: 'Enhancement', estimatedHours: 4, status: { id: 11, name: 'Test-Passed' }, assignedTo: { id: 5, name: 'x' }, deployDate: '2026-11-23', deployTime: '15:00' })
    const log = [
      st(23, 9, 0, 'New', 'In Progress'),
      st(23, 10, 0, 'In Progress', 'Ready to test'),
      st(23, 15, 0, 'Ready to test', 'Testing', 'Tester'),
      st(23, 15, 5, 'Testing', 'Test-Passed', 'Tester')
    ]
    const r = evaluateSla(i, log, { ...S, myRoles: ['dev'] }, at(24, 9))!
    expect(r.stages.map((x) => [x.no, x.role, x.mine])).toEqual([
      [1, 'assign', false],
      [2, 'dev', true],
      [3, 'dev', true],
      [4, 'qa', false],
      [5, 'qa', false],
      [6, 'deploy', false]
    ])
    // Tahap 4 (tester) dan tahap 6 (deploy, berjalan) lewat, tetapi bukan peran developer.
    expect(r.stages[3]).toMatchObject({ over: true, by: 'Tester' })
    expect(r).toMatchObject({ breaches: 2, myBreaches: 0, activeMine: false, state: 'over' })
    expect(slaBadge(r, S)).toMatchObject({ cls: 'badge-colo' })
    expect(slaBadge(r, S).text).toMatch(/^Deployment · lewat/)
    // Bila developer juga bertugas deploy, tahap 6 ikut dihitung.
    const withDeploy = evaluateSla(i, log, { ...S, myRoles: ['dev', 'deploy'] }, at(24, 9))!
    expect(withDeploy).toMatchObject({ myBreaches: 1, activeMine: true })
    expect(slaBadge(withDeploy, S).cls).toBe('badge-bad')
  })

  it('Assign Time dihitung saat dipindah dari grup (antrean tim) ke orang, bukan saat masuk antrean', () => {
    const GROUP = 77
    // Dibuat Senin 09:00 langsung ke grup "Team PDL Retribusi", baru dipindah ke developer Rabu 10:00.
    const i = issue({ tracker: 'Enhancement', estimatedHours: 4, status: { id: 2, name: 'In Progress' }, assignedTo: { id: 5, name: 'Imam' } })
    const log = [asg(25, 10, 0, '5', String(GROUP)), st(25, 10, 5, 'New', 'In Progress')]
    const r = evaluateSla(i, log, S, at(25, 10, 30), [GROUP])!
    expect(r.assignTime).toBe(iso(25, 10, 0))
    // Tahap 1 (penugasan) menanggung waktu antre; tahap 2 developer hanya 5 menit.
    expect(r.stages.slice(0, 2).map((x) => [x.role, Math.round(x.minutes), x.over])).toEqual([
      ['assign', 1020, true], // Senin 7 j + Selasa 8 j + Rabu 2 j
      ['dev', 5, false]
    ])
    expect(r.myBreaches).toBe(0)
    // Tanpa info grup, perpindahan dari grup dianggap sudah ditugaskan sejak dibuat (perilaku lama).
    expect(evaluateSla(i, log, S, at(25, 10, 30))!.assignTime).toBe(iso(23, 9))

    // Masih di antrean grup: tahap 1 berjalan, milik penugasan (bukan developer).
    const queued = issue({ tracker: 'Enhancement', assignedTo: { id: GROUP, name: 'Team PDL Retribusi' }, mine: false })
    const q = evaluateSla(queued, [], S, at(23, 10), [GROUP])!
    expect(q.active).toMatchObject({ no: 1, role: 'assign', mine: false })
    expect(q.assignTime).toBeNull()
  })

  it('kerjakan satu per satu: waktu antre selama task lain In Progress tidak dihitung', () => {
    // Task A In Progress 09:00–11:00 (estimasi 2 jam). Task B (Normal) ditugaskan ke saya 09:30 dan masih New.
    const a = issue({ id: 10, tracker: 'Enhancement', estimatedHours: 2, status: { id: 17, name: 'Ready to test' }, assignedTo: { id: 5, name: 'x' } })
    a.log = [st(23, 9, 0, 'New', 'In Progress'), st(23, 11, 0, 'In Progress', 'Ready to test')]
    const b = issue({ id: 11, tracker: 'Enhancement', estimatedHours: 2, assignedTo: { id: 5, name: 'x' }, createdOn: iso(23, 9, 30) })
    b.log = [asg(23, 9, 30)]
    const evalB = (t: number, s = S) => evaluateSla(b, b.log, s, t, [], queueByIssue([a, b], ME, s, t).get(11)?.intervals)!

    // 10:30: A masih In Progress → B antre, belum ada menit terhitung.
    expect(evalB(at(23, 10, 30))).toMatchObject({ state: 'queued', remaining: 10 })
    expect(evalB(at(23, 10, 30)).active).toMatchObject({ no: 2, queued: true, minutes: 0, excluded: 60 })
    // 11:05: A sudah Ready to test → B baru mulai dihitung (5 menit).
    expect(evalB(at(23, 11, 5))).toMatchObject({ state: 'ok', remaining: 5 })
    // 11:20: lewat 10 menit sejak A selesai.
    expect(evalB(at(23, 11, 20))).toMatchObject({ state: 'over' })
    // Aturan dimatikan: dihitung sejak 09:30 seperti pedoman.
    expect(evalB(at(23, 10, 30), { ...S, queueOne: false })).toMatchObject({ state: 'over', remaining: -50 })
    // Task A sendiri tidak antre.
    expect(queueByIssue([a, b], ME, S, at(23, 12)).get(10)).toBeUndefined()
  })

  it('Rejected menghentikan hitungan; tracker di luar pedoman dan riwayat belum diambil = null', () => {
    const r = evaluateSla(issue({ status: { id: 6, name: 'Rejected' } }), [st(23, 9, 30, 'New', 'Rejected')], S, at(24, 9))!
    expect(r.active).toBeNull()
    expect(r.finished).toBe(true)
    expect(evaluateSla(issue({ tracker: 'Meeting' }), [], S, at(23, 10))).toBeNull()
    expect(evaluateSla(issue(), undefined, S, at(23, 10))).toBeNull()
  })
})

describe('data pendukung', () => {
  it('normalizeLog mengambil perubahan status/assignee berurutan, nama status di-resolve', () => {
    const raw = [
      {
        id: 2,
        user: { id: 7, name: 'Budi  Dev' },
        created_on: '2026-11-23T03:00:00Z',
        details: [{ property: 'attr', name: 'status_id', old_value: '1', new_value: '2' }]
      },
      {
        id: 1,
        created_on: '2026-11-23T02:00:00Z',
        details: [
          { property: 'attr', name: 'assigned_to_id', old_value: null, new_value: '5' },
          { property: 'cf', name: '7', old_value: '', new_value: 'x' }
        ]
      }
    ]
    expect(
      normalizeLog(raw, [
        { id: 1, name: 'New', closed: false },
        { id: 2, name: 'In Progress', closed: false }
      ])
    ).toEqual([
      { at: '2026-11-23T02:00:00Z', field: 'assignee', from: '', to: '5', by: '' },
      { at: '2026-11-23T03:00:00Z', field: 'status', from: 'New', to: 'In Progress', by: 'Budi Dev' }
    ])
  })

  it('sanitizeSla: nilai rusak kembali ke bawaan, istirahat di luar jam kerja dihapus', () => {
    expect(sanitizeSla(undefined)).toEqual(S)
    const r = sanitizeSla({
      workStart: '25:00',
      workDays: [9, 1, 1],
      breakStart: '18:00',
      breakEnd: '19:00',
      holidays: ['2026-12-25', 'x'],
      warnPercent: 5,
      poinMinorMax: 3
    })
    expect(r).toMatchObject({ workStart: '08:00', workDays: [1], breakStart: '', breakEnd: '', holidays: ['2026-12-25'], warnPercent: 80, poinMinorMax: 3 })
  })

  it('notifikasi SLA sekali per tahapan, hanya task giliran saya', () => {
    // Task tiruan bertracker Support, jadi peran Support yang dipilih.
    const settings = { ...DEFAULT_REDMINE_SETTINGS, sla: { ...S, myRoles: ['support' as const] } }
    const mine = issue({ status: { id: 2, name: 'In Progress' }, assignedTo: { id: 5, name: 'x' }, log: [st(23, 9, 0, 'New', 'In Progress')] })
    const waiting = { ...mine, id: 2, status: { id: 17, name: 'Ready to test' } }
    const ev = slaEvents([mine, waiting], settings, at(23, 9, 30), {})
    expect(ev.map((e) => [e.issueId, e.urgent])).toEqual([[1, true]])
    expect(slaEvents([mine], settings, at(23, 9, 30), { [ev[0]!.key]: '2026-11-23' })).toEqual([])
    expect(slaEvents([mine], { ...settings, sla: { ...S, notify: false } }, at(23, 9, 30), {})).toEqual([])
    // Peran bawaan (developer): tahapan Support bukan tanggung jawab saya, jadi tidak ada notifikasi.
    expect(slaEvents([mine], DEFAULT_REDMINE_SETTINGS, at(23, 9, 30), {})).toEqual([])
  })

  it('Poin tidak menghitung Bug Fix', () => {
    const rows = buildRows(
      [issue({ points: '3' }), issue({ id: 2, tracker: 'Bug Fix', points: '5' }), issue({ id: 3, tracker: 'Enhancement', points: '2' })],
      [],
      DEFAULT_REDMINE_SETTINGS,
      '2026-11-23'
    )
    expect(sumPoints(rows)).toBe(5)
  })
})

describe('antrean kerjakan satu per satu (prioritas & estimasi)', () => {
  const me = { id: ME, name: 'Saya' }
  // Task Support milik saya: dibuat 08:50, estimasi pengerjaan opsional.
  const task = (id: number, priority: string, extra: Partial<RmIssue> = {}, est = '') =>
    issue({
      id,
      priority: { id, name: priority },
      assignedTo: me,
      createdOn: iso(23, 8, 50),
      fields: est ? [{ id: 1, name: 'Estimasi Waktu Pengerjaan', value: est }] : [],
      ...extra
    })
  const hm = (t: number) => new Date(t).toTimeString().slice(0, 5)
  const spans = (q: ReturnType<typeof queueByIssue>, id: number) => (q.get(id)?.spans ?? []).map((x) => [x.cause, x.other, hm(x.from), hm(x.to)])

  it('urutan prioritas: semua antre di belakang task yang lebih didahulukan (Immediate > Urgent > High > Normal > Low)', () => {
    expect(['Immediate', 'Urgent', 'High', 'Normal', 'Low', 'Lainnya'].map(priorityRank)).toEqual([5, 4, 3, 2, 1, 2])
    // T1 Immediate dikerjakan 09:10–10:00 lalu dioper ke QA. T4 Normal (09:00) dan T6 Normal (di-assign 09:05).
    const t1 = task(1, 'Immediate', { status: { id: 17, name: 'Ready to test' }, assignedTo: { id: 9, name: 'QA' } }, '1 Jam')
    t1.log = [asg(23, 9, 0), st(23, 9, 10, 'New', 'In Progress'), st(23, 10, 0, 'In Progress', 'Ready to test'), asg(23, 10, 0, '9', '5')]
    const t2 = task(2, 'Urgent')
    t2.log = [asg(23, 9, 0)]
    const t3 = task(3, 'High')
    t3.log = [asg(23, 9, 0)]
    const t4 = task(4, 'Normal')
    t4.log = [asg(23, 9, 0)]
    const t5 = task(5, 'Low')
    t5.log = [asg(23, 9, 0)]
    const t6 = task(6, 'Normal')
    t6.log = [asg(23, 9, 5)]
    const now = at(23, 10, 30)
    // T1 sudah dioper ke QA: hanya ada di snapshot.past. Tanpa itu, periode sibuk 09:10–10:00 hilang.
    const q = queueByIssue([t2, t3, t4, t5, t6], ME, S, now)
    const qp = queueByIssue([t2, t3, t4, t5, t6, t1], ME, S, now)
    // Urgent dan High antre di belakang Immediate (menunggu lalu In Progress); sesudahnya Urgent paling didahulukan.
    expect(spans(qp, 2)).toEqual([
      ['behind', 1, '09:00', '09:10'],
      ['busy', 1, '09:10', '10:00']
    ])
    expect(spans(qp, 3)).toEqual([
      ['behind', 1, '09:00', '09:10'],
      ['busy', 1, '09:10', '10:00'],
      ['behind', 2, '10:00', '10:30']
    ])
    expect(spans(qp, 4)).toEqual([
      ['behind', 1, '09:00', '09:10'],
      ['busy', 1, '09:10', '10:00'],
      ['behind', 2, '10:00', '10:30']
    ])
    expect(spans(q, 4)).toEqual([['behind', 2, '09:00', '10:30']])
    // T6 sama-sama Normal tetapi di-assign lebih akhir: antre sejak di-assign.
    expect(qp.get(6)?.intervals).toEqual([[at(23, 9, 5), now]])
    expect(qp.get(5)?.intervals).toEqual([[at(23, 9, 0), now]])

    const r4 = evaluateSla(t4, t4.log, S, now, [], qp.get(4)?.intervals)!
    expect(r4).toMatchObject({ state: 'queued', remaining: 10 })
    expect(r4.active).toMatchObject({ no: 2, queued: true, minutes: 0 })
    // Urgent dihitung sejak T1 keluar dari In Progress (10:00): 30 menit dari batas 10 menit.
    expect(evaluateSla(t2, t2.log, S, now, [], qp.get(2)?.intervals)).toMatchObject({ state: 'over', remaining: -20 })
  })

  it('kasus #146103/#146105: Urgent di-assign selagi Urgent lain dikerjakan dihitung mulai task itu selesai', () => {
    // A (Urgent) di-assign 10:25, In Progress 10:29, Ready to test 10:50. B (Urgent) di-assign 10:27, In Progress 10:51.
    const a = task(1, 'Urgent', { status: { id: 17, name: 'Ready to test' } }, '')
    a.estimatedHours = 2
    a.tracker = 'Enhancement'
    a.log = [asg(23, 10, 25), st(23, 10, 29, 'New', 'In Progress'), st(23, 10, 50, 'In Progress', 'Ready to test')]
    const b = task(2, 'Urgent', { status: { id: 2, name: 'In Progress' } }, '')
    b.estimatedHours = 2
    b.tracker = 'Enhancement'
    b.log = [asg(23, 10, 27), st(23, 10, 51, 'New', 'In Progress')]
    const now = at(23, 11, 0)
    const q = queueByIssue([a, b], ME, S, now)
    expect(spans(q, 2)).toEqual([
      ['behind', 1, '10:27', '10:29'],
      ['busy', 1, '10:29', '10:50']
    ])
    const r = evaluateSla(b, b.log, S, now, [], q.get(2)?.intervals)!
    expect(r.stages.find((x) => x.label === 'Assigned → In Progress')).toMatchObject({ minutes: 1, excluded: 23, over: false })

    // Task In Progress berprioritas lebih rendah tidak menahan task yang lebih penting.
    const low = task(3, 'Normal', { status: { id: 2, name: 'In Progress' } }, '4 Jam')
    low.log = [asg(23, 10, 0), st(23, 10, 0, 'New', 'In Progress')]
    const urgent = task(4, 'Urgent')
    urgent.log = [asg(23, 10, 10)]
    expect(queueByIssue([low, urgent], ME, S, now).get(4)).toBeUndefined()
  })

  it('kasus #146122: Assigned → In Progress pribadi dihitung sejak di-assign ke saya; laporan tetap sejak assign pertama', () => {
    // Dibuat 13:52 ter-assign ke Rayyan (orang), dipindah ke grup 248, lalu ke saya 14:01; In Progress 14:26.
    const t = issue({ id: 9, tracker: 'Enhancement', estimatedHours: 2, assignedTo: { id: ME, name: 'Saya' }, status: { id: 2, name: 'In Progress' }, createdOn: iso(23, 13, 52) })
    t.log = [asg(23, 13, 52, '248', '234'), asg(23, 14, 1, '5', '248'), st(23, 14, 26, 'New', 'In Progress')]
    const now = at(23, 14, 30)
    const stage = (meId?: number) => evaluateSla(t, t.log, S, now, [248], [], meId)!.stages.find((x) => x.label === 'Assigned → In Progress')!
    // Pedoman (laporan): sejak assign pertama ke orang (dibuat, 13:52) → 34 menit, lewat.
    expect(stage()).toMatchObject({ minutes: 34, over: true, excluded: 0 })
    // Pemantauan pribadi: sejak di-assign ke saya (14:01) → 25 menit; 9 menit sebelumnya tidak dibebankan.
    expect(stage(ME)).toMatchObject({ minutes: 25, over: true, excluded: 9 })
    // Dibuat langsung untuk saya: tidak ada yang dikecualikan.
    const u = issue({ id: 10, tracker: 'Enhancement', estimatedHours: 2, assignedTo: { id: ME, name: 'Saya' }, createdOn: iso(23, 13, 52) })
    u.log = []
    expect(evaluateSla(u, u.log, S, at(23, 13, 57), [248], [], ME)!.active).toMatchObject({ no: 2, minutes: 5, excluded: 0 })
  })

  it('kasus #145073: task di grup tim yang belum pernah di-assign ke saya bukan pelanggaran saya', () => {
    // Dibuat ke grup 248, dipindah ke orang lain (105), lalu kembali ke grup 248; status masih New.
    const t = issue({ id: 11, tracker: 'Enhancement', estimatedHours: null, assignedTo: { id: 248, name: 'Team PDL' }, createdOn: iso(23, 9, 0) })
    t.log = [asg(23, 9, 7, '105', '248'), asg(24, 9, 0, '248', '105')]
    const now = at(26, 9)
    // Laporan (tanpa meId): mengikuti pedoman, Assign Time = assign pertama ke orang, lewat batas.
    const report = evaluateSla(t, t.log, S, now, [248])!
    expect(report.active).toMatchObject({ no: 2, over: true, mine: true })
    // Pemantauan pribadi: durasi tetap tampil, tetapi milik tim lain dan tidak dihitung sebagai pelanggaran saya.
    const mine = evaluateSla(t, t.log, S, now, [248], [], ME)!
    expect(mine.active).toMatchObject({ no: 2, over: true, mine: false })
    expect(mine).toMatchObject({ myBreaches: 0, activeMine: false })
    expect(slaBadge(mine, S).cls).toBe('badge-colo')
    // Pernah di tangan saya lalu dikembalikan ke grup: tahap berjalan juga bukan milik saya.
    const back = { ...t, log: [asg(23, 9, 7, String(ME), '248'), asg(24, 9, 0, '248', String(ME))] }
    expect(evaluateSla(back, back.log, S, now, [248], [], ME)!.active).toMatchObject({ mine: false })
    // Di-assign ke saya: kembali menjadi milik saya, dihitung sejak di-assign ke saya.
    const me = { ...t, assignedTo: { id: ME, name: 'Saya' }, log: [...t.log, asg(26, 8, 50, String(ME), '248')] }
    expect(evaluateSla(me, me.log, S, now, [248], [], ME)!.active).toMatchObject({ mine: true, minutes: 10, over: false })
  })

  it('sebatas estimasi: lewat estimasi task In Progress, task lain kembali dihitung', () => {
    const a = task(1, 'Normal', { status: { id: 2, name: 'In Progress' } }, '30 Menit')
    a.log = [asg(23, 9, 0), st(23, 9, 0, 'New', 'In Progress')]
    const b = task(2, 'Normal')
    b.log = [asg(23, 9, 0)]
    const now = at(23, 10, 0)
    const q = queueByIssue([a, b], ME, S, now)
    // A sibuk 09:00–09:30 (estimasi 30 menit); sesudahnya B satu-satunya yang menunggu, jadi dihitung.
    expect(q.get(2)?.intervals).toEqual([[at(23, 9, 0), at(23, 9, 30)]])
    expect(evaluateSla(b, b.log, S, now, [], q.get(2)?.intervals)).toMatchObject({ state: 'over', remaining: -20 })
  })

  it('task In Progress milik orang lain tidak membuat saya sibuk; prioritas mengikuti riwayat', () => {
    const other = task(1, 'Normal', { status: { id: 2, name: 'In Progress' }, assignedTo: { id: 9, name: 'Lain' } }, '4 Jam')
    other.log = [asg(23, 9, 0, '9'), st(23, 9, 0, 'New', 'In Progress')]
    const a = task(2, 'Normal', { status: { id: 2, name: 'In Progress' } }, '4 Jam')
    a.log = [asg(23, 9, 0), st(23, 9, 0, 'New', 'In Progress')]
    // B Normal, dinaikkan menjadi Immediate pukul 09:30: antre hanya 09:00–09:30.
    const b = task(3, 'Immediate')
    b.log = [asg(23, 9, 0), pri(23, 9, 30, 'Normal', 'Immediate')]
    const now = at(23, 10, 0)
    const q = queueByIssue([other, a, b], ME, S, now)
    expect(q.get(3)?.intervals).toEqual([[at(23, 9, 0), at(23, 9, 30)]])
    expect(spans(q, 3)).toEqual([['busy', 2, '09:00', '09:30']])
    // Hanya task orang lain yang In Progress: B tidak antre sama sekali.
    expect(queueByIssue([other, b], ME, S, now).get(3)).toBeUndefined()
    // Aturan dimatikan atau pengguna belum diketahui: tidak ada antre.
    expect(queueByIssue([a, b], ME, { ...S, queueOne: false }, now).size).toBe(0)
    expect(queueByIssue([a, b], undefined, S, now).size).toBe(0)
  })

  it('Test-Failed → In Progress ikut antre selama task lain In Progress', () => {
    const a = issue({ id: 1, tracker: 'Enhancement', estimatedHours: 2, assignedTo: me, status: { id: 2, name: 'In Progress' }, createdOn: iso(23, 8, 50) })
    a.log = [asg(23, 9, 0), st(23, 10, 0, 'New', 'In Progress')]
    const b = issue({ id: 2, tracker: 'Enhancement', estimatedHours: 1, assignedTo: me, status: { id: 9, name: 'Test Failed' }, createdOn: iso(23, 8, 50) })
    b.log = [
      asg(23, 9, 0),
      st(23, 9, 0, 'New', 'In Progress'),
      st(23, 9, 30, 'In Progress', 'Ready to test'),
      asg(23, 9, 30, '9', '5'),
      st(23, 9, 35, 'Ready to test', 'Testing'),
      st(23, 10, 0, 'Testing', 'Test Failed'),
      asg(23, 10, 0, '5', '9')
    ]
    const now = at(23, 10, 30)
    const q = queueByIssue([a, b], ME, S, now)
    expect(q.get(2)?.intervals).toEqual([[at(23, 10, 0), now]])
    const r = evaluateSla(b, b.log, S, now, [], q.get(2)?.intervals)!
    // Tahap ini tanpa batas di pedoman (state none), tetapi waktu antrenya tetap tidak dihitung sebagai durasi.
    expect(r.active).toMatchObject({ label: 'Test-Failed → In Progress', queued: true, minutes: 0, limit: null })
  })

  it('lebih dari satu task In Progress: terdeteksi dan diberi notifikasi sekali', () => {
    const a = task(1, 'Normal', { status: { id: 2, name: 'In Progress' } })
    a.log = [asg(23, 9, 0), st(23, 9, 0, 'New', 'In Progress')]
    const b = task(2, 'High', { status: { id: 2, name: 'In Progress' } })
    b.log = [asg(23, 9, 0), st(23, 9, 5, 'New', 'In Progress')]
    expect(inProgressNow([a, b]).map((i) => i.id)).toEqual([1, 2])
    expect(inProgressNow([a, { ...b, closed: true }]).map((i) => i.id)).toEqual([1])
    const settings = { ...DEFAULT_REDMINE_SETTINGS, sla: { ...S, notify: true } }
    const ev = slaEvents([a, b], settings, at(23, 9, 6), {}, [], ME).filter((e) => e.key.startsWith('sla-multi'))
    expect(ev).toHaveLength(1)
    expect(ev[0]).toMatchObject({ key: 'sla-multi:1,2', urgent: false })
    expect(slaEvents([a, b], settings, at(23, 9, 6), { 'sla-multi:1,2': '2026-11-23' }, [], ME).some((e) => e.key.startsWith('sla-multi'))).toBe(false)
  })
})
