import { ExternalLink, Pencil, Server } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { issueUrl } from '../../shared/redmine'
import type { RmChange, RmIssueDetail, RmIssueMeta, RmOption, RmRelated } from '../../shared/types'
import { fmtDay, keyFields } from '../lib/taskFields'
import { serverItemsFor } from '../lib/tasks'
import { useTaskRows } from '../lib/useTaskRows'
import { useRm } from '../rmStore'
import { useStore } from '../store'
import { AreaLinks } from './AreaLinks'
import { Attachments } from './Attachments'
import { CopyButton } from './CopyButton'
import { RichText } from './RichText'
import { SlaPanel } from './SlaPanel'
import { TaskEditForm } from './TaskEditForm'
import { trackerClass } from './taskBits'
import { TaskNo } from './TaskNo'

const fmtTime = (iso: string) =>
  new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(new Date(iso))

function RelatedList({ title, items, onOpen }: { title: string; items: RmRelated[]; onOpen: (id: number) => void }) {
  if (items.length === 0) return null
  return (
    <>
      <h4 className="rm-label">
        {title} ({items.length})
      </h4>
      <ul className="rm-related">
        {items.map((r) => (
          <li key={`${r.relation}-${r.id}`}>
            <button
              type="button"
              className={`rm-rel-card ${r.closed ? 'is-closed' : ''} ${r.tracker ? `rm-rel-${trackerClass(r.tracker).replace('badge-', '')}` : ''}`}
              onClick={() => onOpen(r.id)}
              title={`Buka #${r.id}${r.subject ? `: ${r.subject}` : ''}`}
            >
              <span className="rm-rel-top">
                {r.tracker && <span className={`badge ${trackerClass(r.tracker)}`}>{r.tracker}</span>}
                <TaskNo id={r.id} className={`mono rm-rel-id ${r.closed ? 'rm-closed' : ''}`} />
                {r.status && <span className={`badge rm-rel-status ${r.closed ? 'badge-colo' : 'badge-version'}`}>{r.status}</span>}
              </span>
              <span className="rm-rel-subject">{r.subject || '-'}</span>
              <span className="rm-rel-sub muted small">
                {r.relation && <span>{r.relation}</span>}
                {r.projectName && <span>{r.projectName}</span>}
                {r.dueDate && <span>Due {fmtDay(r.dueDate)}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

// hidden: modal milik menu lain (diparkir). Tetap terpasang agar isian Edit, scroll, dan detail tidak hilang.
type Names = Record<NonNullable<RmChange['ref']>, Map<string, string>>

const showValue = (c: RmChange, v: string, names: Names) => {
  if (c.ref) return names[c.ref].get(v) ?? `#${v}`
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? fmtDay(v) : v
}

// Rincian perubahan gaya Redmine: "Field diubah dari X menjadi Y", "Field diisi Y", "Field dihapus (X)".
export function JournalChanges({ changes, names }: { changes: RmChange[]; names: Names }) {
  return (
    <ul className="journal-changes small">
      {changes.map((c, i) => {
        const from = c.from && showValue(c, c.from, names)
        const to = c.to && showValue(c, c.to, names)
        return (
          <li key={i}>
            <b>{c.label}</b>{' '}
            {c.attachment ? (
              to ? (
                <>
                  ditambahkan: <i>{to}</i>
                </>
              ) : (
                <>
                  dihapus: <del>{from}</del>
                </>
              )
            ) : c.long ? (
              'diubah'
            ) : from && to ? (
              <>
                diubah dari <del>{from}</del> menjadi <i>{to}</i>
              </>
            ) : to ? (
              <>
                diisi <i>{to}</i>
              </>
            ) : from ? (
              <>
                dihapus (<del>{from}</del>)
              </>
            ) : (
              'diubah'
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function TaskDetail({ id, hidden = false }: { id: number; hidden?: boolean }) {
  const baseUrl = useRm((s) => s.settings?.baseUrl ?? '')
  const closeTask = useRm((s) => s.openTask)
  const setFilter = useStore((s) => s.setFilter)
  const setMode = useRm((s) => s.setMode)
  const rows = useTaskRows()
  const row = rows.find((r) => r.issue.id === id)

  const [detail, setDetail] = useState<RmIssueDetail | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [meta, setMeta] = useState<RmIssueMeta | null>(null)

  // Form dibuat ulang (state bersih) setiap selesai menyimpan, juga bila hanya catatan waktu yang berubah.
  const [formVersion, setFormVersion] = useState(0)
  // Form edit tertutup secara bawaan; dibuka saat tombol Edit ditekan.
  const [editing, setEditing] = useState(false)
  const apply = (d: RmIssueDetail) => setDetail(d)

  useEffect(() => {
    let alive = true
    void window.api.redmine.issue(id).then((r) => {
      if (!alive) return
      if (r.ok) apply(r.data)
      else setLoadError(r.message)
    })
    return () => {
      alive = false
    }
  }, [id])

  const issue = detail?.issue ?? row?.issue
  // Saran isian custom field: nilai yang pernah muncul pada task Anda (dipakai bila daftar resmi tidak bisa dibaca).
  const suggestions = useMemo(() => {
    const m = new Map<string, Set<string>>()
    for (const r of rows) {
      for (const f of r.issue.fields) {
        if (f.value === '' || f.value.length > 80) continue
        const set = m.get(f.name) ?? new Set<string>()
        set.add(f.value)
        m.set(f.name, set)
      }
    }
    // Field dengan terlalu banyak nilai berbeda (mis. teks bebas) tidak berguna sebagai saran.
    return Object.fromEntries([...m].filter(([, v]) => v.size <= 40).map(([k, v]) => [k, [...v].sort()]))
  }, [rows])

  const projectId = row?.issue.projectId ?? detail?.issue.projectId
  useEffect(() => {
    if (projectId === undefined) return
    let alive = true
    void window.api.redmine.meta(projectId).then((r) => {
      if (alive && r.ok) setMeta(r.data)
    })
    return () => {
      alive = false
    }
  }, [projectId])

  // Baris server daerah task ini (untuk tombol tautan Publik, Tagihan, Staging, Devel, Repo).
  const items = useStore((s) => s.dataset?.items)
  const projectMap = useRm((s) => s.settings?.projectMap)
  const serverItems = useMemo(
    () => (issue && items ? serverItemsFor(issue, items, projectMap ?? {}) : []),
    [issue, items, projectMap]
  )
  const areaCode = row?.area?.code ?? serverItems[0]?.kode_area

  const toServer = () => {
    if (!areaCode) return
    setFilter({ query: areaCode, product: 'ALL' })
    setMode('servers')
    closeTask(null)
  }

  // Nama untuk id di riwayat (penugasan, prioritas, tracker, versi, proyek). Pengguna dan proyek juga dikumpulkan dari
  // penulis riwayat dan task lain yang sudah dimuat, karena daftar anggota proyek bisa tidak lengkap (grup, mantan anggota).
  const names = useMemo(() => {
    const users = new Map<string, string>()
    const projects = new Map<string, string>()
    for (const r of rows) {
      projects.set(String(r.issue.projectId), r.issue.projectName)
      if (r.issue.assignedTo) users.set(String(r.issue.assignedTo.id), r.issue.assignedTo.name)
    }
    for (const j of detail?.journals ?? []) users.set(String(j.user.id), j.user.name)
    if (issue) projects.set(String(issue.projectId), issue.projectName)
    for (const u of meta?.users ?? []) users.set(String(u.id), u.name)
    const of = (list: RmOption[] | undefined) => new Map((list ?? []).map((o) => [String(o.id), o.name]))
    return { user: users, project: projects, priority: of(meta?.priorities), tracker: of(meta?.trackers), version: of(meta?.versions) }
  }, [rows, detail, meta, issue])

  const fieldsShown = keyFields(detail?.issue.fields ?? []).filter((f) => f.value !== '')

  return (
    <div className={`task-layer ${hidden ? 'parked' : ''}`} aria-hidden={hidden || undefined}>
      <div
        className="overlay task-overlay"
        role="dialog"
        aria-modal="true"
        aria-label={`Task ${id}`}
        onClick={(e) => e.target === e.currentTarget && closeTask(null)}
      >
        <div className="modal task-modal">
          {/* Grid: judul dan tombol satu baris (sejajar tengah); nama daerah dan tautan daerah di bawahnya selebar header. */}
          <header className="task-head">
            <h2 className="task-head-title">
              {issue?.tracker ?? 'Task'} <TaskNo id={id} link={false} />
            </h2>
            {issue?.projectName && <p className="muted task-head-area">{issue.projectName}</p>}
            {serverItems.length > 0 && <AreaLinks items={serverItems} />}
            <div className="task-head-actions">
              {detail && !editing && (
                <button onClick={() => setEditing(true)}>
                  <Pencil /> Edit
                </button>
              )}
              {areaCode && (
                <button onClick={toServer} title="Lihat server daerah ini">
                  <Server /> Server
                </button>
              )}
              <button onClick={() => void useStore.getState().openLink(issueUrl(baseUrl, id))}>
                <ExternalLink /> Buka Redmine
              </button>
              <button onClick={() => closeTask(null)}>Tutup</button>
            </div>
          </header>

          {loadError && <div className="notice err">{loadError}</div>}

          {issue && (
            <section className="rm-box">
              <h3 className="rm-subject">
                {issue.subject}
                <CopyButton text={issue.subject} message="Subject disalin" title="Salin subject" />
              </h3>
              <p className="muted small">
                Ditambahkan oleh <b>{issue.author}</b> pada {fmtTime(issue.createdOn)} · diperbarui {fmtTime(issue.updatedOn)}
              </p>
              <div className="rm-attrs">
                <dl>
                  <dt>Status</dt>
                  <dd>
                    <span className="badge badge-version">{issue.status.name}</span>
                  </dd>
                  <dt>Prioritas</dt>
                  <dd>{issue.priority.name}</dd>
                  <dt>Ditugaskan ke</dt>
                  <dd>{issue.assignedTo?.name ?? '-'}</dd>
                  <dt>Target version</dt>
                  <dd>{issue.version || '-'}</dd>
                </dl>
                <dl>
                  <dt>Start date</dt>
                  <dd>{fmtDay(issue.startDate) || '-'}</dd>
                  <dt>Due date</dt>
                  <dd>{fmtDay(issue.dueDate) || '-'}</dd>
                  <dt>% Done</dt>
                  <dd>
                    <span className="rm-progress" role="progressbar" aria-valuenow={issue.doneRatio} aria-valuemin={0} aria-valuemax={100}>
                      <span style={{ width: `${issue.doneRatio}%` }} />
                    </span>{' '}
                    <span className="muted small">{issue.doneRatio}%</span>
                  </dd>
                  <dt>Estimasi waktu</dt>
                  <dd>{issue.estimatedHours === null ? '-' : `${issue.estimatedHours.toFixed(2)} jam`}</dd>
                </dl>
              </div>
              {fieldsShown.length > 0 && (
                <dl className="rm-attrs rm-fields">
                  {fieldsShown.map((f) => (
                    <div key={f.id}>
                      <dt>{f.name}</dt>
                      <dd>{/^\d{4}-\d{2}-\d{2}$/.test(f.value) ? fmtDay(f.value) : f.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {issue.description && (
                <>
                  <h4 className="rm-label">Deskripsi</h4>
                  <RichText className="task-desc" text={issue.description} attachments={detail?.attachments} onIssue={closeTask} />
                </>
              )}
              {detail && <RelatedList title="Subtasks" items={detail.subtasks ?? []} onOpen={closeTask} />}
              {detail && <RelatedList title="Related issues" items={detail.related ?? []} onOpen={closeTask} />}
            </section>
          )}

          {detail && <SlaPanel detail={detail} />}

          {detail && <Attachments items={detail.attachments} />}

          <section className="journals">
            <h3>Riwayat</h3>
            {!detail && !loadError && <p className="muted">Memuat…</p>}
            {detail && detail.journals.filter((j) => j.notes || j.changes.length).length === 0 && <p className="muted">Belum ada riwayat.</p>}
            {detail?.journals
              .filter((j) => j.notes || j.changes.length)
              .map((j) => (
                <article key={j.id} className="journal">
                  <div className="muted small">
                    <b>{j.user.name}</b> · {fmtTime(j.createdOn)}
                  </div>
                  {j.changes.length > 0 && <JournalChanges changes={j.changes} names={names} />}
                  {j.notes && <RichText className="journal-notes" text={j.notes} attachments={detail.attachments} onIssue={closeTask} images="file" />}
                </article>
              ))}
          </section>
        </div>
      </div>
      {detail && editing && (
        // Form edit di modal tersendiri agar tidak perlu scroll; tidak menutup saat klik di luar supaya isian tidak hilang.
        // Tanpa z-index khusus: urutan DOM sudah menaruhnya di atas modal task, dan Pengaturan dari sidebar tetap di atasnya.
        <div className="overlay task-overlay" role="dialog" aria-modal="true" aria-label={`Edit task ${id}`}>
          <div className="modal task-edit-modal">
            <TaskEditForm
              key={formVersion}
              detail={detail}
              meta={meta}
              suggestions={suggestions}
              onSaved={(d) => (apply(d), setFormVersion((v) => v + 1), setEditing(false))}
              onClose={() => setEditing(false)}
            />
          </div>
        </div>
      )}
    </div>
  )
}
