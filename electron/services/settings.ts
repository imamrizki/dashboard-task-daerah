import { DEFAULT_SETTINGS, type ApiSettings, type AuthMode, type SettingsInput, type SettingsView } from '../../shared/types'
import { validateEndpoint } from './apiClient'
import { AppError } from './errors'
import { readEncrypted, readJson, writeEncrypted, writeJson } from './storage'

const SETTINGS_FILE = 'settings.json'
const SECRETS_FILE = 'secrets.enc'

interface Secrets {
  apiPassword?: string
}

const AUTH_MODES: AuthMode[] = ['basic', 'json', 'form']
const PARAM_RE = /^[A-Za-z_][A-Za-z0-9_.-]{0,31}$/

function sanitize(input: Partial<ApiSettings>): ApiSettings {
  const d = DEFAULT_SETTINGS
  return {
    endpoint: typeof input.endpoint === 'string' ? input.endpoint.trim() : d.endpoint,
    username: typeof input.username === 'string' ? input.username.trim() : d.username,
    authMode: AUTH_MODES.includes(input.authMode as AuthMode) ? (input.authMode as AuthMode) : d.authMode,
    pageParam: typeof input.pageParam === 'string' ? input.pageParam.trim() : d.pageParam,
    limitParam: typeof input.limitParam === 'string' ? input.limitParam.trim() : d.limitParam,
    pageSize: Number.isInteger(input.pageSize) ? (input.pageSize as number) : d.pageSize,
    timeoutSec: Number.isInteger(input.timeoutSec) ? (input.timeoutSec as number) : d.timeoutSec,
    autoSync: typeof input.autoSync === 'boolean' ? input.autoSync : d.autoSync
  }
}

function validate(s: ApiSettings): void {
  validateEndpoint(s.endpoint)
  if (!s.username) throw new AppError('INVALID', 'Username wajib diisi.')
  if (s.username.length > 200) throw new AppError('INVALID', 'Username terlalu panjang.')
  if (!PARAM_RE.test(s.pageParam) || !PARAM_RE.test(s.limitParam)) {
    throw new AppError('INVALID', 'Nama parameter halaman/limit tidak valid.')
  }
  if (s.pageParam === s.limitParam) throw new AppError('INVALID', 'Parameter halaman dan limit harus berbeda.')
  if (s.pageSize < 1 || s.pageSize > 1000) throw new AppError('INVALID', 'Ukuran halaman harus 1-1000.')
  if (s.timeoutSec < 1 || s.timeoutSec > 120) throw new AppError('INVALID', 'Timeout harus 1-120 detik.')
}

export function loadSettings(): ApiSettings {
  return sanitize(readJson<Partial<ApiSettings>>(SETTINGS_FILE) ?? {})
}

export function getApiPassword(): string {
  return readEncrypted<Secrets>(SECRETS_FILE)?.apiPassword ?? ''
}

export function getView(): SettingsView {
  return { ...loadSettings(), hasPassword: getApiPassword() !== '' }
}

// Menghasilkan settings + password efektif dari input form (tanpa menyimpan), dipakai untuk simpan dan uji koneksi.
export function resolveInput(input: SettingsInput): { settings: ApiSettings; password: string } {
  const settings = sanitize(input)
  validate(settings)
  let password: string
  if (input.password === null) password = ''
  else if (typeof input.password === 'string') password = input.password
  else password = getApiPassword()
  if (password.length > 500) throw new AppError('INVALID', 'Password terlalu panjang.')
  return { settings, password }
}

export function saveSettings(input: SettingsInput): SettingsView {
  const { settings, password } = resolveInput(input)
  // Rahasia lebih dulu: jika enkripsi gagal, settings lama tidak berubah setengah jalan.
  if (input.password !== undefined) writeEncrypted(SECRETS_FILE, { apiPassword: password } satisfies Secrets)
  writeJson(SETTINGS_FILE, settings)
  return getView()
}
