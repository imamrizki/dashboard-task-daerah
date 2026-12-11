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

const firstLinks = (item: ServerItem) =>
  serverLinks(item).flatMap(([Icon, label, value]) => {
    const href = splitLinks(value).find((s) => s.href)?.href
    return href ? [{ Icon, label, href }] : []
  })

// Tombol pintas di modal task: membuka tautan pertama dari tiap isian di browser. Bila task tidak menyebut produk dan
// daerahnya punya beberapa produk, tautan dikelompokkan per produk.
export function AreaLinks({ items }: { items: ServerItem[] }) {
  const openLink = useStore((s) => s.openLink)
  const groups = items.map((item) => ({ product: item.produk, links: firstLinks(item) })).filter((g) => g.links.length > 0)
  if (groups.length === 0) return null
  const many = groups.length > 1
  return (
    <nav className="task-links" aria-label="Tautan daerah">
      {groups.map(({ product, links }, gi) => (
        <span key={`${product}-${gi}`} className="task-links-group">
          {many && <span className="task-links-prod">{product || 'Lainnya'}</span>}
          {links.map(({ Icon, label, href }) => (
            <button
              key={label}
              type="button"
              className="task-link"
              onClick={() => void openLink(href)}
              title={`Buka ${label}${many ? ` ${product}` : ''} · ${href}`}
            >
              <Icon /> {label}
            </button>
          ))}
        </span>
      ))}
    </nav>
  )
}
