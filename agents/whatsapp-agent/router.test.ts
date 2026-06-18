import { describe, it, expect, vi } from 'vitest'

vi.mock('../../core/llm-client.js', () => ({
  chat: vi.fn(async () => '{"intent":"tanya_tagihan"}'),
}))

import { fastIntent, classifyIntent } from './router.js'

describe('fastIntent (tanpa LLM)', () => {
  it('foto + kata transfer → bukti_transfer', () => {
    expect(fastIntent({ text: 'sudah transfer kak', hasImage: true })).toBe('bukti_transfer')
  })
  it('keluhan AC → keluhan', () => {
    expect(fastIntent({ text: 'AC kamar 3 bocor', hasImage: false })).toBe('keluhan')
  })
  it('pertanyaan umum → null (perlu LLM)', () => {
    expect(fastIntent({ text: 'wifi passwordnya apa ya', hasImage: false })).toBeNull()
  })
})

describe('classifyIntent (pakai LLM saat ambigu)', () => {
  it('teks ambigu → hasil dari LLM (dimock = tanya_tagihan)', async () => {
    const intent = await classifyIntent({ text: 'tagihan bulan ini berapa ya', hasImage: false })
    expect(intent).toBe('tanya_tagihan')
  })
  it('fast-path tetap dipakai tanpa panggil LLM', async () => {
    expect(await classifyIntent({ text: 'AC bocor parah', hasImage: false })).toBe('keluhan')
  })
})
