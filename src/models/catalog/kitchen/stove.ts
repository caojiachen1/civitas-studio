import { box, cyl, defineModel, torus } from '../../kit'
import { lacquer, marble, metal, oven, reveal, stone } from '../../millwork'

export default defineModel({
  id: 'stove', name: '灶台烤箱', category: 'kitchen',
  tags: ['kitchen', 'stove', 'range', 'oven', '灶台', '烤箱', '燃气灶'],
  footprint: [0.8, 0.65], height: 0.936, placement: 'indoor', wallAlign: true,
  parts: [
    box(0.794, 0.09, 0.51, 0, 0.045, -0.042, reveal),
    box(0.796, 0.78, 0.586, 0, 0.48, -0.032, reveal),
    box(0.796, 0.161, 0.02, 0, 0.174, 0.271, lacquer),
    ...oven(0.796, 0, 0.56, 0.267),
    box(0.8, 0.03, 0.65, 0, 0.885, 0, marble, stone),
    box(0.736, 0.008, 0.52, 0, 0.904, 0, '#161719', { mat:'gloss' }),
    ...[-1,1].flatMap(s => [-1,1].flatMap(t => [
      cyl(0.052,0.061,0.017,s*0.188,0.9165,t*0.123,reveal,metal,32),
      torus(0.078,0.005,s*0.188,0.92,t*0.123,lacquer,{mat:'metal',rot:[Math.PI/2,0,0]},40),
      box(0.193,0.011,0.009,s*0.188,0.9305,t*0.123,reveal,metal),
      box(0.009,0.011,0.193,s*0.188,0.9305,t*0.123,reveal,metal),
    ])),
  ],
})
