// Panel antrean transfer di bawah file manager, mirip panel Queue WinSCP: unggah, unduh, buka untuk edit,
// dan unggah balik saat berkas edit disimpan, masing-masing dengan ukuran, waktu, kecepatan, dan progres.
import { ChevronDown, ChevronRight, Download, Save, SquarePen, Upload, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { SftpTransfer, SftpTransferOp } from '../../shared/types'
import { fmtSize } from '../lib/paths'

const POLL_MS = 500

const OPS: Record<SftpTransferOp, { label: string; Icon: LucideIcon; hint: string }> = {
  upload: { label: 'Unggah', Icon: Upload, hint: 'Unggah berkas lokal ke server' },
  download: { label: 'Unduh', Icon: Download, hint: 'Unduh berkas dari server' },
  edit: { label: 'Buka edit', Icon: SquarePen, hint: 'Unduh berkas ke folder temp untuk dibuka di VS Code' },
  save: { label: 'Simpan', Icon: Save, hint: 'Hasil edit di VS Code diunggah balik ke server' }
}

const fmtDuration = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

export function TransferQueue({ sid, onSaved }: { sid: string; onSaved?: () => void }) {
  const [items, setItems] = useState<SftpTransfer[]>([])
  const [open, setOpen] = useState(true)
  const [, tick] = useState(0)

  useEffect(() => {
    if (!sid) return
    let alive = true
    // Id "simpan" terbesar yang sudah selesai; null = belum pernah polling (yang selesai sebelum panel dibuka diabaikan).
    let lastSave: number | null = null
    const poll = async () => {
      const r = await window.api.sftp.transfers(sid)
      if (!alive || !r.ok) return
      setItems(r.data)
      tick((n) => n + 1)
      // Muat ulang daftar berkas ketika ada unggah balik (simpan) yang baru selesai, agar ukuran/waktu ubah terbarui.
      const saved = Math.max(0, ...r.data.filter((t) => t.op === 'save' && t.status === 'done').map((t) => t.id))
      if (lastSave !== null && saved > lastSave) onSaved?.()
      lastSave = saved
    }
    void poll()
    const t = setInterval(() => void poll(), POLL_MS)
    return () => {
      alive = false
      clearInterval(t)
    }
    // onSaved sengaja tidak jadi dependensi: polling tidak perlu dimulai ulang tiap render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sid])

  const clear = async () => {
    const r = await window.api.sftp.clearTransfers(sid)
    if (r.ok) setItems((xs) => xs.filter((t) => t.status === 'running'))
  }

  return <QueueView items={items} open={open} onToggle={() => setOpen((v) => !v)} onClear={() => void clear()} />
}

// Tampilan saja (tanpa IPC), dipisah agar mudah diuji/dipratinjau.
export function QueueView({
  items,
  open,
  onToggle,
  onClear,
  now = Date.now()
}: {
  items: SftpTransfer[]
  open: boolean
  onToggle: () => void
  onClear: () => void
  now?: number
}) {
  if (items.length === 0) return null
  const running = items.filter((t) => t.status === 'running').length
  const finished = items.length - running

  return (
    <section className="fm-queue" aria-label="Antrean transfer">
      <div className="fm-queue-head">
        <button className="link-btn with-icon" onClick={onToggle} aria-expanded={open}>
          {open ? <ChevronDown /> : <ChevronRight />}
          <b>Antrean</b>
          <span className="muted small">
            {running ? `${running} berjalan` : 'tidak ada yang berjalan'}
            {finished ? `, ${finished} selesai` : ''}
          </span>
        </button>
        <span className="spacer" />
        <button onClick={onClear} disabled={finished === 0} title="Hapus baris yang sudah selesai atau gagal">
          Bersihkan selesai
        </button>
      </div>
      {open && (
        <div className="fm-queue-body">
          <table>
            <thead>
              <tr>
                <th>Operasi</th>
                <th>Berkas</th>
                <th>Tujuan</th>
                <th className="num">Ditransfer</th>
                <th className="num">Waktu</th>
                <th className="num">Kecepatan</th>
                <th>Progres</th>
              </tr>
            </thead>
            <tbody>
              {[...items].reverse().map((t) => {
                const { label, Icon, hint } = OPS[t.op]
                const elapsed = (t.endedAt ?? now) - t.startedAt
                const pct = t.size > 0 ? Math.min(100, Math.floor((t.transferred / t.size) * 100)) : t.status === 'done' ? 100 : 0
                const speed = elapsed > 300 ? Math.round(t.transferred / (elapsed / 1000)) : 0
                const waiting = t.status === 'running' && t.transferred === 0 && t.size > 0
                return (
                  <tr key={t.id} className={`q-${t.status}`}>
                    <td title={hint}>
                      <span className="with-icon">
                        <Icon /> {label}
                      </span>
                    </td>
                    <td className="q-path" title={t.source}>
                      {t.name}
                    </td>
                    <td className="q-path muted" title={t.dest}>
                      {t.dest}
                    </td>
                    <td className="num muted">{fmtSize(t.transferred)}</td>
                    <td className="num muted">{fmtDuration(elapsed)}</td>
                    <td className="num muted">{t.status === 'running' && speed ? `${fmtSize(speed)}/s` : ''}</td>
                    <td className="q-progress">
                      {t.status === 'error' ? (
                        <span className="q-err" title={t.error}>
                          Gagal: {t.error}
                        </span>
                      ) : t.status === 'done' ? (
                        <span className="q-ok">Selesai</span>
                      ) : (
                        <span className="q-bar" title={waiting ? 'Menunggu giliran' : `${pct}%`}>
                          <span style={{ width: `${pct}%` }} />
                          <i>{waiting ? 'Menunggu' : `${pct}%`}</i>
                        </span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
