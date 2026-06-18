import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createBuffer } from './conversation-buffer.js'

describe('conversation buffer', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('gabung bubble beruntun jadi satu flush', async () => {
    const flushed: any[] = []
    const buf = createBuffer({ quietMs: 12000, onFlush: (b) => { flushed.push(b) } })
    buf.push('628', 'Mlem koh', 'id1')
    vi.advanceTimersByTime(5000)
    buf.push('628', 'Ac aku tolong', 'id2')
    vi.advanceTimersByTime(5000)
    buf.push('628', 'capek komplen', 'id3')
    expect(flushed).toHaveLength(0) // belum hening
    await vi.advanceTimersByTimeAsync(12000)
    expect(flushed).toHaveLength(1)
    expect(flushed[0]).toEqual({ from: '628', text: 'Mlem koh\nAc aku tolong\ncapek komplen', lastId: 'id3' })
  })

  it('bubble setelah window → flush kedua', async () => {
    const flushed: any[] = []
    const buf = createBuffer({ quietMs: 12000, onFlush: (b) => { flushed.push(b) } })
    buf.push('628', 'satu', 'a')
    await vi.advanceTimersByTimeAsync(12000)
    buf.push('628', 'dua', 'b')
    await vi.advanceTimersByTimeAsync(12000)
    expect(flushed.map((f) => f.text)).toEqual(['satu', 'dua'])
  })

  it('percakapan beda from tidak tercampur', async () => {
    const flushed: any[] = []
    const buf = createBuffer({ quietMs: 12000, onFlush: (b) => { flushed.push(b) } })
    buf.push('A', 'halo', '1')
    buf.push('B', 'hai', '2')
    await vi.advanceTimersByTimeAsync(12000)
    expect(flushed).toHaveLength(2)
  })
})
