// Klien REST Redmine: header X-Redmine-API-Key, redirect tidak diikuti, tanpa credential di URL.
import type { RedmineUpdate, RmAttachment, RmUploadFile, RmFieldDef, RmIssue, RmIssueMeta, RmJournal, RmOption, RmRelated, RmStatus, RmTeamMembers, SlaEvent } from '../../shared/types'
import {
  buildRelated,
  normalizeAttachments,
  normalizeIssue,
  normalizeJournals,
  normalizeLog,
  normalizeRelations,
  normalizeStatuses
} from '../../shared/redmine'
import { AppError } from './errors'

export interface RmConfig {
  baseUrl: string
  apiKey: string
  timeoutMs: number
}

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>

const PAGE = 100
const MAX_PAGES = 5

// Nilai array dikirim sebagai parameter berulang (mis. f[]=a&f[]=b untuk filter Redmine).
type Query = Record<string, string | number | string[]>

function messageFromErrors(body: unknown): string {
  const errors = (body as { errors?: unknown })?.errors
  if (Array.isArray(errors) && errors.length > 0) return errors.map(String).join('; ')
  return 'Redmine menolak perubahan.'
}

async function request(
  cfg: RmConfig,
  fetchFn: FetchFn,
  method: 'GET' | 'PUT' | 'POST',
  path: string,
  query: Query = {},
  body?: unknown,
  raw?: Uint8Array
): Promise<unknown> {
  const url = new URL(cfg.baseUrl.replace(/\/+$/, '') + path)
  for (const [k, v] of Object.entries(query)) {
    if (Array.isArray(v)) for (const x of v) url.searchParams.append(k, x)
    else url.searchParams.set(k, String(v))
  }

  const headers: Record<string, string> = { Accept: 'application/json', 'X-Redmine-API-Key': cfg.apiKey }
  let payload: string | Uint8Array | undefined
  if (raw) {
    // Unggah berkas: isi mentah, sesuai /uploads.json Redmine.
    headers['Content-Type'] = 'application/octet-stream'
    payload = raw
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }

  let res: Response
  try {
    res = await fetchFn(url.toString(), {
      method,
      headers,
      body: payload as RequestInit['body'],
      redirect: 'error',
      // Unggahan besar diberi waktu lebih lama.
      signal: AbortSignal.timeout(raw ? Math.max(cfg.timeoutMs, 120_000) : cfg.timeoutMs)
    })
  } catch (err) {
    const e = err as { name?: string; message?: string; cause?: { code?: string } }
    if (e.name === 'TimeoutError' || e.name === 'AbortError') {
      throw new AppError('TIMEOUT', `Redmine tidak merespons dalam ${Math.round(cfg.timeoutMs / 1000)} detik.`)
    }
    throw new AppError('NETWORK', `Tidak bisa menghubungi Redmine (${e.cause?.code ?? e.message ?? 'error jaringan'}).`)
  }

  if (res.status === 401) throw new AppError('AUTH', 'API key ditolak Redmine (HTTP 401). Periksa key di My account → API access key.')
  if (res.status === 403) throw new AppError('HTTP', 'Akses ditolak (HTTP 403). REST API mungkin belum diaktifkan, atau akun tidak berhak.')
  if (res.status === 404) throw new AppError('HTTP', 'Tidak ditemukan di Redmine (HTTP 404).')

  let json: unknown = null
  const text = await res.text()
  if (text.trim() !== '') {
    try {
      json = JSON.parse(text)
    } catch {
      if (res.ok) throw new AppError('BAD_RESPONSE', 'Respons Redmine bukan JSON yang valid.')
    }
  }
  if (res.status === 422) throw new AppError('REJECTED', messageFromErrors(json))
  if (res.status === 413) throw new AppError('REJECTED', 'Berkas terlalu besar untuk diterima Redmine (HTTP 413).')
  if (!res.ok) throw new AppError('HTTP', `Redmine membalas HTTP ${res.status}.`)
  return json
}

// groups: id grup tempat pengguna menjadi anggota (untuk membedakan penugasan ke grup/antrean dari penugasan ke orang).
// groupNames: id dan nama grup yang sama (untuk menandai "grup saya" di pilihan Pantau tim).
export async function getCurrentUser(
  cfg: RmConfig,
  fetchFn: FetchFn
): Promise<{ id: number; login: string; name: string; groups: number[]; groupNames: RmOption[] }> {
  const json = (await request(cfg, fetchFn, 'GET', '/users/current.json', { include: 'groups' })) as { user?: Record<string, unknown> } | null
  const u = json?.user
  if (!u || typeof u.id !== 'number') throw new AppError('BAD_RESPONSE', 'Respons Redmine tidak memuat data pengguna.')
  const name = `${typeof u.firstname === 'string' ? u.firstname : ''} ${typeof u.lastname === 'string' ? u.lastname : ''}`.replace(/\s+/g, ' ').trim()
  const groupNames = (Array.isArray(u.groups) ? u.groups : [])
    .map((g) => g as { id?: unknown; name?: unknown })
    .filter((g): g is { id: number; name?: unknown } => typeof g?.id === 'number')
    .map((g) => ({ id: g.id, name: (typeof g.name === 'string' ? g.name : String(g.id)).replace(/\s+/g, ' ').trim() }))
  return { id: u.id, login: typeof u.login === 'string' ? u.login : '', name: name || String(u.login ?? ''), groups: groupNames.map((g) => g.id), groupNames }
}

export async function listStatuses(cfg: RmConfig, fetchFn: FetchFn): Promise<RmStatus[]> {
  return normalizeStatuses(await request(cfg, fetchFn, 'GET', '/issue_statuses.json'))
}

// Daftar prioritas (id -> nama) untuk membaca perubahan prioritas di riwayat.
export async function listPriorities(cfg: RmConfig, fetchFn: FetchFn): Promise<RmOption[]> {
  return opt(await request(cfg, fetchFn, 'GET', '/enumerations/issue_priorities.json'), 'issue_priorities')
}

// Semua task terbuka yang ditugaskan ke pengguna atau grupnya ("me"). Redmine membatasi 100 per halaman.
export async function listMyIssues(cfg: RmConfig, fetchFn: FetchFn, meId: number): Promise<RmIssue[]> {
  const out: RmIssue[] = []
  for (let page = 0; page < MAX_PAGES; page++) {
    const json = (await request(cfg, fetchFn, 'GET', '/issues.json', {
      assigned_to_id: 'me',
      status_id: 'open',
      sort: 'updated_on:desc',
      limit: PAGE,
      offset: page * PAGE
    })) as { issues?: unknown[]; total_count?: number } | null
    if (!json || !Array.isArray(json.issues)) throw new AppError('BAD_RESPONSE', 'Respons Redmine tidak memuat daftar task.')
    for (const raw of json.issues) {
      const i = normalizeIssue(raw, meId)
      if (i) out.push(i)
    }
    const total = typeof json.total_count === 'number' ? json.total_count : out.length
    if (json.issues.length < PAGE || (page + 1) * PAGE >= total) break
  }
  return out
}

// Task tertutup (Closed/Rejected) yang diperbarui sejak tanggal tertentu, untuk tab Selesai. Dibatasi 2 halaman.
export async function listMyClosedIssues(cfg: RmConfig, fetchFn: FetchFn, meId: number, since: string): Promise<RmIssue[]> {
  const out: RmIssue[] = []
  for (let page = 0; page < 2; page++) {
    const json = (await request(cfg, fetchFn, 'GET', '/issues.json', {
      assigned_to_id: 'me',
      status_id: 'closed',
      updated_on: `>=${since}`,
      sort: 'updated_on:desc',
      limit: PAGE,
      offset: page * PAGE
    })) as { issues?: unknown[]; total_count?: number } | null
    if (!json || !Array.isArray(json.issues)) throw new AppError('BAD_RESPONSE', 'Respons Redmine tidak memuat daftar task.')
    for (const raw of json.issues) {
      const i = normalizeIssue(raw, meId)
      if (i) out.push({ ...i, closed: true })
    }
    const total = typeof json.total_count === 'number' ? json.total_count : out.length
    if (json.issues.length < PAGE || (page + 1) * PAGE >= total) break
  }
  return out
}

// Task terbuka milik satu tim (grup) untuk fitur Pantau tim. members=false: hanya yang masih ditugaskan ke grup itu;
// members=true: termasuk yang sudah diambil anggotanya (filter Redmine "Assignee's group", grup itu sendiri ikut).
export async function listTeamIssues(cfg: RmConfig, fetchFn: FetchFn, meId: number, groupId: number, members: boolean): Promise<RmIssue[]> {
  const out: RmIssue[] = []
  for (let page = 0; page < MAX_PAGES; page++) {
    const base: Query = { sort: 'updated_on:desc', limit: PAGE, offset: page * PAGE }
    const filter: Query = members
      ? {
          set_filter: '1',
          'f[]': ['status_id', 'member_of_group'],
          'op[status_id]': 'o',
          'op[member_of_group]': '=',
          'v[member_of_group][]': [String(groupId)]
        }
      : { assigned_to_id: groupId, status_id: 'open' }
    const json = (await request(cfg, fetchFn, 'GET', '/issues.json', { ...base, ...filter })) as { issues?: unknown[]; total_count?: number } | null
    if (!json || !Array.isArray(json.issues)) throw new AppError('BAD_RESPONSE', 'Respons Redmine tidak memuat daftar task.')
    for (const raw of json.issues) {
      const i = normalizeIssue(raw, meId)
      if (i) out.push(i)
    }
    const total = typeof json.total_count === 'number' ? json.total_count : out.length
    if (json.issues.length < PAGE || (page + 1) * PAGE >= total) break
  }
  return out
}

// Daftar grup (tim) untuk pilihan Pantau tim. /groups.json hanya untuk admin; bila ditolak, grup dikumpulkan dari
// keanggotaan proyek-proyek yang diberikan (proyek task saya).
export async function listGroups(cfg: RmConfig, fetchFn: FetchFn, projectIds: number[]): Promise<RmOption[]> {
  const out = new Map<number, string>()
  try {
    const j = (await request(cfg, fetchFn, 'GET', '/groups.json', { limit: PAGE })) as { groups?: { id?: number; name?: string }[] } | null
    for (const g of j?.groups ?? []) if (typeof g.id === 'number') out.set(g.id, g.name ?? String(g.id))
  } catch (err) {
    if (err instanceof AppError && err.code === 'AUTH') throw err
  }
  if (out.size === 0) {
    const queue = [...new Set(projectIds)].slice(0, 40)
    const worker = async () => {
      for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
        try {
          const j = (await request(cfg, fetchFn, 'GET', `/projects/${id}/memberships.json`, { limit: PAGE })) as {
            memberships?: { group?: { id?: number; name?: string } }[]
          } | null
          for (const m of j?.memberships ?? []) if (typeof m.group?.id === 'number') out.set(m.group.id, m.group.name ?? String(m.group.id))
        } catch (err) {
          if (err instanceof AppError && err.code === 'AUTH') throw err
        }
      }
    }
    await Promise.all(Array.from({ length: 4 }, worker))
  }
  return [...out].map(([id, name]) => ({ id, name: name.replace(/\s+/g, ' ').trim() })).sort((a, b) => a.name.localeCompare(b.name))
}

// Anggota satu grup untuk pilihan orang di Pantau tim. /groups/:id.json?include=users hanya untuk admin; bila ditolak,
// anggota dikumpulkan dari assignee task terbuka tim itu (complete=false).
export async function listGroupMembers(cfg: RmConfig, fetchFn: FetchFn, meId: number, groupId: number): Promise<RmTeamMembers> {
  const sort = (m: Map<number, string>) =>
    [...m].map(([id, name]) => ({ id, name: name.replace(/\s+/g, ' ').trim() })).sort((a, b) => a.name.localeCompare(b.name))
  try {
    const j = (await request(cfg, fetchFn, 'GET', `/groups/${groupId}.json`, { include: 'users' })) as {
      group?: { users?: { id?: number; name?: string }[] }
    } | null
    const users = j?.group?.users
    if (Array.isArray(users)) {
      const m = new Map<number, string>()
      for (const u of users) if (typeof u.id === 'number') m.set(u.id, u.name ?? String(u.id))
      return { members: sort(m), complete: true }
    }
  } catch (err) {
    if (err instanceof AppError && err.code === 'AUTH') throw err
  }
  const m = new Map<number, string>()
  for (const i of await listTeamIssues(cfg, fetchFn, meId, groupId, true)) {
    if (i.assignedTo && i.assignedTo.id !== groupId) m.set(i.assignedTo.id, i.assignedTo.name)
  }
  return { members: sort(m), complete: false }
}

export interface ProjectIssueQuery {
  // Id atau identifier proyek induk; subproject ikut diambil (perilaku bawaan Redmine).
  project: string
  // Rentang Created Date (YYYY-MM-DD, inklusif).
  from: string
  to: string
  mine: boolean
  maxIssues: number
  // Kolom tanggal untuk rentang (bawaan Created Date).
  dateField?: 'created_on' | 'start_date'
}

// Semua task (terbuka dan tertutup) di proyek dan subproject-nya untuk laporan SLA.
export async function listProjectIssues(
  cfg: RmConfig,
  fetchFn: FetchFn,
  meId: number,
  q: ProjectIssueQuery,
  onPage?: (loaded: number, total: number) => void
): Promise<RmIssue[]> {
  const out: RmIssue[] = []
  for (let page = 0; ; page++) {
    const query: Query = { project_id: q.project, status_id: '*', [q.dateField ?? 'created_on']: `><${q.from}|${q.to}`, sort: 'id', limit: PAGE, offset: page * PAGE }
    if (q.mine) query.assigned_to_id = 'me'
    const json = (await request(cfg, fetchFn, 'GET', '/issues.json', query)) as { issues?: unknown[]; total_count?: number } | null
    if (!json || !Array.isArray(json.issues)) throw new AppError('BAD_RESPONSE', 'Respons Redmine tidak memuat daftar task.')
    const total = typeof json.total_count === 'number' ? json.total_count : out.length + json.issues.length
    if (total > q.maxIssues) throw new AppError('INVALID', `Ada ${total} task pada periode ini (batas ${q.maxIssues}). Perkecil rentang tanggal.`)
    for (const raw of json.issues) {
      const i = normalizeIssue(raw, meId)
      if (i) out.push(i)
    }
    onPage?.(out.length, total)
    if (json.issues.length < PAGE || (page + 1) * PAGE >= total) break
  }
  return out
}

// Id grup yang menjadi anggota proyek (untuk membedakan penugasan ke grup/antrean tim dari penugasan ke orang).
export async function listProjectGroups(cfg: RmConfig, fetchFn: FetchFn, project: string): Promise<number[]> {
  const out = new Set<number>()
  for (let page = 0; page < 10; page++) {
    const j = (await request(cfg, fetchFn, 'GET', `/projects/${encodeURIComponent(project)}/memberships.json`, { limit: PAGE, offset: page * PAGE })) as {
      memberships?: { group?: { id?: number } }[]
      total_count?: number
    } | null
    const list = j?.memberships ?? []
    for (const m of list) if (typeof m.group?.id === 'number') out.add(m.group.id)
    if (list.length < PAGE || (page + 1) * PAGE >= (j?.total_count ?? 0)) break
  }
  return [...out]
}

// Riwayat status/assignee satu task untuk SLA (permintaan ringan, tanpa lampiran/relasi).
export async function getIssueLog(cfg: RmConfig, fetchFn: FetchFn, id: number, statuses: RmStatus[], priorities: RmOption[] = []): Promise<SlaEvent[]> {
  const json = (await request(cfg, fetchFn, 'GET', `/issues/${id}.json`, { include: 'journals' })) as { issue?: { journals?: unknown } } | null
  if (!json?.issue) throw new AppError('BAD_RESPONSE', 'Respons Redmine tidak memuat task.')
  return normalizeLog(json.issue.journals, statuses, priorities)
}

export interface IssueDetailRaw {
  issue: RmIssue
  journals: RmJournal[]
  log: SlaEvent[]
  allowedStatuses: RmStatus[]
  attachments: RmAttachment[]
  related: RmRelated[]
  subtasks: RmRelated[]
}

// Tracker beberapa task sekaligus (untuk label tautan task, mis. BUGFIX#123). Task yang tidak bisa dilihat tidak ada di hasil.
export async function getIssueTrackers(cfg: RmConfig, fetchFn: FetchFn, ids: number[]): Promise<Record<number, string>> {
  const out: Record<number, string> = {}
  if (ids.length === 0) return out
  const json = (await request(cfg, fetchFn, 'GET', '/issues.json', { issue_id: ids.join(','), status_id: '*', limit: PAGE })) as {
    issues?: { id?: unknown; tracker?: { name?: unknown } }[]
  } | null
  for (const i of json?.issues ?? []) if (typeof i?.id === 'number' && typeof i.tracker?.name === 'string') out[i.id] = i.tracker.name
  return out
}

export async function getIssue(cfg: RmConfig, fetchFn: FetchFn, id: number, meId: number, statuses: RmStatus[], priorities: RmOption[] = []): Promise<IssueDetailRaw> {
  const json = (await request(cfg, fetchFn, 'GET', `/issues/${id}.json`, { include: 'journals,allowed_statuses,attachments,relations,children' })) as {
    issue?: Record<string, unknown>
  } | null
  const raw = json?.issue
  const issue = raw ? normalizeIssue(raw, meId, true) : null
  if (!raw || !issue) throw new AppError('BAD_RESPONSE', 'Respons Redmine tidak memuat task.')
  const rels = normalizeRelations(raw.relations, id)
  const kids: { id: number; relation: string; subject?: string }[] = []
  if (Array.isArray(raw.children)) {
    for (const c of raw.children) {
      const r = typeof c === 'object' && c !== null ? (c as Record<string, unknown>) : null
      if (r && typeof r.id === 'number') kids.push({ id: r.id, relation: '', subject: typeof r.subject === 'string' ? r.subject : '' })
    }
  }
  // Satu permintaan tambahan untuk subject/status; bila gagal, daftar tetap tampil tanpa rincian.
  let summary: unknown = null
  const ids = [...new Set([...rels, ...kids].map((e) => e.id))].slice(0, 100)
  if (ids.length > 0) {
    try {
      summary = ((await request(cfg, fetchFn, 'GET', '/issues.json', { issue_id: ids.join(','), status_id: '*', limit: 100 })) as { issues?: unknown } | null)
        ?.issues
    } catch (e) {
      if (e instanceof AppError && e.code === 'AUTH') throw e
    }
  }
  return {
    issue,
    journals: normalizeJournals(raw.journals, statuses, issue.fields),
    log: normalizeLog(raw.journals, statuses, priorities),
    allowedStatuses: normalizeStatuses({ issue_statuses: raw.allowed_statuses }),
    attachments: normalizeAttachments(raw.attachments),
    related: buildRelated(rels, summary, statuses),
    subtasks: buildRelated(kids, summary, statuses)
  }
}

// Mengunggah satu berkas ke Redmine; token yang dikembalikan dipakai untuk melampirkannya ke task.
export async function uploadFile(cfg: RmConfig, fetchFn: FetchFn, file: RmUploadFile): Promise<string> {
  let json: unknown
  try {
    json = await request(cfg, fetchFn, 'POST', '/uploads.json', { filename: file.filename }, undefined, file.data)
  } catch (err) {
    if (err instanceof AppError) throw new AppError(err.code, `Gagal mengunggah ${file.filename}: ${err.message}`)
    throw err
  }
  const token = (json as { upload?: { token?: unknown } } | null)?.upload?.token
  if (typeof token !== 'string' || token === '') throw new AppError('BAD_RESPONSE', `Redmine tidak mengembalikan token unggahan untuk ${file.filename}.`)
  return token
}

export async function updateIssue(cfg: RmConfig, fetchFn: FetchFn, id: number, change: RedmineUpdate): Promise<{ timeError?: string }> {
  const issue: Record<string, unknown> = {}
  if (change.notes !== undefined && change.notes.trim() !== '') {
    issue.notes = change.notes
    if (change.privateNotes) issue.private_notes = true
  }
  if (change.statusId !== undefined) issue.status_id = change.statusId
  if (change.trackerId !== undefined) issue.tracker_id = change.trackerId
  if (change.subject !== undefined) issue.subject = change.subject
  if (change.description !== undefined) issue.description = change.description
  if (change.priorityId !== undefined) issue.priority_id = change.priorityId
  // Redmine mengosongkan isian lewat string kosong.
  if (change.assignedToId !== undefined) issue.assigned_to_id = change.assignedToId ?? ''
  if (change.fixedVersionId !== undefined) issue.fixed_version_id = change.fixedVersionId ?? ''
  if (change.startDate !== undefined) issue.start_date = change.startDate ?? ''
  if (change.dueDate !== undefined) issue.due_date = change.dueDate ?? ''
  if (change.estimatedHours !== undefined) issue.estimated_hours = change.estimatedHours ?? ''
  if (change.doneRatio !== undefined) issue.done_ratio = change.doneRatio
  if (change.customFields && change.customFields.length > 0) issue.custom_fields = change.customFields
  const files = change.uploads ?? []
  const hasIssue = Object.keys(issue).length > 0 || files.length > 0
  if (!hasIssue && !change.timeEntry) throw new AppError('INVALID', 'Tidak ada perubahan untuk dikirim.')
  if (files.length > 0) {
    const uploads: { token: string; filename: string; content_type: string }[] = []
    for (const f of files) uploads.push({ token: await uploadFile(cfg, fetchFn, f), filename: f.filename, content_type: f.contentType })
    issue.uploads = uploads
  }
  if (hasIssue) await request(cfg, fetchFn, 'PUT', `/issues/${id}.json`, {}, { issue })
  if (change.timeEntry) {
    const t = change.timeEntry
    try {
      await request(
        cfg,
        fetchFn,
        'POST',
        '/time_entries.json',
        {},
        { time_entry: { issue_id: id, hours: t.hours, activity_id: t.activityId, ...(t.comments ? { comments: t.comments } : {}) } }
      )
    } catch (err) {
      // Task sudah tersimpan; kegagalan catatan waktu dilaporkan terpisah agar tidak dikira semuanya gagal.
      if (!hasIssue) throw err
      return { timeError: err instanceof AppError ? err.message : 'Catatan waktu gagal disimpan.' }
    }
  }
  return {}
}

const opt = (raw: unknown, key: string): RmOption[] => {
  const list = (raw as Record<string, unknown> | null)?.[key]
  if (!Array.isArray(list)) return []
  const out: RmOption[] = []
  for (const x of list) {
    const r = x as { id?: unknown; name?: unknown }
    if (typeof r?.id === 'number') out.push({ id: r.id, name: typeof r.name === 'string' ? r.name : String(r.id) })
  }
  return out
}

export function parseFieldDefs(raw: unknown): RmFieldDef[] | null {
  const list = (raw as { custom_fields?: unknown[] } | null)?.custom_fields
  if (!Array.isArray(list)) return null
  const out: RmFieldDef[] = []
  for (const x of list) {
    const r = x as Record<string, unknown>
    if (r.customized_type !== 'issue' || typeof r.id !== 'number') continue
    const pv = Array.isArray(r.possible_values)
      ? (r.possible_values as { value?: unknown }[]).map((v) => (typeof v?.value === 'string' ? v.value : '')).filter((v) => v !== '')
      : null
    out.push({
      id: r.id,
      name: typeof r.name === 'string' ? r.name : '',
      format: typeof r.field_format === 'string' ? r.field_format : 'string',
      required: r.is_required === true,
      multiple: r.multiple === true,
      options: pv && pv.length > 0 ? pv : null
    })
  }
  return out
}

// Pilihan untuk form edit. Tiap bagian diambil terpisah: yang ditolak (mis. 403 tanpa izin) menjadi daftar kosong.
export async function getIssueMeta(cfg: RmConfig, fetchFn: FetchFn, projectId: number): Promise<RmIssueMeta> {
  const soft = async <T>(p: Promise<T>, fallback: T): Promise<T> => {
    try {
      return await p
    } catch (err) {
      // Kunci ditolak berarti semuanya gagal; teruskan agar pesan yang benar muncul.
      if (err instanceof AppError && err.code === 'AUTH') throw err
      return fallback
    }
  }
  const get = (path: string, query: Query = {}) => request(cfg, fetchFn, 'GET', path, query)

  const members = async (): Promise<RmOption[]> => {
    const out = new Map<number, RmOption>()
    for (let page = 0; page < 3; page++) {
      const j = (await get(`/projects/${projectId}/memberships.json`, { limit: PAGE, offset: page * PAGE })) as {
        memberships?: { user?: { id?: number; name?: string }; group?: { id?: number; name?: string } }[]
        total_count?: number
      } | null
      const list = j?.memberships ?? []
      for (const m of list) {
        const u = m.user ?? m.group
        if (u && typeof u.id === 'number') out.set(u.id, { id: u.id, name: (u.name ?? String(u.id)).replace(/\s+/g, ' ') })
      }
      if (list.length < PAGE || (page + 1) * PAGE >= (j?.total_count ?? 0)) break
    }
    return [...out.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  const versions = async (): Promise<RmOption[]> => {
    const j = (await get(`/projects/${projectId}/versions.json`)) as { versions?: { id?: number; name?: string; status?: string }[] } | null
    // Versi yang sudah ditutup tidak bisa dipilih di Redmine.
    return (j?.versions ?? [])
      .filter((v) => typeof v.id === 'number' && v.status !== 'closed')
      .map((v) => ({ id: v.id as number, name: v.name ?? String(v.id) }))
  }

  const [trackers, priorities, activities, vers, users, defs] = await Promise.all([
    soft(
      get('/trackers.json').then((j) => opt(j, 'trackers')),
      [] as RmOption[]
    ),
    soft(
      get('/enumerations/issue_priorities.json').then((j) => opt(j, 'issue_priorities')),
      [] as RmOption[]
    ),
    soft(
      get('/enumerations/time_entry_activities.json').then((j) => opt(j, 'time_entry_activities')),
      [] as RmOption[]
    ),
    soft(versions(), [] as RmOption[]),
    soft(members(), [] as RmOption[]),
    soft(
      get('/custom_fields.json').then((j) => parseFieldDefs(j)),
      null as RmFieldDef[] | null
    )
  ])
  return { trackers, priorities, users, versions: vers, activities, fieldDefs: defs }
}

export interface DownloadedAttachment {
  filename: string
  contentType: string
  data: Buffer
}

// Unduh isi lampiran. URL isi berasal dari respons Redmine, jadi wajib satu origin dengan baseUrl
// (kalau tidak, API key bisa terkirim ke host lain); redirect tidak diikuti.
export async function downloadAttachment(cfg: RmConfig, fetchFn: FetchFn, id: number, maxBytes: number): Promise<DownloadedAttachment> {
  const meta = (await request(cfg, fetchFn, 'GET', `/attachments/${id}.json`)) as { attachment?: Record<string, unknown> } | null
  const a = meta?.attachment
  const contentUrl = typeof a?.content_url === 'string' ? a.content_url : ''
  const size = typeof a?.filesize === 'number' ? a.filesize : 0
  if (!a || contentUrl === '') throw new AppError('BAD_RESPONSE', 'Respons Redmine tidak memuat lampiran.')
  if (size > maxBytes) throw new AppError('INVALID', `Lampiran terlalu besar (${(size / 1048576).toFixed(1)} MB; batas ${Math.round(maxBytes / 1048576)} MB).`)

  let target: URL
  try {
    target = new URL(contentUrl)
  } catch {
    throw new AppError('BAD_RESPONSE', 'Alamat lampiran dari Redmine tidak valid.')
  }
  if (target.origin !== new URL(cfg.baseUrl).origin) throw new AppError('BAD_RESPONSE', 'Alamat lampiran bukan milik server Redmine; unduhan dibatalkan.')

  let res: Response
  try {
    res = await fetchFn(target.toString(), {
      method: 'GET',
      headers: { 'X-Redmine-API-Key': cfg.apiKey },
      redirect: 'error',
      signal: AbortSignal.timeout(Math.max(cfg.timeoutMs, 60_000))
    })
  } catch (err) {
    const e = err as { name?: string; message?: string }
    if (e.name === 'TimeoutError' || e.name === 'AbortError') throw new AppError('TIMEOUT', 'Unduhan lampiran melewati batas waktu.')
    throw new AppError('NETWORK', 'Tidak bisa mengunduh lampiran dari Redmine.')
  }
  if (res.status === 401) throw new AppError('AUTH', 'API key ditolak Redmine (HTTP 401).')
  if (!res.ok) throw new AppError('HTTP', `Redmine membalas HTTP ${res.status} saat mengunduh lampiran.`)
  const data = Buffer.from(await res.arrayBuffer())
  if (data.length > maxBytes) throw new AppError('INVALID', 'Lampiran terlalu besar.')
  return {
    filename: typeof a.filename === 'string' ? a.filename : `lampiran-${id}`,
    contentType: typeof a.content_type === 'string' ? a.content_type : '',
    data
  }
}
