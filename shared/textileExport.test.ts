import { describe, expect, it } from 'vitest'
import { exportTextile } from './textileExport'

const SRC = [
  'h2. Langkah deploy',
  '',
  '# Cek *service* _tomcat_',
  '# Jalankan @systemctl restart@',
  '',
  'bq. Jangan deploy di jam sibuk.',
  '',
  'Lihat #145611 dan "Wiki":https://wiki.local/deploy',
  '',
  '|_. Server |_. IP |',
  '| app-1 | 10.0.0.5 |'
].join('\n')

const issueUrl = (id: number) => `https://redmine.local/issues/${id}`

describe('salin catatan ke berbagai format', () => {
  it('teks biasa tanpa penanda format', () => {
    expect(exportTextile(SRC, 'plain', { title: 'Deploy' })).toBe(
      [
        'Deploy',
        'Langkah deploy',
        '1. Cek service tomcat\n2. Jalankan systemctl restart',
        '> Jangan deploy di jam sibuk.',
        'Lihat #145611 dan Wiki (https://wiki.local/deploy)',
        'Server | IP\napp-1 | 10.0.0.5'
      ].join('\n\n')
    )
  })

  it('WhatsApp memakai *tebal* _miring_ `kode`', () => {
    const out = exportTextile(SRC, 'whatsapp', { title: 'Deploy' })
    expect(out.startsWith('*Deploy*\n\n*Langkah deploy*')).toBe(true)
    expect(out).toContain('1. Cek *service* _tomcat_')
    expect(out).toContain('2. Jalankan `systemctl restart`')
    expect(out).toContain('*Server* | *IP*')
  })

  it('Markdown: judul, daftar, kutipan, tautan task, dan tabel', () => {
    const out = exportTextile(SRC, 'markdown', { title: 'Deploy', issueUrl })
    expect(out).toBe(
      [
        '# Deploy',
        '## Langkah deploy',
        '1. Cek **service** *tomcat*\n2. Jalankan `systemctl restart`',
        '> Jangan deploy di jam sibuk.',
        'Lihat [#145611](https://redmine.local/issues/145611) dan [Wiki](https://wiki.local/deploy)',
        '| Server | IP |\n| --- | --- |\n| app-1 | 10.0.0.5 |'
      ].join('\n\n')
    )
  })

  it('HTML di-escape dan hanya tautan http/mailto yang aktif', () => {
    const out = exportTextile('Isi <script>alert(1)</script> & "x":javascript:alert(1)', 'html', { title: 'A <b>' })
    expect(out).toContain('<h1>A &lt;b&gt;</h1>')
    expect(out).toContain('&lt;script&gt;')
    expect(out).not.toContain('<script>')
    expect(out).not.toContain('href="javascript')
    expect(exportTextile(SRC, 'html', { issueUrl })).toContain('<ol><li>Cek <strong>service</strong> <em>tomcat</em></li>')
  })

  it('Textile apa adanya, dengan judul h1. bila ada', () => {
    expect(exportTextile('*a*', 'textile', { title: 'T' })).toBe('h1. T\n\n*a*')
    expect(exportTextile('*a*', 'textile')).toBe('*a*')
  })

  it('daftar bertingkat', () => {
    const src = '* satu\n** anak\n* dua'
    expect(exportTextile(src, 'plain')).toBe('• satu\n   • anak\n• dua')
    expect(exportTextile(src, 'markdown')).toBe('- satu\n  - anak\n- dua')
  })
})
