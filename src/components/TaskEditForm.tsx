import { useMemo, useState } from 'react'
import { localDate } from '../../shared/redmine'
import { keyFields } from '../lib/taskFields'
import type { RedmineUpdate, RmFieldDef, RmIssueDetail, RmIssueMeta, RmOption } from '../../shared/types'
import { useStore } from '../store'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const DONE_STEPS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]
const isDeployStatus = (name: string) => /^deployed$/i.test(name.trim())

// Pilihan dengan nilai saat ini selalu ada, walau daftar dari server gagal dimuat atau tidak memuatnya.
function Select({
  value,
  onChange,
  options,
  current,
  empty,
  disabled
}: {
  value: number
  onChange: (v: number) => void
  options: RmOption[]
  current: RmOption | null
  empty?: string
  disabled?: boolean
}) {
  const list = current && current.id > 0 && !options.some((o) => o.id === current.id) ? [current, ...options] : options
  return (
    <select value={value} onChange={(e) => onChange(Number(e.target.value))} disabled={disabled}>
      {empty !== undefined && <option value={0}>{empty}</option>}
      {list.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  )
}

type Kind = 'select' | 'bool' | 'date' | 'number' | 'textarea' | 'text' | 'readonly'

function kindOf(name: string, value: string, def: RmFieldDef | undefined): Kind {
  if (def) {
    if (def.multiple || def.format === 'user' || def.format === 'version' || def.format === 'attachment') return 'readonly'
    if (def.format === 'list' && def.options) return 'select'
    if (def.format === 'bool') return 'bool'
    if (def.format === 'date') return value === '' || ISO_DATE.test(value) ? 'date' : 'text'
    if (def.format === 'int' || def.format === 'float') return 'number'
    if (def.format === 'text') return 'textarea'
    return 'text'
  }
  // Tanpa definisi (akun non-admin tidak boleh membaca /custom_fields.json): tebak dari nama dan nilai.
  if (/(date|tanggal)/i.test(name) && (value === '' || ISO_DATE.test(value))) return 'date'
  return 'text'
}

export function TaskEditForm({
  detail,
  meta,
  suggestions,
  onSaved,
  onClose
}: {
  detail: RmIssueDetail
  meta: RmIssueMeta | null
  // Nilai yang pernah dipakai per nama custom field di task Anda, sebagai saran isian bila daftar resminya tidak tersedia.
  suggestions: Record<string, string[]>
  onSaved: (d: RmIssueDetail) => void
  onClose: () => void
}) {
  const showToast = useStore((s) => s.showToast)
  const i = detail.issue

  const [tracker, setTracker] = useState(i.trackerId)
  const [subject, setSubject] = useState(i.subject)
  const [description, setDescription] = useState(i.description)
  const [status, setStatus] = useState(i.status.id)
  const [priority, setPriority] = useState(i.priority.id)
  const [assignee, setAssignee] = useState(i.assignedTo?.id ?? 0)
  const [version, setVersion] = useState(i.versionId ?? 0)
  const [start, setStart] = useState(i.startDate ?? '')
  const [due, setDue] = useState(i.dueDate ?? '')
  const [estimated, setEstimated] = useState(i.estimatedHours === null ? '' : String(i.estimatedHours))
  const [done, setDone] = useState(i.doneRatio)
  const [cf, setCf] = useState<Record<number, string>>(() => Object.fromEntries(i.fields.map((f) => [f.id, f.value])))
  const [spent, setSpent] = useState('')
  const [activity, setActivity] = useState(0)
  const [timeNote, setTimeNote] = useState('')
  const [notes, setNotes] = useState('')
  const [priv, setPriv] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const touch =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v)
      setConfirming(false)
    }

  const statusOptions = useMemo(() => detail.allowedStatuses.map((s) => ({ id: s.id, name: s.name })), [detail])
  const statusName = (id: number) => (id === i.status.id ? i.status.name : (statusOptions.find((s) => s.id === id)?.name ?? ''))

  const changeStatus = (id: number) => {
    setStatus(id)
    setConfirming(false)
    // Deployed mewajibkan Tanggal & Jam Deploy di Redmine ini: isi bawaan bila masih kosong (bisa diubah).
    if (isDeployStatus(statusName(id))) {
      setCf((m) => {
        const next = { ...m }
        for (const f of i.fields) {
          const n = f.name.toLowerCase()
          if (n === 'tanggal deploy' && !next[f.id]) next[f.id] = localDate(new Date())
          if (n === 'jam deploy' && !next[f.id]) next[f.id] = '16:00'
        }
        return next
      })
    }
  }

  // Hanya bidang yang berubah yang dikirim; `labels` untuk ringkasan di langkah konfirmasi.
  const { change, labels, problem } = useMemo(() => {
    const c: RedmineUpdate = {}
    const l: string[] = []
    let bad: string | null = null
    if (tracker !== i.trackerId) ((c.trackerId = tracker), l.push('Tracker'))
    if (subject !== i.subject) {
      if (subject.trim() === '') bad = 'Subject tidak boleh kosong.'
      c.subject = subject
      l.push('Subject')
    }
    if (description !== i.description) ((c.description = description), l.push('Deskripsi'))
    if (status !== i.status.id) ((c.statusId = status), l.push(`Status → ${statusName(status)}`))
    if (priority !== i.priority.id) ((c.priorityId = priority), l.push('Prioritas'))
    if (assignee !== (i.assignedTo?.id ?? 0)) ((c.assignedToId = assignee || null), l.push('Ditugaskan ke'))
    if (version !== (i.versionId ?? 0)) ((c.fixedVersionId = version || null), l.push('Target version'))
    if (start !== (i.startDate ?? '')) ((c.startDate = start || null), l.push('Start date'))
    if (due !== (i.dueDate ?? '')) ((c.dueDate = due || null), l.push('Due date'))
    const est = estimated.trim() === '' ? null : Number(estimated.replace(',', '.'))
    if (est !== null && (!Number.isFinite(est) || est < 0)) bad = 'Estimasi waktu harus berupa angka.'
    else if (est !== i.estimatedHours) ((c.estimatedHours = est), l.push('Estimasi waktu'))
    if (done !== i.doneRatio) ((c.doneRatio = done), l.push('% Done'))

    const fields = i.fields.filter((f) => (cf[f.id] ?? '') !== f.value).map((f) => ({ id: f.id, value: cf[f.id] ?? '' }))
    if (fields.length > 0) {
      c.customFields = fields
      for (const f of fields) l.push(i.fields.find((x) => x.id === f.id)?.name ?? `Field ${f.id}`)
    }

    if (spent.trim() !== '') {
      const hours = Number(spent.replace(',', '.'))
      if (!Number.isFinite(hours) || hours <= 0) bad = 'Jam kerja harus berupa angka lebih dari 0.'
      else if (activity === 0) bad = 'Pilih aktivitas untuk catatan waktu.'
      else {
        c.timeEntry = {
          hours,
          activityId: activity,
          ...(timeNote.trim() ? { comments: timeNote.trim() } : {})
        }
        l.push(`Catat waktu ${hours} jam`)
      }
    }
    if (notes.trim() !== '') {
      c.notes = notes
      if (priv) c.privateNotes = true
      l.push(priv ? 'Komentar (privat)' : 'Komentar')
    }
    return { change: c, labels: l, problem: bad }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracker, subject, description, status, priority, assignee, version, start, due, estimated, done, cf, spent, activity, timeNote, notes, priv, i])

  const dirty = labels.length > 0
  const defs = meta?.fieldDefs ?? null

  const send = async () => {
    setBusy(true)
    setError(null)
    const r = await window.api.redmine.update(i.id, change)
    setBusy(false)
    setConfirming(false)
    if (!r.ok) {
      // Penolakan validasi Redmine (mis. field wajib) ditampilkan apa adanya.
      setError(r.message)
      return
    }
    showToast(r.data.warning ?? 'Tersimpan di Redmine.')
    onSaved(r.data)
  }

  const renderField = (f: { id: number; name: string }) => {
    const def = defs?.find((d) => d.id === f.id)
    const value = cf[f.id] ?? ''
    const orig = i.fields.find((x) => x.id === f.id)?.value ?? ''
    const kind = kindOf(f.name, orig, def)
    const set = (v: string) => (setCf((m) => ({ ...m, [f.id]: v })), setConfirming(false))
    const list = suggestions[f.name] ?? []
    const dl = `dl-${f.id}`
    let control: React.ReactNode
    switch (kind) {
      case 'select': {
        const opts = def?.options ?? []
        control = (
          <select value={value} onChange={(e) => set(e.target.value)} disabled={busy}>
            {!def?.required && <option value="" />}
            {value !== '' && !opts.includes(value) && <option value={value}>{value}</option>}
            {opts.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        )
        break
      }
      case 'bool':
        control = (
          <select value={value} onChange={(e) => set(e.target.value)} disabled={busy}>
            <option value="" />
            <option value="1">Ya</option>
            <option value="0">Tidak</option>
          </select>
        )
        break
      case 'date':
        control = <input type="date" value={value} onChange={(e) => set(e.target.value)} disabled={busy} />
        break
      case 'number':
        control = <input type="number" step="any" value={value} onChange={(e) => set(e.target.value)} disabled={busy} />
        break
      case 'textarea':
        control = <textarea rows={2} value={value} onChange={(e) => set(e.target.value)} disabled={busy} />
        break
      case 'readonly':
        control = <input value={value} readOnly disabled title="Field ini hanya bisa diubah di Redmine." />
        break
      default:
        control = (
          <>
            <input value={value} onChange={(e) => set(e.target.value)} list={list.length > 0 ? dl : undefined} disabled={busy} maxLength={5000} />
            {list.length > 0 && (
              <datalist id={dl}>
                {list.map((o) => (
                  <option key={o} value={o} />
                ))}
              </datalist>
            )}
          </>
        )
    }
    return (
      <label key={f.id}>
        {f.name}
        {def?.required ? ' *' : ''}
        {control}
      </label>
    )
  }

  return (
    <section className="task-actions">
      <div className="edit-head">
        <h3>Edit task</h3>
        <button onClick={onClose} disabled={busy}>
          Tutup form
        </button>
      </div>
      {!meta && <p className="muted small">Memuat pilihan dari Redmine… (daftar bisa belum lengkap)</p>}

      <fieldset className="bulk">
        <legend>Ubah properti</legend>
        <div className="rm-form">
          <label>
            Tracker
            <Select
              value={tracker}
              onChange={touch(setTracker)}
              options={meta?.trackers ?? []}
              current={{ id: i.trackerId, name: i.tracker }}
              disabled={busy}
            />
          </label>
          <label className="wide">
            Subject *
            <input value={subject} onChange={(e) => touch(setSubject)(e.target.value)} maxLength={255} disabled={busy} />
          </label>
          <label className="wide">
            Deskripsi
            <textarea rows={6} value={description} onChange={(e) => touch(setDescription)(e.target.value)} disabled={busy} />
          </label>
          <div className="rm-col">
            <label>
              Status *
              <Select value={status} onChange={changeStatus} options={statusOptions} current={i.status} disabled={busy} />
            </label>
            <label>
              Prioritas *
              <Select value={priority} onChange={touch(setPriority)} options={meta?.priorities ?? []} current={i.priority} disabled={busy} />
            </label>
            <label>
              Ditugaskan ke
              <Select value={assignee} onChange={touch(setAssignee)} options={meta?.users ?? []} current={i.assignedTo} empty="(tidak ada)" disabled={busy} />
            </label>
            <label>
              Target version
              <Select
                value={version}
                onChange={touch(setVersion)}
                options={meta?.versions ?? []}
                current={i.versionId ? { id: i.versionId, name: i.version } : null}
                empty="(tidak ada)"
                disabled={busy}
              />
            </label>
          </div>
          <div className="rm-col">
            <label>
              Start date
              <input type="date" value={start} onChange={(e) => touch(setStart)(e.target.value)} disabled={busy} />
            </label>
            <label>
              Due date
              <input type="date" value={due} min={start || undefined} onChange={(e) => touch(setDue)(e.target.value)} disabled={busy} />
            </label>
            <label>
              Estimasi waktu (jam)
              <input inputMode="decimal" value={estimated} onChange={(e) => touch(setEstimated)(e.target.value)} disabled={busy} />
            </label>
            <label>
              % Done
              <select value={done} onChange={(e) => touch(setDone)(Number(e.target.value))} disabled={busy}>
                {(DONE_STEPS.includes(done) ? DONE_STEPS : [...DONE_STEPS, done].sort((a, b) => a - b)).map((n) => (
                  <option key={n} value={n}>
                    {n} %
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        {detail.statusesFallback && <p className="hint">Redmine tidak memberi daftar status yang diizinkan, jadi semua status ditampilkan. Redmine akan menolak perpindahan yang tidak sesuai workflow saat disimpan.</p>}
        <p className="hint">Proyek tidak bisa dipindah dari sini; gunakan Buka di Redmine.</p>
      </fieldset>

      {keyFields(i.fields).length > 0 && (
        <fieldset className="bulk">
          <legend>Informasi task</legend>
          <div className="rm-form rm-cols">{keyFields(i.fields).map(renderField)}</div>
          <p className="hint">Field lain (poin support/analyst/QA, role, dll.) disembunyikan; ubah lewat Buka di Redmine.</p>
          {!defs && (
            <p className="hint">
              Daftar pilihan resmi tidak bisa dibaca dengan akun ini, jadi isian berupa teks bebas dengan saran dari nilai yang pernah dipakai. Redmine tetap
              memvalidasi saat disimpan.
            </p>
          )}
        </fieldset>
      )}

      <fieldset className="bulk">
        <legend>Catat waktu</legend>
        <div className="rm-form rm-cols">
          <label>
            Jam kerja
            <input inputMode="decimal" value={spent} onChange={(e) => touch(setSpent)(e.target.value)} disabled={busy} />
          </label>
          <label>
            Aktivitas
            <Select value={activity} onChange={touch(setActivity)} options={meta?.activities ?? []} current={null} empty="--- pilih ---" disabled={busy} />
          </label>
          <label className="wide">
            Komentar waktu
            <input value={timeNote} onChange={(e) => touch(setTimeNote)(e.target.value)} maxLength={1024} disabled={busy} />
          </label>
        </div>
      </fieldset>

      <label>
        Catatan (opsional)
        <textarea rows={3} value={notes} onChange={(e) => touch(setNotes)(e.target.value)} disabled={busy} maxLength={20000} />
      </label>
      <label className="check">
        <input type="checkbox" checked={priv} onChange={(e) => touch(setPriv)(e.target.checked)} disabled={busy} />
        Komentar privat
      </label>

      {problem && <div className="notice err">{problem}</div>}
      {error && <div className="notice err">{error}</div>}
      <div className="actions">
        <span className="muted small">{dirty ? `Akan mengubah: ${labels.join(', ')}.` : 'Belum ada perubahan.'} Tercatat di Redmine atas nama Anda.</span>
        <span className="spacer" />
        {confirming ? (
          <>
            <button onClick={() => setConfirming(false)} disabled={busy}>
              Batal
            </button>
            <button className="primary" onClick={() => void send()} disabled={busy}>
              {busy ? 'Mengirim…' : 'Ya, kirim ke Redmine'}
            </button>
          </>
        ) : (
          <button className="primary" onClick={() => setConfirming(true)} disabled={!dirty || !!problem || busy}>
            Simpan…
          </button>
        )}
      </div>
    </section>
  )
}
