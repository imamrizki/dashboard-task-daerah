import { describe, expect, it } from 'vitest'
import type { NotifyEvent } from './redmine'
import { DEFAULT_TELEGRAM, desktopAllows, formatBatch, formatEvent, sanitizeTelegram, tgKindOf, widenForChannels } from './telegram'
import { DEFAULT_REDMINE_SETTINGS } from './types'

const ev = (over: Partial<NotifyEvent> = {}): NotifyEvent => ({
  key: 'k',
  issueId: 1671,
  kind: 'assigned',
  title: 'Task baru untuk Anda',
  body: '#1671 · PDL — Lapor <reklame> & "pajak"',
  urgent: false,
  ...over
})

describe('telegram: pengaturan', () => {
  it('sanitasi: chat ID angka saja, jenis bawaan, menit idle dibatasi', () => {
    expect(sanitizeTelegram({ chatId: ' 12345 ', idleOnlyMin: 10, kinds: { queue: true } as never })).toMatchObject({
      chatId: '12345',
      idleOnlyMin: 10,
      kinds: { ...DEFAULT_TELEGRAM.kinds, queue: true }
    })
    expect(sanitizeTelegram({ chatId: '@saya', idleOnlyMin: 999 })).toMatchObject({ chatId: '', idleOnlyMin: 0 })
    expect(sanitizeTelegram(null)).toEqual(DEFAULT_TELEGRAM)
  })

  it('jenis peristiwa dipetakan ke kelompok centang', () => {
    expect(tgKindOf('ready-deploy')).toBe('status')
    expect(tgKindOf('returned')).toBe('status')
    expect(tgKindOf('overdue')).toBe('due')
    expect(tgKindOf('sla')).toBe('sla')
  })

  it('peristiwa disusun untuk gabungan saluran, desktop tetap memakai centangnya sendiri', () => {
    const s = { ...DEFAULT_REDMINE_SETTINGS, notifyEnabled: false, notifyComment: false }
    const tg = { ...DEFAULT_TELEGRAM, enabled: true, chatId: '1' }
    const wide = widenForChannels(s, tg)
    expect(wide.notifyComment).toBe(true)
    expect(wide.notifyTeamQueue).toBe(false)
    expect(desktopAllows('comment', s)).toBe(false)
    // Telegram nonaktif: hanya pilihan desktop.
    expect(widenForChannels(s, { ...tg, enabled: false }).notifyAssigned).toBe(false)
    expect(desktopAllows('assigned', { ...s, notifyEnabled: true })).toBe(true)
  })
})

describe('telegram: format pesan', () => {
  it('HTML di-escape dan ada tautan ke task', () => {
    const m = formatEvent(ev(), 'https://redmine.contoh.id/')
    expect(m).toContain('&lt;reklame&gt; &amp; &quot;pajak&quot;')
    expect(m).toContain('<a href="https://redmine.contoh.id/issues/1671">Buka #1671 di Redmine</a>')
    expect(m.startsWith('<b>Task baru untuk Anda</b>')).toBe(true)
  })

  it('lebih dari 3 peristiwa digabung, dipecah bila terlalu panjang', () => {
    expect(formatBatch([ev(), ev()], '')).toHaveLength(2)
    const many = Array.from({ length: 5 }, (_, i) => ev({ issueId: i + 1 }))
    const one = formatBatch(many, '')
    expect(one).toHaveLength(1)
    expect(one[0]).toContain('5 pembaruan task Redmine')
    const long = Array.from({ length: 60 }, (_, i) => ev({ issueId: i + 1, body: 'x'.repeat(200) }))
    const parts = formatBatch(long, 'https://r.id')
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.every((p) => p.length <= 4096)).toBe(true)
  })
})
