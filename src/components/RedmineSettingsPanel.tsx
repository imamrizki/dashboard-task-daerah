import { useState, type FormEvent } from 'react'
import type { RedmineSettingsInput, RedmineSettingsView } from '../../shared/types'
import { useRm } from '../rmStore'
import { useStore } from '../store'

type Notice = { kind: 'ok' | 'err'; text: string } | null

const toList = (t: string) => t.split(/[,\n]/).map((x) => x.trim()).filter(Boolean)

export function RedmineSettingsPanel({ settings }: { settings: RedmineSettingsView }) {
  const { saveSettings, openSettings } = useRm()
  const showToast = useStore((s) => s.showToast)
  const [form, setForm] = useState<RedmineSettingsView>(settings)
  const [waiting, setWaiting] = useState(settings.waitingStatuses.join(', '))
  const [done, setDone] = useState(settings.doneStatuses.join(', '))
  const [apiKey, setApiKey] = useState('')
  const [clearKey, setClearKey] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)

  const set = <K extends keyof RedmineSettingsView>(key: K, value: RedmineSettingsView[K]) => setForm((f) => ({ ...f, [key]: value }))

  const toInput = (): RedmineSettingsInput => {
    const { hasKey: _ignored, ...rest } = form
    void _ignored
    return {
      ...rest,
      waitingStatuses: toList(waiting),
      doneStatuses: toList(done),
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
          <input type="password" value={apiKey} placeholder={keyPlaceholder} disabled={clearKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="new-password" spellCheck={false} />
        </label>
        {settings.hasKey && (
          <label className="check">
            <input type="checkbox" checked={clearKey} onChange={(e) => setClearKey(e.target.checked)} />
            Hapus API key tersimpan
          </label>
        )}
        <p className="hint">
          Redmine → My account → <b>API access key</b> → Show (bukan Atom access key). Key disimpan terenkripsi (DPAPI Windows) dan hanya dipakai oleh
          proses utama; tidak pernah dikirim ke tampilan. Key berhak seperti akun Anda, jadi gunakan Reset di Redmine bila pernah terlihat orang lain.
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
