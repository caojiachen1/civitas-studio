import * as THREE from 'three'

// Tight shaded core with folded, overlapping leaf sprays on the perimeter.
// Keep the geometry stable across edits, exports and different camera angles.
const core = new THREE.IcosahedronGeometry(1, 2).getAttribute('position')
const up = new THREE.Vector3(0, 1, 0)
const across = new THREE.Vector3(1, 0, 0)

export function canopyGeometry(radius: number, seed: number, street = false) {
  let state = Math.round(seed * 100003) | 0
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) | 0
    return (state >>> 0) / 4294967296
  }
  const count = street ? 74 : Math.min(188, Math.round(42 + 138 * radius))
  const vertices = new Float32Array((core.count + count * 3 * 6) * 3)
  const normals = new Float32Array(vertices.length)
  const axis = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3()
  const base = new THREE.Vector3(), left = new THREE.Vector3(), right = new THREE.Vector3()
  const tip = new THREE.Vector3(), normal = new THREE.Vector3()
  const phase = random() * 6.283
  const envelope = (p: THREE.Vector3) => 0.93 + 0.10 * Math.sin(5*p.x + phase) * Math.cos(6*p.z - 3*p.y)
    + 0.06 * Math.sin(8*p.y - 4*p.z + phase)
  let offset = 0
  const write = (p: THREE.Vector3, n: THREE.Vector3) => {
    p.toArray(vertices, offset)
    n.toArray(normals, offset)
    offset += 3
  }
  for (let i = 0; i < core.count; i++) {
    axis.fromBufferAttribute(core, i)
    write(base.copy(axis).multiplyScalar(0.79 * envelope(axis)), axis)
  }
  for (let i = 0; i < count; i++) {
    const angle = i * 2.39996 + phase + random() * 0.29
    const y = 2 * (i + random()) / count - 1
    const ring = Math.sqrt(1 - y*y)
    axis.set(Math.cos(angle)*ring, y, Math.sin(angle)*ring)
    u.crossVectors(axis, Math.abs(y) > 0.95 ? across : up).normalize()
    v.crossVectors(axis, u)
    const r = envelope(axis)
    const reach = r * (0.93 + 0.18 * random())
    const twist = 6.283 * random()
    base.copy(axis).multiplyScalar(r * 0.66)
    for (let j = -1; j <= 1; j++) {
      const a = twist + j * 2.09
      const spread = 0.13 + random() * 0.13
      tip.copy(axis).multiplyScalar(reach - random()*0.09)
        .addScaledVector(u, spread * Math.cos(a)).addScaledVector(v, spread * Math.sin(a))
      tip.y -= 0.07
      const width = 0.053 + 0.052*random()
      left.lerpVectors(base, tip, 0.59).addScaledVector(u, -width*Math.sin(a)).addScaledVector(v, width*Math.cos(a))
      right.lerpVectors(base, tip, 0.61).addScaledVector(u, width*Math.sin(a)).addScaledVector(v, -width*Math.cos(a))
      // A single two-sided leaf avoids coincident triangles and black flecks
      // from conflicting shading normals in a ray tracer.
      normal.copy(axis).addScaledVector(u, -1.1*Math.cos(a)).addScaledVector(v, -1.1*Math.sin(a)).normalize()
      write(base,normal); write(tip,normal); write(left,normal)
      write(base,normal); write(right,normal); write(tip,normal)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  return geometry.scale(radius, radius, radius)
}
