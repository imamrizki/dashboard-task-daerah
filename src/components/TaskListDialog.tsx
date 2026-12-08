// Daftar task di balik angka kartu ringkasan (Tugas Saya, Lewat SLA, jatuh tempo, deploy), tampilannya serupa Rincian Poin.
import { useEffect } from 'react'
import type { TaskRow } from '../lib/tasks'
import { useRm } from '../rmStore'
import { fmtDue, fmtTime, SlaCell, trackerClass } from './taskBits'
import { TaskNo } from './TaskNo'

export interface TaskGroup {
  label?: string
  rows: TaskRow[]
}

export interface TaskList {
  title: string
  sub?: string
  groups: TaskGroup[]
  // Kolom kanan: jam deploy (daftar deploy) atau jatuh tempo (bawaan).
  meta?: 'deploy' | 'due'
}

export function TaskListDialog({ list, onClose }: { list: TaskList; onClose: () => void }) {
  const sla = useRm((s) => s.settings?.sla)
  const openTask = useRm((s) => s.openTask)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Esc menutup modal task yang dibuka dari sini lebih dulu (lewat tombol Tutup-nya), bukan daftar ini.
      if (e.key === 'Escape' && useRm.getState().detailId === null) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const groups = list.groups.filter((g) => g.rows.length > 0)
  const total = groups.reduce((n, g) => n + g.rows.length, 0)

  return (
    <div className="overlay task-overlay" role="dialog" aria-modal="true" aria-label={list.title} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal points-modal">
        <header className="points-head">
          <div>
            <h2>
              {list.title} <span className="muted">({total})</span>
            </h2>
            {list.sub && <p className="muted small">{list.sub}</p>}
          </div>
          <button onClick={onClose}>Tutup</button>
        </header>

        {total === 0 ? (
          <p className="muted panel-pad">Tidak ada task.</p>
        ) : (
          <div className="points-list">
            {groups.map((g, gi) => (
              <section key={gi}>
                {g.label && (
                  <h4 className="tasklist-group">
                    {g.label} <span className="muted">({g.rows.length})</span>
                  </h4>
                )}
                <ul className="points-list">
                  {g.rows.map((r) => {
                    const i = r.issue
                    return (
                      <li key={i.id}>
                        <button className="action-item" onClick={() => openTask(i.id)} title={i.subject}>
                          <span className="action-main">
                            <span className="action-subject">
                              <TaskNo id={i.id} className="mono muted" /> {i.subject}
                            </span>
                            <span className="muted small">
                              {i.projectName} · <span className={`badge ${trackerClass(i.tracker)}`}>{i.tracker}</span>{' '}
                              <span className={`badge ${r.bucket === 'done' ? 'badge-ok' : 'badge-version'}`}>{i.status.name}</span>
                            </span>
                          </span>
                          <span className="action-meta">
                            {sla?.enabled && <SlaCell row={r} s={sla} />}
                            {list.meta === 'deploy' ? (
                              <span className="small muted">
                                Deploy {fmtDue(i.deployDate || null)} {fmtTime(i.deployTime)}
                              </span>
                            ) : (
                              <span className={`small ${r.overdue ? 'due-over' : r.dueToday ? 'due-today' : 'muted'}`}>Due {fmtDue(i.dueDate)}</span>
                            )}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
