// Logika murni Redmine (tanpa Electron/DOM): normalisasi respons, kelompok status, pemetaan proyek ke daerah,
// dan deteksi peristiwa notifikasi. Dipakai main process dan renderer, dan diuji di redmine.test.ts.
import {
  DEFAULT_REDMINE_SETTINGS,
  type RedmineSettings,
  type RmAttachment,
  type RmChange,
  type RmIssue,
  type RmJournal,
  type RmOption,
  type RmWatchUser,
  type RmRef,
  type RmRelated,
  type RmStatus,
  type SlaEvent,
  type SlaRole,
  type SlaSettings
} from './types'

// ---------- util ----------

const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

function ref(v: unknown): RmRef | null {
  if (typeof v !== 'object' || v === null) return null
  const r = v as Record<string, unknown>
  const id = num(r.id)
  return id === null ? null : { id, name: str(r.name) }
}

const rec = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

// Tanggal lokal YYYY-MM-DD (due date Redmine tidak punya zona waktu).
export function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const MAX_DESC = 4000

// ---------- normalisasi ----------

// full=true: deskripsi tidak dipotong (untuk form edit; daftar/snapshot memotong agar ringan).
export function normalizeIssue(raw: unknown, meId: number, full = false): RmIssue | null {
  const r = rec(raw)
  if (!r) return null
  const id = num(r.id)
  const project = ref(r.project)
  const status = ref(r.status)
  if (id === null || !project || !status) return null

  const fields: RmIssue['fields'] = []
  if (Array.isArray(r.custom_fields)) {
    for (const cf of r.custom_fields) {
      const c = rec(cf)
      const fid = c ? num(c.id) : null
      if (!c || fid === null) continue
      const value = Array.isArray(c.value) ? c.value.map(str).filter(Boolean).join(', ') : str(c.value)
      // Field kosong tetap disimpan (id-nya dibutuhkan untuk mengisinya, mis. Tanggal Deploy); tampilan menyaring yang kosong.
      fields.push({ id: fid, name: str(c.name), value: value.trim() })
    }
  }
  const field = (name: string) => fields.find((f) => f.name.toLowerCase() === name)?.value ?? ''

  const assigned = ref(r.assigned_to)
  return {
    id,
    subject: str(r.subject),
    description: full ? str(r.description) : str(r.description).slice(0, MAX_DESC),
    projectId: project.id,
    projectName: project.name,
    tracker: ref(r.tracker)?.name ?? '',
    trackerId: ref(r.tracker)?.id ?? 0,
    status,
    priority: ref(r.priority) ?? { id: 0, name: '' },
    author: ref(r.author)?.name.replace(/\s+/g, ' ') ?? '',
    assignedTo: assigned ? { id: assigned.id, name: assigned.name.replace(/\s+/g, ' ') } : null,
    mine: assigned?.id === meId,
    startDate: str(r.start_date) || null,
    dueDate: str(r.due_date) || null,
    doneRatio: num(r.done_ratio) ?? 0,
    estimatedHours: num(r.estimated_hours),
    createdOn: str(r.created_on),
    updatedOn: str(r.updated_on),
    version: ref(r.fixed_version)?.name ?? '',
    versionId: ref(r.fixed_version)?.id ?? null,
    product: field('v-tax product'),
    points: field('poin'),
    deployDate: field('tanggal deploy'),
    deployTime: field('jam deploy'),
    testFailedCycle: Number(field('test-failed cycle')) || 0,
    fields
  }
}

export function normalizeStatuses(raw: unknown): RmStatus[] {
  const list = rec(raw)?.issue_statuses
  if (!Array.isArray(list)) return []
  const out: RmStatus[] = []
  for (const s of list) {
    const r = rec(s)
    const id = r ? num(r.id) : null
    if (r && id !== null) out.push({ id, name: str(r.name), closed: r.is_closed === true })
  }
  return out
}

// Label atribut bawaan Redmine pada riwayat, beserta jenis id yang perlu diresolusi namanya.
const ATTR: Record<string, { label: string; ref?: RmChange['ref']; long?: boolean }> = {
  status_id: { label: 'Status' },
  assigned_to_id: { label: 'Ditugaskan ke', ref: 'user' },
  priority_id: { label: 'Prioritas', ref: 'priority' },
  fixed_version_id: { label: 'Target version', ref: 'version' },
  tracker_id: { label: 'Tracker', ref: 'tracker' },
  project_id: { label: 'Proyek', ref: 'project' },
  category_id: { label: 'Kategori' },
  subject: { label: 'Subject' },
  description: { label: 'Deskripsi', long: true },
  start_date: { label: 'Start date' },
  due_date: { label: 'Due date' },
  done_ratio: { label: '% Done' },
  estimated_hours: { label: 'Estimasi waktu (jam)' },
  parent_id: { label: 'Parent task' },
  is_private: { label: 'Privat' }
}

const MAX_CHANGE_VALUE = 300

// raw = journals; fields = custom field task (untuk nama field "cf" yang hanya berupa id).
export function normalizeJournals(raw: unknown, statuses: RmStatus[], fields: { id: number; name: string }[] = []): RmJournal[] {
  if (!Array.isArray(raw)) return []
  const statusName = (v: unknown) => (str(v) ? statuses.find((s) => String(s.id) === str(v))?.name || str(v) : '')
  const cfName = (v: string) => fields.find((f) => String(f.id) === v)?.name || `Custom field #${v}`
  const clip = (v: unknown) => {
    const s = str(v).trim()
    return s.length > MAX_CHANGE_VALUE ? `${s.slice(0, MAX_CHANGE_VALUE)}…` : s
  }
  const out: RmJournal[] = []
  for (const j of raw) {
    const r = rec(j)
    const id = r ? num(r.id) : null
    const user = r ? ref(r.user) : null
    if (!r || id === null || !user) continue
    const changes: RmChange[] = []
    if (Array.isArray(r.details)) {
      for (const d of r.details) {
        const x = rec(d)
        if (!x) continue
        const name = str(x.name)
        if (x.property === 'cf') {
          // Teks multi-baris di custom field diperlakukan seperti deskripsi.
          const long = /\n/.test(str(x.old_value)) || /\n/.test(str(x.new_value))
          changes.push({ label: cfName(name), from: long ? '' : clip(x.old_value), to: long ? '' : clip(x.new_value), ...(long ? { long } : {}) })
        } else if (x.property === 'attachment') {
          changes.push({ label: 'Lampiran', from: clip(x.old_value), to: clip(x.new_value), attachment: true })
        } else if (x.property === 'relation') {
          changes.push({
            label: `Relasi (${name.replace(/_/g, ' ')})`,
            from: str(x.old_value) ? `#${str(x.old_value)}` : '',
            to: str(x.new_value) ? `#${str(x.new_value)}` : ''
          })
        } else if (name === 'status_id') {
          changes.push({ label: 'Status', from: statusName(x.old_value), to: statusName(x.new_value) })
        } else {
          const a = ATTR[name]
          const long = a?.long === true
          changes.push({
            label: a?.label ?? name,
            from: long ? '' : clip(x.old_value),
            to: long ? '' : clip(x.new_value),
            ...(a?.ref ? { ref: a.ref } : {}),
            ...(long ? { long } : {})
          })
        }
      }
    }
    // Catatan privat tidak ditampilkan kecuali server memang mengirimnya; tetap hanya teks.
    out.push({ id, user: { id: user.id, name: user.name.replace(/\s+/g, ' ') }, notes: str(r.notes), createdOn: str(r.created_on), changes })
  }
  return out
}

// Perubahan status, assignee, dan prioritas dari journal, berurutan waktu, untuk perhitungan SLA. Nama status di-resolve dari id.
export function normalizeLog(raw: unknown, statuses: RmStatus[], priorities: { id: number; name: string }[] = []): SlaEvent[] {
  if (!Array.isArray(raw)) return []
  const statusName = (v: unknown) => statuses.find((s) => String(s.id) === str(v))?.name || str(v)
  const priorityName = (v: unknown) => priorities.find((p) => String(p.id) === str(v))?.name || str(v)
  const out: SlaEvent[] = []
  for (const j of raw) {
    const r = rec(j)
    const at = r ? str(r.created_on) : ''
    const by = (ref(r?.user)?.name ?? '').replace(/\s+/g, ' ')
    if (!r || !at || !Array.isArray(r.details)) continue
    for (const d of r.details) {
      const x = rec(d)
      if (!x || x.property !== 'attr') continue
      if (x.name === 'status_id') out.push({ at, field: 'status', from: statusName(x.old_value), to: statusName(x.new_value), by })
      else if (x.name === 'assigned_to_id') out.push({ at, field: 'assignee', from: str(x.old_value), to: str(x.new_value), by })
      else if (x.name === 'priority_id') out.push({ at, field: 'priority', from: priorityName(x.old_value), to: priorityName(x.new_value), by })
    }
  }
  return out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}

// ---------- kelompok status ----------

// mine = giliran saya; queue = antrean grup tim; waiting = bola di pihak lain; done = selesai di sisi saya.
// watch: task tim yang dipantau (Pengaturan → Task → Pantau tim), termasuk task grup saya yang belum diambil.
export type Bucket = 'mine' | 'waiting' | 'done' | 'watch'

type BucketConfig = Pick<RedmineSettings, 'waitingStatuses' | 'doneStatuses'>

const inList = (list: string[], name: string) => list.some((x) => x.trim().toLowerCase() === name)

export function bucketOf(issue: RmIssue, cfg: BucketConfig): Bucket {
  // Task yang tidak ditugaskan langsung ke saya hanya datang lewat Pantau tim.
  if (issue.watch || !issue.mine) return 'watch'
  const n = issue.status.name.trim().toLowerCase()
  if (inList(cfg.doneStatuses, n)) return 'done'
  if (inList(cfg.waitingStatuses, n)) return 'waiting'
  return 'mine'
}

// Urutan alur kerja (mengikuti query "TASK 1 - NEW" ... "TASK 9 - CLOSED"). Status tak dikenal ditaruh sesudahnya.
const STATUS_FLOW: RegExp[] = [
  /^new$/,
  /^in progress$/,
  /^feedback$/,
  /^pending$/,
  /^ready to test$/,
  /^testing$/,
  /^request for fat$/,
  /^fat$/,
  /^finish fat$/,
  /^failed$/,
  /^(test[- ]?)?passed$/,
  /^deploy$/,
  /^deployed$/,
  /^resolved$/,
  /^closed$/,
  /^rejected$/
]

export function statusRank(name: string): number {
  const n = name.trim().toLowerCase()
  const i = STATUS_FLOW.findIndex((re) => re.test(n))
  return i === -1 ? STATUS_FLOW.length : i
}

export const isUrgent = (issue: RmIssue): boolean => /^(urgent|immediate)$/i.test(issue.priority.name.trim())

// Overdue hanya berlaku bagi task yang sedang giliran saya (Ready to test yang lewat tempo bukan keterlambatan saya).
export function isOverdue(issue: RmIssue, bucket: Bucket, today: string): boolean {
  return bucket === 'mine' && issue.dueDate !== null && issue.dueDate < today
}

export function isDueToday(issue: RmIssue, bucket: Bucket, today: string): boolean {
  return bucket === 'mine' && issue.dueDate === today
}

// ---------- pemetaan proyek Redmine -> daerah ----------

export interface ProjectInfo {
  // "16.07" -> "1607"; null bila nama proyek tidak diawali kode.
  code: string | null
  core: string
  type: 'KAB' | 'KOTA' | null
}

function coreAndType(name: string): { core: string; type: 'KAB' | 'KOTA' | null } {
  let type: 'KAB' | 'KOTA' | null = null
  const words = name
    .toUpperCase()
    .replace(/[.,()]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .filter((w) => {
      if (w === 'KAB' || w === 'KABUPATEN') {
        type = 'KAB'
        return false
      }
      if (w === 'KOTA') {
        type = 'KOTA'
        return false
      }
      return true
    })
  return { core: words.join(' '), type }
}

export function parseProjectName(name: string): ProjectInfo {
  const m = /^\s*(\d{2})\.(\d{2})\s*-\s*(.+)$/.exec(name)
  const { core, type } = coreAndType(m ? m[3]! : name)
  return { code: m ? m[1]! + m[2]! : null, core, type }
}

export interface AreaRef {
  kode_area: string
  kota_kabupaten: string
  produk: string
}

export interface AreaIndex {
  codes: Set<string>
  byName: Map<string, { code: string; type: 'KAB' | 'KOTA' | null }[]>
}

export function buildAreaIndex(items: AreaRef[]): AreaIndex {
  const codes = new Set<string>()
  const byName: AreaIndex['byName'] = new Map()
  for (const i of items) {
    if (!i.kode_area || codes.has(i.kode_area)) continue
    codes.add(i.kode_area)
    const { core, type } = coreAndType(i.kota_kabupaten)
    if (!core) continue
    const list = byName.get(core) ?? []
    list.push({ code: i.kode_area, type })
    byName.set(core, list)
  }
  return { codes, byName }
}

export type MatchHow = 'manual' | 'code' | 'name'

// Urutan: koreksi manual (id proyek) -> kode di awal nama proyek -> nama daerah (jenis KAB/KOTA ikut dicocokkan).
export function matchArea(index: AreaIndex, projectId: number, projectName: string, overrides: Record<string, string>): { code: string; how: MatchHow } | null {
  const manual = overrides[String(projectId)]
  if (manual && index.codes.has(manual)) return { code: manual, how: 'manual' }
  const p = parseProjectName(projectName)
  if (p.code && index.codes.has(p.code)) return { code: p.code, how: 'code' }
  const cands = index.byName.get(p.core)
  if (cands) {
    const exact = cands.filter((c) => c.type === p.type)
    if (exact.length === 1) return { code: exact[0]!.code, how: 'name' }
    if (exact.length === 0 && cands.length === 1 && (p.type === null || cands[0]!.type === null)) return { code: cands[0]!.code, how: 'name' }
  }
  return null
}

// "37. PDL" -> "PDL"
export const productName = (v: string): string =>
  v
    .replace(/^\s*\d+\s*\.\s*/, '')
    .trim()
    .toUpperCase()

// Kunci kartu daerah per produk: "1607|PDL".
export const areaProductKey = (code: string, product: string): string => `${code}|${product.trim().toUpperCase()}`

// ---------- peristiwa notifikasi ----------

export type EventKind = 'assigned' | 'queue' | 'status' | 'ready-deploy' | 'returned' | 'comment' | 'due' | 'overdue' | 'deploy' | 'sla'

export interface NotifyEvent {
  // Kunci dedup (disimpan agar peristiwa berbasis waktu tidak diulang).
  key: string
  issueId: number
  kind: EventKind
  title: string
  body: string
  urgent: boolean
}

const label = (i: RmIssue) => `#${i.id} · ${i.projectName}`
const snippet = (t: string, n = 140) => {
  const s = t.replace(/\s+/g, ' ').trim()
  return s.length > n ? s.slice(0, n - 1) + '…' : s
}

function event(issue: RmIssue, kind: EventKind, key: string, title: string, body: string): NotifyEvent {
  const urgent = isUrgent(issue)
  return { key, issueId: issue.id, kind, title: urgent ? `⚠ ${title}` : title, body, urgent }
}

export interface Change {
  issue: RmIssue
  prev: RmIssue | null
}

// prev === null = pemuatan pertama (baseline): tidak ada notifikasi perubahan agar tidak membanjiri.
export function detectChanges(prev: RmIssue[] | null, next: RmIssue[]): Change[] {
  if (prev === null) return []
  const old = new Map(prev.map((i) => [i.id, i]))
  const out: Change[] = []
  for (const issue of next) {
    const p = old.get(issue.id) ?? null
    if (!p || p.updatedOn !== issue.updatedOn) out.push({ issue, prev: p })
  }
  return out
}

// Perubahan yang butuh riwayat (journals) untuk memastikan bukan perubahan saya sendiri.
export const needsJournals = (c: Change): boolean => c.prev !== null && c.prev.assignedTo?.id === c.issue.assignedTo?.id

export function classifyChange(c: Change, journals: RmJournal[] | null, me: RmRef, s: RedmineSettings): NotifyEvent | null {
  const { issue, prev } = c
  const stamp = issue.updatedOn

  // Masuk daftar (baru, atau dipindah ke saya/grup saya).
  if (prev === null || prev.assignedTo?.id !== issue.assignedTo?.id) {
    if (issue.mine) {
      if (!s.notifyAssigned) return null
      return event(issue, 'assigned', `assigned:${issue.id}:${stamp}`, 'Task baru untuk Anda', `${label(issue)} — ${snippet(issue.subject)}`)
    }
    if (!s.notifyTeamQueue) return null
    return event(issue, 'queue', `queue:${issue.id}:${stamp}`, issue.watch ? `Task baru di ${issue.watch.name}` : 'Task baru di antrean tim', `${label(issue)} — ${snippet(issue.subject)}`)
  }

  // Selebihnya hanya relevan bila ada jurnal dari orang lain sejak versi sebelumnya.
  if (!journals) return null
  const others = journals.filter((j) => j.user.id !== me.id && j.createdOn > prev.updatedOn)
  if (others.length === 0) return null
  const who = others[others.length - 1]!.user.name

  if (prev.status.id !== issue.status.id) {
    if (!s.notifyStatus) return null
    const to = issue.status.name
    const key = `status:${issue.id}:${stamp}`
    if (to.trim().toLowerCase() === 'test-passed') {
      return event(issue, 'ready-deploy', key, 'Test-Passed: siap deploy', `${label(issue)} — ${snippet(issue.subject)}`)
    }
    const wasWaiting = inList(s.waitingStatuses, prev.status.name.trim().toLowerCase())
    const nowWaiting = inList(s.waitingStatuses, to.trim().toLowerCase()) || inList(s.doneStatuses, to.trim().toLowerCase())
    if (issue.testFailedCycle > prev.testFailedCycle || (wasWaiting && !nowWaiting)) {
      return event(issue, 'returned', key, `Dikembalikan ke ${to}`, `${label(issue)} oleh ${who} — ${snippet(issue.subject)}`)
    }
    return event(issue, 'status', key, `Status → ${to}`, `${label(issue)} oleh ${who} — ${snippet(issue.subject)}`)
  }

  const withNotes = others.filter((j) => j.notes.trim() !== '')
  if (withNotes.length > 0) {
    if (!s.notifyComment) return null
    const last = withNotes[withNotes.length - 1]!
    return event(issue, 'comment', `comment:${issue.id}:${last.id}`, `Komentar baru dari ${last.user.name}`, `${label(issue)} — ${snippet(last.notes)}`)
  }
  return null
}

// Pengingat jatuh tempo: due hari ini sekali per hari, overdue sekali per task per due date.
export function dueEvents(issues: RmIssue[], today: string, s: RedmineSettings, notified: Record<string, string>): NotifyEvent[] {
  if (!s.notifyDue) return []
  const out: NotifyEvent[] = []
  for (const i of issues) {
    const b = bucketOf(i, s)
    if (isOverdue(i, b, today)) {
      const key = `overdue:${i.id}:${i.dueDate}`
      if (!(key in notified)) out.push(event(i, 'overdue', key, 'Task lewat jatuh tempo', `${label(i)} — due ${i.dueDate} — ${snippet(i.subject)}`))
    } else if (isDueToday(i, b, today)) {
      const key = `due:${i.id}:${today}`
      if (!(key in notified)) out.push(event(i, 'due', key, 'Jatuh tempo hari ini', `${label(i)} — ${snippet(i.subject)}`))
    }
  }
  return out
}

// Pengingat deploy: "HH:MM" -> sejak N menit sebelumnya sampai 2 jam sesudahnya; "Bebas"/kosong -> sejak 09:00.
export function deployEvents(issues: RmIssue[], now: Date, s: RedmineSettings, notified: Record<string, string>): NotifyEvent[] {
  if (!s.notifyDeploy) return []
  const today = localDate(now)
  const out: NotifyEvent[] = []
  for (const i of issues) {
    if (i.deployDate !== today || bucketOf(i, s) === 'done') continue
    const key = `deploy:${i.id}:${today}`
    if (key in notified) continue
    const m = /^(\d{1,2}):(\d{2})/.exec(i.deployTime.trim())
    let due: boolean
    let when: string
    if (m) {
      const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(m[1]), Number(m[2]))
      const diff = target.getTime() - now.getTime()
      due = diff <= s.deployLeadMin * 60_000 && diff >= -120 * 60_000
      when = `pukul ${m[1]!.padStart(2, '0')}:${m[2]}`
    } else {
      due = now.getHours() >= 9
      when = 'hari ini (jam bebas)'
    }
    if (due) out.push(event(i, 'deploy', key, `Jadwal deploy ${when}`, `${label(i)} — ${snippet(i.subject)}`))
  }
  return out
}

// ---------- pengaturan ----------

const nameList = (v: unknown, fallback: string[]): string[] => {
  if (!Array.isArray(v)) return fallback
  const seen = new Set<string>()
  const out: string[] = []
  for (const x of v) {
    const t = typeof x === 'string' ? x.trim().slice(0, 40) : ''
    if (t && !seen.has(t.toLowerCase()) && out.length < 30) {
      seen.add(t.toLowerCase())
      out.push(t)
    }
  }
  return out
}

const intIn = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : fallback

const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback)

// Daftar tim (grup Redmine) yang dipantau: id unik, nama dipendekkan, maksimal 20 tim.
export function sanitizeTeams(v: unknown): RmOption[] {
  if (!Array.isArray(v)) return []
  const out: RmOption[] = []
  for (const x of v) {
    const t = rec(x)
    const id = t ? num(t.id) : null
    if (!t || id === null || !Number.isInteger(id) || id <= 0 || out.some((o) => o.id === id) || out.length >= 20) continue
    out.push({ id, name: (str(t.name).replace(/\s+/g, ' ').trim() || `Grup #${id}`).slice(0, 80) })
  }
  return out
}

// Anggota tim yang dipantau: id unik, hanya untuk tim yang dipilih, maksimal 50 orang.
export function sanitizeWatchUsers(v: unknown, teams: RmOption[]): RmWatchUser[] {
  if (!Array.isArray(v)) return []
  const teamIds = new Set(teams.map((t) => t.id))
  const out: RmWatchUser[] = []
  for (const x of v) {
    const t = rec(x)
    const id = t ? num(t.id) : null
    const team = t ? num(t.team) : null
    if (!t || id === null || !Number.isInteger(id) || id <= 0 || team === null || !teamIds.has(team)) continue
    if (out.some((o) => o.id === id) || out.length >= 50) continue
    out.push({ id, team, name: (str(t.name).replace(/\s+/g, ' ').trim() || `Pengguna #${id}`).slice(0, 80) })
  }
  return out
}

export function sanitizeRedmineSettings(input: Partial<RedmineSettings>): RedmineSettings {
  const d = DEFAULT_REDMINE_SETTINGS
  const map: Record<string, string> = {}
  if (input.projectMap && typeof input.projectMap === 'object') {
    for (const [k, v] of Object.entries(input.projectMap)) {
      if (/^\d{1,9}$/.test(k) && typeof v === 'string' && /^[A-Za-z0-9]{1,12}$/.test(v) && Object.keys(map).length < 2000) map[k] = v
    }
  }
  return {
    baseUrl: typeof input.baseUrl === 'string' ? input.baseUrl.trim().replace(/\/+$/, '') : d.baseUrl,
    pollMinutes: intIn(input.pollMinutes, 1, 60, d.pollMinutes),
    timeoutSec: intIn(input.timeoutSec, 5, 120, d.timeoutSec),
    notifyEnabled: bool(input.notifyEnabled, d.notifyEnabled),
    notifyAssigned: bool(input.notifyAssigned, d.notifyAssigned),
    notifyTeamQueue: bool(input.notifyTeamQueue, d.notifyTeamQueue),
    notifyStatus: bool(input.notifyStatus, d.notifyStatus),
    notifyComment: bool(input.notifyComment, d.notifyComment),
    notifyDue: bool(input.notifyDue, d.notifyDue),
    notifyDeploy: bool(input.notifyDeploy, d.notifyDeploy),
    deployLeadMin: intIn(input.deployLeadMin, 0, 240, d.deployLeadMin),
    runInTray: bool(input.runInTray, d.runInTray),
    autoStart: bool(input.autoStart, d.autoStart),
    waitingStatuses: nameList(input.waitingStatuses, d.waitingStatuses),
    doneStatuses: nameList(input.doneStatuses, d.doneStatuses),
    projectMap: map,
    watchEnabled: bool(input.watchEnabled, d.watchEnabled),
    watchTeams: sanitizeTeams(input.watchTeams),
    watchMembers: bool(input.watchMembers, d.watchMembers),
    watchUsers: sanitizeWatchUsers(input.watchUsers, sanitizeTeams(input.watchTeams)),
    sla: sanitizeSla(input.sla)
  }
}

const HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const hm = (v: unknown, fallback: string, allowEmpty = false): string =>
  typeof v === 'string' && (HM_RE.test(v.trim()) || (allowEmpty && v.trim() === '')) ? v.trim() : fallback
const optNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 10_000 ? v : null)

const SLA_ROLES: SlaRole[] = ['assign', 'dev', 'qa', 'deploy', 'support']

export function sanitizeSla(input: unknown): SlaSettings {
  const d = DEFAULT_REDMINE_SETTINGS.sla
  const s = (rec(input) ?? {}) as Partial<SlaSettings>
  const days = Array.isArray(s.workDays) ? [...new Set(s.workDays.filter((x) => Number.isInteger(x) && x >= 0 && x <= 6))].sort() : d.workDays
  let workStart = hm(s.workStart, d.workStart)
  let workEnd = hm(s.workEnd, d.workEnd)
  if (workEnd <= workStart) [workStart, workEnd] = [d.workStart, d.workEnd]
  let breakStart = hm(s.breakStart, d.breakStart, true)
  let breakEnd = hm(s.breakEnd, d.breakEnd, true)
  // Istirahat harus utuh di dalam jam kerja; selain itu dianggap tidak ada.
  if (!breakStart || !breakEnd || breakEnd <= breakStart || breakStart < workStart || breakEnd > workEnd) [breakStart, breakEnd] = ['', '']
  const holidays = Array.isArray(s.holidays)
    ? [...new Set(s.holidays.filter((x): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x)))].sort().slice(0, 400)
    : d.holidays
  return {
    enabled: bool(s.enabled, d.enabled),
    notify: bool(s.notify, d.notify),
    queueOne: bool(s.queueOne, d.queueOne),
    myRoles: Array.isArray(s.myRoles) ? [...new Set(s.myRoles.filter((x) => SLA_ROLES.includes(x)))] : d.myRoles,
    workDays: days.length > 0 ? days : d.workDays,
    workStart,
    workEnd,
    breakStart,
    breakEnd,
    holidays,
    warnPercent: intIn(s.warnPercent, 10, 100, d.warnPercent),
    pauseStatuses: nameList(s.pauseStatuses, d.pauseStatuses),
    poinMinorMax: optNum(s.poinMinorMax),
    poinMediumMax: optNum(s.poinMediumMax),
    pointsPerDay:
      typeof s.pointsPerDay === 'number' && Number.isFinite(s.pointsPerDay) && s.pointsPerDay >= 0.5 && s.pointsPerDay <= 100 ? s.pointsPerDay : d.pointsPerDay
  }
}

// Mengembalikan pesan galat, atau null bila valid. https wajib (API key tidak boleh lewat http), kecuali localhost.
export function validateRedmineBaseUrl(raw: string): string | null {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return 'URL Redmine tidak valid.'
  }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1'
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return 'URL Redmine harus diawali https:// agar API key tidak terkirim polos.'
  if (u.username || u.password) return 'Jangan menaruh user/password di URL.'
  if (u.search || u.hash) return 'URL Redmine tidak boleh memuat query atau fragment.'
  return null
}

export const issueUrl = (baseUrl: string, id: number): string => `${baseUrl.replace(/\/+$/, '')}/issues/${id}`

export function normalizeAttachments(raw: unknown): RmAttachment[] {
  if (!Array.isArray(raw)) return []
  const out: RmAttachment[] = []
  for (const x of raw) {
    const r = rec(x)
    const id = r ? num(r.id) : null
    if (!r || id === null) continue
    out.push({
      id,
      filename: str(r.filename) || `lampiran-${id}`,
      size: num(r.filesize) ?? 0,
      contentType: str(r.content_type),
      description: str(r.description),
      author: str(ref(r.author)?.name).replace(/\s+/g, ' '),
      createdOn: str(r.created_on)
    })
  }
  return out
}

const REL_LABEL: Record<string, string> = {
  relates: 'Related to',
  duplicates: 'Duplicates',
  duplicated: 'Duplicated by',
  blocks: 'Blocks',
  blocked: 'Blocked by',
  precedes: 'Precedes',
  follows: 'Follows',
  copied_to: 'Copied to',
  copied_from: 'Copied from'
}
const REL_INVERSE: Record<string, string> = {
  duplicates: 'duplicated',
  duplicated: 'duplicates',
  blocks: 'blocked',
  blocked: 'blocks',
  precedes: 'follows',
  follows: 'precedes',
  copied_to: 'copied_from',
  copied_from: 'copied_to'
}

// Relasi dari sudut pandang task `issueId` (Redmine menyimpan satu arah saja, jadi dibalik bila task ini ada di sisi tujuan).
export function normalizeRelations(raw: unknown, issueId: number): { id: number; relation: string }[] {
  if (!Array.isArray(raw)) return []
  const out: { id: number; relation: string }[] = []
  for (const x of raw) {
    const r = rec(x)
    const from = r ? num(r.issue_id) : null
    const to = r ? num(r.issue_to_id) : null
    const type = r ? str(r.relation_type) : ''
    if (!r || from === null || to === null || !(type in REL_LABEL)) continue
    const mine = from === issueId
    out.push({ id: mine ? to : from, relation: REL_LABEL[mine ? type : (REL_INVERSE[type] ?? type)] ?? type })
  }
  return out
}

// Menggabungkan daftar id (relasi/subtask) dengan data ringkas task dari /issues.json; id yang tak terbaca tetap muncul sebagai "#id".
export function buildRelated(entries: { id: number; relation: string; subject?: string }[], issues: unknown, statuses: RmStatus[]): RmRelated[] {
  const byId = new Map<number, Record<string, unknown>>()
  if (Array.isArray(issues))
    for (const x of issues) {
      const r = rec(x)
      const id = r ? num(r.id) : null
      if (r && id !== null) byId.set(id, r)
    }
  return entries.map((e) => {
    const r = byId.get(e.id)
    const st = r ? ref(r.status) : null
    return {
      id: e.id,
      relation: e.relation,
      subject: (r ? str(r.subject) : '') || e.subject || '',
      tracker: r ? str(ref(r.tracker)?.name) : '',
      projectName: r ? str(ref(r.project)?.name) : '',
      status: st?.name ?? '',
      closed: st ? (statuses.find((s) => s.id === st.id)?.closed ?? false) : false,
      dueDate: r ? str(r.due_date) || null : null,
      doneRatio: r ? (num(r.done_ratio) ?? 0) : 0
    }
  })
}

// Gambar yang aman dipratinjau di dalam aplikasi (SVG sengaja tidak termasuk).
export const isPreviewableImage = (contentType: string): boolean => /^image\/(png|jpeg|gif|webp|bmp)$/i.test(contentType.trim())

// Jenis berkas yang boleh dibuka langsung dengan aplikasi bawaan Windows; selain itu hanya bisa disimpan (bukan dijalankan).
const OPENABLE = /\.(pdf|png|jpe?g|gif|webp|bmp|txt|log|csv|md|json|docx?|xlsx?|pptx?|odt|ods|odp|rtf)$/i
export const isOpenableFile = (filename: string): boolean => OPENABLE.test(filename.trim())

// Nama berkas aman untuk disimpan di disk (tanpa path dan karakter terlarang Windows).
export function safeFileName(name: string, fallback: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  const clean = base
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 120)
  return clean === '' ? fallback : clean
}
