import type { EditorDocument, Entity, Vec2 } from '../editor/types'
import { buildingFootprint } from '../editor/buildingFootprint'
import { planCorners } from '../editor/planSize'
import type { ArgumentSchema } from './arguments'

export const pointSchema: ArgumentSchema = { type: 'array', minItems: 2, maxItems: 2, items: { type: 'number' } }
export const querySchema: ArgumentSchema = {
  type: 'object', additionalProperties: false,
  properties: {
    kind: { type: 'string', enum: ['wall','opening','object','building','slab','roof','path'] },
    levelId: { type: 'string' },
    modelId: { type: 'string' },
    rect: { type: 'array', minItems: 4, maxItems: 4, items: { type: 'number' }, description: '[minX,minZ,maxX,maxZ] metres' },
    contained: { type: 'boolean', description: 'Require full containment in rect instead of intersection.' },
    near: { ...pointSchema, description: 'Sort by distance from [x,z] to footprint bounds.' },
    nearId: { type: 'string', description: 'Sort by gap from another footprint, excluding itself.' },
    radius: { type: 'number', minimum: 0, description: 'Maximum gap in metres from near or nearId.' },
    limit: { type: 'integer', minimum: 1, maximum: 1000 },
    offset: { type: 'integer', minimum: 0 },
  },
}

type Bounds = [number, number, number, number]

function extent(points: Vec2[], padX = 0, padZ = padX): Bounds {
  const xs = points.map(p => p[0]), zs = points.map(p => p[1])
  return [Math.min(...xs) - padX, Math.min(...zs) - padZ, Math.max(...xs) + padX, Math.max(...zs) + padZ]
}

// Plan geometry works for inactive floors and unrendered edits inside a transaction.
export function boundsOf(doc: EditorDocument, entity: Entity): Bounds {
  if (entity.kind === 'wall' || entity.kind === 'opening') {
    const wall = entity.kind === 'wall' ? entity : doc.entities[entity.wallId]
    if (wall?.kind !== 'wall') throw new Error('门窗缺少宿主墙。')
    const dx = wall.b[0] - wall.a[0], dz = wall.b[1] - wall.a[1]
    const length = Math.hypot(dx, dz) || 1
    const at = (t: number): Vec2 => [wall.a[0] + dx * t / length, wall.a[1] + dz * t / length]
    const points = entity.kind === 'wall' ? [wall.a, wall.b]
      : [at(entity.offset - entity.width / 2), at(entity.offset + entity.width / 2)]
    return extent(points, Math.abs(dz) * wall.thickness / (2 * length), Math.abs(dx) * wall.thickness / (2 * length))
  }
  if (entity.kind === 'path') return extent(entity.points, entity.width / 2)
  if (entity.kind === 'object' || entity.kind === 'slab') {
    return extent(planCorners(doc, entity) ?? [[entity.x, entity.z]])
  }
  const panel = entity.kind === 'building' ? buildingFootprint(entity) : entity
  const extra = entity.kind === 'roof' ? entity.overhang : 0
  const w = panel.w / 2 + extra, d = panel.d / 2 + extra
  const c = Math.abs(Math.cos(entity.rot)), s = Math.abs(Math.sin(entity.rot))
  return extent([[panel.x, panel.z]], w * c + d * s, w * s + d * c)
}

function gap(a: Bounds, b: Bounds) {
  return Math.hypot(Math.max(0, a[0]-b[2], b[0]-a[2]), Math.max(0, a[1]-b[3], b[1]-a[3]))
}

export function findEntities(doc: EditorDocument, args: Record<string, unknown>) {
  const { kind, modelId, levelId, nearId, contained } = args
  const rect = args.rect as Bounds | undefined
  const near = args.near as Vec2 | undefined
  if (levelId !== undefined && !doc.levels.some(level => level.id === levelId)) throw new Error('未知 levelId。')
  if (rect && (rect[0] > rect[2] || rect[1] > rect[3])) throw new Error('rect 要求最小坐标在前。')
  if (contained && !rect) throw new Error('contained 需要 rect。')
  if (near && nearId !== undefined) throw new Error('near 和 nearId 只能选择一个。')
  let origin: Bounds | undefined
  if (near) origin = extent([near])
  if (typeof nearId === 'string') {
    if (!Object.hasOwn(doc.entities, nearId)) throw new Error('未知 nearId。')
    origin = boundsOf(doc, doc.entities[nearId])
  }
  if (args.radius !== undefined && !origin) throw new Error('radius 需要 near 或 nearId。')
  const hits = []
  for (const id of doc.entityOrder) {
    const entity = doc.entities[id]
    if (id === nearId || (kind && entity.kind !== kind)) continue
    if (modelId !== undefined && (entity.kind !== 'object' || entity.modelId !== modelId)) continue
    const host = entity.kind === 'opening' ? doc.entities[entity.wallId] : entity
    if (levelId !== undefined && (!host || host.kind === 'opening' || host.levelId !== levelId)) continue
    const bounds = boundsOf(doc, entity)
    if (rect && (contained
      ? bounds[0] < rect[0] || bounds[1] < rect[1] || bounds[2] > rect[2] || bounds[3] > rect[3]
      : gap(bounds, rect) > 0)) continue
    const distance = origin ? gap(bounds, origin) : undefined
    if (typeof args.radius === 'number' && distance! > args.radius) continue
    hits.push({ entity, bounds, distance })
  }
  if (origin) hits.sort((a, b) => a.distance! - b.distance!)
  const offset = Number(args.offset ?? 0), limit = Number(args.limit ?? 300)
  const page = hits.slice(offset, offset + limit)
  return { total: hits.length, offset, limit, page, ids: page.map(hit => hit.entity.id) }
}
