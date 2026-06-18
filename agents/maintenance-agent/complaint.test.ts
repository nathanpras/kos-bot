import { describe, it, expect } from 'vitest'
import { heuristicClassify, detectKamar, prioritasOf } from './complaint-handler.js'

describe('detectKamar', () => {
  it('menemukan nomor kamar dari berbagai format', () => {
    expect(detectKamar('AC kamar 3 mati')).toBe('3')
    expect(detectKamar('kmr 12 bocor')).toBe('12')
    expect(detectKamar('di kamar 4B lampunya mati')).toBe('4B')
  })
  it('null kalau tidak ada nomor kamar', () => {
    expect(detectKamar('lampu mati')).toBeNull()
  })
})

describe('heuristicClassify', () => {
  it('berat untuk AC tidak dingin', () => {
    const c = heuristicClassify('kak AC kamar 3 tidak dingin')
    expect(c.kategori).toBe('berat')
    expect(c.kamar).toBe('3')
  })
  it('berat untuk kebocoran', () => {
    expect(heuristicClassify('ada kebocoran di kamar mandi').kategori).toBe('berat')
  })
  it('ringan untuk lampu mati', () => {
    expect(heuristicClassify('lampu kamar saya mati').kategori).toBe('ringan')
  })
  it('ringan untuk kunci seret', () => {
    expect(heuristicClassify('kunci pintu agak seret').kategori).toBe('ringan')
  })
})

describe('prioritasOf', () => {
  it('berat → high, ringan → low', () => {
    expect(prioritasOf('berat')).toBe('high')
    expect(prioritasOf('ringan')).toBe('low')
  })
})
