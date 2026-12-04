export interface Segment {
  text: string
  href?: string
}

const URL_RE = /https?:\/\/[^\s<>"']+/gi
const TRAILING = /[.,;:!?)\]}]+$/

// Memecah teks menjadi potongan biasa dan tautan http/https (tanda baca di ujung tidak ikut tautan).
export function splitLinks(text: string): Segment[] {
  const out: Segment[] = []
  let last = 0
  for (const m of text.matchAll(URL_RE)) {
    const start = m.index ?? 0
    let url = m[0]
    const trail = TRAILING.exec(url)?.[0] ?? ''
    if (trail) url = url.slice(0, -trail.length)
    try {
      new URL(url)
    } catch {
      continue
    }
    if (start > last) out.push({ text: text.slice(last, start) })
    out.push({ text: url, href: url })
    last = start + url.length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

// Nomor task bila href adalah tautan task di Redmine yang diatur (mis. https://redmine.x/issues/123#note-2); selain itu null.
export function redmineIssueId(href: string, baseUrl: string | undefined): number | null {
  const base = (baseUrl ?? '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLowerCase()
  if (!base) return null
  const m = href.trim().replace(/^https?:\/\//i, '').match(/^([^?#]+?)\/issues\/(\d+)\/?(?:[?#].*)?$/i)
  return m && m[1]!.toLowerCase() === base ? Number(m[2]) : null
}
