import { describe, it, expect } from 'vitest'
import { parseMessages } from './parse.js'

function wrap(messages: any[]) {
  return { entry: [{ changes: [{ value: { messages } }] }] }
}

describe('parseMessages', () => {
  it('teks → kind text + ambil id', () => {
    const r = parseMessages(wrap([{ id: 'wamid.1', from: '628', type: 'text', text: { body: 'halo' } }]))
    expect(r[0]).toMatchObject({ id: 'wamid.1', from: '628', kind: 'text', text: 'halo', hasImage: false })
  })
  it('foto → kind image + imageId + caption', () => {
    const r = parseMessages(wrap([{ id: 'i1', from: '628', type: 'image', image: { id: 'm1', caption: 'ini' } }]))
    expect(r[0]).toMatchObject({ kind: 'image', hasImage: true, imageId: 'm1', text: 'ini' })
  })
  it('voice note → kind audio', () => {
    const r = parseMessages(wrap([{ id: 'a1', from: '628', type: 'audio', audio: { id: 'x' } }]))
    expect(r[0].kind).toBe('audio')
    expect(r[0].hasImage).toBe(false)
  })
  it('payload status (bukan pesan) → array kosong', () => {
    expect(parseMessages({ entry: [{ changes: [{ value: { statuses: [{ id: 's' }] } }] }] })).toEqual([])
  })
})
