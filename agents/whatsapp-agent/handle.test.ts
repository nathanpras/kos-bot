import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../core/dedup.js', () => ({ markSeen: vi.fn(() => true) }))
vi.mock('../../core/messenger.js', () => ({ markReadAndTyping: vi.fn(), notifyManager: vi.fn(), downloadMedia: vi.fn() }))
vi.mock('../../core/memory.js', () => ({ appendTurn: vi.fn() }))
vi.mock('../../core/activity.js', () => ({ emitActivity: vi.fn(), maskPhone: (s: string) => s }))
vi.mock('../../core/reply-scheduler.js', () => ({ scheduleReply: vi.fn(), cancelReply: vi.fn() }))
vi.mock('./intake.js', () => ({ handleFlush: vi.fn(async () => {}) }))
vi.mock('../admin-agent/index.js', () => ({ handleTransferProof: vi.fn() }))
vi.mock('../followup-agent/index.js', () => ({ handleManagerMessage: vi.fn(async () => false) }))

import { markSeen } from '../../core/dedup.js'
import { scheduleReply, cancelReply } from '../../core/reply-scheduler.js'
import { handleFlush } from './intake.js'
import { handleIncoming } from './handle.js'

const base = { id: 'wamid.1', from: '628', text: 'halo', kind: 'text' as const, hasImage: false }

describe('handleIncoming', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers() })
  afterEach(() => vi.useRealTimers())

  it('pesan dobel (markSeen=false) → tidak diproses', async () => {
    ;(markSeen as any).mockReturnValueOnce(false)
    await handleIncoming(base)
    await vi.advanceTimersByTimeAsync(20000)
    expect(handleFlush).not.toHaveBeenCalled()
  })

  it('voice note → balasan khusus via scheduler, tidak masuk intake', async () => {
    await handleIncoming({ ...base, id: 'wamid.audio', kind: 'audio', text: '' })
    expect((scheduleReply as any).mock.calls[0][1].toLowerCase()).toContain('voice note')
    expect(handleFlush).not.toHaveBeenCalled()
  })

  it('teks beruntun digabung jadi SATU flush ke intake', async () => {
    await handleIncoming({ ...base, id: 'm1', text: 'halo' })
    await handleIncoming({ ...base, id: 'm2', text: 'kak AC rusak' })
    expect(handleFlush).not.toHaveBeenCalled() // belum hening
    await vi.advanceTimersByTimeAsync(12000) // config.intake.quietMs default
    expect(handleFlush).toHaveBeenCalledTimes(1)
    expect((handleFlush as any).mock.calls[0][0].text).toBe('halo\nkak AC rusak')
  })

  it('pesan teks baru membatalkan balasan tertunda (cancelReply dipanggil)', async () => {
    await handleIncoming({ ...base, id: 'm9', text: 'halo lagi' })
    expect(cancelReply).toHaveBeenCalledWith('628')
  })
})
