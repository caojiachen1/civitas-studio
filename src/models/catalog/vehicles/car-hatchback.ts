import { carGlazing } from '../../glazing'
import { carBody, roadWheel } from '../../wheels'
import { C, box, cyl, defineModel, rbox } from '../../kit'

const paint = C.terracotta
const paintDeep = '#a35f43'
const tire = '#24272b'
const dark = '#2f3337'
const tint = '#46545a'

// axle along X, tread touches y = 0
const wheel = (x: number, z: number) => roadWheel(x, z, 0.31, 0.22, 0.19, tire, C.steel, 5)

export default defineModel({
  id: 'car-hatchback',
  name: '小型掀背车',
  category: 'vehicles',
  tags: ['car', 'hatchback', '掀背车', '小型车', '两厢车'],
  footprint: [1.8, 4.0],
  height: 1.5,
  placement: 'on-road',
  parts: [
    // wheels
    ...wheel(-0.758, 1.22),
    ...wheel(0.758, 1.22),
    ...wheel(-0.758, -1.25),
    ...wheel(0.758, -1.25),

    // compact rounded body with dark rocker
    ...carBody(1.72,3.9,0.9,0.3,1.22,-1.25,0.31,paint,dark),
    rbox(1.66, 0.14, 0.95, 0.06, 0, 0.91, 1.44, paint, { mat: 'gloss' }),

    ...carGlazing({halfWidth:0.77, belt:0.9, roof:1.32, front:[1.023,0.558], rear:[-1.772,-1.576], pillars:[-0.37], mirrorZ:0.44, paint, tint}),

    // handles
    box(0.03, 0.04, 0.14, -0.87, 0.82, 0.1, C.steel, { mat: 'metal' }),
    box(0.03, 0.04, 0.14, 0.87, 0.82, 0.1, C.steel, { mat: 'metal' }),

    // nose: round lamps, slim grille, bumper, intake, plate
    rbox(1.74, 0.22, 0.18, 0.07, 0, 0.42, 1.9, paintDeep, { mat: 'gloss' }),
    cyl(0.1, 0.1, 0.06, -0.55, 0.8, 1.93, '#ffe9c2', { mat: 'emissive', rot: [Math.PI / 2, 0, 0] }, 16),
    cyl(0.1, 0.1, 0.06, 0.55, 0.8, 1.93, '#ffe9c2', { mat: 'emissive', rot: [Math.PI / 2, 0, 0] }, 16),
    box(0.6, 0.1, 0.04, 0, 0.68, 1.945, dark),
    box(1.0, 0.08, 0.04, 0, 0.35, 1.975, dark),
    box(0.44, 0.12, 0.02, 0, 0.53, 1.99, C.white),

    // tail: lamps, bumper, plate, exhaust
    rbox(1.74, 0.22, 0.18, 0.07, 0, 0.42, -1.9, paintDeep, { mat: 'gloss' }),
    rbox(0.12, 0.28, 0.05, 0.02, -0.72, 0.76, -1.955, C.red, { mat: 'emissive' }),
    rbox(0.12, 0.28, 0.05, 0.02, 0.72, 0.76, -1.955, C.red, { mat: 'emissive' }),
    box(0.44, 0.12, 0.02, 0, 0.6, -1.955, C.white),
    cyl(0.04, 0.04, 0.1, -0.42, 0.32, -1.94, C.steel, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 10),

    // roof spoiler and antenna
    box(1.52, 0.07, 0.22, 0, 1.36, -1.65, paint, { mat: 'gloss' }),
    rbox(0.05, 0.09, 0.14, 0.01, 0, 1.435, -0.95, dark),
    // round fog lamps set into the bumper
    cyl(0.05, 0.05, 0.04, -0.6, 0.5, 1.985, '#f3e2bb', { mat: 'emissive', rot: [Math.PI / 2, 0, 0] }, 14),
    cyl(0.05, 0.05, 0.04, 0.6, 0.5, 1.985, '#f3e2bb', { mat: 'emissive', rot: [Math.PI / 2, 0, 0] }, 14),
    // fuel filler flap on the rear quarter
    cyl(0.062, 0.062, 0.014, 0.858, 0.72, -1.35, paintDeep, { mat: 'gloss', rot: [0, 0, Math.PI / 2] }, 14),
    // tailgate release handle above the number plate
    box(0.14, 0.035, 0.02, 0, 0.7, -1.965, dark),
  ],
})
