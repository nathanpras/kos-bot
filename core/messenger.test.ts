import { describe, it, expect } from 'vitest'
import { markReadAndTyping, normalizePhone } from './messenger.js'

describe('markReadAndTyping', () => {
  it('aman saat DRY_RUN / id kosong (tidak melempar)', async () => {
    await expect(markReadAndTyping('')).resolves.toBeUndefined()
    await expect(markReadAndTyping('wamid.test')).resolves.toBeUndefined()
  })
})

describe('normalizePhone (regression)', () => {
  it('0812 → 62812', () => {
    expect(normalizePhone('0812')).toBe('62812')
  })
})
