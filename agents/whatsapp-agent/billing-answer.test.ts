import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../core/db.js', () => ({
  getAllTagihan: vi.fn(),
  tagihanBelumOf: (all: any[], nama: string) =>
    all.filter((t) => t.penghuni.trim().toLowerCase() === nama.trim().toLowerCase() && t.status !== 'lunas'),
}))
vi.mock('../../core/llm-client.js', () => ({
  chat: vi.fn(async () => 'Halo kak Budi, tagihan Juni Rp750.000 ya 🙏'),
}))

import { getAllTagihan } from '../../core/db.js'
import { answerTagihan } from './billing-answer.js'
import type { Penghuni, Tagihan } from '../../core/types.js'

const budi: Penghuni = { id: 'p1', nama: 'Budi', kamar: '3', hp: '628', masuk: '2026-01-01', property_id: 'x' }
const t = (over: Partial<Tagihan>): Tagihan => ({
  id: 't1', penghuni: 'Budi', kamar: '3', bulan: 'Juni', jumlah: 750000, status: 'belum',
  property_id: 'x', createdAt: '2026-06-01', ...over,
})

beforeEach(() => vi.clearAllMocks())

describe('answerTagihan', () => {
  it('penghuni null → minta nama/kamar', async () => {
    const r = await answerTagihan(null)
    expect(r.toLowerCase()).toContain('kamar')
  })
  it('ada tagihan belum lunas → balasan dari Claude (dimock)', async () => {
    ;(getAllTagihan as any).mockResolvedValue([t({})])
    const r = await answerTagihan(budi)
    expect(r).toContain('750')
  })
  it('semua lunas → balasan lunas', async () => {
    ;(getAllTagihan as any).mockResolvedValue([t({ status: 'lunas', jumlah_bayar: 750000 })])
    const r = await answerTagihan(budi)
    expect(r.toLowerCase()).toContain('lunas')
  })
})
