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
