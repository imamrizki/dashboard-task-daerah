import type { ServerItem } from '../../shared/types'
import { dbEngine, hostLabel } from '../lib/data'
import { productColor } from '../lib/productColors'
import { CopyButton } from './CopyButton'
import { Linkify } from './Linkify'

function serverBadge(server: string): string {
  const s = server.toUpperCase()
  if (s.includes('DINAS')) return 'badge badge-dinas'
  if (s.includes('VM')) return 'badge badge-vm'
  return 'badge badge-colo'
}

function ServerCard({ item }: { item: ServerItem }) {
  const ssh = hostLabel(item.ssh)
  const db = hostLabel(item.db)
  const notes = item.ip_port_ssh_akses_tv_production
  const links: [string, string][] = [
    ['🌐 Publik', item.url_aplikasi_publik],
    ['🧾 Tagihan', item.url_cek_tagihan],
    ['🧪 Staging', item.url_staging],
    ['🛠️ Devel', item.url_devel],
    ['📦 Repo', item.repository]
  ]
  const shownLinks = links.filter(([, v]) => v)
  const hasContact = item.nama || item.no_hp || item.am
  const hasDetail = hasContact || item.add_ons || db || shownLinks.length > 0 || item.jam_backup_db || notes

  return (
    <article className="card">
      <header className="card-head">
        <h3>{item.kota_kabupaten}</h3>
        {item.maskedFields > 0 && (
          <span className="badge badge-warn" title="Teks kredensial di catatan akses disembunyikan">
            🔒 kredensial di-mask
          </span>
        )}
      </header>
      <div className="card-meta">
        {item.kode_area && <span className="badge badge-area">Area {item.kode_area}</span>}
        {item.versi && <span className="badge badge-version">{item.versi}</span>}
        {item.server && <span className={serverBadge(item.server)}>{item.server}</span>}
      </div>

      {ssh ? (
        <div className="card-host">
          <span className="muted">SSH</span>
          <code title="Host SSH">{ssh}</code>
          <CopyButton text={ssh} message="Host SSH disalin!" title="Salin IP:Port SSH" />
        </div>
      ) : (
        <div className="muted">Tidak ada akses SSH</div>
      )}

      {hasDetail && (
        <details className="more">
          <summary>Detail</summary>
          <div className="detail">
            {hasContact && (
              <div className="row-line">
                {item.nama && <span>👤 {item.nama}</span>}
                {item.no_hp && <span>📞 {item.no_hp}</span>}
                {item.am && <span>👔 AM: {item.am}</span>}
              </div>
            )}
            {item.add_ons && (
              <div className="row-line">
                <span className="badge badge-addon">{item.add_ons}</span>
              </div>
            )}
            {db && (
              <div className="row-line">
                <span className="muted">🗄️ DB {dbEngine(item)}</span>
                <code>{db}</code>
                <CopyButton text={db} message="Koneksi database disalin!" title="Salin IP:Port DB" />
              </div>
            )}
            {item.jam_backup_db && (
              <div className="row-line">
                <span className="muted">⏱️ Backup DB</span>
                <code>{item.jam_backup_db}</code>
              </div>
            )}
            {shownLinks.map(([label, value]) => (
              <div className="row-line" key={label}>
                <span className="muted">{label}</span>
                <span className="linkline">
                  <Linkify text={value} />
                </span>
              </div>
            ))}
            {notes && (
              <details className="notes">
                <summary>🔑 Catatan akses & TV</summary>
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
