import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const galeneTarget = env.GALENE_PROXY_TARGET || 'http://127.0.0.1:8443'
  return {
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'public',
      filename: 'sw.js',
      registerType: 'autoUpdate',
      manifest: {
        name: 'Galene Call',
        short_name: 'Galene Call',
        description: 'Private 1-to-1 voice and video calls',
        theme_color: '#0c0f12',
        background_color: '#0c0f12',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        lang: 'en',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      includeAssets: ['apple-touch-icon.png', 'icon-192.png', 'icon-512.png'],
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg}']
      }
    })
  ],
  server: {
    proxy: {
      '/api': 'http://localhost:8080',
      // Same path nginx uses in production: /galene/ws -> Galene /ws.
      // Keep the browser Host header. Galene rejects the websocket when
      // Origin's host and the Host header differ (changeOrigin would do that).
      '/galene': {
        target: galeneTarget,
        ws: true,
        rewrite: (path) => path.replace(/^\/galene/, '') || '/',
      },
    },
  },
  preview: {
    proxy: {
      '/api': 'http://localhost:8080',
      '/galene': {
        target: galeneTarget,
        ws: true,
        rewrite: (path) => path.replace(/^\/galene/, '') || '/',
      },
    },
  },
  }
})
