import * as THREE from 'three'
import { dist2 } from './geom'
import { squareEnds, type WallEnds } from './wallJoints'
import type { Entity, OpeningEntity, WallEntity } from './types'

// Horizontal wall section in model space. Share corner mitres with the solid
// builder and leave openings clear only where the plane passes through them.
export function wallSection(wall: WallEntity, ends: WallEnds, openings: OpeningEntity[], height: number) {
  const vertices: number[] = []
  if (height <= 0 || height >= wall.height) return vertices
  const length = dist2(wall.a,wall.b)
  if (length <= 0) return vertices
  const c = (wall.b[0]-wall.a[0])/length, s = (wall.b[1]-wall.a[1])/length
  const half = wall.thickness/2
  const point = (x: number, z: number) => [wall.a[0]+x*c-z*s,0,wall.a[1]+x*s+z*c]
  const interval = (left:number,right:number) => {
    if (right <= left) return
    const a=point(left+(left===0 ? ends[0] : 0),-half)
    const b=point(left+(left===0 ? ends[1] : 0),half)
    const d=point(right+(right===length ? ends[2] : 0),-half)
    const e=point(right+(right===length ? ends[3] : 0),half)
    vertices.push(...a,...b,...e,...a,...e,...d)
  }
  let cursor=0
  const cuts = openings.filter(op => op.wallId===wall.id && height>op.sill && height<op.sill+op.height)
    .sort((a,b) => a.offset-b.offset)
  for (const op of cuts) {
    interval(cursor, Math.min(length,op.offset-op.width/2))
    cursor=Math.max(cursor,op.offset+op.width/2)
  }
  interval(cursor,length)
  return vertices
}

export class SectionCaps extends THREE.Group {
  readonly plane = new THREE.Plane(new THREE.Vector3(0,-1,0))
  readonly planes = [this.plane]
  private readonly fill = new THREE.MeshBasicMaterial({color:'#434343', side:THREE.DoubleSide})
  private previous: Entity[] = []
  private height = 0

  update(entities: Record<string, Entity>, joints: Map<string,WallEnds>, levelId:string, elevation:number, height:number) {
    this.plane.constant = elevation + height
    this.position.y = this.plane.constant - 0.00005
    const walls: WallEntity[] = []
    const inputs: Entity[] = []
    const openings = new Map<string, OpeningEntity[]>()
    for (const e of Object.values(entities)) {
      if (e.kind === 'wall' && e.levelId === levelId) {
        walls.push(e)
        inputs.push(e)
      } else if (e.kind === 'opening') {
        const host = entities[e.wallId]
        if (host?.kind !== 'wall' || host.levelId !== levelId) continue
        const list = openings.get(e.wallId)
        if (list) list.push(e)
        else openings.set(e.wallId, [e])
        inputs.push(e)
      }
    }
    if (this.height===height && inputs.length===this.previous.length && inputs.every((e,i) => e===this.previous[i])) return
    this.clearMeshes()
    this.height=height
    this.previous=inputs
    for (const wall of walls) {
      const positions = wallSection(wall, joints.get(wall.id) ?? squareEnds, openings.get(wall.id) ?? [], height)
      if (!positions.length) continue
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3))
      geo.computeVertexNormals()
      const mesh = new THREE.Mesh(geo,this.fill)
      mesh.userData.entityId = wall.id
      this.add(mesh)
    }
  }

  clearMeshes() {
    for (const child of this.children) if (child instanceof THREE.Mesh) child.geometry.dispose()
    this.clear()
    this.previous=[]
  }

  dispose() {
    this.clearMeshes()
    this.fill.dispose()
  }
}
