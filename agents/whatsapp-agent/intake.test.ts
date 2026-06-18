import { describe, it, expect, vi, beforeEach } from 'vitest'

const chat = vi.fn()
vi.mock('../../core/llm-client.js', () => ({ chat: (...a: any[]) => chat(...a) }))
vi.mock('../../core/contacts.js', () => ({ contactName: vi.fn(() => 'B2 Heni'), parseKamar: (n: string) => (n?.startsWith('B2') ? 'B2' : null) }))
vi.mock('../../core/db.js', () => ({ findPenghuniByPhone: vi.fn(async () => null) }))
vi.mock('../../core/kos-info.js', () => ({ loadKosInfo: () => ({}), kosInfoToPrompt: () => 'INFO' }))
vi.mock('../../core/memory.js', () => ({ getMemory: vi.fn(async () => ({ history: [] })), appendTurn: vi.fn() }))
vi.mock('../../core/activity.js', () => ({ emitActivity: vi.fn(), maskPhone: (s: string) => s }))
vi.mock('../../core/reply-scheduler.js', () => ({ scheduleReply: vi.fn(), cancelReply: vi.fn() }))
vi.mock('../../core/messenger.js', () => ({ notifyManager: vi.fn() }))
vi.mock('../maintenance-agent/index.js', () => ({ handleComplaint: vi.fn(async () => ({ id: 'x', kamar: 'B2', masalah: '', kategori: 'berat' })) }))
vi.mock('./billing-answer.js', () => ({ answerTagihan: vi.fn(async () => 'info tagihan') }))
vi.mock('./router.js', () => ({ classifyIntent: vi.fn(async () => 'keluhan') }))

import { resolveIdentity, runIntake, handleFlush } from './intake.js'
import { handleComplaint } from '../maintenance-agent/index.js'
import { scheduleReply } from '../../core/reply-scheduler.js'

beforeEach(() => chat.mockReset())

describe('resolveIdentity', () => {
  it('kamar dari nama kontak', async () => {
    const id = await resolveIdentity('628')
    expect(id.kamar).toBe('B2')
    expect(id.nama).toBe('B2 Heni')
  })
})

describe('runIntake guardrail', () => {
  it('paksa cukup=true setelah maxProbes', async () => {
    chat.mockResolvedValue(JSON.stringify({ cukup: false, balasan_penghuni: 'kamar mana?', butuh_owner: false, kesimpulan: null }))
    const d = await runIntake({
      from: '628', text: 'AC rusak', history: [],
      identity: { kamar: 'B2', nama: 'Heni', penghuni: null }, probeCount: 2, intent: 'keluhan',
    })
    expect(d.cukup).toBe(true)
    expect(d.kesimpulan?.tipe).toBe('keluhan')
  })

  it('teruskan keputusan LLM saat belum mentok', async () => {
    chat.mockResolvedValue(JSON.stringify({
      cukup: true, balasan_penghuni: 'Siap, AC kamar B2 ya.', butuh_owner: true,
      kesimpulan: { tipe: 'keluhan', kamar: 'B2', ringkasan: 'AC tidak dingin', kategori: 'berat' },
    }))
    const d = await runIntake({
      from: '628', text: 'AC kamar B2 tidak dingin', history: [],
      identity: { kamar: 'B2', nama: 'Heni', penghuni: null }, probeCount: 0, intent: 'keluhan',
    })
    expect(d.cukup).toBe(true)
    expect(d.kesimpulan?.kategori).toBe('berat')
  })
})

describe('handleFlush dispatch', () => {
  it('kesimpulan keluhan → catat ke handleComplaint + jadwalkan balasan', async () => {
    chat.mockResolvedValue(JSON.stringify({
      cukup: true, balasan_penghuni: 'Siap, AC kamar B2 ya.', butuh_owner: true,
      kesimpulan: { tipe: 'keluhan', kamar: 'B2', ringkasan: 'AC tidak dingin', kategori: 'berat' },
    }))
    await handleFlush({ from: 'kel1', text: 'AC kamar B2 tidak dingin', lastId: 'x1' })
    expect(handleComplaint).toHaveBeenCalledTimes(1)
    expect((handleComplaint as any).mock.calls[0][0]).toMatchObject({ kamar: 'B2', ringkasan: 'AC tidak dingin', kategori: 'berat' })
    expect(scheduleReply).toHaveBeenCalledWith('kel1', 'Siap, AC kamar B2 ya.')
  })

  it('belum cukup → ajukan pertanyaan, jangan catat keluhan', async () => {
    ;(handleComplaint as any).mockClear(); (scheduleReply as any).mockClear()
    chat.mockResolvedValue(JSON.stringify({ cukup: false, balasan_penghuni: 'Ini dari kamar mana ya kak?', butuh_owner: false, kesimpulan: null }))
    await handleFlush({ from: 'prb1', text: 'kak ada masalah', lastId: 'x2' })
    expect(handleComplaint).not.toHaveBeenCalled()
    expect(scheduleReply).toHaveBeenCalledWith('prb1', 'Ini dari kamar mana ya kak?')
  })

  it('pesan non-kos (relevan_kos=false) → DIAM: tidak balas, tidak catat', async () => {
    ;(handleComplaint as any).mockClear(); (scheduleReply as any).mockClear()
    chat.mockResolvedValue(JSON.stringify({ relevan_kos: false, cukup: true, balasan_penghuni: '', butuh_owner: false, kesimpulan: null }))
    await handleFlush({ from: 'offtopic1', text: 'Besok training jam 9 di Bojong Indah Raya ya', lastId: 'x3' })
    expect(scheduleReply).not.toHaveBeenCalled()
    expect(handleComplaint).not.toHaveBeenCalled()
  })
})
