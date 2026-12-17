import { create } from 'zustand'
import { readAssets, readOverlays, removeAsset, removeOverlay, saveAsset, saveOverlay } from './db'
import { createRealtimeClient } from './realtime'
import { getImageMimeType } from './assets'
import { createOverlay, createLayer, type OverlayLayer, type OverlayProject, type StudioAsset } from './types'

const pendingSaves = new Map<string, ReturnType<typeof setTimeout>>()
const pendingPublishes = new Map<string, ReturnType<typeof setTimeout>>()
const dataUrlCache = new Map<string, Promise<string>>()
let realtime: ReturnType<typeof createRealtimeClient> | null = null
let loadTask: Promise<void> | null = null

const blobToDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result))
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(blob)
})

const queueSave = (overlay: OverlayProject) => {
  const previous = pendingSaves.get(overlay.id)
  if (previous) clearTimeout(previous)
  pendingSaves.set(overlay.id, setTimeout(() => {
    pendingSaves.delete(overlay.id)
    void saveOverlay(overlay)
  }, 160))
}

const queuePublish = (overlay: OverlayProject, assets: StudioAsset[], isCurrent: () => boolean = () => true) => {
  const previous = pendingPublishes.get(overlay.id)
  if (previous) clearTimeout(previous)
  pendingPublishes.set(overlay.id, setTimeout(async () => {
    pendingPublishes.delete(overlay.id)
    if (!isCurrent()) return
    if (typeof window === 'undefined') return
    realtime ??= createRealtimeClient(() => {}, sessionStorage.getItem('frameforge-control-token') ?? undefined)
    const data = await Promise.all(assets.map(async (asset) => {
      let payload = dataUrlCache.get(asset.id)
      if (!payload) { payload = blobToDataUrl(asset.blob); dataUrlCache.set(asset.id, payload) }
      return [asset.id, await payload] as const
    }))
    if (!isCurrent()) return
    realtime?.send({ type: 'publish', overlayId: overlay.id, snapshot: { overlay, assets: Object.fromEntries(data) } })
  }, 180))
}

interface WorkspaceState {
  overlays: OverlayProject[]
  assets: StudioAsset[]
  loaded: boolean
  load: () => Promise<void>
  publishAll: () => void
  create: (name?: string) => OverlayProject
  update: (id: string, patch: Partial<OverlayProject>) => void
  delete: (id: string) => void
  addLayer: (overlayId: string, layer: OverlayLayer) => void
  updateLayer: (overlayId: string, layerId: string, patch: Partial<OverlayLayer>) => void
  deleteLayer: (overlayId: string, layerId: string) => void
  addAsset: (file: File, folder?: string) => Promise<StudioAsset>
  renameAsset: (id: string, name: string) => void
  moveAsset: (id: string, folder: string) => void
  deleteAsset: (id: string) => void
}

const seededOverlays = (): OverlayProject[] => {
  const main = createOverlay('Main broadcast')
  main.description = 'A clean broadcast canvas for your stream.'
  main.layers = [
    { ...createLayer('text', 1), name: 'Live badge', text: 'LIVE', x: 88, y: 58, width: 250, height: 90, fontSize: 42, color: '#f5f4f2' },
    { ...createLayer('text', 2), name: 'Stream title', text: 'YOUR SHOW STARTS HERE', x: 88, y: 910, width: 900, height: 90, fontSize: 44, color: '#f5f4f2' },
  ]
  const lower = createOverlay('Lower third')
  lower.description = 'Name and title graphic for on-air guests.'
  lower.layers = [{ ...createLayer('text', 1), name: 'Guest name', text: 'YOUR NAME', x: 100, y: 850, width: 720, height: 120, fontSize: 68, color: '#f5f4f2', animation: { ...createLayer('text', 1).animation, preset: 'slide-left' } }]
  const webcam = createOverlay('Webcam frame')
  webcam.description = 'A minimal corner frame ready for your camera composition.'
  return [main, lower, webcam]
}

export const useWorkspace = create<WorkspaceState>((set, get) => ({
  overlays: [], assets: [], loaded: false,
  publishAll() {
    const { overlays, assets } = get()
    overlays.forEach((overlay) => queuePublish(overlay, assets, () => get().overlays.some((item) => item.id === overlay.id)))
  },
  load() {
    if (get().loaded) return Promise.resolve()
    if (loadTask) return loadTask
    loadTask = (async () => {
      let overlays = await readOverlays()
      if (!overlays.length) {
        overlays = seededOverlays()
        await Promise.all(overlays.map(saveOverlay))
      }
      const assets = await readAssets()
      set({ overlays, assets, loaded: true })
    })().finally(() => { loadTask = null })
    return loadTask
  },
  create(name) {
    const overlay = createOverlay(name)
    set((state) => ({ overlays: [overlay, ...state.overlays] }))
    void saveOverlay(overlay)
    return overlay
  },
  update(id, patch) {
    const overlay = get().overlays.find((item) => item.id === id)
    if (!overlay) return
    const updated = { ...overlay, ...patch, updatedAt: Date.now() }
    set((state) => ({ overlays: state.overlays.map((item) => item.id === id ? updated : item) }))
    queueSave(updated)
    queuePublish(updated, get().assets, () => get().overlays.some((item) => item.id === id))
  },
  delete(id) {
    const pendingSave = pendingSaves.get(id)
    if (pendingSave) clearTimeout(pendingSave)
    pendingSaves.delete(id)
    const pendingPublish = pendingPublishes.get(id)
    if (pendingPublish) clearTimeout(pendingPublish)
    pendingPublishes.delete(id)
    set((state) => ({ overlays: state.overlays.filter((item) => item.id !== id) }))
    void removeOverlay(id)
    if (typeof window !== 'undefined') {
      realtime ??= createRealtimeClient(() => {}, sessionStorage.getItem('frameforge-control-token') ?? undefined)
      realtime.send({ type: 'delete', overlayId: id })
    }
  },
  addLayer(overlayId, layer) {
    const overlay = get().overlays.find((item) => item.id === overlayId)
    if (overlay) get().update(overlayId, { layers: [...overlay.layers, layer] })
  },
  updateLayer(overlayId, layerId, patch) {
    const overlay = get().overlays.find((item) => item.id === overlayId)
    if (overlay) get().update(overlayId, { layers: overlay.layers.map((layer) => layer.id === layerId ? { ...layer, ...patch } : layer) })
  },
  deleteLayer(overlayId, layerId) {
    const overlay = get().overlays.find((item) => item.id === overlayId)
    if (overlay) get().update(overlayId, { layers: overlay.layers.filter((layer) => layer.id !== layerId) })
  },
  async addAsset(file, folder = 'Imported') {
    await get().load()
    const mimeType = getImageMimeType(file)
    if (!mimeType) throw new Error(`Unsupported image format: ${file.name}`)
    const asset: StudioAsset = { id: crypto.randomUUID(), name: file.name, mimeType, folder, blob: file, createdAt: Date.now() }
    await saveAsset(asset)
    set((state) => ({ assets: [asset, ...state.assets] }))
    return asset
  },
  renameAsset(id, name) {
    const asset = get().assets.find((item) => item.id === id)
    if (!asset) return
    const updated = { ...asset, name }
    set((state) => ({ assets: state.assets.map((item) => item.id === id ? updated : item) }))
    void saveAsset(updated)
  },
  moveAsset(id, folder) {
    const asset = get().assets.find((item) => item.id === id)
    if (!asset) return
    const updated = { ...asset, folder }
    set((state) => ({ assets: state.assets.map((item) => item.id === id ? updated : item) }))
    void saveAsset(updated)
  },
  deleteAsset(id) {
    set((state) => ({ assets: state.assets.filter((item) => item.id !== id) }))
    void removeAsset(id)
  },
}))