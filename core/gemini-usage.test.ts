import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// File I/O dimock supaya tak menyentuh disk & tak ada kontaminasi antar-test.
vi.mock('node:fs', () => ({
  existsSync: () => false,
  readFileSync: () => '',
  writeFileSync: vi.fn(),
  mkdirSync: vi.fn(),
}))

import { recordUsage, getUsage, _resetUsage } from './gemini-usage.js'

describe('gemini-usage', () => {
  beforeEach(() => { _resetUsage(); vi.useFakeTimers(); vi.setSystemTime(new Date('2026-06-18T10:00:00Z')) })
  afterEach(() => vi.useRealTimers())

  it('menghitung request + token', () => {
    recordUsage({ promptTokenCount: 10, candidatesTokenCount: 5 })
    recordUsage({ promptTokenCount: 3, candidatesTokenCount: 2 })
    const u = getUsage()
    expect(u.requests).toBe(2)
    expect(u.promptTokens).toBe(13)
    expect(u.outputTokens).toBe(7)
    expect(u.limit).toBe(200)
    expect(u.sisa).toBe(198)
  })

  it('reset otomatis saat ganti hari', () => {
    recordUsage({ promptTokenCount: 1 })
    expect(getUsage().requests).toBe(1)
    vi.setSystemTime(new Date('2026-06-19T00:01:00Z'))
    expect(getUsage().requests).toBe(0)
  })

  it('tak melempar walau usage kosong', () => {
    expect(() => recordUsage()).not.toThrow()
    expect(getUsage().requests).toBe(1)
  })
})
