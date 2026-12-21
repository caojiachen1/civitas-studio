import * as THREE from 'three'
import type { SlabEntity, SlabHole, SlabStyle } from '../types'
import { obbOverlap } from '../geom'
import { polygonContains } from '../slabOutline'
import { SLAB_STYLES } from '../types'

const bodyMaterials = new Map<SlabStyle, THREE.MeshStandardMaterial>()
const topMaterials = new Map<SlabStyle, THREE.MeshStandardMaterial>()

function seededRandom(seed: number) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

function makeTexture(style: SlabStyle): THREE.CanvasTexture {
  const size = 1024
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const rand = seededRandom(style === 'wood' ? 11 : style === 'oak' ? 23 : style === 'tile' ? 31 : style === 'stone' ? 47 : style === 'deck' ? 59 : 71)
  if (style === 'wood' || style === 'oak' || style === 'deck') {
    const base = style === 'wood' ? '#c3a077' : style === 'oak' ? '#a07850' : '#8f7355'
    ctx.fillStyle = base
    ctx.fillRect(0, 0, size, size)
    const plank = style === 'deck' ? 128 : 84
    for (let x = 0; x < size; x += plank) {
      const shade = (rand() - 0.5) * 22
      ctx.fillStyle = `rgba(${shade > 0 ? 255 : 40},${shade > 0 ? 240 : 30},${shade > 0 ? 220 : 20},${Math.abs(shade) / 160})`
      ctx.fillRect(x, 0, plank, size)
      ctx.fillStyle = 'rgba(52,36,24,0.28)'
      ctx.fillRect(x, 0, 4, size)
      if (style === 'deck') ctx.fillRect(x + plank - 6, 0, 6, size)
      for (let i = 0; i < 22; i++) {
        ctx.strokeStyle = `rgba(72,46,28,${0.04 + rand() * 0.07})`
        ctx.lineWidth = 0.8 + rand()
        ctx.beginPath()
        const gx = x + 4 + rand() * (plank - 8)
        ctx.moveTo(gx, 0)
        ctx.bezierCurveTo(gx + rand() * 8 - 4, size * 0.33, gx + rand() * 8 - 4, size * 0.66, gx + rand() * 4, size)
        ctx.stroke()
      }
      for (let y = 0; y < size; y += 256 + Math.floor(rand() * 180)) {
        ctx.fillStyle = 'rgba(50,34,22,0.25)'
        ctx.fillRect(x, y, plank, 4)
      }
    }
  } else if (style === 'tile') {
    ctx.fillStyle = '#d8d4ca'
    ctx.fillRect(0, 0, size, size)
    const tile = 256
    for (let y = 0; y < size; y += tile) {
      for (let x = 0; x < size; x += tile) {
        const v = Math.floor(rand() * 12)
        ctx.fillStyle = `rgb(${210 + v},${205 + v},${195 + v})`
        ctx.fillRect(x + 5, y + 5, tile - 10, tile - 10)
      }
    }
    ctx.strokeStyle = 'rgba(140,134,122,0.55)'
    ctx.lineWidth = 8
    for (let i = 0; i <= size; i += tile) {
      ctx.beginPath()
      ctx.moveTo(i, 0)
      ctx.lineTo(i, size)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(0, i)
      ctx.lineTo(size, i)
      ctx.stroke()
    }
  } else if (style === 'slate') {
    // Four 900 mm tiles per axis. Leave a 3.5 mm joint and darken the bevel.
    ctx.fillStyle = '#212023'
    ctx.fillRect(0, 0, size, size)
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const shade = 78 + Math.round(rand() * 9)
      ctx.fillStyle = `rgb(${shade + 3},${shade + 1},${shade})`
      ctx.fillRect(i * 256 + 1, j * 256 + 1, 255, 255)
      ctx.strokeStyle = 'rgba(15,14,13,0.79)'
      ctx.lineWidth = 1
      ctx.strokeRect(i * 256 + 1.5, j * 256 + 1.5, 254, 254)
    }
    for (let i = 0; i < 42000; i++) {
      ctx.fillStyle = rand() < 0.5 ? 'rgba(222,220,214,0.048)' : 'rgba(0,0,0,0.072)'
      ctx.fillRect(rand() * size, rand() * size, 1 + rand() * 15, 0.6 + rand() * 1.4)
    }
  } else if (style === 'stone') {
    ctx.fillStyle = '#9f9b8e'
    ctx.fillRect(0, 0, size, size)
    const rows = 5
    for (let row = 0; row < rows; row++) {
      let x = 0
      const h = size / rows
      while (x < size) {
        const w = 160 + rand() * 200
        const v = Math.floor(rand() * 24) - 12
        ctx.fillStyle = `rgb(${160 + v},${155 + v},${145 + v})`
        ctx.fillRect(x + 5, row * h + 5, Math.min(w, size - x) - 10, h - 10)
        x += w
      }
    }
  } else {
    ctx.fillStyle = '#b8b5ac'
    ctx.fillRect(0, 0, size, size)
    for (let i = 0; i < 88000; i++) {
      const v = Math.floor(rand() * 40) - 20
      ctx.fillStyle = `rgba(${128 + v},${128 + v},${124 + v},0.22)`
      ctx.fillRect(rand() * size, rand() * size, 1 + rand() * 3, 1 + rand() * 3)
    }
    ctx.strokeStyle = 'rgba(105,104,98,0.3)'
    ctx.lineWidth = 2
    for (let i = 0; i < 9; i++) {
      ctx.beginPath()
      ctx.moveTo(rand() * size, rand() * size)
      ctx.lineTo(rand() * size, rand() * size)
      ctx.stroke()
    }
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 16
  return texture
}

function getTopMaterial(style: SlabStyle): THREE.MeshStandardMaterial {
  const existing = topMaterials.get(style)
  if (existing) return existing
  const def = SLAB_STYLES.find((s) => s.id === style) ?? SLAB_STYLES[0]
  const mat = new THREE.MeshStandardMaterial({
    map: typeof document === 'undefined' ? null : makeTexture(style),
    color: typeof document === 'undefined' ? def.color : '#ffffff',
    roughness: def.roughness,
    metalness: 0,
  })
  topMaterials.set(style, mat)
  return mat
}

function topPlane(w: number, d: number, tile: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(w, d, 1, 1)
  geo.rotateX(-Math.PI / 2)
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (uv.getX(i) * w) / tile, (uv.getY(i) * d) / tile)
  }
  uv.needsUpdate = true
  return geo
}

interface LocalHole {
  cx: number
  cz: number
  w: number
  d: number
  rot: number
}

function localHole(entity: Pick<SlabEntity, 'x' | 'z' | 'rot'>, hole: { x: number; z: number; w: number; d: number; rot?: number }): LocalHole {
  const dx = hole.x - entity.x
  const dz = hole.z - entity.z
  const c = Math.cos(entity.rot)
  const s = Math.sin(entity.rot)
  return {
    cx: c * dx - s * dz,
    cz: s * dx + c * dz,
    w: Math.abs(hole.w),
    d: Math.abs(hole.d),
    rot: (hole.rot ?? 0) - entity.rot,
  }
}

function holeCorners(hole: LocalHole): THREE.Vector2[] {
  const c = Math.cos(hole.rot)
  const s = Math.sin(hole.rot)
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as [number, number][]).map(([sx, sz]) => {
    const lx = (sx * hole.w) / 2
    const lz = (sz * hole.d) / 2
    const x = hole.cx + c * lx + s * lz
    const z = hole.cz - s * lx + c * lz
    return new THREE.Vector2(x, -z)
  })
}

function isInsideSlab(hole: LocalHole, entity: SlabEntity): boolean {
  if (entity.outline) {
    return polygonContains(entity, {x: entity.x + hole.cx*Math.cos(entity.rot)+hole.cz*Math.sin(entity.rot), z:entity.z-hole.cx*Math.sin(entity.rot)+hole.cz*Math.cos(entity.rot), w:hole.w+.002,d:hole.d+.002,rot:entity.rot+hole.rot})
  }
  const halfW = entity.w / 2
  const halfD = entity.d / 2
  return holeCorners(hole).every(
    (point) => Math.abs(point.x) <= halfW - 0.001 && Math.abs(point.y) <= halfD - 0.001,
  )
}

export function slabHoleFits(
  entity: SlabEntity,
  hole: { x: number; z: number; w: number; d: number; rot?: number },
): boolean {
  return hole.w > 0.05 && hole.d > 0.05 && isInsideSlab(localHole(entity, hole), entity)
}

// Holes are serialized in world coordinates. Preserve their local placement on rigid moves.
export function moveSlabHoles(from: SlabEntity, to: Pick<SlabEntity, 'x' | 'z' | 'rot'>) {
  if (!from.holes?.length || (from.x === to.x && from.z === to.z && from.rot === to.rot)) return from.holes
  const angle = to.rot - from.rot
  const c = Math.cos(angle), s = Math.sin(angle)
  return from.holes.map((hole) => {
    const dx = hole.x - from.x, dz = hole.z - from.z
    return { ...hole, x: to.x + dx * c + dz * s, z: to.z - dx * s + dz * c, rot: hole.rot + angle }
  })
}

export function holeContains(outer: SlabHole, inner: SlabHole) {
  const local = localHole(outer, inner)
  return holeCorners(local).every(({ x, y }) => Math.abs(x) <= outer.w / 2 + 1e-8 && Math.abs(y) <= outer.d / 2 + 1e-8)
}

export function checkSlabHoles(slab: SlabEntity): string | null {
  const bounds = (hole: SlabHole) => ({ ...hole, hw: hole.w / 2, hd: hole.d / 2 })
  const holes = slab.holes ?? []
  for (let i = 0; i < holes.length; i++) {
    const hole = holes[i]
    if (!slabHoleFits(slab, hole)) return '洞口超出楼板范围，请调整位置或尺寸'
    for (let j = 0; j < i; j++) {
      if (hole.id === holes[j].id || obbOverlap(bounds(hole), bounds(holes[j]))) return '洞口不能重叠或相接'
    }
  }
  return null
}

function slabShape(entity: SlabEntity): { shape: THREE.Shape; holes: number } {
  const outer = entity.outline ? entity.outline.map(([x,z])=>new THREE.Vector2(x*entity.w,-z*entity.d)) : [
    new THREE.Vector2(-entity.w / 2, entity.d / 2),
    new THREE.Vector2(entity.w / 2, entity.d / 2),
    new THREE.Vector2(entity.w / 2, -entity.d / 2),
    new THREE.Vector2(-entity.w / 2, -entity.d / 2),
  ]
  if (THREE.ShapeUtils.isClockWise(outer)) outer.reverse()
  const shape = new THREE.Shape(outer)
  let count = 0
  for (const ring of entity.voids ?? []) {
    const points=ring.map(([x,z])=>new THREE.Vector2(x*entity.w,-z*entity.d))
    if (!THREE.ShapeUtils.isClockWise(points)) points.reverse()
    shape.holes.push(new THREE.Path(points))
    count++
  }
  for (const raw of entity.holes ?? []) {
    if (raw.w <= 0.05 || raw.d <= 0.05) continue
    const hole = localHole(entity, raw)
    if (!isInsideSlab(hole, entity)) continue
    const points = holeCorners(hole)
    if (!THREE.ShapeUtils.isClockWise(points)) points.reverse()
    shape.holes.push(new THREE.Path(points))
    count++
  }
  return { shape, holes: count }
}

function slabTopWithHoles(shape: THREE.Shape, tile: number): THREE.BufferGeometry {
  const geo = new THREE.ShapeGeometry(shape, 1)
  geo.rotateX(-Math.PI / 2)
  const position = geo.getAttribute('position') as THREE.BufferAttribute
  const uv = new Float32Array(position.count * 2)
  for (let i = 0; i < position.count; i++) {
    uv[i * 2] = position.getX(i) / tile
    uv[i * 2 + 1] = position.getZ(i) / tile
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  geo.computeVertexNormals()
  return geo
}

export function buildSlab(entity: SlabEntity, elevation: number): THREE.Group {
  const def = SLAB_STYLES.find((s) => s.id === entity.style) ?? SLAB_STYLES[0]
  let bodyMaterial = bodyMaterials.get(def.id)
  if (!bodyMaterial) {
    bodyMaterial = new THREE.MeshStandardMaterial({ color: def.color, roughness: def.roughness + 0.05 })
    bodyMaterials.set(def.id, bodyMaterial)
  }
  const group = new THREE.Group()
  group.position.set(entity.x, elevation, entity.z)
  group.rotation.y = entity.rot
  group.userData.entityId = entity.id

  const tile = entity.style === 'slate' ? 3.6 : entity.style === 'tile' ? 4 : entity.style === 'wood' || entity.style === 'oak' ? 2.2 : entity.style === 'deck' ? 2.4 : 3.5
  const { shape, holes } = slabShape(entity)

  if (holes > 0 || entity.outline) {
    const body = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, {
        depth: entity.thickness,
        bevelEnabled: false,
        curveSegments: 1,
      }),
      bodyMaterial,
    )
    body.rotation.x = -Math.PI / 2
    body.position.y = -entity.thickness
    body.castShadow = true
    body.receiveShadow = true
    group.add(body)

    const top = new THREE.Mesh(slabTopWithHoles(shape, tile), getTopMaterial(entity.style))
    top.position.y = 0.002
    top.receiveShadow = true
    top.userData.surface = 'floor-top'
    group.add(top)
    return group
  }

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(entity.w, entity.thickness, entity.d),
    bodyMaterial,
  )
  body.position.y = -entity.thickness / 2
  body.castShadow = true
  body.receiveShadow = true
  group.add(body)

  const top = new THREE.Mesh(topPlane(entity.w, entity.d, tile), getTopMaterial(entity.style))
  top.position.y = 0.002
  top.receiveShadow = true
  top.userData.surface = 'floor-top'
  group.add(top)

  return group
}
