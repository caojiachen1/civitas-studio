import { buildingFootprint } from './buildingFootprint'
import { getModel } from '../models/registry'
import type { ObjectShape } from './objectSize'
import type { Entity, Level, ModelDef, ObjectEntity, PathEntity, Vec2, WallEntity } from './types'
import { collidersOverlap, entityCollider, modelCollider, wallCollider } from './modelCollision'
import { stairContinuations } from './circulation'
import {
  distanceToPathCenter,
  dist2,
  getPathBundle,
  isPointOnWater,
  obbOverlap,
  pathCenterlinesCross,
  type OBB,
} from './geom'

export interface CheckResult {
  valid: boolean
  reason: string
}

const OK: CheckResult = { valid: true, reason: '' }

export function wallOBB(wall: WallEntity): OBB {
  const len = dist2(wall.a, wall.b)
  const angle = Math.atan2(wall.b[1] - wall.a[1], wall.b[0] - wall.a[0])
  return {
    x: (wall.a[0] + wall.b[0]) / 2,
    z: (wall.a[1] + wall.b[1]) / 2,
    hw: len / 2,
    hd: wall.thickness / 2,
    rot: -angle,
  }
}

export function objectOBB(x: number, z: number, rot: number, w: number, d: number, scale = 1, shape: ObjectShape = {}): OBB {
  return { x, z, hw: w * scale * (shape.scaleX ?? 1) / 2, hd: d * scale * (shape.scaleZ ?? 1) / 2, rot }
}

function onAsphalt(x: number, z: number, entities: Entity[]): boolean {
  for (const entity of entities) {
    if (entity.kind !== 'path' || (entity.pathType !== 'road' && entity.pathType !== 'bridge')) continue
    if (distanceToPathCenter(x, z, entity) < entity.width / 2 - 0.05) return true
  }
  return false
}

export function checkWallPlacement(
  a: Vec2,
  b: Vec2,
  thickness: number,
  levelId: string,
  entities: Entity[],
  ignoreId?: string,
): CheckResult {
  const length = dist2(a, b)
  if (![...a, ...b, thickness, length].every(Number.isFinite) || thickness <= 0) {
    return { valid: false, reason: '墙体坐标或厚度无效' }
  }
  if (length < 0.25 - 1e-9) return { valid: false, reason: '墙体太短（至少 0.25 m）' }
  if (isPointOnWater(a[0], a[1], entities) || isPointOnWater(b[0], b[1], entities)) {
    return { valid: false, reason: '不能在河面上建造墙体' }
  }
  const mid: Vec2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  if (isPointOnWater(mid[0], mid[1], entities)) {
    return { valid: false, reason: '不能在河面上建造墙体' }
  }
  const obb = wallOBB({ id: '', kind: 'wall', levelId, a, b, height: 1, thickness, color: '' })
  for (const entity of entities) {
    if (entity.kind === 'wall' && entity.levelId === levelId && entity.id !== ignoreId) {
      const angleA = Math.atan2(b[1] - a[1], b[0] - a[0])
      const angleB = Math.atan2(entity.b[1] - entity.a[1], entity.b[0] - entity.a[0])
      const parallel = Math.abs(Math.sin(angleA - angleB)) < 0.02
      if (parallel && obbOverlap(obb, wallOBB(entity), -1e-6)) {
        return { valid: false, reason: '这段墙与已有墙体重叠' }
      }
    }
  }
  return OK
}

// Axis-aligned in the host's local frame. A contact is valid only when the
// whole footprint rests on the top and the sink cutout remains clear.
export function onWorktop(base: OBB, model: ModelDef, item: OBB) {
  if (!model.worktop) return false
  const c = Math.cos(base.rot), s = Math.sin(base.rot)
  const dx = item.x - base.x, dz = item.z - base.z
  const x = dx * c - dz * s, z = dx * s + dz * c
  const angle = item.rot - base.rot
  const a = Math.abs(Math.cos(angle)), b = Math.abs(Math.sin(angle))
  if (Math.abs(x) + a*item.hw + b*item.hd > base.hw + 1e-6 ||
      Math.abs(z) + b*item.hw + a*item.hd > base.hd + 1e-6) return false
  if (!model.basin) return true
  const [bx,bz,w,d] = model.basin
  const sx = 2*base.hw / model.footprint[0], sz = 2*base.hd / model.footprint[1]
  const local = { x, z, rot: angle, hw: item.hw, hd: item.hd }
  if (model.tap) {
    const [tx, tz, r] = model.tap
    if (obbOverlap(local, objectOBB(tx * sx, tz * sz, 0, 2 * r * sx, 2 * r * sz))) return false
  }
  return !obbOverlap(local, objectOBB(bx * sx, bz * sz, 0, w * sx, d * sz))
}

// Derive support from the pre-edit geometry. This also handles v1 files
// without adding persistent parent IDs or changing the sizes of appliances.
export function moveWorktopItems(before: ObjectEntity, after: ObjectEntity, entities: Entity[]) {
  const changes = new Map<string, ObjectEntity>()
  const model = getModel(before.modelId)
  if (!model?.worktop || before.modelId !== after.modelId) return changes
  const base = objectOBB(before.x, before.z, before.rot, ...model.footprint, before.scale, before)
  const next = objectOBB(after.x, after.z, after.rot, ...model.footprint, after.scale, after)
  const y = (before.offsetY ?? 0) + model.worktop * before.scale * (before.scaleY ?? 1)
  const offsetY = (after.offsetY ?? 0) + model.worktop * after.scale * (after.scaleY ?? 1)
  const c = Math.cos(before.rot), s = Math.sin(before.rot)
  const cos = Math.cos(after.rot), sin = Math.sin(after.rot)
  for (const item of entities) {
    if (item.kind !== 'object' || item.id === before.id || item.levelId !== before.levelId ||
        Math.abs((item.offsetY ?? 0) - y) > 0.00051) continue
    const def = getModel(item.modelId)
    if (!def || def.worktop || def.noCollide) continue
    const bounds = objectOBB(item.x, item.z, item.rot, ...def.footprint, item.scale, item)
    if (!onWorktop(base, model, bounds)) continue
    const dx = item.x - base.x, dz = item.z - base.z
    const u = (dx * c - dz * s) * next.hw / base.hw
    const v = (dx * s + dz * c) * next.hd / base.hd
    const x = next.x + u * cos + v * sin, z = next.z - u * sin + v * cos
    const rot = item.rot + (after.rot - before.rot)
    changes.set(item.id, { ...item, x, z, rot, offsetY, levelId: after.levelId })
  }
  return changes
}

export function checkWorktopResize(before: ObjectEntity, after: ObjectEntity, entities: Entity[]) {
  const model = getModel(before.modelId)
  if (!model) return null
  const bounds = (o: ObjectEntity, def: ModelDef) => objectOBB(o.x, o.z, o.rot, ...def.footprint, o.scale, o)
  const error = '调整后物品会超出台面或与水槽冲突'
  if (model.worktop) {
    const base = bounds(after, model)
    for (const item of moveWorktopItems(before, after, entities).values()) {
      const def = getModel(item.modelId)
      if (def && !onWorktop(base, model, bounds(item, def))) return error
    }
  } else if (!model.noCollide && before.offsetY) {
    for (const host of entities) {
      if (host.kind !== 'object' || host.levelId !== before.levelId) continue
      const def = getModel(host.modelId)
      if (!def?.worktop || Math.abs((host.offsetY ?? 0) + def.worktop * host.scale * (host.scaleY ?? 1) - before.offsetY) > 0.00051) continue
      const base = bounds(host, def)
      if (onWorktop(base, def, bounds(before, model)) && !onWorktop(base, def, bounds(after, model))) return error
    }
  }
  return null
}

export function checkObjectPlacement(
  model: ModelDef,
  x: number,
  z: number,
  rot: number,
  scale: number,
  levelId: string,
  entities: Entity[],
  footprints: Map<string, [number, number]>,
  ignoreId?: string,
  shape: ObjectShape = {},
  ignoreCollisions?: ReadonlySet<string>,
  levels?: Level[],
): CheckResult {
  if (![x, z, rot, shape.offsetY ?? 0].every(Number.isFinite) ||
      ![scale, shape.scaleX ?? 1, shape.scaleY ?? 1, shape.scaleZ ?? 1].every(v => Number.isFinite(v) && v > 0)) {
    return { valid: false, reason: '构件尺寸或位置无效' }
  }
  if (Math.abs(x) > 280 || Math.abs(z) > 280) return { valid: false, reason: '超出可建造范围' }
  const rule = model.placement ?? 'any'
  const water = isPointOnWater(x, z, entities, 0.05)
  const asphalt = onAsphalt(x, z, entities)
  if (rule === 'on-water' && !water) return { valid: false, reason: '需要放置在河面上' }
  if (rule === 'on-road' && !asphalt) return { valid: false, reason: '需要放置在道路上' }
  if (rule !== 'on-water' && water) return { valid: false, reason: '不能放置在水面上' }
  if (rule !== 'on-road' && asphalt) {
    if (rule === 'indoor' || rule === 'outdoor') return { valid: false, reason: '请将其放置在路边的地面上' }
  }
  if (model.noCollide) return OK
  const obb = objectOBB(x, z, rot, model.footprint[0], model.footprint[1], scale, shape)
  const bottom = shape.offsetY ?? 0
  const candidateId = ignoreId ?? '__collision_preview__'
  const continued = levels && (model.stairs?.terminalGuard || entities.some(e => e.kind === 'object' && getModel(e.modelId)?.stairs?.terminalGuard))
    ? stairContinuations({ levels, entities: Object.fromEntries([
      ...entities.filter(e => e.id !== candidateId).map(e => [e.id,e] as const),
      [candidateId, { id:candidateId, kind:'object', modelId:model.id, levelId,x,z,rot,scale,...shape }],
    ]) }) : undefined
  const candidate = modelCollider(model, x, z, rot, scale, shape, continued?.has(candidateId))
  for (const entity of entities) {
    if (entity.id === ignoreId || ignoreCollisions?.has(entity.id)) continue
    if (entity.kind === 'object' && entity.levelId === levelId) {
      const def = getModel(entity.modelId)
      if (def?.noCollide) continue
      const fp = def?.footprint ?? footprints.get(entity.modelId)
      const otherBottom = entity.offsetY ?? 0
      // Retain the explicit support rule for worktops, sinks and tap bases.
      // Successful support still checks the geometry above the work surface.
      if (fp) {
        const other = objectOBB(entity.x, entity.z, entity.rot, fp[0], fp[1], entity.scale, entity)
        if (obbOverlap(obb, other)) {
          if (def?.worktop && Math.abs(bottom - otherBottom - def.worktop * entity.scale * (entity.scaleY ?? 1)) <= 0.00051 && !onWorktop(other, def, obb)) return { valid: false, reason: '物品超出台面或与水槽冲突' }
          if (model.worktop && Math.abs(otherBottom - bottom - model.worktop * scale * (shape.scaleY ?? 1)) <= 0.00051 && !onWorktop(obb, model, other)) return { valid: false, reason: '物品超出台面或与水槽冲突' }
        }
      }
      if (collidersOverlap(candidate, entityCollider(entity, continued?.has(entity.id)))) return { valid: false, reason: '与已有物件重叠' }
    }
    if (entity.kind === 'wall' && entity.levelId === levelId) {
      if (collidersOverlap(candidate, wallCollider(entity, entities, candidate))) return { valid: false, reason: '与墙体碰撞' }
    }
  }
  return OK
}

export function checkOpeningPlacement(
  wall: WallEntity,
  offset: number,
  width: number,
  height: number,
  sill: number,
  openings: Entity[],
  ignoreId?: string,
): CheckResult {
  const length = dist2(wall.a, wall.b)
  if (![length, offset, width, height, sill, wall.height].every(Number.isFinite) || width <= 0 || height <= 0 || sill < 0) {
    return { valid: false, reason: '门窗尺寸或位置无效' }
  }
  if (offset - width / 2 < 0.12 - 1e-9) return { valid: false, reason: '距离墙体端点太近' }
  if (offset + width / 2 > length - 0.12 + 1e-9) return { valid: false, reason: '距离墙体端点太近' }
  if (sill + height > wall.height - 0.06 + 1e-9) return { valid: false, reason: '洞口超出墙体高度' }
  for (const entity of openings) {
    if (entity.kind !== 'opening' || entity.wallId !== wall.id || entity.id === ignoreId) continue
    const aMin = offset - width / 2
    const aMax = offset + width / 2
    const bMin = entity.offset - entity.width / 2
    const bMax = entity.offset + entity.width / 2
    if (aMin < bMax + 0.1 - 1e-9 && aMax > bMin - 0.1 + 1e-9) return { valid: false, reason: '与已有门窗重叠' }
  }
  return OK
}

export function checkWallEdit(wall: WallEntity, entities: Entity[]): CheckResult {
  if (!Number.isFinite(wall.height) || wall.height <= 0) return { valid: false, reason: '墙高无效' }
  const check = checkWallPlacement(wall.a, wall.b, wall.thickness, wall.levelId, entities, wall.id)
  if (!check.valid) return check
  for (const opening of entities) {
    if (opening.kind !== 'opening' || opening.wallId !== wall.id) continue
    const fit = checkOpeningPlacement(wall, opening.offset, opening.width, opening.height, opening.sill, [])
    if (!fit.valid) return { valid: false, reason: '已有门窗无法保留，' + fit.reason }
  }
  return OK
}

// Only coincident endpoints belong to a joint. A wall crossing a segment or
// ending on its middle must not pull the entire host along with it.
export function wallJointEdit(before: WallEntity, next: WallEntity, entities: Entity[], join: boolean) {
  const changes = new Map<string, WallEntity>([[next.id, next]])
  if (join && next.levelId === before.levelId && (before.a !== next.a || before.b !== next.b)) {
    const move = (p: Vec2) => {
      if (before.a !== next.a && dist2(p, before.a) <= 0.001) return next.a
      if (before.b !== next.b && dist2(p, before.b) <= 0.001) return next.b
      return p
    }
    for (const e of entities) {
      if (e.kind !== 'wall' || e.levelId !== before.levelId || e.id === before.id) continue
      const a = move(e.a), b = move(e.b)
      if (a !== e.a || b !== e.b) changes.set(e.id, { ...e, a, b })
    }
  }
  const candidate = entities.map((e) => changes.get(e.id) ?? e)
  for (const wall of changes.values()) {
    const check = checkWallEdit(wall, candidate)
    if (!check.valid) return { ...check, changes }
  }
  return { ...OK, changes }
}

function pointInOBB(x: number, z: number, obb: OBB, margin: number): boolean {
  const dx = x - obb.x
  const dz = z - obb.z
  const c = Math.cos(obb.rot)
  const s = Math.sin(obb.rot)
  const lx = dx * c - dz * s
  const lz = dx * s + dz * c
  return Math.abs(lx) <= obb.hw + margin && Math.abs(lz) <= obb.hd + margin
}

export function checkBuildingPlacement(
  building: Parameters<typeof buildingFootprint>[0],
  levelId: string,
  entities: Entity[],
  footprints: Map<string, [number, number]>,
  ignoreId?: string,
  ignoreCollisions?: ReadonlySet<string>,
): CheckResult {
  const footprint=buildingFootprint(building)
  const obb = objectOBB(footprint.x, footprint.z, footprint.rot, footprint.w, footprint.d)
  const c = Math.cos(building.rot)
  const s = Math.sin(building.rot)
  const halfW = footprint.w / 2
  const halfD = footprint.d / 2
  const corners: Vec2[] = [
    [footprint.x, footprint.z],
    ...([[-1, -1], [1, -1], [1, 1], [-1, 1]] as [number, number][]).map(
      ([sx, sz]) =>
        [
          footprint.x + sx * halfW * c + sz * halfD * s,
          footprint.z - sx * halfW * s + sz * halfD * c,
        ] as Vec2,
    ),
  ]
  for (const point of corners) {
    if (Math.abs(point[0]) > 275 || Math.abs(point[1]) > 275) {
      return { valid: false, reason: '超出可建造范围' }
    }
    if (isPointOnWater(point[0], point[1], entities, 0.2)) {
      return { valid: false, reason: '建筑不能建在水面上' }
    }
  }
  for (const entity of entities) {
    if (entity.id === ignoreId || ignoreCollisions?.has(entity.id)) continue
    if (entity.kind === 'path') {
      const half = entity.width / 2 + (entity.pathType === 'road' || entity.pathType === 'bridge' ? 1.6 : 0.4)
      const bundle = getPathBundle(entity)
      for (const sample of bundle.samples) {
        if (pointInOBB(sample.pos.x, sample.pos.z, obb, half + 0.3)) {
          return {
            valid: false,
            reason: entity.pathType === 'river' ? '建筑不能压在水面上' : '建筑不能压在道路上',
          }
        }
      }
      continue
    }
    if (entity.kind === 'opening') continue
    if (entity.kind === 'wall') {
      if (entity.levelId === levelId && obbOverlap(obb, wallOBB(entity), -0.03)) {
        return { valid: false, reason: '与已有墙体碰撞' }
      }
      continue
    }
    if (entity.kind === 'building') {
      const other=buildingFootprint(entity)
      if (obbOverlap(obb, objectOBB(other.x, other.z, other.rot, other.w, other.d), 0.3)) {
        return { valid: false, reason: '与已有建筑重叠' }
      }
      continue
    }
    if (entity.kind === 'object') {
      if (entity.levelId !== levelId) continue
      const fp = footprints.get(entity.modelId)
      if (!fp) continue
      if (obbOverlap(obb, objectOBB(entity.x, entity.z, entity.rot, fp[0], fp[1], entity.scale, entity), -0.02)) {
        return { valid: false, reason: '与已有物件重叠' }
      }
      continue
    }
    if (entity.kind === 'slab' || entity.kind === 'roof') {
      if (entity.levelId !== levelId) continue
      if (obbOverlap(obb, { x: entity.x, z: entity.z, hw: entity.w / 2, hd: entity.d / 2, rot: entity.rot }, -0.04)) {
        return { valid: false, reason: '与已有楼板或屋顶重叠' }
      }
    }
  }
  return OK
}

export function checkPathPlacement(path: PathEntity, entities: Entity[], ignoreId?: string): CheckResult {
  if (path.points.length < 2) return { valid: false, reason: '路径至少需要两个控制点' }
  let length = 0
  for (let i = 0; i < path.points.length - 1; i++) length += dist2(path.points[i], path.points[i + 1])
  if (length < 1.2) return { valid: false, reason: '路径太短' }
  if (path.pathType === 'bridge') {
    if (path.bridgeHeight < 0.8) return { valid: false, reason: '桥面高度过低' }
    return OK
  }
  for (const entity of entities) {
    if (entity.id === ignoreId || entity.kind !== 'path') continue
    if (entity.pathType === 'bridge' && entity.id === ignoreId) continue
    if (path.pathType === 'river') {
      if (entity.pathType !== 'river' && entity.pathType !== 'bridge' && pathCenterlinesCross(path, entity)) {
        return { valid: false, reason: '河流与已建道路/步道相交' }
      }
    } else {
      if (entity.pathType === 'river' && pathCenterlinesCross(path, entity)) {
        return {
          valid: false,
          reason: path.pathType === 'road' ? '道路跨越河流，请改用桥梁' : '此处跨越河流，无法铺设',
        }
      }
    }
    if (path.pathType === 'fence' && entity.pathType === 'footpath' && pathCenterlinesCross(path, entity)) {
      return { valid: false, reason: '围栏不能横穿步道' }
    }
    if (path.pathType === 'footpath' && entity.pathType === 'fence' && pathCenterlinesCross(path, entity)) {
      return { valid: false, reason: '步道不能横穿围栏' }
    }
  }
  return OK
}

