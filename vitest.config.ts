import { defineConfig } from 'vitest/config'

// Test unit reguler (npm test). Simulasi end-to-end ada di config terpisah
// (npm run simulate) supaya output transkripnya tidak mengotori suite utama.
export default defineConfig({
  test: {
    include: ['agents/**/*.test.ts', 'core/**/*.test.ts'],
  },
})
