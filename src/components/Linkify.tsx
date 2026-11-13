import type { ReactNode } from 'react'
import { splitLinks } from '../lib/links'
import { useStore } from '../store'

// Tautan dibuka di browser sistem lewat IPC (renderer tidak boleh menavigasi sendiri).
export function ExtLink({ href, children }: { href: string; children?: ReactNode }) {
  const openLink = useStore((s) => s.openLink)
  return (
    <a
      href={href}
      title={href}
      onClick={(e) => {
        e.preventDefault()
        void openLink(href)
      }}
    >
      {children ?? href}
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
