import { describe, expect, it } from 'vitest'
import {
  bucketOf,
  isOpenableFile,
  isPreviewableImage,
  normalizeAttachments,
  safeFileName,
  statusRank,
  buildAreaIndex,
  classifyChange,
  deployEvents,
  detectChanges,
  dueEvents,
  isOverdue,
  matchArea,
  normalizeIssue,
  normalizeJournals,
  parseProjectName,
  productName,
  sanitizeRedmineSettings,
  sanitizeTeams,
  sanitizeWatchUsers,
  validateRedmineBaseUrl
} from './redmine'
import { DEFAULT_REDMINE_SETTINGS, type RmIssue, type RmJournal, type RmStatus } from './types'

const S = DEFAULT_REDMINE_SETTINGS
const ME = { id: 149, name: 'Imam Rizki Julian' }

const rawIssue = (over: Record<string, unknown> = {}) => ({
  id: 145115,
  project: { id: 155, name: '16.03 - MUARA ENIM KAB.' },
  tracker: { id: 1, name: 'Bug Fix' },
  status: { id: 2, name: 'In Progress' },
  priority: { id: 3, name: 'High' },
  author: { id: 234, name: 'Rayyan Rifqi' },
  assigned_to: { id: 149, name: 'Imam  Rizki Julian' },
  fixed_version: { id: 1, name: 'Versi 3.0' },
  subject: 'Monitoring - Rekapitulasi SPTPD/SKPD selalu muncul pelaporan SKPDKB',
  description: 'Dinas : izin tanya',
  start_date: '2026-11-16',
  due_date: '2026-11-16',
  done_ratio: 10,
  estimated_hours: 1.0,
  custom_fields: [
    { id: 6, name: 'V-Tax Product', value: '37. PDL' },
    { id: 8, name: 'Poin', value: '1' },
    { id: 14, name: 'Test-Failed Cycle', value: '0' },
    { id: 17, name: 'Tanggal Deploy', value: '' },
    { id: 18, name: 'Jam Deploy', value: '16:00' }
  ],
  created_on: '2026-11-16T04:08:47Z',
  updated_on: '2026-11-16T08:46:56Z',
  ...over
})

const issue = (over: Record<string, unknown> = {}): RmIssue => normalizeIssue(rawIssue(over), ME.id)!

describe('normalizeIssue', () => {
  it('memetakan field dan custom field terpilih', () => {
    const i = issue()
    expect(i).toMatchObject({ id: 145115, mine: true, product: '37. PDL', points: '1', deployTime: '16:00', deployDate: '', testFailedCycle: 0 })
    expect(i.assignedTo?.name).toBe('Imam Rizki Julian')
    // Field kosong tetap ada (id-nya dibutuhkan untuk mengisinya).
    expect(i.fields.find((f) => f.name === 'Tanggal Deploy')).toEqual({ id: 17, name: 'Tanggal Deploy', value: '' })
    expect(i.fields.find((f) => f.name === 'Poin')?.id).toBe(8)
  })

  it('task atas nama grup bukan "mine"', () => {
    expect(issue({ assigned_to: { id: 248, name: 'Team PDL Retribusi' } }).mine).toBe(false)
  })

  it('menolak data tanpa id/proyek/status dan memotong deskripsi', () => {
    expect(normalizeIssue({ id: 1 }, 1)).toBeNull()
    expect(normalizeIssue(null, 1)).toBeNull()
    expect(issue({ description: 'x'.repeat(9000) }).description.length).toBe(4000)
  })
})

describe('normalizeJournals', () => {
  const statuses: RmStatus[] = [
    { id: 2, name: 'In Progress', closed: false },
    { id: 17, name: 'Ready to test', closed: false }
  ]
  it('menerjemahkan perubahan status ke nama', () => {
    const j = normalizeJournals(
      [
        {
          id: 1,
          user: { id: 5, name: 'QA  Satu' },
          notes: 'ok',
          created_on: '2026-11-17T01:00:00Z',
          details: [{ property: 'attr', name: 'status_id', old_value: '2', new_value: '17' }]
        }
      ],
      statuses
    )
    expect(j[0]!.changes).toEqual([{ label: 'Status', from: 'In Progress', to: 'Ready to test' }])
    expect(j[0]!.user.name).toBe('QA Satu')
  })

  it('merinci custom field, atribut ber-id, deskripsi, dan lampiran', () => {
    const j = normalizeJournals(
      [
        {
          id: 2,
          user: { id: 7, name: 'Triana' },
          notes: '',
          created_on: '2026-11-25T01:16:00Z',
          details: [
            { property: 'cf', name: '41', old_value: '', new_value: '2026-11-27' },
            { property: 'cf', name: '42', old_value: '10:00', new_value: '14:00' },
            { property: 'cf', name: '99', old_value: 'a', new_value: '' },
            { property: 'attr', name: 'assigned_to_id', old_value: '5', new_value: '9' },
            { property: 'attr', name: 'description', old_value: 'lama', new_value: 'baru' },
            { property: 'attachment', name: '700', new_value: 'bukti.png' }
          ]
        }
      ],
      statuses,
      [
        { id: 41, name: 'Tanggal Deploy' },
        { id: 42, name: 'Jam Deploy' }
      ]
    )
    expect(j[0]!.changes).toEqual([
      { label: 'Tanggal Deploy', from: '', to: '2026-11-27' },
      { label: 'Jam Deploy', from: '10:00', to: '14:00' },
      { label: 'Custom field #99', from: 'a', to: '' },
      { label: 'Ditugaskan ke', from: '5', to: '9', ref: 'user' },
      { label: 'Deskripsi', from: '', to: '', long: true },
      { label: 'Lampiran', from: '', to: 'bukti.png', attachment: true }
    ])
  })
})

describe('bucketOf / overdue', () => {
  it('mengelompokkan status', () => {
    expect(bucketOf(issue(), S)).toBe('mine')
    expect(bucketOf(issue({ status: { id: 17, name: 'Ready to test' } }), S)).toBe('waiting')
    expect(bucketOf(issue({ status: { id: 8, name: 'Deployed' } }), S)).toBe('done')
    // Task grup (bukan langsung ke saya) hanya lewat Pantau tim, tidak ada lagi kelompok antrean terpisah.
    expect(bucketOf(issue({ assigned_to: { id: 248, name: 'Team' }, status: { id: 1, name: 'New' } }), S)).toBe('watch')
    expect(bucketOf(issue({ status: { id: 99, name: 'Status Baru' } }), S)).toBe('mine')
  })
  it('task pantauan tim selalu di kelompok watch, apa pun statusnya', () => {
    const team = { id: 248, name: 'Team PDL Retribusi' }
    expect(bucketOf({ ...issue({ assigned_to: team }), watch: team }, S)).toBe('watch')
    expect(bucketOf({ ...issue({ status: { id: 8, name: 'Deployed' } }), watch: team }, S)).toBe('watch')
  })
  it('daftar tim pantauan: id bulat positif unik, nama dirapikan, maksimal 20', () => {
    expect(sanitizeTeams([{ id: 2, name: ' Team  Add Ons ' }, { id: 2, name: 'dobel' }, { id: -1, name: 'x' }, { id: 1.5 }, 'x', { id: 9 }])).toEqual([
      { id: 2, name: 'Team Add Ons' },
      { id: 9, name: 'Grup #9' }
    ])
    expect(sanitizeTeams(Array.from({ length: 30 }, (_, i) => ({ id: i + 1, name: 't' })))).toHaveLength(20)
    expect(sanitizeTeams('bukan array')).toEqual([])
    const teams = [{ id: 5, name: 'Team X' }]
    expect(sanitizeWatchUsers([{ id: 3, name: ' Budi ', team: 5 }, { id: 3, name: 'dobel', team: 5 }, { id: 4, name: 'Lain', team: 9 }, { id: 6, team: 5 }], teams)).toEqual([
      { id: 3, name: 'Budi', team: 5 },
      { id: 6, name: 'Pengguna #6', team: 5 }
    ])
    expect(sanitizeWatchUsers(null, teams)).toEqual([])
    const s = sanitizeRedmineSettings({ watchEnabled: true, watchTeams: [{ id: 7, name: 'Team PBB BPHTB' }] })
    expect([s.watchEnabled, s.watchTeams, s.watchMembers]).toEqual([true, [{ id: 7, name: 'Team PBB BPHTB' }], false])
  })
  it('nama status tidak peka huruf besar/kecil', () => {
    expect(bucketOf(issue({ status: { id: 17, name: 'READY TO TEST' } }), S)).toBe('waiting')
  })
  it('overdue hanya untuk giliran saya', () => {
    const today = '2026-11-17'
    expect(isOverdue(issue(), bucketOf(issue(), S), today)).toBe(true)
    const waiting = issue({ status: { id: 17, name: 'Ready to test' } })
    expect(isOverdue(waiting, bucketOf(waiting, S), today)).toBe(false)
  })
})

describe('pemetaan daerah', () => {
  const items = [
    { kode_area: '1607', kota_kabupaten: 'KAB. BANYUASIN', produk: 'PDL' },
    { kode_area: '5371', kota_kabupaten: 'KOTA KUPANG', produk: 'PDL' },
    { kode_area: '5301', kota_kabupaten: 'KAB. KUPANG', produk: 'PDL' },
    { kode_area: '1671', kota_kabupaten: 'KOTA PALEMBANG', produk: 'PDL' }
  ]
  const idx = buildAreaIndex(items)

  it('parse nama proyek', () => {
    expect(parseProjectName('16.07 - BANYUASIN KAB.')).toEqual({ code: '1607', core: 'BANYUASIN', type: 'KAB' })
    expect(parseProjectName('53.71 - KUPANG KOTA')).toEqual({ code: '5371', core: 'KUPANG', type: 'KOTA' })
    expect(parseProjectName('Internal').code).toBeNull()
  })
  it('cocok lewat kode', () => {
    expect(matchArea(idx, 140, '16.07 - BANYUASIN KAB.', {})).toEqual({ code: '1607', how: 'code' })
  })
  it('kode salah ketik: jatuh ke nama, jenis KAB/KOTA dibedakan', () => {
    expect(matchArea(idx, 1, '99.99 - KUPANG KOTA', {})).toEqual({ code: '5371', how: 'name' })
    expect(matchArea(idx, 2, '99.99 - KUPANG KAB.', {})).toEqual({ code: '5301', how: 'name' })
  })
  it('nama ambigu tanpa jenis tidak ditebak', () => {
    expect(matchArea(idx, 3, '99.99 - KUPANG', {})).toBeNull()
  })
  it('koreksi manual berdasarkan id proyek menang atas yang lain', () => {
    expect(matchArea(idx, 155, '16.03 - MUARA ENIM KAB.', {})).toBeNull()
    expect(matchArea(idx, 155, '16.03 - MUARA ENIM KAB.', { '155': '1607' })).toEqual({ code: '1607', how: 'manual' })
    // Koreksi ke kode yang tidak ada di data diabaikan.
    expect(matchArea(idx, 155, '16.03 - MUARA ENIM KAB.', { '155': '0000' })).toBeNull()
  })
  it('nama produk', () => {
    expect(productName('37. PDL')).toBe('PDL')
    expect(productName('28. REKON ONLINE')).toBe('REKON ONLINE')
  })
})

describe('detectChanges + classifyChange', () => {
  const prev = issue({ status: { id: 17, name: 'Ready to test' }, updated_on: '2026-11-16T08:00:00Z' })
  const journal = (over: Partial<RmJournal> = {}): RmJournal => ({
    id: 10,
    user: { id: 5, name: 'QA Satu' },
    notes: '',
    createdOn: '2026-11-17T01:00:00Z',
    changes: [],
    ...over
  })

  it('baseline pertama tidak menghasilkan perubahan', () => {
    expect(detectChanges(null, [prev])).toEqual([])
  })
  it('mendeteksi task baru dan task yang updated_on-nya berubah', () => {
    const changed = issue({ updated_on: '2026-11-17T01:00:00Z' })
    const added = issue({ id: 2 })
    const unchanged = issue({ id: 3 })
    const c = detectChanges([prev, unchanged], [changed, added, unchanged])
    expect(c.map((x) => x.issue.id).sort((a, b) => a - b)).toEqual([2, 145115])
  })

  it('task baru untuk saya -> assigned; antrean grup mengikuti pengaturan', () => {
    const fresh = issue({ id: 9 })
    expect(classifyChange({ issue: fresh, prev: null }, null, ME, S)?.kind).toBe('assigned')
    const team = issue({ id: 10, assigned_to: { id: 248, name: 'Team' } })
    expect(classifyChange({ issue: team, prev: null }, null, ME, S)).toBeNull()
    expect(classifyChange({ issue: team, prev: null }, null, ME, { ...S, notifyTeamQueue: true })?.kind).toBe('queue')
  })

  it('Test-Passed oleh orang lain -> siap deploy', () => {
    const next = issue({ status: { id: 11, name: 'Test-Passed' }, updated_on: '2026-11-17T01:00:00Z' })
    const e = classifyChange({ issue: next, prev }, [journal()], ME, S)
    expect(e?.kind).toBe('ready-deploy')
    expect(e?.body).toContain('#145115')
  })

  it('kembali dari testing -> returned', () => {
    const back = issue({ status: { id: 2, name: 'In Progress' }, updated_on: '2026-11-17T01:00:00Z' })
    expect(classifyChange({ issue: back, prev }, [journal()], ME, S)?.kind).toBe('returned')
  })

  it('perubahan oleh saya sendiri tidak memicu notifikasi', () => {
    const next = issue({ status: { id: 11, name: 'Test-Passed' }, updated_on: '2026-11-17T01:00:00Z' })
    expect(classifyChange({ issue: next, prev }, [journal({ user: ME })], ME, S)).toBeNull()
    // Tanpa riwayat (gagal diambil) juga tidak menebak.
    expect(classifyChange({ issue: next, prev }, null, ME, S)).toBeNull()
  })

  it('komentar baru dari orang lain; komentar lama diabaikan', () => {
    const next = issue({ status: { id: 17, name: 'Ready to test' }, updated_on: '2026-11-17T01:00:00Z' })
    const e = classifyChange({ issue: next, prev }, [journal({ notes: 'Mohon dicek lagi ya' })], ME, S)
    expect(e?.kind).toBe('comment')
    expect(e?.body).toContain('Mohon dicek')
    expect(classifyChange({ issue: next, prev }, [journal({ notes: 'lama', createdOn: '2026-11-15T00:00:00Z' })], ME, S)).toBeNull()
  })

  it('prioritas Urgent diberi tanda', () => {
    const next = issue({ priority: { id: 4, name: 'Urgent' }, status: { id: 11, name: 'Test-Passed' }, updated_on: '2026-11-17T01:00:00Z' })
    const e = classifyChange({ issue: next, prev }, [journal()], ME, S)
    expect(e?.urgent).toBe(true)
    expect(e?.title.startsWith('⚠')).toBe(true)
  })

  it('pengaturan mematikan jenis notifikasi', () => {
    const next = issue({ status: { id: 11, name: 'Test-Passed' }, updated_on: '2026-11-17T01:00:00Z' })
    expect(classifyChange({ issue: next, prev }, [journal()], ME, { ...S, notifyStatus: false })).toBeNull()
  })
})

describe('dueEvents', () => {
  const today = '2026-11-17'
  it('overdue sekali per task; due hari ini sekali per hari', () => {
    const overdue = issue({ id: 1, due_date: '2026-11-16' })
    const dueToday = issue({ id: 2, due_date: today })
    const waiting = issue({ id: 3, due_date: '2026-11-10', status: { id: 17, name: 'Ready to test' } })
    const ev = dueEvents([overdue, dueToday, waiting], today, S, {})
    expect(ev.map((e) => [e.issueId, e.kind])).toEqual([
      [1, 'overdue'],
      [2, 'due']
    ])
    const again = dueEvents([overdue, dueToday], today, S, Object.fromEntries(ev.map((e) => [e.key, today])))
    expect(again).toEqual([])
  })
})

describe('deployEvents', () => {
  const at = (h: number, m = 0) => new Date(2026, 10, 17, h, m)
  const dep = issue({
    status: { id: 11, name: 'Test-Passed' },
    custom_fields: [
      { id: 17, name: 'Tanggal Deploy', value: '2026-11-17' },
      { id: 18, name: 'Jam Deploy', value: '16:00' }
    ]
  })
  it('muncul 30 menit sebelum jam deploy, tidak lebih awal', () => {
    expect(deployEvents([dep], at(15, 0), S, {})).toEqual([])
    expect(deployEvents([dep], at(15, 31), S, {})).toHaveLength(1)
    expect(deployEvents([dep], at(15, 31), S, { [`deploy:${dep.id}:2026-11-17`]: '2026-11-17' })).toEqual([])
  })
  it('jam "Bebas" muncul sejak 09:00; task sudah Deployed tidak diingatkan', () => {
    const free = issue({
      status: { id: 11, name: 'Test-Passed' },
      custom_fields: [
        { id: 17, name: 'Tanggal Deploy', value: '2026-11-17' },
        { id: 18, name: 'Jam Deploy', value: 'Bebas' }
      ]
    })
    expect(deployEvents([free], at(8, 0), S, {})).toEqual([])
    expect(deployEvents([free], at(9, 5), S, {})).toHaveLength(1)
    const done = { ...dep, status: { id: 8, name: 'Deployed' } }
    expect(deployEvents([done], at(15, 45), S, {})).toEqual([])
  })
})

describe('pengaturan', () => {
  it('sanitize: rentang, daftar status, dan projectMap', () => {
    const s = sanitizeRedmineSettings({
      baseUrl: ' https://redmine.example.id/// ',
      pollMinutes: 0,
      deployLeadMin: 9999,
      waitingStatuses: ['  A ', 'a', '', 'B'],
      projectMap: { '155': '1607', abc: '1', '1': '../x' }
    })
    expect(s.baseUrl).toBe('https://redmine.example.id')
    expect(s.pollMinutes).toBe(DEFAULT_REDMINE_SETTINGS.pollMinutes)
    expect(s.deployLeadMin).toBe(DEFAULT_REDMINE_SETTINGS.deployLeadMin)
    expect(s.waitingStatuses).toEqual(['A', 'B'])
    expect(s.projectMap).toEqual({ '155': '1607' })
  })
  it('validasi URL: wajib https (localhost boleh http), tanpa credential', () => {
    expect(validateRedmineBaseUrl('https://redmine.recis.co.id')).toBeNull()
    expect(validateRedmineBaseUrl('https://redmine.recis.co.id/sub')).toBeNull()
    expect(validateRedmineBaseUrl('http://redmine.recis.co.id')).not.toBeNull()
    expect(validateRedmineBaseUrl('http://localhost:3000')).toBeNull()
    expect(validateRedmineBaseUrl('https://u:p@redmine.recis.co.id')).not.toBeNull()
    expect(validateRedmineBaseUrl('https://redmine.recis.co.id/?key=abc')).not.toBeNull()
    expect(validateRedmineBaseUrl('bukan url')).not.toBeNull()
  })
})

describe('statusRank', () => {
  it('mengikuti alur New → Closed; status tak dikenal di akhir', () => {
    const names = ['Closed', 'Deployed', 'Test-Passed', 'Failed', 'Testing', 'Ready to test', 'In Progress', 'New']
    expect([...names].sort((a, b) => statusRank(a) - statusRank(b))).toEqual([...names].reverse())
    expect(statusRank('  READY TO TEST ')).toBe(statusRank('Ready to test'))
    expect(statusRank('Aneh')).toBeGreaterThan(statusRank('Rejected'))
  })
})

describe('lampiran', () => {
  it('normalisasi daftar lampiran, abaikan entri rusak', () => {
    const out = normalizeAttachments([
      {
        id: 5,
        filename: 'bukti.png',
        filesize: 2048,
        content_type: 'image/png',
        description: 'Layar',
        author: { id: 1, name: 'A  B' },
        created_on: '2026-11-17T01:00:00Z'
      },
      { filename: 'tanpa-id.pdf' },
      null
    ])
    expect(out).toEqual([
      { id: 5, filename: 'bukti.png', size: 2048, contentType: 'image/png', description: 'Layar', author: 'A B', createdOn: '2026-11-17T01:00:00Z' }
    ])
    expect(normalizeAttachments(undefined)).toEqual([])
  })

  it('pratinjau hanya gambar raster; berkas berbahaya tidak boleh dibuka langsung', () => {
    expect(isPreviewableImage('image/png')).toBe(true)
    expect(isPreviewableImage('image/svg+xml')).toBe(false)
    expect(isPreviewableImage('application/pdf')).toBe(false)
    for (const ok of ['a.pdf', 'B.XLSX', 'foto.jpeg']) expect(isOpenableFile(ok)).toBe(true)
    for (const no of ['setup.exe', 'x.bat', 'x.lnk', 'x.ps1', 'x.js', 'x.pdf.exe', 'x.html']) expect(isOpenableFile(no)).toBe(false)
  })

  it('safeFileName membuang path dan karakter terlarang', () => {
    expect(safeFileName('..\..\evil:name?.pdf', 'f')).toBe('evil_name_.pdf')
    expect(safeFileName('a/b/c.txt', 'f')).toBe('c.txt')
    expect(safeFileName(' . ', 'f')).toBe('f')
  })
})

describe('relasi task', () => {
  it('membalik arah relasi bila task ini ada di sisi tujuan', async () => {
    const { normalizeRelations } = await import('./redmine')
    const raw = [
      { id: 1, issue_id: 10, issue_to_id: 20, relation_type: 'blocks' },
      { id: 2, issue_id: 30, issue_to_id: 10, relation_type: 'blocks' },
      { id: 3, issue_id: 30, issue_to_id: 10, relation_type: 'relates' },
      { id: 4, issue_id: 10, issue_to_id: 40, relation_type: 'aneh' }
    ]
    expect(normalizeRelations(raw, 10)).toEqual([
      { id: 20, relation: 'Blocks' },
      { id: 30, relation: 'Blocked by' },
      { id: 30, relation: 'Related to' }
    ])
    expect(normalizeRelations(null, 10)).toEqual([])
  })

  it('menggabungkan ringkasan task; id tak terbaca tetap muncul', async () => {
    const { buildRelated } = await import('./redmine')
    const issues = [
      {
        id: 20,
        subject: 'Terkait',
        tracker: { id: 1, name: 'Support' },
        project: { id: 2, name: 'P' },
        status: { id: 5, name: 'Closed' },
        due_date: '2026-11-17',
        done_ratio: 100
      }
    ]
    const out = buildRelated(
      [
        { id: 20, relation: 'Related to' },
        { id: 99, relation: 'Blocks' }
      ],
      issues,
      [{ id: 5, name: 'Closed', closed: true }]
    )
    expect(out[0]).toMatchObject({ id: 20, subject: 'Terkait', status: 'Closed', closed: true, dueDate: '2026-11-17', doneRatio: 100 })
    expect(out[1]).toMatchObject({ id: 99, subject: '', status: '', closed: false, dueDate: null })
  })
})
