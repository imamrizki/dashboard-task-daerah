import { KeyRound } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useStore } from '../store'

// Form buka/buat vault. Dipakai di dialog kecil (saat File/Terminal butuh vault terbuka) dan di tab Vault SSH pada modal Pengaturan.
export function UnlockForm({ onCancel }: { onCancel?: () => void }) {
  const exists = useStore((s) => s.vault?.exists ?? true)
  const { unlockVault } = useStore.getState()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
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
      <h3 className="with-icon">
        <KeyRound /> {exists ? 'Buka vault' : 'Buat vault baru'}
      </h3>
      <p className="hint">
        {exists
          ? 'Masukkan master password untuk membuka kredensial SSH.'
          : 'Vault menyimpan kredensial SSH terenkripsi (scrypt + AES-256-GCM). Master password minimal 8 karakter dan tidak bisa dipulihkan jika lupa.'}
      </p>
      <label>
        Master password
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus autoComplete="off" />
      </label>
      {!exists && (
        <label>
          Ulangi master password
          <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
        </label>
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
      <div className="modal">
        <UnlockForm onCancel={closeVaultDialogs} />
      </div>
    </div>
  )
}
