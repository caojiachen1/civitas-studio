import type { Entity, Vec2 } from './types'
import { moveSlabHoles } from './builders/slabs'
import { dist2 } from './geom'
import { moveWorktopItems } from './validation'

export interface GroupTransform {
  dx: number
  dz: number
  angle: number
  origin: Vec2
}

function pointAround(point: Vec2, transform: GroupTransform): Vec2 {
  const c = Math.cos(transform.angle)
  const s = Math.sin(transform.angle)
  const x = point[0] - transform.origin[0]
  const z = point[1] - transform.origin[1]
  return [
    // Match Three.js rotation.y and the plan's X/Z convention. A positive
    // Y rotation moves +X toward -Z.
    transform.origin[0] + x * c + z * s + transform.dx,
    transform.origin[1] - x * s + z * c + transform.dz,
  ]
}

export function canGroupTransform(entity: Entity): boolean {
  return entity.kind !== 'opening'
}

/** Openings belong to their wall and inherit its rigid transform exactly once. */
export function groupSelectionIds(ids: string[], entities: Record<string, Entity>): string[] {
  const result = new Set<string>()
  for (const id of ids) {
    const entity = entities[id]
    const target = entity?.kind === 'opening' ? entities[entity.wallId] : entity
    if (target && canGroupTransform(target)) result.add(target.id)
  }
  return [...result]
}

/** Resolve dependencies from pointer-down geometry, without accumulating frame errors. */
export function groupTransformChanges(next: Entity[], source: Record<string, Entity>, joinWalls: boolean) {
  const changes = new Map(next.filter(entity => source[entity.id]).map(entity => [entity.id, entity]))
  const all = Object.values(source)
  if (joinWalls) {
    const joints: { from: Vec2; to: Vec2; levelId: string }[] = []
    for (const after of next) {
      const before = source[after.id]
      if (before?.kind !== 'wall' || after.kind !== 'wall' || before.levelId !== after.levelId) continue
      joints.push({ from: before.a, to: after.a, levelId: before.levelId },
        { from: before.b, to: after.b, levelId: before.levelId })
    }
    for (const entity of all) {
      if (entity.kind !== 'wall' || changes.has(entity.id)) continue
      const jointA = joints.find(joint => joint.levelId === entity.levelId && dist2(entity.a, joint.from) <= 0.001)
      const jointB = joints.find(joint => joint.levelId === entity.levelId && dist2(entity.b, joint.from) <= 0.001)
      if (jointA || jointB) changes.set(entity.id, { ...entity, a:jointA?.to ?? entity.a, b:jointB?.to ?? entity.b })
    }
  }
  for (const after of next) {
    const before = source[after.id]
    if (before?.kind !== 'object' || after.kind !== 'object') continue
    for (const [id, item] of moveWorktopItems(before, after, all)) {
      // Explicit group members already received the same rigid transform.
      if (!changes.has(id)) changes.set(id, item)
    }
  }
  return changes
}

/** Transform one entity from its drag-start value so frame updates never accumulate rounding error. */
export function transformEntity(entity: Entity, transform: GroupTransform): Entity | null {
  if (entity.kind === 'opening') return null
  if (entity.kind === 'wall') {
    return { ...entity, a: pointAround(entity.a, transform), b: pointAround(entity.b, transform) }
  }
  if (entity.kind === 'path') {
    return { ...entity, points: entity.points.map(point => pointAround(point, transform)) }
  }
  const [x, z] = pointAround([entity.x, entity.z], transform)
  if (entity.kind === 'slab') {
    const moved = { ...entity, x, z, rot: entity.rot + transform.angle }
    return { ...moved, holes: moveSlabHoles(entity, moved) }
  }
  return { ...entity, x, z, rot: entity.rot + transform.angle }
}

