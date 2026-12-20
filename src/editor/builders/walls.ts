import * as THREE from 'three'
import { GeometryCollector } from '../collector'
import { squareEnds, type WallEnds } from '../wallJoints'
import { dist2 } from '../geom'
import { getSurfaceMaterial } from '../../models/kit'
import { windowPaneCount, type OpeningEntity, type WallEntity } from '../types'

const frameMat = getSurfaceMaterial('matte', '#4a5053')
const trimMat = getSurfaceMaterial('matte', '#aaa8a3')
const baseMat = getSurfaceMaterial('matte', '#73716e')
const glassMat = getSurfaceMaterial('glass', '#9fc3c8')
const metalMat = getSurfaceMaterial('metal', '#8f989d')
const doorWood = getSurfaceMaterial('wood', '#b08e68')
const doorDark = getSurfaceMaterial('matte', '#4c5254')
const garageMat = getSurfaceMaterial('matte', '#cbc7bc')
const doorMetal = getSurfaceMaterial('metal', '#4e565a')

interface SortedOpening extends OpeningEntity {
  left: number
  right: number
}

function addBaseboard(col: GeometryCollector, x1: number, x2: number, thickness: number) {
  if (x2 - x1 < 0.001) return
  const w = x2 - x1
  const cx = (x1 + x2) / 2
  col.addBox(w, 0.1, 0.02, cx, 0.05, thickness / 2 + 0.01, baseMat)
  col.addBox(w, 0.1, 0.02, cx, 0.05, -thickness / 2 - 0.01, baseMat)
  for (const side of [-1, 1]) col.addBox(w, 0.035, 0.02, cx, 0.11, side * (thickness / 2 + 0.011), trimMat)
}

function addWindowDetail(
  col: GeometryCollector,
  op: SortedOpening,
  thickness: number,
  wallHeight: number,
) {
  const w = op.width
  const h = op.height
  const cx = (op.left + op.right) / 2
  const cy = op.sill + h / 2
  const frame = Math.min(0.056, w / 5, h / 5)
  const depth = thickness + 0.035
  const fz = 0
  for (const side of [-1, 1]) col.addBox(frame, h - 2 * frame, depth, cx + side * (w - frame) / 2, cy, fz, frameMat)
  col.addBox(w, frame, depth, cx, op.sill + h - frame / 2, fz, frameMat)
  col.addBox(w, frame, depth, cx, op.sill + frame / 2, fz, frameMat)
  const glassH = h - frame * 2
  const glassW = w - frame * 2
  col.addBox(glassW, glassH, 0.028, cx, cy, 0, glassMat)
  const paneCount = windowPaneCount(op.style)
  for (let i = 1; i < paneCount; i++) {
    const px = op.left + (w * i) / paneCount
    col.addBox(0.04, glassH, depth - 0.02, px, cy, fz, frameMat)
    for (const side of [-1,1]) {
      col.addBox(0.052, glassH, 0.018, px, cy, side*0.032, doorMetal)
      col.addBox(0.024, glassH, 0.009, px, cy, side*(depth/2-0.006), trimMat)
    }
  }
  // Recess the glazing and stop it with a continuous bead on either face.
  for (const side of [-1, 1]) {
    const z = side * 0.026
    for (const sign of [-1, 1]) {
      col.addBox(0.014, glassH, 0.024, cx + sign * (glassW / 2 - 0.007), cy, z, doorMetal)
      col.addBox(glassW, 0.014, 0.024, cx, cy + sign * (glassH / 2 - 0.007), z, doorMetal)
    }
    if (op.sill >= 0.054) col.addBox(w + 0.13, 0.012, 0.016, cx, op.sill - 0.048, side * (thickness / 2 + 0.062), metalMat)
  }
  // Recessed gaskets against the insulated glass and paired sill drains.
  if (glassW > 0.16 && glassH > 0.08) {
    for (const side of [-1,1]) {
      for (const sign of [-1,1]) {
        col.addBox(0.005,glassH-0.028,0.006,cx+sign*(glassW/2-0.0165),cy,side*0.017,frameMat)
        col.addBox(glassW-0.028,0.005,0.006,cx,cy+sign*(glassH/2-0.0165),side*0.017,frameMat)
        col.addBox(0.032,0.006,0.005,cx+sign*glassW*0.38,op.sill+frame*0.4,side*(depth/2+0.002),metalMat)
      }
    }
  }
  const sill = Math.min(0.045, op.sill)
  if (sill > 0) col.addBox(w + 0.14, sill, thickness + 0.16, cx, op.sill - sill/2, 0, trimMat)
  col.addBox(w + 0.08, 0.05, thickness + 0.06, cx, op.sill + h + 0.025, 0, trimMat)
  if (op.sill < 0.6 && wallHeight > 2) {
    col.addBox(w, 0.04, 0.03, cx, wallHeight - 0.04, thickness / 2 + 0.015, trimMat)
  }
}

interface HingeFrame {
  x: number
  direction: 1 | -1
  angle: number
}

function hingeFrameFor(op: SortedOpening, cx: number, leafW: number): HingeFrame {
  const left = (op.hinge ?? 'left') === 'left'
  const direction = left ? 1 : -1
  const open = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(op.openAngle ?? 0, -135, 135))
  return {
    x: left ? cx - leafW / 2 : cx + leafW / 2,
    direction,
    angle: open * direction,
  }
}

function addHingedBox(
  col: GeometryCollector,
  frame: HingeFrame,
  w: number,
  h: number,
  d: number,
  distance: number,
  y: number,
  z: number,
  material: THREE.Material,
) {
  const localX = distance * frame.direction
  const cos = Math.cos(frame.angle)
  const sin = Math.sin(frame.angle)
  col.addBox(
    w,
    h,
    d,
    frame.x + localX * cos + z * sin,
    y,
    -localX * sin + z * cos,
    material,
    frame.angle,
  )
}

function addLeafBox(
  col: GeometryCollector,
  frame: HingeFrame,
  leafW: number,
  w: number,
  h: number,
  d: number,
  y: number,
  z: number,
  material: THREE.Material,
) {
  addHingedBox(col, frame, w, h, d, leafW / 2, y, z, material)
}

function addSingleDoorLeaf(col: GeometryCollector, frame: HingeFrame, leafW: number, leafH: number) {
  // Stiles flank three rails. Set the centre panels back from both faces.
  const stile = Math.min(0.112, leafW*0.22)
  const inner = leafW - 2*stile
  const bottom = Math.min(0.034,leafH*0.05), top = leafH + Math.min(0.026,leafH*0.05)
  const mid = 0.455*leafH, rail = Math.min(0.12,0.11*leafH)
  for (const x of [stile/2, leafW-stile/2]) {
    addHingedBox(col, frame, stile, top-bottom, 0.044, x, (top+bottom)/2, 0, doorWood)
  }
  for (const [y,h] of [[bottom+rail*0.75,rail*1.5],[mid,rail],[top-rail/2,rail]]) {
    addLeafBox(col,frame,leafW,inner,h,0.044,y,0,doorWood)
  }
  for (const [low,high] of [[bottom+1.5*rail,mid-rail/2],[mid+rail/2,top-rail]]) {
    const h = high-low, y = (low+high)/2
    addLeafBox(col,frame,leafW,inner,h,0.018,y,0,doorWood)
    const bead = Math.min(0.016,h/5,inner/5)
    for (const side of [-1,1]) {
      for (const sign of [-1,1]) {
        addHingedBox(col,frame,bead,h,0.012,leafW/2+sign*(inner-bead)/2,y,side*0.015,doorWood)
        addLeafBox(col,frame,leafW,inner-2*bead,bead,0.012,y+sign*(h-bead)/2,side*0.015,doorWood)
      }
    }
  }
  const point = (x:number,y:number,z:number) => new THREE.Vector3(x*frame.direction,y,z)
    .applyAxisAngle(new THREE.Vector3(0,1,0),frame.angle).add(new THREE.Vector3(frame.x,0,0))
  const y = Math.min(1.02,leafH*0.53), lock = leafW-stile*0.58
  for (const side of [-1,1]) {
    const at = (z:number, x = lock) => point(x,y,z*side)
    col.addCylinder(at(0.021),at(0.03),Math.min(0.027,stile*0.44),metalMat,32)
    col.addCylinder(at(0.03),at(0.078),0.0095,doorMetal)
    col.addCylinder(at(0.075,lock+0.009),at(0.075,lock-Math.min(0.117,lock*0.75)),0.01,metalMat)
    if (leafH > 0.5) col.addCylinder(point(lock,y-0.078,side*0.021),point(lock,y-0.078,side*0.028),0.016,doorMetal)
  }
  for (const t of [0.1,0.51,0.9]) {
    const half = Math.min(0.047,leafH*0.06)
    col.addCylinder(point(0,t*leafH-half,0),point(0,t*leafH+half,0),0.009,metalMat)
  }
}

function addGlassDoorLeaf(col: GeometryCollector, frame: HingeFrame, leafW: number, leafH: number) {
  const stile = 0.045
  addLeafBox(col, frame, leafW, leafW, leafH, 0.03, leafH / 2, 0.006, glassMat)
  for (const distance of [stile / 2, leafW - stile / 2, leafW / 2]) {
    addHingedBox(col, frame, stile, leafH, 0.06, distance, leafH / 2, 0.028, doorMetal)
  }
  addLeafBox(col, frame, leafW, leafW, 0.045, 0.06, leafH - 0.022, 0.028, doorMetal)
  addLeafBox(col, frame, leafW, leafW, 0.05, 0.06, 0.025, 0.028, doorMetal)
  addHingedBox(col, frame, 0.035, 0.09, 0.035, leafW - 0.14, 1.02, 0.08, metalMat)
  addLeafBox(col, frame, leafW, leafW, 0.055, 0.06, leafH + 0.01, 0, metalMat)
  addLeafBox(col, frame, leafW, leafW + 0.06, 0.028, 0.16, 0.014, 0, doorMetal)
}

function addDoubleDoorLeaves(
  col: GeometryCollector,
  op: SortedOpening,
  cx: number,
  leafW: number,
  leafH: number,
) {
  const half = leafW / 2 - 0.002
  for (const hinge of ['left','right'] as const) addSingleDoorLeaf(col, hingeFrameFor({ ...op, hinge }, cx, leafW), half, leafH)
}

function addSlidingPanel(
  col: GeometryCollector,
  x: number,
  z: number,
  w: number,
  h: number,
  handle: number,
) {
  const stile = 0.045
  col.addBox(w, h, 0.03, x, h / 2, z, glassMat)
  col.addBox(stile, h, 0.06, x - w / 2 + stile / 2, h / 2, z + 0.014, doorMetal)
  col.addBox(stile, h, 0.06, x + w / 2 - stile / 2, h / 2, z + 0.014, doorMetal)
  col.addBox(w, 0.045, 0.06, x, h - 0.022, z + 0.014, doorMetal)
  col.addBox(w, 0.05, 0.06, x, 0.025, z + 0.014, doorMetal)
  if (handle) col.addBox(0.035, 0.22, 0.04, x + handle * (w / 2 - 0.09), Math.min(1.05, h / 2), z + 0.05, metalMat)
}

function addSlidingDoorLeaves(
  col: GeometryCollector,
  cx: number,
  leafW: number,
  leafH: number,
  thickness: number,
  openAngle: number,
) {
  // Open by stacking one sash in front of the other within the jambs.
  const side = openAngle < 0 ? 1 : -1
  const panelW = leafW / 2 + 0.016
  const travel = (Math.abs(openAngle) / 135) * (leafW - panelW - 0.065)
  const offset = side * (leafW - panelW) / 2
  const track = Math.min(0.038, thickness / 4)
  addSlidingPanel(col, cx - offset, -track - 0.014, panelW, leafH, 0)
  addSlidingPanel(col, cx + offset - side * travel, track - 0.014, panelW, leafH, side)
  for (const z of [-track, track]) {
    col.addBox(leafW + 0.02, 0.03, 0.055, cx, leafH + 0.015, z, doorMetal)
    col.addBox(leafW + 0.02, 0.012, 0.018, cx, 0.034, z, doorMetal)
  }
}

function addGarageLeaf(col: GeometryCollector, cx: number, leafW: number, leafH: number) {
  col.addBox(leafW, leafH, 0.055, cx, leafH / 2, 0, garageMat)
  for (let i = 1; i <= 4; i++) {
    col.addBox(leafW - 0.1, 0.035, 0.012, cx, (leafH * i) / 5, 0.033, doorDark)
  }
  col.addBox(leafW - 0.08, 0.06, 0.07, cx, leafH - 0.04, 0.02, metalMat)
}

function addDoorDetail(col: GeometryCollector, op: SortedOpening, thickness: number) {
  const w = op.width
  const h = op.height
  const cx = (op.left + op.right) / 2
  const frame = Math.min(0.06,w/6,h/6)
  const depth = thickness + 0.03
  for (const sign of [-1, 1]) col.addBox(frame, h - frame, depth, cx + sign * (w - frame) / 2, (h - frame) / 2, 0, frameMat)
  col.addBox(w, frame, depth, cx, h - frame / 2, 0, frameMat)

  const leafW = Math.max(0.04, w - frame * 2 - 0.006)
  const leafH = Math.max(0.2, h - frame - 0.03)
  const openAngle = THREE.MathUtils.clamp(op.openAngle ?? 0, -135, 135)

  if (op.style === 'garage') {
    addGarageLeaf(col, cx, leafW, leafH)
  } else if (op.style === 'sliding') {
    addSlidingDoorLeaves(col, cx, leafW, leafH, thickness, openAngle)
  } else if (op.style === 'double') {
    addDoubleDoorLeaves(col, op, cx, leafW, leafH)
  } else if (op.style === 'glass') {
    addGlassDoorLeaf(col, hingeFrameFor(op, cx, leafW), leafW, leafH)
  } else {
    addSingleDoorLeaf(col, hingeFrameFor(op, cx, leafW), leafW, leafH)
  }
  col.addBox(w + 0.1, 0.028, thickness + 0.1, cx, 0.014, 0, trimMat)
}

// Triangulate each continuous wall face once. A window forms a closed hole
// and an opening at floor level is a notch in the outer boundary. Only the
// perimeter gets returns, so there are no internal faces or false snap edges.
function wallBody(length: number, height: number, thickness: number, ends: WallEnds, cuts: SortedOpening[]) {
  const point = (x: number, y: number) => new THREE.Vector2(x, y)
  const outline = [point(0, 0)]
  const holes: THREE.Vector2[][] = []
  for (const { left, right, sill, height: rise } of cuts) {
    const top = sill + rise
    const jambs = [point(left, sill), point(left, top), point(right, top), point(right, sill)]
    if (sill > 0) holes.push(jambs)
    else outline.push(...jambs)
  }
  outline.push(point(length, 0), point(length, height), point(0, height))
  const triangles = THREE.ShapeUtils.triangulateShape(outline, holes)
  const loops = [outline, ...holes]
  const points = loops.flat()
  const vertices: number[] = []
  const head = cuts[0]?.left ?? length
  const tail = cuts.at(-1)?.right ?? 0
  const vertex = ({ x, y }: THREE.Vector2, front: boolean) => {
    if (x === 0) x = Math.min(ends[front ? 1 : 0], head - 0.0001)
    else if (x === length) x = Math.max(length + ends[front ? 3 : 2], tail + 0.0001)
    vertices.push(x, y, (front ? 0.5 : -0.5) * thickness)
  }
  for (const [a, b, c] of triangles) {
    vertex(points[a], true)
    vertex(points[b], true)
    vertex(points[c], true)
    vertex(points[a], false)
    vertex(points[c], false)
    vertex(points[b], false)
  }
  for (const loop of loops) {
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i], b = loop[(i+1) % loop.length]
      vertex(a, false)
      vertex(b, false)
      vertex(b, true)
      vertex(a, false)
      vertex(b, true)
      vertex(a, true)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geometry.computeVertexNormals()
  return geometry
}

export function buildWall(wall: WallEntity, openings: OpeningEntity[], elevation: number, ends: WallEnds = squareEnds): THREE.Group {
  const length = dist2(wall.a, wall.b)
  const dx = (wall.b[0] - wall.a[0]) / (length || 1)
  const dz = (wall.b[1] - wall.a[1]) / (length || 1)
  const col = new GeometryCollector()
  const wallMat = getSurfaceMaterial('matte', wall.color)
  const t = wall.thickness
  const h = wall.height

  const sorted: SortedOpening[] = openings
    .map((op) => {
      const w = Math.min(op.width, Math.max(0.25, length - 0.16))
      const center = Math.min(length - w / 2 - 0.08, Math.max(w / 2 + 0.08, op.offset))
      return { ...op, left: center - w / 2, right: center + w / 2, width: w }
    })
    .filter((op) => op.right - op.left > 0.1)
    .sort((a, b) => a.left - b.left)

  const cuts: SortedOpening[] = []
  let cursor = 0
  let skirting = Math.max(ends[0], ends[1])
  for (const op of sorted) {
    const left = Math.max(cursor, op.left)
    const right = Math.min(length, op.right)
    const openingW = right - left
    if (openingW > 0.05 && op.sill >= 0 && op.sill < h - 0.03 && op.height > 0) {
      const detail = { ...op, left, right, width: openingW, height: Math.min(op.height, h - op.sill - 0.03) }
      cuts.push(detail)
      if (op.sill < 0.173) {
        addBaseboard(col, skirting, left, t)
        skirting = right
      }
      if (op.type === 'window') addWindowDetail(col, detail, t, h)
      else if (op.sill > 0) {
        const raised = new GeometryCollector()
        addDoorDetail(raised, detail, t)
        for (const mesh of raised.build().children) {
          if (mesh instanceof THREE.Mesh) col.add(mesh.geometry.translate(0, op.sill, 0), mesh.material)
        }
      } else addDoorDetail(col, detail, t)
    }
    cursor = Math.max(cursor, right)
  }
  addBaseboard(col, skirting, length + Math.min(ends[2], ends[3]), t)
  col.add(wallBody(length, h, t, ends, cuts), wallMat)

  const group = col.build({ name: 'wall' })
  group.position.set(wall.a[0], elevation, wall.a[1])
  group.rotation.y = -Math.atan2(dz, dx)
  group.userData.entityId = wall.id
  group.userData.wallLength = length
  return group
}
