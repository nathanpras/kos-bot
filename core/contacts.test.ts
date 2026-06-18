import { describe, it, expect, beforeEach } from 'vitest'
import { parseKamar, rememberContact, contactName, _resetContacts } from './contacts.js'

describe('parseKamar', () => {
  it('ambil token kamar di depan', () => {
    expect(parseKamar('B2 Heni')).toBe('B2')
    expect(parseKamar('23 Raffles')).toBe('23')
    expect(parseKamar('A12 Budi')).toBe('A12')
  })
  it('fallback token kamar di belakang', () => {
    expect(parseKamar('RafflesKos 23')).toBe('23')
  })
  it('null kalau tak ada token kamar', () => {
    expect(parseKamar('Heni')).toBeNull()
    expect(parseKamar('Pak RT')).toBeNull()
    expect(parseKamar(undefined)).toBeNull()
  })
})

describe('contacts map', () => {
  beforeEach(() => _resetContacts())
  it('lookup nama via lid maupun nomor', () => {
    rememberContact({ id: '132@lid', lid: '132@lid', phoneNumber: '628111@s.whatsapp.net', name: 'B2 Heni' })
    expect(contactName('132')).toBe('B2 Heni')
    expect(contactName('628111')).toBe('B2 Heni')
    expect(contactName('132@lid')).toBe('B2 Heni')
  })
  it('abaikan kontak tanpa name (pushName tidak dipakai)', () => {
    rememberContact({ id: '999@s.whatsapp.net', notify: 'Orang Asing' } as any)
    expect(contactName('999')).toBeUndefined()
  })
})
