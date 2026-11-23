import {
  Briefcase,
  CircleCheck,
  CircleX,
  Clock,
  Database,
  EyeOff,
  FlaskConical,
  FolderOpen,
  GitBranch,
  Globe,
  ListChecks,
  KeyRound,
  Phone,
  Receipt,
  Terminal,
  User,
  Wrench,
  type LucideIcon
} from 'lucide-react'
import type { ServerItem } from '../../shared/types'
import { areaProductKey } from '../../shared/redmine'
import { dbEngine, hostLabel } from '../lib/data'
import { productColor } from '../lib/productColors'
import { CopyButton } from './CopyButton'
import { isReadyEntry } from '../lib/hosts'
import { useRm } from '../rmStore'
import { useStore, type Verified } from '../store'
import { Linkify } from './Linkify'

function serverBadge(server: string): string {
  const s = server.toUpperCase()
  if (s.includes('DINAS')) return 'badge badge-dinas'
  if (s.includes('VM')) return 'badge badge-vm'
  return 'badge badge-colo'
}

function CredBadge({ ready, ver }: { ready: boolean; ver: Verified | undefined }) {
  if (ver?.status === 'ok')
    return (
      <span className="badge badge-ok">
        <CircleCheck /> Terverifikasi
      </span>
    )
  if (ver?.status === 'auth')
    return (
      <span className="badge badge-bad">
        <CircleX /> Kredensial salah
      </span>
    )
  if (ready)
    return (
      <span className="badge badge-ok">
        <CircleCheck /> Siap konek
      </span>
    )
  return null
}

function ServerCard({ item }: { item: ServerItem }) {
  const entry = useStore((s) => (item.hostId ? s.entries[item.hostId] : undefined))
  const ver = useStore((s) => (item.hostId ? s.verified[item.hostId] : undefined))
  const reach = useStore((s) => (item.hostId ? s.reach[item.hostId] : undefined))
  const openFm = useStore((s) => s.openFm)
  const openTerminal = useStore((s) => s.openTerminal)
  const taskKey = areaProductKey(item.kode_area, item.produk)
  const tasks = useRm((s) => s.counts[taskKey])
  const showTasksFor = useRm((s) => s.showTasksFor)
  const ready = isReadyEntry(entry)
  const ssh = hostLabel(item.ssh)
  const db = hostLabel(item.db)
  const notes = item.ip_port_ssh_akses_tv_production
  const links: [LucideIcon, string, string][] = [
    [Globe, 'Publik', item.url_aplikasi_publik],
    [Receipt, 'Tagihan', item.url_cek_tagihan],
    [FlaskConical, 'Staging', item.url_staging],
    [Wrench, 'Devel', item.url_devel],
    [GitBranch, 'Repo', item.repository]
  ]
  const shownLinks = links.filter(([, , v]) => v)
  const hasContact = item.nama || item.no_hp || item.am
  const hasDetail = hasContact || item.add_ons || db || shownLinks.length > 0 || item.jam_backup_db || notes

  return (
    <article className={`card ${ver?.status === 'ok' || (ready && ver?.status !== 'auth') ? 'is-ready' : ''} ${ver?.status === 'auth' ? 'is-bad' : ''}`}>
      <header className="card-head">
        <h3>{item.kota_kabupaten}</h3>
        <div className="card-badges">
          <CredBadge ready={ready} ver={ver} />
          {tasks && (
            <button
              className={`badge task-badge ${tasks.overdue > 0 ? 'overdue' : ''}`}
              onClick={() => showTasksFor(taskKey)}
              title={tasks.overdue > 0 ? `${tasks.mine} task perlu tindakan, ${tasks.overdue} lewat jatuh tempo. Klik untuk melihat.` : `${tasks.mine} task perlu tindakan. Klik untuk melihat.`}
            >
              <ListChecks /> {tasks.mine} task
            </button>
          )}
          {item.maskedFields > 0 && (
            <span className="badge badge-warn" title="Teks kredensial di catatan akses disembunyikan">
              <EyeOff /> di-mask
            </span>
          )}
        </div>
      </header>
      <div className="card-meta">
        {item.kode_area && <span className="badge badge-area">Area {item.kode_area}</span>}
        {item.versi && <span className="badge badge-version">{item.versi}</span>}
        {item.server && <span className={serverBadge(item.server)}>{item.server}</span>}
      </div>

      {ssh ? (
        <>
          <div className="card-host">
            <span
              className={`dot ${reach === undefined ? '' : reach ? 'up' : 'down'}`}
              title={reach === undefined ? 'Belum dicek (klik Cek koneksi)' : reach ? 'Port SSH terjangkau' : 'Port SSH tidak terjangkau'}
            />
            <span className="muted">SSH</span>
            <code title="Host SSH">{ssh}</code>
            <CopyButton text={ssh} message="Host SSH disalin!" title="Salin IP:Port SSH" />
          </div>
          <div className="card-actions">
            <button
              className={`sc-btn ${ready ? 'ready' : ''}`}
              onClick={(e) => openFm(item, e.shiftKey)}
              title="File manager SFTP (Shift+klik = isi kredensial manual)"
            >
              <FolderOpen /> File
            </button>
            <button
              className={`sc-btn ${ready ? 'ready' : ''}`}
              onClick={(e) => openTerminal(item, e.shiftKey)}
              title="Terminal SSH di Windows Terminal (Shift+klik = isi kredensial manual)"
            >
              <Terminal /> Terminal
            </button>
          </div>
        </>
      ) : (
        <div className="muted">Tidak ada akses SSH</div>
      )}

      {hasDetail && (
        <details className="more">
          <summary>Detail</summary>
          <div className="detail">
            {hasContact && (
              <div className="row-line">
                {item.nama && (
                  <span className="with-icon">
                    <User /> {item.nama}
                  </span>
                )}
                {item.no_hp && (
                  <span className="with-icon">
                    <Phone /> {item.no_hp}
                  </span>
                )}
                {item.am && (
                  <span className="with-icon">
                    <Briefcase /> AM: {item.am}
                  </span>
                )}
              </div>
            )}
            {item.add_ons && (
              <div className="row-line">
                <span className="badge badge-addon">{item.add_ons}</span>
              </div>
            )}
            {db && (
              <div className="row-line">
                <span className="muted with-icon">
                  <Database /> DB {dbEngine(item)}
                </span>
                <code>{db}</code>
                <CopyButton text={db} message="Koneksi database disalin!" title="Salin IP:Port DB" />
              </div>
            )}
            {item.jam_backup_db && (
              <div className="row-line">
                <span className="muted with-icon">
                  <Clock /> Backup DB
                </span>
                <code>{item.jam_backup_db}</code>
              </div>
            )}
            {shownLinks.map(([LinkIcon, label, value]) => (
              <div className="row-line" key={label}>
                <span className="muted with-icon">
                  <LinkIcon /> {label}
                </span>
                <span className="linkline">
                  <Linkify text={value} />
                </span>
              </div>
            ))}
            {notes && (
              <details className="notes">
                <summary>
                  <span className="with-icon">
                    <KeyRound /> Catatan akses &amp; TV
                  </span>
                </summary>
                <pre>
                  <Linkify text={notes} />
                </pre>
              </details>
            )}
          </div>
        </details>
      )}
    </article>
  )
}

export function CardsView({ groups }: { groups: [string, ServerItem[]][] }) {
  return (
    <>
      {groups.map(([prod, list]) => {
        const color = productColor(prod)
        return (
          <section className="product-section" key={prod}>
            <div className="product-header">
              <h2>{prod}</h2>
              <span className="count-badge" style={{ color, borderColor: color }}>
                {list.length} daerah
              </span>
            </div>
            <div className="cards-grid">
              {list.map((item) => (
                <ServerCard key={item.id} item={item} />
              ))}
            </div>
          </section>
        )
      })}
    </>
  )
}
