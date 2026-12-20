import { C, cyl, torus } from './kit'

// A sprung waste plug stands just above the dark seal on the basin floor.
export function drain(x: number, y: number, z: number, radius: number) {
  return [
    torus(radius, 0.002, x, y + 0.001, z, C.steel, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 40),
    cyl(radius, radius, 0.002, x, y + 0.001, z, C.graphite, { mat: 'matte' }, 40),
    cyl(radius * 0.79, radius * 0.86, 0.004, x, y + 0.004, z, C.steel, { mat: 'metal' }, 40),
  ]
}
