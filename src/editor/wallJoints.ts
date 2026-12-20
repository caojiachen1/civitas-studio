import { dist2, projectPointOnSegment } from './geom'
import type { Entity, WallEntity } from './types'

// X offsets of each end on the local -Z and +Z faces, relative to the axis.
export type WallEnds = [number, number, number, number]
export const squareEnds: WallEnds = [0, 0, 0, 0]

// Intersect the offset faces at a corner. At a T, the continuous wall owns
// the junction and the incoming wall terminates at its near face.
export function wallJoints(entities: Entity[]) {
  const walls = entities.filter((e): e is WallEntity => e.kind === 'wall')
  const result = new Map<string, WallEnds>()
  for (const wall of walls) {
    const length = dist2(wall.a, wall.b)
    const dx = (wall.b[0] - wall.a[0]) / length, dz = (wall.b[1] - wall.a[1]) / length
    const offsets: WallEnds = [0, 0, 0, 0]
    const half = wall.thickness / 2
    for (const end of [0, 1]) {
      const p = end ? wall.b : wall.a
      const inward = end ? -1 : 1
      let opposite = false
      let previousCross = 0
      for (const other of walls) {
        if (other === wall || other.levelId !== wall.levelId) continue
        if (p[0] < Math.min(other.a[0], other.b[0]) - 0.001 || p[0] > Math.max(other.a[0], other.b[0]) + 0.001 ||
            p[1] < Math.min(other.a[1], other.b[1]) - 0.001 || p[1] > Math.max(other.a[1], other.b[1]) + 0.001) continue
        const hit = projectPointOnSegment(p, other.a, other.b)
        if (hit.distance > 0.001) continue
        const len = dist2(other.a, other.b)
        const sign = hit.t < 0.5 ? 1 : -1
        const x = sign * (other.b[0] - other.a[0]) / len
        const z = sign * (other.b[1] - other.a[1]) / len
        const cross = dx * z - dz * x, dot = dx * x + dz * z
        if (Math.abs(cross) < 1e-5) {
          if (inward * dot < 0) opposite = true
          continue
        }
        const through = Math.min(hit.t, 1 - hit.t) * len > 0.001 || cross * previousCross < 0
        previousCross = cross
        for (const face of [-1, 1]) {
          const side = through ? Math.sign(cross) : face
          const shift = (face * half * dot + inward * side * other.thickness / 2) / cross
          // Avoid spikes and inverted end faces at acute angles or on short stubs.
          if (Math.abs(shift) <= Math.min(half * 5, length * 0.45)) offsets[2 * end + (face > 0 ? 1 : 0)] = shift
        }
        if (through && hit.t > 0 && hit.t < 1) break
      }
      if (opposite) offsets[2 * end] = offsets[2 * end + 1] = 0
    }
    result.set(wall.id, offsets)
  }
  return result
}
