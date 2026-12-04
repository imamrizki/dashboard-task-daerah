import { useState, type FormEvent } from 'react'
import { ROLE_LABEL } from '../../shared/sla'
import type { RedmineSettingsInput, RedmineSettingsView, SlaRole, SlaSettings } from '../../shared/types'
import { useRm } from '../rmStore'
import { useStore } from '../store'

type Notice = { kind: 'ok' | 'err'; text: string } | null
const DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab']
const ROLE_OPTIONS = Object.entries(ROLE_LABEL) as [SlaRole, string][]
const ROLE_HINT: Record<SlaRole, string> = {
  assign: 'New → Assigned',
  dev: 'Assigned → In Progress, In Progress → Ready to test / Resolved (Bug Fix)',
  qa: 'Ready to test → Testing, Testing → Test-Passed/Failed',
  deploy: 'Test-Passed → Deployed (mengacu Tanggal & Jam Deploy)',
  support: 'Tahapan tracker Support, Deployed → Resolved/Closed'
}
const numOrNull = (v: string): number | null => (v.trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v))

const toList = (t: string) =>
  t
    .split(/[,\n]/)
    .map((x) => x.trim())
    .filter(Boolean)

export function RedmineSettingsPanel({ settings }: { settings: RedmineSettingsView }) {
  const { saveSettings, openSettings } = useRm()
  const showToast = useStore((s) => s.showToast)
  const [form, setForm] = useState<RedmineSettingsView>(settings)
  const [waiting, setWaiting] = useState(settings.waitingStatuses.join(', '))
  const [done, setDone] = useState(settings.doneStatuses.join(', '))
  const [holidays, setHolidays] = useState(settings.sla.holidays.join(', '))
  const [pauses, setPauses] = useState(settings.sla.pauseStatuses.join(', '))
  const [apiKey, setApiKey] = useState('')
  const [clearKey, setClearKey] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)

  const set = <K extends keyof RedmineSettingsView>(key: K, value: RedmineSettingsView[K]) => setForm((f) => ({ ...f, [key]: value }))
  const setSla = <K extends keyof SlaSettings>(key: K, value: SlaSettings[K]) => setForm((f) => ({ ...f, sla: { ...f.sla, [key]: value } }))
  const sla = form.sla

  const toInput = (): RedmineSettingsInput => {
    const { hasKey: _ignored, ...rest } = form
    void _ignored
    return {
      ...rest,
      waitingStatuses: toList(waiting),
      doneStatuses: toList(done),
      sla: { ...form.sla, holidays: toList(holidays), pauseStatuses: toList(pauses) },
      apiKey: clearKey ? null : apiKey.trim() !== '' ? apiKey.trim() : undefined
    }
  }

  const test = async () => {
    setBusy(true)
    setNotice(null)
    const r = await window.api.redmine.settings.test(toInput())
    setBusy(false)
    setNotice(r.ok ? { kind: 'ok', text: `Terhubung sebagai ${r.data.user} (${r.data.login}).` } : { kind: 'err', text: r.message })
  }

  const testNotify = async () => {
    const r = await window.api.redmine.testNotify()
    showToast(r.ok ? 'Notifikasi percobaan dikirim. Bila tidak muncul, periksa pengaturan notifikasi Windows (Fokus/Jangan ganggu).' : r.message)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setNotice(null)
    const err = await saveSettings(toInput())
    setBusy(false)
    if (err) return setNotice({ kind: 'err', text: err.message })
    openSettings(false)
  }

  const keyPlaceholder = settings.hasKey && !clearKey ? '•••••••• (tersimpan, kosongkan untuk tetap)' : ''
  const check = (key: keyof RedmineSettingsView, text: string) => (
    <label className="check">
      <input type="checkbox" checked={form[key] as boolean} onChange={(e) => set(key, e.target.checked as never)} />
      {text}
    </label>
  )

  return (
    <div className="settings-pane">
      <form className="settings-form" onSubmit={submit}>
        <h3>Task (Redmine)</h3>

        <label>
          URL Redmine
          <input value={form.baseUrl} onChange={(e) => set('baseUrl', e.target.value)} spellCheck={false} />
        </label>
        <label>
          API key pribadi
          <input
            type="password"
            value={apiKey}
            placeholder={keyPlaceholder}
            disabled={clearKey}
            onChange={(e) => setApiKey(e.target.value)}
            autoComplete="new-password"
            spellCheck={false}
          />
        </label>
        {settings.hasKey && (
          <label className="check">
            <input type="checkbox" checked={clearKey} onChange={(e) => setClearKey(e.target.checked)} />
            Hapus API key tersimpan
          </label>
        )}
        <p className="hint">
          Redmine → My account → <b>API access key</b> → Show (bukan Atom access key). Key disimpan terenkripsi (DPAPI Windows) dan hanya dipakai oleh proses
          utama; tidak pernah dikirim ke tampilan. Key berhak seperti akun Anda, jadi gunakan Reset di Redmine bila pernah terlihat orang lain.
        </p>

        <div className="row">
          <label>
            Cek task tiap (menit)
            <input type="number" min={1} max={60} value={form.pollMinutes} onChange={(e) => set('pollMinutes', Number(e.target.value))} />
          </label>
          <label>
            Pengingat deploy (menit sebelum jam)
            <input type="number" min={0} max={240} value={form.deployLeadMin} onChange={(e) => set('deployLeadMin', Number(e.target.value))} />
          </label>
        </div>

        <fieldset className="bulk">
          <legend>Notifikasi desktop</legend>
          {check('notifyEnabled', 'Aktifkan notifikasi')}
          {check('notifyAssigned', 'Task baru ditugaskan ke saya')}
          {check('notifyStatus', 'Perubahan status oleh orang lain (Test-Passed siap deploy, dikembalikan dari testing)')}
          {check('notifyComment', 'Komentar baru dari orang lain')}
          {check('notifyDue', 'Jatuh tempo hari ini dan lewat jatuh tempo')}
          {check('notifyDeploy', 'Jadwal deploy hari ini (Tanggal & Jam Deploy)')}
          {check('notifyTeamQueue', 'Task baru di antrean tim (grup) · bisa ramai')}
          <div className="actions">
            <button type="button" onClick={() => void testNotify()}>
              Tes notifikasi
            </button>
          </div>
        </fieldset>

        <fieldset className="bulk">
          <legend>Latar belakang</legend>
          {check('runInTray', 'Tombol tutup menyembunyikan ke tray (perlu agar notifikasi tetap muncul)')}
          {check('autoStart', 'Jalankan otomatis saat Windows dimulai (hanya versi terpasang/portable)')}
        </fieldset>

        <details>
          <summary>Aturan SLA (Pedoman SLA Tim Produksi V-TAX)</summary>
          <label className="check">
            <input type="checkbox" checked={sla.enabled} onChange={(e) => setSla('enabled', e.target.checked)} />
            Pantau SLA (kolom SLA, KPI Lewat SLA, dan linimasa di detail task)
          </label>
          <label className="check">
            <input type="checkbox" checked={sla.notify} disabled={!sla.enabled} onChange={(e) => setSla('notify', e.target.checked)} />
            Notifikasi saat tahapan task giliran saya hampir habis atau lewat batas
          </label>
          <label className="check">
            <input type="checkbox" checked={sla.queueOne} disabled={!sla.enabled} onChange={(e) => setSla('queueOne', e.target.checked)} />
            Kerjakan satu per satu (pemantauan pribadi, di luar pedoman): task menunggu tidak dihitung selama ada task lain saya yang
            In Progress dengan prioritas sama atau lebih tinggi (sebatas estimasinya), atau ada task menunggu yang lebih didahulukan
            (Immediate &gt; Urgent &gt; High &gt; Normal &gt; Low, lalu yang paling lama di-assign).
            Berlaku untuk Assigned → In Progress dan Test-Failed → In Progress
          </label>
          <fieldset className="bulk">
            <legend>Peran saya: hanya pelanggaran pada tahapan ini yang dihitung</legend>
            <div className="day-checks">
              {ROLE_OPTIONS.map(([role, label]) => (
                <label key={role} className="check" title={ROLE_HINT[role]}>
                  <input
                    type="checkbox"
                    checked={sla.myRoles.includes(role)}
                    onChange={(e) => setSla('myRoles', e.target.checked ? [...sla.myRoles, role] : sla.myRoles.filter((x) => x !== role))}
                  />
                  {label}
                </label>
              ))}
            </div>
            <p className="hint">
              Developer: Assigned → In Progress → Ready to test (dan Bug Fix sampai Resolved). Tester/QA: Ready to test → Testing → Test-Passed/Failed.
              Deployment: Test-Passed → Deployed. Support: tahapan tracker Support dan Deployed → Closed. Penugasan: New → Assigned. Tahapan tim lain tetap
              tampil di detail task, tetapi tidak dihitung di kartu, tag, maupun notifikasi.
            </p>
          </fieldset>
          <fieldset className="bulk">
            <legend>Hari kerja (centang Sabtu/Minggu untuk tim shift)</legend>
            <div className="day-checks">
              {DAYS.map((d, i) => (
                <label key={d} className="check">
                  <input
                    type="checkbox"
                    checked={sla.workDays.includes(i)}
                    onChange={(e) => setSla('workDays', e.target.checked ? [...sla.workDays, i].sort() : sla.workDays.filter((x) => x !== i))}
                  />
                  {d}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="row">
            <label>
              Jam kerja mulai
              <input type="time" value={sla.workStart} onChange={(e) => setSla('workStart', e.target.value)} />
            </label>
            <label>
              Jam kerja selesai
              <input type="time" value={sla.workEnd} onChange={(e) => setSla('workEnd', e.target.value)} />
            </label>
          </div>
          <div className="row">
            <label>
              Istirahat mulai
              <input type="time" value={sla.breakStart} onChange={(e) => setSla('breakStart', e.target.value)} />
            </label>
            <label>
              Istirahat selesai
              <input type="time" value={sla.breakEnd} onChange={(e) => setSla('breakEnd', e.target.value)} />
            </label>
          </div>
          <label>
            Hari libur (YYYY-MM-DD, pisahkan dengan koma)
            <textarea rows={2} value={holidays} onChange={(e) => setHolidays(e.target.value)} placeholder="2026-12-25, 2027-01-01" />
          </label>
          <label>
            Status jeda: hitungan berhenti sementara (pisahkan dengan koma)
            <textarea rows={2} value={pauses} onChange={(e) => setPauses(e.target.value)} />
          </label>
          <div className="row">
            <label>
              Peringatan "hampir habis" pada (% batas)
              <input type="number" min={10} max={100} value={sla.warnPercent} onChange={(e) => setSla('warnPercent', Number(e.target.value))} />
            </label>
            <label>
              Kapasitas Poin per hari kerja
              <input type="number" min={0.5} max={100} step="any" value={sla.pointsPerDay} onChange={(e) => setSla('pointsPerDay', Number(e.target.value))} />
            </label>
          </div>
          <div className="row">
            <label>
              Poin maks. Enhancement Minor
              <input type="number" min={0} step="any" value={sla.poinMinorMax ?? ''} onChange={(e) => setSla('poinMinorMax', numOrNull(e.target.value))} />
            </label>
            <label>
              Poin maks. Enhancement Medium
              <input type="number" min={0} step="any" value={sla.poinMediumMax ?? ''} onChange={(e) => setSla('poinMediumMax', numOrNull(e.target.value))} />
            </label>
          </div>
          <p className="hint">
            Batas per tahapan mengikuti pedoman. Batas In Progress → Ready to test (Enhancement) = Estimasi waktu developer, dan In Progress → Resolved
            (Support) = Estimasi Waktu Pengerjaan. Bila Estimasi waktu kosong, kategori diambil dari Poin (Minor 8 jam, Medium 24 jam, Major 40 jam); bila
            Estimasi pengerjaan Support kosong, dipakai 15 menit (Tarikan Data 1 jam).
          </p>
        </details>

        <details>
          <summary>Kelompok status</summary>
          <label>
            Menunggu pihak lain (pisahkan dengan koma)
            <textarea rows={2} value={waiting} onChange={(e) => setWaiting(e.target.value)} />
          </label>
          <label>
            Selesai di sisi saya
            <textarea rows={2} value={done} onChange={(e) => setDone(e.target.value)} />
          </label>
          <p className="hint">Status lain dianggap “giliran saya”. Task yang ditugaskan ke grup masuk “Antrean tim”.</p>
        </details>

        {notice && <div className={`notice ${notice.kind}`}>{notice.text}</div>}

        <div className="actions">
          <button type="button" onClick={test} disabled={busy}>
            Uji koneksi
          </button>
          <span className="spacer" />
          <button type="button" onClick={() => openSettings(false)} disabled={busy}>
            Batal
          </button>
          <button type="submit" className="primary" disabled={busy}>
            Simpan
          </button>
        </div>
      </form>
    </div>
  )
}
