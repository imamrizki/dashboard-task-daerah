import { RefreshCw, Settings, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { Bucket } from '../../shared/redmine'
import { productName, statusRank } from '../../shared/redmine'
import { DATE_FIELDS, deploysOn, inDateRange, sortRows, sumPoints, type DateField, type TaskRow } from '../lib/tasks'
import { useTaskRows, useToday } from '../lib/useTaskRows'
import { useRm } from '../rmStore'

const BUCKETS: { id: Bucket; label: string; hint: string }[] = [
  { id: 'mine', label: 'Tugas Saya', hint: 'New, In Progress, Feedback, Failed, Test-Passed, Pending: perlu tindakan Anda' },
  { id: 'waiting', label: 'Menunggu', hint: 'Ready to test, Testing, FAT, Resolved: bola di pihak lain' },
  { id: 'queue', label: 'Antrean tim', hint: 'Ditugaskan ke grup Anda, belum diambil' },
  { id: 'done', label: 'Selesai', hint: 'Deployed, Closed, Rejected' }
]

const fmtDate = (iso: string) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))
const fmtDue = (d: string | null) => (d ? d.split('-').reverse().join('/') : '-')

function Kpi({ title, value, sub, color }: { title: string; value: number | string; sub: string; color: string }) {
  return (
    <div className="kpi" style={{ '--accent-c': color } as React.CSSProperties}>
      <div className="kpi-title">{title}</div>
      <div className="kpi-value">{value}</div>
      <div className="kpi-sub">{sub}</div>
    </div>
  )
}

export function TasksView() {
  const { settings, snapshot, state, refreshing, bucket, query, areaKey } = useRm()
  const { refresh, openSettings, openTask, setBucket, setQuery, setAreaKey } = useRm.getState()
  const allRows = useTaskRows()
  const today = useToday()

  // Rentang tanggal: bawaan hari ini; kosongkan kedua kolom (atau tombol "Semua tanggal") untuk menampilkan semua.
  const [dateField, setDateField] = useState<DateField>('updatedOn')
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const rows = useMemo(() => allRows.filter((r) => inDateRange(r.issue, dateField, from, to)), [allRows, dateField, from, to])

  const bucketize = (list: TaskRow[]) => {
    const m: Record<Bucket, TaskRow[]> = { mine: [], waiting: [], queue: [], done: [] }
    for (const r of list) m[r.bucket].push(r)
    return m
  }
  const byBucket = useMemo(() => bucketize(rows), [rows])
  // Kartu ringkasan selalu menghitung semua task, tidak terpengaruh rentang tanggal.
  const allByBucket = useMemo(() => bucketize(allRows), [allRows])

  const [statusFilter, setStatusFilter] = useState<string | null>(null)

  const inBucket = useMemo(() => {
    const q = query.trim().toLowerCase()
    return byBucket[bucket].filter((r) => {
      if (areaKey && r.key !== areaKey) return false
      if (!q) return true
      const i = r.issue
      return `${i.id} ${i.subject} ${i.projectName} ${i.status.name} ${i.product} ${i.tracker}`.toLowerCase().includes(q)
    })
  }, [byBucket, bucket, query, areaKey])

  // Status yang ada di kelompok ini, urut sesuai alur kerja (New → ... → Closed), lengkap dengan jumlahnya.
  const statuses = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of inBucket) m.set(r.issue.status.name, (m.get(r.issue.status.name) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => statusRank(a[0]) - statusRank(b[0]) || a[0].localeCompare(b[0]))
  }, [inBucket])

  // Dikelompokkan per status; di dalam kelompok: jatuh tempo terdekat dulu.
  const groups = useMemo(() => {
    const active = statusFilter && statuses.some(([n]) => n === statusFilter) ? statusFilter : null
    return statuses
      .filter(([n]) => !active || n === active)
      .map(([name, count]) => ({ name, count, rows: sortRows(inBucket.filter((r) => r.issue.status.name === name)) }))
  }, [inBucket, statuses, statusFilter])
  const shownCount = groups.reduce((n, g) => n + g.count, 0)

  if (!settings) return <div className="center">Memuat…</div>

  if (!state?.configured) {
    return (
      <div className="empty">
        <h3>Redmine belum diatur</h3>
        <p className="muted">
          Isi URL Redmine dan API key pribadi Anda (Redmine → My account → <b>API access key</b>, bukan Atom key).
        </p>
        <button className="primary" onClick={() => openSettings(true)}>
          <Settings /> Atur Redmine
        </button>
      </div>
    )
  }

  const mine = allByBucket.mine
  const deploys = deploysOn(allRows, today)
  const nextDeploy = deploys.map((r) => r.issue.deployTime).filter((t) => /^\d{1,2}:\d{2}/.test(t)).sort()[0]
  const overdue = mine.filter((r) => r.overdue).length
  const dueToday = mine.filter((r) => r.dueToday).length

  return (
    <>
      {state.lastError && (
        <div className="notice err" role="alert">
          {state.lastError.message}
          {snapshot && ' Menampilkan data tersimpan terakhir.'}
        </div>
      )}

      <section className="kpi-grid">
        <Kpi title="Tugas Saya" value={mine.length} sub="Perlu tindakan Anda" color="var(--accent-blue)" />
        <Kpi title="Lewat jatuh tempo" value={overdue} sub="Hanya task giliran saya" color="var(--err-text)" />
        <Kpi title="Jatuh tempo hari ini" value={dueToday} sub="Belum Ready to test" color="var(--accent-amber)" />
        <Kpi
          title="Jadwal deploy"
          value={deploys.length}
          sub={deploys.length === 0 ? 'Tidak ada jadwal hari ini' : nextDeploy ? `Hari ini · terdekat ${nextDeploy.slice(0, 5)}` : 'Hari ini · jam bebas'}
          color="var(--accent-purple)"
        />
        <Kpi title="Poin aktif" value={sumPoints(mine)} sub="Total Poin task giliran saya" color="var(--accent-green)" />
      </section>

      <section className="toolbar">
        <input className="search" type="search" placeholder="Cari nomor, subject, proyek, status…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Cari task" />
        <div className="segmented" role="tablist" aria-label="Kelompok task">
          {BUCKETS.map((b) => (
            <button key={b.id} role="tab" aria-selected={bucket === b.id} className={bucket === b.id ? 'active' : ''} title={b.hint} onClick={() => setBucket(b.id)}>
              {b.label} ({byBucket[b.id].length})
            </button>
          ))}
        </div>
        <div className="date-range" role="group" aria-label="Rentang tanggal">
          <select value={dateField} onChange={(e) => setDateField(e.target.value as DateField)} aria-label="Bidang tanggal">
            {DATE_FIELDS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
          <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} aria-label="Dari tanggal" />
          <span className="muted">–</span>
          <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} aria-label="Sampai tanggal" />
          {from === today && to === today ? (
            <button onClick={() => (setFrom(''), setTo(''))}>Semua tanggal</button>
          ) : (
            <button onClick={() => (setFrom(today), setTo(today))}>Hari ini</button>
          )}
        </div>
        <button onClick={() => void refresh()} disabled={refreshing || state.polling}>
          <RefreshCw className={refreshing || state.polling ? 'spin' : ''} /> Segarkan
        </button>
        <span className="muted small">{snapshot ? `Diperbarui ${fmtDate(snapshot.syncedAt)} · ${snapshot.me.name}` : 'Belum pernah sinkron'}</span>
      </section>

      {areaKey && (
        <div className="chips">
          <span className="chip">
            Filter daerah/produk: <b>{areaKey.replace('|', ' · ')}</b>
            <button className="icon-btn" onClick={() => setAreaKey(null)} title="Hapus filter" aria-label="Hapus filter daerah">
              <X />
            </button>
          </span>
        </div>
      )}

      {statuses.length > 0 && (
        <div className="status-chips" role="group" aria-label="Filter status">
          <button className={`chip-btn ${statusFilter === null ? 'active' : ''}`} onClick={() => setStatusFilter(null)}>
            Semua ({inBucket.length})
          </button>
          {statuses.map(([name, count]) => (
            <button key={name} className={`chip-btn ${statusFilter === name ? 'active' : ''}`} onClick={() => setStatusFilter(statusFilter === name ? null : name)}>
              {name} ({count})
            </button>
          ))}
        </div>
      )}

      {shownCount === 0 ? (
        <div className="empty">
          <h3>{snapshot ? 'Tidak ada task di kelompok ini' : state.polling ? 'Mengambil task…' : 'Belum ada data'}</h3>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="task-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Proyek</th>
                <th>Subject</th>
                <th>Produk</th>
                <th>Status</th>
                <th>Prioritas</th>
                <th>Due</th>
                <th>%</th>
                <th>Poin</th>
              </tr>
            </thead>
            {groups.map((g) => (
            <tbody key={g.name}>
              <tr className="group-row">
                <td colSpan={9}>
                  <span className="badge badge-version">{g.name}</span> <span className="muted small">{g.count} task</span>
                </td>
              </tr>
              {g.rows.map((r) => {
                const i = r.issue
                return (
                  <tr key={i.id} className="clickable" onClick={() => openTask(i.id)}>
                    <td className="mono">{i.id}</td>
                    <td>
                      {i.projectName}
                      {!r.area && <span className="badge badge-warn" title="Belum terpetakan ke daerah">?</span>}
                    </td>
                    <td className="subject" title={i.subject}>{i.subject}</td>
                    <td>{productName(i.product) || '-'}</td>
                    <td>
                      <span className="badge badge-version">{i.status.name}</span>
                    </td>
                    <td>
                      <span className={`badge ${/^(urgent|immediate)$/i.test(i.priority.name) ? 'badge-bad' : 'badge-colo'}`}>{i.priority.name}</span>
                    </td>
                    <td className={r.overdue ? 'due-over' : r.dueToday ? 'due-today' : ''}>{fmtDue(i.dueDate)}</td>
                    <td>{i.doneRatio}</td>
                    <td>{i.points || '-'}</td>
                  </tr>
                )
              })}
            </tbody>
            ))}
          </table>
        </div>
      )}
    </>
  )
}
