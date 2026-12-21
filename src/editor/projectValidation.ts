import { PATH_PRESETS, ROOF_STYLES, SLAB_STYLES } from './types'
import type { BuildingInterior, EditorDocument, Entity, ViewState } from './types'
import clipping from 'polygon-clipping'
import { polygonArea } from './slabOutline'
import type { Vec2 } from './types'

const finite = Number.isFinite
const positive = (n: number) => finite(n) && n > 0
const id = (s: string) => typeof s === 'string' && s.length > 0
const vec = (v: unknown, n: number) => Array.isArray(v) && v.length === n && v.every(finite)

function validRing(value: unknown): value is Vec2[] {
  if (!Array.isArray(value) || value.length < 3 || value.length > 10000 ||
    !value.every(p => vec(p, 2) && p.every((n: number) => Math.abs(n) <= .500001))) return false
  const ring = value as Vec2[]
  const cross = (a: Vec2, b: Vec2, c: Vec2) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
  for (let i=0; i<ring.length; i++) {
    const a=ring[i], b=ring[(i+1)%ring.length]
    if (Math.hypot(a[0]-b[0],a[1]-b[1])<1e-10) return false
    for (let j=i+2; j<ring.length; j++) {
      if (i===0 && j===ring.length-1) continue
      const c=ring[j], d=ring[(j+1)%ring.length]
      if (Math.max(a[0],b[0])<Math.min(c[0],d[0]) || Math.max(c[0],d[0])<Math.min(a[0],b[0]) ||
        Math.max(a[1],b[1])<Math.min(c[1],d[1]) || Math.max(c[1],d[1])<Math.min(a[1],b[1])) continue
      if (cross(a,b,c)*cross(a,b,d)<=0 && cross(c,d,a)*cross(c,d,b)<=0) return false
    }
  }
  return polygonArea([[ring]])>1e-10
}

function validOutline(slab: Extract<Entity, {kind:'slab'}>) {
  if (slab.outline === undefined) return slab.voids === undefined
  if (!validRing(slab.outline)) return false
  if (slab.voids === undefined) return true
  if (!Array.isArray(slab.voids) || !slab.voids.every(validRing)) return false
  try {
    for (let i=0; i<slab.voids.length; i++) {
      const hole=slab.voids[i]
      if (polygonArea(clipping.difference([hole],[slab.outline]))>1e-10) return false
      if (slab.voids.slice(0,i).some(other=>polygonArea(clipping.intersection([hole],[other]))>1e-10)) return false
    }
    return true
  } catch {
    return false
  }
}

export function isValidView(value: unknown): value is ViewState {
  const v = value as ViewState
  return !!v && vec(v.target, 3) && positive(v.distance) && (v.parallel === undefined || typeof v.parallel === 'boolean') &&
    finite(v.azimuth) && finite(v.polar)
}

// File validation checks serializable shape and references. Older projects need
// not satisfy all current placement rules (clearances, overlaps, etc.).
function validEntity(e: Entity, scene: EditorDocument | BuildingInterior, nested: boolean): boolean {
  if (e.kind === 'opening') {
    return id(e.wallId) && scene.entities[e.wallId]?.kind === 'wall' &&
      (e.type === 'door' || e.type === 'window') && finite(e.offset) && positive(e.width) &&
      positive(e.height) && finite(e.sill) && (e.openAngle === undefined || finite(e.openAngle))
  }
  if (e.kind === 'wall') return vec(e.a, 2) && vec(e.b, 2) && positive(e.thickness) &&
    positive(e.height) && typeof e.color === 'string' && (e.a[0] !== e.b[0] || e.a[1] !== e.b[1])
  if (e.kind === 'path') return Array.isArray(e.points) && e.points.length >= 2 &&
    e.points.every((p) => vec(p, 2)) && positive(e.width) && Object.hasOwn(PATH_PRESETS, e.pathType) &&
    finite(e.lanes) && finite(e.bridgeHeight)
  if (![e.x, e.z, e.rot].every(finite)) return false
  if (e.kind === 'object') return id(e.modelId) && positive(e.scale) && [e.scaleX, e.scaleY, e.scaleZ].every(v => v === undefined || positive(v)) &&
    (e.offsetY === undefined || finite(e.offsetY)) && (e.autoOpening === undefined || typeof e.autoOpening === 'boolean')
  if (e.kind === 'building') {
    return !nested && typeof e.name === 'string' && positive(e.width) && positive(e.depth) &&
      positive(e.floorHeight) && positive(e.floors) && validScene(e.interior, true) &&
      Array.isArray(e.interior.shellWallIds) && e.interior.shellWallIds.every(id)
  }
  if (!positive(e.w) || !positive(e.d)) return false
  if (e.kind === 'roof') return [e.pitch, e.eaveY, e.overhang].every(finite) &&
    ROOF_STYLES.some((s) => s.id === e.style) && ['terracotta', 'slate', 'charcoal', 'copper', 'shingle'].includes(e.finish)
  return e.kind === 'slab' && positive(e.thickness) && validOutline(e) && SLAB_STYLES.some((s) => s.id === e.style) &&
    (e.holes === undefined || (Array.isArray(e.holes) && e.holes.every((h) =>
      h && id(h.id) && (h.stairId === undefined || scene.entities[h.stairId]?.kind === 'object') &&
      positive(h.w) && positive(h.d) && [h.x, h.z, h.rot].every(finite))))
}

function validScene(scene: EditorDocument | BuildingInterior, nested: boolean): boolean {
  if (!scene || !Array.isArray(scene.levels) || !scene.levels.length || !Array.isArray(scene.entityOrder) ||
    !scene.entities || typeof scene.entities !== 'object' || Array.isArray(scene.entities)) return false
  const levels = new Set<string>()
  for (const level of scene.levels) {
    if (!level || !id(level.id) || levels.has(level.id) || typeof level.name !== 'string' || !finite(level.elevation)) return false
    levels.add(level.id)
  }
  if (Object.keys(scene.entities).length !== scene.entityOrder.length) return false
  const seen = new Set<string>()
  for (const key of scene.entityOrder) {
    if (!id(key) || seen.has(key) || !Object.hasOwn(scene.entities, key)) return false
    const entity = scene.entities[key]
    if (!entity || entity.id !== key || (entity.kind !== 'opening' && !levels.has(entity.levelId))) return false
    if (!validEntity(entity, scene, nested)) return false
    seen.add(key)
  }
  return true
}

export function isValidDocument(value: unknown): value is EditorDocument {
  const doc = value as EditorDocument
  return !!doc && doc.schemaVersion === 1 && typeof doc.projectName === 'string' && validScene(doc, false) &&
    doc.levels.some((level) => level.id === doc.activeLevelId) && Array.isArray(doc.customAssets) &&
    doc.customAssets.every((a) => a && id(a.id) && typeof a.name === 'string' && typeof a.dataUrl === 'string' &&
      vec(a.footprint, 2) && a.footprint.every(positive) && positive(a.height))
}
