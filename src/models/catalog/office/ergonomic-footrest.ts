import { C, box, defineModel, rbox } from '../../kit'

export default defineModel({
  id: 'ergonomic-footrest',
  name: '可调节办公脚踏',
  category: 'office',
  tags: ['footrest', 'ergonomic', 'adjustable', '脚踏', '办公脚凳', '人体工学'],
  footprint: [0.48, 0.34],
  height: 0.19,
  placement: 'indoor',
  parts: [
    // Wide non-slip base and four high-friction feet.
    rbox(0.46, 0.022, 0.32, 0.055, 0, 0.023, 0, C.graphite, { mat: 'matte' }),
    ...[-0.175, 0.175].flatMap((x) => [-0.105, 0.105].map((z) =>
      rbox(0.065, 0.012, 0.06, 0.012, x, 0.01, z, C.ink, { mat: 'matte' }))),
    // Ratcheting side arms and pivot caps.
    ...[-1, 1].flatMap((side) => [
      rbox(0.04, 0.11, 0.055, 0.012, side * 0.18, 0.077, -0.065, C.blackMetal, { mat: 'metal', rot: [0.14, 0, side * -0.12] }),
      rbox(0.035, 0.09, 0.05, 0.01, side * 0.18, 0.084, 0.075, C.blackMetal, { mat: 'metal', rot: [-0.12, 0, side * 0.12] }),
      box(0.008, 0.012, 0.012, side * 0.205, 0.08, 0.005, C.brass, { mat: 'metal' }),
    ]),
    // Broad inclined platform with molded ribs and a contrasting edge.
    rbox(0.42, 0.045, 0.29, 0.032, 0, 0.135, 0.005, C.ink, { mat: 'matte', rot: [-0.16, 0, 0] }),
    rbox(0.39, 0.018, 0.26, 0.026, 0, 0.164, 0.006, '#4b5154', { mat: 'matte', rot: [-0.16, 0, 0] }),
    ...[-0.09, -0.045, 0, 0.045, 0.09].map((z) =>
      rbox(0.34, 0.008, 0.012, 0.005, 0, 0.176 - z * 0.16, z, C.graphite, { mat: 'matte', rot: [-0.16, 0, 0] })),
    box(0.35, 0.005, 0.008, 0, 0.17, 0.125, C.steel, { mat: 'metal' }),
  ],
})
