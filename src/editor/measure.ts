import * as THREE from 'three'
import { formatLength, type LengthUnit } from './precision'

export function spatialDistance(a: THREE.Vector3, b: THREE.Vector3, unit: LengthUnit) {
  const fmt = (v: number) => formatLength(v, unit)
  return [fmt(a.distanceTo(b)), 'ΔX ' + fmt(b.x-a.x), 'ΔY ' + fmt(b.y-a.y), 'ΔZ ' + fmt(b.z-a.z)].join(' · ')
}

// Restrict candidates to the hit triangle. EdgesGeometry excludes internal
// triangulation diagonals and smooth tessellation seams. Cache per geometry.
const edges = new WeakMap<THREE.BufferGeometry, Set<string>>()
function key(v: THREE.Vector3) {
  return [v.x,v.y,v.z].map(n => Math.round(n * 10000)).join(',')
}
function edgeKey(a: THREE.Vector3, b: THREE.Vector3) {
  const first = key(a), last = key(b)
  return first < last ? first + '/' + last : last + '/' + first
}
function hasEdge(geometry: THREE.BufferGeometry, a: THREE.Vector3, b: THREE.Vector3) {
  let set = edges.get(geometry)
  if (!set) {
    const lines = new THREE.EdgesGeometry(geometry, 25)
    const points = lines.getAttribute('position')
    set = new Set<string>()
    const v1 = new THREE.Vector3(), v2 = new THREE.Vector3()
    for (let i = 0; i < points.count; i += 2) {
      set.add(edgeKey(v1.fromBufferAttribute(points, i), v2.fromBufferAttribute(points, i + 1)))
    }
    lines.dispose()
    edges.set(geometry, set)
  }
  return set.has(edgeKey(a,b))
}

export function surfaceSnap(hit: THREE.Intersection, camera: THREE.Camera, width: number, height: number, free = false, ceiling = Infinity) {
  const face = hit.face
  const mesh = hit.object
  let best = { point: hit.point.clone(), label: '表面' }
  if (free || !face || !(mesh instanceof THREE.Mesh) || mesh instanceof THREE.SkinnedMesh || mesh instanceof THREE.InstancedMesh) return best
  const position = mesh.geometry.getAttribute('position')
  const vertices = [face.a,face.b,face.c].map(i => new THREE.Vector3().fromBufferAttribute(position, i))
  const projected = hit.point.clone().project(camera)
  let closest = 9
  const test = (local: THREE.Vector3, label: string) => {
    const point = mesh.localToWorld(local.clone())
    if (point.y > ceiling + 1e-7) return
    const p = point.clone().project(camera)
    if (p.z < -1 || p.z > 1) return
    const distance = Math.hypot((p.x-projected.x)*width/2, (p.y-projected.y)*height/2)
    if (distance >= closest) return
    closest = distance
    best = {point, label}
  }
  const segments: [THREE.Vector3, THREE.Vector3][] = []
  for (let i = 0; i < 3; i++) {
    const a = vertices[i], b = vertices[(i+1)%3]
    if (!hasEdge(mesh.geometry,a,b)) continue
    segments.push([a,b])
    test(a, '顶点')
    test(b, '顶点')
    test(a.clone().lerp(b,0.5), '棱边中点')
  }
  // Vertex and midpoint locks take precedence. Interpolate in reciprocal
  // depth so the perspective snap lands under the pointer even on oblique edges.
  if (best.label !== '表面') return best
  closest = 6
  const mvp = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld)
  const clip = (v: THREE.Vector3) => new THREE.Vector4(v.x,v.y,v.z,1).applyMatrix4(mvp)
  for (const [a,b] of segments) {
    const u=clip(a), v=clip(b)
    if (u.w <= 0 || v.w <= 0) continue
    const dx=(v.x/v.w-u.x/u.w)*width, dy=(v.y/v.w-u.y/u.w)*height
    const length2 = dx*dx+dy*dy
    if (length2 < 1e-8) continue
    const t = ((projected.x-u.x/u.w)*width*dx+(projected.y-u.y/u.w)*height*dy)/length2
    if (t <= 0 || t >= 1) continue
    test(a.clone().lerp(b,t*u.w/((1-t)*v.w+t*u.w)), '棱边')
  }
  return best
}
