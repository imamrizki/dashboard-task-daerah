import { CircleCheck, CircleX, Eye, EyeOff, KeyRound, Loader, Lock, LockOpen, PlugZap, Trash2, TriangleAlert, Upload } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { VaultReveal } from '../../shared/types'
import { buildHostRows, filterRows, isReadyEntry, type HostRow, type RowFilter } from '../lib/hosts'
import { parseCredentialCsv } from '../lib/vaultCsv'
import { useStore, type Verified } from '../store'

type Notice = { kind: 'ok' | 'err'; text: string } | null

const REVEAL_MS = 10_000

function StatusCell({ v, onForget }: { v: Verified | undefined; onForget: () => void }) {
  if (!v) return <span className="muted">—</span>
  switch (v.status) {
    case 'testing':
      return (
        <span className="muted with-icon">
          <Loader className="spin" /> menguji…
        </span>
      )
    case 'ok':
      return (
        <span className="st-ok with-icon">
          <CircleCheck /> Berhasil{v.ms !== undefined ? ` (${v.ms} ms)` : ''}
        </span>
      )
    case 'auth':
      return (
        <span className="st-bad with-icon" title={v.message}>
          <CircleX /> Login gagal
        </span>
      )
    case 'unreachable':
      return (
        <span className="st-warn with-icon" title={v.message}>
          <TriangleAlert /> Tidak terjangkau
        </span>
      )
    case 'hostkey':
      return (
        <span className="st-warn with-icon" title={v.message}>
          <TriangleAlert /> Host key berubah{' '}
          <button className="link-btn" onClick={onForget}>
            lupakan
          </button>
        </span>
      )
    case 'nocred':
      return <span className="muted">Belum ada kredensial</span>
    default:
      return (
        <span className="st-warn with-icon" title={v.message}>
          <TriangleAlert /> {v.message ?? 'Galat'}
        </span>
      )
  }
}

export function VaultManager() {
  const entries = useStore((s) => s.entries)
  const verified = useStore((s) => s.verified)
  const testing = useStore((s) => s.testing)
  const dataset = useStore((s) => s.dataset)
  const { runTests, cancelTests, bulkSet, importEntries, removeEntries, lockVault, showToast } = useStore.getState()

  const items = useMemo(() => dataset?.items ?? [], [dataset])
  const rows = useMemo(() => buildHostRows(items, entries), [items, entries])
  const servers = useMemo(() => [...new Set(items.map((i) => i.server).filter(Boolean))].sort(), [items])
  const products = useMemo(() => [...new Set(items.map((i) => i.produk))].sort(), [items])

  const [flt, setFlt] = useState<RowFilter>({ query: '', server: 'ALL', product: 'ALL', status: 'ALL' })
  const shown = useMemo(() => filterRows(rows, flt), [rows, flt])
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [form, setForm] = useState({ username: '', password: '', privateKeyPath: '', passphrase: '' })
  const [notice, setNotice] = useState<Notice>(null)
  const [revealed, setRevealed] = useState<Record<string, VaultReveal>>({})
  const timers = useRef<number[]>([])
  const fileRef = useRef<HTMLInputElement>(null)
  const [pw, setPw] = useState({ old: '', next: '', again: '' })

  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  const allShownSelected = shown.length > 0 && shown.every((r) => sel.has(r.id))
  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const toggleAll = () => setSel(allShownSelected ? new Set() : new Set(shown.map((r) => r.id)))

  const apply = async () => {
    setNotice(null)
    if (sel.size === 0) return setNotice({ kind: 'err', text: 'Pilih minimal satu server.' })
    if (!form.username && !form.password && !form.privateKeyPath && !form.passphrase) {
      return setNotice({ kind: 'err', text: 'Isi minimal satu kolom (kolom kosong tidak mengubah nilai lama).' })
    }
    const err = await bulkSet([...sel], form)
    if (err) return setNotice({ kind: 'err', text: err.message })
    setForm((f) => ({ ...f, password: '', passphrase: '' }))
    setNotice({ kind: 'ok', text: `Kredensial diterapkan ke ${sel.size} server.` })
  }

  const targetRows = (): HostRow[] => (sel.size > 0 ? rows.filter((r) => sel.has(r.id)) : shown)

  const startTest = () => {
    setNotice(null)
    const ids = targetRows().filter((r) => isReadyEntry(r.entry)).map((r) => r.id)
    if (ids.length === 0) return setNotice({ kind: 'err', text: 'Tidak ada server dengan kredensial lengkap untuk diuji.' })
    const ok = window.confirm(
      `Uji login ke ${ids.length} server?\n\nSatu percobaan per server. Password yang salah tercatat sebagai login gagal di server, jadi hindari mengulang pada kredensial yang sudah diketahui salah.`
    )
    if (ok) void runTests(ids)
  }

  const remove = async () => {
    const ids = [...sel].filter((id) => entries[id])
    if (ids.length === 0) return setNotice({ kind: 'err', text: 'Tidak ada kredensial tersimpan pada pilihan ini.' })
    if (!window.confirm(`Hapus kredensial ${ids.length} server dari vault? Tindakan ini tidak bisa dibatalkan.`)) return
    await removeEntries(ids)
    setSel(new Set())
    setNotice({ kind: 'ok', text: `${ids.length} kredensial dihapus.` })
  }

  const reveal = async (id: string) => {
    if (revealed[id]) return setRevealed(({ [id]: _drop, ...rest }) => (void _drop, rest))
    const r = await window.api.vault.reveal(id)
    if (!r.ok) return showToast(r.message)
    setRevealed((s) => ({ ...s, [id]: r.data }))
    timers.current.push(
      window.setTimeout(
        () =>
          setRevealed(({ [id]: _drop, ...rest }) => (void _drop, rest)),
        REVEAL_MS
      )
    )
  }

  const forget = async (id: string) => {
    if (!window.confirm(`Lupakan host key ${id}? Lakukan hanya jika server memang diganti/diinstal ulang.`)) return
    const r = await window.api.vault.forgetHostKey(id)
    showToast(r.ok ? 'Host key dilupakan. Uji ulang untuk mencatat yang baru.' : r.message)
  }

  const importCsv = async (file: File | undefined) => {
    if (!file) return
    setNotice(null)
    if (file.size > 2 * 1024 * 1024) return setNotice({ kind: 'err', text: 'File CSV terlalu besar (maks 2 MB).' })
    const { entries: parsed, skipped } = parseCredentialCsv(await file.text(), rows.map((r) => r.id))
    if (parsed.length === 0) return setNotice({ kind: 'err', text: 'Tidak ada baris valid. Format: host[:port],username,password[,path_key]' })
    const err = await importEntries(parsed)
    if (err) setNotice({ kind: 'err', text: err.message })
    else setNotice({ kind: 'ok', text: `Impor selesai.${skipped.length ? ` Dilewati: ${skipped.join(', ')}` : ''}` })
    if (fileRef.current) fileRef.current.value = ''
  }

  const changePw = async () => {
    setNotice(null)
    if (pw.next !== pw.again) return setNotice({ kind: 'err', text: 'Konfirmasi password baru tidak sama.' })
    const r = await window.api.vault.changePassword(pw.old, pw.next)
    if (!r.ok) return setNotice({ kind: 'err', text: r.message })
    setPw({ old: '', next: '', again: '' })
    setNotice({ kind: 'ok', text: 'Master password diubah.' })
  }

  const withCreds = rows.filter((r) => isReadyEntry(r.entry)).length

  return (
    <div className="vault-wrap" aria-label="Manajer vault">
      <div className="vault-panel">
        <div className="actions">
          <h3 className="with-icon">
            <LockOpen /> Kredensial SSH per server
          </h3>
          <span className="muted small">
            {rows.length} server unik · {withCreds} sudah punya kredensial
          </span>
          <span className="spacer" />
          <button onClick={() => void lockVault()}>
            <Lock /> Kunci
          </button>
        </div>

        <div className="toolbar">
          <input
            className="search"
            type="search"
            placeholder="Cari host, daerah, username…"
            value={flt.query}
            onChange={(e) => setFlt({ ...flt, query: e.target.value })}
            aria-label="Cari server di vault"
          />
          <select value={flt.server} onChange={(e) => setFlt({ ...flt, server: e.target.value })} aria-label="Jenis server">
            <option value="ALL">Semua jenis server</option>
            {servers.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <select value={flt.product} onChange={(e) => setFlt({ ...flt, product: e.target.value })} aria-label="Produk">
            <option value="ALL">Semua produk</option>
            {products.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          <select value={flt.status} onChange={(e) => setFlt({ ...flt, status: e.target.value as RowFilter['status'] })} aria-label="Status kredensial">
            <option value="ALL">Semua status</option>
            <option value="has">Sudah ada kredensial</option>
            <option value="none">Belum ada</option>
          </select>
        </div>

        <fieldset className="bulk">
          <legend>
            Isi massal{sel.size > 0 ? ` (${sel.size} dipilih)` : ' (pilih server di tabel)'}
          </legend>
          <div className="grid4">
            <input placeholder="Username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} autoComplete="off" aria-label="Username" />
            <input type="password" placeholder="Password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" aria-label="Password" />
            <input placeholder="Path private key (OpenSSH)" value={form.privateKeyPath} onChange={(e) => setForm({ ...form, privateKeyPath: e.target.value })} aria-label="Path private key" />
            <input type="password" placeholder="Passphrase key" value={form.passphrase} onChange={(e) => setForm({ ...form, passphrase: e.target.value })} autoComplete="new-password" aria-label="Passphrase" />
          </div>
          <div className="actions">
            <button className="primary" onClick={() => void apply()} disabled={sel.size === 0}>
              Terapkan
            </button>
            <button onClick={() => void remove()} disabled={sel.size === 0}>
              <Trash2 /> Hapus kredensial
            </button>
            <span className="spacer" />
            <input ref={fileRef} type="file" accept=".csv,.txt" hidden onChange={(e) => void importCsv(e.target.files?.[0])} />
            <button onClick={() => fileRef.current?.click()} title="Format: host[:port],username,password[,path_key]">
              <Upload /> Impor CSV
            </button>
            {testing ? (
              <button onClick={cancelTests}>
                ⏹ Hentikan ({testing.done}/{testing.total})
              </button>
            ) : (
              <button onClick={startTest} title="Uji login nyata ke server terpilih (atau semua yang tampil)">
                <PlugZap /> Test koneksi
              </button>
            )}
          </div>
        </fieldset>

        {notice && <div className={`notice ${notice.kind}`}>{notice.text}</div>}

        <div className="table-wrap vault-table">
          <table>
            <thead>
              <tr>
                <th>
                  <input type="checkbox" checked={allShownSelected} onChange={toggleAll} aria-label="Pilih semua yang tampil" />
                </th>
                <th>Host SSH</th>
                <th>Daerah</th>
                <th>Server</th>
                <th>Kredensial</th>
                <th>Verifikasi</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const e = r.entry
                const rv = revealed[r.id]
                return (
                  <tr key={r.id}>
                    <td>
                      <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Pilih ${r.id}`} />
                    </td>
                    <td className="mono">{r.id}</td>
                    <td className="wrap" title={r.daerah.join(', ')}>
                      {r.inList ? (
                        <>
                          {r.daerah.slice(0, 2).join(', ')}
                          {r.daerah.length > 2 && ` +${r.daerah.length - 2}`}
                        </>
                      ) : (
                        <span className="muted">(tidak ada di daftar)</span>
                      )}
                    </td>
                    <td>{r.servers.join(', ') || '—'}</td>
                    <td>
                      {e ? (
                        <>
                          <strong>{e.username || '—'}</strong>{' '}
                          <span className="muted">{e.hasPassword ? '••••••' : ''}{e.privateKeyPath ? <KeyRound className="ico-inline" aria-label="memakai private key" /> : null}</span>
                          {rv && (
                            <div className="mono revealed">
                              {rv.username} / {rv.password || '(tanpa password)'}
                              {rv.passphrase ? ` / ${rv.passphrase}` : ''}
                            </div>
                          )}
                        </>
                      ) : (
                        <span className="muted">Belum ada</span>
                      )}
                    </td>
                    <td>
                      <StatusCell v={verified[r.id]} onForget={() => void forget(r.id)} />
                    </td>
                    <td>
                      {e && (
                        <button className="icon-btn" onClick={() => void reveal(r.id)} title="Tampilkan/sembunyikan (10 detik)" aria-label={`Tampilkan kredensial ${r.id}`}>
                          {rv ? <EyeOff /> : <Eye />}
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
              {shown.length === 0 && (
                <tr>
                  <td colSpan={7} className="muted center-cell">
                    Tidak ada server yang cocok dengan filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <details>
          <summary>Ubah master password</summary>
          <div className="grid4">
            <input type="password" placeholder="Password lama" value={pw.old} onChange={(e) => setPw({ ...pw, old: e.target.value })} autoComplete="off" />
            <input type="password" placeholder="Password baru (min. 8)" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" />
            <input type="password" placeholder="Ulangi password baru" value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} autoComplete="new-password" />
            <button onClick={() => void changePw()} disabled={!pw.old || !pw.next}>
              Ubah
            </button>
          </div>
        </details>
      </div>
    </div>
  )
}
