import { C, box, cyl, defineModel, lathe, rbox, torus } from '../../kit'

export default defineModel({
  id: 'toilet',
  name: '马桶',
  category: 'bathroom',
  tags: ['toilet', 'wc', '马桶', '坐便器', '卫浴'],
  footprint: [0.42, 0.72],
  height: 0.78,
  placement: 'indoor',
  wallAlign: true,
  parts: [
    // A continuous vitreous china shell sweeps from the waste trap up to the lip.
    lathe([[0,0],[0.105,0],[0.111,0.008],[0.111,0.026],[0.098,0.09],[0.096,0.16],
      [0.11,0.205],[0.145,0.241],[0.17,0.285],[0.186,0.334],[0.192,0.384],
      [0.191,0.391],[0.187,0.396],[0.15,0.396],[0.146,0.392],[0.142,0.336],
      [0.117,0.292],[0.069,0.247],[0.053,0.224],[0.049,0.179],[0,0.179]],
      0,0,0.096,C.white,{mat:'ceramic'},1.34),
    rbox(0.231,0.369,0.292,0.052,0,0.1845,-0.151,C.white,{mat:'ceramic'}),
    rbox(0.32,0.07,0.171,0.029,0,0.361,-0.155,C.white,{mat:'ceramic'}),
    lathe([[0.134,0.402],[0.177,0.402],[0.185,0.408],[0.185,0.419],[0.18,0.425],
      [0.154,0.425],[0.131,0.418],[0.127,0.411],[0.134,0.402]],
      0,0,0.096,C.white,{mat:'gloss'},1.34),
    lathe([[0,0.429],[0.178,0.429],[0.186,0.433],[0.186,0.442],[0.18,0.447],
      [0.14,0.45],[0.06,0.452],[0,0.452]], 0,0,0.096,C.white,{mat:'gloss'},1.34),
    ...[-1,1].flatMap(side => [
      ...[-0.05,0.225].map(z => cyl(0.011,0.011,0.006,side*0.125,0.399,z,C.cream)),
      cyl(0.021,0.021,0.011,side*0.08,0.401,-0.136,C.steel,{mat:'metal'}),
      cyl(0.009,0.009,0.028,side*0.08,0.416,-0.136,C.steel,{mat:'metal'}),
      cyl(0.013,0.013,0.094,side*0.08,0.43,-0.136,C.brass,{mat:'metal',rot:[0,0,Math.PI/2]}),
      rbox(0.054,0.016,0.051,0.007,side*0.08,0.436,-0.111,C.white,{mat:'gloss'}),
    ]),
    // tank body and joint
    rbox(0.3, 0.05, 0.1, 0.02, 0, 0.365, -0.205, C.white, { mat: 'ceramic' }),
    rbox(0.37, 0.38, 0.15, 0.03, 0, 0.55, -0.27, C.white, { mat: 'ceramic' }),
    rbox(0.39, 0.028, 0.168, 0.02, 0, 0.754, -0.27, C.white, { mat: 'gloss' }),
    // tank lid seams and side bolt covers
    box(0.372, 0.006, 0.004, 0, 0.69, -0.194, C.cream),
    box(0.376, 0.004, 0.004, 0, 0.741, -0.19, '#d5d1c7'),
    cyl(0.014, 0.014, 0.004, -0.186, 0.45, -0.27, C.brass, { mat: 'metal', rot: [0, 0, Math.PI / 2] }, 12),
    cyl(0.014, 0.014, 0.004, 0.186, 0.45, -0.27, C.brass, { mat: 'metal', rot: [0, 0, Math.PI / 2] }, 12),
    // dual flush buttons
    cyl(0.043, 0.043, 0.012, -0.052, 0.774, -0.27, C.brass, { mat: 'metal' }, 24),
    cyl(0.043, 0.043, 0.012, 0.052, 0.774, -0.27, C.brass, { mat: 'metal' }, 24),
    torus(0.043, 0.0045, -0.052, 0.774, -0.27, C.graphite, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 24),
    torus(0.043, 0.0045, 0.052, 0.774, -0.27, C.graphite, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 24),
    // supply valve, braided hose and stop
    cyl(0.012, 0.012, 0.19, 0.15, 0.095, -0.34, C.steel, { mat: 'metal' }, 12),
    cyl(0.019, 0.019, 0.01, 0.15, 0.005, -0.34, C.steel, { mat: 'metal' }, 16),
    cyl(0.006, 0.006, 0.07, 0.15, 0.19, -0.34, C.steel, { mat: 'metal', rot: [0, 0, Math.PI / 2] }, 10),
    rbox(0.03, 0.012, 0.012, 0.006, 0.185, 0.19, -0.34, C.brass, { mat: 'metal' }),
    cyl(0.026, 0.026, 0.008, 0.15, 0.19, -0.353, C.steel, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 16),
    cyl(0.006, 0.006, 0.17, 0.14, 0.275, -0.33, C.steel, { mat: 'metal', rot: [0.25, 0, 0.12] }, 10),
    cyl(0.012, 0.012, 0.02, 0.144, 0.362, -0.335, C.brass, { mat: 'metal' }, 12),
    // chrome floor escutcheon at the supply stop
    cyl(0.022, 0.024, 0.008, 0.15, 0.004, -0.34, C.steel, { mat: 'metal' }, 16),
  ],
})
