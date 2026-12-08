import { describe, expect, it } from 'vitest'
import { findAll, segments, step } from './findText'

describe('findText', () => {
  it('mencari tanpa peduli huruf besar/kecil, tidak tumpang-tindih', () => {
    expect(findAll('IP : 10.0.0.1\nip lain', 'ip')).toEqual([0, 14])
    expect(findAll('aaaa', 'aa')).toEqual([0, 2])
    expect(findAll('abc', '')).toEqual([])
  })
  it('memecah teks menjadi potongan biasa dan cocok', () => {
    expect(segments('a IP b ip', [2, 7], 2)).toEqual([
      { text: 'a ' },
      { text: 'IP', match: 0 },
      { text: ' b ' },
      { text: 'ip', match: 1 }
    ])
  })
  it('navigasi melingkar', () => {
    expect(step(2, 3, 1)).toBe(0)
    expect(step(0, 3, -1)).toBe(2)
    expect(step(0, 0, 1)).toBe(0)
  })
})
