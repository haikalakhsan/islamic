import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,json}'],
        runtimeCaching: [
          {
            urlPattern: /\/data\/.*\.json$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'static-datasets-cache',
            },
          },
          {
            urlPattern: /\/fonts\/.*\.(woff2|ttf)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'quran-fonts-cache',
            },
          },
        ],
      },
      manifest: {
        name: 'Hifz & Sholat',
        short_name: 'HifzSholat',
        description: 'Platform Jadwal Sholat, Mushaf Utsmani Offline, Kitab Kuning & Kuis Sambung Ayat (SRS)',
        theme_color: '#047857',
        background_color: '#f8fafc',
        display: 'standalone',
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          tesseract: ['tesseract.js'],
        },
      },
    },
  },
});
