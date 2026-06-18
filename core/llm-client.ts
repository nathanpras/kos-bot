/**
 * core/llm-client.ts
 * SEMUA call ke LLM (Google Gemini) lewat sini (teks + vision).
 * Tiap agent kirim system prompt-nya sendiri untuk mendefinisikan kepribadian.
 *
 * Catatan: Gemini 2.5 adalah "thinking model". Untuk tugas kos (balasan singkat,
 * klasifikasi JSON, baca struk) kita MATIKAN thinking (thinkingBudget: 0) supaya
 * lebih cepat, lebih hemat token, dan tidak menghasilkan balasan kosong saat
 * maxTokens kecil. Antarmuka chat()/vision() sengaja dijaga sama seperti sebelumnya
 * agar agent lain tidak perlu diubah.
 */
import { GoogleGenAI } from '@google/genai'
import { config, assertConfig } from './config.js'
import { createLogger } from './logger.js'
import { recordUsage } from './gemini-usage.js'

const log = createLogger('Gemini')

let client: GoogleGenAI | null = null
function getClient(): GoogleGenAI {
  if (client) return client
  assertConfig(['gemini'])
  client = new GoogleGenAI({ apiKey: config.geminiApiKey })
  return client
}

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
}

/**
 * Percakapan teks biasa. `system` mendefinisikan kepribadian agent.
 * `messages` berisi konteks percakapan (giliran user/assistant).
 */
export async function chat(opts: {
  system: string
  messages: ChatTurn[]
  maxTokens?: number
}): Promise<string> {
  try {
    const res = await getClient().models.generateContent({
      model: config.geminiModel,
      contents: opts.messages.map((m) => ({
        // Gemini memakai peran 'user' / 'model' (bukan 'assistant').
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      config: {
        systemInstruction: opts.system,
        maxOutputTokens: opts.maxTokens ?? 1024,
        thinkingConfig: { thinkingBudget: 0 },
      },
    })
    recordUsage(res.usageMetadata)
    return (res.text ?? '').trim()
  } catch (e) {
    log.error('Gagal memanggil Gemini (chat)', e)
    throw e
  }
}

/**
 * Gemini Vision — kirim gambar (base64) + instruksi, dapat jawaban teks.
 * Dipakai Admin Agent untuk membaca foto bukti transfer.
 */
export async function vision(opts: {
  system?: string
  prompt: string
  imageBase64: string
  mediaType?: 'image/jpeg' | 'image/png' | 'image/webp'
  maxTokens?: number
}): Promise<string> {
  try {
    const res = await getClient().models.generateContent({
      model: config.geminiModel,
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType: opts.mediaType ?? 'image/jpeg', data: opts.imageBase64 } },
            { text: opts.prompt },
          ],
        },
      ],
      config: {
        ...(opts.system ? { systemInstruction: opts.system } : {}),
        maxOutputTokens: opts.maxTokens ?? 1024,
        thinkingConfig: { thinkingBudget: 0 },
      },
    })
    recordUsage(res.usageMetadata)
    return (res.text ?? '').trim()
  } catch (e) {
    log.error('Gagal memanggil Gemini (vision)', e)
    throw e
  }
}
