import { describe, it, expect } from 'vitest'
import { umurHari, keluhanBelumSelesai, buildReminderDigest } from './reminder.js'
import type { Maintenance } from '../../core/types.js'

function m(over: Partial<Maintenance>): Maintenance {
  return {
    id: 'm1', kamar: '3', deskripsi: 'AC tidak dingin', status: 'open',
    prioritas: 'high', tgl: '2026-06-10', property_id: 'p1', ...over,
  }
}

describe('umurHari', () => {
  it('menghitung selisih hari dari tgl ke acuan', () => {
    expect(umurHari('2026-06-10', new Date('2026-06-15T08:00:00Z'))).toBe(5)
  })
  it('tidak pernah negatif', () => {
    expect(umurHari('2026-06-20', new Date('2026-06-15T08:00:00Z'))).toBe(0)
  })
})

describe('keluhanBelumSelesai', () => {
  it('hanya open/in_progress, urut prioritas lalu tertua', () => {
    const items = [
      m({ id: 'a', prioritas: 'low', tgl: '2026-06-01', status: 'open' }),
      m({ id: 'b', prioritas: 'high', tgl: '2026-06-12', status: 'in_progress' }),
      m({ id: 'c', prioritas: 'high', tgl: '2026-06-05', status: 'open' }),
      m({ id: 'd', prioritas: 'low', tgl: '2026-06-02', status: 'selesai' }),
    ]
    const out = keluhanBelumSelesai(items)
    expect(out.map((x) => x.id)).toEqual(['c', 'b', 'a'])
  })
})

describe('buildReminderDigest', () => {
  it('null saat tidak ada keluhan terbuka', () => {
    expect(buildReminderDigest([m({ status: 'selesai' })]).teks).toBeNull()
  })
  it('teks bernomor memuat kamar, masalah, dan umur', () => {
    const r = buildReminderDigest([m({ kamar: '5', deskripsi: 'AC mati', tgl: '2026-06-10' })], new Date('2026-06-15T08:00:00Z'))
    expect(r.urutan).toHaveLength(1)
    expect(r.teks).toContain('1.')
    expect(r.teks).toContain('Kamar 5')
    expect(r.teks).toContain('AC mati')
    expect(r.teks).toContain('5 hari')
  })
})
