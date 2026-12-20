import { drain } from '../../plumbing'
import { C, box, cyl, defineModel, lathe, rbox, sphere, torus, tube } from '../../kit'

export default defineModel({
  id: 'pedestal-sink',
  name: '立柱盆',
  category: 'bathroom',
  tags: ['sink', 'basin', 'pedestal', '立柱盆', '洗手盆', '卫浴'],
  footprint: [0.53, 0.56],
  height: 0.915,
  placement: 'indoor',
  wallAlign: true,
  parts: [
    // pedestal foot
    cyl(0.198, 0.205, 0.028, 0, 0.014, 0, C.white, { mat: 'ceramic' }, 32),
    torus(0.188, 0.012, 0, 0.03, 0, C.white, { mat: 'ceramic', rot: [Math.PI / 2, 0, 0] }, 32),
    // tapered column
    cyl(0.112, 0.158, 0.6, 0, 0.33, 0, C.white, { mat: 'ceramic' }, 32),
    torus(0.113, 0.009, 0, 0.6, 0, C.cream, { mat: 'ceramic', rot: [Math.PI / 2, 0, 0] }, 28),
    // collar under basin
    cyl(0.168, 0.122, 0.055, 0, 0.657, 0, C.white, { mat: 'ceramic' }, 32),
    lathe([[0,0.681],[0.136,0.681],[0.16,0.686],[0.192,0.7],[0.228,0.731],
      [0.25,0.764],[0.263,0.802],[0.265,0.823],[0.259,0.832],[0.246,0.834],
      [0.237,0.83],[0.232,0.813],[0.216,0.781],[0.192,0.755],[0.158,0.737],
      [0.112,0.727],[0.045,0.72],[0,0.72]], 0, 0, 0.02, C.white, { mat: 'gloss' }, 0.94),
    ...drain(0, 0.72, 0.02, 0.027),
    rbox(0.392,0.052,0.111,0.014,0,0.808,-0.222,C.white,{mat:'gloss'}),
    // slim ceramic backsplash
    rbox(0.4, 0.05, 0.018, 0.008, 0, 0.847, -0.268, C.white, { mat: 'gloss' }),
    // faucet
    cyl(0.034, 0.037, 0.012, 0, 0.84, -0.215, C.brass, { mat: 'metal' }, 20),
    cyl(0.016, 0.021, 0.036, 0, 0.864, -0.215, C.brass, { mat: 'metal' }, 20),
    sphere(0.017, 0, 0.883, -0.215, C.brass, { mat: 'metal' }, 16),
    cyl(0.013, 0.013, 0.115, 0, 0.879, -0.157, C.brass, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 16),
    cyl(0.012, 0.012, 0.024, 0, 0.867, -0.105, C.brass, { mat: 'metal' }, 14),
    torus(0.016, 0.004, 0, 0.865, -0.105, C.brass, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 14),
    // single lever handle
    rbox(0.046, 0.012, 0.014, 0.005, 0.046, 0.879, -0.215, C.brass, { mat: 'metal' }),
    cyl(0.008, 0.008, 0.014, 0.028, 0.879, -0.215, C.brass, { mat: 'metal', rot: [0, 0, Math.PI / 2] }, 10),
    // supply lines and stops behind pedestal
    cyl(0.01, 0.01, 0.185, 0.14, 0.0975, -0.255, C.steel, { mat: 'metal' }, 10),
    cyl(0.01, 0.01, 0.185, -0.14, 0.0975, -0.255, C.steel, { mat: 'metal' }, 10),
    cyl(0.019, 0.019, 0.01, 0.14, 0.005, -0.255, C.steel, { mat: 'metal' }, 14),
    cyl(0.019, 0.019, 0.01, -0.14, 0.005, -0.255, C.steel, { mat: 'metal' }, 14),
    cyl(0.005, 0.005, 0.06, 0.14, 0.16, -0.255, C.steel, { mat: 'metal', rot: [0, 0, Math.PI / 2] }, 8),
    cyl(0.005, 0.005, 0.06, -0.14, 0.16, -0.255, C.steel, { mat: 'metal', rot: [0, 0, Math.PI / 2] }, 8),
    ...[-1, 1].map(side => tube([[side*0.14,0.18,-0.255], [side*0.14,0.29,-0.24],
      [side*0.094,0.59,-0.211], [side*0.061,0.782,-0.222]], 0.006, C.steel)),
    rbox(0.058, 0.01, 0.004, 0.002, 0, 0.8, -0.166, C.steel, { mat: 'metal' }),
    box(0.05, 0.004, 0.002, 0, 0.8, -0.1635, C.blackMetal),
    // aerator screen inside the spout tip
    cyl(0.0105, 0.0105, 0.003, 0, 0.8615, -0.105, '#6f7678', { mat: 'metal' }, 14),
    // pop-up drain rod behind the mixer
    cyl(0.0045, 0.0045, 0.03, -0.02, 0.888, -0.233, C.brass, { mat: 'metal' }, 8),
    sphere(0.008, -0.02, 0.907, -0.233, C.brass, { mat: 'metal' }, 10),
    // caulk bead around the pedestal foot and the backsplash top edge
    torus(0.204, 0.0045, 0, 0.0045, 0, '#d3cdc1', { mat: 'matte', rot: [Math.PI / 2, 0, 0] }, 32),
    box(0.404, 0.005, 0.014, 0, 0.8745, -0.269, '#d3cdc1', { mat: 'matte' }),
  ],
})
