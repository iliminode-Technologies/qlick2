import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { useLocation } from 'react-router-dom'
import { createRealtimeClient } from './realtime'
import { useWorkspace } from './store'
import type { AnimationPreset, OverlayProject, RealtimeMessage, RendererSnapshot, StudioAsset } from './types'
import ShapeGraphic from './ShapeGraphic'

type AssetUrls = Record<string, string>

const initialFor = (preset: AnimationPreset) => {
  switch (preset) {
    case 'slide-left': return { opacity: 0, x: -72 }
    case 'slide-right': return { opacity: 0, x: 72 }
    case 'slide-up': return { opacity: 0, y: 72 }
    case 'slide-down': return { opacity: 0, y: -72 }
    case 'zoom': return { opacity: 0, scale: 0.72 }
    case 'pop': return { opacity: 0, scale: 0.4 }
    case 'bounce': return { opacity: 0, y: 40, scale: 0.85 }
    case 'blur': return { opacity: 0, filter: 'blur(18px)' }
    case 'rotate': return { opacity: 0, rotate: -18, scale: 0.88 }
    case 'flip': return { opacity: 0, rotateY: 90 }
    case 'wipe': return { opacity: 0, clipPath: 'inset(0 100% 0 0)' }
    case 'glitch': return { opacity: 0, x: -18, skewX: 12, filter: 'hue-rotate(70deg)' }
    case 'elastic': return { opacity: 0, scale: 0.55, y: 30 }
    case 'none': return { opacity: 1 }
    default: return { opacity: 0 }
  }
}

function useLocalAssetUrls(assets: StudioAsset[]) {
  const [urls, setUrls] = useState<AssetUrls>({})
  useEffect(() => {
    const next: AssetUrls = {}
    assets.forEach((asset) => { next[asset.id] = URL.createObjectURL(asset.blob) })
    setUrls(next)
    return () => Object.values(next).forEach(URL.revokeObjectURL)
  }, [assets])
  return urls
}

function formatTimer(seconds: number) {
  const hours = Math.floor(seconds / 3600).toString().padStart(2, '0')
  const minutes = Math.floor(seconds % 3600 / 60).toString().padStart(2, '0')
  const remainder = (seconds % 60).toString().padStart(2, '0')
  return `${hours}:${minutes}:${remainder}`
}

export default function Renderer() {
  const { pathname } = useLocation()
  const slug = pathname.match(/^\/overlay\/([^/]+)\/?$/)?.[1] ?? ''
  const projects = useWorkspace((state) => state.overlays)
  const assets = useWorkspace((state) => state.assets)
  const load = useWorkspace((state) => state.load)
  const localUrls = useLocalAssetUrls(assets)
  const [snapshot, setSnapshot] = useState<RendererSnapshot | null>(null)
  const [remoteSnapshot, setRemoteSnapshot] = useState(false)
  const [renderVisible, setRenderVisible] = useState(true)
  const [action, setAction] = useState<RendererSnapshot['action']>()
  const localProject = projects.find((item) => item.slug === slug)

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    setRemoteSnapshot(false)
    setSnapshot(null)
  }, [slug])
  useEffect(() => {
    if (remoteSnapshot || !localProject) return
    setSnapshot({ overlay: localProject, assets: {} })
    setRenderVisible(localProject.visible)
  }, [localProject, remoteSnapshot])
  useEffect(() => {
    let active = true
    let receivedRealtimeSnapshot = false
    const applySnapshot = (next: RendererSnapshot, source: 'http' | 'websocket') => {
      if (!active || next.overlay.slug !== slug) return
      if (source === 'http' && receivedRealtimeSnapshot) return
      if (source === 'websocket') receivedRealtimeSnapshot = true
      setRemoteSnapshot(true)
      setSnapshot(next)
      setAction(next.action)
      if (next.action === 'enter' || next.action === 'reset') setRenderVisible(true)
      else setRenderVisible(next.overlay.visible)
    }
    void fetch(`/api/overlays/${encodeURIComponent(slug)}`, { cache: 'no-store' })
      .then(async (response) => response.ok ? response.json() as Promise<{ snapshot: RendererSnapshot }> : null)
      .then((result) => { if (result?.snapshot) applySnapshot(result.snapshot, 'http') })
      .catch(() => undefined)
    const client = createRealtimeClient((message: RealtimeMessage) => {
      if (message.type === 'delete') {
        setRemoteSnapshot(true)
        setSnapshot(null)
        return
      }
      if (message.type !== 'snapshot' || !message.snapshot || message.snapshot.overlay.slug !== slug) return
      applySnapshot(message.snapshot, 'websocket')
    })
    client.send({ type: 'subscribe', overlaySlug: slug })
    return () => { active = false; client.close() }
  }, [slug])

  const active: OverlayProject | undefined = snapshot?.overlay ?? (remoteSnapshot ? undefined : localProject)
  if (!active) return null
  const remoteAssets = snapshot?.assets ?? {}
  return <div className="renderer-page"><div className="renderer-canvas" style={{ aspectRatio: `${active.width}/${active.height}`, width: `min(100vw, ${active.width / active.height * 100}vh)`, maxHeight: '100vh', position: 'relative', overflow: 'hidden' }}>{active.layers.filter((layer) => layer.visible).sort((a, b) => a.zIndex - b.zIndex).map((layer) => <motion.div key={`${layer.id}-${action === 'reset' ? active.transitionToken : ''}`} className="renderer-layer" initial={initialFor(layer.animation.preset)} animate={renderVisible ? { opacity: layer.opacity, x: 0, y: 0, scale: 1, rotate: layer.rotation, rotateY: 0, skewX: 0, filter: 'blur(0px)', clipPath: 'inset(0 0% 0 0)' } : initialFor(layer.animation.preset)} transition={{ duration: layer.animation.duration, delay: layer.animation.delay, ease: layer.animation.easing as never, repeat: layer.animation.loop ? Infinity : 0, repeatType: 'reverse', type: layer.animation.preset === 'elastic' || layer.animation.preset === 'bounce' ? 'spring' : 'tween' }} style={{ left: `${layer.x / active.width * 100}%`, top: `${layer.y / active.height * 100}%`, width: `${layer.width / active.width * 100}%`, height: `${layer.height / active.height * 100}%`, zIndex: layer.zIndex, position: 'absolute' }}>{layer.type === 'image' ? <img src={localUrls[layer.assetId ?? ''] ?? remoteAssets[layer.assetId ?? '']} alt="" /> : layer.type === 'shape' ? <ShapeGraphic kind={layer.shapeKind ?? 'rectangle'} fill={layer.fillColor ?? '#d4ff68'} stroke={layer.strokeColor ?? '#ffffff'} strokeWidth={layer.strokeWidth ?? 0} /> : <span style={{ fontSize: `${(layer.fontSize ?? 32) / active.width * 100}cqw`, fontFamily: layer.fontFamily, color: layer.color }}>{layer.text?.replaceAll('{{timer}}', formatTimer(snapshot?.timerValue ?? 0))}</span>}</motion.div>)}</div></div>
}