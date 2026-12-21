import { getModel, getModelFootprints } from '../models/registry'
import { checkObjectPlacement } from './validation'
import { adjacentLevel } from './floorLayout'
import { openingStatus, syncStairOpenings } from './stairOpenings'
import { stairMetrics } from './circulation'
import type { EditorDocument, ObjectEntity, Vec2 } from './types'

export interface StairStackRow {
  levelId: string
  levelName: string
  upperLevelName: string
  action: 'add' | 'align' | 'keep' | 'skip'
  ready: boolean
  candidate?: ObjectEntity
  message: string
  riser?: number
}

export interface StairStackPlan {
  anchorId: string
  modelId: string
  rows: StairStackRow[]
  error?: string
}

export interface StairFloorSnap {
  candidate: ObjectEntity
  reference: ObjectEntity
  distance: number
  referenceDirection: [Vec2, Vec2]
  upDirection: [Vec2, Vec2]
}

export interface StairFloorReference {
  entity: ObjectEntity
  distance: number
  upDirection: [Vec2, Vec2]
}

function stairUpDirection(entity: ObjectEntity, modelId: string): [Vec2, Vec2] {
  const walk = getModel(modelId)?.stairs?.walk
  const start = walk?.[0]
  const next = start && walk?.find(point => point[1] > start[1] + 1e-6)
  if (!start || !next) return [[entity.x, entity.z], [entity.x, entity.z - 0.9]]
  const sx = entity.scale * (entity.scaleX ?? 1)
  const sz = entity.scale * (entity.scaleZ ?? 1)
  const dx = (next[0] - start[0]) * sx
  const dz = (next[2] - start[2]) * sz
  const c = Math.cos(entity.rot), s = Math.sin(entity.rot)
  const worldX = dx * c + dz * s
  const worldZ = -dx * s + dz * c
  const length = Math.hypot(worldX, worldZ) || 1
  const origin: Vec2 = [entity.x + start[0] * sx * c + start[2] * sz * s,
    entity.z - start[0] * sx * s + start[2] * sz * c]
  return [origin, [origin[0] + worldX / length * 0.9, origin[1] + worldZ / length * 0.9]]
}

function footprintDistance(raw: Vec2, entity: ObjectEntity, footprint: Vec2) {
  const dx = raw[0] - entity.x, dz = raw[1] - entity.z
  const c = Math.cos(entity.rot), s = Math.sin(entity.rot)
  const localX = dx * c - dz * s
  const localZ = dx * s + dz * c
  const halfWidth = footprint[0] * Math.abs(entity.scale * (entity.scaleX ?? 1)) / 2
  const halfDepth = footprint[1] * Math.abs(entity.scale * (entity.scaleZ ?? 1)) / 2
  return Math.hypot(Math.max(Math.abs(localX) - halfWidth, 0), Math.max(Math.abs(localZ) - halfDepth, 0))
}

/** Find the nearest matching stair on the immediately lower floor by footprint distance. */
export function stairFloorReference(doc: EditorDocument, modelId: string, levelId: string, raw: Vec2): StairFloorReference | null {
  const model = getModel(modelId)
  const lower = adjacentLevel(doc.levels, levelId, -1)
  if (!model?.stairs || !lower) return null
  let reference: StairFloorReference | null = null
  for (const entity of Object.values(doc.entities)) {
    if (entity.kind !== 'object' || entity.levelId !== lower.id || entity.modelId !== modelId) continue
    const distance = footprintDistance(raw, entity, model.footprint)
    if (!reference || distance < reference.distance ||
      (distance === reference.distance && entity.id.localeCompare(reference.entity.id) < 0)) {
      reference = { entity, distance, upDirection: stairUpDirection(entity, modelId) }
    }
  }
  return reference
}

/** Snap a stair placement on the active floor to the nearest matching stair below. */
export function stairFloorSnap(doc: EditorDocument, modelId: string, levelId: string, raw: Vec2, radius: number,
  rotationOffset = 0): StairFloorSnap | null {
  const model = getModel(modelId)
  const active = doc.levels.find(level => level.id === levelId)
  if (!model?.stairs || !active || !Number.isFinite(radius) || radius <= 0 || !Number.isFinite(rotationOffset)) return null
  const match = stairFloorReference(doc, modelId, levelId, raw)
  if (!match || match.distance > radius) return null
  const { entity: reference } = match
  const upper = adjacentLevel(doc.levels, levelId, 1)
  const offsetY = 0
  const scaleY = upper
    ? (upper.elevation - active.elevation) / (model.stairs.rise * reference.scale)
    : (reference.scaleY ?? 1)
  if (!Number.isFinite(scaleY) || scaleY <= 0) return null
  const candidate: ObjectEntity = {
    ...reference,
    id: `stair-floor-preview-${levelId}`,
    levelId,
    rot: reference.rot + rotationOffset,
    scaleY,
    offsetY,
    autoOpening: true,
  }
  return { candidate, reference, distance: match.distance, referenceDirection: match.upDirection,
    upDirection: stairUpDirection(candidate, modelId) }
}

/** Plan one same-position stair flight between every adjacent pair of floors. */
export function previewStairStack(doc: EditorDocument, anchorId: string): StairStackPlan {
  const anchor = doc.entities[anchorId]
  if (anchor?.kind !== 'object') return { anchorId, modelId: '', rows: [], error: '请选择楼梯作为位置模板' }
  if (anchor.modelId === 'stair-public' || anchor.modelId === 'stair-stone' || !getModel(anchor.modelId)?.stairs) {
    return { anchorId, modelId: anchor.modelId, rows: [], error: '请选择支持自动楼洞联动的楼梯作为位置模板' }
  }
  if (!adjacentLevel(doc.levels, anchor.levelId, 1)) {
    return { anchorId, modelId: anchor.modelId, rows: [], error: '位置模板所在楼层没有上层，请选择中间层或底层楼梯' }
  }
  const model = getModel(anchor.modelId)
  if (!model?.stairs || !model.stairs.rise || !anchor.scale) {
    return { anchorId, modelId: anchor.modelId, rows: [], error: '楼梯缺少有效的踏步参数' }
  }

  const footprints = getModelFootprints()
  const rows: StairStackRow[] = []
  const candidates: { rowIndex: number; candidate: ObjectEntity }[] = []
  const levels = [...doc.levels].sort((a, b) => a.elevation - b.elevation || a.id.localeCompare(b.id))
  for (const level of levels) {
    const upper = adjacentLevel(levels, level.id, 1)
    if (!upper) continue
    const stairsHere = Object.values(doc.entities).filter((entity): entity is ObjectEntity =>
      entity.kind === 'object' && entity.levelId === level.id && !!getModel(entity.modelId)?.stairs)
    if (stairsHere.length > 1) {
      rows.push({ levelId: level.id, levelName: level.name, upperLevelName: upper.name, action: 'skip', ready: false,
        message: '本层有多部楼梯，无法判断要对齐哪一部' })
      continue
    }
    const existing = stairsHere[0]
    if (existing && existing.modelId !== anchor.modelId) {
      rows.push({ levelId: level.id, levelName: level.name, upperLevelName: upper.name, action: 'skip', ready: false,
        message: `本层已有另一种楼梯（${getModel(existing.modelId)?.name ?? existing.modelId}），为避免覆盖已跳过` })
      continue
    }

    const targetRise = upper.elevation - level.elevation - (anchor.offsetY ?? 0)
    const scaleY = targetRise / (model.stairs.rise * anchor.scale)
    if (!Number.isFinite(scaleY) || scaleY <= 0) {
      rows.push({ levelId: level.id, levelName: level.name, upperLevelName: upper.name, action: 'skip', ready: false,
        message: '本层与上层的有效高差无效' })
      continue
    }
    const candidate: ObjectEntity = {
      ...anchor,
      id: existing?.id ?? `stair-stack-preview-${level.id}`,
      levelId: level.id,
      x: anchor.x,
      z: anchor.z,
      rot: anchor.rot,
      scale: anchor.scale,
      scaleX: anchor.scaleX,
      scaleY,
      scaleZ: anchor.scaleZ,
      offsetY: anchor.offsetY ?? 0,
      autoOpening: true,
    }
    const collision = checkObjectPlacement(model, candidate.x, candidate.z, candidate.rot, candidate.scale,
      level.id, Object.values(doc.entities), footprints, existing?.id, candidate, undefined, levels)
    if (!collision.valid) {
      rows.push({ levelId: level.id, levelName: level.name, upperLevelName: upper.name, action: 'skip', ready: false,
        message: collision.reason })
      continue
    }
    const metric = stairMetrics(candidate, levels)
    const detail = metric?.warnings.length ? ` · 注意：${metric.warnings.join('、')}` : ''
    const rowIndex = rows.push({ levelId: level.id, levelName: level.name, upperLevelName: upper.name,
      action: existing ? (stairStackCandidateChanged(existing, candidate) ? 'align' : 'keep') : 'add', ready: true,
      candidate, riser: metric?.riser, message: `净高 ${targetRise.toFixed(3)} m，踢面 ${((metric?.riser ?? 0) * 1000).toFixed(0)} mm${detail}` }) - 1
    candidates.push({ rowIndex, candidate })
  }

  // Simulate opening synchronization before displaying a row as ready. A stack
  // should never quietly leave a new flight without a matching upper-floor void.
  const simulated = { ...doc, entities: { ...doc.entities } }
  for (const item of candidates) simulated.entities[item.candidate.id] = item.candidate
  syncStairOpenings(simulated, candidates.map(item => item.candidate))
  for (const item of candidates) {
    const status = openingStatus(simulated, simulated.entities[item.candidate.id] as ObjectEntity)
    if (status?.pending) {
      const row = rows[item.rowIndex]
      row.action = 'skip'
      row.ready = false
      row.candidate = undefined
      row.message = status.text
    }
  }
  return { anchorId, modelId: anchor.modelId, rows }
}

export function stairStackCandidateChanged(existing: ObjectEntity, candidate: ObjectEntity) {
  return (['levelId', 'x', 'z', 'rot', 'scale', 'scaleX', 'scaleY', 'scaleZ', 'offsetY', 'autoOpening'] as const)
    .some(key => existing[key] !== candidate[key])
}

export interface StairStackApplyResult {
  added: number
  aligned: number
  skipped: string[]
  message: string
}
