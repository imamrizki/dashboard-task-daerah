import { describe, expect, it, vi } from 'vitest'
vi.mock('../rmStore', () => ({ useRm: () => null }))
import { issueLabel, trackerCode } from './issueLabel'

describe('label tautan task', () => {
  it('kode tracker', () => {
    expect(trackerCode('Bug Fix')).toBe('BUGFIX')
    expect(trackerCode('Enhancement')).toBe('ENHANCE')
    expect(trackerCode('Support')).toBe('SUPPORT')
    expect(trackerCode('Development')).toBe('DEV')
  })
  it('label dengan dan tanpa tracker', () => {
    expect(issueLabel(146190, 'Bug Fix')).toBe('BUGFIX#146190')
    expect(issueLabel(146195, null)).toBe('#146195')
  })
})
