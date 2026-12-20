import { drain } from '../../plumbing'
import { C, box, cyl, defineModel, lathe, rbox, sphere, torus, tube } from '../../kit'

const PORCELAIN = '#f1eee6'

export default defineModel({
  id: 'laundry-sink',
  name: '洗衣池',
  category: 'laundry',
  tags: ['laundry sink', 'utility sink', 'deep basin', '洗衣池', '洗衣房', '水槽', '家务'],
  footprint: [0.75, 0.6],
  height: 1.13,
  placement: 'indoor',
  wallAlign: true,
  parts: [
    // brass levelling feet and lower shelf
    cyl(0.018, 0.022, 0.115, -0.32, 0.0575, 0.19, C.brass, { mat: 'metal' }, 14),
    cyl(0.018, 0.022, 0.115, 0.32, 0.0575, 0.19, C.brass, { mat: 'metal' }, 14),
    cyl(0.018, 0.022, 0.115, -0.32, 0.0575, -0.22, C.brass, { mat: 'metal' }, 14),
    cyl(0.018, 0.022, 0.115, 0.32, 0.0575, -0.22, C.brass, { mat: 'metal' }, 14),
    rbox(0.68, 0.03, 0.5, 0.006, 0, 0.13, -0.03, C.oak, { mat: 'wood' }),

    // open carcass: sides, back, top and a centre divider
    rbox(0.03, 0.56, 0.52, 0.006, -0.345, 0.42, -0.03, C.cream, { mat: 'matte' }),
    rbox(0.03, 0.56, 0.52, 0.006, 0.345, 0.42, -0.03, C.cream, { mat: 'matte' }),
    rbox(0.69, 0.56, 0.012, 0.004, 0, 0.42, -0.283, C.cream, { mat: 'matte' }),
    rbox(0.72, 0.03, 0.54, 0.006, 0, 0.715, -0.03, C.cream, { mat: 'matte' }),
    rbox(0.02, 0.53, 0.5, 0.004, 0.015, 0.425, -0.03, C.cream, { mat: 'matte' }),
    rbox(0.3, 0.02, 0.48, 0.004, 0.195, 0.35, -0.03, C.oak, { mat: 'wood' }),

    // left cabinet door with shaker frame and brass knob
    rbox(0.33, 0.5, 0.022, 0.006, -0.155, 0.42, 0.238, C.oak, { mat: 'wood' }),
    box(0.29, 0.008, 0.004, -0.155, 0.652, 0.251, C.walnut),
    box(0.29, 0.008, 0.004, -0.155, 0.188, 0.251, C.walnut),
    box(0.008, 0.45, 0.004, -0.292, 0.42, 0.251, C.walnut),
    box(0.008, 0.45, 0.004, -0.018, 0.42, 0.251, C.walnut),
    cyl(0.011, 0.011, 0.024, -0.05, 0.52, 0.261, C.brass, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 14),
    cyl(0.017, 0.017, 0.006, -0.05, 0.52, 0.252, C.brass, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 16),
    rbox(0.7, 0.03, 0.02, 0.004, -0.02, 0.685, 0.235, C.oak, { mat: 'wood' }),

    // stone top and upstand
    rbox(0.75, 0.04, 0.6, 0.012, 0, 0.75, 0, C.stone, { mat: 'stone' }),
    rbox(0.75, 0.07, 0.018, 0.005, 0, 0.805, -0.291, C.stone, { mat: 'stone' }),

    // A deep open tub with a fluted apron and a drain directly over the trap.
    rbox(0.59,0.034,0.443,0.011,0,0.787,0.03,PORCELAIN,{mat:'gloss'}),
    ...[-1,1].flatMap(side => [
      rbox(0.036,0.195,0.39,0.009,side*0.277,0.875,0.03,PORCELAIN,{mat:'gloss'}),
      rbox(0.59,0.195,0.036,0.009,0,0.875,0.03+side*0.208,PORCELAIN,{mat:'gloss'}),
      rbox(0.6,0.021,0.044,0.008,0,0.972,0.03+side*0.208,PORCELAIN,{mat:'gloss'}),
      rbox(0.044,0.021,0.378,0.008,side*0.278,0.972,0.03,PORCELAIN,{mat:'gloss'}),
    ]),
    ...Array.from({length:16},(_,i) => rbox(0.016,0.143,0.008,0.004,(i-7.5)*0.034,0.87,0.257,PORCELAIN,{mat:'gloss'})),
    ...drain(0.19,0.804,-0.06,0.033),
    rbox(0.064,0.009,0.004,0.002,0,0.935,-0.159,C.steel,{mat:'metal'}),
    // Mixer clears the back rim even when turned toward the apron.
    cyl(0.018,0.027,0.255,-0.172,0.8975,-0.238,C.blackMetal,{mat:'metal'},24),
    tube([[-0.172,1.02,-0.238],[-0.172,1.073,-0.238],[-0.16,1.108,-0.219],
      [-0.136,1.116,-0.17],[-0.074,1.116,-0.046],[-0.066,1.1,-0.027],[-0.066,1.062,-0.027]],
      0.012,C.blackMetal),
    cyl(0.016,0.016,0.032,-0.066,1.058,-0.027,C.blackMetal,{mat:'metal'},24),
    cyl(0.016,0.016,0.007,-0.066,1.04,-0.027,C.brass,{mat:'metal'},24),
    cyl(0.012,0.012,0.064,-0.139,0.981,-0.238,C.blackMetal,{mat:'metal',rot:[0,0,Math.PI/2]},16),
    rbox(0.012,0.083,0.014,0.005,-0.108,1.013,-0.238,C.brass,{mat:'metal'}),

    // soap dish and bar on the narrow counter return
    rbox(0.065, 0.008, 0.09, 0.015, -0.335, 0.774, 0.04, C.stone, { mat: 'stone' }),
    rbox(0.045, 0.012, 0.065, 0.01, -0.335, 0.784, 0.04, C.cream, { mat: 'matte' }),

    // exposed chrome P-trap in the open bay
    cyl(0.016, 0.016, 0.194, 0.19, 0.645, -0.06, C.steel, { mat: 'metal' }, 16),
    cyl(0.032, 0.032, 0.1, 0.19, 0.5, -0.06, C.steel, { mat: 'metal' }, 16),
    tube([[0.19,0.466,-0.06],[0.19,0.418,-0.06],[0.19,0.401,-0.093],
      [0.19,0.444,-0.144],[0.19,0.445,-0.205],[0.19,0.445,-0.276]],0.014,C.steel),
    cyl(0.021, 0.021, 0.022, 0.19, 0.445, -0.245, C.steel, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 16),
    cyl(0.028, 0.028, 0.008, 0.19, 0.445, -0.276, C.steel, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 16),

    // galvanised bucket in the open bay under the mid shelf
    lathe([[0,0.145],[0.076,0.145],[0.086,0.31],[0.083,0.31],[0.073,0.149],[0,0.149]],0.19,0,-0.03,C.steel,{mat:'metal'}),
    torus(0.086, 0.005, 0.19, 0.31, -0.03, C.graphite, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 24),
    box(0.09, 0.024, 0.004, 0.19, 0.25, 0.0545, C.cream, { mat: 'matte' }),
    // scrub brush resting on the basin floor
    rbox(0.12, 0.02, 0.055, 0.012, -0.12, 0.826, 0.05, C.birch, { mat: 'wood' }),
    box(0.1, 0.012, 0.04, -0.12, 0.81, 0.05, C.graphite, { mat: 'matte' }),
    // door hinges, mixer escutcheon and hot / cold index dots
    rbox(0.014, 0.05, 0.026, 0.005, -0.318, 0.24, 0.244, C.graphite, { mat: 'metal' }),
    rbox(0.014, 0.05, 0.026, 0.005, -0.318, 0.6, 0.244, C.graphite, { mat: 'metal' }),
    torus(0.03, 0.006, -0.172, 0.774, -0.238, C.brass, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 20),
    sphere(0.005, -0.224, 0.773, -0.24, C.red, { mat: 'gloss' }, 8),
    sphere(0.005, -0.21, 0.773, -0.24, C.water, { mat: 'gloss' }, 8),
  ],
})
