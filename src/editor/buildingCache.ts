import { getModel } from '../models/registry'
import * as THREE from 'three'
import { buildBuildingShell } from './buildings'
import type { BuildingEntity } from './types'

// The shell includes exterior walls, openings, slabs, roofs and exterior models.
// Normalise generated IDs, retaining the wall/level relationships.
export function shellKey(b: BuildingEntity) {
  const { levels, shellWallIds, entities } = b.interior
  const floors = new Map(levels.map((l,i) => [l.id,i]))
  const walls = new Map(shellWallIds.map((id,i) => [id,i]))
  const parts = []
  for (const e of Object.values(entities)) {
    if (e.kind === 'opening' && walls.has(e.wallId)) {
      parts.push({ ...e, id: undefined, wallId: walls.get(e.wallId) })
    } else if (e.kind==='object' && getModel(e.modelId)?.exterior) {
      parts.push({...e,id:undefined,levelId:floors.get(e.levelId)})
    } else if (e.kind === 'slab') {
      parts.push({ ...e, id: undefined, levelId: floors.get(e.levelId),
        holes: e.holes?.map(hole => ({ ...hole, id: undefined, stairId: undefined })) })
    } else if (e.kind === 'roof' || (e.kind === 'wall' && walls.has(e.id))) {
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
  batch: ShellBatch
  release: () => void
}

// One dynamic instance buffer per shared shell. The editor still picks the
// original groups. Only visible instances are submitted during navigation.
class ShellBatch {
  private mesh?: THREE.InstancedMesh
  private paint: THREE.Material
  private geometry: THREE.BufferGeometry
  refs = 0

  constructor(geometry: THREE.BufferGeometry, paint: THREE.Material) {
    this.geometry = geometry
    this.paint = paint
  }

  append(group: THREE.Group) {
    if (!this.geometry.attributes.position.count || !group.parent) return false
    if (!this.mesh || this.mesh.instanceMatrix.count < this.refs) {
      this.mesh?.removeFromParent()
      this.mesh?.dispose()
      this.mesh = new THREE.InstancedMesh(this.geometry, this.paint, 2 ** Math.ceil(Math.log2(this.refs)))
      this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      this.mesh.frustumCulled = false
      this.mesh.castShadow = this.mesh.receiveShadow = true
      this.mesh.count = 0
      group.parent.add(this.mesh)
    }
    group.updateMatrix()
    this.mesh.setMatrixAt(this.mesh.count++, group.matrix)
    this.mesh.visible = true
    return true
  }

  upload() {
    if (this.mesh) this.mesh.instanceMatrix.needsUpdate = true
  }

  hide() {
    if (!this.mesh) return
    this.mesh.visible = false
    this.mesh.count = 0
  }

  dispose() {
    this.mesh?.removeFromParent()
    this.mesh?.dispose()
    this.geometry.dispose()
  }
}

export class BuildingCache {
  private entries = new Map<string, {source: THREE.Group; batch: ShellBatch}>()
  private paint = new THREE.MeshStandardMaterial({vertexColors:true, roughness:0.82, side:THREE.DoubleSide})

  acquire(entity: BuildingEntity): ShellView {
    const key = shellKey(entity)
    let shared = this.entries.get(key)
    if (!shared) {
      const source = buildBuildingShell(entity)
      shared = {source, batch: new ShellBatch(distantShell(source),this.paint)}
      this.entries.set(key,shared)
    }
    const entry = shared
    entry.batch.refs++
    const group = entry.source.clone()
    for (const mesh of group.children) mesh.matrixAutoUpdate = false
    return {group,batch:entry.batch,release: () => {
      if (--entry.batch.refs) return
      for (const mesh of entry.source.children) if (mesh instanceof THREE.Mesh) mesh.geometry.dispose()
      entry.batch.dispose()
      this.entries.delete(key)
    }}
  }

  dispose() { this.paint.dispose() }
}
