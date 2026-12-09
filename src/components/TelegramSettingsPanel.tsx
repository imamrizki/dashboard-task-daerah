import { useEffect, useState, type FormEvent } from 'react'
import { TG_KINDS, type TelegramInput, type TelegramView, type TgKind } from '../../shared/telegram'
import { useStore } from '../store'

type Notice = { kind: 'ok' | 'err'; text: string } | null

const fmtTime = (iso: string) => new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

// Pengaturan notifikasi Telegram: bot pribadi (token dari @BotFather) mengirim pembaruan task ke chat pribadi pengguna.
export function TelegramSettingsPanel() {
  const openSettings = useStore((s) => s.openSettings)
  const showToast = useStore((s) => s.showToast)
  const [view, setView] = useState<TelegramView | null>(null)
  const [form, setForm] = useState<TelegramView | null>(null)
  const [token, setToken] = useState('')
  const [clearToken, setClearToken] = useState(false)
  const [bot, setBot] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)

  useEffect(() => {
    void window.api.telegram.get().then((r) => {
      if (!r.ok) return setNotice({ kind: 'err', text: r.message })
      setView(r.data)
      setForm(r.data)
      setBot(r.data.bot)
    })
  }, [])

  if (!form || !view) return <p className="muted">{notice?.text ?? 'Memuat pengaturan Telegram…'}</p>

  const toInput = (): TelegramInput => ({
    enabled: form.enabled,
    chatId: form.chatId.trim(),
    kinds: form.kinds,
    idleOnlyMin: form.idleOnlyMin,
    token: clearToken ? null : token.trim() !== '' ? token.trim() : undefined
  })

  const setKind = (k: TgKind, v: boolean) => setForm({ ...form, kinds: { ...form.kinds, [k]: v } })

  const detect = async () => {
    setBusy(true)
    setNotice(null)
    const r = await window.api.telegram.detectChat(toInput())
    setBusy(false)
    if (!r.ok) return setNotice({ kind: 'err', text: r.message })
    setForm({ ...form, chatId: r.data.chatId })
    setNotice({ kind: 'ok', text: `Chat ditemukan: ${r.data.name || 'tanpa nama'} (${r.data.chatId}). Lanjutkan dengan "Kirim pesan uji".` })
  }

  const test = async () => {
    setBusy(true)
    setNotice(null)
    const r = await window.api.telegram.test(toInput())
    setBusy(false)
    if (!r.ok) return setNotice({ kind: 'err', text: r.message })
    setBot(r.data.bot)
    setNotice({ kind: 'ok', text: `Pesan uji terkirim lewat ${r.data.bot || 'bot'}. Periksa Telegram Anda, lalu centang "Aktifkan" dan Simpan.` })
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setNotice(null)
    const r = await window.api.telegram.save(toInput())
    setBusy(false)
    if (!r.ok) return setNotice({ kind: 'err', text: r.message })
    showToast(r.data.enabled ? 'Notifikasi Telegram aktif' : 'Pengaturan Telegram disimpan')
    openSettings(false)
  }

  const hasToken = (view.hasToken && !clearToken) || token.trim() !== ''
  const placeholder = view.hasToken && !clearToken ? '•••••••• (tersimpan, kosongkan untuk tetap)' : '123456789:AAH…'

  return (
    <div className="settings-pane">
      <form className="settings-form" onSubmit={submit}>
        <h3>Notifikasi Telegram</h3>
        <p className="hint">
          Pembaruan task Redmine (jenis yang sama dengan notifikasi desktop) juga dikirim ke chat Telegram pribadi Anda lewat bot milik Anda sendiri. Pesan
          hanya terkirim selama aplikasi berjalan; aktifkan <b>Tetap berjalan di tray</b> di tab Task agar tetap jalan saat jendela ditutup.
        </p>

        <ol className="tg-steps">
          <li>
            Di Telegram, buka <b>@BotFather</b>, kirim <code>/newbot</code>, beri nama dan username bot (harus berakhiran <code>bot</code>), lalu salin
            <b> token</b> yang diberikan.
          </li>
          <li>Tempel token di bawah.</li>
          <li>Buka bot Anda di Telegram (tautan t.me dari BotFather) lalu tekan <b>Start</b>.</li>
          <li>
            Klik <b>Deteksi chat ID</b>, lalu <b>Kirim pesan uji</b>.
          </li>
          <li>
            Centang <b>Aktifkan</b> dan <b>Simpan</b>.
          </li>
        </ol>

        <label>
          Token bot
          <input
            type="password"
            value={token}
            placeholder={placeholder}
            disabled={clearToken}
            onChange={(e) => setToken(e.target.value)}
            autoComplete="new-password"
            spellCheck={false}
          />
        </label>
        {view.hasToken && (
          <label className="check">
            <input type="checkbox" checked={clearToken} onChange={(e) => setClearToken(e.target.checked)} />
            Hapus token tersimpan
          </label>
        )}
        <p className="hint">
          Token disimpan terenkripsi (DPAPI Windows) dan hanya dipakai proses utama. Siapa pun yang memegang token bisa mengendalikan bot; bila pernah
          terlihat orang lain, buat token baru lewat @BotFather (<code>/revoke</code>).
          {bot && (
            <>
              {' '}
              Bot: <b>{bot}</b>.
            </>
          )}
        </p>

        <label>
          Chat ID
          <span className="tg-chat">
            <input value={form.chatId} onChange={(e) => setForm({ ...form, chatId: e.target.value })} placeholder="mis. 123456789" inputMode="numeric" spellCheck={false} />
            <button type="button" onClick={() => void detect()} disabled={busy || !hasToken}>
              Deteksi chat ID
            </button>
          </span>
        </label>

        <fieldset className="bulk">
          <legend>Kirim ke Telegram</legend>
          {TG_KINDS.map(({ id, label }) => (
            <label key={id} className="check">
              <input type="checkbox" checked={form.kinds[id]} onChange={(e) => setKind(id, e.target.checked)} />
              {label}
            </label>
          ))}
        </fieldset>

        <label>
          Kirim hanya bila komputer tidak dipakai minimal (menit)
          <input
            type="number"
            min={0}
            max={240}
            value={form.idleOnlyMin}
            onChange={(e) => setForm({ ...form, idleOnlyMin: Math.max(0, Math.min(240, Math.trunc(Number(e.target.value) || 0))) })}
          />
        </label>
        <p className="hint">0 = selalu kirim. Mis. 10: saat Anda sedang di depan komputer hanya muncul notifikasi desktop, Telegram dipakai saat Anda menjauh.</p>

        <label className="check">
          <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
          <b>Aktifkan notifikasi Telegram</b>
        </label>

        {(view.lastSentAt || view.lastError) && (
          <p className="hint">
            {view.lastSentAt && <>Terakhir terkirim: {fmtTime(view.lastSentAt)}. </>}
            {view.lastError && <span className="tg-err">Galat terakhir: {view.lastError}</span>}
          </p>
        )}

        {notice && <div className={`notice ${notice.kind}`}>{notice.text}</div>}

        <div className="actions">
          <button type="button" onClick={() => void test()} disabled={busy || !hasToken || !form.chatId.trim()}>
            Kirim pesan uji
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
