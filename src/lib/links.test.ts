import { describe, expect, it } from 'vitest'
import { redmineIssueId } from './links'

describe('redmineIssueId', () => {
  const base = 'https://redmine.recis.co.id/'
  it('mengenali tautan task Redmine yang diatur', () => {
    expect(redmineIssueId('https://redmine.recis.co.id/issues/146103', base)).toBe(146103)
    expect(redmineIssueId('http://REDMINE.recis.co.id/issues/146103/', base)).toBe(146103)
    expect(redmineIssueId('https://redmine.recis.co.id/issues/146103#note-2', base)).toBe(146103)
    expect(redmineIssueId('https://redmine.recis.co.id/issues/146103?tab=history', base)).toBe(146103)
  })
  it('tautan lain tetap ke browser', () => {
    expect(redmineIssueId('https://redmine.recis.co.id/issues/146103/edit', base)).toBeNull()
    expect(redmineIssueId('https://redmine.recis.co.id/projects/x/issues', base)).toBeNull()
    expect(redmineIssueId('https://redmine.lain.id/issues/1', base)).toBeNull()
    expect(redmineIssueId('https://evil.id/redmine.recis.co.id/issues/1', base)).toBeNull()
    expect(redmineIssueId('https://redmine.recis.co.id/issues/1', '')).toBeNull()
  })
})
