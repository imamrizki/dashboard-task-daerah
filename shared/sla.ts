// Perhitungan SLA ticket sesuai "Aturan SLA Penanganan Request / Issue V-TAX Implementation" v1.1 (13 Nov 2026).
// Logika murni (tanpa Electron/DOM): dipakai renderer dan main process, diuji di sla.test.ts.
//
// Tafsiran yang dipakai (pedoman belum mengatur, bisa disesuaikan di sini):
// - Redmine tidak punya status "Assigned": Assign Time = saat assignee pertama kali diisi (atau Created bila sudah diisi sejak dibuat).
// - Bug Fix memakai tabel 4.2 (10 menit dan 120 menit), bukan tabel ringkasan 4.5 yang berbeda.
// - Status jeda (Pending, Feedback, FAT, ...) menghentikan sementara hitungan tahapan yang sedang berjalan.
// - Status yang dilewati (mis. New langsung In Progress) membuat tahapan perantara bernilai 0 menit dan ditandai "dilewati".
// - Created Date = tanggal dibuat di Redmine.
// - Support/Bug Fix: tahap In Progress berakhir saat diserahkan untuk dites (Ready to test) atau Resolved/Closed, mana yang lebih dulu.
//   Waktu antre tes/deploy sesudahnya tidak dihitung sebagai pengerjaan; Total Waktu tetap diukur sampai Resolved/Closed.
// - Test-Passed → Deployed mengacu jadwal deploy (Tanggal Deploy + Jam Deploy): 30 menit dihitung sejak jam deploy; jam "Bebas"/kosong
//   berarti batas sampai akhir jam kerja di tanggal deploy. Tanpa Tanggal Deploy: 30 menit sejak Test-Passed.
// - Batas In Progress → Ready to test (Enhancement) = Estimasi waktu (estimated_hours); Support = custom field "Estimasi Waktu Pengerjaan".
import { bucketOf, localDate, type NotifyEvent } from './redmine'
import type { RedmineSettings, RmIssue, SlaEvent, SlaRole, SlaSettings } from './types'

export type SlaKind = 'support' | 'bug' | 'dev'

export function slaKind(tracker: string): SlaKind | null {
  const t = tracker.toLowerCase()
  if (t.includes('support')) return 'support'
  if (t.includes('bug')) return 'bug'
  if (/enhancement|development|feature/.test(t)) return 'dev'
  return null
}

// ---------- waktu kerja ----------

const toMin = (hm: string): number => {
  const [h = 0, m = 0] = hm.split(':').map(Number)
  return h * 60 + m
}

function windows(s: SlaSettings): [number, number][] {
  const a = toMin(s.workStart)
  const b = toMin(s.workEnd)
  return s.breakStart && s.breakEnd
    ? [
        [a, toMin(s.breakStart)],
        [toMin(s.breakEnd), b]
      ]
    : [[a, b]]
}

// Menit kerja antara dua waktu (epoch ms), mengikuti hari kerja, jam kerja, istirahat, dan hari libur.
export function workMinutes(from: number, to: number, s: SlaSettings): number {
  if (!(to > from)) return 0
  const wins = windows(s)
  const days = new Set(s.workDays)
  const holidays = new Set(s.holidays)
  const f = new Date(from)
  let y = f.getFullYear()
  let mo = f.getMonth()
  let d = f.getDate()
  let total = 0
  // Batas iterasi ~10 tahun, hanya pengaman dari data tanggal yang rusak.
  for (let i = 0; i < 3700; i++) {
    const dayStart = new Date(y, mo, d).getTime()
    if (dayStart >= to) break
    const day = new Date(y, mo, d)
    if (days.has(day.getDay()) && !holidays.has(localDate(day))) {
      for (const [ws, we] of wins) {
        const a = Math.max(from, new Date(y, mo, d, 0, ws).getTime())
        const b = Math.min(to, new Date(y, mo, d, 0, we).getTime())
        if (b > a) total += b - a
      }
    }
    const next = new Date(y, mo, d + 1)
    y = next.getFullYear()
    mo = next.getMonth()
    d = next.getDate()
  }
  return total / 60_000
}

// "45 mnt", "2 j 5 mnt", "1 hr 3 j" (1 hari = jam kerja per hari).
export function fmtMinutes(min: number, s?: SlaSettings): string {
  const m = Math.max(0, Math.round(min))
  const perDay = s ? windows(s).reduce((n, [a, b]) => n + (b - a), 0) : 480
  if (m < 60) return `${m} mnt`
  if (m < perDay) return `${Math.floor(m / 60)} j${m % 60 ? ` ${m % 60} mnt` : ''}`
  const days = Math.floor(m / perDay)
  const h = Math.floor((m % perDay) / 60)
  return `${days} hr${h ? ` ${h} j` : ''}`
}

// ---------- status ----------

type Key = 'new' | 'progress' | 'rtt' | 'testing' | 'passed' | 'failed' | 'deployed' | 'resolved' | 'cancel' | 'pause' | 'other'

const norm = (n: string) => n.toLowerCase().replace(/[^a-z]/g, '')

const KEYS: Record<string, Key> = {
  new: 'new',
  inprogress: 'progress',
  readytotest: 'rtt',
  testing: 'testing',
  testpassed: 'passed',
  testfailed: 'failed',
  deployed: 'deployed',
  resolved: 'resolved',
  closed: 'resolved',
  rejected: 'cancel'
}

const keyOf = (name: string, pause: Set<string>): Key => (pause.has(norm(name)) ? 'pause' : (KEYS[norm(name)] ?? 'other'))

// Urutan titik dalam alur (indeks). Tahapan ke-i = dari titik i ke titik i+1. -1 = status di luar alur tracker ini (diabaikan).
function rankOf(kind: SlaKind, key: Key | 'assigned'): number {
  if (key === 'new') return 0
  if (key === 'assigned') return 1
  if (key === 'progress') return 2
  // Support/Bug Fix: tahap 3 berakhir saat pekerjaan diserahkan untuk dites (Ready to test/Testing/Test-Passed) atau saat Resolved/Closed/Deployed.
  // Waktu antre tes dan deploy sesudahnya bukan bagian tahap pengerjaan.
  if (kind !== 'dev') return key === 'resolved' || key === 'deployed' || key === 'rtt' || key === 'testing' || key === 'passed' ? 3 : -1
  const dev: Partial<Record<Key, number>> = { rtt: 3, testing: 4, passed: 5, failed: 5, deployed: 6, resolved: 7 }
  return dev[key as Key] ?? -1
}

const LABELS: Record<SlaKind, string[]> = {
  support: ['New → Assigned', 'Assigned → In Progress', 'In Progress → Ready to test/Resolved'],
  bug: ['New → Assigned', 'Assigned → In Progress', 'In Progress → Ready to test/Resolved'],
  dev: [
    'New → Assigned',
    'Assigned → In Progress',
    'In Progress → Ready to test',
    'Ready to test → Testing',
    'Testing → Test-Passed/Failed',
    'Test-Passed → Deployed',
    'Deployed → Resolved/Closed'
  ]
}

// Penanggung jawab tiap tahapan (urutan sama dengan LABELS). Tahap Test-Failed → In Progress milik developer.
const ROLES: Record<SlaKind, SlaRole[]> = {
  support: ['assign', 'support', 'support'],
  bug: ['assign', 'dev', 'dev'],
  dev: ['assign', 'dev', 'dev', 'qa', 'qa', 'deploy', 'support']
}

export const ROLE_LABEL: Record<SlaRole, string> = {
  assign: 'Penugasan',
  dev: 'Developer',
  qa: 'Tester/QA',
  deploy: 'Deployment',
  support: 'Support'
}

// ---------- kategori & batas ----------

export interface SlaCategory {
  label: string
  // Batas tahapan utama (Support/Bug: In Progress → Resolved; Enhancement: In Progress → Ready to test). null = kategori belum bisa ditentukan.
  limit: number | null
  basis: string
}

const field = (issue: RmIssue, name: string) => issue.fields.find((f) => f.name.trim().toLowerCase() === name)?.value.trim() ?? ''

const DEV_LIMIT = { Minor: 480, Medium: 1440, Major: 2400 } as const

// "30 Menit", "1 Jam", "1,5 jam", "1 Jam 30 Menit", "2 Hari" → menit kerja. Angka tanpa satuan dianggap menit. null = tidak terbaca.
export function parseEstimate(text: string, s?: SlaSettings): number | null {
  const perDay = s ? windows(s).reduce((n, [a, b]) => n + (b - a), 0) : 480
  const t = text.trim().toLowerCase()
  if (!t) return null
  let total = 0
  let found = false
  for (const m of t.matchAll(/(\d+(?:[.,]\d+)?)\s*([a-z]*)/g)) {
    const n = Number(m[1]!.replace(',', '.'))
    const u = m[2] ?? ''
    const mult = /^(hari|hr|d)/.test(u) ? perDay : /^(jam|j$|h)/.test(u) ? 60 : 1
    total += n * mult
    found = true
  }
  return found && total > 0 ? Math.round(total) : null
}

export function slaCategory(issue: RmIssue, kind: SlaKind, s: SlaSettings): SlaCategory {
  if (kind === 'bug') return { label: 'Bug Fix', limit: 120, basis: 'Pedoman 4.2' }
  if (kind === 'support') {
    const kat = field(issue, 'kategori task')
    const tipe = field(issue, 'tipe task')
    const label = tipe || kat || 'Support'
    // Batas In Progress → Resolved = Estimasi Waktu Pengerjaan yang diisi Support.
    const raw = field(issue, 'estimasi waktu pengerjaan')
    const est = parseEstimate(raw, s)
    if (est !== null) return { label, limit: est, basis: `Estimasi pengerjaan ${raw}` }
    // Cadangan bila estimasi kosong: 15 menit, kecuali Permintaan Tarikan Data 1 jam (Pedoman 3.1).
    const tarik = /tarik/i.test(`${tipe} ${kat}`)
    return { label, limit: tarik ? 60 : 15, basis: `Estimasi pengerjaan kosong, dianggap ${tarik ? '1 jam (Tarikan Data)' : '15 menit'}` }
  }
  const est = issue.estimatedHours
  let size: keyof typeof DEV_LIMIT | null = null
  let basis = ''
  if (est !== null && est > 0) {
    // Batas In Progress → Ready to test = Estimasi waktu yang diisi developer (jam kerja).
    size = est < 8 ? 'Minor' : est <= 24 ? 'Medium' : 'Major'
    return { label: `Enhancement ${size}`, limit: Math.round(est * 60), basis: `Estimasi waktu ${est} jam` }
  } else {
    const poin = Number(issue.points)
    if (poin > 0 && s.poinMinorMax !== null) {
      size = poin <= s.poinMinorMax ? 'Minor' : s.poinMediumMax !== null && poin <= s.poinMediumMax ? 'Medium' : 'Major'
      basis = `Poin ${poin}`
    } else basis = s.poinMinorMax === null ? 'Estimasi kosong; pemetaan Poin belum diatur' : 'Estimasi dan Poin kosong'
  }
  return size ? { label: `Enhancement ${size}`, limit: DEV_LIMIT[size], basis } : { label: 'Enhancement (kategori ?)', limit: null, basis }
}

// ---------- antrean satu-per-satu ----------
//
// Aturan pemantauan pribadi (di luar pedoman; bisa dimatikan lewat queueOne). Berlaku untuk tahapan yang menunggu saya
// mulai kerjakan: Assigned → In Progress dan Test-Failed → In Progress.
// 1. Selama ada task saya yang In Progress, task menunggu dengan prioritas sama atau lebih rendah antre (dihitung mulai
//    task itu keluar dari In Progress). Task menunggu yang prioritasnya lebih tinggi tetap dihitung (seharusnya didahulukan).
// 2. Selama tidak ada yang In Progress, hanya task menunggu paling didahulukan yang dihitung
//    (Immediate > Urgent > High > Normal > Low, lalu yang paling lama di-assign); sisanya antre.
// 3. Task In Progress hanya membuat task lain antre selama masih dalam batas In Progress-nya (estimasi waktu);
//    sesudah itu task lain dihitung lagi.
// "Saya" = assignee saat itu (dari riwayat), sehingga periode sibuk tidak hilang saat task dioper ke QA atau ditutup.
// Prioritas juga mengikuti riwayat (prioritas yang berlaku pada waktu itu).

export type Interval = [number, number]

const PRIORITY_RANK: Record<string, number> = { immediate: 5, urgent: 4, high: 3, normal: 2, low: 1 }
export const priorityRank = (name: string): number => PRIORITY_RANK[norm(name)] ?? 2

// Menit kerja ditambahkan ke suatu waktu: waktu saat `minutes` menit kerja sejak `from` habis.
export function addWorkMinutes(from: number, minutes: number, s: SlaSettings): number {
  if (!(minutes > 0)) return from
  const wins = windows(s)
  const days = new Set(s.workDays)
  const holidays = new Set(s.holidays)
  let left = minutes * 60_000
  const f = new Date(from)
  for (let i = 0; i < 3700; i++) {
    const day = new Date(f.getFullYear(), f.getMonth(), f.getDate() + i)
    if (!days.has(day.getDay()) || holidays.has(localDate(day))) continue
    for (const [ws, we] of wins) {
      const a = Math.max(from, new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, ws).getTime())
      const b = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, we).getTime()
      if (b <= a) continue
      if (b - a >= left) return a + left
      left -= b - a
    }
  }
  return Number.MAX_SAFE_INTEGER
}

// Satu rentang waktu dengan assignee, status, dan prioritas yang tetap.
interface Seg {
  a: number
  b: number
  mine: boolean
  key: Key
  priority: string
}

// Linimasa satu task dari riwayatnya. Task di snapshot.past yang riwayat terakhirnya tidak terambil berhenti di goneAt.
function segmentsOf(issue: RmIssue, meId: number, pause: Set<string>, now: number): Seg[] {
  const log = issue.log ?? []
  const created = Date.parse(issue.createdOn)
  if (Number.isNaN(created)) return []
  const first = (f: SlaEvent['field']) => log.find((e) => e.field === f)
  let assignee = first('assignee')?.from ?? String(issue.assignedTo?.id ?? '')
  let status = first('status')?.from ?? issue.status.name
  let priority = first('priority')?.from ?? issue.priority.name
  // Nama prioritas yang tidak ter-resolve (id) disamakan dengan prioritas sekarang bila id-nya cocok.
  const pname = (v: string) => (v === String(issue.priority.id) ? issue.priority.name : v)
  const gone = issue.goneAt ? Date.parse(issue.goneAt) : NaN
  const end = Number.isNaN(gone) ? now : Math.min(now, gone)
  const me = String(meId)
  const out: Seg[] = []
  let since = created
  const cut = (t: number) => {
    if (t > since) out.push({ a: since, b: t, mine: assignee === me, key: keyOf(status, pause), priority: pname(priority) })
    since = Math.max(since, t)
  }
  for (const e of log) {
    const t = Date.parse(e.at)
    if (Number.isNaN(t)) continue
    if (t >= end) break
    cut(t)
    if (e.field === 'assignee') assignee = e.to
    else if (e.field === 'status') status = e.to
    else priority = e.to
  }
  cut(end)
  return out
}

// Periode saya sibuk karena task ini: In Progress dan di-assign ke saya, dibatasi batas In Progress-nya.
// Hitungan pemakaian berlanjut melewati status jeda dan direset saat task keluar dari In Progress ke status lain.
function busyOf(issue: RmIssue, segs: Seg[], s: SlaSettings): Interval[] {
  const kind = slaKind(issue.tracker)
  const limit = kind ? slaCategory(issue, kind, s).limit : null
  const out: Interval[] = []
  let used = 0
  for (const g of segs) {
    if (g.key === 'progress') {
      const w = workMinutes(g.a, g.b, s)
      if (g.mine && (limit === null || used < limit)) out.push([g.a, limit === null || used + w <= limit ? g.b : Math.min(g.b, addWorkMinutes(g.a, limit - used, s))])
      used += w
    } else if (g.key !== 'pause') used = 0
  }
  return out
}

// Status "menunggu dikerjakan": sudah di-assign ke saya tetapi belum/kembali belum In Progress.
const WAITING: ReadonlySet<Key> = new Set<Key>(['new', 'other', 'failed'])

export interface QueueSpan {
  from: number
  to: number
  // busy = saya sedang mengerjakan task lain; behind = ada task menunggu lain yang lebih didahulukan.
  cause: 'busy' | 'behind'
  other: number
  otherPriority: string
}

export interface QueueInfo {
  // Rentang antre (digabung) yang dikurangkan dari tahapan menunggu.
  intervals: Interval[]
  spans: QueueSpan[]
}

const at = (list: readonly Seg[], t: number) => list.find((g) => g.a <= t && t < g.b)

// Rentang antre untuk setiap task saya. issues boleh memuat task yang sudah dioper/ditutup (snapshot.past).
export function queueByIssue(issues: readonly RmIssue[], meId: number | undefined, s: SlaSettings, now: number): Map<number, QueueInfo> {
  const result = new Map<number, QueueInfo>()
  if (!s.queueOne || meId === undefined) return result
  const pause = new Set(s.pauseStatuses.map(norm))
  const seen = new Set<number>()
  const tl: { id: number; segs: Seg[]; busy: Interval[]; waits: Seg[]; mineSince: number }[] = []
  for (const issue of issues) {
    if (!issue.log || seen.has(issue.id)) continue
    seen.add(issue.id)
    const segs = segmentsOf(issue, meId, pause, now)
    const mineSince = segs.find((g) => g.mine)?.a
    if (mineSince === undefined) continue
    tl.push({ id: issue.id, segs, busy: busyOf(issue, segs, s), waits: segs.filter((g) => g.mine && WAITING.has(g.key)), mineSince })
  }
  const points = new Set<number>()
  for (const x of tl) {
    for (const g of x.waits) points.add(g.a).add(g.b)
    for (const [a, b] of x.busy) points.add(a).add(b)
  }
  const times = [...points].sort((a, b) => a - b)
  const order = (a: (typeof tl)[number] & { g: Seg }, b: (typeof tl)[number] & { g: Seg }) =>
    priorityRank(b.g.priority) - priorityRank(a.g.priority) || a.mineSince - b.mineSince || a.id - b.id

  for (let k = 0; k + 1 < times.length; k++) {
    const t0 = times[k]!
    const t1 = times[k + 1]!
    const mid = (t0 + t1) / 2
    const waiting = tl.flatMap((x) => {
      const g = at(x.waits, mid)
      return g ? [{ ...x, g }] : []
    })
    if (waiting.length === 0) continue
    const busy = tl.flatMap((x) => {
      if (!x.busy.some(([a, b]) => a <= mid && mid < b)) return []
      const g = at(x.segs, mid)
      return g ? [{ ...x, g }] : []
    })
    busy.sort(order)
    const leader = busy.length === 0 ? [...waiting].sort(order)[0]! : null
    for (const w of waiting) {
      // Task In Progress berprioritas lebih rendah tidak menahan task yang lebih penting.
      const top = busy[0] && priorityRank(busy[0].g.priority) >= priorityRank(w.g.priority) ? busy[0] : null
      const by = busy.length > 0 ? top : leader && leader.id !== w.id ? leader : null
      if (!by) continue
      const cause: QueueSpan['cause'] = busy.length > 0 ? 'busy' : 'behind'
      let info = result.get(w.id)
      if (!info) result.set(w.id, (info = { intervals: [], spans: [] }))
      const last = info.spans[info.spans.length - 1]
      if (last && last.to === t0 && last.cause === cause && last.other === by.id) last.to = t1
      else info.spans.push({ from: t0, to: t1, cause, other: by.id, otherPriority: by.g.priority })
      const iv = info.intervals[info.intervals.length - 1]
      if (iv && iv[1] === t0) iv[1] = t1
      else info.intervals.push([t0, t1])
    }
  }
  return result
}

// Task saya yang sedang In Progress sekarang (lebih dari satu = melanggar aturan satu per satu).
export function inProgressNow(issues: readonly RmIssue[]): RmIssue[] {
  return issues.filter((i) => i.mine && !i.closed && norm(i.status.name) === 'inprogress')
}

// ---------- evaluasi ----------

export interface SlaStage {
  // Nomor tahapan sesuai pedoman (1-based).
  no: number
  label: string
  cycle: number
  start: string
  // null = sedang berjalan.
  end: string | null
  minutes: number
  limit: number | null
  skipped: boolean
  over: boolean
  paused: boolean
  // Sedang antre (task lain milik saya masih In Progress) dan total menit yang dikecualikan (jeda + antre).
  queued: boolean
  excluded: number
  // Tahap Test-Passed → Deployed yang mengacu jadwal deploy: waktu mulai hitungan (ISO); null bila tidak terjadwal.
  scheduled: string | null
  // Test-Passed → Deployed tanpa Tanggal Deploy: belum dihitung sampai jadwal deploy diisi.
  unscheduled: boolean
  // Penanggung jawab tahapan, apakah termasuk peran saya, dan siapa yang memindahkan status penutup tahapan.
  role: SlaRole
  mine: boolean
  by: string
}

// ok/warn/over/paused/queued = tahapan berjalan; met/missed = selesai tanpa/dengan pelanggaran; none = tidak ada batas yang berjalan.
export type SlaState = 'ok' | 'warn' | 'over' | 'paused' | 'queued' | 'scheduled' | 'unscheduled' | 'met' | 'missed' | 'none'

export interface SlaResult {
  kind: SlaKind
  category: SlaCategory
  stages: SlaStage[]
  active: SlaStage | null
  state: SlaState
  // Sisa menit kerja tahapan berjalan (negatif = lewat).
  remaining: number | null
  breaches: number
  // Pelanggaran pada tahapan peran saya saja.
  myBreaches: number
  // Tahapan berjalan termasuk peran saya.
  activeMine: boolean
  testFailed: number
  assignTime: string | null
  deployTime: string | null
  // Created → Resolved/Closed dan Assign Time → Testing terakhir, dalam menit kerja.
  totalMinutes: number | null
  workMinutes: number | null
  finished: boolean
}

interface Open {
  no: number
  start: number
  cycle: number
  paused: number
  // Batas khusus tahapan ini (mis. deploy "Bebas" = sampai akhir jam kerja) dan penanda mulai dari jadwal deploy.
  limit?: number | null
  sched?: boolean
  // Test-Passed tanpa jadwal deploy: menit tidak dihitung.
  unscheduled?: boolean
}

// Jadwal deploy dari custom field Tanggal Deploy + Jam Deploy (waktu lokal). Jam "Bebas"/kosong: sepanjang jam kerja hari itu (end = akhir jam kerja).
export function deploySchedule(issue: Pick<RmIssue, 'deployDate' | 'deployTime'>, s: SlaSettings): { start: number; end: number | null } | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})/.exec(issue.deployDate.trim())
  if (!d) return null
  const [y, mo, day] = [Number(d[1]), Number(d[2]) - 1, Number(d[3])]
  const tm = /^(\d{1,2}):(\d{2})/.exec(issue.deployTime.trim())
  if (tm) return { start: new Date(y, mo, day, Number(tm[1]), Number(tm[2])).getTime(), end: null }
  return { start: new Date(y, mo, day, 0, toMin(s.workStart)).getTime(), end: new Date(y, mo, day, 0, toMin(s.workEnd)).getTime() }
}

// groupIds: id grup/antrean tim. Penugasan ke grup belum dihitung sebagai Assign Time; yang dihitung adalah penugasan ke orang.
// queue: rentang antre task ini dari queueByIssue; dipakai bila queueOne aktif.
// meId: pemantauan pribadi. Tahap Assigned → In Progress baru dihitung sejak task di-assign ke saya (menit saat task masih di
// orang lain/grup tidak dibebankan ke saya). Laporan per daerah tidak mengirim meId sehingga tetap mengikuti pedoman.
export function evaluateSla(
  issue: RmIssue,
  log: SlaEvent[] | undefined,
  s: SlaSettings,
  now: number,
  groupIds: readonly number[] = [],
  queue: readonly Interval[] = [],
  meId?: number
): SlaResult | null {
  const kind = slaKind(issue.tracker)
  const created = Date.parse(issue.createdOn)
  if (!kind || !log || Number.isNaN(created)) return null

  const pause = new Set(s.pauseStatuses.map(norm))
  const category = slaCategory(issue, kind, s)
  const limits: (number | null)[] = kind === 'dev' ? [10, 10, category.limit, 10, 10, 30, 10] : [10, 10, category.limit]
  const labels = LABELS[kind]
  const roles = ROLES[kind]
  const mineRoles = new Set(s.myRoles)
  const last = limits.length // rank titik akhir (Resolved/Closed)
  const W = (a: number, b: number) => workMinutes(a, b, s)
  const iso = (t: number) => new Date(t).toISOString()
  // Menit antre pada tahapan menunggu dikerjakan (Assigned → In Progress, Test-Failed → In Progress) yang beririsan dengan rentang antre.
  const queueOn = s.queueOne && queue.length > 0
  const queueable = (no: number) => no === 1 || (kind === 'dev' && no === 5 && failed)
  const queuedMin = (no: number, a: number, b: number) => (queueOn && queueable(no) ? queue.reduce((n, [x, y]) => n + W(Math.max(a, x), Math.min(b, y)), 0) : 0)
  // Saat task pertama kali menjadi milik saya (null = tidak diketahui / bukan pemantauan pribadi).
  const me = meId === undefined ? null : String(meId)
  const assignLog = log.filter((e) => e.field === 'assignee')
  const firstMine = assignLog.find((e) => e.to === me)
  const mineAt =
    me === null
      ? null
      : assignLog.length > 0 && assignLog[0]!.from === me
        ? created
        : firstMine
          ? Date.parse(firstMine.at)
          : assignLog.length === 0 && issue.assignedTo?.id === meId
            ? created
            : null
  // Menit tahap Assigned → In Progress sebelum task menjadi milik saya.
  const beforeMine = (no: number, a: number, b: number) => (no === 1 && mineAt !== null && mineAt > a ? W(a, Math.min(b, mineAt)) : 0)
  // Tahap Assigned → In Progress bukan pelanggaran saya bila task belum pernah di-assign ke saya, atau (tahap berjalan) saat ini
  // di-assign ke orang/grup lain (mis. kembali ke antrean tim). Durasinya tetap ditampilkan sebagai milik tim lain.
  const notMineStage = (no: number, active: boolean) => no === 1 && me !== null && (mineAt === null || (active && issue.assignedTo?.id !== meId))

  // Assign Time: saat pertama kali ditugaskan ke orang (bukan grup). Bila perubahan assignee pertama berasal dari orang, berarti sudah sejak dibuat.
  const groups = new Set(groupIds)
  const isPerson = (id: string) => id !== '' && !groups.has(Number(id))
  const assigns = log.filter((e) => e.field === 'assignee')
  let assignAt: number | null = null
  let assignBy = issue.author
  if (assigns.length === 0) assignAt = issue.assignedTo && !groups.has(issue.assignedTo.id) ? created : null
  else if (isPerson(assigns[0]!.from)) assignAt = created
  else {
    const first = assigns.find((e) => isPerson(e.to))
    assignAt = first ? Date.parse(first.at) : null
    assignBy = first?.by || assignBy
  }

  const statusLog = log.filter((e) => e.field === 'status')
  const events: { t: number; key: Key | 'assigned'; by: string }[] = [
    { t: created, key: keyOf(statusLog[0]?.from ?? issue.status.name, pause), by: issue.author }
  ]
  if (assignAt !== null && !Number.isNaN(assignAt)) events.push({ t: Math.max(assignAt, created), key: 'assigned', by: assignBy })
  for (const e of statusLog) {
    const t = Date.parse(e.at)
    if (!Number.isNaN(t)) events.push({ t: Math.max(t, created), key: keyOf(e.to, pause), by: e.by ?? '' })
  }
  events.sort((a, b) => a.t - b.t) // stabil: urutan asli dipertahankan untuk waktu yang sama

  const stages: SlaStage[] = []
  let r = 0
  let cycle = 1
  let failed = false
  let testFailed = 0
  let finished = false
  let cancelled = false
  let pauseAt: number | null = null
  let resolvedAt: number | null = null
  let lastTesting: number | null = null
  let deployAt: number | null = null
  let open: Open | null = { no: 0, start: created, cycle: 1, paused: 0 }

  const limitOf = (no: number) => (no === 5 && failed ? null : (limits[no] ?? null))
  const limitFor = (o: Open) => (o.limit !== undefined ? o.limit : limitOf(o.no))
  const schedule = kind === 'dev' ? deploySchedule(issue, s) : null
  const labelOf = (no: number) => (no === 5 && failed ? 'Test-Failed → In Progress' : labels[no]!)
  const roleOf = (no: number): SlaRole => (no === 5 && failed ? 'dev' : roles[no]!)
  const close = (t: number, by: string) => {
    if (!open) return
    const queued = open.unscheduled ? W(open.start, t) - open.paused : queuedMin(open.no, open.start, t) + beforeMine(open.no, open.start, t)
    const minutes = Math.max(0, W(open.start, t) - open.paused - queued)
    const limit = limitFor(open)
    stages.push({
      no: open.no + 1,
      label: labelOf(open.no),
      cycle: open.cycle,
      start: iso(open.start),
      end: iso(t),
      minutes,
      limit,
      skipped: false,
      over: limit !== null && minutes > limit,
      paused: false,
      queued: false,
      excluded: open.paused + queued,
      scheduled: open.sched ? iso(open.start) : null,
      unscheduled: !!open.unscheduled,
      role: roleOf(open.no),
      mine: mineRoles.has(roleOf(open.no)) && !notMineStage(open.no, false),
      by
    })
    open = null
  }
  const startStage = (no: number, t: number, key?: Key | 'assigned') => {
    if (no >= last) {
      open = null
      return
    }
    const o: Open = { no, start: t, cycle, paused: 0 }
    // Test-Passed → Deployed: hitungan dimulai dari jadwal deploy (bila Test-Passed lebih awal dari jadwal).
    // Tanpa Tanggal Deploy, tahapan belum dihitung sampai jadwal deploy diisi.
    if (kind === 'dev' && !schedule && no === 5 && key === 'passed') o.unscheduled = true
    if (schedule && no === 5 && key === 'passed') {
      if (schedule.end === null) {
        if (schedule.start > t) Object.assign(o, { start: schedule.start, sched: true })
      } else if (t < schedule.end) {
        // Jam "Bebas": batasnya sampai akhir jam kerja di tanggal deploy (minimal batas pedoman).
        const st = Math.max(t, schedule.start)
        Object.assign(o, { start: st, sched: st > t, limit: Math.max(limits[5] ?? 0, W(st, schedule.end)) })
      }
    }
    open = o
  }

  for (const { t, key, by } of events) {
    // Keluar dari status jeda: waktu jeda dikurangkan dari tahapan yang berjalan.
    if (pauseAt !== null && key !== 'pause') {
      if (open) open.paused += W(Math.max(pauseAt, open.start), t)
      pauseAt = null
    }
    if (key === 'pause') {
      pauseAt ??= t
      continue
    }
    if (key === 'cancel') {
      open = null
      cancelled = true
      continue
    }
    if (key === 'testing') lastTesting = t
    if (key === 'deployed') deployAt ??= t
    // Support/Bug Fix tidak punya tahapan tes, tetapi jumlah Test Failed tetap dicatat.
    if (key === 'failed' && kind !== 'dev') testFailed++
    const rank = rankOf(kind, key)
    if (rank < 0) continue
    // Tahapan sudah selesai karena diserahkan ke tester; Resolved/Closed sesudahnya hanya mencatat waktu selesai (Total Waktu).
    if (finished && rank === r && resolvedAt === null && (key === 'resolved' || key === 'deployed')) {
      resolvedAt = t
      continue
    }
    if (key === 'assigned' && r >= 1) continue

    if (cancelled || (finished && rank < r)) {
      // Dibuka kembali setelah Rejected/Closed.
      cancelled = false
      finished = false
      resolvedAt = null
      if (key === 'progress') cycle++
      failed = false
      r = rank
      startStage(rank, t, key)
    } else if (rank > r) {
      close(t, by)
      for (let k = r + 1; k < rank; k++) {
        stages.push({
          no: k + 1,
          label: labels[k]!,
          cycle,
          start: iso(t),
          end: iso(t),
          minutes: 0,
          limit: limits[k] ?? null,
          skipped: true,
          over: false,
          paused: false,
          queued: false,
          excluded: 0,
          scheduled: null,
          unscheduled: false,
          role: roles[k]!,
          mine: mineRoles.has(roles[k]!),
          by
        })
      }
      r = rank
      if (key === 'failed') {
        failed = true
        testFailed++
      } else if (key === 'passed') failed = false
      if (rank === last) {
        finished = true
        resolvedAt = kind === 'dev' || key === 'resolved' || key === 'deployed' ? t : null
        open = null
      } else startStage(rank, t, key)
    } else if (rank < r) {
      // Mundur (mis. Test-Failed → In Progress): tahapan berjalan dibatalkan dan siklus baru dimulai.
      open = null
      if (key === 'progress') cycle++
      failed = false
      r = rank
      startStage(rank, t, key)
    } else if (key === 'failed' && !failed) {
      failed = true
      testFailed++
      startStage(rank, t, key)
    } else if (key === 'passed' && failed) {
      failed = false
      startStage(rank, t, key)
    }
  }

  let active: SlaStage | null = null
  const openNow = open as Open | null
  if (openNow && !finished && !cancelled) {
    const pausedNow = pauseAt !== null ? W(Math.max(pauseAt, openNow.start), now) : 0
    const queued = openNow.unscheduled
      ? W(openNow.start, now) - openNow.paused - pausedNow
      : queuedMin(openNow.no, openNow.start, now) + beforeMine(openNow.no, openNow.start, now)
    const minutes = Math.max(0, W(openNow.start, now) - openNow.paused - pausedNow - queued)
    const limit = limitFor(openNow)
    active = {
      no: openNow.no + 1,
      label: labelOf(openNow.no),
      cycle: openNow.cycle,
      start: iso(openNow.start),
      end: null,
      minutes,
      limit,
      skipped: false,
      over: limit !== null && minutes > limit,
      paused: pauseAt !== null,
      queued: queueOn && queueable(openNow.no) && queue.some(([x, y]) => x <= now && now <= y),
      excluded: openNow.paused + pausedNow + queued,
      scheduled: openNow.sched ? iso(openNow.start) : null,
      unscheduled: !!openNow.unscheduled,
      role: roleOf(openNow.no),
      mine: mineRoles.has(roleOf(openNow.no)) && !notMineStage(openNow.no, true),
      by: ''
    }
    stages.push(active)
  }

  const breaches = stages.filter((x) => x.over).length
  const myBreaches = stages.filter((x) => x.over && x.mine).length
  let state: SlaState
  if (active) {
    if (active.limit === null) state = 'none'
    else if (active.scheduled && now < Date.parse(active.scheduled)) state = 'scheduled'
    else if (active.unscheduled) state = 'unscheduled'
    else if (active.over) state = 'over'
    else if (active.queued) state = 'queued'
    else if (active.paused) state = 'paused'
    else state = active.minutes >= (active.limit * s.warnPercent) / 100 ? 'warn' : 'ok'
  } else state = finished || cancelled ? (myBreaches > 0 ? 'missed' : 'met') : 'none'

  return {
    kind,
    category,
    stages,
    active,
    state,
    remaining: active && active.limit !== null ? active.limit - active.minutes : null,
    breaches,
    myBreaches,
    activeMine: active?.mine ?? false,
    testFailed,
    assignTime: assignAt !== null ? iso(assignAt) : null,
    deployTime: deployAt !== null ? iso(deployAt) : null,
    totalMinutes: resolvedAt !== null ? W(created, resolvedAt) : null,
    workMinutes: assignAt !== null && lastTesting !== null ? W(assignAt, lastTesting) : null,
    finished: finished || cancelled
  }
}

// Teks singkat untuk badge tabel.
export function slaBadge(r: SlaResult, s?: SlaSettings): { text: string; cls: string; title: string } {
  const a = r.active
  const others = r.breaches - r.myBreaches
  const base = a ? `Tahap ${a.no}: ${a.label}${a.cycle > 1 ? ` (siklus ${a.cycle})` : ''} · PIC ${ROLE_LABEL[a.role]} · ${r.category.label}` : r.category.label
  const title = others > 0 ? `${base} · ${others} pelanggaran tim lain` : base
  if (r.state === 'scheduled' && a?.scheduled) {
    const t = new Date(a.scheduled)
    const p = (n: number) => String(n).padStart(2, '0')
    return {
      text: `Jadwal deploy ${p(t.getDate())}/${p(t.getMonth() + 1)} ${p(t.getHours())}:${p(t.getMinutes())}`,
      cls: 'badge-version',
      title: `${title} · hitungan dimulai saat jadwal deploy`
    }
  }
  if (r.state === 'unscheduled')
    return { text: 'Belum dijadwalkan deploy', cls: 'badge-version', title: `${title} · isi Tanggal Deploy dan Jam Deploy; hitungan dimulai saat jadwal deploy` }
  // Tahapan berjalan milik tim lain: ditampilkan netral dengan nama perannya.
  if (a && !a.mine && a.limit !== null && r.state !== 'none') {
    const left = r.remaining ?? 0
    return { text: `${ROLE_LABEL[a.role]} · ${left < 0 ? `lewat ${fmtMinutes(-left, s)}` : `sisa ${fmtMinutes(left, s)}`}`, cls: 'badge-colo', title }
  }
  switch (r.state) {
    case 'over':
      return { text: `Lewat ${fmtMinutes(-(r.remaining ?? 0), s)}`, cls: 'badge-bad', title }
    case 'warn':
      return { text: `Sisa ${fmtMinutes(r.remaining ?? 0, s)}`, cls: 'badge-warn', title }
    case 'ok':
      return { text: `Sisa ${fmtMinutes(r.remaining ?? 0, s)}`, cls: 'badge-ok', title }
    case 'paused':
      return { text: `Jeda · sisa ${fmtMinutes(r.remaining ?? 0, s)}`, cls: 'badge-version', title }
    case 'queued':
      return { text: `Antre · sisa ${fmtMinutes(r.remaining ?? 0, s)}`, cls: 'badge-version', title: `${title} · antre (aturan kerjakan satu per satu; lihat detail task)` }
    case 'met':
      return { text: 'Tercapai', cls: 'badge-ok', title }
    case 'missed':
      return { text: `${r.myBreaches} pelanggaran`, cls: 'badge-bad', title }
    default:
      return {
        text: r.myBreaches > 0 ? `${r.myBreaches} pelanggaran` : '-',
        cls: r.myBreaches > 0 ? 'badge-bad' : 'badge-colo',
        title: a ? `${title} · tanpa batas` : title
      }
  }
}

// Notifikasi SLA untuk task giliran saya pada tahapan peran saya: sekali saat hampir habis dan sekali saat lewat, per tahapan/siklus.
export function slaEvents(
  issues: RmIssue[],
  s: RedmineSettings,
  now: number,
  notified: Record<string, string>,
  groupIds: readonly number[] = [],
  meId?: number,
  past: readonly RmIssue[] = []
): NotifyEvent[] {
  if (!s.sla.enabled || !s.sla.notify) return []
  const queue = queueByIssue([...issues, ...past], meId, s.sla, now)
  const out: NotifyEvent[] = []
  // Lebih dari satu task In Progress sekaligus: sekali per kombinasi task.
  const running = s.sla.queueOne ? inProgressNow(issues) : []
  if (running.length > 1) {
    const ids = running.map((i) => i.id).sort((a, b) => a - b)
    const key = `sla-multi:${ids.join(',')}`
    if (!(key in notified))
      out.push({
        key,
        issueId: ids[0]!,
        kind: 'sla',
        title: `${running.length} task In Progress sekaligus`,
        body: `${ids.map((id) => `#${id}`).join(', ')} — kerjakan satu per satu agar perhitungan SLA antrean tetap benar.`,
        urgent: false
      })
  }
  for (const i of issues) {
    if (i.closed || bucketOf(i, s) !== 'mine') continue
    const r = evaluateSla(i, i.log, s.sla, now, groupIds, queue.get(i.id)?.intervals, meId)
    const a = r?.active
    if (!r || !a || !a.mine || a.limit === null || (r.state !== 'over' && r.state !== 'warn')) continue
    const key = `sla-${r.state}:${i.id}:${a.no}:${a.start}`
    if (key in notified) continue
    const over = r.state === 'over'
    out.push({
      key,
      issueId: i.id,
      kind: 'sla',
      title: over ? `⚠ SLA terlewati: ${a.label}` : `SLA hampir habis: ${a.label}`,
      body: `#${i.id} · ${i.projectName} — ${over ? 'lewat' : 'sisa'} ${fmtMinutes(Math.abs(r.remaining ?? 0), s.sla)} (batas ${fmtMinutes(a.limit, s.sla)}) — ${i.subject.slice(0, 120)}`,
      urgent: over
    })
  }
  return out
}
