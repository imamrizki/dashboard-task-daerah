import { KeyRound, ListChecks, Send, Server, Settings, X, type LucideIcon } from 'lucide-react'
import type { KeyboardEvent } from 'react'
import { useRm } from '../rmStore'
import { useStore, type SettingsTab } from '../store'
import { RedmineSettingsPanel } from './RedmineSettingsPanel'
import { ServerSettingsPanel } from './ServerSettingsPanel'
import { TelegramSettingsPanel } from './TelegramSettingsPanel'
import { UnlockForm } from './UnlockDialog'
import { VaultManager } from './VaultManager'

const TABS: { id: SettingsTab; label: string; hint: string; Icon: LucideIcon }[] = [
  { id: 'server', label: 'Server', hint: 'Sumber data & sinkron', Icon: Server },
  { id: 'task', label: 'Task', hint: 'Redmine & notifikasi', Icon: ListChecks },
  { id: 'telegram', label: 'Telegram', hint: 'Notifikasi ke chat pribadi', Icon: Send },
  { id: 'vault', label: 'Vault SSH', hint: 'Kredensial server', Icon: KeyRound }
]

// Satu modal untuk semua pengaturan, dipisah navigasi di dalamnya. Panel Server dan Task tetap terpasang (hanya disembunyikan)
// agar isian yang belum disimpan tidak hilang saat berpindah tab; panel Vault hanya dirender saat aktif.
export function SettingsModal() {
  const open = useStore((s) => s.settingsOpen)
  const tab = useStore((s) => s.settingsTab)
  const settings = useStore((s) => s.settings)
  const vault = useStore((s) => s.vault)
  const rmSettings = useRm((s) => s.settings)
  const openSettings = useStore((s) => s.openSettings)

  if (!open || !settings) return null

  const close = () => openSettings(false)

  // Panah atas/bawah memindahkan tab (pola WAI-ARIA untuk tablist vertikal).
  const onNavKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const i = TABS.findIndex((t) => t.id === tab)
    const next = TABS[(i + (e.key === 'ArrowDown' ? 1 : TABS.length - 1)) % TABS.length]
    openSettings(true, next.id)
    document.getElementById(`settings-tab-${next.id}`)?.focus()
  }

  return (
    <div className="overlay task-overlay" role="dialog" aria-modal="true" aria-label="Pengaturan" onKeyDown={(e) => e.key === 'Escape' && close()}>
      <div className="modal settings">
        <header className="settings-head">
          <h2 className="with-icon">
            <Settings /> Pengaturan
          </h2>
          <span className="spacer" />
          <button type="button" className="icon-btn" onClick={close} title="Tutup" aria-label="Tutup pengaturan">
            <X />
          </button>
        </header>

        <div className="settings-body">
          <nav className="settings-nav" role="tablist" aria-orientation="vertical" aria-label="Bagian pengaturan" onKeyDown={onNavKey}>
            {TABS.map(({ id, label, hint, Icon }) => (
              <button
                key={id}
                id={`settings-tab-${id}`}
                role="tab"
                aria-selected={tab === id}
                aria-controls={`settings-panel-${id}`}
                tabIndex={tab === id ? 0 : -1}
                className={tab === id ? 'active' : ''}
                onClick={() => openSettings(true, id)}
              >
                <Icon />
                <span>
                  <b>{label}</b>
                  <small>{hint}</small>
                </span>
              </button>
            ))}
          </nav>

          <div className="settings-content">
            <section id="settings-panel-server" role="tabpanel" aria-labelledby="settings-tab-server" hidden={tab !== 'server'}>
              <ServerSettingsPanel settings={settings} />
            </section>

            <section id="settings-panel-task" role="tabpanel" aria-labelledby="settings-tab-task" hidden={tab !== 'task'}>
              {rmSettings ? <RedmineSettingsPanel settings={rmSettings} /> : <p className="muted">Memuat pengaturan Redmine…</p>}
            </section>

            {tab === 'telegram' && (
              <section id="settings-panel-telegram" role="tabpanel" aria-labelledby="settings-tab-telegram">
                <TelegramSettingsPanel />
              </section>
            )}

            {tab === 'vault' && (
              <section id="settings-panel-vault" className="vault-section" role="tabpanel" aria-labelledby="settings-tab-vault">
                {vault?.unlocked ? <VaultManager /> : <UnlockForm />}
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
