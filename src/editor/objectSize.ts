import type { ObjectEntity, Vec3 } from './types'

export type ObjectShape = Pick<ObjectEntity, 'scaleX' | 'scaleY' | 'scaleZ' | 'offsetY'>

export function objectScale(o: ObjectShape & { scale: number }): Vec3 {
  return [o.scale * (o.scaleX ?? 1), o.scale * (o.scaleY ?? 1), o.scale * (o.scaleZ ?? 1)]
}

export function objectSize(o: ObjectShape & { scale: number }, footprint: [number, number], height: number): Vec3 {
  const [x,y,z] = objectScale(o)
  return [footprint[0] * x, height * y, footprint[1] * z]
}
