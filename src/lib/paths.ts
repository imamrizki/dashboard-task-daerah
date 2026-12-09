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

// Breadcrumb path lokal Windows: "C:\Users\imam" -> C: (C:\), Users (C:\Users), imam (C:\Users\imam).
// Path UNC "\\server\share\x" berakar di "\\server\share".
export function localCrumbs(p: string): Crumb[] {
  const unc = /^\\\\[^\\/]+[\\/][^\\/]+/.exec(p)
  const drive = /^[a-z]:/i.exec(p)
  let out: Crumb[]
  let rest: string
  if (unc) {
    out = [{ label: unc[0], path: unc[0] }]
    rest = p.slice(unc[0].length)
  } else if (drive) {
    out = [{ label: drive[0].toUpperCase(), path: `${drive[0].toUpperCase()}\\` }]
    rest = p.slice(2)
  } else return p ? [{ label: p, path: p }] : []
  let acc = out[0]!.path.replace(/\\$/, '')
  for (const part of rest.split(/[\\/]/).filter(Boolean)) {
    acc += '\\' + part
    out.push({ label: part, path: acc })
  }
  return out
}
