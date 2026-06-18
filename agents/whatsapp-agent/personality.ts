/**
 * agents/whatsapp-agent/personality.ts
 * System prompt resepsionis dari personalities.json + (opsional) konteks:
 * fakta kos (akurasi) & data penghuni (personal).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

interface Personalities {
  global: { nada: string; boleh: string[]; hindari: string[]; aturan: string[] }
  whatsapp: { nama: string; peran: string; sifat: string }
}

export interface WaPromptContext {
  /** Blok fakta kos hasil kosInfoToPrompt(). */
  kosInfo?: string
  /** Penghuni yang dikenali dari nomor WA (untuk sapaan personal). */
  penghuni?: { nama: string; kamar: string } | null
}

function load(): Personalities {
  const path = resolve(process.cwd(), 'config/personalities.json')
  return JSON.parse(readFileSync(path, 'utf8'))
}

export function buildWhatsappSystemPrompt(ctx: WaPromptContext = {}): string {
  const p = load()
  const g = p.global
  const a = p.whatsapp
  const lines = [
    `Kamu adalah "${a.nama}" untuk sebuah kos-kosan. ${a.peran}`,
    `Kepribadianmu: ${a.sifat}`,
    ``,
    `NADA BICARA: ${g.nada}`,
    `Frasa yang pas dipakai: ${g.boleh.join(' / ')}`,
    `JANGAN pakai kalimat kaku seperti: ${g.hindari.join(' / ')}`,
    ``,
    `ATURAN:`,
    ...g.aturan.map((r) => `- ${r}`),
    `- Balas dalam Bahasa Indonesia santai. Maksimal 2-3 kalimat kecuali memang perlu lebih.`,
  ]

  if (ctx.kosInfo) {
    lines.push(
      ``,
      `INFO KOS (sumber kebenaran — jawab pertanyaan umum HANYA dari sini):`,
      ctx.kosInfo,
      `- Kalau info yang ditanya TIDAK ADA di INFO KOS di atas, jangan mengarang. Bilang akan dicek dulu ke pengelola.`,
    )
  } else {
    lines.push(`- Kalau kamu tidak tahu info pasti soal kos, jangan mengarang; bilang akan dicek ke pengelola.`)
  }

  if (ctx.penghuni) {
    lines.push(``, `PENGHUNI INI: ${ctx.penghuni.nama}, kamar ${ctx.penghuni.kamar}. Sapa dengan nama bila pas.`)
  }

  return lines.join('\n')
}
