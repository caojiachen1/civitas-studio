import { carGlazing } from '../../glazing'
import { carBody, roadWheel } from '../../wheels'
import { C, box, cyl, defineModel, rbox } from '../../kit'

const paint = C.sage
const clad = '#3d423d'
const tire = '#22262a'
const trim = '#6b736e'
const dark = '#2a2e2b'
const tint = '#46545a'

// axle along X, tread touches y = 0
const wheel = (x: number, z: number) => roadWheel(x, z, 0.37, 0.25, 0.225, tire, C.steel, 7)

export default defineModel({
  id: 'car-suv',
  name: '城市SUV',
  category: 'vehicles',
  tags: ['car', 'suv', '越野车', '车辆', '家庭'],
  footprint: [1.98, 4.7],
  height: 1.82,
  placement: 'on-road',
  parts: [
    // wheels
    ...wheel(-0.84, 1.48),
    ...wheel(0.84, 1.48),
    ...wheel(-0.84, -1.48),
    ...wheel(0.84, -1.48),

    // tall body, dark lower cladding and hood
    ...carBody(1.84,4.5,1.09,0.35,1.48,-1.48,0.37,paint,clad),
    rbox(1.74, 0.15, 1.12, 0.07, 0, 1.1, 1.6, paint, { mat: 'gloss' }),

    ...carGlazing({halfWidth:0.83, belt:1.09, roof:1.64, front:[1.344,0.963], rear:[-2.076,-1.923], pillars:[0.1,-0.95], mirrorZ:0.8, paint, tint}),

    // roof rails and handles
    box(0.06, 0.07, 3.0, -0.76, 1.745, -0.48, trim, { mat: 'metal' }),
    box(0.06, 0.07, 3.0, 0.76, 1.745, -0.48, trim, { mat: 'metal' }),
    box(0.03, 0.05, 0.17, -0.925, 1.0, 0.45, trim, { mat: 'metal' }),
    box(0.03, 0.05, 0.17, 0.925, 1.0, 0.45, trim, { mat: 'metal' }),
    box(0.03, 0.05, 0.17, -0.925, 1.0, -0.45, trim, { mat: 'metal' }),
    box(0.03, 0.05, 0.17, 0.925, 1.0, -0.45, trim, { mat: 'metal' }),

    // front: bumper, skid plate, grille, lamps, plate
    rbox(1.86, 0.34, 0.22, 0.1, 0, 0.5, 2.2, clad),
    box(1.0, 0.1, 0.12, 0, 0.36, 2.27, C.steel, { mat: 'metal' }),
    rbox(1.3, 0.28, 0.06, 0.04, 0, 0.88, 2.245, '#2a2d2c', { mat: 'metal' }),
    box(1.24, 0.03, 0.03, 0, 0.88, 2.27, trim, { mat: 'metal' }),
    rbox(0.44, 0.12, 0.06, 0.02, -0.64, 1.01, 2.245, '#46484b', { mat: 'metal' }),
    rbox(0.44, 0.12, 0.06, 0.02, 0.64, 1.01, 2.245, '#46484b', { mat: 'metal' }),
    box(0.44, 0.13, 0.02, 0, 0.55, 2.315, C.white),

    ...Array.from({length:14},(_,i) => box(0.016,0.175,0.01,-0.546+i*0.084,0.862,2.279,trim,{mat:'metal'})),
    ...[-1,1].flatMap(side => [
      ...[0.52,0.635,0.75].map(offset => cyl(0.037,0.044,0.02,side*offset,1.016,2.28,'#fbeecf',{mat:'emissive',rot:[Math.PI/2,0,0]},24)),
      ...[-0.946,0.096,1.002].map(z=>box(0.005,0.626,0.009,side*0.922,0.713,z,dark)),
    ]),
    // rear: bumper, lamps, plate, spoiler
    rbox(1.86, 0.32, 0.2, 0.09, 0, 0.5, -2.2, clad),
    rbox(0.18, 0.32, 0.06, 0.03, -0.8, 0.93, -2.24, C.red, { mat: 'emissive' }),
    rbox(0.18, 0.32, 0.06, 0.03, 0.8, 0.93, -2.24, C.red, { mat: 'emissive' }),
    box(0.44, 0.13, 0.02, 0, 0.56, -2.31, C.white),
    box(1.66, 0.06, 0.22, 0, 1.72, -1.95, paint, { mat: 'gloss' }),
    // shark fin antenna
    rbox(0.06, 0.1, 0.18, 0.02, 0, 1.73, -1.7, dark),
    // roof-rack crossbars spanning the rails
    box(1.58, 0.05, 0.07, 0, 1.795, 0.2, trim, { mat: 'metal' }),
    box(1.58, 0.05, 0.07, 0, 1.795, -1.0, trim, { mat: 'metal' }),
    // fog lamps recessed in the bumper
    cyl(0.052, 0.052, 0.04, -0.62, 0.55, 2.3, '#f3e2bb', { mat: 'emissive', rot: [Math.PI / 2, 0, 0] }, 14),
    cyl(0.052, 0.052, 0.04, 0.62, 0.55, 2.3, '#f3e2bb', { mat: 'emissive', rot: [Math.PI / 2, 0, 0] }, 14),
    // rubber mud flaps behind the rear wheels
    box(0.3, 0.3, 0.03, -0.84, 0.42, -1.96, dark, { mat: 'matte' }),
    box(0.3, 0.3, 0.03, 0.84, 0.42, -1.96, dark, { mat: 'matte' }),
  ],
})
