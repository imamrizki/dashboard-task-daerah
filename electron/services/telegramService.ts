// Kirim notifikasi task Redmine ke chat Telegram pribadi lewat Bot API (https://api.telegram.org).
// Token bot disimpan terenkripsi (DPAPI) dan tidak pernah dikirim ke tampilan.
import { net, powerMonitor } from 'electron'
import type { NotifyEvent } from '../../shared/redmine'
import { CHAT_ID_RE, DEFAULT_TELEGRAM, TOKEN_RE, formatBatch, sanitizeTelegram, tgKindOf, type TelegramInput, type TelegramSettings, type TelegramView } from '../../shared/telegram'
import { AppError } from './errors'
import { readEncrypted, readJson, writeEncrypted, writeJson } from './storage'

const SETTINGS_FILE = 'telegram.json'
const SECRETS_FILE = 'telegram-secrets.enc'
const TIMEOUT_MS = 15_000

interface Secrets {
  token?: string
}

interface Stored extends TelegramSettings {
  bot?: string
}

let lastError: string | null = null
let lastSentAt: string | null = null
// Hasil uji terakhir (token belum tentu sudah disimpan).
let tested: { token: string; bot: string } | null = null
// Pengiriman berurutan agar pesan tidak saling mendahului dan tidak melanggar batas laju Telegram.
let chain: Promise<void> = Promise.resolve()

function loadStored(): Stored {
  const raw = readJson<Stored>(SETTINGS_FILE)
  return { ...sanitizeTelegram(raw ?? DEFAULT_TELEGRAM), bot: typeof raw?.bot === 'string' ? raw.bot : '' }
}

export const loadSettings = (): TelegramSettings => sanitizeTelegram(loadStored())

const getToken = (): string => readEncrypted<Secrets>(SECRETS_FILE)?.token ?? ''

export function getView(): TelegramView {
  const s = loadStored()
  return { ...sanitizeTelegram(s), bot: s.bot ?? '', hasToken: getToken() !== '', lastError, lastSentAt }
}

// Aktif = diaktifkan, token dan chat ID lengkap.
export function active(): TelegramSettings | null {
  const s = loadSettings()
  return s.enabled && s.chatId && getToken() ? s : null
}

function resolve(input: TelegramInput): { settings: TelegramSettings; token: string } {
  const settings = sanitizeTelegram(input)
  if (typeof input.chatId === 'string' && input.chatId.trim() && !settings.chatId) throw new AppError('INVALID', 'Chat ID harus berupa angka (mis. 123456789).')
  let token: string
  if (input.token === null) token = ''
  else if (typeof input.token === 'string' && input.token.trim()) token = input.token.trim()
  else token = getToken()
  if (token && !TOKEN_RE.test(token)) throw new AppError('INVALID', 'Format token bot tidak valid (contoh: 123456789:AAH…). Salin utuh dari @BotFather.')
  if (settings.enabled && (!token || !settings.chatId)) throw new AppError('INVALID', 'Untuk mengaktifkan, isi token bot dan chat ID.')
  return { settings, token }
}

interface TgResponse<T> {
  ok: boolean
  result?: T
  description?: string
  error_code?: number
  parameters?: { retry_after?: number }
}

async function call<T>(token: string, method: string, body: Record<string, unknown>): Promise<T> {
  let res: Response
  try {
    res = await net.fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
  } catch (e) {
    if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw new AppError('TIMEOUT', 'Telegram tidak merespons dalam 15 detik.')
    throw new AppError('NETWORK', 'Tidak bisa menghubungi api.telegram.org. Periksa koneksi internet/proxy atau apakah Telegram diblokir jaringan.')
  }
  let data: TgResponse<T>
  try {
    data = (await res.json()) as TgResponse<T>
  } catch {
    throw new AppError('BAD_RESPONSE', `Respons Telegram tidak dikenal (HTTP ${res.status}).`)
  }
  if (data.ok && data.result !== undefined) return data.result
  const desc = data.description ?? `HTTP ${res.status}`
  if (data.error_code === 401 || data.error_code === 404) throw new AppError('AUTH', 'Token bot ditolak Telegram. Periksa token dari @BotFather.')
  if (data.error_code === 403) throw new AppError('FORBIDDEN', 'Bot diblokir atau belum pernah diajak bicara. Buka bot di Telegram lalu tekan Start.')
  if (data.error_code === 400 && /chat not found/i.test(desc)) throw new AppError('INVALID', 'Chat tidak ditemukan. Kirim pesan ke bot dulu, lalu gunakan "Deteksi chat ID".')
  if (data.error_code === 429) {
    const wait = data.parameters?.retry_after ?? 5
    throw Object.assign(new AppError('BUSY', `Terlalu banyak pesan; Telegram meminta menunggu ${wait} detik.`), { retryAfter: wait })
  }
  throw new AppError('HTTP', `Telegram menolak permintaan: ${desc}`)
}

const send = (token: string, chatId: string, html: string) =>
  call<unknown>(token, 'sendMessage', { chat_id: chatId, text: html, parse_mode: 'HTML', link_preview_options: { is_disabled: true } })

// Kirim dengan satu kali coba ulang bila Telegram meminta menunggu (429).
async function sendWithRetry(token: string, chatId: string, html: string): Promise<void> {
  try {
    await send(token, chatId, html)
  } catch (e) {
    const wait = (e as { retryAfter?: number }).retryAfter
    if (!wait || wait > 60) throw e
    await new Promise((r) => setTimeout(r, wait * 1000))
    await send(token, chatId, html)
  }
}

export function save(input: TelegramInput): TelegramView {
  const { settings, token } = resolve(input)
  const prevToken = getToken()
  // Nama bot: tetap bila token sama; token baru memakai hasil uji terakhir untuk token itu.
  const bot = !token ? '' : token === prevToken ? (loadStored().bot ?? '') : tested?.token === token ? tested.bot : ''
  // Rahasia lebih dulu: bila enkripsi gagal, pengaturan lama tidak berubah setengah jalan.
  if (token !== prevToken) writeEncrypted(SECRETS_FILE, { token } satisfies Secrets)
  writeJson(SETTINGS_FILE, { ...settings, bot } satisfies Stored)
  lastError = null
  return getView()
}

// Uji: cek token (getMe) lalu kirim pesan percobaan ke chat ID. Nama bot diingat untuk ditampilkan.
export async function test(input: TelegramInput): Promise<{ bot: string }> {
  const { settings, token } = resolve({ ...input, enabled: false })
  if (!token) throw new AppError('INVALID', 'Isi token bot dulu.')
  if (!settings.chatId) throw new AppError('INVALID', 'Isi chat ID dulu (atau gunakan "Deteksi chat ID").')
  const me = await call<{ username?: string }>(token, 'getMe', {})
  const bot = me.username ? `@${me.username}` : ''
  await send(token, settings.chatId, '✅ <b>Dashboard Akses Daerah</b>\nNotifikasi Telegram berfungsi. Pembaruan task Redmine akan dikirim ke chat ini.')
  tested = { token, bot }
  if (getToken() === token) writeJson(SETTINGS_FILE, { ...loadStored(), bot } satisfies Stored)
  return { bot }
}

// Cari chat pribadi dari pesan terakhir yang dikirim ke bot (pengguna menekan Start / mengirim pesan apa saja).
export async function detectChat(input: TelegramInput): Promise<{ chatId: string; name: string }> {
  const { token } = resolve({ ...input, enabled: false })
  if (!token) throw new AppError('INVALID', 'Isi token bot dulu.')
  type Upd = { message?: { chat?: { id?: number; type?: string; first_name?: string; last_name?: string; username?: string } } }
  const updates = await call<Upd[]>(token, 'getUpdates', { allowed_updates: ['message'], limit: 100 })
  const chats = updates.map((u) => u.message?.chat).filter((c): c is NonNullable<typeof c> => !!c && c.type === 'private' && typeof c.id === 'number')
  const last = chats[chats.length - 1]
  if (!last) throw new AppError('INVALID', 'Belum ada pesan untuk bot. Buka bot di Telegram, tekan Start (atau kirim pesan apa saja), lalu coba lagi.')
  const name = [last.first_name, last.last_name].filter(Boolean).join(' ') || (last.username ? `@${last.username}` : '')
  const chatId = String(last.id)
  if (!CHAT_ID_RE.test(chatId)) throw new AppError('BAD_RESPONSE', 'Chat ID dari Telegram tidak dikenal.')
  return { chatId, name }
}

// Dari polling Redmine: saring jenis yang dicentang, lalu kirim di latar (galat dicatat, tidak menggagalkan polling).
export function notify(events: NotifyEvent[], baseUrl: string): void {
  const s = active()
  if (!s) return
  const picked = events.filter((e) => s.kinds[tgKindOf(e.kind)])
  if (picked.length === 0) return
  if (s.idleOnlyMin > 0 && powerMonitor.getSystemIdleTime() < s.idleOnlyMin * 60) return
  const token = getToken()
  const messages = formatBatch(picked, baseUrl)
  chain = chain.then(async () => {
    try {
      for (const m of messages) await sendWithRetry(token, s.chatId, m)
      lastError = null
      lastSentAt = new Date().toISOString()
    } catch (e) {
      lastError = e instanceof AppError ? e.message : 'Gagal mengirim ke Telegram.'
      console.error('[telegram]', lastError)
    }
  })
}
