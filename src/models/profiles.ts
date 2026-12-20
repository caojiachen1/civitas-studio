import * as THREE from 'three'
import type { Vec3 } from '../editor/types'

// One tangent point per incident face at each corner. The twelve narrow strips
// interpolate the neighbouring face normals while the six panels remain flat.
// The 44 triangles preserve all three outside dimensions and the mounting plane.
export function easedBox(size: Vec3, radius: number) {
  const positions: number[] = [], normals: number[] = [], indices: number[] = []
  const sign = (corner: number, axis: number) => corner & (1 << axis) ? 1 : -1
  function patch(a: number, b: number, c: number, outward: number, d?: number) {
    if (outward < 0) indices.push(a,c,b)
    else indices.push(a,b,c)
    if (d !== undefined) patch(a,c,d,outward)
  }
  for (let corner = 0; corner < 8; corner++) {
    const id = corner * 3
    const parity = sign(corner,0) * sign(corner,1) * sign(corner,2)
    patch(id,id+1,id+2,parity)
    for (let axis = 0; axis < 3; axis++) {
      const j = (axis+1)%3, k = (axis+2)%3
      for (let m = 0; m < 3; m++) {
        positions.push(sign(corner,m) * (size[m]/2 - (m === axis ? 0 : radius)))
        normals.push(m === axis ? sign(corner,m) : 0)
      }
      if (sign(corner,axis) < 0) {
        const next = (corner | (1 << axis))*3
        patch(id+j,id+k,next+k,-parity,next+j)
      }
      if (sign(corner,j) < 0 && sign(corner,k) < 0) {
        const u = 3 << j, v = 3 << k
        patch(id+axis,id+axis+u,id+axis+u+v,parity,id+axis+v)
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3))
  g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3))
  g.setIndex(indices)
  return g
}

// A lathe closes at its axis with a fan. Three's regular quad strip also
// emits a collapsed triangle for each pole on every revolution segment.
export function turnedProfile(profile: [number,number][], scaleZ = 1) {
  const radius = Math.max(...profile.map(p => p[0])) * Math.max(1, scaleZ)
  const segments = radialSegments(radius, 48)
  const geometry = new THREE.LatheGeometry(profile.map(p => new THREE.Vector2(...p)), segments)
  // A non-uniform scale transforms the normals by the inverse transpose.
  if (scaleZ !== 1) geometry.scale(1, 1, scaleZ)
  const index = geometry.index!
  const triangles: number[] = []
  for (let i = 0; i < index.count; i += 3) {
    let poles = 0
    for (let j = i; j < i+3; j++) if (profile[index.getX(j) % profile.length][0] === 0) poles++
    if (poles < 2) triangles.push(index.getX(i),index.getX(i+1),index.getX(i+2))
  }
  geometry.setIndex(triangles)
  geometry.normalizeNormals()
  return geometry
}

// Explicitly polygonal profiles (e.g. eight umbrella ribs or a square roof)
// must not acquire extra sides when their radius increases.
export function radialSegments(radius: number, minimum: number) {
  return Math.max(minimum, Math.min(96, 4 * Math.ceil(Math.PI / (4 * Math.acos(1 - Math.min(1, 0.00045/radius))))))
}
