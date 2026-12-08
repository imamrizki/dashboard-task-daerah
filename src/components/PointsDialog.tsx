// Rincian Poin per hari: task mana saja yang masuk ke poin hari itu, termasuk bagian task yang melintasi hari.
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { addDays, fmtPts, isWorkDay, type DayPoints } from '../lib/points'
import { useRm } from '../rmStore'
import { trackerClass } from './taskBits'
import { TaskNo } from './TaskNo'

const fmtDay = (ymd: string) =>
  new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`))
const fmtShort = (ymd: string) =>
  new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`))

export function PointsDialog({ days, date, today, onClose }: { days: Map<string, DayPoints>; date: string; today: string; onClose: () => void }) {
  const sla = useRm((s) => s.settings?.sla)
  const openTask = useRm((s) => s.openTask)
  const [day, setDay] = useState(date)
  const cap = sla?.pointsPerDay ?? 8
  const cal = sla ?? { workDays: [1, 2, 3, 4, 5], holidays: [] }

  // Panah kiri/kanan berpindah ke hari kerja sebelumnya/berikutnya.
  const step = (dir: 1 | -1) => {
    let d = addDays(day, dir)
    for (let i = 0; i < 30 && !isWorkDay(d, cal); i++) d = addDays(d, dir)
    setDay(d)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Esc menutup modal task yang dibuka dari sini lebih dulu (lewat tombol Tutup-nya), bukan rincian ini.
      if (e.key === 'Escape' && useRm.getState().detailId === null) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const d = days.get(day)
  const total = d?.total ?? 0
  const done = d?.done ?? 0
  const work = isWorkDay(day, cal)

  return (
    <div className="overlay task-overlay" role="dialog" aria-modal="true" aria-label="Rincian Poin" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal points-modal">
        <header className="points-head">
          <div>
            <h2>Rincian Poin</h2>
            <p className="muted small">Kapasitas {fmtPts(cap)} poin per hari kerja · tanpa Bug Fix · kelebihan dibawa ke hari kerja berikutnya</p>
          </div>
          <button onClick={onClose}>Tutup</button>
        </header>

        <div className="points-nav">
          <button className="icon-btn" onClick={() => step(-1)} title="Hari kerja sebelumnya" aria-label="Hari kerja sebelumnya">
            <ChevronLeft />
          </button>
          <div className="points-day">
            <b>{fmtDay(day)}</b>
            {day === today && <span className="badge badge-version">Hari ini</span>}
            {!work && <span className="badge badge-warn">Bukan hari kerja</span>}
          </div>
          <button className="icon-btn" onClick={() => step(1)} title="Hari kerja berikutnya" aria-label="Hari kerja berikutnya">
            <ChevronRight />
          </button>
          {day !== today && (
            <button className="link-btn" onClick={() => setDay(today)}>
              Hari ini
            </button>
          )}
        </div>

        <div className="points-sum">
          <div className="points-figures">
            <span>
              <b>{fmtPts(total)}</b>
              <span className="muted"> / {fmtPts(cap)} poin</span>
            </span>
            <span className="muted small">
              Selesai {fmtPts(done)} · proses {fmtPts(total - done)}
              {total < cap && work ? ` · sisa kapasitas ${fmtPts(cap - total)}` : ''}
            </span>
          </div>
          <div className="points-bar" role="progressbar" aria-valuenow={total} aria-valuemin={0} aria-valuemax={cap}>
            <span className="done" style={{ width: `${Math.min(100, (done / cap) * 100)}%` }} />
            <span className="open" style={{ width: `${Math.min(100 - Math.min(100, (done / cap) * 100), ((total - done) / cap) * 100)}%` }} />
          </div>
        </div>

        {!d || d.slices.length === 0 ? (
          <p className="muted panel-pad">Tidak ada poin pada hari ini.</p>
        ) : (
          <ul className="points-list">
            {d.slices.map(({ row, points, total: full, parts }) => {
              const i = row.issue
              const split = parts.length > 1
              return (
                <li key={i.id}>
                  <button className="action-item" onClick={() => openTask(i.id)} title={i.subject}>
                    <span className="points-val">
                      <b>{fmtPts(points)}</b>
                      {split && <span className="muted small">dari {fmtPts(full)}</span>}
                    </span>
                    <span className="action-main">
                      <span className="action-subject">
                        <TaskNo id={i.id} className="mono muted" /> {i.subject}
                      </span>
                      <span className="muted small">
                        {i.projectName} · <span className={`badge ${trackerClass(i.tracker)}`}>{i.tracker}</span>{' '}
                        <span className={`badge ${row.bucket === 'done' ? 'badge-ok' : 'badge-version'}`}>{i.status.name}</span>
                      </span>
                      {split && (
                        <span className="small points-split" title="Pembagian poin task ini per hari kerja">
                          Melintasi hari:{' '}
                          {parts.map((p, k) => (
                            <span key={p.date}>
                              {k > 0 && ' · '}
                              <span className={p.date === day ? 'here' : ''}>
                                {fmtShort(p.date)}: {fmtPts(p.points)}
                              </span>
                            </span>
                          ))}
                        </span>
                      )}
                    </span>
                    <span className="muted small points-start">Start {fmtShort(i.startDate!.slice(0, 10))}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
