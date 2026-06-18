import { describe, it, expect } from 'vitest'
import { config, delaysDisabled } from './config.js'

describe('config.intake', () => {
  it('punya default timing yang masuk akal', () => {
    expect(config.intake.quietMs).toBe(12000)
    expect(config.intake.replyDelayMinMs).toBe(30000)
    expect(config.intake.replyDelayMaxMs).toBe(60000)
    expect(config.intake.maxProbes).toBe(2)
  })

  it('delaysDisabled true saat dryRun', () => {
    expect(delaysDisabled()).toBe(true)
  })
})

describe('config dashboard & gemini', () => {
  it('punya default dashboard + limit gemini', () => {
    expect(config.dashboardUser).toBe('admin')
    expect(typeof config.dashboardPassword).toBe('string')
    expect(config.geminiDailyLimit).toBe(200)
  })
})
