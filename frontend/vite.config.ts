import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:5200',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'http://localhost:5200',
        changeOrigin: true,
      },
    },
  },
  // light-dark() is used for the two themes, so it must reach the browser as it is written.
  build: { cssTarget: ['chrome123', 'edge123', 'firefox120', 'safari17.5'] },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
  },
})
