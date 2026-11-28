import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(__dirname, '.') },
  },
  test: {
    environment: 'node',
    // Playwright owns e2e/. Vitest would otherwise collect *.spec.ts there and
    // fail on the missing @playwright/test runtime. Vitest's own defaults pick
    // up *.test.ts everywhere else, node_modules included in the ignore list.
    exclude: ['**/node_modules/**', '**/.next/**', '**/e2e/**', '**/.npm-cache/**', '**/test-results/**'],
  },
})
