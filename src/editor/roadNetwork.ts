import * as THREE from 'three'
import { clamp, getPathBundle, projectPointOnSegment, type PathSample } from './geom'
import type { Entity, PathEntity, Vec2 } from './types'

interface Branch {
  road: PathEntity
  station: number
  direction: number
  angle: number
  limit: number
  reach: number
  mouth: PathSample
}
export interface Junction {
  center: Vec2
  arms: Branch[]
}
export interface RoadLayout {
  cuts: {from:number; to:number; crossing:boolean}[]
  patches: Junction[]
  centers: Vec2[]
  key: string
}
interface Contact {
  levelId: string
  center: Vec2
  legs: Map<PathEntity,number>
}

const eps = 1e-5
function at(road: PathEntity, d: number): PathSample {
  const { samples,length } = getPathBundle(road)
  if (road.closed && length > eps && (d < 0 || d > length)) d = ((d % length) + length) % length
  if (d <= 0) return samples[0]
  if (d >= length) return samples[samples.length-1]
  let lo=0, hi=samples.length-1
  while (hi-lo>1) {
    const mid = (lo+hi)>>1
    if (samples[mid].distance < d) lo = mid
    else hi = mid
  }
  const a=samples[lo], b=samples[hi]
  const t=(d-a.distance)/Math.max(1e-10,b.distance-a.distance)
  const tangent = a.flatTangent.clone().lerp(b.flatTangent,t).normalize()
  return {distance:d, pos:a.pos.clone().lerp(b.pos,t), flatTangent:tangent, tangent,
    side:new THREE.Vector3(tangent.z,0,-tangent.x), u:a.u+(b.u-a.u)*t}
}

// Broad phase on the actual spline envelope. Straight roads need just one
// segment. Work in arc distances so cuts and markings share the same seams.
const lines = new WeakMap<PathEntity, {road: PathEntity; points: PathSample[]; bounds: THREE.Box3}>()
function centerline(road: PathEntity) {
  const cached = lines.get(road)
  if (cached) return cached
  const {samples}=getPathBundle(road)
  const points = road.points.length === 2 ? [samples[0], samples[samples.length - 1]] : samples
  const bounds = new THREE.Box3()
  for (const s of points) bounds.expandByPoint(s.pos)
  const line = {road,points,bounds:bounds.expandByScalar(eps)}
  lines.set(road,line)
  return line
}

// Snap to exactly the same polyline used for the intersection calculation,
// including the closing segment of a loop and the bends between control points.
export function nearestRoadPoint(raw: Vec2, roads: Entity[], levelId: string, radius: number, exclude?: string) {
  let best: Vec2 | undefined
  for (const road of roads) {
    if (road.kind !== 'path' || road.pathType !== 'road' || road.id === exclude ||
        road.levelId !== levelId || road.points.length < 2) continue
    const { points, bounds } = centerline(road)
    if (raw[0]<bounds.min.x-radius || raw[0]>bounds.max.x+radius ||
        raw[1]<bounds.min.z-radius || raw[1]>bounds.max.z+radius) continue
    for (let i=1; i<points.length; i++) {
      const a=points[i-1].pos, b=points[i].pos
      const hit=projectPointOnSegment(raw,[a.x,a.z],[b.x,b.z])
      if (hit.distance >= radius) continue
      best=hit.point
      radius=hit.distance
    }
  }
  return best
}

function contacts(a: ReturnType<typeof centerline>, b: ReturnType<typeof centerline>, nodes: Contact[]) {
  if (a.road.levelId!==b.road.levelId || !a.bounds.intersectsBox(b.bounds)) return
  const add = (x:number,z:number,da:number,db:number) => {
    const levelId = a.road.levelId
    let node = nodes.find(n=>n.levelId === levelId && Math.hypot(n.center[0]-x,n.center[1]-z)<0.002)
    if (!node) {
      node={center:[x,z],levelId,legs:new Map()}
      nodes.push(node)
    }
    node.legs.set(a.road,da)
    node.legs.set(b.road,db)
  }
  for (let i=1;i<a.points.length;i++) {
    const p=a.points[i-1], q=a.points[i], x=q.pos.x-p.pos.x, z=q.pos.z-p.pos.z
    const minX=Math.min(p.pos.x,q.pos.x)-eps, maxX=Math.max(p.pos.x,q.pos.x)+eps
    const minZ=Math.min(p.pos.z,q.pos.z)-eps, maxZ=Math.max(p.pos.z,q.pos.z)+eps
    for (let j=1;j<b.points.length;j++) {
      const r=b.points[j-1], s=b.points[j]
      if (minX>Math.max(r.pos.x,s.pos.x) || maxX<Math.min(r.pos.x,s.pos.x) ||
          minZ>Math.max(r.pos.z,s.pos.z) || maxZ<Math.min(r.pos.z,s.pos.z)) continue
      const u=s.pos.x-r.pos.x, v=s.pos.z-r.pos.z, det=x*v-z*u
      if (Math.abs(det)<1e-10) continue
      const dx=r.pos.x-p.pos.x,dz=r.pos.z-p.pos.z
      const t=(dx*v-dz*u)/det, k=(dx*z-dz*x)/det
      if (t < -1e-8 || t > 1+1e-8 || k < -1e-8 || k > 1+1e-8) continue
      add(p.pos.x+t*x,p.pos.z+t*z,p.distance+t*(q.distance-p.distance),r.distance+k*(s.distance-r.distance))
    }
  }
  // Collinear end-to-end joins, including lane/width transitions.
  if (!a.road.closed && !b.road.closed) {
    for (const p of [a.points[0],a.points.at(-1)!]) for (const q of [b.points[0],b.points.at(-1)!]) {
      if (p.pos.distanceTo(q.pos)<eps) add(p.pos.x,p.pos.z,p.distance,q.distance)
    }
  }
}

export function roadNetwork(entities: Entity[]): Map<string,RoadLayout> {
  const roads=entities.filter((e): e is PathEntity=>e.kind==='path' && e.pathType==='road' && e.points.length>=2)
    .map(centerline).sort((a,b)=>a.bounds.min.x-b.bounds.min.x)
  const nodes: Contact[]=[]
  for (let i=0;i<roads.length;i++) {
    for (let j=i+1;j<roads.length && roads[j].bounds.min.x<=roads[i].bounds.max.x;j++) contacts(roads[i],roads[j],nodes)
  }
  const layouts=new Map<string,RoadLayout>()
  const stations=new Map<PathEntity, number[]>()
  for (const node of nodes) for (const [road,d] of node.legs) {
    if (!stations.has(road)) stations.set(road,[])
    stations.get(road)!.push(d)
  }
  for (const {center,legs} of nodes) {
    const arms: Branch[]=[]
    for (const [road,d] of legs) {
      const {length}=getPathBundle(road)
      for (const sign of [-1,1]) {
        let limit=road.closed ? length/2 : sign===1 ? length-d : d
        for (const other of stations.get(road)!) {
          if (other===d) continue
          let gap=sign*(other-d)
          if (gap<0 && road.closed) gap+=length
          if (gap>eps) limit=Math.min(limit,gap/2)
        }
        if (limit<eps) continue
        const s=at(road,d)
        arms.push({road,station:d,direction:sign,angle:Math.atan2(sign*s.flatTangent.z,sign*s.flatTangent.x),
          limit,reach:Math.min(3,road.width/2),mouth:s})
      }
    }
    arms.sort((a,b)=>a.angle-b.angle)
    if (arms.length<2) continue
    for (let i=0;i<arms.length;i++) {
      const a=arms[i], b=arms[(i+1)%arms.length]
      const gap=(b.angle-a.angle+2*Math.PI)%(2*Math.PI)
      if (gap>Math.PI-0.01 || gap<0.01) continue
      const cos=Math.cos(gap), sin=Math.sin(gap)
      // Set each cut beyond the intersection of the two offset curb lines.
      const run=cornerRadius(a,b)/Math.tan(gap/2)
      a.reach=Math.max(a.reach,(b.road.width+a.road.width*cos)/(2*sin)+run)
      b.reach=Math.max(b.reach,(a.road.width+b.road.width*cos)/(2*sin)+run)
    }
    const owner=arms.reduce((a,b)=>a.road.width>b.road.width ||
      (a.road.width===b.road.width && a.road.id<b.road.id) ? a : b).road
    for (const arm of arms) {
      arm.reach=Math.min(arm.limit,arm.reach)
      arm.mouth=at(arm.road,arm.station+arm.direction*arm.reach)
    }
    for (const [road,d] of legs) {
      let layout=layouts.get(road.id)
      if (!layout) {
        layout={cuts:[],patches:[],centers:[],key:''}
        layouts.set(road.id,layout)
      }
      layout.centers.push(center)
      if (road===owner) layout.patches.push({center,arms})
      const reach=(direction:number)=>arms.find(a=>a.road===road && a.direction===direction)?.reach ?? 0
      const length=getPathBundle(road).length, from=d-reach(-1), to=d+reach(1)
      const crossing=arms.length>=3
      if (from < -eps) layout.cuts.push({from:from+length,to:length,crossing})
      if (to > length+eps) layout.cuts.push({from:0,to:to-length,crossing})
      layout.cuts.push({from:Math.max(0,from),to:Math.min(to,length),crossing})
    }
  }
  for (const layout of layouts.values()) {
    layout.cuts.sort((a,b)=>a.from-b.from)
    layout.key=JSON.stringify([layout.cuts,layout.patches.map(p=>p.arms.map(a=>
      [a.road.width,a.road.sidewalk,a.direction,a.mouth.pos,a.mouth.side]))])
  }
  return layouts
}

function cornerRadius(a: Branch, b: Branch) {
  return clamp(Math.min(a.road.width,b.road.width)*0.48,2.4,7.5)
}

// Traverse the pavement boundary in increasing X/Z angle. Each corner starts
// and ends on the exact offset vertices of two adjacent clipped road ribbons.
export function junctionCorners(node: Junction) {
  return node.arms.map((a,i) => {
    const b = node.arms[(i+1)%node.arms.length]
    const u = a.mouth.flatTangent.clone().multiplyScalar(-a.direction)
    const v = b.mouth.flatTangent.clone().multiplyScalar(b.direction)
    const p = a.mouth.pos.clone().addScaledVector(a.mouth.side,-a.direction*a.road.width/2)
    const q = b.mouth.pos.clone().addScaledVector(b.mouth.side,b.direction*b.road.width/2)
    const cross = (x: THREE.Vector3, y: THREE.Vector3) => x.x*y.z-x.z*y.x
    const delta = q.clone().sub(p)
    const det = cross(u,v)
    const turn = Math.atan2(det,u.dot(v))
    const frames: {pos:THREE.Vector3; side:THREE.Vector3}[] = []
    const add = (pos: THREE.Vector3, tangent: THREE.Vector3) => {
      if (frames.length && frames.at(-1)!.pos.distanceToSquared(pos)<1e-12) return
      frames.push({pos,side:new THREE.Vector3(tangent.z,0,-tangent.x).normalize()})
    }
    add(p,u)
    const da = det ? cross(delta,v)/det : 0
    const db = det ? cross(u,delta)/det : 0
    if (Math.abs(det)>0.005 && Math.min(da,db)>0.01 && Math.max(da,db)<delta.length()*3) {
      const k = Math.tan(Math.abs(turn)/2)
      const run = Math.min(da,db,turn>0 ? Infinity : cornerRadius(a,b)*k)
      const start = p.clone().addScaledVector(u, da-run)
      const radius = run/k
      const normal = new THREE.Vector3(-u.z,0,u.x).multiplyScalar(Math.sign(turn))
      const count = Math.max(4,Math.ceil(Math.abs(turn)*12))
      for (let n=0;n<=count;n++) {
        const t = Math.abs(turn)*n/count
        const pos = start.clone().addScaledVector(u, radius*Math.sin(t))
          .addScaledVector(normal, radius*(1-Math.cos(t)))
        add(pos,u.clone().multiplyScalar(Math.cos(t)).addScaledVector(normal,Math.sin(t)))
      }
      // Cap the inside offset at tight corners to prevent folded sidewalks.
      if (turn<0 && radius<1.6) {
        for (const f of frames.slice(1)) f.side.multiplyScalar(Math.max(0.01,radius/1.6))
      }
    } else if (delta.lengthSq()>0.001) {
      // Straight-through kerb at a T, or a transition to a wider road.
      const d = delta.length()/3
      const curve = new THREE.CubicBezierCurve3(p,p.clone().addScaledVector(u,d),q.clone().addScaledVector(v,-d),q)
      for (let n=1;n<16;n++) add(curve.getPoint(n/16),curve.getTangent(n/16))
    }
    add(q,v)
    return {frames, sidewalkA:a.road.sidewalk, sidewalkB:b.road.sidewalk}
  })
}

export function roadSections(road: PathEntity, layout?: RoadLayout) {
  const {samples,length}=getPathBundle(road)
  if (!layout) return [{samples,start:false,end:false}]
  const sections: {samples: PathSample[]; start:boolean; end:boolean}[]=[]
  let from=0, start=false
  for (const cut of [...layout.cuts,{from:length,to:length,crossing:false}]) {
    if (cut.from-from>eps) {
      const middle=samples.filter(s=>s.distance>from+eps && s.distance<cut.from-eps)
      const part=[at(road,from),...middle,at(road,cut.from)].map(s=>({...s,distance:s.distance-from}))
      sections.push({samples:part,start,end:cut.crossing})
    }
    from=Math.max(from,cut.to)
    start=cut.crossing
  }
  return sections
}
