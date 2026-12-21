import { footprintPolygon } from './slabOutline'
import { getModel } from '../models/registry'
import { objectScale } from './objectSize'
import type { EditorDocument, Entity, ObjectEntity, SlabEntity, Vec2 } from './types'

export function siteModel(id: string | null) {
  const category = getModel(id)?.category
    return !!category && ['outdoor', 'street', 'vehicles', 'vegetation', 'infrastructure'].includes(category)
}

export function siteEntity(entity?: Entity) {
  return entity?.kind === 'path' || (entity?.kind === 'object' && siteModel(entity.modelId)) ||
    (entity?.kind === 'slab' && entity.style === 'deck')
}

export function footprintOf(doc: EditorDocument, e: ObjectEntity) {
  return getModel(e.modelId)?.footprint ?? doc.customAssets.find(asset => asset.id === e.modelId)?.footprint
}

// Same local basis as the model's rotation around world Y, independent of mesh trim.
export function planCorners(doc: EditorDocument, e: ObjectEntity | SlabEntity): Vec2[] | null {
  if (e.kind === 'slab' && e.outline) return footprintPolygon(e)[0]
  const footprint = e.kind === 'object' ? footprintOf(doc, e) : [e.w, e.d]
  if (!footprint) return null
  const [sx,, sz] = e.kind === 'object' ? objectScale(e) : [1,1,1]
  const w = footprint[0] * sx / 2, d = footprint[1] * sz / 2
  const c = Math.cos(e.rot), s = Math.sin(e.rot)
  return [[-w,-d],[w,-d],[w,d],[-w,d]].map(([x,z]) => [e.x + x*c + z*s, e.z - x*s + z*c])
}
