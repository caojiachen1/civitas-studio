import { footprintPolygon } from './slabOutline'
import { dist2 } from './geom'
import { getModel } from '../models/registry'
import { objectScale } from './objectSize'
import type { Entity, PathEntity, Vec2 } from './types'

export interface RelationalSnap {
  point: Vec2
  label: string
  priority: number
  distance: number
  kind: 'endpoint'|'midpoint'|'equal-length'|'fraction'|'parallel'|'perpendicular'|'alignment'|'angle'
}

const unique = (values: number[]) => [...new Set(values.map(v => Math.round(v * 1000) / 1000))].filter(v => v > 0.001)
const angleDistance = (a: number, b: number) => {
  let d = Math.abs(a - b) % Math.PI
  return Math.min(d, Math.PI - d)
}
const pointAt = (a: Vec2, angle: number, distance: number): Vec2 => [
  a[0] + Math.cos(angle) * distance,
  a[1] + Math.sin(angle) * distance,
]

export function snapLength(value: number, targets: number[], tolerance: number) {
  let best: { value: number; distance: number } | null = null
  for (const target of targets) {
    const distance = Math.abs(value - target)
    if (distance <= tolerance && (!best || distance < best.distance)) best = { value: target, distance }
  }
  return best
}

export function snapFractions(lengths: number[], includeQuarter = true) {
  const result: number[] = []
  for (const length of lengths) {
    result.push(length, length / 2, length / 3, length * 2 / 3)
    if (includeQuarter) result.push(length / 4, length * 3 / 4)
  }
  return unique(result)
}

function wallReferences(entities: Entity[], levelId: string) {
  const segments: {a:Vec2;b:Vec2;length:number;angle:number}[] = []
  const paths: PathEntity[] = []
  for (const e of entities) {
    if (e.kind === 'opening' || e.kind === 'building') continue
    if (e.levelId !== levelId) continue
    if (e.kind === 'wall') {
      const dx = e.b[0] - e.a[0], dz = e.b[1] - e.a[1]
      segments.push({ a:e.a, b:e.b, length:Math.hypot(dx,dz), angle:Math.atan2(dz,dx) })
    } else if (e.kind === 'path' && e.pathType === 'road') paths.push(e)
  }
  for (const path of paths) {
    for (let i=1;i<path.points.length;i++) {
      const a=path.points[i-1], b=path.points[i]
      const dx=b[0]-a[0], dz=b[1]-a[1]
      segments.push({a,b,length:Math.hypot(dx,dz),angle:Math.atan2(dz,dx)})
    }
  }
  return segments
}

/** Stable, useful reference points from every plan component on the active level. */
function alignmentPoints(entities: Entity[], levelId: string, footprints?: ReadonlyMap<string, [number, number]>): Vec2[] {
  const result: Vec2[] = []
  const entityMap=new Map(entities.map(entity=>[entity.id,entity]))
  const rect = (x:number,z:number,w:number,d:number,rot:number) => {
    const c=Math.cos(rot), s=Math.sin(rot)
    for (const [lx,lz] of [[0,0],[-w/2,-d/2],[w/2,-d/2],[w/2,d/2],[-w/2,d/2],[-w/2,0],[w/2,0],[0,-d/2],[0,d/2]] as const) {
      // Match the model's positive Y-axis rotation in planCorners().
      result.push([x+lx*c+lz*s,z-lx*s+lz*c])
    }
  }
  for (const e of entities) {
    if (e.kind==='opening') {
      const host=entityMap.get(e.wallId)
      if (host?.kind!=='wall' || host.levelId!==levelId) continue
      const length=dist2(host.a,host.b)
      if (length<0.001) continue
      for (const offset of [e.offset-e.width/2,e.offset,e.offset+e.width/2]) {
        result.push([host.a[0]+(host.b[0]-host.a[0])*offset/length,host.a[1]+(host.b[1]-host.a[1])*offset/length])
      }
      continue
    }
    if (e.levelId!==levelId) continue
    if (e.kind==='wall') {
      result.push(e.a,e.b,[(e.a[0]+e.b[0])/2,(e.a[1]+e.b[1])/2])
      rect((e.a[0]+e.b[0])/2,(e.a[1]+e.b[1])/2,dist2(e.a,e.b),e.thickness,-Math.atan2(e.b[1]-e.a[1],e.b[0]-e.a[0]))
    } else if (e.kind==='path') {
      result.push(...e.points)
    } else if (e.kind==='object') {
      const size=footprints?.get(e.modelId) ?? getModel(e.modelId)?.footprint
      const [sx,,sz]=objectScale(e)
      if (size) rect(e.x,e.z,size[0]*sx,size[1]*sz,e.rot)
      else result.push([e.x,e.z])
    } else if (e.kind==='slab' && e.outline) {
      result.push(...footprintPolygon(e).flat(),[e.x,e.z])
    } else if (e.kind==='slab' || e.kind==='roof' || e.kind==='building') {
      const w=e.kind==='building'?e.width:e.w, d=e.kind==='building'?e.depth:e.d
      rect(e.x,e.z,w,d,e.rot)
    }
  }
  return result
}

function alignmentSnap(raw: Vec2, targets: Vec2[], tolerance: number, sources: Vec2[] = [raw]): RelationalSnap | null {
  const axes=[targets.map(point=>point[0]).sort((a,b)=>a-b),targets.map(point=>point[1]).sort((a,b)=>a-b)]
  const deltas: (number | undefined)[]=[]
  // Binary searches keep group edge alignment bounded for large furniture selections.
  for (let axis=0;axis<2;axis++) {
    for (const point of sources) {
      const values=axes[axis]
      let low=0, high=values.length
      while (low<high) {
        const middle=(low+high)>>>1
        if (values[middle]<point[axis]) low=middle+1
        else high=middle
      }
      for (const index of [low-1,low]) {
        if (index<0 || index>=values.length) continue
        const delta=values[index]-point[axis]
        if (Math.abs(delta)<=tolerance && (deltas[axis]===undefined || Math.abs(delta)<Math.abs(deltas[axis]!))) deltas[axis]=delta
      }
    }
  }
  const [dx,dz]=deltas
  if (dx===undefined && dz===undefined) return null
  return {point:[raw[0]+(dx??0),raw[1]+(dz??0)],label:dx!==undefined && dz!==undefined?'水平与垂直平齐':dx!==undefined?'垂直平齐':'水平平齐',
    priority:dx!==undefined && dz!==undefined?60:58,distance:Math.hypot(dx??0,dz??0),kind:'alignment'}
}

/** Align moving centres, corners and edge midpoints to other component datums. */
export function relationalEntityPoint(raw: Vec2, moving: Entity[], entities: Entity[], levelId: string, tolerance: number,
  footprints?: ReadonlyMap<string, [number, number]>): RelationalSnap | null {
  const ids=new Set(moving.map(entity=>entity.id))
  const targets=entities.filter(entity=>!ids.has(entity.id) && !(entity.kind==='opening' && ids.has(entity.wallId)))
  return alignmentSnap(raw,alignmentPoints(targets,levelId,footprints),tolerance,alignmentPoints(moving,levelId,footprints))
}

export function relationalWallPoint(raw: Vec2, origin: Vec2 | undefined, entities: Entity[], levelId: string, tolerance: number,
  footprints?: ReadonlyMap<string, [number, number]>, directions=true): RelationalSnap | null {
  const refs = wallReferences(entities, levelId)
  const alignments = alignmentPoints(entities,levelId,footprints)
  const points: {point:Vec2;label:string;priority:number}[] = []
  for (const s of refs) {
    points.push({point:s.a,label:'对齐端点',priority:92},{point:s.b,label:'对齐端点',priority:92},
      {point:[(s.a[0]+s.b[0])/2,(s.a[1]+s.b[1])/2],label:'对齐中点',priority:88})
  }
  let best: RelationalSnap | null = null
  const consider = (point:Vec2,label:string,priority:number,kind:RelationalSnap['kind'], limit=tolerance) => {
    const distance = dist2(raw,point)
    if (distance > limit || (best && (priority < best.priority || priority === best.priority && distance >= best.distance))) return
    best={point,label,priority,distance,kind}
  }
  for (const p of points) consider(p.point,p.label,p.priority,p.label.includes('中点')?'midpoint':'endpoint')
  const alignment=alignmentSnap(raw,alignments,tolerance)
  if (alignment) consider(alignment.point,alignment.label,alignment.priority,alignment.kind,tolerance*Math.SQRT2)
  if (!origin || !directions) return best
  const dx=raw[0]-origin[0], dz=raw[1]-origin[1]
  const rawLength=Math.hypot(dx,dz)
  if (rawLength < 0.05) return best
  const rawAngle=Math.atan2(dz,dx)
  const lengths=snapFractions(refs.map(s=>s.length))
  const lengthTolerance=Math.max(tolerance*1.4,0.001)
  const angleSnapDegrees=7
  const globalAngles=[0,Math.PI/4,Math.PI/2,3*Math.PI/4]
  const considerAngle = (baseAngle:number, referenceAngle?:number) => {
      // A line direction is undirected, while a drafted segment has a direction.
      // Pick the equivalent angle (plus or minus 180°) facing the raw cursor.
      const angle=baseAngle+Math.round((rawAngle-baseAngle)/Math.PI)*Math.PI
      const delta=angleDistance(rawAngle,angle)
      if (delta > Math.PI*angleSnapDegrees/180) return
      const relation=referenceAngle === undefined ? null : angleDistance(baseAngle,referenceAngle)
      const kind:RelationalSnap['kind']=relation === null ? 'angle' : relation<1e-4?'parallel':relation>Math.PI/2-1e-4?'perpendicular':'angle'
      const degrees=((Math.round(angle*180/Math.PI)%360)+360)%360
      const label=kind==='parallel'?'平行方向吸附':kind==='perpendicular'?'垂直方向吸附':`方向 ${degrees}°`
      // Angle alignment is independent from equal-length matching. This prevents
      // orthogonal snaps disappearing when the cursor length is unlike a wall length.
      const projected=pointAt(origin,angle,rawLength)
      const angleLimit=Math.max(tolerance*2,rawLength*Math.sin(Math.PI*angleSnapDegrees/180))
      // Preserve the requested direction when it is an oblique/global angle.
      // Equal-length candidates remain preferred for parallel and perpendicular
      // drafting, while a 45° direction must not be replaced by a nearby
      // fractional length candidate.
      const anglePriority = kind === 'angle' ? 77 : kind === 'perpendicular' ? 72 : 71
      consider(projected,label,anglePriority,kind,angleLimit)
      const snapped=snapLength(rawLength,lengths,lengthTolerance)
      if (snapped) {
        const point=pointAt(origin,angle,snapped.value)
        const equal=refs.some(ref=>Math.abs(ref.length-snapped.value)<0.001)
        const caption=equal?'等长':'比例长度'
        consider(point,kind==='parallel'?(equal?'相同长度并行':'平行比例长度吸附'):kind==='perpendicular'?`垂直${caption}吸附`:`角度与${caption}吸附`,
          kind==='parallel'?78:kind==='perpendicular'?77:76,kind==='parallel'?'parallel':kind==='perpendicular'?'perpendicular':equal?'equal-length':'fraction',Math.max(tolerance*3,0.002))
      }
  }
  for (const s of refs) {
    considerAngle(s.angle,s.angle)
    considerAngle(s.angle+Math.PI/2,s.angle)
    for (const angle of globalAngles) considerAngle(angle,s.angle)
  }
  if (refs.length === 0) {
    for (const angle of globalAngles) considerAngle(angle)
  }
  // Same X/Z alignment is deliberately lower priority than endpoint/length snaps.
  return best
}

export function relationalPathPoint(raw: Vec2, origin: Vec2 | undefined, entities: Entity[], levelId: string, tolerance: number): RelationalSnap | null {
  const paths = entities.filter((e): e is PathEntity => e.kind === 'path' && e.levelId === levelId && e.points.length >= 2)
  const candidates: {point:Vec2;label:string;priority:number}[] = []
  const refs: {a:Vec2;b:Vec2;length:number;angle:number}[] = []
  for (const p of paths) {
    for (let i=1;i<p.points.length;i++) {
      const a=p.points[i-1], b=p.points[i], dx=b[0]-a[0], dz=b[1]-a[1]
      refs.push({a,b,length:Math.hypot(dx,dz),angle:Math.atan2(dz,dx)})
    }
    candidates.push({point:p.points[0],label:'吸附到路径端点',priority:89},{point:p.points.at(-1)!,label:'吸附到路径端点',priority:89})
  }
  let best: RelationalSnap | null = null
  for (const c of candidates) {
    const distance=dist2(raw,c.point)
    if (distance<=tolerance && (!best || distance<best.distance)) best={...c,distance,kind:'endpoint'}
  }
  if (!origin) return best
  const rawLength=dist2(origin,raw), rawAngle=Math.atan2(raw[1]-origin[1],raw[0]-origin[0])
  const lengths=snapFractions(refs.map(s=>s.length))
  // A nearby path endpoint forms a real junction. Keep it even if a projected
  // equal-length point happens to be a few centimetres closer to the cursor.
  if (best?.kind === 'endpoint') return best
  for (const ref of refs) {
    if (angleDistance(rawAngle,ref.angle)>Math.PI*7/180) continue
    const snapped=snapLength(rawLength,lengths,Math.max(tolerance*1.4,0.1))
    if (!snapped) continue
    const angle=ref.angle+Math.round((rawAngle-ref.angle)/Math.PI)*Math.PI
    const point=pointAt(origin,angle,snapped.value)
    const distance=dist2(raw,point)
    if (distance <= Math.max(tolerance*3,0.24) && (!best || best.priority<70 || (best.priority === 70 && distance<best.distance))) best={point,label:'道路长度吸附',priority:70,distance,kind:'equal-length'}
  }
  return best
}

export function relationalRectCorner(start: Vec2, raw: Vec2, entities: Entity[], levelId: string, tolerance: number): RelationalSnap | null {
  const refs=wallReferences(entities,levelId)
  const widths=refs.map(r=>Math.abs(r.b[0]-r.a[0])).filter(v=>v>0.2)
  const depths=refs.map(r=>Math.abs(r.b[1]-r.a[1])).filter(v=>v>0.2)
  const x=snapLength(Math.abs(raw[0]-start[0]),snapFractions(widths),Math.max(tolerance*1.25,0.08))
  const z=snapLength(Math.abs(raw[1]-start[1]),snapFractions(depths),Math.max(tolerance*1.25,0.08))
  if (!x && !z) return null
  const point:[number,number]=[start[0]+Math.sign(raw[0]-start[0])*(x?.value??Math.abs(raw[0]-start[0])),
    start[1]+Math.sign(raw[1]-start[1])*(z?.value??Math.abs(raw[1]-start[1]))]
  return {point,label:x&&z?'墙体比例对齐':x?'宽度比例对齐':'深度比例对齐',priority:63,distance:dist2(raw,point),kind:'fraction'}
}
