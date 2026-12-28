/// <reference types="vitest" />
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { EXCHANGE_PROXY_PATH, EXCHANGE_PROXY_TARGETS } from './src/services/exchanges/proxyTargets.ts'

const exchangeProxy = Object.fromEntries(
  Object.entries(EXCHANGE_PROXY_TARGETS).map(([name, target]) => {
    const prefix = `${EXCHANGE_PROXY_PATH}/${name}`
    return [prefix, { target, changeOrigin: true, rewrite: (path: string) => path.slice(prefix.length) }]
  })
)

// https://vite.dev/config/
export default defineConfig({
  base: '/TradeWorkspace/',
  plugins: [react(), tailwindcss()],
  server: { proxy: exchangeProxy },
  preview: { proxy: exchangeProxy },
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/**/*.ts', 'src/**/*.tsx'],
    },
  },
})
