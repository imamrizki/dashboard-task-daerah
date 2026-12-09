// Path di server remote (POSIX), bukan path Windows lokal.

export const joinPath = (dir: string, name: string): string => (dir.endsWith('/') ? dir : dir + '/') + name

export const parentPath = (p: string): string => {
  if (p === '/' || p === '') return '/'
  return p.replace(/\/+$/, '').replace(/\/[^/]*$/, '') || '/'
}

export const baseName = (p: string): string => p.replace(/\/+$/, '').split('/').pop() || '/'

export interface Crumb {
  label: string
  path: string
}

export function breadcrumbs(p: string): Crumb[] {
  const out: Crumb[] = [{ label: '/', path: '/' }]
  let acc = ''
  for (const part of p.split('/').filter(Boolean)) {
    acc += '/' + part
    out.push({ label: part, path: acc })
  }
  return out
}

export function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let i = -1
  do {
    n /= 1024
    i++
  } while (n >= 1024 && i < units.length - 1)
  return `${n.toFixed(n < 10 ? 1 : 0)} ${units[i]}`
}

export function fmtDate(ms: number): string {
  const d = new Date(ms)
  const z = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`
}

// Ctrl+klik di kolom path: path sampai akhir bagian (folder) tempat kursor berada.
// "/a/bc/d" + kursor di "bc" -> "/a/bc". Lokal Windows memakai "\" ("C:" menjadi "C:\").
export function pathUpTo(path: string, caret: number, sep: '/' | '\\'): string {
  const isSep = (c: string | undefined) => c === sep || (sep === '\\' && c === '/')
  let end = Math.max(0, Math.min(caret, path.length))
  while (end < path.length && !isSep(path[end])) end++
  const out = path.slice(0, end).replace(sep === '/' ? /\/+$/ : /[\\/]+$/, '')
  if (sep === '/') return out || '/'
  return /^[a-z]:$/i.test(out) ? `${out}\\` : out || path
}
