// Banner pembaruan aplikasi di atas halaman: sedang diunduh, siap dipasang, atau (Portable) tersedia untuk diunduh.
import { Download, RotateCw, X } from 'lucide-react'
import { useUpdate } from '../updateStore'

export function UpdateBanner() {
  const { state, dismissed } = useUpdate()
  const { install, downloadPortable, dismiss } = useUpdate.getState()
  if (!state?.latest || dismissed === state.latest) return null

  if (state.status === 'downloaded')
    return (
      <div className="update-banner ok" role="status">
        <RotateCw />
        <span>
          <b>Versi {state.latest} siap dipasang.</b> Aplikasi ditutup sebentar lalu dibuka lagi; data dan pengaturan tetap aman.
        </span>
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
      </div>
    )

  if (state.status === 'available' && state.portable)
    return (
      <div className="update-banner" role="status">
        <Download />
        <span>
          <b>Versi {state.latest} tersedia.</b> Versi Portable tidak bisa memperbarui sendiri: unduh berkas terbaru lalu ganti berkas lama.
        </span>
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
