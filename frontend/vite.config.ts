import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'path'

export default defineConfig({
  plugins: [react()],
  // Two HTML entries of the same app: attivita.html has the head of the Attività webapp
  // (manifest, Home-screen name and icon), served at /attivita (see vercel.json)
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        attivita: resolve(__dirname, 'attivita.html'),
      },
    },
  },
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://localhost:5001',
        changeOrigin: true,
      },
    },
  },
})
