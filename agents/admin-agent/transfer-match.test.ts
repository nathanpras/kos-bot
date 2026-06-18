import { describe, it, expect } from 'vitest'
import { matchTransfer, mungkinDuplikat } from './index.js'
import type { TransferData } from './transfer-verifier.js'
import type { Tagihan } from '../../core/types.js'

function tagihan(over: Partial<Tagihan>): Tagihan {
  return {
    id: 't1',
    penghuni: 'Budi',
    kamar: '3',
    bulan: 'Juni 2026',
    jumlah: 750000,
    status: 'belum',
    property_id: 'p1',
    createdAt: '2026-06-01',
    ...over,
  }
}

function data(over: Partial<TransferData>): TransferData {
  return {
    is_bukti_transfer: true,
    nominal: 750000,
    nama_pengirim: 'Budi',
    bank_tujuan: 'BCA',
    tanggal: '14 Jun 2026',
    status_transaksi: 'Berhasil',
    ...over,
  }
}

describe('matchTransfer', () => {
  it('auto-lunas saat nominal cocok persis dengan satu tagihan', () => {
    const r = matchTransfer(data({}), [tagihan({})])
    expect(r.decision).toBe('auto_lunas')
    expect(r.tagihan?.id).toBe('t1')
  })

  it('cocok dengan sisa tagihan (sudah bayar sebagian)', () => {
    const t = tagihan({ jumlah: 750000, jumlah_bayar: 500000, status: 'kurang' })
    const r = matchTransfer(data({ nominal: 250000 }), [t])
    expect(r.decision).toBe('auto_lunas')
  })

  it('not_bukti saat bukan bukti transfer', () => {
    expect(matchTransfer(data({ is_bukti_transfer: false }), [tagihan({})]).decision).toBe('not_bukti')
  })

  it('ambiguous saat nominal tidak terbaca', () => {
    expect(matchTransfer(data({ nominal: null }), [tagihan({})]).decision).toBe('ambiguous')
  })

  it('no_match saat tidak ada tagihan belum lunas', () => {
    expect(matchTransfer(data({}), []).decision).toBe('no_match')
  })

  it('ambiguous saat nominal tidak sama dengan tagihan manapun', () => {
    const r = matchTransfer(data({ nominal: 999000 }), [tagihan({})])
    expect(r.decision).toBe('ambiguous')
  })

  it('ambiguous saat nominal cocok dengan >1 tagihan', () => {
    const r = matchTransfer(data({ nominal: 750000 }), [
      tagihan({ id: 'a', bulan: 'Mei 2026' }),
      tagihan({ id: 'b', bulan: 'Juni 2026' }),
    ])
    expect(r.decision).toBe('ambiguous')
  })

  it('auto_partial saat nominal lebih kecil dari sisa tepat satu tagihan', () => {
    const r = matchTransfer(data({ nominal: 300000 }), [tagihan({ jumlah: 750000 })])
    expect(r.decision).toBe('auto_partial')
    expect(r.tagihan?.id).toBe('t1')
  })

  it('ambiguous saat pembayaran sebagian cocok ke >1 tagihan', () => {
    const r = matchTransfer(data({ nominal: 300000 }), [
      tagihan({ id: 'a', jumlah: 750000 }),
      tagihan({ id: 'b', jumlah: 800000 }),
    ])
    expect(r.decision).toBe('ambiguous')
  })

  it('ambiguous saat overpay (nominal lebih besar dari semua sisa)', () => {
    const r = matchTransfer(data({ nominal: 900000 }), [tagihan({ jumlah: 750000 })])
    expect(r.decision).toBe('ambiguous')
  })
})

describe('mungkinDuplikat', () => {
  it('true saat tagihan sudah dibayar di tgl sama dgn nominal sama/lebih', () => {
    const t = tagihan({ jumlah_bayar: 300000, tgl: '2026-06-15' })
    expect(mungkinDuplikat(t, 300000, '2026-06-15')).toBe(true)
  })
  it('false saat tanggal beda', () => {
    const t = tagihan({ jumlah_bayar: 300000, tgl: '2026-06-14' })
    expect(mungkinDuplikat(t, 300000, '2026-06-15')).toBe(false)
  })
  it('false saat belum ada pembayaran cukup', () => {
    const t = tagihan({ jumlah_bayar: 0, tgl: '2026-06-15' })
    expect(mungkinDuplikat(t, 300000, '2026-06-15')).toBe(false)
  })
  it('false saat tgl tagihan belum diisi (belum pernah dibayar)', () => {
    const t = tagihan({ jumlah_bayar: undefined })
    expect(mungkinDuplikat(t, 300000, '2026-06-15')).toBe(false)
  })
})
