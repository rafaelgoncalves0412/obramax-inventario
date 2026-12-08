import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['logos/hmy-logo.png', 'logos/hmy-logo-white.png', 'logos/obramax-logo.jpg'],
      manifest: {
        name: 'Inventário Obramax - HMY',
        short_name: 'Inv. Obramax',
        description: 'Aplicativo de contagem e controle de inventário Obramax / HMY',
        theme_color: '#002855',
        background_color: '#f8fafc',
        display: 'standalone',
        lang: 'pt-BR',
        icons: [
          {
            src: 'logos/hmy-logo.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'logos/hmy-logo.png',
            sizes: '512x512',
            type: 'image/png',
          },
        ],
      },
    }),
  ],
  test: {
    environment: 'jsdom',
  },
});
