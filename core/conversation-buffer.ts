/**
 * Debounce pesan teks per-penghuni. Pesan beruntun ditampung, timer "jendela diam"
 * di-reset tiap bubble baru. Saat hening, semua bubble digabung jadi satu konteks lalu
 * diserahkan ke onFlush. Ini yang menjamin bot TIDAK membalas per-bubble.
 */
export interface FlushBatch {
  from: string
  text: string
  lastId: string
}

interface Entry {
  bubbles: string[]
  lastId: string
  timer: ReturnType<typeof setTimeout>
}

export interface Buffer {
  push(from: string, text: string, id: string): void
  clear(from: string): void
}

export function createBuffer(opts: {
  quietMs: number
  onFlush: (batch: FlushBatch) => void | Promise<void>
}): Buffer {
  const entries = new Map<string, Entry>()

  function schedule(from: string): void {
    const e = entries.get(from)
    if (!e) return
    clearTimeout(e.timer)
    e.timer = setTimeout(() => {
      entries.delete(from)
      void opts.onFlush({ from, text: e.bubbles.join('\n'), lastId: e.lastId })
    }, opts.quietMs)
  }

  return {
    push(from, text, id) {
      let e = entries.get(from)
      if (!e) {
        e = { bubbles: [], lastId: id, timer: setTimeout(() => {}, 0) }
        clearTimeout(e.timer)
        entries.set(from, e)
      }
      e.bubbles.push(text)
      e.lastId = id
      schedule(from)
    },
    clear(from) {
      const e = entries.get(from)
      if (e) {
        clearTimeout(e.timer)
        entries.delete(from)
      }
    },
  }
}
