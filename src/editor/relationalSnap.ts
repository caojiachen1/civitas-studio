import { dist2 } from './geom'
import type { Entity, PathEntity, Vec2 } from './types'

export interface RelationalSnap {
  point: Vec2
  label: string
  priority: number
  distance: number
  kind: 'endpoint'|'midpoint'|'equal-length'|'fraction'|'parallel'|'perpendicular'|'alignment'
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

export function relationalWallPoint(raw: Vec2, origin: Vec2 | undefined, entities: Entity[], levelId: string, tolerance: number): RelationalSnap | null {
  const refs = wallReferences(entities, levelId)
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
  for (const s of refs) {
    if (Math.abs(raw[0]-s.a[0]) <= tolerance) consider([s.a[0],raw[1]],'同 X 轴对齐',54,'alignment',Math.max(tolerance,0.08))
    if (Math.abs(raw[1]-s.a[1]) <= tolerance) consider([raw[0],s.a[1]],'同 Z 轴对齐',54,'alignment',Math.max(tolerance,0.08))
  }
  if (!origin) return best
  const dx=raw[0]-origin[0], dz=raw[1]-origin[1]
  const rawLength=Math.hypot(dx,dz)
  if (rawLength < 0.05) return best
  const rawAngle=Math.atan2(dz,dx)
  const lengths=snapFractions(refs.map(s=>s.length))
  const lengthTolerance=Math.max(tolerance*1.4,0.08)
  for (const s of refs) {
    const angleCandidates=[s.angle,s.angle+Math.PI/2,0,Math.PI/2]
    for (const angle of angleCandidates) {
      const delta=angleDistance(rawAngle,angle)
      if (delta > Math.PI*7/180) continue
      const snapped=snapLength(rawLength,lengths,lengthTolerance)
      if (!snapped) continue
      const point=pointAt(origin,angle,snapped.value)
      const kind=angleDistance(angle,s.angle)<1e-4?'parallel':'perpendicular'
      consider(point, kind==='parallel' ? (Math.abs(snapped.value-s.length)<0.01?'相同长度并行':'长度比例吸附') : '垂直对齐', kind==='parallel'?76:70, kind, Math.max(tolerance*3,0.24))
    }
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
  for (const ref of refs) {
    if (angleDistance(rawAngle,ref.angle)>Math.PI*7/180) continue
    const snapped=snapLength(rawLength,lengths,Math.max(tolerance*1.4,0.1))
    if (!snapped) continue
    const point=pointAt(origin,ref.angle,snapped.value)
    const distance=dist2(raw,point)
    if (distance <= Math.max(tolerance*3,0.24) && (!best || best.priority<70 || distance<best.distance)) best={point,label:'道路长度吸附',priority:70,distance,kind:'equal-length'}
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
