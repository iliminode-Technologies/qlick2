import { openDB, type DBSchema } from 'idb'
import type { OverlayProject, StudioAsset } from './types'

interface StudioDatabase extends DBSchema {
  overlays: { key: string; value: OverlayProject }
  assets: { key: string; value: StudioAsset }
}

const database = openDB<StudioDatabase>('frameforge-studio', 1, {
  upgrade(db) {
    db.createObjectStore('overlays', { keyPath: 'id' })
    db.createObjectStore('assets', { keyPath: 'id' })
  },
})

export const readOverlays = async () => (await database).getAll('overlays')
export const readAssets = async () => (await database).getAll('assets')
export const saveOverlay = async (overlay: OverlayProject) => (await database).put('overlays', overlay)
export const removeOverlay = async (id: string) => (await database).delete('overlays', id)
export const saveAsset = async (asset: StudioAsset) => (await database).put('assets', asset)
export const removeAsset = async (id: string) => (await database).delete('assets', id)