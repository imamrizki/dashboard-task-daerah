import { BarChart3, ChevronDown, ChevronRight, FileSpreadsheet, X } from 'lucide-react'
import { Fragment, useEffect, useMemo, useState } from 'react'
import { fmtMinutes, type SlaKind } from '../../shared/sla'
import { DEFAULT_REPORT_PROJECT, KIND_LABEL, type ReportProgress, type ReportRequest, type SlaReport } from '../../shared/slaReport'
import { localDate } from '../../shared/redmine'
import { useRm } from '../rmStore'
import { useStore } from '../store'

const PREF = 'slaReport.project'
const KINDS: SlaKind[] = ['support', 'bug', 'dev']

function readProject(): string {
  try {
    return localStorage.getItem(PREF) || DEFAULT_REPORT_PROJECT
  } catch {
    return DEFAULT_REPORT_PROJECT
  }
}

function saveProject(v: string): void {
  try {
    localStorage.setItem(PREF, v)
  } catch {
    /* abaikan */
  }
}

function progressText(p: ReportProgress | null): string {
  if (!p) return 'Menyiapkan…'
  if (p.phase === 'issues') return p.total ? `Mengambil daftar ticket ${p.done}/${p.total}…` : 'Mengambil daftar ticket…'
  if (p.phase === 'logs') return `Mengambil riwayat ${p.done}/${p.total}${p.cached ? ` (${p.cached} dari cache)` : ''}…`
  return 'Menghitung SLA…'
}

type Sort = 'name' | 'breach' | 'tickets'

export function SlaReportDialog({ onClose }: { onClose: () => void }) {
  const settings = useRm((s) => s.settings)
  const showToast = useStore((s) => s.showToast)
  const today = localDate(new Date())
  const [project, setProject] = useState(readProject)
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`)
  const [to, setTo] = useState(today)
  const [scope, setScope] = useState<ReportRequest['scope']>('all')
  const [busy, setBusy] = useState(false)
  const [prog, setProg] = useState<ReportProgress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [report, setReport] = useState<SlaReport | null>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('breach')
  const [open, setOpen] = useState<number | null>(null)
  const [exporting, setExporting] = useState(false)

  useEffect(() => window.api.redmine.report.onProgress(setProg), [])

  const run = async () => {
    setBusy(true)
    setError(null)
    setProg(null)
    saveProject(project.trim())
    const r = await window.api.redmine.report.generate({ project: project.trim(), from, to, scope })
    setBusy(false)
    if (r.ok) {
      setReport(r.data)
      setOpen(null)
    } else if (r.code !== 'CANCELLED') setError(r.message)
  }

  const exportXlsx = async () => {
    setExporting(true)
    const r = await window.api.redmine.report.exportXlsx()
    setExporting(false)
    if (!r.ok) setError(r.message)
    else if (r.data.saved) showToast('Laporan Excel tersimpan')
  }

  const close = () => {
    if (busy) void window.api.redmine.report.cancel()
    onClose()
  }

  const groups = useMemo(() => {
    if (!report) return []
    const q = query.trim().toLowerCase()
    const list = report.groups.filter((g) => !q || g.project.toLowerCase().includes(q))
    const by: Record<Sort, (a: (typeof list)[number], b: (typeof list)[number]) => number> = {
      name: (a, b) => a.project.localeCompare(b.project),
      breach: (a, b) => b.total.breaches - a.total.breaches || b.total.tickets - a.total.tickets,
      tickets: (a, b) => b.total.tickets - a.total.tickets
    }
    return [...list].sort(by[sort])
  }, [report, query, sort])

  const totals = useMemo(() => {
    const t = { tickets: 0, breaches: 0, breachedTickets: 0, testFailed: 0 }
    for (const g of report?.groups ?? []) {
      t.tickets += g.total.tickets
      t.breaches += g.total.breaches
      t.breachedTickets += g.total.breachedTickets
      t.testFailed += g.total.testFailed
    }
    return t
  }, [report])

  const sla = settings?.sla
  const dur = (m: number) => fmtMinutes(m, sla)

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Laporan SLA" onKeyDown={(e) => e.key === 'Escape' && close()}>
      <div className="modal wide sla-report">
        <header className="settings-head">
          <h2 className="with-icon">
            <BarChart3 /> Laporan SLA per Daerah
          </h2>
          <span className="spacer" />
          <button type="button" className="icon-btn" onClick={close} title="Tutup" aria-label="Tutup laporan">
            <X />
          </button>
        </header>

        <form
          className="report-form"
          onSubmit={(e) => {
            e.preventDefault()
            if (!busy) void run()
          }}
        >
          <label>
            Proyek induk
            <input value={project} onChange={(e) => setProject(e.target.value)} placeholder={DEFAULT_REPORT_PROJECT} disabled={busy} required />
          </label>
          <label>
            Created Date dari
            <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} disabled={busy} required />
          </label>
          <label>
            sampai
            <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} disabled={busy} required />
          </label>
          <label>
            Cakupan
            <select value={scope} onChange={(e) => setScope(e.target.value as ReportRequest['scope'])} disabled={busy}>
              <option value="all">Semua ticket</option>
              <option value="mine">Task saya</option>
            </select>
          </label>
          {busy ? (
            <button type="button" onClick={() => void window.api.redmine.report.cancel()}>
              Batal
            </button>
          ) : (
            <button type="submit" className="primary">
              Susun laporan
            </button>
          )}
          <button
            type="button"
            onClick={() => void exportXlsx()}
            disabled={!report || busy || exporting}
            title="Ringkasan + satu sheet per daerah (Pedoman bagian 5)"
          >
            <FileSpreadsheet /> {exporting ? 'Menyimpan…' : 'Ekspor Excel'}
          </button>
        </form>

        {busy && (
          <div className="report-progress" role="status">
            <span className="muted small">{progressText(prog)}</span>
            <progress value={prog && prog.total ? prog.done : undefined} max={prog?.total || undefined} />
          </div>
        )}
        {error && (
          <div className="notice err" role="alert">
            {error}
          </div>
        )}
        {!report && !busy && !error && (
          <p className="hint">
            Laporan mengambil semua ticket di proyek induk dan subproject-nya (per daerah) yang dibuat pada rentang tanggal, lalu mengambil riwayat tiap ticket.
            Riwayat disimpan di cache, jadi penyusunan berikutnya lebih cepat. Perhitungan mengikuti pedoman (aturan &quot;kerjakan satu per satu&quot; tidak
            dipakai di laporan).
          </p>
        )}

        {report && (
          <div className="report-body">
            <p className="muted small">
              {report.rows.length} ticket · {report.groups.length} daerah · {totals.breaches} pelanggaran pada {totals.breachedTickets} ticket ·{' '}
              {totals.testFailed} Test Failed
              {report.missingLogs > 0 && <span className="text-bad"> · {report.missingLogs} ticket tanpa riwayat (SLA tidak dihitung)</span>}
            </p>

            <section className="report-charts">
              {KINDS.map((k) => {
                const list = report.stageAvg.filter((x) => x.kind === k)
                if (list.length === 0) return null
                const max = Math.max(...list.flatMap((x) => [x.limit, x.avg]), 1)
                return (
                  <div key={k} className="report-chart">
                    <h3>{KIND_LABEL[k]}</h3>
                    {list.map((x) => (
                      <div key={x.no} className="bar-row" title={`${x.count} tahapan selesai · ${x.over} lewat batas`}>
                        <span className="bar-label">
                          {x.no}. {x.label}
                        </span>
                        <span className="bars">
                          <span className="bar limit" style={{ width: `${(x.limit / max) * 100}%` }} />
                          <span className={`bar avg ${x.avg > x.limit ? 'over' : ''}`} style={{ width: `${(x.avg / max) * 100}%` }} />
                        </span>
                        <span className="bar-val small">
                          {dur(x.avg)} <span className="muted">/ {dur(x.limit)}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                )
              })}
              <p className="muted small legend">
                <span className="swatch limit" /> Batas SLA (rata-rata) <span className="swatch avg" /> Rata-rata aktual <span className="swatch over" />{' '}
                Melewati batas
              </p>
            </section>

            <div className="toolbar">
              <input
                className="search"
                type="search"
                placeholder="Cari daerah…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Cari daerah"
              />
              <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Urutkan">
                <option value="breach">Pelanggaran terbanyak</option>
                <option value="tickets">Ticket terbanyak</option>
                <option value="name">Nama daerah</option>
              </select>
            </div>

            <div className="table-wrap">
              <table className="report-table">
                <thead>
                  <tr>
                    <th rowSpan={2}>Project/Daerah</th>
                    {KINDS.map((k) => (
                      <th key={k} colSpan={2}>
                        {KIND_LABEL[k]}
                      </th>
                    ))}
                    <th rowSpan={2}>Lainnya</th>
                    <th rowSpan={2}>Total ticket</th>
                    <th rowSpan={2}>Pelanggaran</th>
                    <th rowSpan={2}>Ticket lewat</th>
                    <th rowSpan={2}>Test Failed</th>
                  </tr>
                  <tr>
                    {KINDS.map((k) => (
                      <Fragment key={k}>
                        <th>Ticket</th>
                        <th>Langgar</th>
                      </Fragment>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => {
                    const expanded = open === g.projectId
                    const rows = expanded ? report.rows.filter((r) => r.projectId === g.projectId && r.breaches > 0) : []
                    return (
                      <Fragment key={g.projectId}>
                        <tr className="clickable" onClick={() => setOpen(expanded ? null : g.projectId)}>
                          <td>
                            {expanded ? <ChevronDown className="inline" /> : <ChevronRight className="inline" />} {g.project}
                          </td>
                          {KINDS.map((k) => (
                            <Fragment key={k}>
                              <td className="num">{g.counts[k].tickets || ''}</td>
                              <td className={`num ${g.counts[k].breaches ? 'text-bad' : ''}`}>{g.counts[k].breaches || ''}</td>
                            </Fragment>
                          ))}
                          <td className="num">{g.counts.other.tickets || ''}</td>
                          <td className="num">{g.total.tickets}</td>
                          <td className={`num ${g.total.breaches ? 'text-bad' : ''}`}>{g.total.breaches}</td>
                          <td className="num">{g.total.breachedTickets}</td>
                          <td className="num">{g.total.testFailed}</td>
                        </tr>
                        {expanded && (
                          <tr className="report-detail">
                            <td colSpan={2 + KINDS.length * 2 + 4}>
                              {rows.length === 0 ? (
                                <span className="muted small">Tidak ada ticket yang melewati SLA.</span>
                              ) : (
                                <ul>
                                  {rows.map((r) => (
                                    <li key={r.id}>
                                      <b>#{r.id}</b> {r.subject}{' '}
                                      <span className="muted small">
                                        · {r.tracker} · {r.status} · {r.assignee || 'tanpa assignee'} · {r.category}
                                      </span>{' '}
                                      <span className="text-bad small">{r.breaches} pelanggaran</span>
                                      {r.testFailed > 0 && <span className="muted small"> · {r.testFailed}× Test Failed</span>}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
