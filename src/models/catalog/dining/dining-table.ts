import { C, box, cyl, defineModel, lathe, prism, rbox, tube } from '../../kit'

const LEG_X = [-0.62, 0.62]
const APRON_CORNERS: [number, number][] = [
  [-0.75, 0.418],
  [0.75, 0.418],
  [-0.75, -0.418],
  [0.75, -0.418],
]
const SIDE_PLATES: [number, number][] = [
  [-0.826, -0.28],
  [-0.826, 0.28],
  [0.826, -0.28],
  [0.826, 0.28],
]

export default defineModel({
  id: 'dining-table',
  name: '六人餐桌',
  category: 'dining',
  tags: ['dining', 'table', 'six seat', '餐桌', '长桌', '橡木'],
  footprint: [1.8, 0.95],
  height: 1.24,
  placement: 'indoor',
  parts: [
    // thick rounded oak top
    rbox(1.8, 0.075, 0.95, 0.024, 0, 0.7225, 0, C.birch, { mat: 'wood' }),
    // walnut edge banding under the top and a fine brass inlay on the rim
    rbox(1.74, 0.016, 0.014, 0.005, 0, 0.68, 0.468, C.walnut, { mat: 'wood' }),
    rbox(1.74, 0.016, 0.014, 0.005, 0, 0.68, -0.468, C.walnut, { mat: 'wood' }),
    rbox(0.014, 0.016, 0.86, 0.005, -0.893, 0.68, 0, C.walnut, { mat: 'wood' }),
    rbox(0.014, 0.016, 0.86, 0.005, 0.893, 0.68, 0, C.walnut, { mat: 'wood' }),
    box(1.73, 0.002, 0.004, 0, 0.7605, 0.4715, C.brass, { mat: 'metal' }),
    box(1.73, 0.002, 0.004, 0, 0.7605, -0.4715, C.brass, { mat: 'metal' }),

    // aprons with beading and brass corner bolts
    box(1.62, 0.07, 0.03, 0, 0.645, 0.4, C.walnut, { mat: 'wood' }),
    box(1.62, 0.07, 0.03, 0, 0.645, -0.4, C.walnut, { mat: 'wood' }),
    box(0.03, 0.07, 0.76, -0.81, 0.645, 0, C.walnut, { mat: 'wood' }),
    box(0.03, 0.07, 0.76, 0.81, 0.645, 0, C.walnut, { mat: 'wood' }),
    box(1.62, 0.006, 0.004, 0, 0.613, 0.416, C.brass, { mat: 'metal' }),
    box(1.62, 0.006, 0.004, 0, 0.613, -0.416, C.brass, { mat: 'metal' }),
    ...APRON_CORNERS.map(([x, z]) =>
      cyl(0.011, 0.011, 0.008, x, 0.648, z, C.brass, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 12),
    ),

    // sculptural tapered trestle legs
    ...LEG_X.flatMap((x) => [
      prism(
        [
          [-0.16, 0],
          [0.16, 0],
          [0.1, 0.62],
          [-0.1, 0.62],
        ],
        0.72,
        x,
        0,
        0,
        C.oak,
        { mat: 'wood' },
      ),
      box(0.34, 0.028, 0.74, x, 0.014, 0, C.walnut, { mat: 'wood' }),
      box(0.24, 0.032, 0.74, x, 0.638, 0, C.walnut, { mat: 'wood' }),
      box(0.036, 0.15, 0.05, x - 0.13, 0.56, 0.36, C.walnut, { mat: 'wood', rot: [0.32, 0, 0] }),
      box(0.036, 0.15, 0.05, x + 0.13, 0.56, -0.36, C.walnut, { mat: 'wood', rot: [-0.32, 0, 0] }),
      // brass glide caps on the foot plate
      cyl(0.022, 0.022, 0.01, x - 0.13, 0.033, 0.34, C.brass, { mat: 'metal' }, 14),
      cyl(0.022, 0.022, 0.01, x + 0.13, 0.033, -0.34, C.brass, { mat: 'metal' }, 14),
    ]),
    // brass joint plates on the outer apron faces
    ...SIDE_PLATES.map(([x, z]) => rbox(0.008, 0.05, 0.05, 0.003, x, 0.645, z, C.brass, { mat: 'metal' })),

    // stretcher with brass inlay
    box(1.02, 0.075, 0.11, 0, 0.26, 0, C.walnut, { mat: 'wood' }),
    box(0.98, 0.005, 0.004, 0, 0.3, 0.057, C.brass, { mat: 'metal' }),
    box(0.14, 0.03, 0.13, -0.62, 0.26, 0, C.walnut, { mat: 'wood' }),
    box(0.14, 0.03, 0.13, 0.62, 0.26, 0, C.walnut, { mat: 'wood' }),

    // linen runner with woven stripes
    rbox(0.44, 0.004, 0.9, 0.01, 0, 0.7625, 0, C.linen, { mat: 'fabric' }),
    box(0.44, 0.002, 0.012, 0, 0.765, 0.22, C.sand),
    box(0.44, 0.002, 0.012, 0, 0.765, -0.22, C.sand),

    lathe([[0,0],[0.055,0],[0.062,0.005],[0.081,0.038],[0.088,0.08],[0.083,0.119],[0.063,0.148],
      [0.036,0.173],[0.029,0.205],[0.03,0.22],[0.025,0.22],[0.024,0.206],[0.029,0.17],[0.058,0.14],[0.079,0.106],[0.075,0.045],[0,0.012]],0,0.765,0,'#e8e3d7'),
    ...[-2,-1,0,1,2].flatMap(i => {
      const x = i*0.071, y = 1.21 - Math.abs(i)*0.045, z = 0.074*Math.sin(i*2.13)
      return [
        tube([[0,0.92,0],[x*0.11,0.991,z*0.12],[x*0.7,y-0.08,z*0.81],[x,y,z]],0.0024,C.leafDeep,{mat:'matte'}),
        ...Array.from({length:7},(_,j) => {
          const sign = j%2 ? -1 : 1, t = (j+3)/9
          return prism([[0,0],[0.018,0.014],[0.045,0.016],[0.073,0.004],[0.045,-0.01],[0.017,-0.011]],
            0.001, x*t, y-0.114+0.018*j,z*t, j%3 ? C.leaf : C.leafDeep,
            {mat:'foliage',rot:[0.52*j, i*1.62 + sign*1.5, 0.41]})
        }),
      ]
    }),
    // Place settings with raised rims, hollow bowls and thin-walled tumblers.
    ...[-1,1].flatMap(s => [-1,1].flatMap(t => {
      const x=s*0.471, z=t*0.286
      return [
        lathe([[0,0],[0.069,0],[0.071,0.004],[0.107,0.009],[0.134,0.019],[0.135,0.022],[0.129,0.023],[0.094,0.011],[0,0.008]],x,0.76,z,C.cream),
        lathe([[0,0],[0.039,0],[0.042,0.005],[0.067,0.018],[0.081,0.036],[0.085,0.053],[0.082,0.055],[0.078,0.039],[0.064,0.021],[0.042,0.011],[0,0.008]],x,0.769,z,C.white),
        lathe([[0,0],[0.033,0],[0.036,0.094],[0.034,0.094],[0.031,0.008],[0,0.008]],x+s*0.138,0.76,z*0.388,C.glass,{mat:'glass'}),
        ...[-1,1].map(k => rbox(0.014,0.006,0.2,0.002,x+k*0.169,0.764,z,C.steel,{mat:'metal'})),
        rbox(0.08,0.009,0.19,0.004,x+s*0.252,0.765,z,C.linen,{mat:'fabric'}),
      ]
    })),

    // under-top joinery blocks and foot-plate fixing screws
    ...LEG_X.flatMap((x) => [
      box(0.09, 0.02, 0.09, x, 0.675, 0.355, C.walnut, { mat: 'wood' }),
      box(0.09, 0.02, 0.09, x, 0.675, -0.355, C.walnut, { mat: 'wood' }),
      cyl(0.012, 0.012, 0.006, x, 0.014, 0.373, C.brass, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 12),
      cyl(0.012, 0.012, 0.006, x, 0.014, -0.373, C.brass, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 12),
    ]),
  ],
})
