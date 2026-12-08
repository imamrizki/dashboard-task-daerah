import { ChevronDown, ChevronRight, FileSpreadsheet } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { BASIS_LABEL, NO_ASSIGNEE, type PointBasis, type PointGroup, type PointRequest, type PointRow } from '../../shared/pointReport'
import { DEFAULT_REPORT_PROJECT } from '../../shared/slaReport'
import { fmtPts } from '../lib/points'
import { usePointReport } from '../reportStore'
import { TaskNo } from './TaskNo'

type View = 'people' | 'areas'
type Sort = 'points' | 'tickets' | 'name'

const STATE_LABEL = { done: 'Selesai', open: 'Berjalan', rejected: 'Ditolak' } as const

function TicketList({ rows }: { rows: PointRow[] }) {
  if (rows.length === 0) return <span className="muted small">Tidak ada ticket.</span>
  return (
    <ul>
      {rows.map((r) => (
        <li key={r.id}>
          <b>
            <TaskNo id={r.id} />
          </b>{' '}
          {r.subject}{' '}
          <span className="muted small">
            · {r.tracker} · {r.status} · {r.assignee || 'tanpa assignee'} · {r.project}
          </span>{' '}
          {r.missing ? (
            <span className="text-bad small">Poin kosong</span>
          ) : (
            <span className={`small ${r.state === 'rejected' ? 'muted' : ''}`}>
              <b>{fmtPts(r.points)}</b> poin · {STATE_LABEL[r.state]}
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

// Laporan Poin per orang / per daerah (menu Laporan, tab Poin). Hasil dan isian disimpan di usePointReport.
export function PointReportView() {
  const { req, busy, error, report, exporting } = usePointReport()
  const { setReq, run, exportXlsx } = usePointReport.getState()
  const { project, from, to, scope, basis } = req
  const [view, setView] = useState<View>('people')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('points')
  const [open, setOpen] = useState<string | null>(null)

  const groups = useMemo(() => {
    if (!report) return []
    const q = query.trim().toLowerCase()
    const list = (view === 'people' ? report.people : report.areas).filter((g) => !q || g.name.toLowerCase().includes(q))
    const by: Record<Sort, (a: PointGroup, b: PointGroup) => number> = {
      points: (a, b) => b.points - a.points || b.tickets - a.tickets,
      tickets: (a, b) => b.tickets - a.tickets,
      name: (a, b) => a.name.localeCompare(b.name)
    }
    return [...list].sort(by[sort])
  }, [report, view, query, sort])

  const rowsOf = (g: PointGroup) =>
    (report?.rows ?? []).filter((r) => (view === 'people' ? (r.assignee || NO_ASSIGNEE).toLowerCase() === g.key : String(r.projectId) === g.key))

  return (
    <section className="report-page">
      <form
        className="report-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy) void run()
        }}
      >
        <label>
          Proyek induk
          <input value={project} onChange={(e) => setReq({ project: e.target.value })} placeholder={DEFAULT_REPORT_PROJECT} disabled={busy} required />
        </label>
        <label>
          Berdasarkan
          <select value={basis} onChange={(e) => setReq({ basis: e.target.value as PointBasis })} disabled={busy}>
            {(Object.keys(BASIS_LABEL) as PointBasis[]).map((b) => (
              <option key={b} value={b}>
                {BASIS_LABEL[b]}
              </option>
            ))}
          </select>
        </label>
        <label>
          dari
          <input type="date" value={from} max={to} onChange={(e) => setReq({ from: e.target.value })} disabled={busy} required />
        </label>
        <label>
          sampai
          <input type="date" value={to} min={from} onChange={(e) => setReq({ to: e.target.value })} disabled={busy} required />
        </label>
        <label>
          Cakupan
          <select value={scope} onChange={(e) => setReq({ scope: e.target.value as PointRequest['scope'] })} disabled={busy}>
            <option value="all">Semua ticket</option>
            <option value="mine">Task saya</option>
          </select>
        </label>
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Menyusun…' : 'Susun laporan'}
        </button>
        <button type="button" onClick={() => void exportXlsx()} disabled={!report || busy || exporting} title="Sheet Per Orang, Per Daerah, dan Detail">
          <FileSpreadsheet /> {exporting ? 'Menyimpan…' : 'Ekspor Excel'}
        </button>
      </form>

      {busy && (
        <div className="report-progress" role="status">
          <span className="muted small">Mengambil daftar ticket…</span>
          <progress />
        </div>
      )}
      {error && (
        <div className="notice err" role="alert">
          {error}
        </div>
      )}
      {!report && !busy && !error && (
        <p className="hint">
          Laporan Poin menjumlahkan isian Poin ticket di proyek induk dan subproject-nya (per daerah) pada rentang tanggal, per orang (assignee) dan per
          daerah. Bug Fix tidak berpoin, sama seperti hitungan Poin di Beranda. Poin ticket Rejected tidak dihitung; ticket dengan Poin kosong ditandai.
          Tidak mengambil riwayat ticket, jadi lebih cepat daripada Laporan SLA.
        </p>
      )}

      {report && (
        <div className="report-body">
          <p className="muted small">
            {report.total.tickets} ticket · <b>{fmtPts(report.total.points)}</b> poin ({fmtPts(report.total.done)} selesai, {fmtPts(report.total.open)}{' '}
            berjalan) · {report.people.length} orang · {report.areas.length} daerah
            {report.total.missing > 0 && <span className="text-bad"> · {report.total.missing} ticket Poin kosong</span>}
            {report.total.rejected > 0 && <> · {report.total.rejected} Rejected</>}
            {report.bugFix > 0 && <> · {report.bugFix} Bug Fix dikecualikan</>}
          </p>

          <div className="toolbar">
            <div className="segmented" role="tablist" aria-label="Kelompokkan">
              <button type="button" role="tab" aria-selected={view === 'people'} className={view === 'people' ? 'active' : ''} onClick={() => (setView('people'), setOpen(null))}>
                Per orang
              </button>
              <button type="button" role="tab" aria-selected={view === 'areas'} className={view === 'areas' ? 'active' : ''} onClick={() => (setView('areas'), setOpen(null))}>
                Per daerah
              </button>
            </div>
            <input
              className="search"
              type="search"
              placeholder={view === 'people' ? 'Cari orang…' : 'Cari daerah…'}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Cari"
            />
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Urutkan">
              <option value="points">Poin terbanyak</option>
              <option value="tickets">Ticket terbanyak</option>
              <option value="name">Nama</option>
            </select>
          </div>

          <div className="table-wrap">
            <table className="report-table">
              <thead>
                <tr>
                  <th>{view === 'people' ? 'Assignee' : 'Project/Daerah'}</th>
                  <th>Ticket</th>
                  <th>Total Poin</th>
                  <th>Selesai</th>
                  <th>Berjalan</th>
                  <th>Poin kosong</th>
                  <th>Rejected</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => {
                  const expanded = open === g.key
                  return (
                    <Fragment key={g.key}>
                      <tr className="clickable" onClick={() => setOpen(expanded ? null : g.key)}>
                        <td>
                          {expanded ? <ChevronDown className="inline" /> : <ChevronRight className="inline" />} {g.name}
                        </td>
                        <td className="num">{g.tickets}</td>
                        <td className="num">
                          <b>{fmtPts(g.points)}</b>
                        </td>
                        <td className="num">{g.done ? fmtPts(g.done) : ''}</td>
                        <td className="num">{g.open ? fmtPts(g.open) : ''}</td>
                        <td className={`num ${g.missing ? 'text-bad' : ''}`}>{g.missing || ''}</td>
                        <td className="num">{g.rejected || ''}</td>
                      </tr>
                      {expanded && (
                        <tr className="report-detail">
                          <td colSpan={7}>
                            <TicketList rows={rowsOf(g)} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
                <tr className="report-total">
                  <td>Total</td>
                  <td className="num">{report.total.tickets}</td>
                  <td className="num">{fmtPts(report.total.points)}</td>
                  <td className="num">{fmtPts(report.total.done)}</td>
                  <td className="num">{fmtPts(report.total.open)}</td>
                  <td className="num">{report.total.missing || ''}</td>
                  <td className="num">{report.total.rejected || ''}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="muted small">
            Rentang berdasarkan {BASIS_LABEL[report.basis]} {report.from} s/d {report.to}.
          </p>
        </div>
      )}
    </section>
  )
}
