// Nomor task dengan ikon "salin tautan" (URL task di Redmine) di sebelahnya.
// Ikon berupa span role="button" karena nomor task sering berada di dalam <button> (item daftar); klik ikon tidak membuka task.
import { Link2 } from 'lucide-react'
import type { KeyboardEvent, MouseEvent } from 'react'
import { useRm } from '../rmStore'
import { useStore } from '../store'

export const taskUrl = (baseUrl: string, id: number) => `${baseUrl.replace(/\/+$/, '')}/issues/${id}`

export function CopyTaskLink({ id }: { id: number }) {
  const baseUrl = useRm((s) => s.settings?.baseUrl)
  const copy = useStore((s) => s.copy)
  if (!baseUrl) return null
  const url = taskUrl(baseUrl, id)
  const run = (e: MouseEvent | KeyboardEvent) => {
    e.preventDefault()
    e.stopPropagation()
    void copy(url, `Tautan task #${id} disalin`)
  }
  return (
    <span
      role="button"
      tabIndex={0}
      className="copy-link"
      title={`Salin tautan task #${id}`}
      aria-label={`Salin tautan task #${id}`}
      onClick={run}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') run(e)
        else e.stopPropagation()
      }}
    >
      <Link2 />
    </span>
  )
}

// hash: tampilkan "#" di depan nomor (tabel task memakai angka saja).
// Nomor bisa diklik untuk membuka modal task dari menu mana pun (span role="link" karena sering berada di dalam <button>);
// link={false} untuk nomor task yang modalnya sedang terbuka.
export function TaskNo({ id, hash = true, className = '', link = true }: { id: number; hash?: boolean; className?: string; link?: boolean }) {
  const label = `${hash ? '#' : ''}${id}`
  const open = (e: MouseEvent | KeyboardEvent) => {
    e.preventDefault()
    e.stopPropagation()
    useRm.getState().openTask(id)
  }
  return (
    <span className={`task-no ${className}`.trim()}>
      {link ? (
        <span
          role="link"
          tabIndex={0}
          className="task-no-link"
          title={`Buka task #${id}`}
          onClick={open}
          onKeyDown={(e) => {
            if (e.key === 'Enter') open(e)
          }}
        >
          {label}
        </span>
      ) : (
        label
      )}
      <CopyTaskLink id={id} />
    </span>
  )
}
