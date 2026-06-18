/**
 * core/logger.ts
 * Logger sederhana berprefiks nama agent, supaya mudah lacak siapa melakukan apa.
 * Contoh output: [WA-Agent] 14:03:21  Pesan masuk dari 628123...
 */

type Level = 'info' | 'warn' | 'error' | 'debug'

const COLORS: Record<Level, string> = {
  info: '\x1b[36m', // cyan
  warn: '\x1b[33m', // yellow
  error: '\x1b[31m', // red
  debug: '\x1b[90m', // grey
}
const RESET = '\x1b[0m'

function ts(): string {
  return new Date().toISOString().slice(11, 19)
}

export function createLogger(agentName: string) {
  function out(level: Level, msg: string, extra?: unknown) {
    const color = COLORS[level]
    const line = `${color}[${agentName}]${RESET} ${ts()}  ${msg}`
    const fn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log
    if (extra !== undefined) fn(line, extra)
    else fn(line)
  }
  return {
    info: (msg: string, extra?: unknown) => out('info', msg, extra),
    warn: (msg: string, extra?: unknown) => out('warn', msg, extra),
    error: (msg: string, extra?: unknown) => out('error', msg, extra),
    debug: (msg: string, extra?: unknown) => out('debug', msg, extra),
  }
}

export type Logger = ReturnType<typeof createLogger>
