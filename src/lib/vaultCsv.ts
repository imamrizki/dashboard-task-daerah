import type { VaultPatch } from '../../shared/types'

// Parser CSV kecil: mendukung tanda kutip dan pemisah , ; tab. Baris kosong dan baris "#..." dilewati.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    const sep = line.includes('\t') ? '\t' : line.includes(';') && !line.includes(',') ? ';' : ','
    const cells: string[] = []
    let cur = ''
    let quoted = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"'
          i++
        } else if (ch === '"') quoted = false
        else cur += ch
      } else if (ch === '"') quoted = true
      else if (ch === sep) {
        cells.push(cur)
        cur = ''
      } else cur += ch
    }
    cells.push(cur)
    rows.push(cells.map((c) => c.trim()))
  }
  return rows
}

export type ImportEntry = VaultPatch & { id: string }

// Format: host[:port],username,password[,path_key]
// Host tanpa port berlaku untuk semua port IP tersebut yang ada di daftar (bila tidak ada: port 22).
export function parseCredentialCsv(text: string, knownIds: string[]): { entries: ImportEntry[]; skipped: string[] } {
  const entries: ImportEntry[] = []
  const skipped: string[] = []
  const rows = parseCsv(text)
  if (rows.length && /^host/i.test(rows[0][0] ?? '')) rows.shift() // baris judul

  for (const [hostCell = '', username = '', password = '', privateKeyPath = ''] of rows) {
    if (!hostCell) {
      skipped.push('(tanpa host)')
      continue
    }
    const hasPort = /:\d{1,5}$/.test(hostCell)
    const ids = hasPort ? [hostCell] : knownIds.filter((id) => id.startsWith(hostCell + ':'))
    if (!ids.length) ids.push(`${hostCell}:22`)
    for (const id of ids) entries.push({ id, username, password, privateKeyPath })
  }
  return { entries, skipped }
}
