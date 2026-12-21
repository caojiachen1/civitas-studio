import * as THREE from 'three'
import { partGeometry } from '../models/kit'
import { getCustomTemplate } from '../models/custom'
import { getModel } from '../models/registry'
import { buildWall } from './builders/walls'
import { objectScale, type ObjectShape } from './objectSize'
import { wallJoints, type WallEnds } from './wallJoints'
import type { Entity, ModelDef, ObjectEntity, OpeningEntity, WallEntity } from './types'

// Metres in scene coordinates. Face contact is allowed. Interior penetration counts as overlap.
const EPS = 1e-6
interface Node {
  bounds: THREE.Box3
  children?: [Node, Node]
  triangles?: THREE.Triangle[]
}
interface MeshData { root: Node; closed: boolean }
interface Collider { meshes: MeshData[]; bounds: THREE.Box3 }
export interface PlacedCollider {
  data: Collider
  matrix: THREE.Matrix4
  inverse: THREE.Matrix4
  bounds: THREE.Box3
  localEpsilon: number
  boxes: Map<Node, THREE.Box3>
}

const models = new WeakMap<ModelDef, Collider>()
const continuedModels = new WeakMap<ModelDef, Collider>()
const custom = new WeakMap<THREE.Object3D, Collider>()
const objects = new WeakMap<ObjectEntity, PlacedCollider>()
const walls = new WeakMap<WallEntity, { openings: OpeningEntity[]; ends: WallEnds; collider: PlacedCollider }>()
let jointWalls: WallEntity[] = []
let jointEnds = new Map<string, WallEnds>()

function endsFor(wall: WallEntity, entities: Entity[]) {
  const current = entities.filter((e): e is WallEntity => e.kind === 'wall')
  if (current.length !== jointWalls.length || current.some((e,i) => e !== jointWalls[i])) {
    jointWalls = current
    jointEnds = wallJoints(current)
  }
  return jointEnds.get(wall.id) ?? [0,0,0,0] as WallEnds
}

function triangleBounds(t: THREE.Triangle) {
  return new THREE.Box3().setFromPoints([t.a, t.b, t.c])
}

function tree(triangles: THREE.Triangle[]): Node {
  const bounds = new THREE.Box3()
  for (const t of triangles) bounds.union(triangleBounds(t))
  if (triangles.length <= 8) return { bounds, triangles }
  const size = bounds.getSize(new THREE.Vector3())
  const axis = size.x >= size.y && size.x >= size.z ? 'x' : size.y >= size.z ? 'y' : 'z'
  triangles.sort((a, b) => a.a[axis]+a.b[axis]+a.c[axis]-b.a[axis]-b.b[axis]-b.c[axis])
  const mid = triangles.length >> 1
  return { bounds, children: [tree(triangles.slice(0, mid)), tree(triangles.slice(mid))] }
}

function meshData(geometry: THREE.BufferGeometry, matrix = new THREE.Matrix4(), mesh?: THREE.Mesh): MeshData | null {
  const p = geometry.getAttribute('position'), ix = geometry.index
  if (!p) return null
  const count = ix?.count ?? p.count
  const start = geometry.drawRange.start, end = Math.min(count, start + geometry.drawRange.count)
  const triangles: THREE.Triangle[] = []
  const edges = new Map<string, number>()
  const vertexKey = (v: THREE.Vector3) => [v.x,v.y,v.z].map(n => Math.round(n / EPS)).join(',')
  const vertex = (i: number) => {
    const index = ix ? ix.getX(i) : i
    const v = new THREE.Vector3()
    if (mesh) mesh.getVertexPosition(index, v)
    else v.fromBufferAttribute(p, index)
    return v.applyMatrix4(matrix)
  }
  for (let i = start; i + 2 < end; i += 3) {
    if (mesh) {
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      const visible = (index: number) => materials[index]?.visible && materials[index].opacity !== 0
      if (Array.isArray(mesh.material)) {
        if (!geometry.groups.some(g => i >= g.start && i+2 < g.start+g.count && visible(g.materialIndex ?? 0))) continue
      } else if (!visible(0)) continue
    }
    const t = new THREE.Triangle(vertex(i), vertex(i+1), vertex(i+2))
    if (![t.a,t.b,t.c].every(v => [v.x,v.y,v.z].every(Number.isFinite)) || t.getArea() < 1e-14) continue
    triangles.push(t)
    const keys = [t.a,t.b,t.c].map(vertexKey)
    for (let k=0; k<3; k++) {
      const a=keys[k], b=keys[(k+1)%3]
      if (a===b) continue
      const key = a < b ? a+'|'+b : b+'|'+a
      edges.set(key, (edges.get(key) ?? 0) + (a < b ? 1 : -1))
    }
  }
  if (!triangles.length) return null
  return { root: tree(triangles), closed: [...edges.values()].every(n => n === 0) }
}

function collider(meshes: MeshData[]): Collider {
  const bounds = new THREE.Box3()
  for (const m of meshes) bounds.union(m.root.bounds)
  return { meshes, bounds }
}

function fromScene(root: THREE.Object3D) {
  root.updateMatrixWorld(true)
  const meshes: MeshData[] = []
  root.traverseVisible(o => {
    if (!(o instanceof THREE.Mesh)) return
    const materials = Array.isArray(o.material) ? o.material : [o.material]
    if (materials.every(m => !m.visible || m.opacity === 0)) return
    const add = (matrix: THREE.Matrix4) => {
      const data = meshData(o.geometry, matrix, o)
      if (data) meshes.push(data)
    }
    if (o instanceof THREE.InstancedMesh) {
      for (let i=0; i<o.count; i++) {
        const instance = new THREE.Matrix4()
        o.getMatrixAt(i, instance)
        add(instance.premultiply(o.matrixWorld))
      }
    } else add(o.matrixWorld)
  })
  return collider(meshes)
}

function modelData(model: ModelDef, continuesAbove = false): Collider | null {
  if (model.category === 'custom') {
    const template = getCustomTemplate(model.id)
    // No loaded geometry means no invisible proxy can block placement.
    if (!template) return null
    let data = custom.get(template)
    if (!data) { data = fromScene(template); custom.set(template, data) }
    return data
  }
  const cache = continuesAbove ? continuedModels : models
  let data = cache.get(model)
  if (!data) {
    const meshes: MeshData[] = []
    for (const part of [...model.parts, ...(continuesAbove ? [] : model.stairs?.terminalGuard ?? [])]) {
      if (part.opts?.opacity === 0) continue
      const geometry = partGeometry(part)
      const m = meshData(geometry)
      geometry.dispose()
      if (m) meshes.push(m)
    }
    data = collider(meshes)
    cache.set(model, data)
  }
  return data
}

function place(data: Collider, matrix: THREE.Matrix4): PlacedCollider {
  const scale = new THREE.Vector3().setFromMatrixScale(matrix)
  return { data, matrix, inverse: matrix.clone().invert(), bounds: data.bounds.clone().applyMatrix4(matrix),
    localEpsilon: EPS / Math.min(scale.x,scale.y,scale.z), boxes: new Map() }
}

export function modelCollider(model: ModelDef, x: number, z: number, rot: number, scale: number, shape: ObjectShape = {}, continuesAbove = false) {
  const data = modelData(model, continuesAbove)
  if (!data) return null
  const matrix = new THREE.Matrix4().compose(new THREE.Vector3(x, shape.offsetY ?? 0, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0), rot),
    new THREE.Vector3(...objectScale({ ...shape, scale })))
  return place(data, matrix)
}

export function entityCollider(entity: ObjectEntity, continuesAbove = false) {
  const model = getModel(entity.modelId)
  if (model?.noCollide) return null
  const data = modelData(model ?? { id:entity.modelId, name:'', category:'custom', footprint:[0,0], height:0, parts:[] }, continuesAbove)
  if (!data) return null
  const cached = objects.get(entity)
  if (cached?.data === data) return cached
  const matrix = new THREE.Matrix4().compose(new THREE.Vector3(entity.x,entity.offsetY ?? 0,entity.z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),entity.rot), new THREE.Vector3(...objectScale(entity)))
  const result = place(data,matrix)
  objects.set(entity,result)
  return result
}

export function wallCollider(wall: WallEntity, entities: Entity[], candidate?: PlacedCollider | null) {
  const openings = entities.filter((e): e is OpeningEntity => e.kind === 'opening' && e.wallId === wall.id)
  // Include trim, door swings and mitres in the conservative early bound.
  const margin = Math.max(wall.thickness*5, .2, ...openings.map(o => o.width+.2))
  if (candidate && !candidate.bounds.intersectsBox(new THREE.Box3(
    new THREE.Vector3(Math.min(wall.a[0],wall.b[0])-margin,-.01,Math.min(wall.a[1],wall.b[1])-margin),
    new THREE.Vector3(Math.max(wall.a[0],wall.b[0])+margin,wall.height+.5,Math.max(wall.a[1],wall.b[1])+margin)))) return null
  const ends = endsFor(wall, entities)
  const cached = walls.get(wall)
  if (cached && cached.openings.length === openings.length && cached.openings.every((e,i) => e === openings[i]) &&
      cached.ends.every((v,i) => v === ends[i])) return cached.collider
  const group = buildWall(wall, openings, 0, ends)
  const data = fromScene(group)
  group.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose() })
  const result = place(data, new THREE.Matrix4())
  walls.set(wall, { openings, ends, collider:result })
  return result
}

function worldBounds(p: PlacedCollider, node: Node) {
  let box = p.boxes.get(node)
  if (!box) { box = node.bounds.clone().applyMatrix4(p.matrix); p.boxes.set(node, box) }
  return box
}

function overlaps(a: THREE.Box3, b: THREE.Box3, epsilon = EPS) {
  return a.max.x > b.min.x+epsilon && b.max.x > a.min.x+epsilon &&
    a.max.y > b.min.y+epsilon && b.max.y > a.min.y+epsilon &&
    a.max.z > b.min.z+epsilon && b.max.z > a.min.z+epsilon
}

const rayDirection = new THREE.Vector3(1, 0.3713906763541037, 0.6947465906068658).normalize()

// Signed crossings preserve cavities and overlapping closed shells in GLB meshes.
function inside(point: THREE.Vector3, mesh: MeshData, epsilon: number) {
  if (!mesh.closed || !mesh.root.bounds.containsPoint(point)) return false
  const ray = new THREE.Ray(point, rayDirection)
  const hits: {t:number; sign:number}[] = []
  const at = new THREE.Vector3(), near = new THREE.Vector3()
  let boundary = false
  const visit = (node: Node) => {
    if (boundary) return
    if (node.bounds.distanceToPoint(point) <= epsilon && node.triangles) {
      for (const t of node.triangles) {
        if (t.closestPointToPoint(point, near).distanceToSquared(point) <= epsilon*epsilon) { boundary = true; return }
      }
    }
    if (!ray.intersectsBox(node.bounds)) return
    if (node.children) { visit(node.children[0]); visit(node.children[1]); return }
    for (const t of node.triangles!) {
      if (ray.intersectTriangle(t.a,t.b,t.c,false,at)) {
        const distance = at.distanceTo(point)
        if (distance <= epsilon) { boundary = true; return }
        hits.push({ t:distance, sign:Math.sign(t.getNormal(near).dot(rayDirection)) })
      }
    }
  }
  visit(mesh.root)
  if (boundary) return false
  hits.sort((a,b) => a.t-b.t)
  let winding = 0, previous = -Infinity, sign = 0
  for (const hit of hits) {
    if (hit.t-previous > epsilon || hit.sign !== sign) winding += hit.sign
    previous = hit.t; sign = hit.sign
  }
  return winding !== 0
}

function worldTriangle(t: THREE.Triangle, p: PlacedCollider) {
  return new THREE.Triangle(t.a.clone().applyMatrix4(p.matrix),t.b.clone().applyMatrix4(p.matrix),t.c.clone().applyMatrix4(p.matrix))
}

// Proper surface crossings only. Coplanar faces and tangent edges are handled
// by the interior test so that resting on a surface does not count as overlap.
function crossing(a: THREE.Triangle, b: THREE.Triangle) {
  const na = a.getNormal(new THREE.Vector3()), nb = b.getNormal(new THREE.Vector3())
  const cut = (t: THREE.Triangle, origin: THREE.Vector3, normal: THREE.Vector3) => {
    const points = [t.a,t.b,t.c], d = points.map(p => normal.dot(new THREE.Vector3().subVectors(p,origin)))
    if (Math.min(...d) >= -EPS || Math.max(...d) <= EPS) return null
    const result: THREE.Vector3[] = []
    for (let i=0;i<3;i++) {
      const j=(i+1)%3
      if (Math.abs(d[i]) <= EPS) result.push(points[i])
      if (d[i]*d[j]<0) result.push(points[i].clone().lerp(points[j],d[i]/(d[i]-d[j])))
    }
    return result
  }
  const ac = cut(a,b.a,nb)
  if (!ac) return false
  const bc = cut(b,a.a,na)
  if (!bc) return false
  const axis = na.cross(nb).normalize()
  const ap = ac.map(p => p.dot(axis)), bp = bc.map(p => p.dot(axis))
  return Math.min(Math.max(...ap),Math.max(...bp))-Math.max(Math.min(...ap),Math.min(...bp)) > EPS
}

function surfacesCross(a: PlacedCollider, an: Node, b: PlacedCollider, bn: Node): boolean {
  if (!worldBounds(a,an).intersectsBox(worldBounds(b,bn))) return false
  if (an.children) return an.children.some(n => surfacesCross(a,n,b,bn))
  if (bn.children) return bn.children.some(n => surfacesCross(a,an,b,n))
  for (const at of an.triangles!) {
    const wa = worldTriangle(at,a)
    for (const bt of bn.triangles!) if (crossing(wa,worldTriangle(bt,b))) return true
  }
  return false
}

function contained(a: PlacedCollider, am: MeshData, b: PlacedCollider, bm: MeshData): boolean {
  const targetBounds = worldBounds(b,bm.root)
  const point = new THREE.Vector3(), local = new THREE.Vector3(), normal = new THREE.Vector3()
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(a.matrix)
  const inTarget = (p: THREE.Vector3) => inside(local.copy(p).applyMatrix4(b.inverse), bm, b.localEpsilon)
  const visit = (node: Node): boolean => {
    if (!worldBounds(a,node).intersectsBox(targetBounds)) return false
    if (node.children) return node.children.some(visit)
    for (const t of node.triangles!) {
      t.getMidpoint(point).applyMatrix4(a.matrix)
      if (inTarget(point)) return true
      if (!am.closed) continue
      // Identical meshes and aligned partial overlaps have no surface crossing.
      // Check immediately inside each face, including reverse-wound imports.
      t.getNormal(normal).applyNormalMatrix(normalMatrix).multiplyScalar(EPS*4)
      for (const sign of [-1,1]) {
        const sample = point.clone().addScaledVector(normal,sign)
        if (inTarget(sample) && inside(local.copy(sample).applyMatrix4(a.inverse),am,a.localEpsilon)) return true
      }
    }
    return false
  }
  return bm.closed && visit(am.root)
}

export function collidersOverlap(a: PlacedCollider | null, b: PlacedCollider | null) {
  if (!a || !b || !overlaps(a.bounds,b.bounds)) return false
  for (const am of a.data.meshes) for (const bm of b.data.meshes) {
    if (!overlaps(worldBounds(a,am.root),worldBounds(b,bm.root))) continue
    if (surfacesCross(a,am.root,b,bm.root) || contained(a,am,b,bm) || contained(b,bm,a,am)) return true
  }
  return false
}
