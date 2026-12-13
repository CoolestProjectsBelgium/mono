import { describe, expect, it } from 'vitest'
import { parseProjectQuery } from './project-query'

describe('parseProjectQuery', () => {
  it('reads a project id', () => {
    expect(parseProjectQuery('42')).toBe(42)
    expect(parseProjectQuery(['7', '8'])).toBe(7)
  })

  it('ignores missing or invalid values', () => {
    for (const value of [undefined, null, '', '0', '-1', '4x', '1.5', [], [null]]) {
      expect(parseProjectQuery(value)).toBeNull()
    }
  })
})
