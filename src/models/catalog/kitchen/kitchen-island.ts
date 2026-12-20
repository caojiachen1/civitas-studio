import { box, defineModel } from '../../kit'
import { lacquer, marble, metal, reveal, stone, wetTop } from '../../millwork'

export default defineModel({
  id: 'kitchen-island', name: '岩板中岛台', category: 'kitchen',
  tags: ['kitchen', 'island', 'counter', '中岛', '岛台', '备餐台', '水槽'],
  tap: [-0.295, 0.087, 0.036],
  basin: [-0.295, -0.158, 0.54, 0.36],
  worktop: 0.94, footprint: [1.8, 0.95], height: 1.442, placement: 'indoor',
  parts: [
    ...wetTop(1.8, 0.95, -0.295, -0.158, 0.94, -1),
    ...[-1, 1].map(s => box(0.03, 0.91, 0.95, 0.885 * s, 0.455, 0, marble, stone)),
    box(1.734, 0.082, 0.535, 0, 0.041, -0.112, reveal),
    box(1.736, 0.828, 0.012, 0, 0.496, 0.15, reveal),
    box(1.736, 0.59, 0.56, 0, 0.377, -0.139, lacquer),
    box(1.736, 0.82, 0.016, 0, 0.492, -0.427, reveal),
    ...[-0.578, 0, 0.578].flatMap(x => [
      box(0.574, 0.772, 0.02, x, 0.47, -0.445, lacquer),
      box(0.574, 0.005, 0.016, x, 0.859, -0.443, '#aaa7a4', metal),
    ]),
    ...Array.from({ length: 48 }, (_, i) => box(0.028, 0.871, 0.017, (i - 23.5) * 0.036, 0.4665, 0.1645, i%3 === 0 ? '#595859' : '#535254')),
    box(1.736, 0.034, 0.023, 0, 0.893, 0.138, reveal),
    ...[-0.665,0,0.665].map(x => box(0.035, 0.014, 0.21, x, 0.903, 0.279, '#3d3e40', metal)),
  ],
})
