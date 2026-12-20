import { box, cyl, defineModel } from '../../kit'
import { lacquer, metal, reveal, steel, wetTop } from '../../millwork'

export default defineModel({
  id: 'sink-unit', name: '水槽柜', category: 'kitchen',
  tags: ['kitchen', 'sink', 'faucet', '水槽', '洗菜盆', '水龙头'],
  tap: [0.025, -0.216, 0.036],
  basin: [0.025, 0.029, 0.54, 0.36],
  worktop: 0.9, footprint: [1.2, 0.65], height: 1.402, placement: 'indoor', wallAlign: true,
  parts: [
    ...wetTop(1.2, 0.65, 0.025, 0.029, 0.9, 1),
    box(1.194, 0.09, 0.51, 0, 0.045, -0.042, reveal),
    box(1.196, 0.78, 0.018, 0, 0.48, -0.316, lacquer),
    box(1.196, 0.78, 0.018, 0, 0.48, 0.258, reveal),
    box(1.162, 0.018, 0.556, 0, 0.099, -0.029, lacquer),
    box(0.003, 0.755, 0.018, 0, 0.4705, 0.276, reveal),
    ...[-1, 1].flatMap(s => [
      box(0.018, 0.78, 0.556, s*0.589, 0.48, -0.029, lacquer),
      box(0.596, 0.755, 0.02, s*0.3, 0.4705, 0.277, lacquer),
      box(0.596, 0.004, 0.014, s*0.3, 0.85, 0.274, '#85817c', metal),
    ]),
    cyl(0.031,0.034,0.132,0.385,0.966,-0.22,'#d9d5d0',{mat:'ceramic'},32),
    cyl(0.009,0.009,0.029,0.385,1.046,-0.22,steel,metal),
    box(0.059,0.009,0.014,0.366,1.06,-0.22,steel,metal),
  ],
})
