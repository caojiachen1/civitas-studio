import { drain } from '../../plumbing'
import { C, box, cyl, defineModel, lathe, rbox, tube } from '../../kit'

const PORCELAIN = '#f2efe7'
const INK_SEAM = '#3a3a39'

export default defineModel({
  id: 'freestanding-bathtub',
  name: '椭圆落地浴缸',
  category: 'bathroom',
  tags: ['freestanding bathtub', 'oval tub', 'soaking tub', '独立浴缸', '椭圆浴缸', '泡澡', '卫浴'],
  footprint: [1.8, 0.9],
  height: 0.668,
  placement: 'indoor',
  parts: [
    lathe([[0,0],[0.545,0],[0.545,0.045],[0,0.045]], 0, 0, -0.01, C.ink, { mat: 'matte' }, 0.5),
    lathe([[0,0.044],[0.57,0.044],[0.6,0.047],[0.638,0.062],[0.675,0.089],
      [0.709,0.13],[0.753,0.21],[0.793,0.33],[0.82,0.446],[0.838,0.549],
      [0.838,0.56],[0.83,0.567],[0.816,0.568],[0.792,0.568],[0.782,0.561],
      [0.776,0.544],[0.752,0.411],[0.717,0.289],[0.671,0.199],[0.631,0.155],
      [0.59,0.13],[0.536,0.118],[0.513,0.116],[0,0.116]],
      0, 0, -0.01, PORCELAIN, { mat: 'gloss' }, 0.51),
    ...drain(-0.435, 0.116, -0.01, 0.036),
    rbox(0.124,0.018,0.008,0.003, 0,0.486,-0.399, C.steel, { mat: 'metal' }),
    box(0.11,0.006,0.002, 0,0.486,-0.3945, C.graphite),
    // floor-standing brass filler
    cyl(0.05, 0.055, 0.014, 0.845, 0.007, 0.28, C.brass, { mat: 'metal' }, 24),
    cyl(0.019, 0.022, 0.588, 0.845, 0.308, 0.28, C.brass, { mat: 'metal' }, 20),
    cyl(0.025, 0.025, 0.022, 0.845, 0.12, 0.28, C.brass, { mat: 'metal' }, 16),
    tube([[0.845,0.57,0.28],[0.845,0.612,0.28],[0.822,0.638,0.264],
      [0.784,0.641,0.247],[0.594,0.641,0.168],[0.572,0.626,0.158],[0.57,0.591,0.157]], 0.015, C.brass),
    cyl(0.017,0.017,0.014,0.57,0.592,0.157,C.brass,{ mat:'metal' },24),
    cyl(0.013,0.013,0.003,0.57,0.584,0.157,C.graphite,{ mat:'metal' },24),
    cyl(0.011, 0.011, 0.05, 0.845, 0.48, 0.305, C.brass, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 12),
    rbox(0.055, 0.012, 0.012, 0.005, 0.845, 0.48, 0.345, C.brass, { mat: 'metal' }),

    // oak bath tray spanning the rim
    rbox(0.24, 0.014, 0.05, 0.005, -0.34, 0.575, 0.366, C.birch, { mat: 'wood' }),
    rbox(0.24, 0.014, 0.05, 0.005, -0.34, 0.575, -0.386, C.birch, { mat: 'wood' }),
    rbox(0.24, 0.016, 0.816, 0.006, -0.34, 0.588, -0.01, C.oak, { mat: 'wood' }),
    box(0.004, 0.002, 0.7, -0.42, 0.5965, -0.01, C.walnut, { mat: 'wood' }),
    box(0.004, 0.002, 0.7, -0.26, 0.5965, -0.01, C.walnut, { mat: 'wood' }),

    // stone soap dish, soap bar and folded washcloth
    rbox(0.1, 0.008, 0.08, 0.02, -0.38, 0.6, 0.11, C.stone, { mat: 'stone' }),
    rbox(0.072, 0.013, 0.05, 0.012, -0.38, 0.61, 0.11, C.cream, { mat: 'matte' }),
    box(0.068, 0.002, 0.005, -0.38, 0.6175, 0.11, INK_SEAM),
    rbox(0.1, 0.012, 0.13, 0.008, -0.28, 0.602, -0.12, C.sage, { mat: 'fabric' }),
    rbox(0.088, 0.006, 0.115, 0.008, -0.28, 0.611, -0.12, C.cream, { mat: 'fabric' }),

    // bath salt jars on the tray with brass lids
    cyl(0.034, 0.038, 0.06, -0.36, 0.626, 0.24, C.cream, { mat: 'gloss' }, 20),
    cyl(0.036, 0.036, 0.012, -0.36, 0.662, 0.24, C.brass, { mat: 'metal' }, 20),
    cyl(0.029, 0.032, 0.05, -0.3, 0.621, 0.28, C.sage, { mat: 'gloss' }, 20),
    cyl(0.03, 0.03, 0.01, -0.3, 0.651, 0.28, C.brass, { mat: 'metal' }, 20),

    // folded hand towel hooked over the near rim
    rbox(0.26, 0.02, 0.14, 0.008, 0.3, 0.578, 0.37, C.linen, { mat: 'fabric' }),
    rbox(0.26, 0.2, 0.018, 0.006, 0.3, 0.472, 0.431, C.linen, { mat: 'fabric' }),
    box(0.25, 0.012, 0.006, 0.3, 0.391, 0.441, C.blush),
  ],
})
