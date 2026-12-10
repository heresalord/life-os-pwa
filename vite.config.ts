import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'path'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.ico', 'icons/*.png'],
      manifest: {
        name: 'Kairo',
        short_name: 'Kairo',
        description: 'Capture what matters, when it matters',
        lang: 'en',
        start_url: '/',
        display: 'standalone',
        background_color: '#0a0a0a',
        theme_color: '#0a0a0a',
        orientation: 'portrait',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        skipWaiting: false,
        clientsClaim: false,
        importScripts: ['push-sw.js'],
        // Wipe caches from previous broken SW builds so stale files don't
        // cause a blank screen after a new deployment.
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          // ── Supabase REST API ────────────────────────────────────────────────
          // Use NetworkOnly so the service worker NEVER caches API responses.
          // Kairo is online-first: Supabase is the source of truth and no
          // API data is served from cache. Without this the service
          // worker's timeout could serve stale cached responses for
          // refetches triggered right after mutations, making changes
          // appear to "disappear" until the user refreshed.
          {
            urlPattern: /^https:\/\/.*\.supabase\.co\/rest\/.*/,
            handler: 'NetworkOnly',
          },
          // ── App shell (HTML) ─────────────────────────────────────────────────
          // NetworkFirst ensures the browser always loads the freshest index.html.
          // StaleWhileRevalidate was causing blank screens after new deployments:
          // the old SW served the cached (stale) HTML which referenced old JS
          // chunk filenames that no longer existed on the server → 404 → blank.
          {
            urlPattern: /\/$/,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'pages',
              networkTimeoutSeconds: 5,
            },
          },
        ],
      },
    }),
  ],
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id)) return 'vendor-react'
          if (id.includes('@supabase')) return 'vendor-supabase'
          if (id.includes('@tanstack')) return 'vendor-query'
          if (id.includes('lucide-react')) return 'vendor-icons'
          if (id.includes('date-fns')) return 'vendor-date'
          return undefined
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
