import { C, box, defineModel } from '../../kit'
import type { Part } from '../../../editor/types'

/*
 * 广场大台阶：总宽 12m，6 级，踢面 0.15 / 踏面 0.35，两侧各 0.45m 厚矮墙。
 * 每级为整块长石台阶，另加 4cm 厚踏板、独立踢面板、通长黄铜包边和中间两道铜防滑条。
 * 矮墙高 0.98 + 7cm 压顶石 = 1.05；墙体与台阶均从 y=0 起，无悬空。
 */
const RISE = 0.15
const TREAD = 0.35
const STEPS = 6
const W = 12
const WALL_T = 0.45
const STEP_W = W - WALL_T * 2
const Z0 = 1.05
const RUN = STEPS * TREAD
const WALL_X = W / 2 - WALL_T / 2
const parts: Part[] = []

for (let i = 0; i < STEPS; i++) {
  const top = RISE * (i + 1)
  const front = Z0 - TREAD * i
  const z = front - TREAD / 2
  // A continuous concrete core supports the panels and their 4 mm joints.
  // Finish panels use staggered vertical seams.
  parts.push(box(STEP_W, top - 0.041, TREAD, 0, (top - 0.041)/2, z, C.concrete, { mat: 'stone' }))
  const panels = 9 + i % 2
  const width = STEP_W/panels
  for (let j = 0; j < panels; j++) {
    const x = (j - (panels-1)/2)*width
    parts.push(box(width-0.004,0.04,TREAD+0.01,x,top-0.02,z+0.005,j%3 ? C.stone : '#a4a29b',{ mat:'stone' }))
    parts.push(box(width-0.004,RISE-0.041,0.03,x,top-(RISE+0.041)/2,front-0.015,C.sand,{mat:'stone'}))
    parts.push(box(width-0.005,0.018,0.005,x,top-0.014,front+0.0125,C.brass,{mat:'metal'}))
  }
  for (const dz of [0.13, 0.25]) {
    parts.push(box(STEP_W - 0.12, 0.006, 0.018, 0, top + 0.003, front - dz, C.brass, { mat: 'metal' }))
  }
}

// 两侧矮墙、压顶石、外立面浅凹槽
for (const side of [-1, 1]) {
  const x = side * WALL_X
  parts.push(box(WALL_T, 0.98, 2.4, x, 0.49, 0, C.concrete, { mat: 'stone' }))
  parts.push(box(WALL_T + 0.04, 0.07, 2.44, x, 1.015, 0, C.stone, { mat: 'stone' }))
  for (const z of [-0.65, 0, 0.65]) {
    parts.push(box(0.008, 0.54, 0.5, side * 6.003, 0.55, z, C.graphite, { mat: 'stone' }))
  }
  parts.push(box(WALL_T + 0.02, 0.02, 0.03, x, 0.995, -1.19, C.stone, { mat: 'stone' }))
  parts.push(box(WALL_T + 0.02, 0.02, 0.03, x, 0.995, 1.19, C.stone, { mat: 'stone' }))
}

// 前沿基座与台阶端部的收边石
parts.push(box(W, 0.05, 0.12, 0, 0.025, Z0 + 0.06, C.concrete, { mat: 'stone' }))
parts.push(box(W, 0.05, 0.12, 0, 0.025, Z0 - RUN - 0.06, C.concrete, { mat: 'stone' }))

parts.push(box(11.1,.12,0.15,0,0.9-.06,-1.125,C.concrete,{mat:'stone'}))
export default defineModel({
  id: 'stair-public',
  name: '广场大台阶',
  category: 'structure',
  tags: ['stairs', 'public steps', 'plaza', '台阶', '广场', '大台阶'],
  footprint: [12.04, 2.44],
  height: 1.05,
  placement: 'outdoor',
  stairs:{rise:RISE*STEPS,risers:STEPS,going:TREAD,clearWidth:11.1,parallelRuns:true,
    opening:{x:0,z:0,w:12,d:2.4},
    walk:[[0,0,1.65],...Array.from({length:STEPS},(_,i):[number,number,number]=>[0,RISE*(i+1),Z0-TREAD*(i+.5)]),[0,RISE*STEPS,-1.65]],
  },
  parts,
})
