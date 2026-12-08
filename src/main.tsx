import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { FmWindow, fmTargetFromHash } from './components/FmWindow'
import { applyTheme, useStore } from './store'
import './styles.css'

applyTheme(useStore.getState().theme)

// Jendela file manager memakai halaman yang sama, dibedakan lewat hash #fm=...
const fm = fmTargetFromHash(window.location.hash)

createRoot(document.getElementById('root')!).render(<StrictMode>{fm ? <FmWindow target={fm} /> : <App />}</StrictMode>)
