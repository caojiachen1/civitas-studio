import type { EditorSettings, Vec2 } from './types'
import { dist2, snapValue } from './geom'

export type DimensionField = 'length' | 'startGap' | 'width' | 'endGap' | 'sizeX' | 'sizeZ'

export interface DimensionTarget {
  id: string
  field: DimensionField
  metres: number
  x: number
  y: number
  angle: number
  width: number
}

export type LengthUnit = EditorSettings['lengthUnit']

export function formatLength(metres: number, unit: LengthUnit) {
  return unit === 'mm' ? Math.round(metres * 1000) + ' mm' : metres.toFixed(3) + ' m'
}

export function formatSize(width: number, depth: number, unit: LengthUnit) {
  const value = (m: number) => unit === 'mm' ? Math.round(m * 1000) : Number(m.toFixed(3))
  return value(width) + ' × ' + value(depth) + ' ' + unit
}

// Project files and external tools always use metres. UI input may override its displayed unit.
export function parseValue(raw: string, unit?: LengthUnit): number | null {
  const match = /^([+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+))\s*(mm|cm|m|毫米|厘米|米)?$/i.exec(raw.trim())
  if (!match || (!unit && match[2])) return null
  const suffix = match[2]?.toLowerCase() ?? unit
  // Parse once in metres so 432.1 cm and 4.321 m round to the same double.
  const exponent = suffix === 'mm' || suffix === '毫米' ? 'e-3' : suffix === 'cm' || suffix === '厘米' ? 'e-2' : ''
  const value = Number(match[1].replace(',', '.') + exponent)
  return Number.isFinite(value) ? value : null
}

export function endPoint(start: Vec2, length: number, degrees: number): Vec2 {
  const rad = degrees * Math.PI / 180
  // Keep the direction of sloped walls. Only strip trigonometric noise at right angles.
  const delta = (v: number) => Math.abs(v) < 1e-12 ? 0 : length * v
  return [start[0] + delta(Math.cos(rad)), start[1] + delta(Math.sin(rad))]
}

export function wallAngle(a: Vec2, b: Vec2) {
  return Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI
}

export function draftPoint(raw: Vec2, start: Vec2 | undefined, settings: EditorSettings, free: boolean) {
  const step = settings.gridSnap && !free ? settings.gridStepMm / 1000 : 0.001
  if (start && settings.angleSnap && !free) {
    const angle = wallAngle(start, raw)
    const degrees = Math.round(angle / 15) * 15
    if (Math.abs(degrees - angle) <= 5.5) {
      const length = snapValue(dist2(start, raw), step)
      return { point: endPoint(start, length, degrees), label: '方向 ' + degrees + '°' }
    }
  }
  const point: Vec2 = [snapValue(raw[0], step), snapValue(raw[1], step)]
  return { point, label: settings.gridSnap && !free ? '网格对齐' : '' }
}
