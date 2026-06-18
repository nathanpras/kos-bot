import { describe, it, expect, vi } from 'vitest'

const { generateContent, recordUsage } = vi.hoisted(() => {
  const generateContent = vi.fn(async () => ({
    text: 'halo',
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
  }))
  const recordUsage = vi.fn()
  return { generateContent, recordUsage }
})

vi.mock('@google/genai', () => ({ GoogleGenAI: vi.fn(() => ({ models: { generateContent } })) }))
vi.mock('./gemini-usage.js', () => ({ recordUsage }))

import { chat, vision } from './llm-client.js'

describe('llm-client mencatat pemakaian', () => {
  it('chat memanggil recordUsage dengan usageMetadata', async () => {
    recordUsage.mockClear()
    const out = await chat({ system: 's', messages: [{ role: 'user', content: 'hi' }] })
    expect(out).toBe('halo')
    expect(recordUsage).toHaveBeenCalledWith({ promptTokenCount: 10, candidatesTokenCount: 5 })
  })

  it('vision juga mencatat pemakaian', async () => {
    recordUsage.mockClear()
    await vision({ prompt: 'baca', imageBase64: 'x' })
    expect(recordUsage).toHaveBeenCalledTimes(1)
  })
})
