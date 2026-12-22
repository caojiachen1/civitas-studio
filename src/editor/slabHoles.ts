import { useEditor, uid } from './store'
import type { Level, SlabEntity, SlabHole } from './types'
import { checkSlabHoles, holeContains, slabHoleFits } from './builders/slabs'

export interface CutFloorOpeningInput {
  x: number
  z: number
  width: number
  depth: number
  rot?: number
  levelId?: string
  fromLevelId?: string
  allAbove?: boolean
}

export interface CutFloorOpeningSuccess {
  slabs: string[]
  levels: string[]
  holes: number
}

export interface CutFloorOpeningFailure {
  error: string
}

export function cutFloorOpening(
  input: CutFloorOpeningInput,
): CutFloorOpeningSuccess | CutFloorOpeningFailure {
  const state = useEditor.getState()
  const doc = state.doc
  if (input.fromLevelId && !doc.levels.some((level) => level.id === input.fromLevelId)) return { error: '未找到起始楼层。' }
  const source =
    doc.levels.find((level) => level.id === (input.fromLevelId ?? doc.activeLevelId)) ??
    doc.levels.find((level) => level.id === doc.activeLevelId) ??
    doc.levels[0]
  if (!source) return { error: '当前项目没有楼层。' }

  const sorted = [...doc.levels].sort((a, b) => a.elevation - b.elevation)
  let targets: Level[]
  if (input.levelId) {
    const target = doc.levels.find((level) => level.id === input.levelId)
    if (!target) return { error: '未找到目标楼层。' }
    targets = [target]
  } else {
    const above = sorted.filter((level) => level.elevation > source.elevation + 0.01)
    if (above.length === 0) return { error: '当前楼层上方没有楼板。' }
    targets = input.allAbove ? above : [above[0]]
  }

  const hole: SlabHole = {
    id: uid('hole'), x: input.x, z: input.z, w: input.width, d: input.depth, rot: input.rot ?? 0,
  }
  if (![hole.x, hole.z, hole.w, hole.d, hole.rot].every(Number.isFinite) ||
    Math.min(hole.w, hole.d) < 0.2 || Math.max(hole.w, hole.d) > 40) return { error: '洞口坐标或尺寸无效。' }

  const affected: SlabEntity[] = []
  let alreadyOpen = false
  for (const level of targets) {
    const slabs = Object.values(doc.entities).filter(
      (entity): entity is SlabEntity => entity.kind === 'slab' && entity.levelId === level.id,
    )
    for (const slab of slabs) {
      const existing = slab.holes ?? []
      if (!slabHoleFits(slab, hole)) continue
      if (existing.some((other) => holeContains(other, hole))) {
        alreadyOpen = true
        continue
      }
      const candidate = { ...slab, holes: [...existing, { ...hole, id: uid('hole') }] }
      const error = checkSlabHoles(candidate)
      if (error) return { error }
      affected.push(candidate)
    }
  }

  if (affected.length === 0) {
    if (alreadyOpen) return { slabs: [], levels: [], holes: 0 }
    return { error: '该位置没有完全覆盖这个洞口的楼板；请缩小洞口或移动到楼板中部。' }
  }

  state.beginHistory('楼板开洞')
  for (const slab of affected) {
    state.updateEntity(slab.id, { holes: slab.holes }, false)
  }

  return {
    slabs: affected.map((slab) => slab.id),
    levels: [...new Set(affected.map((slab) => slab.levelId))],
    holes: affected.length,
  }
}

export function addSlabHole(
  slab: SlabEntity,
  hole: Omit<SlabHole, 'id'> & { id?: string },
): SlabHole[] | null {
  const next: SlabHole = {
    id: hole.id ?? uid('hole'),
    x: hole.x,
    z: hole.z,
    w: hole.w,
    d: hole.d,
    rot: hole.rot,
  }
  const holes = [...(slab.holes ?? []), next]
  return checkSlabHoles({ ...slab, holes }) ? null : holes
}
