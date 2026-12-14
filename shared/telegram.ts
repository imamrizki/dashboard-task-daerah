// Notifikasi Telegram ke chat pribadi: pengaturan, pemetaan jenis peristiwa, dan format pesan (HTML Telegram).
// Pesan dikirim oleh proses utama aplikasi desktop lewat bot milik pengguna sendiri, jadi hanya terkirim saat aplikasi berjalan.
import type { EventKind, NotifyEvent } from './redmine'
import type { RedmineSettings } from './types'

export type TgKind = 'assigned' | 'queue' | 'status' | 'comment' | 'due' | 'deploy' | 'sla'

export const TG_KINDS: { id: TgKind; label: string }[] = [
  { id: 'assigned', label: 'Task baru ditugaskan ke saya' },
  { id: 'status', label: 'Perubahan status oleh orang lain (Test-Passed siap deploy, dikembalikan dari testing)' },
  { id: 'comment', label: 'Komentar baru dari orang lain' },
  { id: 'due', label: 'Jatuh tempo hari ini dan lewat jatuh tempo' },
  { id: 'deploy', label: 'Jadwal deploy hari ini' },
  { id: 'sla', label: 'SLA hampir habis / lewat (butuh SLA aktif)' },
  { id: 'queue', label: 'Task baru masuk ke tim yang dipantau · bisa ramai' }
]

export interface TelegramSettings {
  enabled: boolean
  // ID chat pribadi (angka). Didapat dengan mengirim pesan ke bot lalu "Deteksi chat ID".
  chatId: string
  kinds: Record<TgKind, boolean>
  // > 0: kirim hanya bila komputer tidak dipakai (tanpa input keyboard/mouse) minimal sekian menit.
  idleOnlyMin: number
}

export interface TelegramView extends TelegramSettings {
  hasToken: boolean
  // Nama bot (@username) dari uji terakhir.
  bot: string
  lastError: string | null
  lastSentAt: string | null
}

// token: undefined = tetap, null = hapus, string = ganti.
export interface TelegramInput extends TelegramSettings {
  token?: string | null
}

export const DEFAULT_TELEGRAM: TelegramSettings = {
  enabled: false,
  chatId: '',
  kinds: { assigned: true, queue: false, status: true, comment: true, due: true, deploy: true, sla: true },
  idleOnlyMin: 0
}

export const TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_-]{30,60}$/
export const CHAT_ID_RE = /^-?\d{1,20}$/

export function sanitizeTelegram(input: unknown): TelegramSettings {
  const d = DEFAULT_TELEGRAM
  const s = (input && typeof input === 'object' ? input : {}) as Partial<TelegramSettings>
  const k = (s.kinds && typeof s.kinds === 'object' ? s.kinds : {}) as Partial<Record<TgKind, unknown>>
  const kinds = Object.fromEntries(TG_KINDS.map(({ id }) => [id, typeof k[id] === 'boolean' ? (k[id] as boolean) : d.kinds[id]])) as Record<TgKind, boolean>
  const chatId = typeof s.chatId === 'string' && CHAT_ID_RE.test(s.chatId.trim()) ? s.chatId.trim() : ''
  const idle = typeof s.idleOnlyMin === 'number' && Number.isInteger(s.idleOnlyMin) && s.idleOnlyMin >= 0 && s.idleOnlyMin <= 240 ? s.idleOnlyMin : d.idleOnlyMin
  return { enabled: typeof s.enabled === 'boolean' ? s.enabled : d.enabled, chatId, kinds, idleOnlyMin: idle }
}

export function tgKindOf(kind: EventKind): TgKind {
  switch (kind) {
    case 'ready-deploy':
    case 'returned':
    case 'status':
      return 'status'
    case 'overdue':
    case 'due':
      return 'due'
    default:
      return kind
  }
}

// Saluran desktop: jenis peristiwa yang dicentang di Pengaturan → Task.
export function desktopAllows(kind: EventKind, s: RedmineSettings): boolean {
  if (!s.notifyEnabled) return false
  switch (tgKindOf(kind)) {
    case 'assigned':
      return s.notifyAssigned
    case 'queue':
      return s.notifyTeamQueue
    case 'status':
      return s.notifyStatus
    case 'comment':
      return s.notifyComment
    case 'due':
      return s.notifyDue
    case 'deploy':
      return s.notifyDeploy
    case 'sla':
      return s.sla.notify
  }
}

// Pengaturan untuk menyusun peristiwa: jenis yang diminta desktop ATAU Telegram (lalu disaring per saluran).
export function widenForChannels(s: RedmineSettings, tg: TelegramSettings | null): RedmineSettings {
  const k = tg?.enabled ? tg.kinds : null
  const d = s.notifyEnabled
  return {
    ...s,
    notifyAssigned: (d && s.notifyAssigned) || !!k?.assigned,
    notifyTeamQueue: (d && s.notifyTeamQueue) || !!k?.queue,
    notifyStatus: (d && s.notifyStatus) || !!k?.status,
    notifyComment: (d && s.notifyComment) || !!k?.comment,
    notifyDue: (d && s.notifyDue) || !!k?.due,
    notifyDeploy: (d && s.notifyDeploy) || !!k?.deploy,
    sla: { ...s.sla, notify: (d && s.sla.notify) || !!k?.sla }
  }
}

export const escapeHtml = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const issueUrl = (baseUrl: string, id: number) => `${baseUrl.replace(/\/+$/, '')}/issues/${id}`

export function formatEvent(e: NotifyEvent, baseUrl: string): string {
  const link = baseUrl ? `\n<a href="${escapeHtml(issueUrl(baseUrl, e.issueId))}">Buka #${e.issueId} di Redmine</a>` : ''
  return `<b>${escapeHtml(e.title)}</b>\n${escapeHtml(e.body)}${link}`
}

// Batas panjang pesan Telegram 4096 karakter; disisakan ruang aman.
const MAX_LEN = 3800

// Maksimal 3 peristiwa dikirim satu per satu; lebih dari itu digabung menjadi satu pesan ringkasan (bisa dipecah bila panjang).
export function formatBatch(events: NotifyEvent[], baseUrl: string): string[] {
  if (events.length === 0) return []
  if (events.length <= 3) return events.map((e) => formatEvent(e, baseUrl))
  const out: string[] = []
  let cur = `<b>${events.length} pembaruan task Redmine</b>`
  for (const e of events) {
    const id = baseUrl ? `<a href="${escapeHtml(issueUrl(baseUrl, e.issueId))}">#${e.issueId}</a>` : `#${e.issueId}`
    const line = `\n\n• <b>${escapeHtml(e.title)}</b> (${id})\n${escapeHtml(e.body)}`
    if (cur.length + line.length > MAX_LEN) {
      out.push(cur)
      cur = `<b>(lanjutan)</b>`
    }
    cur += line
  }
  out.push(cur)
  return out
}
