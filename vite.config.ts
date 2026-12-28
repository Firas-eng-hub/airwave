/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// Local previews send the same security headers as production.
const vercel = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as {
  headers: { headers: { key: string; value: string }[] }[]
}
const headers = Object.fromEntries(vercel.headers[0].headers.map(({ key, value }) => [key, value]))

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // An automatic reload could cut off a message, so updates wait for a tap.
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'favicon.ico', 'apple-touch-icon-180x180.png', 'tap.js'],
      manifest: {
        id: '/',
        name: 'Airwave',
        short_name: 'Airwave',
        description: 'Send messages between phones with sound. No internet, no Bluetooth.',
        theme_color: '#d9e4ff',
        background_color: '#d9e4ff',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'] },
    }),
  ],
  worker: { format: 'es' },
  preview: { headers },
  test: { environment: 'node', include: ['tests/**/*.test.ts'], testTimeout: 60000 },
})
