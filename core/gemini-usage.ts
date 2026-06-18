/**
 * Meter pemakaian Gemini harian (estimasi LOKAL — Google tak punya API sisa kuota).
 * Hitung jumlah request + token (dari res.usageMetadata), reset tiap ganti tanggal (UTC),
 * disimpan ke data/gemini-usage.json agar tak hilang saat proses restart. Best-effort: tak
 * pernah melempar (monitoring tak boleh ganggu alur LLM).
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { config } from './config.js'
import { createLogger } from './logger.js'

const log = createLogger('GeminiUsage')
const FILE = resolve(process.cwd(), 'data', 'gemini-usage.json')

interface Usage { date: string; requests: number; promptTokens: number; outputTokens: number }
let state: Usage | null = null

function today(): string {
  return new Date().toISOString().slice(0, 10) // YYYY-MM-DD (UTC) — estimasi
}

function fresh(): Usage {
  return { date: today(), requests: 0, promptTokens: 0, outputTokens: 0 }
}

function load(): Usage {
  if (state) return state
  try {
    if (existsSync(FILE)) state = JSON.parse(readFileSync(FILE, 'utf8')) as Usage
  } catch { /* abaikan file rusak */ }
  if (!state) state = fresh()
  return state
}

function rollover(): void {
  const s = load()
  if (s.date !== today()) state = fresh()
}

function persist(): void {
  try {
    mkdirSync(resolve(process.cwd(), 'data'), { recursive: true })
    writeFileSync(FILE, JSON.stringify(state))
  } catch (e) {
    log.warn('Gagal simpan gemini-usage (diabaikan)', e)
  }
}

export function recordUsage(usage?: { promptTokenCount?: number; candidatesTokenCount?: number }): void {
  try {
    rollover()
    const s = load()
    s.requests += 1
    s.promptTokens += usage?.promptTokenCount ?? 0
    s.outputTokens += usage?.candidatesTokenCount ?? 0
    persist()
  } catch { /* monitoring tak boleh ganggu alur utama */ }
}

export function getUsage(): {
  date: string; requests: number; promptTokens: number; outputTokens: number; limit: number; sisa: number
} {
  rollover()
  const s = load()
  const limit = config.geminiDailyLimit
  return { date: s.date, requests: s.requests, promptTokens: s.promptTokens, outputTokens: s.outputTokens, limit, sisa: Math.max(0, limit - s.requests) }
}

/** Khusus test. */
export function _resetUsage(): void { state = null }
