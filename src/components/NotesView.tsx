// Menu Catatan: catatan pribadi bebas (tersimpan terenkripsi di komputer ini), dengan pencarian dan sematan.
import { Archive, ArchiveRestore, Lock, LockOpen, NotebookPen, Pin, PinOff, Plus, Search, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import { MAX_BODY, MAX_TITLE, matchNote, noteSnippet, noteTitle, sortNotes } from '../../shared/notes'
import { useNotes } from '../notesStore'
import { useRm } from '../rmStore'
import { useStore } from '../store'
import { CopyMenu } from './CopyMenu'
import { TextileEditor } from './TextileEditor'

const fmtWhen = (iso: string) => {
  const d = new Date(iso)
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  return new Intl.DateTimeFormat(
    'id-ID',
    sameDay ? { timeStyle: 'short' } : { day: 'numeric', month: 'short', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' }
  ).format(d)
}
const fmtFull = (iso: string) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))

export function NotesView() {
  const { notes, loaded, loadError, selectedId, query, saveState, saveError, tab, view } = useNotes()
  const { load, select, setQuery, create, edit, remove, flush, setTab, setView } = useNotes.getState()
  const openTask = useRm((s) => s.openTask)
  const searchRef = useRef<HTMLInputElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!loaded) void load()
  }, [loaded, load])

  // Simpan yang tertunda saat pindah menu.
  useEffect(() => () => void flush(), [flush])

  const inView = useMemo(() => sortNotes(notes).filter((n) => n.archived === (view === 'archived')), [notes, view])
  const visible = useMemo(() => inView.filter((n) => matchNote(n, query)), [inView, query])
  const archivedCount = notes.filter((n) => n.archived).length
  const activeCount = notes.length - archivedCount
  const current = notes.find((n) => n.id === selectedId) ?? null

  // Ctrl+N catatan baru, Ctrl+F cari catatan (di editor: cari teks), Ctrl+S simpan sekarang (bila tidak ada modal task di atasnya).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // defaultPrevented: sudah ditangani editor (mis. Ctrl+F di editor = cari teks di catatan).
      if (!(e.ctrlKey || e.metaKey) || e.defaultPrevented || useRm.getState().detailId !== null) return
      const k = e.key.toLowerCase()
      if (k === 'n') {
        e.preventDefault()
        create()
        requestAnimationFrame(() => titleRef.current?.focus())
      } else if (k === 'f') {
        e.preventDefault()
        searchRef.current?.focus()
      } else if (k === 's') {
        e.preventDefault()
        void flush()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [create, flush])

  // Minta master password vault lalu jalankan aksi (isi catatan terkunci dimuat ulang otomatis setelah vault terbuka).
  const withVault = (reason: string, then?: () => void) => {
    if (useStore.getState().vault?.unlocked) then?.()
    else useStore.setState({ unlockOpen: true, afterUnlock: then ?? null, unlockReason: reason })
  }
  const OPEN_REASON = 'Masukkan master password vault untuk membuka catatan yang dikunci.'

  const toggleLock = () => {
    if (!current) return
    const { id, locked } = current
    withVault(locked ? 'Masukkan master password vault untuk membuka kunci catatan ini.' : 'Masukkan master password vault untuk mengunci catatan ini.', () =>
      edit(id, { locked: !locked })
    )
  }

  const newNote = () => {
    create()
    requestAnimationFrame(() => titleRef.current?.focus())
  }

  // Pindah ke arsip / kembalikan: pilihan berpindah ke catatan sebelah di daftar yang sama.
  const toggleArchive = () => {
    if (!current) return
    const i = visible.findIndex((n) => n.id === current.id)
    const next = visible[i + 1] ?? visible[i - 1] ?? null
    edit(current.id, { archived: !current.archived })
    select(next?.id ?? null)
  }

  const del = async () => {
    if (!current) return
    if (current.sealed) return withVault(OPEN_REASON)
    const empty = !current.title.trim() && !current.body.trim()
    if (!empty && !window.confirm(`Hapus catatan "${noteTitle(current)}"?\n\nTindakan ini tidak bisa dibatalkan.`)) return
    const i = visible.findIndex((n) => n.id === current.id)
    const next = visible[i + 1] ?? visible[i - 1] ?? null
    if (await remove(current.id)) select(next?.id ?? null)
  }

  if (!loaded) return <div className="center">Memuat catatan…</div>
  if (loadError)
    return (
      <div className="empty">
        <h3>Catatan tidak dapat dibuka</h3>
        <p className="muted">{loadError}</p>
        <button onClick={() => void load()}>Coba lagi</button>
      </div>
    )

  return (
    <div className="notes-layout">
      <section className="notes-list-pane" aria-label="Daftar catatan">
        <div className="notes-list-head">
          <div className="notes-search">
            <Search />
            <input
              ref={searchRef}
              className="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
              placeholder="Cari catatan… (Ctrl+F)"
              aria-label="Cari catatan"
              spellCheck={false}
            />
          </div>
          <button className="primary" onClick={newNote} title="Catatan baru (Ctrl+N)">
            <Plus /> Baru
          </button>
        </div>
        <div className="notes-views" role="tablist" aria-label="Jenis daftar">
          <button role="tab" aria-selected={view === 'active'} className={view === 'active' ? 'active' : ''} onClick={() => setView('active')}>
            Catatan <span className="notes-views-n">{activeCount}</span>
          </button>
          <button role="tab" aria-selected={view === 'archived'} className={view === 'archived' ? 'active' : ''} onClick={() => setView('archived')}>
            <Archive /> Arsip <span className="notes-views-n">{archivedCount}</span>
          </button>
        </div>

        {visible.length === 0 ? (
          <p className="muted panel-pad small">
            {inView.length > 0 ? 'Tidak ada catatan yang cocok.' : view === 'archived' ? 'Arsip kosong.' : 'Belum ada catatan.'}
          </p>
        ) : (
          <ul className="notes-list">
            {visible.map((n) => (
              <li key={n.id}>
                <button
                  className={`notes-item ${n.id === selectedId ? 'active' : ''}`}
                  onClick={() => select(n.id)}
                  aria-current={n.id === selectedId ? 'true' : undefined}
                >
                  <span className="notes-item-top">
                    {n.pinned && <Pin className="notes-pin" aria-label="Disematkan" />}
                    {n.locked && <Lock className="notes-lock" aria-label="Dikunci" />}
                    <b className={n.title.trim() || n.body.trim() ? '' : 'muted'}>{noteTitle(n)}</b>
                    <span className="muted small notes-when">{fmtWhen(n.updatedAt)}</span>
                  </span>
                  <span className="muted small notes-snippet">{n.sealed ? 'Terkunci · butuh master password vault' : noteSnippet(n) || ' '}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="muted small notes-count">
          {query ? `${visible.length} dari ${inView.length}` : inView.length} {view === 'archived' ? 'arsip' : 'catatan'} · tersimpan terenkripsi di komputer
          ini
        </p>
      </section>

      <section className="notes-editor" aria-label="Isi catatan">
        {!current ? (
          <div className="empty">
            <NotebookPen className="notes-empty-icon" />
            <h3>{notes.length === 0 ? 'Mulai catatan pertama Anda' : view === 'archived' && inView.length === 0 ? 'Arsip kosong' : 'Pilih catatan'}</h3>
            <p className="muted">Catatan umum: ide, langkah kerja, info akses, apa saja.</p>
            <button className="primary" onClick={newNote}>
              <Plus /> Catatan baru
            </button>
          </div>
        ) : (
          <>
            <div className="notes-editor-head">
              <input
                ref={titleRef}
                className="notes-title"
                value={current.title}
                maxLength={MAX_TITLE}
                onChange={(e) => edit(current.id, { title: e.target.value })}
                readOnly={current.sealed}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    if (tab === 'preview') setTab('edit')
                    requestAnimationFrame(() => document.getElementById('notes-body')?.focus())
                  }
                }}
                placeholder="Judul"
                aria-label="Judul catatan"
              />
              {!current.sealed && <CopyMenu title={current.title} body={current.body} />}
              <button
                className={`icon-btn ${current.locked ? 'on' : ''}`}
                onClick={toggleLock}
                title={current.locked ? 'Buka kunci (isi bisa dilihat tanpa master password)' : 'Kunci catatan (isi hanya bisa dibuka dengan master password vault)'}
                aria-label={current.locked ? 'Buka kunci catatan' : 'Kunci catatan'}
                aria-pressed={current.locked}
              >
                {current.locked ? <Lock /> : <LockOpen />}
              </button>
              <button
                className="icon-btn"
                onClick={() => edit(current.id, { pinned: !current.pinned })}
                title={current.pinned ? 'Lepas sematan' : 'Sematkan di atas daftar'}
                aria-label={current.pinned ? 'Lepas sematan' : 'Sematkan'}
                aria-pressed={current.pinned}
              >
                {current.pinned ? <PinOff /> : <Pin />}
              </button>
              <button
                className="icon-btn"
                onClick={toggleArchive}
                title={current.archived ? 'Kembalikan dari arsip' : 'Arsipkan (sembunyikan dari daftar utama)'}
                aria-label={current.archived ? 'Kembalikan dari arsip' : 'Arsipkan'}
              >
                {current.archived ? <ArchiveRestore /> : <Archive />}
              </button>
              <button className="icon-btn danger" onClick={() => void del()} title="Hapus catatan" aria-label="Hapus catatan">
                <Trash2 />
              </button>
            </div>
            {current.archived && (
              <div className="notes-archived-bar small">
                <Archive /> Catatan ini diarsipkan dan tidak tampil di daftar utama.
                <button className="link-btn" onClick={toggleArchive}>
                  Kembalikan
                </button>
              </div>
            )}
            {current.sealed ? (
              <div className="empty notes-sealed">
                <Lock className="notes-empty-icon" />
                <h3>Catatan terkunci</h3>
                <p className="muted">Masukkan master password vault untuk membuka isi catatan ini.</p>
                <button className="primary" onClick={() => withVault(OPEN_REASON)}>
                  <LockOpen /> Buka catatan
                </button>
              </div>
            ) : (
            <TextileEditor
              id="notes-body"
              fill
              split
              tab={tab}
              onTab={setTab}
              value={current.body}
              maxLength={MAX_BODY}
              onChange={(body) => edit(current.id, { body })}
              onIssue={openTask}
              placeholder="Tulis catatan… (format Textile: *tebal*, _miring_, h2. Judul, * daftar, @kode@)"
              ariaLabel="Isi catatan"
              findable
            />
            )}
            <div className="notes-status muted small">
              <span>
                Dibuat {fmtFull(current.createdAt)} · diubah {fmtFull(current.updatedAt)}
              </span>
              <span className={saveState === 'error' ? 'notes-err' : ''} role={saveState === 'error' ? 'alert' : undefined}>
                {saveState === 'saving' ? 'Menyimpan…' : saveState === 'saved' ? 'Tersimpan' : saveState === 'error' ? `Gagal menyimpan: ${saveError}` : ''}
              </span>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
