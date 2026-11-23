import { FolderOpen, Terminal, User } from 'lucide-react'
import type { ServerItem } from '../../shared/types'
import { dbEngine, hostLabel } from '../lib/data'
import { useStore } from '../store'
import { CopyButton } from './CopyButton'

export function TableView({ groups }: { groups: [string, ServerItem[]][] }) {
  const openFm = useStore((s) => s.openFm)
  const openTerminal = useStore((s) => s.openTerminal)
  let no = 0
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>No</th>
            <th>Produk</th>
            <th>Kota / Kabupaten</th>
            <th>Kode Area</th>
            <th>Versi</th>
            <th>Server</th>
            <th>SSH (IP:Port)</th>
            <th>Database (IP:Port)</th>
          </tr>
        </thead>
        <tbody>
          {groups.flatMap(([, list]) =>
            list.map((i) => {
              no++
              const ssh = hostLabel(i.ssh)
              const db = hostLabel(i.db)
              return (
                <tr key={i.id}>
                  <td className="muted">{no}</td>
                  <td>
                    <strong>{i.produk}</strong>
                  </td>
                  <td>
                    <strong>{i.kota_kabupaten}</strong>
                    {i.nama && (
                      <div className="muted small with-icon">
                        <User /> {i.nama}
                      </div>
                    )}
                  </td>
                  <td>{i.kode_area || '-'}</td>
                  <td>{i.versi || '-'}</td>
                  <td>{i.server || '-'}</td>
                  <td>
                    <span className="mono">{ssh || '-'}</span>
                    {ssh && <CopyButton text={ssh} message="Host SSH disalin!" title="Salin IP:Port SSH" />}
                    {ssh && (
                      <button className="sc-btn" onClick={(e) => openFm(i, e.shiftKey)} title="File manager SFTP (Shift+klik = isi kredensial manual)">
                        <FolderOpen /> File
                      </button>
                    )}
                    {ssh && (
                      <button className="sc-btn" onClick={(e) => openTerminal(i, e.shiftKey)} title="Terminal SSH di Windows Terminal (Shift+klik = isi kredensial manual)">
                        <Terminal /> Terminal
                      </button>
                    )}
                  </td>
                  <td>
                    <span className="mono">{db || '-'}</span> {db && <span className="muted small">({dbEngine(i)})</span>}
                    {db && <CopyButton text={db} message="Database disalin!" title="Salin IP:Port DB" />}
                  </td>
                </tr>
              )
            })
          )}
        </tbody>
      </table>
    </div>
  )
}
