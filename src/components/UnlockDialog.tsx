import { Eye, EyeOff, KeyRound, TriangleAlert } from 'lucide-react'
import { useState, type FormEvent, type KeyboardEvent } from 'react'
import { useStore } from '../store'

// Form buka/buat vault. Dipakai di dialog kecil (saat File/Terminal butuh vault terbuka) dan di tab Vault SSH pada modal Pengaturan.
export function UnlockForm({ onCancel }: { onCancel?: () => void }) {
  const exists = useStore((s) => s.vault?.exists ?? true)
  const reason = useStore((s) => s.unlockReason)
  const { unlockVault } = useStore.getState()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [show, setShow] = useState(false)
  const [caps, setCaps] = useState(false)
  const onKey = (e: KeyboardEvent) => setCaps(e.getModifierState('CapsLock'))
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!exists && password !== confirm) return setError('Konfirmasi password tidak sama.')
    setBusy(true)
    const err = await unlockVault(password)
    setBusy(false)
    if (err) setError(err.message)
  }

  return (
    <form className="unlock-form" onSubmit={submit}>
      <div className="unlock-head">
        <span className="unlock-icon" aria-hidden="true">
          <KeyRound />
        </span>
        <div>
          <h3>{exists ? 'Buka vault' : 'Buat vault baru'}</h3>
          <p className="hint">
            {exists
              ? (reason ?? 'Masukkan master password untuk membuka kredensial SSH.')
              : 'Vault menyimpan kredensial SSH terenkripsi (scrypt + AES-256-GCM). Master password minimal 8 karakter dan tidak bisa dipulihkan jika lupa.'}
          </p>
        </div>
      </div>
      <label>
        Master password
        <span className="pw-field">
          <input type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} onKeyUp={onKey} onKeyDown={onKey} autoFocus autoComplete="off" />
          <button type="button" className="icon-btn" onClick={() => setShow(!show)} aria-label={show ? 'Sembunyikan password' : 'Tampilkan password'} title={show ? 'Sembunyikan' : 'Tampilkan'}>
            {show ? <EyeOff /> : <Eye />}
          </button>
        </span>
      </label>
      {!exists && (
        <label>
          Ulangi master password
          <input type={show ? 'text' : 'password'} value={confirm} onChange={(e) => setConfirm(e.target.value)} onKeyUp={onKey} onKeyDown={onKey} autoComplete="off" />
        </label>
      )}
      {caps && (
        <p className="caps-warn with-icon">
          <TriangleAlert /> Caps Lock aktif
        </p>
      )}
      {error && <div className="notice err">{error}</div>}
      <div className="actions">
        <span className="spacer" />
        {onCancel && (
          <button type="button" onClick={onCancel} disabled={busy}>
            Batal
          </button>
        )}
        <button type="submit" className="primary" disabled={busy || password === ''}>
          {exists ? 'Buka' : 'Buat vault'}
        </button>
      </div>
    </form>
  )
}

export function UnlockDialog() {
  const exists = useStore((s) => s.vault?.exists ?? true)
  const closeVaultDialogs = useStore((s) => s.closeVaultDialogs)
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={exists ? 'Buka vault' : 'Buat vault'}>
      <div className="modal small">
        <UnlockForm onCancel={closeVaultDialogs} />
      </div>
    </div>
  )
}
