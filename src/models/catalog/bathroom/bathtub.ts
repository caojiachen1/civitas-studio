import { drain } from '../../plumbing'
import { C, box, cyl, defineModel, lathe, rbox, sphere, torus } from '../../kit'

export default defineModel({
  id: 'bathtub',
  name: '独立浴缸',
  category: 'bathroom',
  tags: ['bathtub', 'tub', '浴缸', '泡澡', '卫浴'],
  footprint: [1.7, 0.8],
  height: 0.607,
  placement: 'indoor',
  wallAlign: true,
  parts: [
    lathe([[0,0],[0.61,0],[0.61,0.035],[0,0.035]], 0, 0, 0, C.ink, { mat:'matte' }, 0.44),
    // Continuous ceramic section, including the roll over the rim and the sloped backrest.
    lathe([[0,0.032],[0.635,0.032],[0.666,0.035],[0.69,0.048],[0.71,0.074],
      [0.73,0.118],[0.778,0.245],[0.821,0.392],[0.845,0.511],[0.85,0.542],
      [0.848,0.55],[0.838,0.555],[0.788,0.555],[0.777,0.551],[0.77,0.541],
      [0.755,0.49],[0.73,0.37],[0.683,0.23],[0.651,0.162],[0.629,0.128],
      [0.602,0.107],[0.578,0.1],[0.555,0.098],[0,0.098]],
      0, 0, 0, C.white, { mat: 'gloss' }, 0.465),
    ...drain(0.48, 0.098, 0, 0.037),
    rbox(0.13,0.018,0.008,0.003, 0,0.485,-0.35, C.steel, {mat:'metal'}),
    box(0.112,0.006,0.002, 0,0.485,-0.3455, C.graphite),
    // wall-mounted filler
    cyl(0.04, 0.044, 0.014, 0, 0.552, -0.393, C.brass, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 24),
    cyl(0.016, 0.016, 0.16, 0, 0.582, -0.306, C.brass, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 16),
    sphere(0.017, 0, 0.582, -0.22, C.brass, { mat: 'metal' }, 14),
    cyl(0.014, 0.014, 0.03, 0, 0.566, -0.226, C.brass, { mat: 'metal' }, 14),
    torus(0.017, 0.004, 0, 0.551, -0.226, C.brass, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 14),
    cyl(0.006, 0.006, 0.02, 0.048, 0.584, -0.385, C.brass, { mat: 'metal' }, 10),
    rbox(0.065, 0.012, 0.018, 0.006, 0.052, 0.594, -0.383, C.brass, { mat: 'metal' }),
    // oak bath tray
    rbox(0.28, 0.012, 0.055, 0.004, -0.32, 0.561, 0.35, C.birch, { mat: 'wood' }),
    rbox(0.28, 0.012, 0.055, 0.004, -0.32, 0.561, -0.35, C.birch, { mat: 'wood' }),
    rbox(0.28, 0.018, 0.774, 0.008, -0.32, 0.576, 0, C.oak, { mat: 'wood' }),
    rbox(0.28, 0.004, 0.004, 0.001, -0.32, 0.586, 0, C.walnut, { mat: 'wood' }),
    // soap dish, soap and folded washcloth
    rbox(0.13, 0.008, 0.09, 0.03, -0.35, 0.589, 0.07, C.stone, { mat: 'stone' }),
    rbox(0.085, 0.012, 0.05, 0.012, -0.35, 0.594, 0.07, C.cream, { mat: 'matte' }),
    rbox(0.1, 0.014, 0.14, 0.01, -0.32, 0.592, -0.14, C.sage, { mat: 'fabric' }),
    rbox(0.085, 0.008, 0.12, 0.008, -0.32, 0.603, -0.14, C.sage, { mat: 'fabric' }),
    // Folded towel straddles the curved rim.
    rbox(0.21, 0.024, 0.125, 0.01, 0.22, 0.566, 0.345, C.linen, { mat: 'fabric' }),
    rbox(0.21, 0.29, 0.02, 0.008, 0.22, 0.416, 0.398, C.linen, { mat: 'fabric' }),
    box(0.209, 0.014, 0.004, 0.22, 0.301, 0.409, C.sage),
    // filler wall plate retaining screws
    cyl(0.005, 0.005, 0.005, -0.028, 0.566, -0.385, C.brass, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 8),
    cyl(0.005, 0.005, 0.005, 0.028, 0.566, -0.385, C.brass, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 8),
  ],
})
