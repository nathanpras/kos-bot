import { describe, it, expect } from 'vitest'
import { DisconnectReason } from '@whiskeysockets/baileys'
import { getBotStatus, stopWhatsApp, shouldReconnect } from './whatsapp-baileys.js'

describe('lifecycle WA', () => {
  it('status awal disconnected', () => {
    expect(getBotStatus().state).toBe('disconnected')
  })
  it('stopWhatsApp aman saat belum tersambung & set disconnected', async () => {
    await stopWhatsApp()
    expect(getBotStatus().state).toBe('disconnected')
    expect(getBotStatus().connectedSince).toBeNull()
  })
})

describe('shouldReconnect', () => {
  it('tidak reconnect kalau stop disengaja', () => {
    expect(shouldReconnect(515, true)).toBe(false)
  })
  it('tidak reconnect kalau logout', () => {
    expect(shouldReconnect(DisconnectReason.loggedOut, false)).toBe(false)
  })
  it('reconnect untuk putus biasa', () => {
    expect(shouldReconnect(515, false)).toBe(true)
    expect(shouldReconnect(undefined, false)).toBe(true)
  })
})
