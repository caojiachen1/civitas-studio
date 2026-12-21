import { C, box, cyl, defineModel, rbox } from '../../kit'

export default defineModel({
  id: 'mobile-pedestal',
  name: '三抽移动办公柜',
  category: 'office',
  tags: ['mobile pedestal', 'filing cabinet', 'drawer unit', '活动柜', '办公抽屉柜', '滚轮柜'],
  footprint: [0.43, 0.58],
  height: 0.62,
  placement: 'indoor',
  parts: [
    // Powder-coated case and top cap.
    rbox(0.41, 0.54, 0.56, 0.025, 0, 0.31, 0, '#b8b7b0', { mat: 'metal' }),
    rbox(0.43, 0.025, 0.58, 0.014, 0, 0.588, 0, C.stone, { mat: 'matte' }),
    rbox(0.37, 0.48, 0.018, 0.01, 0, 0.316, 0.29, '#d5d3cc', { mat: 'metal' }),
    // Three equal drawers with shadow gaps and recessed pulls.
    ...[0.14, 0.315, 0.49].flatMap((y, i) => [
      rbox(0.355, 0.157, 0.024, 0.012, 0, y, 0.302, i === 2 ? '#c8c7c0' : '#dedcd5', { mat: 'metal' }),
      rbox(0.105, 0.018, 0.012, 0.006, 0, y + 0.018, 0.318, C.graphite, { mat: 'metal' }),
      box(0.026, 0.003, 0.002, 0, y + 0.018, 0.325, C.steel, { mat: 'metal' }),
      cyl(0.006, 0.006, 0.004, 0.145, y + 0.018, 0.317, C.blackMetal, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 10),
    ]),
    // Reinforced bottom pan and four swivelling casters.
    rbox(0.35, 0.035, 0.49, 0.008, 0, 0.055, 0, C.blackMetal, { mat: 'metal' }),
    ...[-0.145, 0.145].flatMap((x) => [-0.2, 0.2].flatMap((z) => [
      rbox(0.045, 0.042, 0.045, 0.008, x, 0.03, z, C.graphite, { mat: 'metal' }),
      cyl(0.026, 0.026, 0.03, x, 0.018, z, C.ink, { mat: 'matte', rot: [Math.PI / 2, 0, 0] }, 16),
      cyl(0.006, 0.006, 0.034, x + 0.025, 0.04, z, C.steel, { mat: 'metal', rot: [0, 0, Math.PI / 2] }, 10),
    ])),
    // Central lock core and restrained maker badge.
    cyl(0.009, 0.009, 0.006, -0.13, 0.49, 0.318, C.brass, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 12),
    box(0.11, 0.035, 0.002, 0.13, 0.555, 0.315, C.steel, { mat: 'metal' }),
    box(0.07, 0.003, 0.003, 0.13, 0.555, 0.317, C.ink, { mat: 'matte' }),
  ],
})
