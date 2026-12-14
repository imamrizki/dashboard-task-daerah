import { BrowserWindow, Notification, net, powerMonitor } from 'electron'
import type {
  RedmineSettings,
  RedmineSettingsInput,
  RedmineSettingsView,
  RedmineSnapshot,
  RedmineState,
  RedmineTestInfo,
  RedmineUpdate,
  RmIssueDetail,
  RmIssueMeta,
  RmIssue,
  RmJournal,
  RmOption,
  RmTeam,
  RmTeamMembers,
  RmRef,
  RmStatus
} from '../../shared/types'
import { DEFAULT_REDMINE_SETTINGS } from '../../shared/types'
import {
  classifyChange,
  detectChanges,
  deployEvents,
  dueEvents,
  localDate,
  needsJournals,
  sanitizeRedmineSettings,
  validateRedmineBaseUrl,
  type NotifyEvent
} from '../../shared/redmine'
import { slaEvents, slaKind } from '../../shared/sla'
import { desktopAllows, widenForChannels } from '../../shared/telegram'
import * as TG from './telegramService'
import { AppError } from './errors'
import * as C from './redmineClient'
import { readEncrypted, readJson, writeEncrypted, writeJson } from './storage'

const SETTINGS_FILE = 'redmine.json'
const SECRETS_FILE = 'redmine-secrets.enc'
const SNAPSHOT_FILE = 'redmine-snapshot.enc'
const STATE_FILE = 'redmine-state.json'

// Batas request riwayat per putaran polling, supaya lonjakan perubahan tidak membebani Redmine.
const MAX_JOURNAL_FETCH = 20
// Riwayat task tertutup yang ditarik untuk tab Selesai (hari sejak terakhir diperbarui).
const CLOSED_DAYS = 30
const NOTIFIED_KEEP_DAYS = 30
// Riwayat SLA yang diambil per putaran polling (sisanya menyusul di putaran berikutnya) dan jumlah permintaan paralel.
const MAX_LOG_FETCH = 40
const LOG_CONCURRENCY = 4
// Versi format riwayat SLA (2 = ikut mencatat perubahan prioritas). Riwayat versi lama diambil ulang bertahap.
const LOG_V = 2
// Task yang sudah keluar dari daftar saya tetap disimpan (untuk aturan antrean SLA) selama ini, maksimal sekian task.
const PAST_DAYS = 45
const MAX_PAST = 300
// Riwayat terakhir task yang baru keluar dari daftar saya yang diambil per putaran.
const MAX_PAST_FETCH = 10

// net.fetch memakai network stack Chromium (proxy sistem, CA Windows).
export const electronFetch: C.FetchFn = (input, init) => net.fetch(input, init)

interface Secrets {
  apiKey?: string
}

interface PersistedState {
  notified: Record<string, string>
}

// ---------- pengaturan ----------

export function loadSettings(): RedmineSettings {
  return sanitizeRedmineSettings(readJson<Partial<RedmineSettings>>(SETTINGS_FILE) ?? DEFAULT_REDMINE_SETTINGS)
}

function getApiKey(): string {
  return readEncrypted<Secrets>(SECRETS_FILE)?.apiKey ?? ''
}

export function getView(): RedmineSettingsView {
  return { ...loadSettings(), hasKey: getApiKey() !== '' }
}

function resolveInput(input: RedmineSettingsInput): { settings: RedmineSettings; apiKey: string } {
  const settings = sanitizeRedmineSettings(input)
  const bad = validateRedmineBaseUrl(settings.baseUrl)
  if (bad) throw new AppError('INVALID', bad)
  let apiKey: string
  if (input.apiKey === null) apiKey = ''
  else if (typeof input.apiKey === 'string') apiKey = input.apiKey.trim()
  else apiKey = getApiKey()
  if (apiKey.length > 200 || /\s/.test(apiKey)) throw new AppError('INVALID', 'API key tidak valid (tanpa spasi, maksimal 200 karakter).')
  return { settings, apiKey }
}

// Konfigurasi aktif untuk polling/aksi; galat NOT_CONFIGURED bila belum lengkap.
export function activeConfig(): { settings: RedmineSettings; cfg: C.RmConfig } {
  const settings = loadSettings()
  const apiKey = getApiKey()
  if (!apiKey || validateRedmineBaseUrl(settings.baseUrl)) {
    throw new AppError('NOT_CONFIGURED', 'URL Redmine dan API key belum diatur. Buka Pengaturan → Redmine.')
  }
  return { settings, cfg: { baseUrl: settings.baseUrl, apiKey, timeoutMs: settings.timeoutSec * 1000 } }
}

export function isConfigured(): boolean {
  const s = loadSettings()
  return getApiKey() !== '' && validateRedmineBaseUrl(s.baseUrl) === null
}

// Tray dan "tutup = sembunyi" hanya bila Redmine terkonfigurasi dan pengguna memintanya.
export function shouldRunInTray(): boolean {
  return isConfigured() && loadSettings().runInTray
}

// ---------- state ----------

let me: RmRef | null = null
let myGroups: number[] = []
let myGroupNames: RmOption[] = []
let statuses: RmStatus[] = []
let priorities: RmOption[] = []
let lastError: RedmineState['lastError'] = null
let timer: ReturnType<typeof setTimeout> | undefined
let inflight: Promise<RedmineSnapshot> | null = null
let hooks: { showWindow: () => void } = { showWindow: () => {} }

export function getState(): RedmineState {
  return { configured: isConfigured(), polling: inflight !== null, lastError }
}

function broadcast(channel: string, payload: unknown): void {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(channel, payload)
}

export function loadSnapshot(): RedmineSnapshot | null {
  const s = readEncrypted<RedmineSnapshot>(SNAPSHOT_FILE)
  return s && s.version === 1 && Array.isArray(s.issues) && s.me ? s : null
}

function loadPersisted(): PersistedState {
  const s = readJson<PersistedState>(STATE_FILE)
  return { notified: s && typeof s.notified === 'object' && s.notified !== null ? s.notified : {} }
}

function prune(notified: Record<string, string>, today: string): Record<string, string> {
  const cutoff = new Date(`${today}T00:00:00`)
  cutoff.setDate(cutoff.getDate() - NOTIFIED_KEEP_DAYS)
  const min = localDate(cutoff)
  return Object.fromEntries(Object.entries(notified).filter(([, d]) => d >= min))
}

async function ensureMe(cfg: C.RmConfig): Promise<RmRef> {
  if (!me) {
    const u = await C.getCurrentUser(cfg, electronFetch)
    me = { id: u.id, name: u.name }
    myGroups = u.groups
    myGroupNames = u.groupNames
  }
  return me
}

async function ensureStatuses(cfg: C.RmConfig): Promise<RmStatus[]> {
  if (statuses.length === 0) statuses = await C.listStatuses(cfg, electronFetch)
  return statuses
}

// Nama prioritas untuk riwayat; bila gagal, riwayat tetap diambil dengan id prioritas apa adanya.
async function ensurePriorities(cfg: C.RmConfig): Promise<RmOption[]> {
  if (priorities.length === 0) priorities = await C.listPriorities(cfg, electronFetch).catch(() => [])
  return priorities
}

// Untuk laporan SLA: pengguna, grup yang diketahui (profil + snapshot), dan daftar status.
export async function identity(cfg: C.RmConfig): Promise<{ me: RmRef; groups: number[]; statuses: RmStatus[] }> {
  const who = await ensureMe(cfg)
  const st = await ensureStatuses(cfg)
  const snap = loadSnapshot()
  return { me: who, groups: [...new Set([...myGroups, ...(snap?.groupIds ?? [])])], statuses: st }
}

// ---------- notifikasi ----------

function show(title: string, body: string, issueId: number | null, urgent: boolean): void {
  if (!Notification.isSupported()) return
  const n = new Notification({ title, body, urgency: urgent ? 'critical' : 'normal' })
  n.on('click', () => {
    hooks.showWindow()
    if (issueId !== null) broadcast('redmine:focus', issueId)
  })
  n.show()
}

// Lebih dari 3 peristiwa dalam satu putaran digabung agar tidak membanjiri layar.
function dispatch(events: NotifyEvent[]): void {
  if (events.length === 0) return
  if (events.length <= 3) {
    for (const e of events) show(e.title, e.body, e.issueId, e.urgent)
    return
  }
  const lines = events.slice(0, 4).map((e) => `• ${e.title.replace(/^⚠ /, '')}: ${e.body.split(' — ')[0]}`)
  if (events.length > 4) lines.push(`… dan ${events.length - 4} lainnya`)
  show(
    `${events.length} pembaruan task Redmine`,
    lines.join('\n'),
    null,
    events.some((e) => e.urgent)
  )
}

async function collectEvents(
  cfg: C.RmConfig,
  settings: RedmineSettings,
  who: RmRef,
  prev: RedmineSnapshot | null,
  next: RedmineSnapshot
): Promise<{ events: NotifyEvent[]; stateKeys: string[] }> {
  const st = await ensureStatuses(cfg).catch(() => statuses)
  // Task tertutup hanya untuk tampilan riwayat: tidak ikut deteksi perubahan maupun pengingat.
  // Task pantauan tim hanya diperhatikan selama masih ditugaskan ke tim itu sendiri (antrean), dan hanya untuk peristiwa
  // "task baru di tim"; yang sudah diambil anggota tim tidak memicu notifikasi.
  const tracked = (i: RmIssue) => !i.closed && (!i.watch || i.assignedTo?.id === i.watch.id)
  const nextOpen = next.issues.filter(tracked)
  const changes = detectChanges(prev && prev.me.id === who.id ? prev.issues.filter(tracked) : null, nextOpen)
  const events: NotifyEvent[] = []
  let fetched = 0
  for (const c of changes) {
    let journals: RmJournal[] | null = null
    if (needsJournals(c) && !c.issue.watch && fetched < MAX_JOURNAL_FETCH) {
      fetched++
      // Galat jaringan di sini membatalkan putaran (snapshot tidak disimpan) sehingga perubahan terdeteksi lagi nanti.
      // (Task pantauan tim tidak butuh jurnal: hanya peristiwa "task baru di tim" yang dipakai.)
      journals = (await C.getIssue(cfg, electronFetch, c.issue.id, who.id, st)).journals
    }
    const e = classifyChange(c, journals, who, settings)
    if (e && (!c.issue.watch || e.kind === 'queue')) events.push(e)
  }
  const now = new Date()
  const persisted = loadPersisted()
  const timed = [
    ...dueEvents(nextOpen, localDate(now), settings, persisted.notified),
    ...deployEvents(nextOpen, now, settings, persisted.notified),
    ...slaEvents(next.issues.filter((i) => !i.watch || i.log), settings, now.getTime(), persisted.notified, next.groupIds, next.me.id, next.past)
  ]
  return { events: [...events, ...timed], stateKeys: timed.map((e) => e.key) }
}

// ---------- riwayat SLA ----------

// Riwayat dipakai ulang dari snapshot sebelumnya selama updatedOn sama; yang belum ada diambil bertahap.
async function attachLogs(cfg: C.RmConfig, settings: RedmineSettings, prev: RedmineSnapshot | null, issues: RmIssue[]): Promise<void> {
  if (!settings.sla.enabled) return
  const old = new Map((prev?.issues ?? []).map((i) => [i.id, i]))
  const missing: RmIssue[] = []
  for (const i of issues) {
    if (!slaKind(i.tracker)) continue
    const p = old.get(i.id)
    // Riwayat versi lama (tanpa nama pelaku) diambil ulang.
    if (p?.log && p.updatedOn === i.updatedOn && p.logV === LOG_V) {
      i.log = p.log
      i.logV = LOG_V
    } else missing.push(i)
  }
  if (missing.length === 0) return
  const st = await ensureStatuses(cfg).catch(() => statuses)
  const pr = await ensurePriorities(cfg)
  // Prioritas: task terbuka yang baru berubah, lalu task terbuka lain, terakhir task tertutup.
  const score = (i: RmIssue) => (i.closed ? 2 : old.get(i.id)?.log ? 0 : 1)
  const queue = missing.sort((a, b) => score(a) - score(b)).slice(0, MAX_LOG_FETCH)
  const worker = async () => {
    for (let i = queue.shift(); i; i = queue.shift()) {
      try {
        i.log = await C.getIssueLog(cfg, electronFetch, i.id, st, pr)
        i.logV = LOG_V
      } catch (e) {
        // API key ditolak menggagalkan putaran; galat lain (mis. 403 satu task) cukup dilewati.
        if (e instanceof AppError && e.code === 'AUTH') throw e
        const p = old.get(i.id)
        if (p?.log) {
          i.log = p.log
          i.logV = p.logV
        }
      }
    }
  }
  await Promise.all(Array.from({ length: LOG_CONCURRENCY }, worker))
}

// Task yang keluar dari daftar saya (dioper ke QA, ditutup lewat rentang tab Selesai, dsb.) disimpan beserta riwayatnya,
// supaya periode saya mengerjakannya tetap terhitung sebagai "sibuk" dalam aturan antrean SLA.
// Riwayat terakhirnya diambil sekali saat keluar (memuat perpindahan assignee); bila gagal, dianggap berhenti saat terlihat keluar.
async function collectPast(cfg: C.RmConfig, settings: RedmineSettings, prev: RedmineSnapshot | null, issues: RmIssue[], whoId: number): Promise<RmIssue[]> {
  if (!settings.sla.enabled || !settings.sla.queueOne || !prev || prev.me.id !== whoId) return []
  const ids = new Set(issues.map((i) => i.id))
  const nowIso = new Date().toISOString()
  const left = prev.issues.filter((i) => !ids.has(i.id) && i.log && (i.mine || i.log.some((e) => e.field === 'assignee' && e.to === String(whoId))))
  const st = await ensureStatuses(cfg).catch(() => statuses)
  const pr = await ensurePriorities(cfg)
  const fresh: RmIssue[] = []
  for (const [n, i] of left.entries()) {
    const copy: RmIssue = { ...i, goneAt: nowIso }
    if (n < MAX_PAST_FETCH) {
      try {
        copy.log = await C.getIssueLog(cfg, electronFetch, i.id, st, pr)
        copy.logV = LOG_V
        delete copy.goneAt
      } catch (e) {
        if (e instanceof AppError && e.code === 'AUTH') throw e
      }
    }
    fresh.push(copy)
  }
  const cutoff = Date.now() - PAST_DAYS * 86_400_000
  const lastSeen = (i: RmIssue) => Date.parse(i.goneAt ?? i.log?.[i.log.length - 1]?.at ?? i.updatedOn)
  const freshIds = new Set(fresh.map((i) => i.id))
  return [...fresh, ...(prev.past ?? []).filter((i) => !ids.has(i.id) && !freshIds.has(i.id))]
    .filter((i) => lastSeen(i) >= cutoff)
    .slice(0, MAX_PAST)
}

// ---------- pantau tim ----------

// Task terbuka tim yang dipantau (Pengaturan → Task → Pantau tim). Galat satu tim tidak menggagalkan polling:
// task tim itu dari snapshot sebelumnya dipakai lagi. Hanya API key ditolak yang diteruskan.
async function collectWatched(cfg: C.RmConfig, settings: RedmineSettings, prev: RedmineSnapshot | null, whoId: number, ownIds: Set<number>): Promise<RmIssue[]> {
  if (!settings.watchEnabled || settings.watchTeams.length === 0) return []
  const out = new Map<number, RmIssue>()
  for (const team of settings.watchTeams) {
    let list: RmIssue[]
    try {
      list = await C.listTeamIssues(cfg, electronFetch, whoId, team.id, settings.watchMembers)
    } catch (e) {
      if (e instanceof AppError && e.code === 'AUTH') throw e
      list = (prev?.issues ?? []).filter((i) => i.watch?.id === team.id)
    }
    for (const i of list) if (!ownIds.has(i.id) && !out.has(i.id)) out.set(i.id, { ...i, watch: team, log: undefined, logV: undefined })
  }
  // Orang terpilih: task terbuka yang ditugaskan langsung ke orang itu (tidak perlu bila semua anggota sudah disertakan).
  const byId = new Map(settings.watchTeams.map((t) => [t.id, t]))
  for (const u of settings.watchMembers ? [] : settings.watchUsers) {
    const team = byId.get(u.team)
    if (!team || u.id === whoId) continue
    let list: RmIssue[]
    try {
      list = await C.listTeamIssues(cfg, electronFetch, whoId, u.id, false)
    } catch (e) {
      if (e instanceof AppError && e.code === 'AUTH') throw e
      list = (prev?.issues ?? []).filter((i) => i.watch && i.assignedTo?.id === u.id)
    }
    for (const i of list) if (!ownIds.has(i.id) && !out.has(i.id)) out.set(i.id, { ...i, watch: team, log: undefined, logV: undefined })
  }
  return [...out.values()]
}

// ---------- polling ----------

function runPoll(): Promise<RedmineSnapshot> {
  if (inflight) return inflight
  inflight = (async () => {
    const { settings, cfg } = activeConfig()
    const who = await ensureMe(cfg)
    const open = await C.listMyIssues(cfg, electronFetch, who.id)
    const prev = loadSnapshot()
    // Riwayat tertutup (Closed/Rejected) hanya pelengkap tab Selesai: bila gagal, pakai yang tersimpan agar polling utama tidak ikut gagal.
    const since = localDate(new Date(Date.now() - CLOSED_DAYS * 86_400_000))
    const closed = await C.listMyClosedIssues(cfg, electronFetch, who.id, since).catch(() => (prev?.issues ?? []).filter((i) => i.closed))
    const openIds = new Set(open.map((i) => i.id))
    // assigned_to_id=me juga memuat task yang ditugaskan ke grup saya. Task grup hanya ditampilkan bila grup itu dipilih
    // di Pantau tim (sumber tunggal pemantauan tim); task grup yang tertutup tidak diambil.
    const groupOpen = open.filter((i) => !i.mine)
    // Grup dari profil, ditambah assignee task grup (assigned_to_id=me tanpa ditugaskan langsung ke saya = grup saya).
    const groupIds = [...new Set([...myGroups, ...groupOpen.filter((i) => i.assignedTo).map((i) => i.assignedTo!.id)])]
    const selected = new Map((settings.watchEnabled ? settings.watchTeams : []).map((t) => [t.id, t]))
    const fromGroups = groupOpen.flatMap((i) => {
      const team = i.assignedTo ? selected.get(i.assignedTo.id) : undefined
      return team ? [{ ...i, watch: team }] : []
    })
    const own = [...open.filter((i) => i.mine), ...fromGroups, ...closed.filter((i) => i.mine && !openIds.has(i.id))]
    await attachLogs(cfg, settings, prev, own)
    const past = await collectPast(cfg, settings, prev, own, who.id)
    // Task tim yang dipantau ditambahkan terakhir (yang sudah ada di daftar saya tidak diduplikasi).
    const watched = await collectWatched(cfg, settings, prev, who.id, new Set(own.map((i) => i.id)))
    const issues = [...own, ...watched]
    const next: RedmineSnapshot = { version: 1, syncedAt: new Date().toISOString(), me: who, issues, groupIds, past }

    // Peristiwa disusun untuk gabungan saluran (desktop dan Telegram), lalu disaring per saluran.
    const tg = TG.active()
    if (settings.notifyEnabled || tg) {
      const { events, stateKeys } = await collectEvents(cfg, widenForChannels(settings, tg), who, prev, next)
      if (stateKeys.length > 0) {
        const today = localDate(new Date())
        const persisted = loadPersisted()
        for (const k of stateKeys) persisted.notified[k] = today
        writeJson(STATE_FILE, { notified: prune(persisted.notified, today) } satisfies PersistedState)
      }
      dispatch(events.filter((e) => desktopAllows(e.kind, settings)))
      TG.notify(events, settings.baseUrl)
    }
    writeEncrypted(SNAPSHOT_FILE, next)
    return next
  })()
    .then((s) => {
      lastError = null
      broadcast('redmine:snapshot', s)
      return s
    })
    .catch((err: unknown) => {
      const e = err instanceof AppError ? err : new AppError('UNKNOWN', 'Terjadi kesalahan internal.')
      if (!(err instanceof AppError)) console.error('[redmine poll]', err)
      lastError = { code: e.code, message: e.message }
      throw e
    })
    .finally(() => {
      inflight = null
      broadcast('redmine:state', getState())
    })
  broadcast('redmine:state', getState())
  return inflight
}

function schedule(): void {
  clearTimeout(timer)
  timer = undefined
  if (!isConfigured()) return
  const { pollMinutes } = loadSettings()
  timer = setTimeout(() => {
    runPoll()
      .catch((e: unknown) => {
        // Key ditolak: berhenti polling sampai pengaturan diubah (tidak ada gunanya mengulang).
        if (e instanceof AppError && e.code === 'AUTH') {
          if (Notification.isSupported()) new Notification({ title: 'Redmine: API key ditolak', body: e.message }).show()
          return 'stop' as const
        }
        return undefined
      })
      .then((r) => {
        if (r !== 'stop') schedule()
      })
  }, pollMinutes * 60_000)
}

export function refresh(): Promise<RedmineSnapshot> {
  return runPoll().finally(schedule)
}

export function start(h: { showWindow: () => void }): void {
  hooks = h
  // Setelah komputer bangun dari tidur, ambil data baru segera.
  powerMonitor.on('resume', () => {
    if (isConfigured()) void refresh().catch(() => {})
  })
  if (isConfigured()) void refresh().catch(() => {})
}

export function stop(): void {
  clearTimeout(timer)
  timer = undefined
}

// ---------- IPC-facing ----------

export async function testConnection(input: RedmineSettingsInput): Promise<RedmineTestInfo> {
  const { settings, apiKey } = resolveInput(input)
  if (!apiKey) throw new AppError('INVALID', 'API key wajib diisi.')
  const u = await C.getCurrentUser({ baseUrl: settings.baseUrl, apiKey, timeoutMs: settings.timeoutSec * 1000 }, electronFetch)
  return { user: u.name, login: u.login }
}

export function saveSettings(input: RedmineSettingsInput, onApplied: (s: RedmineSettings) => void): RedmineSettingsView {
  const { settings, apiKey } = resolveInput(input)
  // Rahasia lebih dulu: bila enkripsi gagal, pengaturan lama tidak berubah setengah jalan.
  if (input.apiKey !== undefined) writeEncrypted(SECRETS_FILE, { apiKey } satisfies Secrets)
  writeJson(SETTINGS_FILE, settings)
  // URL/key berubah: identitas dan cache status tidak berlaku lagi.
  me = null
  statuses = []
  priorities = []
  metaCache.clear()
  lastError = null
  onApplied(settings)
  if (isConfigured()) void refresh().catch(() => {})
  else stop()
  broadcast('redmine:state', getState())
  return getView()
}

async function detail(id: number): Promise<RmIssueDetail> {
  if (!Number.isInteger(id) || id <= 0) throw new AppError('INVALID', 'Nomor task tidak valid.')
  const { cfg } = activeConfig()
  const who = await ensureMe(cfg)
  const st = await ensureStatuses(cfg)
  const d = await C.getIssue(cfg, electronFetch, id, who.id, st, await ensurePriorities(cfg))
  // Redmine lama (< 5.0) tidak mengenal include=allowed_statuses: daftar kosong atau hanya status sekarang.
  // Sebagai gantinya tampilkan semua status; Redmine tetap menolak perpindahan yang tidak diizinkan workflow saat disimpan.
  if (!d.allowedStatuses.some((s) => s.id !== d.issue.status.id) && st.length > 0) return { ...d, allowedStatuses: st, statusesFallback: true }
  return d
}

export const issueDetail = detail

// Tracker task yang ditautkan di teks (maks 100 sekaligus).
export async function issueTrackers(ids: number[]): Promise<Record<number, string>> {
  if (!Array.isArray(ids) || ids.length > 100 || !ids.every((x) => Number.isInteger(x) && x > 0)) throw new AppError('INVALID', 'Daftar nomor task tidak valid.')
  const { cfg } = activeConfig()
  return C.getIssueTrackers(cfg, electronFetch, [...new Set(ids)])
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const isId = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0
const bad = (what: string) => new AppError('INVALID', `${what} tidak valid.`)

const MAX_UPLOADS = 20
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024

function validateUpdate(change: RedmineUpdate): void {
  const c = change as Record<string, unknown>
  if (c.notes !== undefined && (typeof c.notes !== 'string' || c.notes.length > 20_000)) throw bad('Komentar')
  if (c.privateNotes !== undefined && typeof c.privateNotes !== 'boolean') throw bad('Catatan privat')
  for (const k of ['statusId', 'trackerId', 'priorityId'] as const)
    if (c[k] !== undefined && !isId(c[k])) throw bad(k === 'statusId' ? 'Status' : k === 'trackerId' ? 'Tracker' : 'Prioritas')
  for (const k of ['assignedToId', 'fixedVersionId'] as const)
    if (c[k] !== undefined && c[k] !== null && !isId(c[k])) throw bad(k === 'assignedToId' ? 'Penerima tugas' : 'Versi')
  if (c.subject !== undefined && (typeof c.subject !== 'string' || c.subject.trim() === '' || c.subject.length > 255))
    throw bad('Subject (wajib, maksimal 255 karakter)')
  if (c.description !== undefined && (typeof c.description !== 'string' || c.description.length > 200_000)) throw bad('Deskripsi')
  for (const k of ['startDate', 'dueDate'] as const)
    if (c[k] !== undefined && c[k] !== null && !(typeof c[k] === 'string' && DATE_RE.test(c[k] as string))) throw bad('Tanggal')
  if (
    c.estimatedHours !== undefined &&
    c.estimatedHours !== null &&
    !(typeof c.estimatedHours === 'number' && c.estimatedHours >= 0 && c.estimatedHours <= 100_000)
  )
    throw bad('Estimasi waktu')
  if (c.doneRatio !== undefined && !(Number.isInteger(c.doneRatio) && (c.doneRatio as number) >= 0 && (c.doneRatio as number) <= 100)) throw bad('% Done')
  const cf = change.customFields
  if (cf !== undefined) {
    const ok = Array.isArray(cf) && cf.length <= 60 && cf.every((f) => Number.isInteger(f.id) && typeof f.value === 'string' && f.value.length <= 5000)
    if (!ok) throw bad('Custom field')
  }
  const up = change.uploads
  if (up !== undefined) {
    const ok =
      Array.isArray(up) &&
      up.length <= MAX_UPLOADS &&
      up.every(
        (f) =>
          typeof f === 'object' &&
          f !== null &&
          typeof f.filename === 'string' &&
          f.filename.trim() !== '' &&
          f.filename.length <= 255 &&
          !/[\\/]/.test(f.filename) &&
          typeof f.contentType === 'string' &&
          f.contentType.length <= 255 &&
          f.data instanceof Uint8Array &&
          f.data.byteLength > 0 &&
          f.data.byteLength <= MAX_UPLOAD_BYTES
      )
    if (!ok) throw bad(`Lampiran (maksimal ${MAX_UPLOADS} berkas, masing-masing ${MAX_UPLOAD_BYTES / 1024 / 1024} MB)`)
  }
  const t = change.timeEntry
  if (t !== undefined) {
    const ok =
      typeof t === 'object' &&
      t !== null &&
      typeof t.hours === 'number' &&
      t.hours > 0 &&
      t.hours <= 1000 &&
      isId(t.activityId) &&
      (t.comments === undefined || (typeof t.comments === 'string' && t.comments.length <= 1024))
    if (!ok) throw bad('Catatan waktu (jam harus > 0 dan aktivitas dipilih)')
  }
}

export async function updateIssue(id: number, change: RedmineUpdate): Promise<RmIssueDetail> {
  if (!Number.isInteger(id) || id <= 0) throw new AppError('INVALID', 'Nomor task tidak valid.')
  validateUpdate(change)
  const { cfg } = activeConfig()
  const r = await C.updateIssue(cfg, electronFetch, id, change)
  const d = await detail(id)
  // Segarkan daftar di latar belakang; perubahan saya sendiri tidak memicu notifikasi (dicek lewat riwayat).
  void refresh().catch(() => {})
  return r.timeError ? { ...d, warning: `Task tersimpan, tetapi catatan waktu gagal: ${r.timeError}` } : d
}

// Pilihan form edit di-cache per proyek (jarang berubah); definisi custom field sama untuk semua proyek.
const META_TTL_MS = 10 * 60_000
const metaCache = new Map<number, { at: number; meta: RmIssueMeta }>()

export async function issueMeta(projectId: number): Promise<RmIssueMeta> {
  if (!Number.isInteger(projectId) || projectId <= 0) throw new AppError('INVALID', 'Proyek tidak valid.')
  const hit = metaCache.get(projectId)
  if (hit && Date.now() - hit.at < META_TTL_MS) return hit.meta
  const { cfg } = activeConfig()
  const meta = await C.getIssueMeta(cfg, electronFetch, projectId)
  metaCache.set(projectId, { at: Date.now(), meta })
  return meta
}

// Pilihan tim untuk Pantau tim: grup Redmine (dari /groups.json, atau dari keanggotaan proyek task saya), ditambah grup
// yang sudah dipilih dan grup assignee task antrean di snapshot.
export async function teams(): Promise<RmTeam[]> {
  const { cfg, settings } = activeConfig()
  const who = await ensureMe(cfg)
  const snap = loadSnapshot()
  const own = (snap?.issues ?? []).filter((i) => !i.watch)
  const list = await C.listGroups(cfg, electronFetch, own.map((i) => i.projectId))
  const out = new Map(list.map((g) => [g.id, g.name]))
  for (const g of myGroupNames) if (!out.has(g.id)) out.set(g.id, g.name)
  for (const t of settings.watchTeams) if (!out.has(t.id)) out.set(t.id, t.name)
  for (const i of own) if (!i.mine && i.assignedTo && i.assignedTo.id !== who.id && !out.has(i.assignedTo.id)) out.set(i.assignedTo.id, i.assignedTo.name)
  const mineIds = new Set([...myGroups, ...(snap?.groupIds ?? [])])
  return [...out]
    .map(([id, name]) => ({ id, name, mine: mineIds.has(id) }))
    .sort((a, b) => Number(b.mine) - Number(a.mine) || a.name.localeCompare(b.name))
}

// Anggota satu tim untuk pilihan orang di Pantau tim; orang yang sudah dipilih tetap tampil, saya sendiri tidak.
export async function teamMembers(groupId: number): Promise<RmTeamMembers> {
  if (!Number.isInteger(groupId) || groupId <= 0) throw new AppError('INVALID', 'Id tim tidak valid.')
  const { cfg, settings } = activeConfig()
  const who = await ensureMe(cfg)
  const r = await C.listGroupMembers(cfg, electronFetch, who.id, groupId)
  const out = new Map(r.members.map((u) => [u.id, u.name]))
  for (const u of settings.watchUsers) if (u.team === groupId && !out.has(u.id)) out.set(u.id, u.name)
  out.delete(who.id)
  return { complete: r.complete, members: [...out].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)) }
}

export function testNotify(): void {
  if (!Notification.isSupported()) throw new AppError('INVALID', 'Notifikasi tidak didukung di sistem ini.')
  show('Dashboard Akses Daerah', 'Notifikasi desktop berfungsi.', null, false)
}
