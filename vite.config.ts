import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './' => GitHub Pages'te (alt dizin dahil) sorunsuz çalışır.
export default defineConfig({
  base: './',
  plugins: [react()],
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'] },
})
