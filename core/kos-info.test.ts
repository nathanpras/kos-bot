import { describe, it, expect, beforeEach } from 'vitest'
import { loadKosInfo, kosInfoToPrompt, _clearKosInfoCache, type KosInfo } from './kos-info.js'

describe('loadKosInfo', () => {
  beforeEach(() => _clearKosInfoCache())
  it('membaca config dan mengembalikan objek sesuai skema', () => {
    const info = loadKosInfo()
    // Tidak menempel ke nilai data spesifik (data kos bisa berubah);
    // cukup pastikan field inti terisi dengan bentuk yang benar.
    expect(typeof info.wifi?.ssid).toBe('string')
    expect(info.wifi?.ssid?.length).toBeGreaterThan(0)
    expect(info.aturan?.length).toBeGreaterThan(0)
    expect(info.rekening?.length).toBeGreaterThan(0)
  })
})

describe('kosInfoToPrompt', () => {
  it('memuat fakta penting di teks prompt', () => {
    const info: KosInfo = {
      wifi: { ssid: 'NET', password: 'rahasia123' },
      alamat: 'Jl. A',
      aturan: ['Sepi jam 10'],
      faq: [{ q: 'Parkir?', a: 'Ada' }],
    }
    const s = kosInfoToPrompt(info)
    expect(s).toContain('rahasia123')
    expect(s).toContain('Jl. A')
    expect(s).toContain('Parkir?')
  })
  it('objek kosong → penanda aman', () => {
    expect(kosInfoToPrompt({})).toContain('belum diisi')
  })
})
