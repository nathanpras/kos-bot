import { describe, it, expect, beforeEach } from 'vitest'
import { markSeen, _resetSeen, SEEN_MAX } from './dedup.js'

describe('markSeen', () => {
  beforeEach(() => _resetSeen())

  it('id baru → true, id sama lagi → false', () => {
    expect(markSeen('abc')).toBe(true)
    expect(markSeen('abc')).toBe(false)
  })

  it('id kosong → true (tidak bisa de-dup tanpa id)', () => {
    expect(markSeen('')).toBe(true)
  })

  it('LRU: id terlama terbuang saat melebihi kapasitas', () => {
    markSeen('first')
    for (let i = 0; i < SEEN_MAX; i++) markSeen('x' + i)
    expect(markSeen('first')).toBe(true)
  })
})
