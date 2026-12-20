import { carGlazing } from '../../glazing'
import { carBody, roadWheel } from '../../wheels'
import { C, box, cyl, defineModel, rbox } from '../../kit'

const paint = '#c2a15d'
const tire = '#24272b'
const dark = '#2c3033'
const bumper = '#4b5054'
const chrome = C.steel
const tint = '#333c42'

// axle along X, tread touches y = 0
const wheel = (x: number, z: number) => roadWheel(x, z, 0.33, 0.24, 0.2, tire, chrome, 6)

export default defineModel({
  id: 'taxi',
  name: '出租车',
  category: 'vehicles',
  tags: ['taxi', 'cab', 'sedan', '出租车', '的士', '计程车', '营运'],
  footprint: [1.85, 4.4],
  height: 1.5,
  placement: 'on-road',
  parts: [
    // wheels
    ...wheel(-0.78, 1.42),
    ...wheel(0.78, 1.42),
    ...wheel(-0.78, -1.44),
    ...wheel(0.78, -1.44),

    // amber body, rocker, bonnet and boot
    ...carBody(1.76,4.2,0.91,0.32,1.42,-1.44,0.33,paint,dark),
    rbox(1.7, 0.14, 1.1, 0.06, 0, 0.9, 1.45, paint, { mat: 'gloss' }),
    rbox(1.68, 0.12, 0.85, 0.05, 0, 0.9, -1.55, paint, { mat: 'gloss' }),

    ...carGlazing({halfWidth:0.77, belt:0.91, roof:1.27, front:[1.23,0.69], rear:[-1.38,-1.01], pillars:[-0.15], mirrorZ:0.73, paint, tint}),

    // chrome beltline, door seams and handles
    box(0.02, 0.03, 1.9, -0.885, 0.91, -0.12, chrome, { mat: 'metal' }),
    box(0.02, 0.03, 1.9, 0.885, 0.91, -0.12, chrome, { mat: 'metal' }),
    box(0.02, 0.42, 0.025, -0.883, 0.65, 0.55, dark),
    box(0.02, 0.42, 0.025, 0.883, 0.65, 0.55, dark),
    box(0.03, 0.045, 0.16, -0.89, 0.8, 0.95, chrome, { mat: 'metal' }),
    box(0.03, 0.045, 0.16, 0.89, 0.8, 0.95, chrome, { mat: 'metal' }),
    box(0.03, 0.045, 0.16, -0.89, 0.8, -0.55, chrome, { mat: 'metal' }),
    box(0.03, 0.045, 0.16, 0.89, 0.8, -0.55, chrome, { mat: 'metal' }),

    // roof taxi sign: foot, illuminated box and two amber faces
    box(0.34, 0.05, 0.22, 0, 1.365, -0.1, dark),
    rbox(0.46, 0.12, 0.28, 0.03, 0, 1.44, -0.1, '#e8e2cf', { mat: 'gloss' }),
    box(0.38, 0.08, 0.01, 0, 1.44, 0.045, '#e0b46b', { mat: 'emissive' }),
    box(0.38, 0.08, 0.01, 0, 1.44, -0.245, '#e0b46b', { mat: 'emissive' }),

    // checker band and alternating squares
    box(0.02, 0.1, 3.5, -0.885, 0.758, -0.05, C.ink, { mat: 'gloss' }),
    box(0.02, 0.1, 3.5, 0.885, 0.758, -0.05, C.ink, { mat: 'gloss' }),
    box(0.025, 0.1, 0.18, -0.888, 0.758, 0.6, C.white, { mat: 'gloss' }),
    box(0.025, 0.1, 0.18, 0.888, 0.758, 0.6, C.white, { mat: 'gloss' }),
    box(0.025, 0.1, 0.18, -0.888, 0.758, 0.0, C.white, { mat: 'gloss' }),
    box(0.025, 0.1, 0.18, 0.888, 0.758, 0.0, C.white, { mat: 'gloss' }),
    box(0.025, 0.1, 0.18, -0.888, 0.758, -0.6, C.white, { mat: 'gloss' }),
    box(0.025, 0.1, 0.18, 0.888, 0.758, -0.6, C.white, { mat: 'gloss' }),

    // rear window meter stickers
    box(0.02, 0.1, 0.18, -0.784, 1.06, -0.5, C.white, { mat: 'gloss' }),
    box(0.02, 0.1, 0.18, 0.784, 1.06, -0.5, C.white, { mat: 'gloss' }),

    // nose: grille, chrome bar, lamps, bumper and plate
    rbox(0.9, 0.14, 0.05, 0.02, 0, 0.72, 2.1, dark, { mat: 'metal' }),
    box(0.94, 0.025, 0.02, 0, 0.76, 2.12, chrome, { mat: 'metal' }),
    rbox(0.38, 0.1, 0.05, 0.02, -0.62, 0.84, 2.1, '#ffe9c2', { mat: 'emissive' }),
    rbox(0.38, 0.1, 0.05, 0.02, 0.62, 0.84, 2.1, '#ffe9c2', { mat: 'emissive' }),
    rbox(1.8, 0.24, 0.22, 0.08, 0, 0.45, 2.03, bumper, { mat: 'metal' }),
    box(0.44, 0.12, 0.02, 0, 0.52, 2.145, C.white),

    // tail: lamps, bumper, plate and exhaust
    rbox(0.4, 0.1, 0.05, 0.02, -0.62, 0.84, -2.1, C.red, { mat: 'emissive' }),
    rbox(0.4, 0.1, 0.05, 0.02, 0.62, 0.84, -2.1, C.red, { mat: 'emissive' }),
    rbox(1.8, 0.24, 0.22, 0.08, 0, 0.45, -2.03, bumper, { mat: 'metal' }),
    box(0.44, 0.12, 0.02, 0, 0.52, -2.145, C.white),
    cyl(0.04, 0.04, 0.1, -0.5, 0.34, -2.1, chrome, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 10),

    // brass taxi plaques on the rear doors
    box(0.016, 0.06, 0.16, -0.888, 0.82, -0.2, C.brass, { mat: 'metal' }),
    box(0.016, 0.06, 0.16, 0.888, 0.82, -0.2, C.brass, { mat: 'metal' }),
    // chrome rocker strips below the doors
    box(0.016, 0.025, 2.0, -0.884, 0.41, 0.0, chrome, { mat: 'metal' }),
    box(0.016, 0.025, 2.0, 0.884, 0.41, 0.0, chrome, { mat: 'metal' }),
    // fuel filler flap on the rear quarter
    cyl(0.055, 0.055, 0.014, 0.883, 0.826, -1.2, paint, { mat: 'gloss', rot: [0, 0, Math.PI / 2] }, 14),
  ],
})
