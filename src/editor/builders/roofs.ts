import * as THREE from 'three'
import { GeometryCollector } from '../collector'
import { getPlainMaterial, getSurfaceMaterial } from '../../models/kit'
import type { Level, RoofEntity, RoofFinish, RoofStyle } from '../types'

const FINISHES: Record<RoofFinish, { name: string; color: string; metalness: number; roughness: number; line: string }> = {
  terracotta: { name: '陶土瓦', color: '#a75f46', metalness: 0, roughness: 0.8, line: '#7f4534' },
  slate: { name: '青石板', color: '#5f686b', metalness: 0.02, roughness: 0.72, line: '#424a4c' },
  charcoal: { name: '炭黑金属', color: '#41474a', metalness: 0.42, roughness: 0.42, line: '#2d3234' },
  copper: { name: '氧化铜', color: '#6d8b7b', metalness: 0.35, roughness: 0.55, line: '#526d5f' },
  shingle: { name: '木瓦', color: '#6c5b48', metalness: 0, roughness: 0.88, line: '#4f4234' },
}

const fascia = getSurfaceMaterial('matte', '#e4dccd')
const gutterMat = getSurfaceMaterial('metal', '#4d5153')
const warmWall = getSurfaceMaterial('matte', '#ddd4c3')
const flatGravel = getPlainMaterial('#a7a39a', { roughness: 0.96 })

const roofMaterials = new Map<string,THREE.MeshStandardMaterial>()

function finishMaterial(finish: RoofFinish, doubleSide = false) {
  const key = finish + (doubleSide ? '-double' : '')
  let material = roofMaterials.get(key)
  if (!material) {
    const def = FINISHES[finish]
    const kind = def.metalness > 0.2 ? 'metal' : finish === 'shingle' ? 'wood' : 'stone'
    material = new THREE.MeshStandardMaterial({
      name: kind + '|roof|' + finish,
      color: def.color, roughness: def.roughness, metalness: def.metalness,
      side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
    })
    roofMaterials.set(key,material)
  }
  return material
}

function lineMaterial(finish: RoofFinish) {
  return getPlainMaterial(FINISHES[finish].line, { roughness: 0.88 })
}

function addSurface(col: GeometryCollector, vertices: THREE.Vector3[], material: THREE.Material) {
  const positions: number[] = []
  const uvs: number[] = []
  vertices.forEach((v, i) => {
    positions.push(v.x, v.y, v.z)
    uvs.push(i % 2, Math.floor(i / 2))
  })
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(vertices.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2])
  geo.computeVertexNormals()
  col.add(geo, material)
}

function addGableEnds(col: GeometryCollector, width: number, depth: number, rise: number, eave: number) {
  // Solid wall ends terminate at the outside wall face. The verge extends
  // past the wall, so the pitched underside is already above the plate here.
  const profile = new THREE.Shape()
  profile.moveTo(-depth / 2, 0)
  if (eave > 0) profile.lineTo(-depth / 2, eave)
  profile.lineTo(0, rise)
  if (eave > 0) profile.lineTo(depth / 2, eave)
  profile.lineTo(depth / 2, 0)
  profile.closePath()
  const thickness = Math.min(0.16, width / 3)
  for (const sign of [-1, 1]) {
    const end = new THREE.ExtrudeGeometry(profile, { depth: thickness, bevelEnabled: false })
    end.rotateY(sign * Math.PI / 2)
    end.translate(sign * (width / 2 - thickness), 0, 0)
    col.add(end, warmWall)
  }
}

function addRidge(col: GeometryCollector, len: number, y: number, finish: RoofFinish, alongX = true) {
  col.addBox(alongX ? len : 0.28, 0.1, alongX ? 0.28 : len, 0, y, 0, lineMaterial(finish))
}

// Open eaves trough with a rolled lip, end stops and regularly spaced straps.
function addGutter(col: GeometryCollector, w:number, edge:number, side:number) {
  const width = w+0.14
  const z = (out:number)=>edge+side*out
  col.addBox(width,0.012,0.136,0,-0.101,z(0.09),gutterMat)
  for (const out of [0.027,0.153]) {
    col.addBox(width,0.12,0.01,0,-0.035,z(out),gutterMat)
  }
  col.addCylinder(new THREE.Vector3(-width/2,0.024,z(0.153)),new THREE.Vector3(width/2,0.024,z(0.153)),0.011,gutterMat,16)
  for (const end of [-1,1]) col.addBox(0.009,0.12,0.116,end*(width-0.009)/2,-0.035,z(0.09),gutterMat)
  const count = Math.min(160, Math.ceil(w/0.8))
  for (let i=0;i<count;i++) {
    const x = w*((i+0.5)/count-0.5)
    col.addBox(0.024,0.01,0.18,x,-0.112,z(0.074),gutterMat)
    col.addBox(0.024,0.12,0.009,x,-0.052,z(0.162),gutterMat)
  }
}

function addGable(col: GeometryCollector, entity: RoofEntity, rise: number, angle: number) {
  const { w, d } = entity
  const slopeLen = Math.hypot(d / 2, rise)
  const finish = finishMaterial(entity.finish)
  const lines = lineMaterial(entity.finish)
  for (const sign of [1, -1]) {
    col.addBox(w, 0.16, slopeLen, 0, rise / 2 + 0.055, (sign * d) / 4, finish, 0, sign * angle)
    const seamY = rise / 2 + 0.055 + 0.089 * Math.cos(angle)
    const seamZ = sign * (d / 4 + 0.089 * Math.sin(angle))
    if (entity.finish === 'charcoal' || entity.finish === 'copper') {
      const sheets = Math.min(512, Math.ceil(w / 0.56))
      for (let i = 1; i < sheets; i++) {
        col.addBox(0.019, 0.032, slopeLen - 0.05, w * (i / sheets - 0.5), seamY, seamZ, lines, 0, sign*angle)
      }
    } else {
      const rows = Math.max(2, Math.min(256, Math.ceil(slopeLen / 0.36)))
      for (let i = 1; i < rows; i++) {
        const t = i / rows - 0.5
        col.addBox(w - 0.08, 0.019, 0.021, 0, seamY - rise * t, seamZ + sign * d * t / 2, lines, 0, sign*angle)
      }
    }
    for (const end of [-1,1]) {
      col.addBox(0.045, 0.22, slopeLen + 0.04, end * w / 2, rise/2 + 0.035, sign*d/4, lines, 0, sign*angle)
    }
  }
  const recess = Math.min(Math.max(0,entity.overhang), w/3, d/3)
  const gableW = w - recess * 2, gableD = d - recess * 2
  // Align the gable faces with the wall below, closing the triangular attic.
  if (rise > 0) {
    const eave = rise * 2 * recess / d
    addGableEnds(col, gableW, gableD, rise, eave)
    for (const sign of [-1, 1]) {
      if (eave > 0 && gableW > 0.32) col.addBox(gableW - 0.32, eave, 0.16, 0, eave / 2, sign * (gableD / 2 - 0.08), warmWall)
    }
  }
  col.addBox(w - 0.02, 0.045, d - 0.02, 0, -0.019, 0, fascia)
  if (recess > 0.16) {
    for (const sign of [-1,1]) {
      col.addBox(w - 0.12, 0.01, 0.038, 0, -0.045, sign * (gableD/2 + recess * 0.57), gutterMat)
      for (let i = 0; i < Math.min(160, Math.floor(w / 0.62)); i++) {
        col.addBox(0.046, 0.085, recess - 0.045, -w/2 + 0.31 + 0.62*i, -0.082, sign*(d-recess)/2, fascia)
      }
    }
  }
  addRidge(col, w + 0.12, rise + 0.1, entity.finish)
  for (const sign of [1, -1]) {
    addGutter(col,w,sign*d/2,sign)
    col.addBox(w + 0.12, 0.09, 0.06, 0, -0.1, (sign * d) / 2, fascia)
  }
}

function addHip(col: GeometryCollector, entity: RoofEntity, rise: number) {
  const { w, d } = entity
  const ridgeX = Math.max(0, (w - d) / 2)
  const ridgeZ = Math.max(0, (d - w) / 2)
  const ridgeA = new THREE.Vector3(-ridgeX, rise, -ridgeZ)
  const ridgeB = new THREE.Vector3(ridgeX, rise, ridgeZ)
  const a = new THREE.Vector3(-w / 2, 0, -d / 2)
  const b = new THREE.Vector3(w / 2, 0, -d / 2)
  const c = new THREE.Vector3(w / 2, 0, d / 2)
  const dd = new THREE.Vector3(-w / 2, 0, d / 2)
  const mat = finishMaterial(entity.finish, true)
  addSurface(col, ridgeZ ? [c, b, ridgeA, ridgeB] : [c, b, ridgeB], mat)
  addSurface(col, ridgeZ ? [a, dd, ridgeB, ridgeA] : [a, dd, ridgeA], mat)
  addSurface(col, ridgeX ? [dd, c, ridgeB, ridgeA] : [dd, c, ridgeB], mat)
  addSurface(col, ridgeX ? [b, a, ridgeA, ridgeB] : [b, a, ridgeA], mat)
  addSurface(col, [a, b, c, dd], mat)
  const cap = lineMaterial(entity.finish)
  if (w !== d) addRidge(col, Math.abs(w - d), rise + 0.05, entity.finish, w > d)
  // Every corner joins its nearest ridge end, including pyramidal roofs.
  for (const corner of [a,b,c,dd]) {
    const nearest = corner.distanceToSquared(ridgeA) < corner.distanceToSquared(ridgeB) ? ridgeA : ridgeB
    col.addBeam(corner, nearest, 0.162, 0.096, cap)
  }
  const run = Math.min(w,d) / 2
  const metal = entity.finish === 'charcoal' || entity.finish === 'copper'
  for (const [p,q] of [[a,b],[b,c],[c,dd],[dd,a]]) {
    const length = p.distanceTo(q)
    const along = q.clone().sub(p).normalize()
    const inward = new THREE.Vector3(-along.z,0,along.x)
    const at = (offset:number, inset:number) => p.clone().addScaledVector(along,offset)
      .addScaledVector(inward,inset).setY(inset*rise/run+0.009)
    if (metal) {
      const count = Math.min(384, Math.ceil(length/0.56))
      for (let i=1; i<count; i++) {
        const x=length*i/count, end=Math.min(x,length-x,run)
        col.addBeam(at(x,0.025),at(x,end),0.019,0.032,cap)
      }
    } else {
      const rows = Math.min(256, Math.ceil(Math.hypot(run,rise)/0.36))
      for (let i=1; i<rows; i++) {
        const inset=run*i/rows
        col.addBeam(at(inset,inset),at(length-inset,inset),0.025,0.019,cap)
      }
    }
  }
  for (const [p1, p2] of [
    [a, b],
    [b, c],
    [c, dd],
    [dd, a],
  ] as [THREE.Vector3, THREE.Vector3][]) {
    col.addBeam(
      new THREE.Vector3(p1.x, -0.06, p1.z),
      new THREE.Vector3(p2.x, -0.06, p2.z),
      0.12,
      0.18,
      fascia,
    )
  }
}

function addFlat(col: GeometryCollector, entity: RoofEntity) {
  const { w, d } = entity
  col.addBox(w, 0.22, d, 0, -0.11, 0, fascia)
  col.addBox(w - 0.4, 0.015, d - 0.4, 0, 0.01, 0, flatGravel)
  const ph = 0.58
  const t = 0.2
  col.addBox(w, ph, t, 0, ph / 2 - 0.02, d / 2 - t / 2, warmWall)
  col.addBox(w, ph, t, 0, ph / 2 - 0.02, -d / 2 + t / 2, warmWall)
  col.addBox(t, ph, d - t * 2, w / 2 - t / 2, ph / 2 - 0.02, 0, warmWall)
  col.addBox(t, ph, d - t * 2, -w / 2 + t / 2, ph / 2 - 0.02, 0, warmWall)
  col.addBox(w + 0.06, 0.06, t + 0.06, 0, ph - 0.02, d / 2 - t / 2, fascia)
  col.addBox(w + 0.06, 0.06, t + 0.06, 0, ph - 0.02, -d / 2 + t / 2, fascia)
  col.addBox(t + 0.06, 0.06, d + 0.06, w / 2 - t / 2, ph - 0.02, 0, fascia)
  col.addBox(t + 0.06, 0.06, d + 0.06, -w / 2 + t / 2, ph - 0.02, 0, fascia)
}

function addShed(col: GeometryCollector, entity: RoofEntity, rise: number) {
  const { w, d } = entity
  const slopeLen = Math.hypot(d, rise)
  const angle = Math.atan2(rise, d)
  const finish = finishMaterial(entity.finish)
  const lines = lineMaterial(entity.finish)
  col.addBox(w, 0.16, slopeLen, 0, rise / 2 + 0.05, 0, finish, 0, -angle)
  const seamY = rise/2 + 0.05 + 0.089*Math.cos(angle)
  const seamZ = -0.089*Math.sin(angle)
  if (entity.finish === 'charcoal' || entity.finish === 'copper') {
    const count = Math.min(512,Math.ceil(w/0.56))
    for (let i=1; i<count; i++) {
      col.addBox(0.019,0.032,slopeLen-0.05,w*(i/count-0.5),seamY,seamZ,lines,0,-angle)
    }
  } else {
    const rows = Math.max(2,Math.min(256,Math.ceil(slopeLen/0.36)))
    for (let i=1; i<rows; i++) {
      const t = i/rows-0.5
      col.addBox(w-0.08,0.019,0.021,0,seamY+rise*t,seamZ+d*t,lines,0,-angle)
    }
  }
  for (const sign of [-1,1]) {
    col.addBox(0.045,0.22,slopeLen+0.04,sign*w/2,rise/2+0.035,0,lines,0,-angle)
  }
  // The side closures sit on the walls, inset from the roof's verge.
  // A solid soffit closes the sloped attic when viewed from inside.
  const inset = Math.min(Math.max(0,entity.overhang),w/3,d/3)
  const innerW = w-2*inset, innerD = d-2*inset
  const thickness = Math.min(0.16,innerW/3,innerD/3)
  col.addBox(w-0.02,0.045,d-0.02,0,-0.019,0,fascia)
  if (rise > 0) {
    const low = rise*inset/d, high = rise-low
    const face = new THREE.Shape()
    face.moveTo(-innerD/2,0)
    face.lineTo(-innerD/2,high)
    face.lineTo(innerD/2,low)
    face.closePath()
    for (const sign of [-1,1]) {
      const side = new THREE.ExtrudeGeometry(face,{depth:thickness,bevelEnabled:false})
      side.rotateY(Math.PI/2)
      side.translate(sign*innerW/2-(sign>0 ? thickness : 0),0,0)
      col.add(side,warmWall)
    }
    col.addBox(innerW-2*thickness,high,thickness,0,high/2,(innerD-thickness)/2,warmWall)
    if (low>0) col.addBox(innerW-2*thickness,low,thickness,0,low/2,(thickness-innerD)/2,warmWall)
  }
  addGutter(col,w,-d/2,-1)
  col.addBox(w + 0.14, 0.12, 0.14, 0, rise - 0.02, d / 2, gutterMat)
}

// In v1 the stored spans include the eaves. Changing the projection keeps
// the supporting footprint fixed unless the user supplies a new overall span.
export function roofEdit(roof: RoofEntity, patch: Partial<RoofEntity>, levels: Level[]) {
  const delta = 2 * ((patch.overhang ?? roof.overhang) - roof.overhang)
  const levelId = patch.levelId ?? roof.levelId
  const elevation = (id: string) => levels.find((level) => level.id === id)?.elevation ?? 0
  const shift = levelId === roof.levelId ? 0 : elevation(levelId) - elevation(roof.levelId)
  return {
    ...patch,
    w: patch.w ?? Math.max(0.5, roof.w + delta),
    d: patch.d ?? Math.max(0.5, roof.d + delta),
    eaveY: patch.eaveY ?? roof.eaveY + shift,
  }
}

export function roofRise(entity: Pick<RoofEntity, 'style' | 'pitch' | 'w' | 'd'>): number {
  if (entity.style === 'flat') return 0
  if (entity.style === 'shed') return Math.tan((entity.pitch * Math.PI) / 180) * entity.d
  const span = entity.style === 'hip' ? Math.min(entity.w, entity.d) : entity.d
  return Math.tan((entity.pitch * Math.PI) / 180) * (span / 2)
}

export function buildRoof(entity: RoofEntity): THREE.Group {
  const col = new GeometryCollector()
  const rise = roofRise(entity)
  const angle = Math.atan2(rise, entity.d / 2)
  if (entity.style === 'gable') addGable(col, entity, rise, angle)
  else if (entity.style === 'hip') addHip(col, entity, rise)
  else if (entity.style === 'flat') addFlat(col, entity)
  else addShed(col, entity, rise)
  const group = col.build({ name: 'roof' })
  group.position.set(entity.x, entity.eaveY, entity.z)
  group.rotation.y = entity.rot
  group.userData.entityId = entity.id
  return group
}

export function roofFinishName(finish: RoofFinish) {
  return FINISHES[finish].name
}

export function roofStyleName(style: RoofStyle) {
  return style === 'gable' ? '双坡' : style === 'hip' ? '四坡' : style === 'flat' ? '平顶' : '单坡'
}
