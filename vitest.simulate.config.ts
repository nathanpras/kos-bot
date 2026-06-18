import { defineConfig } from 'vitest/config'

// Simulasi end-to-end (npm run simulate). Mencetak transkrip percakapan ke konsol.
export default defineConfig({
  test: {
    include: ['tools/**/*.test.ts'],
  },
})
