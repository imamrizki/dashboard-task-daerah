import { Copy } from 'lucide-react'
import { useStore } from '../store'

export function CopyButton({ text, message, title }: { text: string; message: string; title: string }) {
  const copy = useStore((s) => s.copy)
  return (
    <button type="button" className="icon-btn" title={title} aria-label={title} onClick={() => void copy(text, message)}>
      <Copy />
    </button>
  )
}
