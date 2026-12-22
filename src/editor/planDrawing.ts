import type { Vector3 } from 'three'
import type { EditorState } from './store'
import type { CameraRig } from './cameraRig'
import { windowPaneCount, type Entity, type ObjectEntity, type OpeningEntity, type Vec2, type WallEntity } from './types'
import { wallJoints, type WallEnds } from './wallJoints'
import { planCorners } from './planSize'
import { objectScale } from './objectSize'
import { getModel } from '../models/registry'
import { levelRooms } from './builders/rooms'
import { dist2, pointInPolygon, polygonCentroid } from './geom'
import { formatLength, type DimensionField, type DimensionTarget } from './precision'

/** Return the exact plan-space outline used to mark a selected entity. */
export function planSelectionOutline(doc: EditorState['doc'], entity: Entity): Vec2[] | null {
  if (entity.kind === 'object' || entity.kind === 'slab') return planCorners(doc, entity)
  if (entity.kind === 'building') {
    const c = Math.cos(entity.rot), s = Math.sin(entity.rot)
    const w = entity.width / 2, d = entity.depth / 2
    return [[-w,-d],[w,-d],[w,d],[-w,d]].map(([x,z]) => [entity.x + x*c + z*s, entity.z - x*s + z*c])
  }
  if (entity.kind === 'path') return entity.points.length > 1 ? entity.points : null
  return null
}

interface DrawingPreview {
  clean: boolean
  start?: Vec2
  end?: Vec2
  rectangle?: { start: Vec2; current: Vec2 } | null
  measurement?: { start: Vec2; current: Vec2 } | null
  opening?: { wallId: string; offset: number; width: number; valid: boolean } | null
  stairReference?: { entity: ObjectEntity; referenceDirection: [Vec2, Vec2]; upDirection?: [Vec2, Vec2]; snapped: boolean; disabled: boolean }
  snap?: Vec2
  invalid: boolean
}

const highlight = '#fff'
const ink = '#e0e0e0'
const muted = '#bebebe'
const red = '#ff8585'

// Orthographic screen coordinates in CSS pixels, independent of WebGL's quality setting.
export class PlanDrawing {
  readonly canvas = document.createElement('canvas')
  private previous?: EditorState['doc']
  private key = ''
  private joints = new Map<string, WallEnds>()
  private walls: WallEntity[] = []
  private openings = new Map<string, OpeningEntity[]>()
  private rooms: ReturnType<typeof levelRooms> = []

  constructor() {
    this.canvas.className = 'plan-drawing'
    this.canvas.setAttribute('aria-hidden', 'true')
    this.canvas.hidden = true
  }

  drawSpatial(rig: CameraRig, measure: {start: Vector3; current: Vector3}, unit: EditorState['settings']['lengthUnit']) {
    const canvas = this.canvas
    const w = rig.dom.clientWidth, h = rig.dom.clientHeight
    const ratio = Math.min(window.devicePixelRatio || 1, 3)
    const camera = rig.activeCamera
    const a = measure.start.clone().project(camera), b = measure.current.clone().project(camera)
    const key = [w,h,ratio,a.x,a.y,a.z,b.x,b.y,b.z,measure.start.distanceTo(measure.current),unit].join('/')
    if (this.key === key && !canvas.hidden) return
    this.key = key
    canvas.hidden = false
    if (canvas.width !== Math.round(w * ratio)) canvas.width = Math.round(w * ratio)
    if (canvas.height !== Math.round(h * ratio)) canvas.height = Math.round(h * ratio)
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, w, h)
    if (Math.max(Math.abs(a.z), Math.abs(b.z)) > 1) return
    const x = w * (1 + a.x) / 2, y = h * (1 - a.y) / 2
    const dx = (b.x - a.x) * w / 2, dy = (a.y - b.y) * h / 2
    const length = Math.hypot(dx, dy)
    ctx.save()
    ctx.translate(x,y)
    ctx.rotate(Math.atan2(dy, dx))
    ctx.beginPath()
    ctx.moveTo(0,0)
    ctx.lineTo(length,0)
    for (const p of [0, length]) {
      ctx.moveTo(p - 4, 6)
      ctx.lineTo(p + 4, -6)
    }
    ctx.strokeStyle = '#ffffffde'
    ctx.lineWidth = 4
    ctx.stroke()
    ctx.strokeStyle = '#1b1b1b'
    ctx.lineWidth = 2
    ctx.stroke()
    if (length > 2) {
      ctx.translate(length / 2, dx < 0 ? 22 : -22)
      if (dx < 0) ctx.rotate(Math.PI)
      const text = formatLength(measure.start.distanceTo(measure.current), unit)
      ctx.font = '600 13px "Segoe UI", "Microsoft YaHei", sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = '#202020'
      const width = ctx.measureText(text).width + 18
      ctx.fillRect(-width / 2, -11, width, 22)
      ctx.fillStyle = '#fff'
      ctx.fillText(text, 0, 0)
    }
    ctx.restore()
  }

  draw(state: EditorState, rig: CameraRig, preview: DrawingPreview) {
    const { doc, settings, tool } = state
    const selectedId = preview.clean ? null : state.selectedId
    const selectedIds = preview.clean ? [] : state.selectedIds
    const selectedSet = new Set(selectedIds)
    const canvas = this.canvas
    const w = rig.dom.clientWidth, h = rig.dom.clientHeight
    const ratio = Math.min(window.devicePixelRatio || 1, 3)
    const scale = 1 / rig.metresPerPixel
    const ox = w / 2 - rig.target.x * scale, oy = h / 2 - rig.target.z * scale
    const key = JSON.stringify([w, h, ratio, scale, ox, oy, selectedIds, tool, settings, preview])
    if (!canvas.hidden && this.previous === doc && key === this.key) return
    canvas.hidden = false
    this.key = key
    if (this.previous !== doc) {
      this.walls = []
      this.openings.clear()
      for (const e of Object.values(doc.entities)) {
        if (e.kind === 'wall' && e.levelId === doc.activeLevelId) this.walls.push(e)
        if (e.kind === 'opening') {
          const list = this.openings.get(e.wallId) ?? []
          list.push(e)
          this.openings.set(e.wallId, list)
        }
      }
      this.joints = wallJoints(this.walls)
      this.rooms = levelRooms(doc, doc.activeLevelId)
    }
    this.previous = doc
    if (canvas.width !== Math.round(w * ratio)) canvas.width = Math.round(w * ratio)
    if (canvas.height !== Math.round(h * ratio)) canvas.height = Math.round(h * ratio)
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const px = ([x, z]: Vec2): Vec2 => [ox + x * scale, oy + z * scale]
    const line = (x1: number, y1: number, x2: number, y2: number) => {
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      ctx.stroke()
    }
    const label = (text: string, x: number, y: number, color: string, background = '#202020f5') => {
      ctx.font = '600 12px "Segoe UI", "Microsoft YaHei", sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const width = ctx.measureText(text).width + 12
      ctx.fillStyle = background
      ctx.fillRect(x - width / 2, y - 9, width, 18)
      ctx.fillStyle = color
      ctx.fillText(text, x, y)
    }
    const snap = settings.gridStepMm / 1000
    const magnitude = 10 ** Math.max(0, Math.floor(Math.log10(16 / (scale * snap))))
    const step = snap * magnitude * ([1, 2, 5, 10].find((n) => n * magnitude * snap * scale >= 16) ?? 10)
    if (!preview.clean && settings.showGrid) {
      const spacing = step * scale
      for (const vertical of [true, false]) {
        const start = vertical ? ox : oy, end = vertical ? w : h
        for (let i = Math.ceil(-start / spacing); start + i * spacing <= end; i++) {
          const p = Math.round(start + i * spacing) + 0.5
          ctx.strokeStyle = !i ? '#ffffff36' : i % 5 === 0 ? '#ffffff1c' : '#ffffff0c'
          if (vertical) line(p, 0, p, h)
          else line(0, p, w, p)
        }
      }
    }
    const targets: DimensionTarget[] = []
    const dimension = (a: Vec2, b: Vec2, distance: number, color: string, field?: DimensionField) => {
      const [x, y] = px(a), [bx, by] = px(b)
      const length = dist2(a, b), size = length * scale
      if (size < 1) return
      const angle = Math.atan2(by - y, bx - x)
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(angle)
      ctx.strokeStyle = color
      ctx.lineWidth = 1
      line(-5, distance, size + 5, distance)
      for (const u of [0, size]) {
        line(u, 0, u, distance + Math.sign(distance) * 6)
        ctx.lineWidth = 2
        line(u - 3.5, distance + 3.5, u + 3.5, distance - 3.5)
        ctx.lineWidth = 1
      }
      ctx.translate(size / 2, distance)
      if (Math.abs(angle) > Math.PI / 2) ctx.rotate(Math.PI)
      const caption = formatLength(length, settings.lengthUnit)
      const isSize = field === 'sizeX' || field === 'sizeZ'
      const shift = size < 75 ? (isSize && Math.abs(angle) > Math.PI / 2 ? 18 : -18) : 0
      // Stagger short end labels so they clear the middle opening dimension.
      const dx = size < 75 && field === 'startGap' ? -(75 - size) / 2
        : size < 75 && field === 'endGap' ? (75 - size) / 2 : 0
      const offset = Math.abs(angle) > Math.PI / 2 ? -dx : dx
      label(caption, offset, shift, field ? '#181818' : color, field ? '#f5f5f5' : undefined)
      if (field && selectedId && tool === 'select') {
        // Use the exact label transform so diagonal, reversed and high-DPI labels stay clickable.
        const matrix = ctx.getTransform()
        const pos = matrix.transformPoint({ x: offset, y: shift })
        targets.push({ id: selectedId, field, metres: length, x: pos.x / ratio, y: pos.y / ratio,
          angle: Math.atan2(matrix.b, matrix.a), width: ctx.measureText(caption).width + 12 })
      }
      ctx.restore()
    }
    for (const wall of this.walls) {
      const [x, y] = px(wall.a), [bx, by] = px(wall.b)
      const length = dist2(wall.a, wall.b) * scale
      const thick = Math.max(wall.thickness * scale, 2)
      const selected = selectedSet.has(wall.id)
      const color = selected ? highlight : ink
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(Math.atan2(by - y, bx - x))
      ctx.fillStyle = color
      const [a,b,c,d] = this.joints.get(wall.id)!
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(a * scale, -thick / 2)
      ctx.lineTo(length + c * scale, -thick / 2)
      ctx.lineTo(length + d * scale, thick / 2)
      ctx.lineTo(b * scale, thick / 2)
      ctx.closePath()
      ctx.fill()
      ctx.clip()
      if (thick > 5) {
        const inner = thick / 2 - (selected ? 2.1 : 1.15)
        ctx.fillStyle = selected ? '#292929' : '#909090'
        const start = Math.min(a,b) * scale, end = length + Math.max(c,d) * scale
        ctx.fillRect(start, -inner, end - start, inner * 2)
        if (thick >= 8 || selected) {
          ctx.strokeStyle = selected ? '#ffffff' : '#434343'
          ctx.lineWidth = 0.85
          // The diagonal strokes have constant local x+y. Clip that range to
          // the viewport too, including when a wall extends far off screen.
          const m = ctx.getTransform().inverse()
          const mid = m.transformPoint({x: w*ratio/2, y: h*ratio/2})
          const reach = Math.hypot(w,h) * Math.SQRT1_2
          const left = Math.max(start - inner, mid.x + mid.y - reach)
          const right = Math.min(end + inner, mid.x + mid.y + reach)
          ctx.beginPath()
          for (let u = Math.ceil(left/6)*6; u <= right; u += 6) {
            ctx.moveTo(u - inner, inner)
            ctx.lineTo(u + inner, -inner)
          }
          ctx.stroke()
        }
      }
      ctx.restore()
      for (const op of this.openings.get(wall.id) ?? []) {
        const span = op.width * scale, left = op.offset * scale - span / 2
        ctx.fillStyle = selectedSet.has(op.id) ? '#666' : '#202020'
        ctx.strokeStyle = selectedSet.has(op.id) ? highlight : ink
        ctx.lineWidth = selectedSet.has(op.id) ? 2 : 1.25
        ctx.fillRect(left, -thick / 2 - 1, span, thick + 2)
        line(left, -thick / 2, left, thick / 2)
        line(left + span, -thick / 2, left + span, thick / 2)
        if (op.type === 'window' || op.style === 'sliding' || op.style === 'garage') {
          ctx.strokeRect(left, -thick / 2, span, thick)
          if (op.style === 'sliding') {
            line(left, -thick / 5, left + span * 0.52, -thick / 5)
            line(left + span * 0.48, thick / 5, left + span, thick / 5)
          } else if (op.style === 'garage') {
            const rail = Math.min(span/8, Math.max(2, thick*0.32))
            ctx.strokeRect(left,-thick/2,rail,thick)
            ctx.strokeRect(left+span-rail,-thick/2,rail,thick)
            ctx.save()
            if (op.openAngle) ctx.setLineDash([5,3])
            line(left+rail,0,left+span-rail,0)
            ctx.restore()
          } else {
            line(left, 0, left + span, 0)
            if (op.type === 'window') {
              const panes = windowPaneCount(op.style)
              for (let i = 1; i < panes; i++) line(left + span * i / panes, -thick / 2, left + span * i / panes, thick / 2)
            }
          }
        } else {
          const double = op.style === 'double'
          for (const right of double ? [false, true] : [op.hinge === 'right']) {
            const r = double ? span / 2 : span
            const pivot = right ? left + span : left
            const side = (op.openAngle ?? 0) < 0 ? 1 : -1
            ctx.save()
            ctx.lineWidth = selectedSet.has(op.id) ? 2.5 : 1.65
            line(pivot, 0, pivot, side * r)
            ctx.lineWidth = selectedSet.has(op.id) ? 1.4 : 0.8
            ctx.beginPath()
            ctx.arc(pivot, 0, r, right ? Math.PI : 0, side * Math.PI / 2, right ? side > 0 : side < 0)
            ctx.stroke()
            ctx.restore()
          }
        }
      }
      if (preview.opening?.wallId === wall.id) {
        const op = preview.opening
        ctx.fillStyle = op.valid ? highlight : red
        ctx.fillRect((op.offset - op.width / 2) * scale, -thick / 2, op.width * scale, thick)
      }
      ctx.restore()
      if (selected) {
        for (const point of [wall.a, wall.b]) {
          const [cx, cy] = px(point)
          ctx.fillStyle = '#202020'
          ctx.strokeStyle = highlight
          ctx.lineWidth = 2
          ctx.fillRect(cx - 4, cy - 4, 8, 8)
          ctx.strokeRect(cx - 4, cy - 4, 8, 8)
          if (length > 70) label(point === wall.a ? 'A' : 'B', cx + (point === wall.a ? -15 : 15), cy - 11, highlight)
        }
      }
    }
    const selected = selectedId ? doc.entities[selectedId] : undefined
    const corners = (selected?.kind === 'object' || selected?.kind === 'slab') && selected.levelId === doc.activeLevelId
      ? planCorners(doc, selected.kind === 'slab' ? {...selected,outline:undefined} : selected) : null
    for (const id of selectedSet) {
      const entity = doc.entities[id]
      if (!entity || entity.kind === 'opening' || entity.levelId !== doc.activeLevelId) continue
      if (entity.kind === 'path') {
        const points = planSelectionOutline(doc, entity)
        if (!points || points.length < 2) continue
        ctx.save()
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.setLineDash([])
        const halfWidth = Math.max(entity.width * scale / 2, 3)
        ctx.beginPath()
        points.forEach((point, index) => {
          const [x, y] = px(point)
          if (index) ctx.lineTo(x, y)
          else ctx.moveTo(x, y)
        })
        if (entity.closed) ctx.closePath()
        ctx.strokeStyle = '#161616'
        ctx.lineWidth = halfWidth * 2 + 5
        ctx.stroke()
        ctx.strokeStyle = '#fff'
        ctx.lineWidth = Math.max(2.5, halfWidth * 2)
        ctx.stroke()
        for (const point of points) {
          const [x, y] = px(point)
          ctx.fillStyle = '#202020'
          ctx.strokeStyle = '#fff'
          ctx.lineWidth = 1.5
          ctx.beginPath()
          ctx.arc(x, y, 4.5, 0, 2 * Math.PI)
          ctx.fill()
          ctx.stroke()
        }
        ctx.restore()
        continue
      }
      const outline = planSelectionOutline(doc, entity)
      if (!outline || outline.length < 3) continue
      ctx.save()
      ctx.beginPath()
      outline.forEach((p,i) => i ? ctx.lineTo(...px(p)) : ctx.moveTo(...px(p)))
      ctx.closePath()
      ctx.lineWidth = 4
      ctx.strokeStyle = '#161616'
      ctx.stroke()
      ctx.lineWidth = 2
      ctx.strokeStyle = '#fff'
      ctx.stroke()
      if (selectedIds.length === 1 && id === selectedId) {
        for (const p of outline) {
          const [x,y] = px(p)
          ctx.fillStyle = '#fff'
          ctx.fillRect(x-3, y-3, 6, 6)
          ctx.strokeStyle = '#202020'
          ctx.lineWidth = 1
          ctx.strokeRect(x-3, y-3, 6, 6)
        }
      }
      ctx.restore()
    }
    const drawStairArrow = (from: Vec2, to: Vec2, color: string, caption: string, offset = 0) => {
      const [rawX, rawY] = px(from), [rawTx, rawTy] = px(to)
      const screenLength = Math.hypot(rawTx - rawX, rawTy - rawY) || 1
      const ox = -(rawTy - rawY) / screenLength * offset
      const oy = (rawTx - rawX) / screenLength * offset
      const x = rawX + ox, y = rawY + oy, tx = rawTx + ox, ty = rawTy + oy
      const angle = Math.atan2(ty - y, tx - x)
      ctx.save()
      ctx.strokeStyle = color
      ctx.fillStyle = color
      ctx.lineWidth = 2
      ctx.setLineDash([])
      line(x, y, tx, ty)
      ctx.beginPath()
      ctx.moveTo(tx, ty)
      ctx.lineTo(tx - 8 * Math.cos(angle - Math.PI / 6), ty - 8 * Math.sin(angle - Math.PI / 6))
      ctx.lineTo(tx - 8 * Math.cos(angle + Math.PI / 6), ty - 8 * Math.sin(angle + Math.PI / 6))
      ctx.closePath()
      ctx.fill()
      label(caption, tx, ty - 13, color)
      ctx.restore()
    }
    for (const entity of Object.values(doc.entities)) {
      if (entity.kind !== 'object' || entity.levelId !== doc.activeLevelId) continue
      const model = getModel(entity.modelId)
      const start = model?.stairs?.walk[0]
      const next = start && model?.stairs?.walk.find(point => point[1] > start[1] + 1e-6)
      if (!model?.stairs || !start || !next) continue
      const [sx,,sz] = objectScale(entity)
      const c = Math.cos(entity.rot), s = Math.sin(entity.rot)
      const dx = (next[0] - start[0]) * sx, dz = (next[2] - start[2]) * sz
      const vx = dx * c + dz * s, vz = -dx * s + dz * c
      const length = Math.hypot(vx, vz) || 1
      const from: Vec2 = [entity.x + start[0] * sx * c + start[2] * sz * s,
        entity.z - start[0] * sx * s + start[2] * sz * c]
      const to: Vec2 = [from[0] + vx / length * 0.9, from[1] + vz / length * 0.9]
      drawStairArrow(from, to, selectedSet.has(entity.id) ? '#ffffff' : '#e4e4e4', '上行')
    }
    if (!preview.clean && preview.stairReference) {
      const { entity, referenceDirection, upDirection, snapped, disabled } = preview.stairReference
      const referenceCorners = planCorners(doc, entity)
      if (referenceCorners) {
        ctx.save()
        ctx.beginPath()
        referenceCorners.forEach((point, index) => index ? ctx.lineTo(...px(point)) : ctx.moveTo(...px(point)))
        ctx.closePath()
        ctx.strokeStyle = '#bdbdbd'
        ctx.lineWidth = 2
        ctx.setLineDash([7, 5])
        ctx.stroke()
        ctx.setLineDash([])
        label(snapped ? '下层楼梯参考 · 已吸附' : disabled ? '下层楼梯参考 · Shift 已暂停吸附'
          : '下层楼梯参考 · 靠近轮廓可吸附', ...px([entity.x, entity.z]), '#e5e5e5')
        ctx.restore()
      }
      drawStairArrow(referenceDirection[0], referenceDirection[1], '#bdbdbd', '下层上行', -4)
      if (upDirection) drawStairArrow(upDirection[0], upDirection[1], '#ffffff', '预览上行', 4)
    }
    if (!preview.clean && settings.showDimensions) {
      const visibleRooms = selected || preview.start || preview.rectangle ? [] : this.rooms
      for (const room of visibleRooms) {
        if (Math.min(room.rect.depth, room.rect.width) * scale < 95) continue
        const center = polygonCentroid(room.polygon)
        if (!pointInPolygon(...center, room.polygon)) continue
        const [x, y] = px(center)
        label(room.area.toFixed(2) + ' m²', x, y, ink)
      }
      if (selected?.kind === 'wall') {
        dimension(selected.a, selected.b, -30 - selected.thickness * scale / 2, highlight, 'length')
      } else if (selected?.kind === 'opening') {
        const host = doc.entities[selected.wallId]
        if (host?.kind === 'wall') {
          const at = (d: number): Vec2 => {
            const t = d / dist2(host.a, host.b)
            return [host.a[0] + (host.b[0] - host.a[0]) * t, host.a[1] + (host.b[1] - host.a[1]) * t]
          }
          const a = at(selected.offset - selected.width / 2), b = at(selected.offset + selected.width / 2)
          dimension(host.a, a, 32, highlight, 'startGap')
          dimension(a, b, 32, highlight, 'width')
          dimension(b, host.b, 32, highlight, 'endGap')
        }
      } else if (corners) {
        dimension(corners[0], corners[1], -34, highlight, 'sizeX')
        dimension(corners[1], corners[2], -34, highlight, 'sizeZ')
      } else if (!preview.measurement && !preview.start && !preview.rectangle && this.walls.length) {
        const corner: Vec2 = [Infinity, Infinity], far: Vec2 = [-Infinity, -Infinity]
        for (const wall of this.walls) {
          for (const p of [wall.a, wall.b]) {
            corner[0] = Math.min(corner[0], p[0])
            corner[1] = Math.min(corner[1], p[1])
            far[0] = Math.max(far[0], p[0])
            far[1] = Math.max(far[1], p[1])
          }
        }
        // Chain dimensions use wall axes meeting the outer boundary. Suppress
        // a chain if even one bay is too short to carry its text at this zoom.
        for (const axis of [0,1] as const) {
          const at = (t: number): Vec2 => axis === 0 ? [t, corner[1]] : [corner[0], t]
          const side = axis === 0 ? -1 : 1
          const points = new Set([corner[axis], far[axis]])
          const cross = 1 - axis
          for (const {a,b} of this.walls) {
            if (Math.abs(a[axis]-b[axis]) > 1e-6) continue
            if (Math.abs(Math.min(a[cross], b[cross]) - corner[cross]) < 1e-5) points.add(a[axis])
          }
          const bays = [...points].sort((a,b) => a-b)
          const chain = bays.length > 2 && bays.every((t,i) => !i || (t-bays[i-1])*scale > 80)
          if (chain) for (let i=1; i<bays.length; i++) dimension(at(bays[i-1]), at(bays[i]), side*24, muted)
          dimension(corner, at(far[axis]), side * (chain ? 51 : 34), ink)
        }
      }
      const tone = preview.invalid ? red : highlight
      if (preview.start && preview.end) dimension(preview.start, preview.end, -28, tone)
      if (preview.rectangle) {
        const { start: a, current: b } = preview.rectangle
        dimension(a, [b[0], a[1]], -30, tone)
        dimension([b[0], a[1]], b, -30, tone)
      }
    }
    if (preview.measurement) {
      const { start, current } = preview.measurement
      const [x, y] = px(start), [bx, by] = px(current)
      ctx.save()
      ctx.lineWidth = 1.5
      ctx.strokeStyle = highlight
      ctx.setLineDash([6, 3])
      line(x, y, bx, by)
      ctx.restore()
      for (const [cx, cy] of [[x, y], [bx, by]]) {
        ctx.fillStyle = highlight
        ctx.beginPath()
        ctx.arc(cx, cy, 3.5, 0, 2 * Math.PI)
        ctx.fill()
      }
      dimension(start, current, -26, highlight)
    }
    if (preview.snap) {
      const [x, y] = px(preview.snap)
      ctx.strokeStyle = preview.invalid ? red : highlight
      ctx.lineWidth = 2
      ctx.strokeRect(x - 5, y - 5, 10, 10)
    }
    if (preview.clean) return
    const power = 10 ** Math.floor(Math.log10(120 / scale))
    const bar = ([5, 2, 1].find((n) => n * power * scale <= 120) ?? 1) * power
    ctx.strokeStyle = ink
    ctx.lineWidth = 2
    const left = 22, right = left + bar * scale
    line(left, h - 19, right, h - 19)
    for (const x of [left, right]) line(x, h - 24, x, h - 17)
    label(formatLength(bar, settings.lengthUnit), (left + right) / 2, h - 36, ink)
    return targets
  }
}
