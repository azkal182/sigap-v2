/// <reference types="vitest/config" />
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
const backendOrigin =
  process.env.SIGAP_BACKEND_ORIGIN ?? 'http://127.0.0.1:3001'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  css: {
    postcss: {
      plugins: [],
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    host: '127.0.0.1',
    proxy: {
      '/health': backendOrigin,
      '/api': backendOrigin,
    },
  },
  preview: {
    host: '127.0.0.1',
    proxy: {
      '/health': backendOrigin,
      '/api': backendOrigin,
    },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /node_modules\/(react|react-dom|react-router)\// },
            { name: 'vendor-ui', test: /node_modules\/(@base-ui|lucide-react|class-variance-authority)\// },
            { name: 'vendor-forms', test: /node_modules\/(react-hook-form|@hookform|zod)\// },
            { name: 'feature-attendance', test: /src\/features\/attendance\// },
            { name: 'feature-academic', test: /src\/features\/(academic|teaching|students)\// },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
    restoreMocks: true,
  },
})
