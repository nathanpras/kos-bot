import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const sent: Array<{ to: string; text: string }> = []
vi.mock('./messenger.js', () => ({
  sendText: vi.fn(async (to: string, text: string) => { sent.push({ to, text }) }),
  sendTyping: vi.fn(async () => {}),
}))
// Paksa jeda AKTIF di test (default delaysDisabled=true)
vi.mock('./config.js', () => ({
  config: { dryRun: false, intake: { replyDelayMinMs: 30000, replyDelayMaxMs: 30000 } },
  delaysDisabled: () => false,
}))

import { scheduleReply, cancelReply, cancelAllReplies } from './reply-scheduler.js'

describe('reply-scheduler', () => {
  beforeEach(() => { sent.length = 0; vi.useFakeTimers() })
  afterEach(() => vi.useRealTimers())

  it('mengirim setelah jeda', async () => {
    scheduleReply('628', 'halo')
    expect(sent).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(30000)
    expect(sent).toEqual([{ to: '628', text: 'halo' }])
  })

  it('cancelReply membatalkan kirim', async () => {
    scheduleReply('628', 'halo')
    expect(cancelReply('628')).toBe(true)
    await vi.advanceTimersByTimeAsync(30000)
    expect(sent).toHaveLength(0)
  })

  it('cancelAllReplies membatalkan semua yang tertunda', async () => {
    scheduleReply('A', 'satu')
    scheduleReply('B', 'dua')
    cancelAllReplies()
    await vi.advanceTimersByTimeAsync(30000)
    expect(sent).toHaveLength(0)
  })
})
