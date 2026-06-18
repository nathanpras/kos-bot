import { describe, it, expect } from 'vitest'
import { parseManagerCommand } from './commands.js'

describe('parseManagerCommand', () => {
  it('ACC pakai nomor', () => {
    expect(parseManagerCommand('selesai 2')).toEqual({ kind: 'ack', by: 'nomor', nomor: 2 })
    expect(parseManagerCommand('beres 1')).toEqual({ kind: 'ack', by: 'nomor', nomor: 1 })
    expect(parseManagerCommand('ACC 3')).toEqual({ kind: 'ack', by: 'nomor', nomor: 3 })
  })
  it('ACC pakai kamar', () => {
    expect(parseManagerCommand('selesai kamar 5')).toEqual({ kind: 'ack', by: 'kamar', kamar: '5' })
  })
  it('minta daftar', () => {
    expect(parseManagerCommand('keluhan apa aja yang belum selesai').kind).toBe('list')
    expect(parseManagerCommand('keluhan').kind).toBe('list')
    expect(parseManagerCommand('daftar keluhan').kind).toBe('list')
  })
  it('tidak dikenali', () => {
    expect(parseManagerCommand('halo').kind).toBe('unknown')
    expect(parseManagerCommand('').kind).toBe('unknown')
  })
  it('pertanyaan biasa dari manager TIDAK dibajak jadi list', () => {
    expect(parseManagerCommand('harganya berapa ya').kind).toBe('unknown')
    expect(parseManagerCommand('kamar masih ada?').kind).toBe('unknown')
    expect(parseManagerCommand('siapa yang jaga malam').kind).toBe('unknown')
  })
})
