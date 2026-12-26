import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Só no desenvolvimento: as chamadas /api vão para o servidor local
  // (node scripts/dev-api.mjs). Em produção a Vercel cuida disso.
  server: { proxy: { '/api': 'http://localhost:5198' } },
})
