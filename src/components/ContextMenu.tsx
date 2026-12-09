// Menu klik kanan sederhana: muncul di posisi kursor (digeser agar tidak keluar jendela), tertutup saat klik di luar,
// Esc, gulir, atau jendela kehilangan fokus. Panah atas/bawah berpindah item.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

export type MenuItem =
  | {
      label: string
      icon?: ReactNode
      hint?: string
      disabled?: boolean
      danger?: boolean
      run: () => void
    }
  | 'sep'

export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const left = Math.max(4, Math.min(x, window.innerWidth - r.width - 4))
    const top = y + r.height > window.innerHeight - 4 ? Math.max(4, y - r.height) : y
    setPos({ left, top })
    el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }, [x, y])

  useEffect(() => {
    const outside = (e: Event) => {
      if (!(e.target instanceof Node && ref.current?.contains(e.target))) onClose()
    }
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('mousedown', outside, true)
    document.addEventListener('contextmenu', outside, true)
    document.addEventListener('wheel', outside, true)
    document.addEventListener('keydown', esc, true)
    window.addEventListener('blur', onClose)
    window.addEventListener('resize', onClose)
    return () => {
      document.removeEventListener('mousedown', outside, true)
      document.removeEventListener('contextmenu', outside, true)
      document.removeEventListener('wheel', outside, true)
      document.removeEventListener('keydown', esc, true)
      window.removeEventListener('blur', onClose)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose])

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const btns = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
    if (btns.length === 0) return
    const i = btns.indexOf(document.activeElement as HTMLButtonElement)
    const next = e.key === 'ArrowDown' ? (i + 1) % btns.length : (i - 1 + btns.length) % btns.length
    btns[next]!.focus()
  }

  return (
    <div ref={ref} className="ctx-menu" role="menu" style={pos} onKeyDown={onKey} onContextMenu={(e) => e.preventDefault()}>
      {items.map((it, i) =>
        it === 'sep' ? (
          <hr key={`sep${i}`} />
        ) : (
          <button
            key={it.label}
            type="button"
            role="menuitem"
            className={it.danger ? 'danger' : undefined}
            disabled={it.disabled}
            onClick={() => {
              onClose()
              it.run()
            }}
          >
            <span className="ctx-ico">{it.icon}</span>
            <span className="ctx-label">{it.label}</span>
            {it.hint && <span className="ctx-hint">{it.hint}</span>}
          </button>
        )
      )}
    </div>
  )
}
