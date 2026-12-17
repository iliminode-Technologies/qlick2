import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const rendererRoute = (): Plugin => ({
  name: 'overlay-renderer-route',
  configureServer(server) {
    server.middlewares.use((request, _response, next) => {
      if (request.url?.split('?')[0].startsWith('/overlay/')) request.url = '/renderer.html'
      next()
    })
  },
})

export default defineConfig({
  plugins: [rendererRoute(), react(), tailwindcss()],
  server: {
    proxy: {
      '/ws': { target: 'ws://localhost:8787', ws: true },
      '/api': { target: 'http://localhost:8787' },
    },
  },
  build: {
    rollupOptions: { input: { studio: 'index.html', renderer: 'renderer.html' } },
  },
})