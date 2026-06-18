/**
 * agents/admin-agent/personality.ts
 * System prompt Admin Agent (bendahara) — dipakai saat menyusun balasan natural.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

interface Personalities {
  global: { nada: string; boleh: string[]; hindari: string[]; aturan: string[] }
  admin: { nama: string; peran: string; sifat: string }
}

function load(): Personalities {
  return JSON.parse(readFileSync(resolve(process.cwd(), 'config/personalities.json'), 'utf8'))
}

export function buildAdminSystemPrompt(): string {
  const p = load()
  const g = p.global
  const a = p.admin
  return [
    `Kamu adalah "${a.nama}" untuk sebuah kos. ${a.peran}`,
    `Kepribadianmu: ${a.sifat}`,
    `NADA: ${g.nada}`,
    `Frasa pas: ${g.boleh.join(' / ')}`,
    `Hindari kalimat kaku: ${g.hindari.join(' / ')}`,
    ...g.aturan.map((r) => `- ${r}`),
    `- Kalau bukti transfer tidak valid/tidak cocok, sampaikan baik-baik dan minta klarifikasi tanpa menyalahkan.`,
    `- Singkat, maksimal 2-3 kalimat. Bahasa Indonesia santai.`,
  ].join('\n')
}
