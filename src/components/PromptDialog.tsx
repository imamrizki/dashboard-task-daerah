import { useState, type FormEvent } from 'react'
import { useStore } from '../store'

// Dialog input teks bergaya promise (pengganti window.prompt yang tidak ada di Electron).
export function PromptDialog() {
  const prompt = useStore((s) => s.prompt)
  const resolvePrompt = useStore((s) => s.resolvePrompt)
  if (!prompt) return null
  return <PromptBody key={prompt.message + prompt.value} message={prompt.message} initial={prompt.value} okText={prompt.okText} done={resolvePrompt} />
}

function PromptBody({ message, initial, okText, done }: { message: string; initial: string; okText: string; done: (v: string | null) => void }) {
  const [value, setValue] = useState(initial)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    done(value)
  }
  return (
    <div className="overlay top" role="dialog" aria-modal="true" aria-label={message}>
      <form className="modal small" onSubmit={submit} onKeyDown={(e) => e.key === 'Escape' && done(null)}>
        <h2>{message}</h2>
        <input value={value} onChange={(e) => setValue(e.target.value)} autoFocus onFocus={(e) => e.target.select()} spellCheck={false} aria-label={message} />
        <div className="actions">
          <span className="spacer" />
          <button type="button" onClick={() => done(null)}>
            Batal
          </button>
          <button type="submit" className="primary">
            {okText}
          </button>
        </div>
      </form>
    </div>
  )
}
