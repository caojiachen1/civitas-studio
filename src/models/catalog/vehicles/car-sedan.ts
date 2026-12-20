import { carGlazing } from '../../glazing'
import { carBody, roadWheel } from '../../wheels'
import { C, box, cyl, defineModel, rbox } from '../../kit'

const paint = '#e9e4d8'
const paintDeep = '#d7d1c2'
const tire = '#24272b'
const dark = '#2c3035'
const tint = '#333c42'
const chrome = C.steel

// axle along X, tread touches y = 0
const wheel = (x: number, z: number) => roadWheel(x, z, 0.33, 0.22, 0.205, tire, chrome, 5)

export default defineModel({
  id: 'car-sedan',
  name: '城市轿车',
  category: 'vehicles',
  tags: ['car', 'sedan', '轿车', '小汽车', '城市', '通勤'],
  footprint: [1.85, 4.4],
  height: 1.45,
  placement: 'on-road',
  parts: [
    // wheels
    ...wheel(-0.78, 1.42),
    ...wheel(0.78, 1.42),
    ...wheel(-0.78, -1.44),
    ...wheel(0.78, -1.44),

    // lower body and hood / boot
    ...carBody(1.76,4.2,0.91,0.31,1.42,-1.44,0.33,paint,dark),
    rbox(1.7, 0.13, 1.15, 0.06, 0, 0.925, 1.44, paint, { mat: 'gloss' }),
    rbox(1.68, 0.11, 0.9, 0.05, 0, 0.925, -1.55, paint, { mat: 'gloss' }),

    ...carGlazing({halfWidth:0.77, belt:0.91, roof:1.33, front:[1.26,0.715], rear:[-1.407,-0.97], pillars:[-0.12], mirrorZ:0.66, paint, tint}),

    // chrome beltline and door furniture
    box(0.025, 0.035, 1.92, -0.785, 0.915, -0.14, chrome, { mat: 'metal' }),
    box(0.025, 0.035, 1.92, 0.785, 0.915, -0.14, chrome, { mat: 'metal' }),
    box(0.03, 0.045, 0.16, -0.89, 0.84, 0.3, chrome, { mat: 'metal' }),
    box(0.03, 0.045, 0.16, 0.89, 0.84, 0.3, chrome, { mat: 'metal' }),
    box(0.03, 0.045, 0.16, -0.89, 0.84, -0.55, chrome, { mat: 'metal' }),
    box(0.03, 0.045, 0.16, 0.89, 0.84, -0.55, chrome, { mat: 'metal' }),

    // nose: bumper, grille, headlights, intake, plate
    rbox(1.78, 0.24, 0.24, 0.09, 0, 0.45, 2.04, paintDeep, { mat: 'gloss' }),
    rbox(0.95, 0.156, 0.05, 0.03, 0, 0.66, 2.11, dark, { mat: 'metal' }),
    box(0.98, 0.025, 0.03, 0, 0.735, 2.125, chrome, { mat: 'metal' }),
    rbox(0.42, 0.1, 0.05, 0.02, -0.63, 0.84, 2.09, '#787c7c', { mat: 'metal' }),
    rbox(0.42, 0.1, 0.05, 0.02, 0.63, 0.84, 2.09, '#787c7c', { mat: 'metal' }),
    rbox(1.12, 0.09, 0.05, 0.03, 0, 0.37, 2.15, dark),
    box(0.44, 0.12, 0.02, 0, 0.56, 2.17, C.white),

    ...Array.from({length:5},(_,i) => box(0.88,0.008,0.01,0,0.606+i*0.026,2.138,chrome,{mat:'metal'})),
    ...[-1,1].flatMap(side => [
      ...[0.54,0.677].map(offset => cyl(0.039,0.042,0.012,side*offset,0.84,2.115,chrome,{mat:'metal',rot:[Math.PI/2,0,0]},24)),
      ...[0.54,0.677].map(offset => cyl(0.031,0.032,0.01,side*offset,0.84,2.122,'#fff6de',{mat:'emissive',rot:[Math.PI/2,0,0]},24)),
    ]),

    // tail: bumper, lamps, plate, exhausts
    rbox(1.78, 0.24, 0.24, 0.09, 0, 0.45, -2.04, paintDeep, { mat: 'gloss' }),
    rbox(0.42, 0.1, 0.05, 0.02, -0.63, 0.84, -2.09, C.red, { mat: 'emissive' }),
    rbox(0.42, 0.1, 0.05, 0.02, 0.63, 0.84, -2.09, C.red, { mat: 'emissive' }),
    box(0.44, 0.12, 0.02, 0, 0.56, -2.17, C.white),
    cyl(0.045, 0.045, 0.12, -0.48, 0.34, -2.14, chrome, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 10),
    cyl(0.045, 0.045, 0.12, 0.48, 0.34, -2.14, chrome, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 10),

    // roof antenna fin
    rbox(0.06, 0.08, 0.18, 0.02, 0, 1.405, -0.95, dark),
    // shut lines for the front and rear doors
    box(0.006, 0.5, 0.014, -0.882, 0.63, 0.05, dark),
    box(0.006, 0.5, 0.014, 0.882, 0.63, 0.05, dark),
    box(0.006, 0.5, 0.014, -0.882, 0.63, -0.88, dark),
    box(0.006, 0.5, 0.014, 0.882, 0.63, -0.88, dark),
    // fuel filler flap behind the rear door
    cyl(0.058, 0.058, 0.014, 0.882, 0.775, -1.346, paintDeep, { mat: 'gloss', rot: [0, 0, Math.PI / 2] }, 14),
    // round fog lamps in the front bumper
    cyl(0.048, 0.048, 0.04, -0.6, 0.5, 2.152, '#f3e2bb', { mat: 'emissive', rot: [Math.PI / 2, 0, 0] }, 14),
    cyl(0.048, 0.048, 0.04, 0.6, 0.5, 2.152, '#f3e2bb', { mat: 'emissive', rot: [Math.PI / 2, 0, 0] }, 14),
  ],
})
