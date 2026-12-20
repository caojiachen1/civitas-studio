import { getModel } from '../models/registry'
import { checkSlabHoles, holeContains, slabHoleFits } from './builders/slabs'
import { stairMetrics, stairOpening } from './circulation'
import { adjacentLevel, panelsIntersect } from './floorLayout'
import type { EditorDocument, Entity, Level, ObjectEntity, SlabEntity, SlabHole } from './types'

export function canLinkStair(e: Entity | undefined): e is ObjectEntity {
  return e?.kind === 'object' && e.modelId !== 'stair-public' && e.modelId !== 'stair-stone' &&
    !!getModel(e.modelId)?.stairs
}

function openingFor(stair: ObjectEntity, levels: Level[]) {
  const metrics = stairMetrics(stair, levels)!
  if (!metrics.upperLevelId || metrics.issues.length) return { metrics }
  const hole = { ...stairOpening(stair, getModel(stair.modelId)!), stairId: stair.id, id: 'stairwell_' + stair.id }
  return { metrics, hole }
}

// Only visit affected floors. Never mutate a slab shared with an undo snapshot.
// During a gizmo drag the store defers this step until the final transform.
export function syncStairOpenings(doc: EditorDocument, changes: Entity[], oldLevels?: Level[]) {
  const slabs = new Set<string>(), floors = new Set<string>(), moved = new Set<string>()
  for (const e of changes) {
    if (e.kind === 'slab') slabs.add(e.id)
    if (!canLinkStair(e)) continue
    moved.add(e.id)
    const target = adjacentLevel(doc.levels, e.levelId, 1)
    if (target) floors.add(target.id)
  }
  if (oldLevels) {
    for (const level of doc.levels) {
      const old = oldLevels.find(l => l.id === level.id)
      const before = adjacentLevel(oldLevels, level.id, 1)
      const after = adjacentLevel(doc.levels, level.id, 1)
      if (before?.id === after?.id && before?.elevation === after?.elevation && level.elevation === old?.elevation) continue
      if (before) floors.add(before.id)
      if (after) floors.add(after.id)
    }
  }
  if (!slabs.size && !floors.size) return doc
  const entities = Object.values(doc.entities)
  const targets = entities.filter((e): e is SlabEntity => e.kind === 'slab' && (slabs.has(e.id) || floors.has(e.levelId)))
  if (!targets.length) return doc
  const targetIds = new Set(targets.map(t => t.levelId))
  const byLevel = new Map<string, SlabHole[]>()
  for (const stair of entities) {
    if (!canLinkStair(stair) || stair.autoOpening === false) continue
    const target = adjacentLevel(doc.levels, stair.levelId, 1)
    if (!target || !targetIds.has(target.id)) continue
    const { hole } = openingFor(stair, doc.levels)
    if (!hole) continue
    const list = byLevel.get(target.id) ?? []
    list.push(hole)
    byLevel.set(target.id, list)
  }
  for (const slab of targets) {
    const old = slab.holes ?? []
    const holes = old.filter(h => !h.stairId)
    const linked = new Map(old.filter(h => h.stairId).map(h => [h.stairId, h]))
    // Existing stationary flights and all manual cuts have priority over a moved flight.
    const rank = (h: SlabHole) => linked.has(h.stairId) && !moved.has(h.stairId!) ? 0 : 1
    const candidates = slab.style === 'deck' ? [] : [...(byLevel.get(slab.levelId) ?? [])]
    for (const candidate of candidates.sort((a, b) => rank(a) - rank(b))) {
      if (!slabHoleFits(slab, candidate) || holes.some(h => holeContains(h, candidate))) continue
      const previous = linked.get(candidate.stairId)
      const next = { ...candidate, id: previous?.id ?? candidate.id + '_' + slab.id }
      if (checkSlabHoles({ ...slab, holes: [...holes, next] })) continue
      holes.push(previous && holeContains(previous, next) && holeContains(next, previous) ? previous : next)
    }
    if (holes.length !== old.length || holes.some((h, i) => h !== old[i])) {
      doc.entities[slab.id] = { ...slab, holes: holes.length ? holes : undefined }
    }
  }
  return doc
}

export function openingStatus(doc: EditorDocument, stair: ObjectEntity) {
  if (!canLinkStair(stair) || stair.autoOpening === false) return null
  const { metrics, hole } = openingFor(stair, doc.levels)
  if (!metrics.upperLevelId) return { text: '新建上层楼板后将自动开洞', pending: true }
  if (!hole) return { text: '升高与层高不符，选中楼梯后可点「踏步对齐上层」', pending: true }
  const slabs = Object.values(doc.entities).filter((e): e is SlabEntity =>
    e.kind === 'slab' && e.levelId === metrics.upperLevelId && e.style !== 'deck' && panelsIntersect(e, hole))
  if (!slabs.length) return { text: '楼梯上方没有楼板，补上后将自动开洞', pending: true }
  if (slabs.some(s => !slabHoleFits(s, hole))) return { text: '洞口跨板缝或越界，请移入一块完整楼板内', pending: true }
  if (slabs.some(s => !s.holes?.some(h => holeContains(h, hole)))) {
    return { text: '尚未开洞，请检查已有洞口是否冲突或重新启用自动开洞', pending: true }
  }
  return { text: slabs.some(s => s.holes?.some(h => h.stairId === stair.id))
    ? '已在上层开洞，移动、旋转或删除楼梯时同步更新' : '已沿用现有洞口，原洞口保持独立', pending: false }
}
