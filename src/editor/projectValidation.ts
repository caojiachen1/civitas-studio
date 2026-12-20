import { PATH_PRESETS, ROOF_STYLES, SLAB_STYLES } from './types'
import type { BuildingInterior, EditorDocument, Entity, ViewState } from './types'

const finite = Number.isFinite
const positive = (n: number) => finite(n) && n > 0
const id = (s: string) => typeof s === 'string' && s.length > 0
const vec = (v: unknown, n: number) => Array.isArray(v) && v.length === n && v.every(finite)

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
  return e.kind === 'slab' && positive(e.thickness) && SLAB_STYLES.some((s) => s.id === e.style) &&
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
