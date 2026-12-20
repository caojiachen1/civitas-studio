import * as THREE from 'three'
import { buildBuildingShell } from './buildings'
import type { BuildingEntity } from './types'

// The shell builder consumes only external walls, their openings, roofs and
// slabs. Normalise generated IDs, retaining the wall/level relationships.
export function shellKey(b: BuildingEntity) {
  const { levels, shellWallIds, entities } = b.interior
  const floors = new Map(levels.map((l,i) => [l.id,i]))
  const walls = new Map(shellWallIds.map((id,i) => [id,i]))
  const parts = []
  for (const e of Object.values(entities)) {
    if (e.kind === 'opening' && walls.has(e.wallId)) {
      parts.push({ ...e, id: undefined, wallId: walls.get(e.wallId) })
    } else if (e.kind === 'roof' || e.kind === 'slab' || (e.kind === 'wall' && walls.has(e.id))) {
      parts.push({ ...e, id: walls.get(e.id), levelId: floors.get(e.levelId) })
    }
  }
  return JSON.stringify([b.width,b.depth,b.floors,b.floorHeight,levels.map(l=>l.elevation),parts])
}

// One opaque draw for a distant silhouette. Retain the actual facade, window
// panes and roof planes; omit subpixel trim and use vertex colours for paints.
function distantShell(group: THREE.Group) {
  const positions: number[] = [], normals: number[] = [], colors: number[] = []
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  for (const mesh of group.children) {
    if (!(mesh instanceof THREE.Mesh)) continue
    const {position, normal} = mesh.geometry.attributes
    const index = mesh.geometry.index
    const tint = mesh.material.transparent ? new THREE.Color('#536572') : mesh.material.color
    for (let i=0; i<(index?.count ?? position.count); i+=3) {
      const v0 = index ? index.getX(i) : i
      const v1 = index ? index.getX(i+1) : i+1
      const v2 = index ? index.getX(i+2) : i+2
      a.fromBufferAttribute(position,v0)
      b.fromBufferAttribute(position,v1).sub(a)
      c.fromBufferAttribute(position,v2).sub(a)
      const longest = Math.max(b.lengthSq(),c.lengthSq(),b.distanceToSquared(c))
      if (b.cross(c).lengthSq() < Math.max(0.0016, longest * 0.0025)) continue
      for (const v of [v0,v1,v2]) {
        positions.push(position.getX(v),position.getY(v),position.getZ(v))
        normals.push(normal.getX(v),normal.getY(v),normal.getZ(v))
        colors.push(tint.r,tint.g,tint.b)
      }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions,3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals,3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors,3))
  geo.computeBoundingSphere()
  return geo
}

export interface ShellView {
  group: THREE.Group
  proxy: THREE.Mesh
  release: () => void
}

export class BuildingCache {
  private entries = new Map<string, {source: THREE.Group; proxy: THREE.BufferGeometry; refs: number}>()
  private paint = new THREE.MeshStandardMaterial({vertexColors:true, roughness:0.82, side:THREE.DoubleSide})

  acquire(entity: BuildingEntity): ShellView {
    const key = shellKey(entity)
    let shared = this.entries.get(key)
    if (!shared) {
      const source = buildBuildingShell(entity)
      shared = {source, proxy: distantShell(source), refs:0}
      this.entries.set(key,shared)
    }
    const entry = shared
    entry.refs++
    const group = entry.source.clone()
    const proxy = new THREE.Mesh(entry.proxy,this.paint)
    proxy.castShadow = proxy.receiveShadow = true
    proxy.visible = false
    return {group,proxy,release: () => {
      proxy.removeFromParent()
      if (--entry.refs) return
      for (const mesh of entry.source.children) if (mesh instanceof THREE.Mesh) mesh.geometry.dispose()
      entry.proxy.dispose()
      this.entries.delete(key)
    }}
  }

  dispose() { this.paint.dispose() }
}
