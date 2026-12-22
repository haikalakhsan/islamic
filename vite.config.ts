import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Hifz & Sholat',
        short_name: 'HifzSholat',
        description: 'Platform Jadwal Sholat, Mushaf Utsmani Offline & Kuis Sambung Ayat (SRS)',
        theme_color: '#047857',
        background_color: '#f8fafc',
        display: 'standalone',
      },
    }),
  ],
});
