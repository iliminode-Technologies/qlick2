export type AnimationPreset = 'fade' | 'slide-left' | 'slide-right' | 'slide-up' | 'slide-down' | 'zoom' | 'pop' | 'bounce' | 'blur' | 'rotate' | 'flip' | 'wipe' | 'glitch' | 'elastic' | 'none'

export interface LayerAnimation {
  preset: AnimationPreset
  duration: number
  delay: number
  easing: string
  loop: boolean
}

export interface OverlayLayer {
  id: string
  name: string
  type: 'image' | 'text'
  assetId?: string
  x: number
  y: number
  width: number
  height: number
  opacity: number
  rotation: number
  visible: boolean
  locked: boolean
  zIndex: number
  text?: string
  fontSize?: number
  fontFamily?: string
  color?: string
  animation: LayerAnimation
}

export interface OverlayProject {
  id: string
  slug: string
  name: string
  description: string
  width: number
  height: number
  visible: boolean
  layers: OverlayLayer[]
  updatedAt: number
  transitionToken: number
}

export interface StudioAsset {
  id: string
  name: string
  mimeType: string
  folder: string
  blob: Blob
  createdAt: number
}

export interface RendererSnapshot {
  overlay: OverlayProject
  assets: Record<string, string>
  action?: 'enter' | 'exit' | 'reset'
  timerValue?: number
}

export interface RealtimeMessage {
  type: 'subscribe' | 'publish' | 'snapshot' | 'state'
  overlayId?: string
  overlaySlug?: string
  snapshot?: RendererSnapshot
  authToken?: string
}

export const defaultAnimation = (): LayerAnimation => ({
  preset: 'fade', duration: 0.45, delay: 0, easing: 'easeOut', loop: false,
})

export const createLayer = (type: OverlayLayer['type'], count: number): OverlayLayer => ({
  id: crypto.randomUUID(),
  name: type === 'text' ? `Text ${count}` : `Image ${count}`,
  type,
  x: type === 'text' ? 100 : 360,
  y: type === 'text' ? 100 : 202,
  width: type === 'text' ? 620 : 1200,
  height: type === 'text' ? 120 : 675,
  opacity: 1,
  rotation: 0,
  visible: true,
  locked: false,
  zIndex: count,
  ...(type === 'text' ? { text: 'Your headline', fontSize: 64, fontFamily: 'Inter, sans-serif', color: '#ffffff' } : {}),
  animation: defaultAnimation(),
})

export const createOverlay = (name = 'Untitled overlay'): OverlayProject => {
  const slugBase = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'overlay'
  const id = crypto.randomUUID()
  return { id, slug: `${slugBase}-${id.slice(0, 5)}`, name, description: '', width: 1920, height: 1080, visible: true, layers: [], updatedAt: Date.now(), transitionToken: 0 }
}