import { FlaskConical, GitBranch, Globe, Receipt, Wrench, type LucideIcon } from 'lucide-react'
import type { ServerItem } from '../../shared/types'
import { splitLinks } from '../lib/links'
import { useStore } from '../store'

// Tautan aplikasi per daerah (sama dengan isian di kartu server).
export function serverLinks(item: ServerItem): [LucideIcon, string, string][] {
  const links: [LucideIcon, string, string][] = [
    [Globe, 'Publik', item.url_aplikasi_publik],
    [Receipt, 'Tagihan', item.url_cek_tagihan],
    [FlaskConical, 'Staging', item.url_staging],
    [Wrench, 'Devel', item.url_devel],
    [GitBranch, 'Repo', item.repository]
  ]
  return links.filter(([, , v]) => v)
}

// Tombol pintas di modal task: membuka tautan pertama dari tiap isian di browser.
export function AreaLinks({ item }: { item: ServerItem }) {
  const openLink = useStore((s) => s.openLink)
  const links = serverLinks(item).flatMap(([Icon, label, value]) => {
    const href = splitLinks(value).find((s) => s.href)?.href
    return href ? [{ Icon, label, href }] : []
  })
  if (links.length === 0) return null
  return (
    <nav className="task-links" aria-label="Tautan daerah">
      {links.map(({ Icon, label, href }) => (
        <button key={label} type="button" className="task-link" onClick={() => void openLink(href)} title={`Buka ${label} · ${href}`}>
          <Icon /> {label}
        </button>
      ))}
    </nav>
  )
}
