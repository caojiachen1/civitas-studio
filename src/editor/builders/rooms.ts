import { polygonArea, pointInPolygon, minAreaRect, projectPointOnSegment } from '../geom'
import type { EditorDocument, Vec2, WallEntity } from '../types'

interface Edge {
  from: number
  to: number
  wall: WallEntity
}

interface Node {
  id: number
  point: Vec2
  outgoing: number[]
}

export interface DetectedRoom {
  polygon: Vec2[]
  wallIds: string[]
  maxWallHeight: number
  area: number
  rect: { center: Vec2; width: number; depth: number; rot: number }
}

interface WallFace {
  polygon: Vec2[]
  wallIds: string[]
  signedArea: number
  maxWallHeight: number
}

function detectWallFaces(walls: WallEntity[], tolerance = 0.001): WallFace[] {
  if (walls.length < 3) return []
  const nodes: Node[] = []
  const edges: Edge[] = []

  const findNode = (p: Vec2): number => {
    for (const n of nodes) {
      if (Math.hypot(n.point[0] - p[0], n.point[1] - p[1]) <= tolerance) return n.id
    }
    const node: Node = { id: nodes.length, point: p, outgoing: [] }
    nodes.push(node)
    return node.id
  }

  const endpoints = walls.flatMap((wall) => [wall.a, wall.b])
  const connected = new Set<string>()
  for (const wall of walls) {
    const length = Math.hypot(wall.b[0] - wall.a[0], wall.b[1] - wall.a[1])
    if (length < 0.08) continue
    const splits: { point: Vec2; t: number }[] = [
      { point: wall.a, t: 0 },
      { point: wall.b, t: 1 },
    ]
    for (const endpoint of endpoints) {
      const projected = projectPointOnSegment(endpoint, wall.a, wall.b)
      if (projected.distance <= tolerance && projected.t * length > tolerance && (1 - projected.t) * length > tolerance) {
        splits.push({ point: projected.point, t: projected.t })
      }
    }
    // Two crossing partitions also create a node when neither has an endpoint there.
    const dx = wall.b[0] - wall.a[0], dz = wall.b[1] - wall.a[1]
    for (const other of walls) {
      const ex = other.b[0] - other.a[0], ez = other.b[1] - other.a[1]
      const determinant = dx * ez - dz * ex
      if (Math.abs(determinant) < 1e-10) continue
      const sx = other.a[0] - wall.a[0], sz = other.a[1] - wall.a[1]
      const t = (sx * ez - sz * ex) / determinant
      const u = (sx * dz - sz * dx) / determinant
      if (t > 0 && t < 1 && u > 0 && u < 1) {
        splits.push({ point: [wall.a[0] + t * dx, wall.a[1] + t * dz], t })
      }
    }
    splits.sort((a, b) => a.t - b.t)
    const chain: number[] = []
    for (const split of splits) {
      const node = findNode(split.point)
      if (chain[chain.length - 1] !== node) chain.push(node)
    }
    for (let index = 0; index < chain.length - 1; index++) {
      const from = chain[index]
      const to = chain[index + 1]
      const key = Math.min(from, to) + ':' + Math.max(from, to)
      if (from === to || connected.has(key)) continue
      connected.add(key)
      const e1 = edges.length
      edges.push({ from, to, wall })
      const e2 = edges.length
      edges.push({ from: to, to: from, wall })
      nodes[from].outgoing.push(e1)
      nodes[to].outgoing.push(e2)
    }
  }

  for (const node of nodes) {
    node.outgoing.sort((a, b) => {
      const ea = edges[a]
      const eb = edges[b]
      const pa = nodes[ea.to].point
      const pb = nodes[eb.to].point
      return Math.atan2(pa[1] - node.point[1], pa[0] - node.point[0]) - Math.atan2(pb[1] - node.point[1], pb[0] - node.point[0])
    })
  }

  const visited = new Set<number>()
  const faces: WallFace[] = []

  for (let startEdge = 0; startEdge < edges.length; startEdge++) {
    if (visited.has(startEdge)) continue
    const cycEdges: number[] = []
    let current = startEdge
    let guard = 0
    while (!visited.has(current) && guard++ < edges.length + 4) {
      visited.add(current)
      cycEdges.push(current)
      const edge = edges[current]
      const node = nodes[edge.to]
      const reverseIndex = node.outgoing.indexOf(current ^ 1)
      if (reverseIndex < 0) break
      const nextIndex = (reverseIndex - 1 + node.outgoing.length) % node.outgoing.length
      current = node.outgoing[nextIndex]
      if (current === startEdge) break
    }
    if (current !== startEdge || cycEdges.length < 3) continue
    // The walk follows the bounded side in increasing X/Z order. Discard the
    // exterior by winding, and omit spurs visited in both directions.
    const cycle = new Set(cycEdges)
    const boundary = cycEdges.filter((id) => !cycle.has(id ^ 1))
    const polygon = boundary.map((id) => nodes[edges[id].from].point)
    const signedArea = -polygonArea(polygon)
    if (Math.abs(signedArea) < 0.6) continue
    faces.push({
      polygon,
      wallIds: [...new Set(boundary.map((id) => edges[id].wall.id))],
      signedArea,
      maxWallHeight: Math.max(...boundary.map((id) => edges[id].wall.height)),
    })
  }
  return faces
}

export function detectRooms(walls: WallEntity[], tolerance = 0.001): DetectedRoom[] {
  return detectWallFaces(walls, tolerance)
    .filter((face) => face.signedArea > 0)
    .map((face) => ({
      polygon: face.polygon,
      wallIds: face.wallIds,
      maxWallHeight: face.maxWallHeight,
      area: face.signedArea,
      rect: minAreaRect(face.polygon),
    }))
}

export function detectOuterBoundaries(walls: WallEntity[], tolerance = 0.001): Vec2[][] {
  return detectWallFaces(walls, tolerance)
    .filter((face) => face.signedArea < 0)
    .map((face) => face.polygon)
}

// Plan, project browser and roof previews share the same immutable wall set.
// Keep one result only, so past undo documents are free to be collected.
let cache: { walls: WallEntity[]; rooms: DetectedRoom[] } | undefined
export function levelRooms(doc: EditorDocument, levelId: string) {
  const walls = Object.values(doc.entities).filter((e): e is WallEntity => e.kind === 'wall' && e.levelId === levelId)
  const previous = cache
  if (previous && previous.walls.length === walls.length && walls.every((wall, i) => wall === previous.walls[i])) {
    return previous.rooms
  }
  const rooms = detectRooms(walls)
  cache = { walls, rooms }
  return rooms
}

export function roomAtPoint(doc: EditorDocument, levelId: string, point: Vec2): DetectedRoom | null {
  const rooms = levelRooms(doc, levelId)
  const containing = rooms.filter((room) => pointInPolygon(point[0], point[1], room.polygon))
  if (containing.length === 0) return null
  containing.sort((a, b) => a.area - b.area)
  return containing[0]
}
