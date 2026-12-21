import { C, box, cyl, defineModel, rbox } from '../../kit'

export default defineModel({
  id: 'monitor-27',
  name: '27 英寸办公显示器',
  category: 'office',
  tags: ['monitor', '27 inch', 'display', '显示器', '电脑屏幕', 'VESA'],
  footprint: [0.66, 0.24],
  height: 0.56,
  placement: 'indoor',
  parts: [
    // Weighted stand base with a shallow pressed lip and rubber pads.
    rbox(0.26, 0.018, 0.19, 0.035, 0, 0.019, 0.025, C.blackMetal, { mat: 'metal' }),
    rbox(0.23, 0.006, 0.16, 0.025, 0, 0.031, 0.025, C.graphite, { mat: 'matte' }),
    ...[-0.085, 0.085].flatMap((x) => [-0.035, 0.085].map((z) =>
      cyl(0.012, 0.012, 0.006, x, 0.006, z, C.ink, { mat: 'matte' }, 10))),
    // Tilt hinge and slim height-adjustable column.
    rbox(0.075, 0.045, 0.04, 0.012, 0, 0.064, -0.035, C.steel, { mat: 'metal' }),
    cyl(0.012, 0.012, 0.068, 0, 0.105, -0.055, C.blackMetal, { mat: 'metal' }, 16),
    cyl(0.018, 0.018, 0.018, 0, 0.157, -0.055, C.steel, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 16),
    rbox(0.12, 0.07, 0.012, 0.006, 0, 0.17, -0.044, C.blackMetal, { mat: 'metal' }),
    // Thin-bezel 27-inch panel, rear shell, edge rails and front glass.
    rbox(0.62, 0.37, 0.038, 0.018, 0, 0.361, -0.055, '#202529', { mat: 'matte' }),
    rbox(0.598, 0.345, 0.006, 0.008, 0, 0.362, -0.033, '#343b40', { mat: 'gloss' }),
    rbox(0.58, 0.327, 0.003, 0.006, 0, 0.365, -0.029, '#63747b', { mat: 'glass', opacity: 0.72 }),
    box(0.62, 0.008, 0.035, 0, 0.174, -0.055, C.blackMetal, { mat: 'metal' }),
    // Camera privacy switch, status light, buttons and discreet cable route.
    rbox(0.052, 0.009, 0.012, 0.004, 0, 0.548, -0.052, C.graphite, { mat: 'matte' }),
    cyl(0.003, 0.003, 0.004, 0, 0.548, -0.044, C.leafLight, { mat: 'emissive' }, 10),
    ...[-0.23, -0.2, -0.17].map((x) => cyl(0.004, 0.004, 0.003, x, 0.191, -0.033, C.steel, { mat: 'metal' }, 8)),
    cyl(0.004, 0.004, 0.22, 0.055, 0.086, -0.12, C.ink, { mat: 'matte', rot: [0.18, 0, 0.12] }, 8),
  ],
})
