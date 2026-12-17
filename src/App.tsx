import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent, type PointerEvent } from 'react'
import { Link, NavLink, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Activity, ArrowDown, ArrowLeft, ArrowUp, ArrowUpRight, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Clapperboard, Copy, Download, Eye, EyeOff, FileImage, FolderOpen, Grid2X2, ImagePlus, Import, Layers3, LayoutDashboard, Link2, LockKeyhole, MonitorPlay, MoreHorizontal, Move, Play, Plus, Redo2, RotateCcw, Search, Settings2, SlidersHorizontal, Sparkles, Square, Trash2, Type, Undo2, Upload, Video, WandSparkles, X, Zap } from 'lucide-react'
import { createRealtimeClient } from './realtime'
import { useWorkspace } from './store'
import { getImageMimeType } from './assets'
import { fitImageToCanvas, resizeFromCorner, type ResizeCorner } from './editorGeometry'
import { createLayer, type AnimationPreset, type OverlayLayer, type OverlayProject, type RendererSnapshot, type ShapeKind, type StudioAsset } from './types'
import ShapeGraphic from './ShapeGraphic'

type AssetUrls = Record<string, string>
const supportedFormats = '.png,.svg,.jpg,.jpeg,.webp'
const presetNames: AnimationPreset[] = ['fade', 'slide-left', 'slide-right', 'slide-up', 'slide-down', 'zoom', 'pop', 'bounce', 'blur', 'wipe', 'flip', 'rotate', 'glitch', 'elastic', 'none']
const OverlayRenderer = lazy(() => import('./Renderer'))

function useAssetUrls(assets: StudioAsset[]) {
  const [urls, setUrls] = useState<AssetUrls>({})
  useEffect(() => {
    const next: AssetUrls = {}
    assets.forEach((asset) => { next[asset.id] = URL.createObjectURL(asset.blob) })
    setUrls(next)
    return () => Object.values(next).forEach(URL.revokeObjectURL)
  }, [assets])
  return urls
}

function App() {
  const load = useWorkspace((state) => state.load)
  useEffect(() => { void load().then(() => useWorkspace.getState().publishAll()) }, [load])
  return <Routes>
    <Route path="/overlay/:slug" element={<Suspense fallback={null}><OverlayRenderer /></Suspense>} />
    <Route path="/" element={<StudioLayout><Dashboard /></StudioLayout>} />
    <Route path="/editor/:id" element={<StudioLayout><Editor /></StudioLayout>} />
    <Route path="/control" element={<StudioLayout><ControlPanel /></StudioLayout>} />
    <Route path="/assets" element={<StudioLayout><AssetsPage /></StudioLayout>} />
    <Route path="/obs" element={<StudioLayout><ObsPage /></StudioLayout>} />
    <Route path="*" element={<StudioLayout><Dashboard /></StudioLayout>} />
  </Routes>
}

function StudioLayout({ children }: { children: React.ReactNode }) {
  const projects = useWorkspace((state) => state.overlays)
  return <div className="app-shell">
    <aside className="sidebar">
      <Link to="/" className="brand"><span className="brand-mark"><Clapperboard size={17} /></span><span>frameforge<span className="brand-sub">OVERLAY STUDIO</span></span></Link>
      <div className="workspace-switch"><span className="workspace-dot" /><span>Local workspace</span><ChevronDown size={14} /></div>
      <div className="nav-caption">WORKSPACE</div>
      <nav className="main-nav">
        <NavLink to="/" end><LayoutDashboard size={17} />Overview</NavLink>
        <NavLink to="/control"><SlidersHorizontal size={17} />Live controls<span className="live-dot" /></NavLink>
        <NavLink to="/assets"><FileImage size={17} />Asset library</NavLink>
        <NavLink to="/obs"><MonitorPlay size={17} />OBS integration</NavLink>
      </nav>
      <div className="nav-caption project-caption"><span>YOUR OVERLAYS</span><span className="tiny-count">{projects.length}</span></div>
      <nav className="project-nav">{projects.slice(0, 7).map((project) => <NavLink key={project.id} to={`/editor/${project.id}`} title={project.name}><span className="project-icon"><Square size={13} /></span><span className="truncate">{project.name}</span></NavLink>)}</nav>
      <div className="sidebar-bottom"><div className="local-card"><div className="local-icon"><LockKeyhole size={15} /></div><div><strong>Private by design</strong><span>Your projects stay on this device.</span></div></div><div className="profile-row"><div className="avatar">F</div><div className="profile-copy"><strong>Local studio</strong><span>Offline workspace</span></div><MoreHorizontal size={17} /></div></div>
    </aside>
    <main className="main-content">{children}</main>
  </div>
}

function PageHeader({ eyebrow, title, description, actions }: { eyebrow: string; title: string; description?: string; actions?: React.ReactNode }) {
  return <header className="page-header"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{description && <p>{description}</p>}</div>{actions && <div className="header-actions">{actions}</div>}</header>
}

const blobToDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result))
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(blob)
})

async function exportWorkspace() {
  const { overlays, assets } = useWorkspace.getState()
  const backup = {
    format: 'frameforge-backup', version: 1, exportedAt: new Date().toISOString(), overlays,
    assets: await Promise.all(assets.map(async ({ blob, ...asset }) => ({ ...asset, dataUrl: await blobToDataUrl(blob) }))),
  }
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }))
  const anchor = document.createElement('a')
  anchor.href = url; anchor.download = `frameforge-backup-${new Date().toISOString().slice(0, 10)}.json`; anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function importWorkspace(file: File) {
  await useWorkspace.getState().load()
  if (getImageMimeType(file)) {
    await useWorkspace.getState().addAsset(file)
    alert(`${file.name} was added to your asset library. Open an overlay editor to place it.`)
    return
  }
  if (file.type !== 'application/json' && !file.name.toLowerCase().endsWith('.json')) {
    throw new Error('Choose a PNG, SVG, JPG, or WebP graphic, or a Frameforge .json workspace backup.')
  }
  let backup: { format?: string; overlays?: OverlayProject[]; assets?: Array<{ id: string; name: string; mimeType: string; folder: string; dataUrl: string }> }
  try {
    backup = JSON.parse(await file.text()) as typeof backup
  } catch {
    throw new Error('This JSON file could not be read. Choose a valid Frameforge workspace backup.')
  }
  if (backup.format !== 'frameforge-backup' || !Array.isArray(backup.overlays) || !Array.isArray(backup.assets)) throw new Error('This is not a Frameforge workspace backup.')
  const { addAsset, create, update } = useWorkspace.getState()
  const remappedAssets = new Map<string, string>()
  for (const asset of backup.assets) {
    if (!asset.id || !asset.name || !asset.dataUrl?.startsWith('data:image/')) continue
    const blob = await (await fetch(asset.dataUrl)).blob()
    const added = await addAsset(new File([blob], asset.name, { type: asset.mimeType || blob.type }), asset.folder || 'Imported')
    remappedAssets.set(asset.id, added.id)
  }
  for (const overlay of backup.overlays) {
    if (!overlay || typeof overlay.name !== 'string' || !Number.isFinite(overlay.width) || !Number.isFinite(overlay.height) || !Array.isArray(overlay.layers)) continue
    const created = create(overlay.name)
    update(created.id, {
      ...overlay, id: created.id, slug: created.slug, updatedAt: Date.now(),
      layers: overlay.layers.map((layer) => ({ ...layer, assetId: layer.assetId ? remappedAssets.get(layer.assetId) ?? layer.assetId : undefined })),
    })
  }
}

function Dashboard() {
  const projects = useWorkspace((state) => state.overlays)
  const create = useWorkspace((state) => state.create)
  const assets = useWorkspace((state) => state.assets)
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [showCreate, setShowCreate] = useState(false)
  const importRef = useRef<HTMLInputElement>(null)
  const filtered = projects.filter((project) => project.name.toLowerCase().includes(query.toLowerCase()))
  const addProject = (name = 'Untitled overlay') => { const project = create(name); navigate(`/editor/${project.id}`) }
  return <div className="page dashboard-page">
    <div className="dashboard-topline"><span><span className="online-dot" /> All systems ready</span><span className="local-label"><LockKeyhole size={12} />LOCAL ONLY</span></div>
    <PageHeader eyebrow="YOUR CREATIVE WORKSPACE" title="Good to see you." description="Design, compose and take your overlays live." actions={<><button className="button button-quiet backup-button" onClick={() => importRef.current?.click()}><Import size={14} />Import</button><button className="button button-quiet backup-button" onClick={() => void exportWorkspace()}><Download size={14} />Backup</button><button className="button button-primary" onClick={() => setShowCreate(true)}><Plus size={16} />New overlay</button></>} />
    <input ref={importRef} hidden type="file" accept={`application/json,.json,${supportedFormats}`} onChange={(event) => { const file = event.target.files?.[0]; if (file) void importWorkspace(file).catch((error: unknown) => alert(error instanceof Error ? error.message : 'Import failed.')); event.target.value = '' }} />
    <section className="hero-banner"><div className="hero-copy"><span className="hero-overline"><Sparkles size={13} /> YOUR BROADCAST, REIMAGINED</span><h2>Make every frame<br />feel <em>like yours.</em></h2><p>A focused space for the graphics that bring your stream to life.</p><button className="button button-light" onClick={() => addProject()}><Plus size={15} />Start a new overlay <ArrowUpRight size={14} /></button></div><div className="hero-art" aria-hidden="true"><div className="art-glow" /><div className="art-window"><div className="art-top"><span /><span /><span /><i>FRAME 01 / LIVE</i></div><div className="art-stage"><div className="art-guide" /><div className="art-title">YOUR<br /><b>STORY.</b></div><div className="art-lower"><span className="art-live" />ON AIR <i>────────</i></div><div className="art-corner" /></div></div><div className="art-badge"><Activity size={14} /> 60 FPS <b>●</b></div></div></section>
    <section className="stats-row"><div className="stat-card"><span className="stat-icon violet"><Layers3 size={16} /></span><div><span>OVERLAYS</span><strong>{String(projects.length).padStart(2, '0')}</strong></div><span className="stat-note">In your studio</span></div><div className="stat-card"><span className="stat-icon orange"><ImagePlus size={16} /></span><div><span>ASSETS</span><strong>{String(assets.length).padStart(2, '0')}</strong></div><span className="stat-note">Ready to use</span></div><div className="stat-card"><span className="stat-icon green"><Activity size={16} /></span><div><span>CONNECTION</span><strong className="status-good">All clear</strong></div><span className="stat-note">Local WebSocket</span></div></section>
    <section className="project-section"><div className="section-heading"><div><h2>Your overlays <span>{projects.length}</span></h2><p>Pick up where you left off.</p></div><div className="section-tools"><label className="search-box"><Search size={14} /><input placeholder="Find an overlay..." value={query} onChange={(event) => setQuery(event.target.value)} /></label><button className="icon-button" title="New overlay" onClick={() => setShowCreate(true)}><Plus size={16} /></button></div></div>
      <div className="overlay-grid">{filtered.map((project, index) => <OverlayCard key={project.id} project={project} index={index} />)}<button className="new-project-card" onClick={() => setShowCreate(true)}><span className="new-project-icon"><Plus size={18} /></span><strong>Create something new</strong><span>Start with a blank 1920 × 1080 canvas</span><span className="new-project-arrow"><ArrowUpRight size={15} /></span></button></div>
    </section>
    <section className="quick-row"><Link to="/assets" className="quick-card"><span className="quick-icon"><FileImage size={17} /></span><span><strong>Asset library</strong><small>Bring your Photoshop exports into the studio.</small></span><ChevronRight size={15} /></Link><Link to="/obs" className="quick-card"><span className="quick-icon"><MonitorPlay size={17} /></span><span><strong>Ready for OBS</strong><small>Connect a transparent browser source.</small></span><ChevronRight size={15} /></Link></section>
    <CreateModal open={showCreate} onClose={() => setShowCreate(false)} onCreate={addProject} />
  </div>
}

function OverlayCard({ project, index }: { project: OverlayProject; index: number }) {
  const deleteProject = useWorkspace((state) => state.delete)
  const navigate = useNavigate()
  const thumbnailThemes = ['thumb-amber', 'thumb-sage', 'thumb-violet', 'thumb-blue']
  return <motion.article className="overlay-card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.045 }}>
    <button className={`project-thumbnail ${thumbnailThemes[index % thumbnailThemes.length]}`} onClick={() => navigate(`/editor/${project.id}`)} aria-label={`Edit ${project.name}`}><div className="thumb-frame"><span className="thumb-label">{project.width} × {project.height}</span><div className="thumb-composition">{project.layers.filter((layer) => layer.type === 'text').slice(0, 2).map((layer, i) => <span className={`thumb-text thumb-text-${i}`} key={layer.id}>{layer.text}</span>)}{project.layers.length === 0 && <span className="thumb-empty"><Sparkles size={18} /></span>}</div><span className="thumb-live"><i /> LIVE READY</span></div><span className="thumb-open"><ArrowUpRight size={15} /></span></button>
    <div className="overlay-card-info"><div><Link to={`/editor/${project.id}`} className="overlay-name">{project.name}</Link><span className="overlay-desc">{project.description || 'No description yet'}</span></div><button className="card-menu card-delete" type="button" title={`Delete ${project.name}`} aria-label={`Delete ${project.name}`} onClick={() => { if (window.confirm(`Delete “${project.name}”? This cannot be undone.`)) deleteProject(project.id) }}><Trash2 size={14} /></button></div>
    <div className="overlay-card-meta"><span className="layer-count"><Layers3 size={12} />{project.layers.length} layers</span><span className="updated-time">{new Date(project.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span><Link to={`/editor/${project.id}`} className="edit-link">Open editor <ArrowUpRight size={12} /></Link></div>
  </motion.article>
}

function CreateModal({ open, onClose, onCreate }: { open: boolean; onClose: () => void; onCreate: (name: string) => void }) {
  const [name, setName] = useState('')
  useEffect(() => { if (open) setName('') }, [open])
  return <AnimatePresence>{open && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><motion.div className="modal-card" initial={{ opacity: 0, scale: 0.96, y: 8 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97 }}><div className="modal-head"><div><span className="eyebrow">NEW PROJECT</span><h2>Start your next scene.</h2></div><button className="icon-button" onClick={onClose}><X size={16} /></button></div><p>Name your overlay. You can rename it any time.</p><input autoFocus className="text-input" placeholder="e.g. Starting Soon" value={name} onChange={(event) => setName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && name.trim()) { onCreate(name.trim()); onClose() } }} /><div className="modal-note"><Square size={14} />1920 × 1080 transparent canvas</div><div className="modal-actions"><button className="button button-quiet" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={!name.trim()} onClick={() => { if (name.trim()) { onCreate(name.trim()); onClose() } }}><Plus size={15} />Create overlay</button></div></motion.div></div>}</AnimatePresence>
}

function Editor() {
  const { id = '' } = useParams()
  const project = useWorkspace((state) => state.overlays.find((overlay) => overlay.id === id))
  const assets = useWorkspace((state) => state.assets)
  const update = useWorkspace((state) => state.update)
  const addLayer = useWorkspace((state) => state.addLayer)
  const updateLayer = useWorkspace((state) => state.updateLayer)
  const deleteLayer = useWorkspace((state) => state.deleteLayer)
  const addAsset = useWorkspace((state) => state.addAsset)
  const urls = useAssetUrls(assets)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showGrid, setShowGrid] = useState(false)
  const [zoom, setZoom] = useState(70)
  const [tab, setTab] = useState<'layers' | 'assets'>('layers')
  const [saved, setSaved] = useState(true)
  const [history, setHistory] = useState<OverlayProject[]>([])
  const [future, setFuture] = useState<OverlayProject[]>([])
  const fileInput = useRef<HTMLInputElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const dragging = useRef<{ id: string; pointerX: number; pointerY: number; startX: number; startY: number } | null>(null)
  const resizing = useRef<{ id: string; pointerX: number; pointerY: number; start: { x: number; y: number; width: number; height: number }; corner: ResizeCorner } | null>(null)
  const live = project?.layers.find((layer) => layer.id === selectedId) ?? null

  useEffect(() => {
    if (project && !selectedId && project.layers.length) setSelectedId(project.layers[0].id)
  }, [project, selectedId])

  const remember = useCallback(() => {
    if (project) { setHistory((state) => [...state.slice(-39), project]); setFuture([]) }
  }, [project])

  const changeProject = (patch: Partial<OverlayProject>) => { remember(); setSaved(false); update(id, patch); window.setTimeout(() => setSaved(true), 500) }
  const changeLayer = (layerId: string, patch: Partial<OverlayLayer>) => { remember(); setSaved(false); updateLayer(id, layerId, patch); window.setTimeout(() => setSaved(true), 500) }
  const insertText = () => { const layer = createLayer('text', (project?.layers.length ?? 0) + 1); remember(); addLayer(id, layer); setSelectedId(layer.id) }
  const insertShape = (shapeKind: ShapeKind = 'rectangle') => {
    if (!project) return
    const layer = { ...createLayer('shape', project.layers.length + 1), shapeKind, ...(shapeKind === 'line' ? { strokeWidth: 5 } : {}) }
    remember(); addLayer(id, layer); setSelectedId(layer.id)
  }
  const insertAsset = async (asset: StudioAsset, position?: { x: number; y: number }) => {
    if (!project) return
    let bounds = fitImageToCanvas(16, 9, project.width, project.height)
    try {
      const bitmap = await createImageBitmap(asset.blob)
      bounds = fitImageToCanvas(bitmap.width, bitmap.height, project.width, project.height)
      bitmap.close()
    } catch { /* Keep a large 16:9 fallback for formats the browser cannot decode. */ }
    if (position) {
      bounds.x = Math.round(Math.max(0, Math.min(project.width - bounds.width, position.x - bounds.width / 2)))
      bounds.y = Math.round(Math.max(0, Math.min(project.height - bounds.height, position.y - bounds.height / 2)))
    }
    const layer = { ...createLayer('image', project.layers.length + 1), ...bounds, name: asset.name.replace(/\.[^.]+$/, ''), assetId: asset.id }
    remember(); addLayer(id, layer); setSelectedId(layer.id)
  }
  const importFiles = async (files: FileList | File[]) => {
    const selected = Array.from(files)
    const supported = selected.filter((file) => getImageMimeType(file))
    if (selected.length && !supported.length) throw new Error('No supported images selected. Choose PNG, SVG, JPG, or WebP files.')
    if (supported.length < selected.length) alert('Unsupported files were skipped. Choose PNG, SVG, JPG, or WebP images.')
    for (const file of supported) await insertAsset(await addAsset(file))
  }
  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => { if (event.target.files) void importFiles(event.target.files).catch((error: unknown) => alert(error instanceof Error ? error.message : 'Image import failed.')); event.target.value = '' }
  const undo = () => {
    const previous = history.at(-1)
    if (!previous || !project) return
    setFuture((state) => [...state, project]); setHistory((state) => state.slice(0, -1)); update(id, { ...previous, id });
  }
  const redo = () => {
    const next = future.at(-1)
    if (!next || !project) return
    setHistory((state) => [...state, project]); setFuture((state) => state.slice(0, -1)); update(id, { ...next, id });
  }
  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'z') return
      event.preventDefault()
      if (event.shiftKey) redo()
      else undo()
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  })
  const duplicateLayer = () => {
    if (!live) return
    remember()
    const duplicate = { ...live, id: crypto.randomUUID(), name: `${live.name} copy`, x: live.x + 28, y: live.y + 28, zIndex: (project?.layers.length ?? 0) + 1 }
    addLayer(id, duplicate); setSelectedId(duplicate.id)
  }
  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (!project || !stageRef.current) return
    const rect = stageRef.current.getBoundingClientRect()
    const x = ((event.clientX - rect.left) / rect.width) * project.width
    const y = ((event.clientY - rect.top) / rect.height) * project.height
    const files = event.dataTransfer.files
    if (files.length) {
      try { await importFiles(files) } catch (error) { alert(error instanceof Error ? error.message : 'Image import failed.') }
      return
    }
    try {
      const payload = JSON.parse(event.dataTransfer.getData('application/x-frameforge-asset')) as { id: string }
      const asset = assets.find((item) => item.id === payload.id)
      if (asset) await insertAsset(asset, { x, y })
    } catch { /* non-studio drag */ }
  }
  const onPointerDown = (event: PointerEvent<HTMLDivElement>, layer: OverlayLayer) => {
    if (layer.locked || !project || !stageRef.current) return
    const handle = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('.resize-handle') : null
    const corner = handle?.dataset.corner as ResizeCorner | undefined
    if (corner) {
      event.preventDefault(); event.stopPropagation(); setSelectedId(layer.id); remember(); setSaved(false)
      resizing.current = { id: layer.id, pointerX: event.clientX, pointerY: event.clientY, start: { x: layer.x, y: layer.y, width: layer.width, height: layer.height }, corner }
      event.currentTarget.setPointerCapture(event.pointerId)
      return
    }
    event.stopPropagation(); setSelectedId(layer.id); remember()
    dragging.current = { id: layer.id, pointerX: event.clientX, pointerY: event.clientY, startX: layer.x, startY: layer.y }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if ((!dragging.current && !resizing.current) || !project || !stageRef.current) return
    const rect = stageRef.current.getBoundingClientRect()
    if (resizing.current) {
      const start = resizing.current
      const bounds = resizeFromCorner(start.start, (event.clientX - start.pointerX) / rect.width * project.width, (event.clientY - start.pointerY) / rect.height * project.height, start.corner)
      updateLayer(id, start.id, bounds)
      return
    }
    const start = dragging.current
    if (!start) return
    const x = start.startX + (event.clientX - start.pointerX) / rect.width * project.width
    const y = start.startY + (event.clientY - start.pointerY) / rect.height * project.height
    updateLayer(id, start.id, { x: showGrid ? Math.round(x / 16) * 16 : x, y: showGrid ? Math.round(y / 16) * 16 : y })
  }
  const onPointerUp = () => {
    if (!dragging.current && !resizing.current) return
    setSaved(false); dragging.current = null; resizing.current = null
    window.setTimeout(() => setSaved(true), 450)
  }
  const bringForward = (direction: number) => {
    if (!live || !project) return
    const sorted = [...project.layers].sort((a, b) => a.zIndex - b.zIndex)
    const index = sorted.findIndex((layer) => layer.id === live.id)
    const target = Math.max(0, Math.min(sorted.length - 1, index + direction))
    if (target === index) return
    remember(); [sorted[index], sorted[target]] = [sorted[target], sorted[index]]
    changeProject({ layers: sorted.map((layer, order) => ({ ...layer, zIndex: order + 1 })) })
  }

  if (!project) return <div className="page"><Link to="/" className="back-link"><ArrowLeft size={15} />Back to studio</Link><h2>Overlay not found</h2></div>
  const sortedLayers = [...project.layers].sort((a, b) => b.zIndex - a.zIndex)
  return <div className="editor-shell">
    <div className="editor-topbar"><Link to="/" className="editor-back"><ChevronLeft size={17} /><span>Studio</span></Link><span className="topbar-divider" /><div className="editor-project-name"><input aria-label="Overlay name" value={project.name} onChange={(event) => changeProject({ name: event.target.value })} /><span className="save-indicator"><span className={saved ? 'saved-check' : 'saving-pulse'}>{saved ? <Check size={11} /> : null}</span>{saved ? 'Saved locally' : 'Saving...'}</span></div><div className="editor-top-actions"><button className="icon-button" disabled={!history.length} title="Undo" onClick={undo}><Undo2 size={16} /></button><button className="icon-button" disabled={!future.length} title="Redo" onClick={redo}><Redo2 size={16} /></button><span className="topbar-divider" /><button className="button button-quiet editor-preview" onClick={() => window.open(`/overlay/${project.slug}`, '_blank')}><Eye size={14} />Preview</button><Link className="button button-primary editor-done" to="/control"><Play size={13} fill="currentColor" />Go live</Link></div></div>
    <div className="editor-body">
      <aside className="editor-tools"><button title="Select" className="tool-selected"><Move size={17} /></button><button title="Add text" onClick={insertText}><Type size={17} /></button><button title="Add shape" onClick={() => insertShape()}><Square size={16} /></button><button title="Import image" onClick={() => fileInput.current?.click()}><ImagePlus size={17} /></button><span className="tool-divider" /><button title="Toggle grid" className={showGrid ? 'tool-selected' : ''} onClick={() => setShowGrid(!showGrid)}><Grid2X2 size={17} /></button><button title="Duplicate selected" onClick={duplicateLayer} disabled={!live}><Copy size={16} /></button><div className="tools-spacer" /><button title="Undo" disabled={!history.length} onClick={undo}><Undo2 size={16} /></button></aside>
      <section className="canvas-workspace"><div className="canvas-toolbar"><div className="canvas-breadcrumb"><span>CANVAS</span><ChevronRight size={12} /><strong>{project.width} × {project.height}</strong></div><div className="canvas-tools"><button className="canvas-icon" title="Toggle grid" aria-label="Toggle grid" onClick={() => setShowGrid(!showGrid)}><Grid2X2 size={15} className={showGrid ? 'accent-icon' : ''} /></button><span className="canvas-separator" /><button className="canvas-icon" title="Zoom out" aria-label="Zoom out" onClick={() => setZoom(Math.max(25, zoom - 10))}>−</button><button className="zoom-value" title="Reset zoom" aria-label={`Zoom ${zoom} percent. Reset zoom`} onClick={() => setZoom(70)}>{zoom}%</button><button className="canvas-icon" title="Zoom in" aria-label="Zoom in" onClick={() => setZoom(Math.min(100, zoom + 10))}>+</button><button className="canvas-icon" title="Fit canvas" aria-label="Fit canvas" onClick={() => setZoom(70)}><Move size={14} /></button></div></div>
        <div className="stage-scroll" onDragOver={(event) => event.preventDefault()} onDrop={(event) => void handleDrop(event)}><div className="stage-space"><div ref={stageRef} className={`overlay-stage ${showGrid ? 'stage-grid' : ''}`} style={{ aspectRatio: `${project.width}/${project.height}`, width: `${zoom}%` }} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onClick={() => setSelectedId(null)}>
          {!project.layers.some((layer) => layer.visible) && <div className="canvas-empty-state"><ImagePlus size={23} /><strong>Start building your overlay</strong><span>Drop artwork here, or add a graphic, shape, or text layer.</span><button className="button button-primary" onClick={() => fileInput.current?.click()}><Upload size={14} />Import a graphic</button><button className="canvas-empty-text" onClick={() => insertShape()}>Add a shape</button><button className="canvas-empty-text" onClick={insertText}>Add a text layer</button></div>}
          {project.layers.filter((layer) => layer.visible).map((layer) => <div key={layer.id} className={`canvas-layer ${selectedId === layer.id ? 'layer-selected' : ''} ${layer.locked ? 'layer-locked' : ''}`} style={{ left: `${layer.x / project.width * 100}%`, top: `${layer.y / project.height * 100}%`, width: `${layer.width / project.width * 100}%`, height: `${layer.height / project.height * 100}%`, opacity: layer.opacity, transform: `rotate(${layer.rotation}deg)`, zIndex: layer.zIndex }} onPointerDown={(event) => onPointerDown(event, layer)} onClick={(event) => { event.stopPropagation(); setSelectedId(layer.id) }}>{layer.type === 'image' ? <img draggable={false} src={urls[layer.assetId ?? '']} alt={layer.name} /> : layer.type === 'shape' ? <ShapeGraphic kind={layer.shapeKind ?? 'rectangle'} fill={layer.fillColor ?? '#d4ff68'} stroke={layer.strokeColor ?? '#ffffff'} strokeWidth={layer.strokeWidth ?? 0} /> : <span style={{ fontSize: `clamp(10px, ${layer.fontSize! / project.width * 100}cqw, ${layer.fontSize}px)`, color: layer.color, fontFamily: layer.fontFamily }}>{layer.text}</span>}{selectedId === layer.id && !layer.locked && <><button type="button" className="selection-corner resize-handle corner-tl" data-corner="top-left" aria-label={`Resize ${layer.name} from top left`} /><button type="button" className="selection-corner resize-handle corner-tr" data-corner="top-right" aria-label={`Resize ${layer.name} from top right`} /><button type="button" className="selection-corner resize-handle corner-bl" data-corner="bottom-left" aria-label={`Resize ${layer.name} from bottom left`} /><button type="button" className="selection-corner resize-handle corner-br" data-corner="bottom-right" aria-label={`Resize ${layer.name} from bottom right`} /></>}</div>)}
        </div></div></div>
        <div className="canvas-footer"><span><span className="canvas-ready-dot" />Transparent canvas</span><span>Drag to move · corner handles to resize <kbd>⌘</kbd><kbd>Z</kbd> Undo</span></div>
      </section>
      <aside className="editor-inspector"><div className="inspector-tabs"><button className={tab === 'layers' ? 'active' : ''} onClick={() => setTab('layers')}>Layers <span>{project.layers.length}</span></button><button className={tab === 'assets' ? 'active' : ''} onClick={() => setTab('assets')}>Assets <span>{assets.length}</span></button><button title="Canvas dimensions" onClick={() => { const width = prompt('Canvas width in pixels', String(project.width)); if (width === null) return; const height = prompt('Canvas height in pixels', String(project.height)); if (height === null) return; const nextWidth = Number(width); const nextHeight = Number(height); if (Number.isInteger(nextWidth) && Number.isInteger(nextHeight) && nextWidth > 0 && nextHeight > 0) changeProject({ width: nextWidth, height: nextHeight }) }}><Settings2 size={16} /></button></div>
        {tab === 'layers' ? <><div className="layer-list-head"><span>SCENE CONTENTS</span><button onClick={insertText} title="Add layer"><Plus size={15} /></button></div><div className="layer-list">{sortedLayers.map((layer) => <div key={layer.id} className={`layer-row ${selectedId === layer.id ? 'selected' : ''}`} onClick={() => setSelectedId(layer.id)}><span className="layer-kind">{layer.type === 'text' ? <Type size={14} /> : <ImagePlus size={14} />}</span><span className="layer-name">{layer.name}</span><button className="layer-eye" title={layer.visible ? 'Hide' : 'Show'} onClick={(event) => { event.stopPropagation(); changeLayer(layer.id, { visible: !layer.visible }) }}>{layer.visible ? <Eye size={13} /> : <EyeOff size={13} />}</button><button className={`layer-lock ${layer.locked ? 'is-locked' : ''}`} title={layer.locked ? 'Unlock' : 'Lock'} onClick={(event) => { event.stopPropagation(); changeLayer(layer.id, { locked: !layer.locked }) }}><LockKeyhole size={12} /></button></div>)}{project.layers.length === 0 && <div className="empty-layers"><Layers3 size={19} /><span>Your canvas is a blank slate.</span><button onClick={insertText}>Add a text layer</button></div>}</div><div className="inspector-properties">{live ? <><div className="property-heading"><div><span className="eyebrow">SELECTED LAYER</span><strong>{live.name}</strong></div><button className="delete-layer" title="Delete layer" onClick={() => { deleteLayer(id, live.id); setSelectedId(null) }}><Trash2 size={14} /></button></div><div className="property-group"><label>Layer name<input value={live.name} onChange={(event) => changeLayer(live.id, { name: event.target.value })} /></label>{live.type === 'text' && <><label>Text content<textarea rows={2} value={live.text ?? ''} onChange={(event) => changeLayer(live.id, { text: event.target.value })} /></label><div className="property-split"><label>Font size<input type="number" min="8" max="240" value={live.fontSize ?? 48} onChange={(event) => changeLayer(live.id, { fontSize: Number(event.target.value) })} /></label><label>Color<input type="color" value={live.color ?? '#ffffff'} onChange={(event) => changeLayer(live.id, { color: event.target.value })} /></label></div></>}</div><div className="property-group"><div className="group-label">POSITION & SIZE</div><div className="property-grid"><label>X<input type="number" value={Math.round(live.x)} onChange={(event) => changeLayer(live.id, { x: Number(event.target.value) })} /></label><label>Y<input type="number" value={Math.round(live.y)} onChange={(event) => changeLayer(live.id, { y: Number(event.target.value) })} /></label><label>W<input type="number" value={Math.round(live.width)} onChange={(event) => changeLayer(live.id, { width: Number(event.target.value) })} /></label><label>H<input type="number" value={Math.round(live.height)} onChange={(event) => changeLayer(live.id, { height: Number(event.target.value) })} /></label></div><label className="range-label">Opacity <span>{Math.round(live.opacity * 100)}%</span><input type="range" min="0" max="1" step="0.01" value={live.opacity} onChange={(event) => changeLayer(live.id, { opacity: Number(event.target.value) })} /></label><label className="range-label">Rotation <span>{live.rotation}°</span><input type="range" min="-180" max="180" value={live.rotation} onChange={(event) => changeLayer(live.id, { rotation: Number(event.target.value) })} /></label></div><div className="property-group animation-group"><div className="group-label"><span><WandSparkles size={13} /> MOTION</span><button className="mini-play" title="Preview animation" onClick={() => setSelectedId(live.id)}><Play size={11} fill="currentColor" /></button></div><label>Entrance<select value={live.animation.preset} onChange={(event) => changeLayer(live.id, { animation: { ...live.animation, preset: event.target.value as AnimationPreset } })}>{presetNames.map((preset) => <option key={preset} value={preset}>{preset.replace('-', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())}</option>)}</select></label><div className="property-split"><label>Duration (s)<input type="number" min="0" max="10" step="0.1" value={live.animation.duration} onChange={(event) => changeLayer(live.id, { animation: { ...live.animation, duration: Number(event.target.value) } })} /></label><label>Delay (s)<input type="number" min="0" max="10" step="0.1" value={live.animation.delay} onChange={(event) => changeLayer(live.id, { animation: { ...live.animation, delay: Number(event.target.value) } })} /></label></div><label className="select-label">Easing<select value={live.animation.easing} onChange={(event) => changeLayer(live.id, { animation: { ...live.animation, easing: event.target.value } })}><option value="easeOut">Ease out</option><option value="easeInOut">Ease in out</option><option value="linear">Linear</option><option value="anticipate">Anticipate</option><option value="circOut">Circ out</option></select></label><label className="check-label"><input type="checkbox" checked={live.animation.loop} onChange={(event) => changeLayer(live.id, { animation: { ...live.animation, loop: event.target.checked } })} />Loop idle animation</label></div><div className="layer-order-actions"><button onClick={() => bringForward(1)}><ArrowUp size={13} />Bring forward</button><button onClick={() => bringForward(-1)}><ArrowDown size={13} />Send backward</button></div></> : <div className="select-hint"><Move size={20} /><span>Select a layer to edit its properties.</span></div>}</div></> : <div className="inspector-assets"><button className="button button-primary asset-upload-button" onClick={() => fileInput.current?.click()}><Upload size={14} />Import assets</button>{assets.map((asset) => <button draggable key={asset.id} className="inspector-asset" onDragStart={(event) => event.dataTransfer.setData('application/x-frameforge-asset', JSON.stringify({ id: asset.id }))} onClick={() => insertAsset(asset)}><img src={urls[asset.id]} alt="" /><span>{asset.name}</span><Plus size={13} /></button>)}</div>}
        {tab === 'layers' && live?.type === 'shape' && <ShapeProperties layer={live} onChange={(patch) => changeLayer(live.id, patch)} />}
      </aside>
    </div>
    <input ref={fileInput} hidden type="file" accept={supportedFormats} multiple onChange={onFileChange} />
  </div>
}

function ShapeProperties({ layer, onChange }: { layer: OverlayLayer; onChange: (patch: Partial<OverlayLayer>) => void }) {
  if (layer.type !== 'shape') return null
  const shapeKind = layer.shapeKind ?? 'rectangle'
  return <div className="property-group shape-properties"><div className="group-label">SHAPE APPEARANCE</div><label>Shape<select value={shapeKind} onChange={(event) => { const next = event.target.value as ShapeKind; onChange({ shapeKind: next, ...(next === 'line' && !layer.strokeWidth ? { strokeWidth: 5 } : {}) }) }}><option value="rectangle">Rectangle</option><option value="ellipse">Ellipse</option><option value="triangle">Triangle</option><option value="line">Line</option></select></label><div className="property-split"><label>Fill<input type="color" value={layer.fillColor ?? '#d4ff68'} onChange={(event) => onChange({ fillColor: event.target.value })} /></label><label>Outline<input type="color" value={layer.strokeColor ?? '#ffffff'} onChange={(event) => onChange({ strokeColor: event.target.value })} /></label></div><label>Outline width<input type="number" min="0" max="24" step="1" value={layer.strokeWidth ?? 0} onChange={(event) => onChange({ strokeWidth: Math.max(0, Math.min(24, Number(event.target.value))) })} /></label></div>
}

function AssetsPage() {
  const assets = useWorkspace((state) => state.assets)
  const addAsset = useWorkspace((state) => state.addAsset)
  const renameAsset = useWorkspace((state) => state.renameAsset)
  const moveAsset = useWorkspace((state) => state.moveAsset)
  const deleteAsset = useWorkspace((state) => state.deleteAsset)
  const urls = useAssetUrls(assets)
  const inputRef = useRef<HTMLInputElement>(null)
  const [folder, setFolder] = useState('All assets')
  const [query, setQuery] = useState('')
  const folders = ['All assets', ...Array.from(new Set(assets.map((asset) => asset.folder)))]
  const visible = assets.filter((asset) => (folder === 'All assets' || asset.folder === folder) && asset.name.toLowerCase().includes(query.toLowerCase()))
  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    const selected = Array.from(files)
    const supported = selected.filter((file) => getImageMimeType(file))
    if (!supported.length) throw new Error('No supported images selected. Choose PNG, SVG, JPG, or WebP files.')
    for (const file of supported) await addAsset(file)
    if (supported.length < selected.length) alert(`${supported.length} image(s) imported. Unsupported files were skipped.`)
  }
  return <div className="page"><PageHeader eyebrow="YOUR CREATIVE LIBRARY" title="Assets" description="Your Photoshop exports, ready to make it on air." actions={<button className="button button-primary" onClick={() => inputRef.current?.click()}><Upload size={15} />Import assets</button>} /><input ref={inputRef} hidden type="file" accept={supportedFormats} multiple onChange={(event) => { void upload(event.target.files).catch((error: unknown) => alert(error instanceof Error ? error.message : 'Image import failed.')); event.target.value = '' }} /><div className="asset-toolbar"><div className="asset-folder-tabs">{folders.map((item) => <button key={item} className={item === folder ? 'active' : ''} onClick={() => setFolder(item)}>{item === 'All assets' && <FolderOpen size={13} />}{item}</button>)}</div><label className="search-box"><Search size={14} /><input placeholder="Search assets..." value={query} onChange={(event) => setQuery(event.target.value)} /></label></div>{visible.length ? <div className="asset-grid">{visible.map((asset) => <AssetCard key={asset.id} asset={asset} url={urls[asset.id]} onRename={renameAsset} onMove={(id) => { const destination = prompt('Move asset to folder', asset.folder); if (destination?.trim()) moveAsset(id, destination.trim()) }} onDelete={deleteAsset} />)}</div> : <div className="asset-empty"><div className="asset-empty-icon"><ImagePlus size={22} /></div><h3>{assets.length ? 'No assets found' : 'Your library is ready.'}</h3><p>{assets.length ? 'Try another search or folder.' : 'Import transparent PNGs, SVGs, JPGs or WebP graphics to get started.'}</p>{!assets.length && <button className="button button-primary" onClick={() => inputRef.current?.click()}><Upload size={15} />Import your first asset</button>}</div>}<div className="format-note"><CircleHelp size={13} />PNG transparency is preserved. Images stay in this browser on this device.</div></div>
}

function AssetCard({ asset, url, onRename, onMove, onDelete }: { asset: StudioAsset; url?: string; onRename: (id: string, name: string) => void; onMove: (id: string) => void; onDelete: (id: string) => void }) {
  return <article className="asset-card"><div className="asset-preview"><img src={url} alt={asset.name} /><span>{asset.mimeType.split('/')[1]?.toUpperCase()}</span></div><div className="asset-card-footer"><div><strong title={asset.name}>{asset.name}</strong><small>{(asset.blob.size / 1024).toFixed(0)} KB · {asset.folder}</small></div><div className="asset-actions"><button title="Move to folder" onClick={() => onMove(asset.id)}><FolderOpen size={14} /></button><button title="Rename asset" onClick={() => { const name = prompt('Rename asset', asset.name); if (name?.trim()) onRename(asset.id, name.trim()) }}><MoreHorizontal size={15} /></button><button title="Delete asset" onClick={() => { if (confirm(`Delete ${asset.name}?`)) onDelete(asset.id) }}><Trash2 size={14} /></button></div></div></article>
}

function ControlPanel() {
  const projects = useWorkspace((state) => state.overlays)
  const update = useWorkspace((state) => state.update)
  const assets = useWorkspace((state) => state.assets)
  const loaded = useWorkspace((state) => state.loaded)
  const urls = useAssetUrls(assets)
  const [connected, setConnected] = useState(false)
  const [timer, setTimer] = useState(0)
  const [seconds, setSeconds] = useState(300)
  const [message, setMessage] = useState('')
  const [authLoading, setAuthLoading] = useState(true)
  const [authRequired, setAuthRequired] = useState(false)
  const [authorized, setAuthorized] = useState(false)
  const [controlToken, setControlToken] = useState('')
  const [tokenInput, setTokenInput] = useState('')
  const [authError, setAuthError] = useState('')
  const realtime = useRef<ReturnType<typeof createRealtimeClient> | null>(null)
  const initialSyncDone = useRef(false)
  const previousQuickText = useRef(message)
  const dataUrlCache = useRef(new Map<string, Promise<string>>())
  const publish = useCallback(async (project: OverlayProject, action?: RendererSnapshot['action'], timerValue?: number) => {
    const data = await Promise.all(assets.map(async (asset) => {
      let payload = dataUrlCache.current.get(asset.id)
      if (!payload) { payload = blobToDataUrl(asset.blob); dataUrlCache.current.set(asset.id, payload) }
      return [asset.id, await payload] as const
    }))
    const snapshot: RendererSnapshot = { overlay: project, assets: Object.fromEntries(data), action, timerValue }
    realtime.current?.send({ type: 'publish', overlayId: project.id, snapshot })
  }, [assets])
  useEffect(() => {
    let active = true
    void fetch('/api/config').then((response) => response.json() as Promise<{ authRequired: boolean }>).then(async (config) => {
      if (!active) return
      setAuthRequired(config.authRequired)
      if (!config.authRequired) { setAuthorized(true); return }
      const saved = sessionStorage.getItem('frameforge-control-token')
      if (!saved) return
      const response = await fetch('/api/control-session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: saved }) })
      if (active && response.ok) { setControlToken(saved); setAuthorized(true) }
      else sessionStorage.removeItem('frameforge-control-token')
    }).catch(() => setAuthError('Could not reach the local control server. Start the studio server and try again.')).finally(() => { if (active) setAuthLoading(false) })
    return () => { active = false }
  }, [])
  const unlock = async () => {
    setAuthError('')
    try {
      const response = await fetch('/api/control-session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: tokenInput }) })
      if (!response.ok) throw new Error('That control password did not match.')
      sessionStorage.setItem('frameforge-control-token', tokenInput)
      setControlToken(tokenInput); setAuthorized(true); setTokenInput('')
    } catch (error) { setAuthError(error instanceof Error ? error.message : 'Could not verify the control password.') }
  }
  useEffect(() => {
    if (!authorized) return
    const client = createRealtimeClient((event) => { if (event.type === 'state') setConnected(true) }, controlToken || undefined)
    realtime.current = client
    return () => { setConnected(false); client.close() }
  }, [authorized, controlToken])
  useEffect(() => {
    if (!timer) return
    const interval = window.setInterval(() => setSeconds((value) => Math.max(0, value - 1)), 1000)
    return () => window.clearInterval(interval)
  }, [timer])
  useEffect(() => { if (!seconds) setTimer(0) }, [seconds])
  useEffect(() => {
    if (!authorized || !loaded || initialSyncDone.current) return
    initialSyncDone.current = true
    projects.forEach((project) => { void publish(project) })
  }, [authorized, loaded, projects, publish])
  useEffect(() => {
    if (!timer || !authorized) return
    projects.filter((project) => project.layers.some((layer) => layer.text?.includes('{{timer}}'))).forEach((project) => { void publish(project, undefined, seconds) })
  }, [seconds, timer, authorized, projects, publish])
  useEffect(() => {
    if (previousQuickText.current === message) return
    previousQuickText.current = message
    const project = projects.find((item) => item.layers.some((layer) => layer.type === 'text'))
    const layer = project?.layers.find((item) => item.type === 'text')
    if (!project || !layer) return
    const next = { ...project, layers: project.layers.map((item) => item.id === layer.id ? { ...item, text: message } : item) }
    update(project.id, next); void publish(next, undefined, seconds)
  }, [message, projects, update, publish, seconds])
  const trigger = (project: OverlayProject, action: 'enter' | 'exit' | 'reset') => {
    const next = { ...project, visible: action !== 'exit', transitionToken: project.transitionToken + 1 }
    update(project.id, next); void publish(next, action, seconds)
  }
  if (authLoading) return <div className="page"><PageHeader eyebrow="ON-AIR CONTROL ROOM" title="Live controls" description="Connecting to the local control server…" /></div>
  if (authRequired && !authorized) return <div className="page"><PageHeader eyebrow="PROTECTED CONTROL ROOM" title="Unlock live controls" description="Enter the studio control password to send overlay commands." /><form className="auth-card" onSubmit={(event) => { event.preventDefault(); void unlock() }}><span className="auth-lock"><LockKeyhole size={20} /></span><label>Control password<input autoFocus type="password" autoComplete="current-password" value={tokenInput} onChange={(event) => setTokenInput(event.target.value)} /></label>{authError && <p className="auth-error">{authError}</p>}<button className="button button-primary" type="submit" disabled={!tokenInput}>Unlock control room</button><small>This password is configured by the studio host with `STUDIO_CONTROL_TOKEN`.</small></form></div>
  return <div className="page"><PageHeader eyebrow="ON-AIR CONTROL ROOM" title="Live controls" description="Direct your overlays without leaving your stream." actions={<span className={`connection-pill ${connected ? 'connected' : ''}`}><span />{connected ? 'WebSocket connected' : 'Connecting...'}</span>} /><div className="control-callout"><div className="callout-icon"><Zap size={17} /></div><div><strong>Control room is ready.</strong><span>Each change syncs to your browser sources in real time. Open the OBS integration page to connect a source.</span></div><Link to="/obs" className="callout-link">OBS setup <ArrowUpRight size={13} /></Link></div><section className="control-projects"><div className="section-heading"><div><h2>On-air overlays <span>{projects.length}</span></h2><p>Visibility, animation and text at your fingertips.</p></div></div>{projects.map((project) => <ControlCard key={project.id} project={project} urls={urls} onToggle={() => { const next = { ...project, visible: !project.visible, transitionToken: project.transitionToken + 1 }; update(project.id, next); void publish(next, next.visible ? 'enter' : 'exit', seconds) }} onAction={(action) => trigger(project, action)} onTextChange={(layerId, text) => { const next = { ...project, layers: project.layers.map((layer) => layer.id === layerId ? { ...layer, text } : layer) }; update(project.id, next); void publish(next, undefined, seconds) }} />)}</section><div className="control-widgets"><div className="widget-card"><div className="widget-title"><span className="widget-icon"><Activity size={15} /></span><span><strong>Stream timer</strong><small>Control a live countdown</small></span><span className="widget-live">LOCAL</span></div><div className="timer-display">{new Date(seconds * 1000).toISOString().slice(11, 19)}</div><div className="timer-controls"><button className="button button-primary" onClick={() => setTimer((value) => value ? 0 : seconds > 0 ? 1 : 0)}>{timer ? 'Pause timer' : 'Start timer'}</button><button className="button button-quiet" onClick={() => { setTimer(0); setSeconds(300) }}><RotateCcw size={13} />Reset</button></div><div className="timer-token-hint">Use <code>{'{{timer}}'}</code> in a text layer to display the countdown.</div></div><div className="widget-card"><div className="widget-title"><span className="widget-icon violet"><Type size={15} /></span><span><strong>Quick text</strong><small>Updates the first text layer</small></span></div><div className="quick-text-row"><input className="text-input" placeholder="Type a message..." value={message} onChange={(event) => setMessage(event.target.value)} /><span>Live changes sync to the first text layer in your overlay list.</span></div></div></div></div>
}

function ControlCard({ project, urls, onToggle, onAction, onTextChange }: { project: OverlayProject; urls: AssetUrls; onToggle: () => void; onAction: (action: 'enter' | 'exit' | 'reset') => void; onTextChange: (layerId: string, text: string) => void }) {
  const textLayers = project.layers.filter((layer) => layer.type === 'text')
  return <article className="control-card"><div className="control-card-heading"><div className={`control-preview ${project.visible ? 'preview-on' : ''}`}>{project.layers.filter((layer) => layer.visible).slice(0, 3).map((layer) => layer.type === 'image' ? <img key={layer.id} src={urls[layer.assetId ?? '']} alt="" /> : layer.type === 'shape' ? <ShapeGraphic key={layer.id} kind={layer.shapeKind ?? 'rectangle'} fill={layer.fillColor ?? '#d4ff68'} stroke={layer.strokeColor ?? '#ffffff'} strokeWidth={layer.strokeWidth ?? 0} /> : <span key={layer.id} style={{ color: layer.color }}>{layer.text}</span>)}</div><div className="control-project-title"><strong>{project.name}</strong><span>{project.width} × {project.height} <i /> {project.layers.length} layers</span><Link to={`/editor/${project.id}`}>Edit overlay <ArrowUpRight size={11} /></Link></div><div className="control-status"><span className={project.visible ? 'status-visible' : ''} />{project.visible ? 'Visible' : 'Hidden'}</div><button className={`visibility-toggle ${project.visible ? 'is-on' : ''}`} onClick={onToggle} title={project.visible ? 'Hide overlay' : 'Show overlay'}><span /></button></div><div className="control-card-actions"><button className="button button-primary" onClick={() => onAction('enter')}><Play size={13} fill="currentColor" />Show</button><button className="button button-quiet" onClick={() => onAction('exit')}><EyeOff size={14} />Hide</button><button className="button button-quiet" onClick={() => onAction('reset')}><RotateCcw size={13} />Reset animation</button><a className="button button-quiet" href={`/overlay/${project.slug}`} target="_blank" rel="noreferrer"><Eye size={14} />Preview</a></div>{textLayers.length > 0 && <div className="control-text-fields">{textLayers.map((layer) => <label key={layer.id}><span>{layer.name}</span><input value={layer.text ?? ''} onChange={(event) => onTextChange(layer.id, event.target.value)} /></label>)}</div>}</article>
}

function ObsPage() {
  const projects = useWorkspace((state) => state.overlays)
  const [copied, setCopied] = useState('')
  const base = `${window.location.protocol}//${window.location.host}`
  const copy = async (slug: string) => { await navigator.clipboard?.writeText(`${base}/overlay/${slug}`); setCopied(slug); window.setTimeout(() => setCopied(''), 1500) }
  return <div className="page"><PageHeader eyebrow="BROADCAST DESTINATION" title="OBS integration" description="Transparent, lightweight browser sources. Built to stay out of the way." actions={<span className="obs-ready"><span />READY FOR OBS</span>} /><div className="obs-hero"><div className="obs-hero-copy"><span className="obs-kicker"><MonitorPlay size={14} />BROWSER SOURCE SETUP</span><h2>Your graphics.<br /><em>Right on cue.</em></h2><p>Every overlay has a dedicated URL. Add one as a Browser Source in OBS, set the canvas dimensions and you're on air.</p></div><div className="obs-diagram"><div className="obs-url-chip"><Link2 size={14} /><span>localhost:5173/overlay/...</span><span className="chip-led" /></div><div className="obs-arrow">────────── <ArrowUpRight size={14} /></div><div className="obs-screen"><span><Video size={14} /> OBS STUDIO</span><div><i /> TRANSPARENT SOURCE</div></div></div></div><div className="obs-info-row"><div><span className="info-icon"><Check size={15} /></span><span><strong>Transparent background</strong><small>Alpha channel, no UI or scrollbars</small></span></div><div><span className="info-icon"><Zap size={15} /></span><span><strong>Live synchronization</strong><small>WebSocket-driven updates</small></span></div><div><span className="info-icon"><LockKeyhole size={15} /></span><span><strong>Local-first storage</strong><small>Projects and assets stay in browser</small></span></div></div><section className="obs-overlay-list"><div className="section-heading"><div><h2>Browser source URLs</h2><p>One independent source per overlay.</p></div><span className="local-label"><LockKeyhole size={12} />LOCAL NETWORK</span></div>{projects.map((project) => <div className="obs-url-row" key={project.id}><div className="obs-row-icon"><Square size={15} /></div><div className="obs-row-info"><strong>{project.name}</strong><span>{project.width} × {project.height} pixels</span></div><code>{base}/overlay/{project.slug}</code><button className="button button-quiet copy-button" onClick={() => void copy(project.slug)}>{copied === project.slug ? <Check size={14} /> : <Copy size={14} />}{copied === project.slug ? 'Copied' : 'Copy URL'}</button><Link to={`/editor/${project.id}`} className="obs-edit-link">Edit</Link></div>)}</section><section className="setup-guide"><h2>Take it live in OBS</h2><div className="guide-steps"><div><span>01</span><strong>Add a Browser Source</strong><p>In OBS, select <b>+</b> under Sources → Browser.</p></div><div><span>02</span><strong>Paste your overlay URL</strong><p>Copy a URL above and paste it into the source URL field.</p></div><div><span>03</span><strong>Match the resolution</strong><p>Set width and height to the dimensions shown for that overlay.</p></div><div><span>04</span><strong>Keep it transparent</strong><p>Leave custom CSS empty. Alpha transparency works automatically.</p></div></div></section><div className="ngrok-note"><div className="ngrok-note-icon"><LockKeyhole size={15} /></div><div><strong>Remote access with ngrok</strong><p>For remote OBS, expose the studio server with <code>ngrok http 4173</code> and use the public HTTPS address. Do not share the control-panel URL publicly: it can trigger your overlays. Use a protected network or authenticated tunnel; public overlay sources are viewable by anyone with the URL. See README for safe setup.</p></div></div></div>
}

export default App