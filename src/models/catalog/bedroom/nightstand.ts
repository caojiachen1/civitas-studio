import { C, box, cyl, defineModel, lathe, rbox, sphere, torus } from '../../kit'

export default defineModel({
  id: 'nightstand',
  name: '床头柜',
  category: 'bedroom',
  tags: ['nightstand', 'bedside table', '床头柜', '卧室', 'oak', 'lamp'],
  footprint: [0.5, 0.45],
  height: 0.878,
  placement: 'indoor',
  wallAlign: true,
  parts: [
    // Tapered legs
    cyl(0.02, 0.012, 0.1, -0.21, 0.05, -0.19, C.walnut, { mat: 'wood' }, 10),
    cyl(0.02, 0.012, 0.1, 0.21, 0.05, -0.19, C.walnut, { mat: 'wood' }, 10),
    cyl(0.02, 0.012, 0.1, -0.21, 0.05, 0.16, C.walnut, { mat: 'wood' }, 10),
    cyl(0.02, 0.012, 0.1, 0.21, 0.05, 0.16, C.walnut, { mat: 'wood' }, 10),

    // Carcass with an open lower shelf
    box(0.03, 0.285, 0.4, -0.215, 0.2625, -0.02, C.oak, { mat: 'wood' }),
    box(0.03, 0.285, 0.4, 0.215, 0.2625, -0.02, C.oak, { mat: 'wood' }),
    box(0.4, 0.285, 0.018, 0, 0.2625, -0.211, C.oak, { mat: 'wood' }),
    box(0.43, 0.025, 0.4, 0, 0.1325, -0.02, C.oak, { mat: 'wood' }),
    box(0.43, 0.02, 0.4, 0, 0.245, -0.02, C.oak, { mat: 'wood' }),
    box(0.43, 0.15, 0.39, 0, 0.33, -0.02, C.oak, { mat: 'wood' }),

    // Drawer face with brass knob
    rbox(0.4, 0.115, 0.014, 0.006, 0, 0.33, 0.188, '#b9905f', { mat: 'wood' }),
    box(0.34, 0.003, 0.004, 0, 0.277, 0.196, '#8f6d44', { mat: 'wood' }),
    cyl(0.02, 0.02, 0.008, 0, 0.33, 0.199, C.brass, { mat: 'metal', rot: [Math.PI / 2, 0, 0] }, 18),
    sphere(0.011, 0, 0.33, 0.207, C.brass, { mat: 'metal' }, 14),

    // Top slab and objects on the open shelf
    rbox(0.5, 0.028, 0.43, 0.008, 0, 0.419, -0.005, '#b9905f', { mat: 'wood' }),
    box(0.18, 0.022, 0.13, 0.09, 0.156, 0.01, C.navy, { mat: 'matte', rot: [0, 0.08, 0] }),
    box(0.17, 0.02, 0.12, 0.09, 0.177, 0.012, C.terracotta, { mat: 'matte', rot: [0, -0.06, 0] }),
    box(0.17, 0.02, 0.12, 0.12, 0.443, 0.0, C.navy, { mat: 'matte', rot: [0, 0.06, 0] }),
    box(0.16, 0.018, 0.11, 0.12, 0.462, 0.004, C.terracotta, { mat: 'matte', rot: [0, -0.04, 0] }),

    // Open linen shade with rolled edges, socket and ceramic lamp body.
    lathe([[0,0],[0.063,0],[0.069,0.012],[0.073,0.079],[0.067,0.116],[0.043,0.146],[0.031,0.153],[0.03,0.186],[0,0.186]],-0.092,0.433,-0.058,C.cream),
    cyl(0.01,0.01,0.102,-0.092,0.67,-0.058,C.brass,{mat:'metal'},20),
    sphere(0.035,-0.092,0.74,-0.058,'#f4e6d0',{mat:'emissive'},24),
    lathe([[0.133,0],[0.104,0.199],[0.101,0.199],[0.13,0],[0.133,0]],-0.092,0.676,-0.058,C.linen,{mat:'fabric'}),
    ...[0,1].map(i => torus(0.132-0.029*i,0.003,-0.092,0.679+0.196*i,-0.058,C.brass,{mat:'metal',rot:[Math.PI/2,0,0]},48)),

    // drawer shadow gaps, back panel cable hole and top edge band
    box(0.004, 0.115, 0.006, -0.202, 0.33, 0.188, '#6f5236', { mat: 'wood' }),
    box(0.004, 0.115, 0.006, 0.202, 0.33, 0.188, '#6f5236', { mat: 'wood' }),
    cyl(0.028, 0.028, 0.012, -0.08, 0.32, -0.214, C.ink, { mat: 'matte', rot: [Math.PI / 2, 0, 0] }, 16),
    box(0.5, 0.006, 0.012, 0, 0.404, 0.205, '#8f6d44', { mat: 'wood' }),
    sphere(0.005, 0.18, 0.442, 0.06, C.brass, { mat: 'metal' }, 8),

    box(0.4, 0.004, 0.005, 0, 0.3895, 0.197, '#7d5c38', { mat: 'wood' }),
    box(0.4, 0.006, 0.008, 0, 0.1325, 0.181, '#8f6d44', { mat: 'wood' }),
    box(0.164, 0.014, 0.006, 0.09, 0.156, 0.076, '#e9e0d2', { mat: 'matte', rot: [0, 0.08, 0] }),
    box(0.154, 0.012, 0.006, 0.09, 0.177, 0.077, '#e9e0d2', { mat: 'matte', rot: [0, -0.06, 0] }),
  ],
})
