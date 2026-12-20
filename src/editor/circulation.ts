import * as THREE from 'three'
import { getModel } from '../models/registry'
import { createModelObject } from '../models/kit'
import { verticalRayScene } from './verticalRay'
import { buildSlab } from './builders/slabs'
import { buildRoof } from './builders/roofs'
import { objectScale } from './objectSize'
import type { BuildingInterior, EditorDocument, Entity, Level, ModelDef, ObjectEntity, OpeningEntity, Vec3 } from './types'

type StairTransform = Pick<ObjectEntity,'x'|'z'|'rot'|'scale'|'scaleX'|'scaleY'|'scaleZ'|'offsetY'>
type DocumentGeometry = Pick<EditorDocument,'levels'|'entities'>

export function stairPoint(object: StairTransform, p: Vec3, elevation=0): Vec3 {
  const [sx,sy,sz] = objectScale(object)
  const c=Math.cos(object.rot),s=Math.sin(object.rot)
  return [object.x+p[0]*sx*c+p[2]*sz*s,elevation+(object.offsetY??0)+p[1]*sy,
    object.z-p[0]*sx*s+p[2]*sz*c]
}

/** Opening metadata excludes the slab-supported guard rail feet. */
export function stairOpening(object: StairTransform, model: ModelDef) {
  const opening=model.stairs?.opening ?? {x:0,z:0,w:model.footprint[0],d:model.footprint[1]}
  const [x,,z]=stairPoint(object,[opening.x,0,opening.z])
  const [sx,,sz]=objectScale(object)
  return {x,z,w:opening.w*sx,d:opening.d*sz,rot:object.rot}
}

/** Keep the upper edge guarded unless another flight actually starts there. */
export function stairContinuations(doc:DocumentGeometry) {
  const entries = new Map<number, {id:string;point:Vec3;rot:number}[]>()
  const levels = new Map(doc.levels.map(l=>[l.id,l.elevation]))
  const ends:{id:string;point:Vec3;rot:number}[]=[]
  for (const e of Object.values(doc.entities)) {
    if (e.kind!=='object') continue
    const spec=getModel(e.modelId)?.stairs
    if (!spec?.terminalGuard) continue
    const [x,,z]=spec.walk[0]
    const base=levels.get(e.levelId)??0
    const point=stairPoint(e,[x,0,z],base)
    const key=Math.round(point[1]*100)
    const bucket=entries.get(key)??[]
    bucket.push({id:e.id,point,rot:e.rot})
    entries.set(key,bucket)
    ends.push({id:e.id,point:stairPoint(e,[x,spec.rise,z],base),rot:e.rot})
  }
  const continued=new Set<string>()
  for (const {id,point:[x,y,z],rot} of ends) {
    const key=Math.round(y*100)
    for(let i=key-1;i<=key+1;i++) {
      if (entries.get(i)?.some(e=>e.id!==id && Math.abs(e.point[1]-y)<=.01 &&
        Math.cos(rot-e.rot)>.9998 && Math.hypot(e.point[0]-x,e.point[2]-z)<.08)) {
        continued.add(id)
        break
      }
    }
  }
  return continued
}

export interface StairAudit {
  id: string
  modelId: string
  levelId: string
  upperLevelId: string | null
  rise: number
  targetRise: number | null
  riser: number
  going: number
  clearWidth: number
  samples: number
  minimumHeadroom: number | null
  issues: string[]
  warnings: string[]
  connected: boolean
  failures: {point:Vec3;issue:string;obstacleId?:string}[]
}

export function stairMetrics(object: ObjectEntity, levels: Level[]): StairAudit | null {
  const stairs=getModel(object.modelId)?.stairs
  if (!stairs) return null
  const [sx,sy,sz]=objectScale(object)
  const source=levels.find(l=>l.id===object.levelId)
  const upper=[...levels].sort((a,b)=>a.elevation-b.elevation).find(l=>l.elevation>(source?.elevation??0)+0.01)
  const rise=stairs.rise*sy
  const targetRise=source && upper ? upper.elevation-source.elevation-(object.offsetY??0) : null
  const riser=rise/stairs.risers, going=stairs.going*(stairs.parallelRuns ? sz : Math.min(sx,sz))
  const clearWidth=stairs.clearWidth*(stairs.parallelRuns ? sx : Math.min(sx,sz))
  const issues:string[]=[], warnings:string[]=[]
  if (!source) issues.push('所属楼层不存在')
  if (!upper) issues.push('上方没有目标楼层')
  if (targetRise!==null && Math.abs(rise-targetRise)>0.01) issues.push(`踏步升高与上一层相差 ${Math.round(Math.abs(rise-targetRise)*1000)} mm`)
  if (object.modelId==='escalator') {
    warnings.push('仅检查扶梯静态几何，未模拟运行、上下客或设备安全')
  } else if (riser>0.18+1e-6 || going<0.25-1e-6) warnings.push('踏步偏陡或偏窄，建议采用标准层高双跑楼梯')
  if (clearWidth<0.9) warnings.push('通行净宽小于 0.9 m')
  if (object.modelId.includes('spiral')) warnings.push('旋转楼梯需专项审核，不可直接视为疏散楼梯')
  return {id:object.id,modelId:object.modelId,levelId:object.levelId,upperLevelId:upper?.id??null,
    rise,targetRise,riser,going,clearWidth,samples:0,minimumHeadroom:null,issues,warnings,connected:false,failures:[]}
}

function samplesAlong(points:Vec3[]) {
  const samples:Vec3[]=[]
  for (let i=0;i<points.length-1;i++) {
    const a=points[i], b=points[i+1], n=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[2]-a[2])/0.09))
    for(let j=0;j<n;j++) samples.push(a.map((v,k)=>v+(b[k]-v)*j/n) as Vec3)
  }
  samples.push(points.at(-1)!)
  return samples
}

/** Geometry checks are explicit, never executed in the render loop. 2 m is a QA target, not a code certification. */
export function auditStairs(doc: DocumentGeometry, onlyId?:string): StairAudit[] {
  const entities=Object.values(doc.entities)
  const stairs=entities.filter((e):e is ObjectEntity=>e.kind==='object' && !!getModel(e.modelId)?.stairs && (!onlyId || e.id===onlyId))
  if (!stairs.length) return []
  const continued=stairContinuations(doc)
  const elevation=new Map(doc.levels.map(l=>[l.id,l.elevation]))
  const doors=new Map<string,OpeningEntity[]>()
  for(const e of entities) if (e.kind==='opening' && e.type==='door') {
    const list=doors.get(e.wallId)??[]
    list.push(e)
    doors.set(e.wallId,list)
  }
  const walls=entities.flatMap(e=>{
    if(e.kind!=='wall') return []
    const dx=e.b[0]-e.a[0],dz=e.b[1]-e.a[1],len=Math.hypot(dx,dz)
    if(len<1e-6) return []
    const base=elevation.get(e.levelId)??0
    const bounds=new THREE.Box3().setFromPoints([new THREE.Vector3(e.a[0],base,e.a[1]),
      new THREE.Vector3(e.b[0],base+e.height,e.b[1])]).expandByScalar(e.thickness/2)
    return [{e,base,bounds,dx:dx/len,dz:dz/len,len,openings:doors.get(e.id)??[]}]
  })
  const regions=stairs.map(o=>{
    const spec=getModel(o.modelId)!.stairs!
    return new THREE.Box3().setFromPoints([spec.walk,...spec.branches??[]].flat().map(p=>new THREE.Vector3(...stairPoint(o,p,elevation.get(o.levelId)??0)))).expandByVector(new THREE.Vector3(.5,2.6,.5))
  })
  const nearRoute=(x:number,z:number,w:number,d:number,rot:number,y:number,h:number)=>{
    const c=Math.abs(Math.cos(rot)),s=Math.abs(Math.sin(rot)),hw=(w*c+d*s)/2,hd=(d*c+w*s)/2
    return regions.some(r=>x+hw>=r.min.x && x-hw<=r.max.x && z+hd>=r.min.z && z-hd<=r.max.z && y+h>=r.min.y && y<=r.max.y)
  }
  const scene=new THREE.Group()
  const owned:THREE.Object3D[]=[]
  for (const e of entities) {
    let mesh:THREE.Object3D | undefined
    if (e.kind==='slab') {
      if(!nearRoute(e.x,e.z,e.w,e.d,e.rot,(elevation.get(e.levelId)??0)-e.thickness,e.thickness)) continue
      mesh=buildSlab(e,elevation.get(e.levelId)??0)
      owned.push(mesh)
    } else if(e.kind==='roof') {
      if(!nearRoute(e.x,e.z,e.w,e.d,e.rot,e.eaveY,Math.max(e.w,e.d))) continue
      mesh=buildRoof(e)
      owned.push(mesh)
    } else if (e.kind==='object') {
      const def=getModel(e.modelId)
      if (!def || def.noCollide) continue
      const [sx,sy,sz]=objectScale(e)
      if(!nearRoute(e.x,e.z,def.footprint[0]*sx,def.footprint[1]*sz,e.rot,(elevation.get(e.levelId)??0)+(e.offsetY??0),def.height*sy)) continue
      mesh=createModelObject(def,continued.has(e.id))
      mesh.position.set(e.x,(elevation.get(e.levelId)??0)+(e.offsetY??0),e.z)
      mesh.rotation.y=e.rot
      mesh.scale.set(...objectScale(e))
    }
    if (mesh) {
      mesh.userData.auditId=e.id
      scene.add(mesh)
    }
  }
  scene.updateMatrixWorld(true)
  const hit=verticalRayScene(scene)
  const results=stairs.map((object,stairIndex)=>{
    const obstacles=walls.filter(w=>regions[stairIndex].intersectsBox(w.bounds))
    const def=getModel(object.modelId)!, spec=def.stairs!, report=stairMetrics(object,doc.levels)!
    const walks=[spec.walk,...spec.branches??[]].map(walk=>walk.map(p=>stairPoint(object,p,elevation.get(object.levelId)??0)))
    const routes=walks.map(samplesAlong)
    const endpoints=new Map<number,string>()
    let offset=0
    for(const route of routes) {
      endpoints.set(offset,object.levelId)
      offset+=route.length
      endpoints.set(offset-1,report.upperLevelId??'')
    }
    const route=routes.flat()
    const add=(message:string,point?:Vec3,obstacleId?:string)=>{
      if(!report.issues.includes(message)) report.issues.push(message)
      if(point && report.failures.length<8) report.failures.push({point,issue:message,obstacleId})
    }
    // At the explicitly defined tread and landing centres, accept only the
    // true surface elevation. Interpolated samples allow the individual risers.
    for(const point of walks.flat()) {
      const supported=[[0,0],[.04,0],[-.04,0],[0,.04],[0,-.04]].some(([dx,dz])=>{
        const support=hit(point[0]+dx,point[1]+.025,point[2]+dz,false,.05)
        return support && Math.abs(support.y-point[1])<=.021
      })
      if(!supported) add('踏步或平台中心缺少齐平支撑',point)
    }
    let minimum=Infinity
    for (let index=0;index<route.length;index++) {
      const [x,y,z]=route[index]
      const support=hit(x,y+0.24,z,false,0.49)
      if (!support || Math.abs(support.y-y)>0.235) {add('行走路线存在悬空或踏步断口',[x,y,z]);continue}
      const foot=support.y
      if (endpoints.has(index)) {
        const floor=doc.entities[support.id]
        if (floor?.kind!=='slab' || floor.levelId!==endpoints.get(index)) add('入口或出口未落在目标楼层的实际楼板上',[x,y,z],support.id)
        if (Math.abs(foot-y)>0.02) add('入口或出口与楼面不齐平',[x,y,z],support.id)
      }
      // Nine rays approximate a 440 mm body footprint, including head and shoulders.
      for (let k=0;k<9;k++) {
        const r=k ? 0.22 : 0, angle=k*Math.PI/4
        const px=x+Math.cos(angle)*r,pz=z+Math.sin(angle)*r
        const ceiling=hit(px,foot+0.5,pz,true,2.1)
        if (ceiling) {
          const clearance=ceiling.y-foot
          minimum=Math.min(minimum,clearance)
          if (clearance<1.99) add('行走路线净高不足 2 m 或存在构件碰撞',[px,foot,pz],ceiling.id)
        }
        for (const {e,base,dx,dz,len,openings} of obstacles) {
          if (base+e.height<foot+0.3 || base>foot+1.99) continue
          const along=(px-e.a[0])*dx+(pz-e.a[1])*dz
          const distance=Math.abs((px-e.a[0])*dz-(pz-e.a[1])*dx)
          if (along<0 || along>len || distance>e.thickness/2) continue
          const pass=openings.some(o=>
            along>o.offset-o.width/2 && along<o.offset+o.width/2 && base+o.sill<=foot+0.02 && base+o.sill+o.height>=foot+1.99)
          if (!pass) add('行走路线与墙体碰撞',[px,foot,pz],e.id)
        }
      }
    }
    report.samples=route.length
    report.minimumHeadroom=Number.isFinite(minimum)?minimum:null
    report.connected=report.issues.length===0
    return report
  })
  // Slabs are created for this audit. Catalog geometry and materials belong to their shared cache.
  for (const object of owned) object.traverse(o=>{if(o instanceof THREE.Mesh) o.geometry.dispose()})
  return results
}

export function auditDocumentStairs(doc:DocumentGeometry) {
  const results: (StairAudit & {buildingId?:string})[]=auditStairs(doc)
  const cache=new Map<BuildingInterior,StairAudit[]>()
  for(const e of Object.values(doc.entities)) if(e.kind==='building') {
    let reports=cache.get(e.interior)
    if(!reports) {reports=auditStairs(e.interior);cache.set(e.interior,reports)}
    results.push(...reports.map(r=>({...r,buildingId:e.id})))
  }
  const unknown=Object.values(doc.entities).filter(e=>e.kind==='object' && e.modelId.startsWith('stair-') && !getModel(e.modelId)?.stairs).map(e=>e.id)
  return {checked:results.length,connected:results.filter(r=>r.connected).length,unknown,stairs:results}
}

/** Reserve each stairwell and both mouths before furnishing any floor. */
export function circulationClearances(entities:Entity[],levelId:string,levels?:Level[]) {
  const areas:{x:number;z:number;rot:number;hw:number;hd:number}[]=[]
  for(const e of entities) {
    if(e.kind==='slab' && e.levelId===levelId) for(const h of e.holes??[]) areas.push({...h,hw:h.w/2,hd:h.d/2})
    if(e.kind!=='object') continue
    const def=getModel(e.modelId)
    if(!def?.stairs) continue
    if(levels) {
      const source=levels.find(l=>l.id===e.levelId)
      const upper=[...levels].sort((a,b)=>a.elevation-b.elevation).find(l=>l.elevation>(source?.elevation??0)+.01)
      if(e.levelId!==levelId && upper?.id!==levelId) continue
    }
    const opening=stairOpening(e,def)
    areas.push({...opening,hw:opening.w/2+0.12,hd:opening.d/2+0.12})
    for(const p of [def.stairs.walk,...def.stairs.branches??[]].flatMap(walk=>[walk[0],walk.at(-1)!])) {
      const [x,,z]=stairPoint(e,p)
      areas.push({x,z,rot:e.rot,hw:0.65,hd:0.65})
    }
  }
  return areas
}
