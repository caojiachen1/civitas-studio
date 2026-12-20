import { box, defineModel } from '../../kit'
import { lacquer, metal, oven, reveal } from '../../millwork'

export default defineModel({
  id: 'tall-cabinet', name: '高柜食橱', category: 'kitchen',
  tags: ['kitchen', 'pantry', 'tall cabinet', '高柜', '食橱', '储物柜'],
  footprint: [0.7,0.65], height: 2.2, placement: 'indoor', wallAlign: true,
  parts: [
    box(0.694, 0.09, 0.51, 0, 0.045, -0.042, reveal),
    box(0.696, 2.11, 0.586, 0, 1.145, -0.032, reveal),
    ...[-1,1].map(s=>box(0.002,2.105,0.604,s*0.349,1.145,-0.023,lacquer)),
    ...Array.from({length:30},(_,i)=>box(0.014,0.044,0.003,(i-14.5)*0.021,0.048,0.214,'#090909',metal)),
    ...oven(0.696,0,1.1625,0.267),
    ...[[0.093,0.46],[0.48,0.856],[1.466,2.196]].flatMap(([bottom,top]) => [
      box(0.696,top-bottom,0.021,0,(top+bottom)/2,0.2715,lacquer),
      box(0.692,0.011,0.019,0,top-0.006,0.285,'#585759',metal),
      box(0.696,0.003,0.014,0,top+0.0015,0.269,'#777679',metal),
    ]),
  ],
})
