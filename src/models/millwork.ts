import { box, cyl, rbox, torus, tube } from './kit'
import type { Part, PartOptions, Vec3 } from '../editor/types'

export const marble = '#f4f3f0'
export const lacquer = '#494949'
export const reveal = '#1c1c1e'
export const steel = '#d4d6d7'
export const stone: PartOptions = { mat: 'marble' }
export const metal: PartOptions = { mat: 'metal' }

/** 900 mm module with a 90 mm recessed plinth, 20 mm fronts and 30 mm top. */
export function baseUnit(width: number, columns: number, drawers: boolean, microwave = false): Part[] {
  const step = width / columns
  return [
    box(width - 0.006, 0.09, 0.51, 0, 0.045, -0.042, reveal),
    box(width - 0.004, 0.78, 0.592, 0, 0.48, -0.029, reveal),
    box(width, 0.03, 0.65, 0, 0.885, 0, marble, stone),
    ...Array.from({length: columns - 1}, (_, i) => box(0.003, 0.755, 0.018, (i + 1) * step - width / 2, 0.4705, 0.276, reveal)),
    ...Array.from({ length: columns }, (_, i) => {
      const x = (i + 0.5) * step - width / 2
      const fronts = drawers ? [[0.093, 0.38], [0.398, 0.658], [0.676, 0.848]] : [[0.093, 0.848]]
      return fronts.filter((_, row) => !microwave || i > 0 || row === 0).flatMap(([bottom, top]) => [
        box(step - 0.004, top - bottom, 0.02, x, (bottom + top) / 2, 0.277, drawers ? '#eae9e6' : lacquer),
        box(step - 0.004, 0.004, 0.014, x, top + 0.002, 0.274, '#85817c', metal),
      ])
    }).flat(),
  ]
}

/** Cut a rectangular opening entirely through the slab, with visible under-mount bowl and waste. */
export function wetTop(width: number, depth: number, cx: number, cz: number, y: number, facing: 1 | -1): Part[] {
  const halfW = 0.27, halfD = 0.18
  const parts: Part[] = []
  for (const sign of [-1, 1]) {
    const side = width / 2 - halfW - sign * cx
    const end = depth / 2 - halfD - sign * cz
    parts.push(
      box(side, 0.03, depth, sign * (width - side) / 2, y - 0.015, 0, marble, { ...stone, edge: 0 }),
      box(halfW * 2, 0.03, end, cx, y - 0.015, sign * (depth - end) / 2, marble, { ...stone, edge: 0 }),
      box(0.006, 0.195, 0.372, cx + sign * 0.273, y - 0.1275, cz, steel, metal),
      box(0.54, 0.195, 0.006, cx, y - 0.1275, cz + sign * 0.183, steel, metal),
    )
  }
  const tapZ = cz - facing * 0.245
  const neck = (u: number, h: number): Vec3 => [cx + facing * 0.52 * u, y + h, tapZ + facing * 0.84 * u]
  const spout = neck(0.246, 0.247)
  return [
    ...parts,
    box(0.552, 0.007, 0.372, cx, y - 0.2285, cz, '#999da0', metal),
    cyl(0.047, 0.047, 0.003, cx, y - 0.2235, cz, reveal, metal, 36),
    torus(0.042, 0.004, cx, y - 0.221, cz, steel, { mat: 'metal', rot: [Math.PI / 2,0,0] }, 40),
    cyl(0.027, 0.027, 0.004, cx, y - 0.22, cz, steel, metal),
    ...Array.from({ length: 10 }, (_, i) => cyl(0.003, 0.003, 0.002, cx + 0.019*Math.cos(i*Math.PI/5), y - 0.217, cz + 0.019*Math.sin(i*Math.PI/5), reveal, metal, 8)),
    cyl(0.034, 0.036, 0.009, cx, y + 0.0045, tapZ, steel, metal, 32),
    cyl(0.025, 0.025, 0.152, cx, y + 0.085, tapZ, steel, metal, 32),
    cyl(0.026, 0.026, 0.005, cx, y + 0.156, tapZ, reveal, metal),
    tube([neck(0, 0.16), neck(0, 0.325), ...Array.from({length: 13}, (_, i) => {
      const a = i * Math.PI / 12
      return neck(0.123 * (1 - Math.cos(a)), 0.366 + 0.123 * Math.sin(a))
    }), neck(0.246, 0.265)], 0.013, steel),
    tube([neck(0, 0.303), neck(0.246, 0.303)], 0.006, steel),
    cyl(0.018, 0.025, 0.07, ...spout, steel, metal, 32),
    cyl(0.025, 0.024, 0.008, spout[0], spout[1] - 0.039, spout[2], reveal, metal),
    tube([neck(0, 0.1), [cx - 0.049, y + 0.1, tapZ]], 0.018, steel),
    tube([[cx - 0.049, y + 0.091, tapZ], [cx - 0.049, y + 0.118, tapZ], [cx - 0.049, y + 0.177, tapZ + facing*0.071]], 0.006, steel),
  ]
}

/** A recessed appliance, including its dark cavity and separate glazing. */
export function oven(width: number, x: number, y: number, z: number): Part[] {
  return [
    box(width, 0.565, 0.018, x, y, z, '#202123', { mat: 'gloss' }),
    box(width - 0.04, 0.012, 0.008, x, y + 0.157, z + 0.012, '#727475', metal),
    box(width - 0.115, 0.31, 0.004, x, y - 0.074, z + 0.011, '#0e1013'),
    ...[-0.164, -0.086, -0.008].map(h => box(width-0.126, 0.005, 0.004, x, y+h, z+0.015, '#6d7172', metal)),
    box(width - 0.11, 0.32, 0.005, x, y - 0.074, z + 0.021, '#696e71', { mat: 'glass' }),
    box(0.155, 0.047, 0.006, x, y + 0.218, z + 0.011, '#07080b', { mat: 'gloss' }),
    ...[-1,1].flatMap(sign => [
      cyl(0.028,0.031,0.02,x + sign*width*0.33,y+0.218,z+0.019,steel,{mat:'metal',rot:[Math.PI/2,0,0]},32),
      box(0.003,0.014,0.002,x + sign*width*0.33,y+0.232,z+0.029,reveal),
      box(0.017,0.023,0.036,x + sign*(width/2 - 0.074),y+0.112,z+0.026,steel,metal),
    ]),
    rbox(width - 0.082, 0.021, 0.019, 0.003, x, y + 0.112, z + 0.048, steel, metal),
    box(width - 0.01, 0.014, 0.01, x, y - 0.274, z + 0.012, steel, metal),
  ]
}
