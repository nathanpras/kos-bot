import { describe, it, expect } from 'vitest'
import { buildWhatsappSystemPrompt } from './personality.js'

describe('buildWhatsappSystemPrompt', () => {
  it('menyuntik info kos + konteks penghuni', () => {
    const p = buildWhatsappSystemPrompt({
      kosInfo: 'Wifi: SSID NET, password rahasia123',
      penghuni: { nama: 'Budi', kamar: '3' },
    })
    expect(p).toContain('rahasia123')
    expect(p).toContain('Budi')
    expect(p).toContain('kamar 3')
    expect(p).toContain('jangan mengarang')
  })
  it('tetap valid tanpa konteks', () => {
    const p = buildWhatsappSystemPrompt()
    expect(p.length).toBeGreaterThan(0)
    expect(p).not.toContain('undefined')
  })
})
