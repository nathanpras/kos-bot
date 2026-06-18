import { describe, it, expect, vi } from 'vitest'

vi.mock('../../core/messenger.js', () => ({ notifyManager: vi.fn(async () => {}) }))
const added: any[] = []
vi.mock('../../core/db.js', () => ({
  findPenghuniByPhone: vi.fn(async () => ({ nama: 'Heni', kamar: 'B2', property_id: 'p1' })),
  getDefaultProperty: vi.fn(async () => ({ id: 'p1' })),
  addMaintenance: vi.fn(async (m: any) => { added.push(m); return 'mt1' }),
}))
vi.mock('../../core/firebase.js', () => ({ writeLog: vi.fn(async () => {}) }))
vi.mock('../../core/activity.js', () => ({ emitActivity: vi.fn(), maskPhone: (s: string) => s }))

import { notifyManager } from '../../core/messenger.js'
import { handleComplaint } from './index.js'

describe('handleComplaint (kesimpulan jadi)', () => {
  it('buat record + notif owner sekali tanpa klasifikasi ulang', async () => {
    vi.mocked(notifyManager).mockClear()
    added.length = 0
    const res = await handleComplaint({
      phone: '628', kamar: 'B2', ringkasan: 'AC tidak dingin ~2 hari', kategori: 'berat',
    })
    expect(res?.kamar).toBe('B2')
    expect(added).toHaveLength(1)
    expect(added[0].deskripsi).toBe('AC tidak dingin ~2 hari')
    expect(notifyManager).toHaveBeenCalledTimes(1)
  })
})
