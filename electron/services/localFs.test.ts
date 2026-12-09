import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppError } from './errors'
import * as L from './localFs'

let tmp: string
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'local-fs-'))
})
afterEach(() => rmSync(tmp, { recursive: true, force: true }))

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p
  } catch (e) {
    return (e as AppError).code
  }
  return null
}

describe('panel lokal', () => {
  it('daftar: folder dulu, urut natural, ukuran berkas, induk', async () => {
    mkdirSync(join(tmp, 'zdir'))
    writeFileSync(join(tmp, 'a10.txt'), 'x')
    writeFileSync(join(tmp, 'a2.txt'), 'halo')
    const l = await L.list(tmp)
    expect(l.path).toBe(tmp)
    expect(l.entries.map((e) => e.name)).toEqual(['zdir', 'a2.txt', 'a10.txt'])
    expect(l.entries.find((e) => e.name === 'a2.txt')).toMatchObject({ dir: false, size: 4 })
    expect(l.parent).toBeTruthy()
    const root = await L.list(parse(tmp).root)
    expect(root.parent).toBeNull()
  })

  it('galat: tidak ada / bukan folder / path kosong berarti home', async () => {
    writeFileSync(join(tmp, 'f.txt'), 'x')
    expect(await codeOf(L.list(join(tmp, 'hantu')))).toBe('LOCAL')
    expect(await codeOf(L.list(join(tmp, 'f.txt')))).toBe('LOCAL')
    expect((await L.list('')).path).toBe(L.home())
  })

  it('buat folder, ganti nama (tanpa menimpa), nama tidak valid ditolak', async () => {
    await L.mkdir(join(tmp, 'baru'))
    expect(await codeOf(L.mkdir(join(tmp, 'baru')))).toBe('LOCAL')
    writeFileSync(join(tmp, 'a.txt'), 'a')
    writeFileSync(join(tmp, 'b.txt'), 'b')
    expect(await codeOf(L.rename(join(tmp, 'a.txt'), 'b.txt'))).toBe('LOCAL')
    expect(await codeOf(L.rename(join(tmp, 'a.txt'), 'x/y.txt'))).toBe('INVALID')
    await L.rename(join(tmp, 'a.txt'), 'c.txt')
    expect(existsSync(join(tmp, 'c.txt'))).toBe(true)
  })

  it('hapus lewat Recycle Bin; root drive ditolak', async () => {
    const got: string[] = []
    writeFileSync(join(tmp, 'a.txt'), 'a')
    await L.trash([join(tmp, 'a.txt')], async (p) => void got.push(p))
    expect(got).toEqual([join(tmp, 'a.txt')])
    expect(await codeOf(L.trash([parse(tmp).root], async () => undefined))).toBe('INVALID')
  })

  it('buka berkas: program/skrip ditolak, lainnya diteruskan', async () => {
    const opened: string[] = []
    const openPath = async (p: string) => (opened.push(p), '')
    expect(await codeOf(L.open(join(tmp, 'setup.exe'), openPath))).toBe('INVALID')
    expect(await codeOf(L.open(join(tmp, 'run.BAT'), openPath))).toBe('INVALID')
    await L.open(join(tmp, 'catatan.txt'), openPath)
    expect(opened).toEqual([join(tmp, 'catatan.txt')])
    expect(await codeOf(L.open(join(tmp, 'x.txt'), async () => 'gagal'))).toBe('LOCAL')
  })
})

describe('pindah lokal (seret ke folder)', () => {
  it('memindahkan folder beserta isinya ke folder tujuan', async () => {
    mkdirSync(join(tmp, '1671'))
    writeFileSync(join(tmp, '1671', 'a.php'), 'x')
    mkdirSync(join(tmp, 'airbawahtanah'))
    expect(await L.move([join(tmp, '1671')], join(tmp, 'airbawahtanah'))).toEqual({ moved: 1 })
    expect(existsSync(join(tmp, 'airbawahtanah', '1671', 'a.php'))).toBe(true)
    expect(existsSync(join(tmp, '1671'))).toBe(false)
  })
  it('menolak memindahkan folder ke dalam dirinya sendiri dan menimpa nama yang ada', async () => {
    mkdirSync(join(tmp, 'a', 'b'), { recursive: true })
    expect(await codeOf(L.move([join(tmp, 'a')], join(tmp, 'a', 'b')))).toBe('INVALID')
    mkdirSync(join(tmp, 'c', 'x'), { recursive: true })
    mkdirSync(join(tmp, 'x'))
    expect(await codeOf(L.move([join(tmp, 'x')], join(tmp, 'c')))).toBe('LOCAL')
    expect(existsSync(join(tmp, 'x'))).toBe(true)
  })
})

describe('salin lokal (Ctrl+C / Ctrl+V)', () => {
  it('menyalin folder ke folder lain beserta isinya; sumber tetap ada', async () => {
    mkdirSync(join(tmp, 'src', 'sub'), { recursive: true })
    writeFileSync(join(tmp, 'src', 'sub', 'a.txt'), 'x')
    mkdirSync(join(tmp, 'dst'))
    expect(await L.copy([join(tmp, 'src')], join(tmp, 'dst'))).toEqual({ copied: ['src'] })
    expect(existsSync(join(tmp, 'dst', 'src', 'sub', 'a.txt'))).toBe(true)
    expect(existsSync(join(tmp, 'src', 'sub', 'a.txt'))).toBe(true)
  })
  it('di folder yang sama menjadi "(salinan)"; di folder lain tidak menimpa', async () => {
    writeFileSync(join(tmp, 'a.php'), 'x')
    expect(await L.copy([join(tmp, 'a.php')], tmp)).toEqual({ copied: ['a (salinan).php'] })
    expect(await L.copy([join(tmp, 'a.php')], tmp)).toEqual({ copied: ['a (salinan 2).php'] })
    mkdirSync(join(tmp, 'd'))
    writeFileSync(join(tmp, 'd', 'a.php'), 'lama')
    expect(await codeOf(L.copy([join(tmp, 'a.php')], join(tmp, 'd')))).toBe('LOCAL')
    expect(await codeOf(L.copy([join(tmp, 'd')], join(tmp, 'd')))).toBe('INVALID')
  })
})
