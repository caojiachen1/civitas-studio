import { detectOuterBoundaries, levelRooms, type DetectedRoom } from './builders/rooms'
import { polygonContains, polygonIntersection, polygonPanels, uncoveredPanels, type Footprint } from './slabOutline'
import type { EditorDocument, Level, SlabDefaults, WallEntity } from './types'

type FloorPanel = Footprint & SlabDefaults

export function adjacentLevel(levels: Level[], id: string, direction: -1 | 1) {
  const source = levels.find(l => l.id === id)
  if (!source) return
  let nearest: Level | undefined
  for (const level of levels) {
    if ((level.elevation - source.elevation) * direction <= .01) continue
    if (!nearest || (level.elevation - nearest.elevation) * direction < 0) nearest = level
  }
  return nearest
}

export function panelsIntersect(a: Footprint, b: Footprint) {
  return polygonIntersection(a,b)>1e-7
}

export function containsPanel(a: Footprint,b: Footprint) {
  return polygonContains(a,b)
}

export function roomPanels(room: DetectedRoom): Footprint[] {
  return polygonPanels([[room.polygon]])
}

export function floorLayout(doc: EditorDocument, sourceId: string, defaults: SlabDefaults) {
  const panels: FloorPanel[] = []
  const heights = new Map<number, number>()
  for (const e of Object.values(doc.entities)) {
    if (e.kind === 'opening' || e.levelId !== sourceId) continue
    if (e.kind === 'slab' && e.style !== 'deck') {
      const { x, z, rot, w, d, style, thickness, outline, voids } = e
      panels.push({ x, z, rot, w, d, style, thickness, outline, voids })
    } else if (e.kind === 'wall') {
      const length = Math.hypot(e.a[0] - e.b[0], e.a[1] - e.b[1])
      heights.set(e.height, (heights.get(e.height) ?? 0) + length)
    }
  }
  const wallHeight = [...heights].sort((a, b) => b[1] - a[1])[0]?.[0]
  const finish = defaults.style === 'deck' ? { ...defaults, style: 'concrete' as const } : defaults
  if (heights.size) {
    const walls = Object.values(doc.entities).filter((e): e is WallEntity => e.kind === 'wall' && e.levelId === sourceId)
    const roomFootprints = [
      ...levelRooms(doc,sourceId).flatMap(roomPanels),
      ...polygonPanels(detectOuterBoundaries(walls).map(boundary => [boundary])),
    ]
    panels.push(...uncoveredPanels(roomFootprints,panels).map(panel=>({...panel,...finish})))
  }

  if (!panels.length && !heights.size) {
    for (const roof of Object.values(doc.entities)) {
      if (roof.kind !== 'roof' || roof.levelId !== sourceId) continue
      const { x, z, rot, overhang } = roof
      const w = roof.w - 2 * overhang, d = roof.d - 2 * overhang
      if (w >= .3 && d >= .3) panels.push({ x, z, rot, w, d, ...finish })
    }
  }
  return { panels, wallHeight, mixedHeights: heights.size > 1 }
}
