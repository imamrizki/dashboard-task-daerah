import { RAW_FIELDS, type HostRef, type RawField, type ServerItem } from '../../shared/types'

const HOST_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const MASK = '••••••'

// "PASS : xxx", "Password SSH: xxx", "pwd=xxx", "kata sandi: xxx" -> nilainya di-mask.
const SECRET_LINE = /\b(pass(?:word|phrase)?|pwd|kata\s*sandi)\b((?:\s+[A-Za-z]{1,12})?\s*[:=]\s*)\S.*$/i
// scheme://user:password@host
const URL_CRED = /(\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:)[^\s@/]+(@)/gi

export function maskSecrets(text: string): { text: string; masked: number } {
  let masked = 0
  const out = text
    .split('\n')
    .map((line) =>
      line
        .replace(SECRET_LINE, (_m, key: string, sep: string) => {
          masked++
          return `${key}${sep}${MASK}`
        })
        .replace(URL_CRED, (_m, head: string, at: string) => {
          masked++
          return `${head}${MASK}${at}`
        })
    )
    .join('\n')
  return { text: out, masked }
}

function clean(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'string') return v.replace(/\r\n?/g, '\n').trim()
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  return ''
}

export function parseHost(text: string, defaultPort: number): HostRef | null {
  const host = /\bIP\s*:\s*([^\s<]+)/i.exec(text)?.[1]
  if (!host || !HOST_RE.test(host)) return null
  const portRaw = /\bPORT\s*:\s*(\d{1,5})/i.exec(text)?.[1]
  const port = portRaw ? Number(portRaw) : defaultPort
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null
  return { host, port }
}

// Menormalkan item mentah dari API. Parsing host memakai teks asli; hasil simpan memakai teks ter-mask.
export function normalizeItems(rawList: unknown[]): ServerItem[] {
  const seen = new Map<string, number>()
  const items: ServerItem[] = []

  for (const raw of rawList) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) continue
    const rec = raw as Record<string, unknown>

    const fields = {} as Record<RawField, string>
    let maskedFields = 0
    for (const f of RAW_FIELDS) {
      const m = maskSecrets(clean(rec[f]))
      fields[f] = m.text
      if (m.masked > 0) maskedFields++
    }

    const ssh = parseHost(clean(rec.ip_port_ssh_akses_tv_production), 22)
    const db = parseHost(clean(rec.ip_port_db_production), 3306)

    const base = [fields.kode_area, fields.produk, fields.kota_kabupaten].join('|')
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)

    items.push({
      ...fields,
      id: n === 1 ? base : `${base}#${n}`,
      ssh,
      db,
      hostId: ssh ? `${ssh.host}:${ssh.port}` : null,
      maskedFields
    })
  }
  return items
}
