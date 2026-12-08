import type { ReactNode } from 'react'
import { issueLabel, useIssueTracker } from '../lib/issueLabel'
import { redmineIssueId, splitLinks } from '../lib/links'
import { useRm } from '../rmStore'
import { useStore } from '../store'

// Tautan dibuka di browser sistem lewat IPC (renderer tidak boleh menavigasi sendiri).
// Tautan task Redmine dibuka di dalam aplikasi (modal task), bukan di browser.
// URL task yang ditulis apa adanya (tanpa teks tautan) ditampilkan sebagai TRACKER#nomor, mis. BUGFIX#146190.
function IssueLinkText({ id }: { id: number }) {
  const tracker = useIssueTracker(id)
  return <>{issueLabel(id, tracker)}</>
}

export function ExtLink({ href, children }: { href: string; children?: ReactNode }) {
  const openLink = useStore((s) => s.openLink)
  const baseUrl = useRm((s) => s.settings?.baseUrl)
  const issueId = redmineIssueId(href, baseUrl)
  return (
    <a
      href={href}
      title={issueId !== null ? `Buka task #${issueId} di aplikasi · ${href}` : href}
      onClick={(e) => {
        e.preventDefault()
        if (issueId !== null) useRm.getState().openTask(issueId)
        else void openLink(href)
      }}
    >
      {children ?? (issueId !== null ? <IssueLinkText id={issueId} /> : href)}
    </a>
  )
}

export function Linkify({ text }: { text: string }) {
  return (
    <>
      {splitLinks(text).map((s, i) => (s.href ? <ExtLink key={i} href={s.href} /> : <span key={i}>{s.text}</span>))}
    </>
  )
}
