import express from 'express'
import { createServer } from 'node:http'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer, WebSocket } from 'ws'
import type { RealtimeMessage, RendererSnapshot } from './src/types.ts'

const root = path.dirname(fileURLToPath(import.meta.url))
const app = express()
const server = createServer(app)
const webSocketServer = new WebSocketServer({ server, path: '/ws' })
const snapshots = new Map<string, RendererSnapshot>()
const subscriptions = new WeakMap<WebSocket, Set<string>>()
const pendingSlugs = new WeakMap<WebSocket, Set<string>>()
const snapshotFile = path.join(root, '.studio-runtime', 'snapshots.json')
const controlToken = process.env.STUDIO_CONTROL_TOKEN
app.use(express.json({ limit: '1mb' }))
app.get('/api/config', (_request, response) => response.json({ authRequired: Boolean(controlToken) }))
app.get('/api/overlays/:slug', (request, response) => {
  const snapshot = [...snapshots.values()].find((item) => item.overlay.slug === request.params.slug)
  if (!snapshot) return response.status(404).json({ error: 'Overlay has not been published yet.' })
  response.setHeader('Cache-Control', 'no-store')
  return response.json({ snapshot })
})
app.post('/api/control-session', (request, response) => {
  if (!controlToken) return response.json({ ok: true, authRequired: false })
  if (request.body?.token !== controlToken) return response.status(401).json({ ok: false })
  return response.json({ ok: true, authRequired: true })
})

try {
  const stored = JSON.parse(await readFile(snapshotFile, 'utf8')) as Record<string, RendererSnapshot>
  Object.entries(stored).forEach(([id, snapshot]) => snapshots.set(id, snapshot))
} catch { /* first run */ }

const persistSnapshots = async () => {
  await mkdir(path.dirname(snapshotFile), { recursive: true })
  await writeFile(snapshotFile, JSON.stringify(Object.fromEntries(snapshots)), 'utf8')
}

webSocketServer.on('connection', (socket) => {
  subscriptions.set(socket, new Set())
  pendingSlugs.set(socket, new Set())
  socket.on('message', async (raw) => {
    let message: RealtimeMessage
    try { message = JSON.parse(raw.toString()) as RealtimeMessage } catch { return }
    if (message.type === 'subscribe' && (message.overlayId || message.overlaySlug)) {
      const match = message.overlayId
        ? [message.overlayId, snapshots.get(message.overlayId)] as const
        : [...snapshots.entries()].find(([, snapshot]) => snapshot.overlay.slug === message.overlaySlug)
      const [overlayId, snapshot] = match ?? []
      if (overlayId) subscriptions.get(socket)?.add(overlayId)
      else if (message.overlaySlug) pendingSlugs.get(socket)?.add(message.overlaySlug)
      if (snapshot && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'snapshot', overlayId, snapshot } satisfies RealtimeMessage))
      }
      return
    }
    if (message.type === 'publish' && message.overlayId && message.snapshot) {
      if (controlToken && message.authToken !== controlToken) return
      snapshots.set(message.overlayId, message.snapshot)
      for (const client of webSocketServer.clients) {
        const slugWaiters = pendingSlugs.get(client)
        if (slugWaiters?.has(message.snapshot.overlay.slug)) {
          subscriptions.get(client)?.add(message.overlayId)
          slugWaiters.delete(message.snapshot.overlay.slug)
        }
        if (client.readyState === WebSocket.OPEN && subscriptions.get(client)?.has(message.overlayId)) {
          client.send(JSON.stringify({ type: 'snapshot', overlayId: message.overlayId, snapshot: message.snapshot } satisfies RealtimeMessage))
        }
      }
      await persistSnapshots()
      return
    }
    if (message.type === 'delete' && message.overlayId) {
      if (controlToken && message.authToken !== controlToken) return
      snapshots.delete(message.overlayId)
      for (const client of webSocketServer.clients) {
        const clientSubscriptions = subscriptions.get(client)
        if (!clientSubscriptions?.delete(message.overlayId)) continue
        if (client.readyState === WebSocket.OPEN) {
          client.send(JSON.stringify({ type: 'delete', overlayId: message.overlayId } satisfies RealtimeMessage))
        }
      }
      await persistSnapshots()
    }
  })
})

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(root, 'dist')))
  app.get('/overlay/{*slug}', (_request, response) => response.sendFile(path.join(root, 'dist', 'renderer.html')))
  app.get('/{*path}', (_request, response) => response.sendFile(path.join(root, 'dist', 'index.html')))
}

const port = Number(process.env.PORT ?? (process.env.NODE_ENV === 'production' ? 4173 : 8787))
server.listen(port, '127.0.0.1', () => console.log(`Overlay studio ${process.env.NODE_ENV === 'production' ? 'and WebSocket' : 'WebSocket'} server listening on http://127.0.0.1:${port}`))