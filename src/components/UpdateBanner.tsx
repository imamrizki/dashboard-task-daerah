// Banner pembaruan aplikasi di atas halaman: sedang diunduh, siap dipasang, atau (Portable) tersedia untuk diunduh.
// Sesudah aplikasi diperbarui, sekali tampil banner "Diperbarui ke versi X" dengan tautan catatan rilis.
import { Download, FileText, RotateCw, Sparkles, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { changelogUrl } from '../../shared/types'
import { useStore } from '../store'
import { useUpdate } from '../updateStore'

const SEEN_KEY = 'dashboard-daerah:seen-version'

function NotesButton({ version }: { version: string }) {
  const openLink = useStore((s) => s.openLink)
  return (
    <button onClick={() => void openLink(changelogUrl(version))} title={changelogUrl(version)}>
      <FileText /> Lihat perubahan
    </button>
  )
}

export function UpdateBanner() {
  const { state, dismissed } = useUpdate()
  const { install, downloadPortable, dismiss } = useUpdate.getState()
  // Versi terakhir yang pernah dibuka di perangkat ini; instalasi pertama tidak menampilkan banner "diperbarui".
  const [seen, setSeen] = useState(() => localStorage.getItem(SEEN_KEY))
  const current = state && state.status !== 'disabled' ? state.current : null
  useEffect(() => {
    if (current && localStorage.getItem(SEEN_KEY) === null) localStorage.setItem(SEEN_KEY, current)
  }, [current])
  if (!state) return null
  if (state.status !== 'disabled' && seen !== null && seen !== state.current && !(state.latest && state.latest !== state.current)) {
    const close = () => {
      localStorage.setItem(SEEN_KEY, state.current)
      setSeen(state.current)
    }
    return (
      <div className="update-banner ok" role="status">
        <Sparkles />
        <span>
          <b>Diperbarui ke versi {state.current}.</b> Lihat apa saja yang berubah di catatan rilis.
        </span>
        <NotesButton version={state.current} />
        <button className="icon-btn" onClick={close} title="Tutup" aria-label="Tutup">
          <X />
        </button>
      </div>
    )
  }
  if (!state.latest || dismissed === state.latest) return null

  if (state.status === 'downloaded')
    return (
      <div className="update-banner ok" role="status">
        <RotateCw />
        <span>
          <b>Versi {state.latest} siap dipasang.</b> Aplikasi ditutup sebentar lalu dibuka lagi; data dan pengaturan tetap aman.
        </span>
        <NotesButton version={state.latest} />
        <button className="primary" onClick={() => void install()}>
          Mulai ulang &amp; perbarui
        </button>
        <button className="icon-btn" onClick={dismiss} title="Nanti saja" aria-label="Nanti saja">
          <X />
        </button>
      </div>
    )

  if (state.status === 'downloading')
    return (
      <div className="update-banner" role="status">
        <Download />
        <span>
          Mengunduh versi {state.latest}… {state.percent ?? 0}%
        </span>
        <span className="update-progress" aria-hidden="true">
          <span style={{ width: `${state.percent ?? 0}%` }} />
        </span>
        <NotesButton version={state.latest} />
      </div>
    )

  if (state.status === 'available' && state.portable)
    return (
      <div className="update-banner" role="status">
        <Download />
        <span>
          <b>Versi {state.latest} tersedia.</b> Versi Portable tidak bisa memperbarui sendiri: unduh berkas terbaru lalu ganti berkas lama.
        </span>
        <NotesButton version={state.latest} />
        <button className="primary" onClick={() => void downloadPortable()}>
          Unduh versi Portable
        </button>
        <button className="icon-btn" onClick={dismiss} title="Nanti saja" aria-label="Nanti saja">
          <X />
        </button>
      </div>
    )

  if (state.status === 'error' && state.latest !== state.current)
    return (
      <div className="update-banner err" role="alert">
        <span>
          Pembaruan ke versi {state.latest} gagal: {state.error}
        </span>
        <button className="icon-btn" onClick={dismiss} title="Tutup" aria-label="Tutup">
          <X />
        </button>
      </div>
    )

  return null
}
