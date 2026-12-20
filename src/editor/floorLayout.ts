import { levelRooms, type DetectedRoom } from './builders/rooms'
import { obbOverlap } from './geom'
import type { EditorDocument, Level, SlabDefaults, SlabEntity } from './types'

type Footprint = Pick<SlabEntity, 'x' | 'z' | 'rot' | 'w' | 'd'>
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
  const bounds = (r: Footprint) => ({ ...r, hw: r.w / 2, hd: r.d / 2 })
  return obbOverlap(bounds(a), bounds(b), -1e-7)
}

export function containsPanel(a: Footprint, b: Footprint) {
  const c = Math.cos(a.rot), s = Math.sin(a.rot)
  const dx = b.x - a.x, dz = b.z - a.z
  const u = Math.abs(Math.cos(b.rot - a.rot)), v = Math.abs(Math.sin(b.rot - a.rot))
  return 2 * Math.abs(dx * c - dz * s) + b.w * u + b.d * v <= a.w + 1e-6 &&
    2 * Math.abs(dx * s + dz * c) + b.w * v + b.d * u <= a.d + 1e-6
}

// Partition an orthogonal loop in its own coordinate system. A bounding box
// alone would bridge courtyards and the missing corner of an L-shaped plan.
export function roomPanels(room: DetectedRoom): Footprint[] {
  const { polygon, rect } = room
  if (Math.abs(rect.width * rect.depth - room.area) < 1e-7) {
    return [{ x: rect.center[0], z: rect.center[1], w: rect.width, d: rect.depth, rot: rect.rot }]
  }
  const rot = -Math.atan2(polygon[1][1] - polygon[0][1], polygon[1][0] - polygon[0][0])
  const c = Math.cos(rot), s = Math.sin(rot)
  const points = polygon.map(([x, z]) => ({ x: x * c - z * s, z: x * s + z * c }))
  const edges = points.map((a, i) => ({ a, b: points[(i + 1) % points.length] }))
  if (edges.some(({ a, b }) => Math.min(Math.abs(a.x - b.x), Math.abs(a.z - b.z)) > 1e-7)) return []
  const rows = points.map(p => p.z).sort((a, b) => a - b).filter((z, i, all) => !i || z - all[i - 1] > 1e-7)
  const panels: Footprint[] = []
  for (let i = 1; i < rows.length; i++) {
    const z = (rows[i] + rows[i - 1]) / 2
    const cuts = edges.filter(({ a, b }) => (a.z > z) !== (b.z > z)).map(({ a }) => a.x).sort((a, b) => a - b)
    for (let j = 1; j < cuts.length; j += 2) {
      const x = (cuts[j - 1] + cuts[j]) / 2
      panels.push({ x: x * c + z * s, z: -x * s + z * c, w: cuts[j] - cuts[j - 1], d: rows[i] - rows[i - 1], rot })
    }
  }
  return Math.abs(panels.reduce((sum, p) => sum + p.w * p.d, 0) - room.area) < 1e-6 ? panels : []
}

export function floorLayout(doc: EditorDocument, sourceId: string, defaults: SlabDefaults) {
  const panels: FloorPanel[] = []
  const heights = new Map<number, number>()
  let unsupported = 0
  for (const e of Object.values(doc.entities)) {
    if (e.kind === 'opening' || e.levelId !== sourceId) continue
    if (e.kind === 'slab' && e.style !== 'deck') {
      const { x, z, rot, w, d, style, thickness } = e
      panels.push({ x, z, rot, w, d, style, thickness })
    } else if (e.kind === 'wall') {
      const length = Math.hypot(e.a[0] - e.b[0], e.a[1] - e.b[1])
      heights.set(e.height, (heights.get(e.height) ?? 0) + length)
    }
  }
  const wallHeight = [...heights].sort((a, b) => b[1] - a[1])[0]?.[0]
  const finish = defaults.style === 'deck' ? { ...defaults, style: 'concrete' as const } : defaults
  if (heights.size) {
    for (const room of levelRooms(doc, sourceId)) {
      const parts = roomPanels(room)
      if (!parts.length) unsupported++
      for (const part of parts) {
        if (!panels.some(p => panelsIntersect(p, part))) panels.push({ ...part, ...finish })
      }
    }
  }
  if (!panels.length && !heights.size) {
    for (const roof of Object.values(doc.entities)) {
      if (roof.kind !== 'roof' || roof.levelId !== sourceId) continue
      const { x, z, rot, overhang } = roof
      const w = roof.w - 2 * overhang, d = roof.d - 2 * overhang
      if (w >= .3 && d >= .3) panels.push({ x, z, rot, w, d, ...finish })
    }
  }
  return { panels, wallHeight, mixedHeights: heights.size > 1, unsupported }
}
