import { box, cyl, defineModel, rbox } from '../../kit'
import { baseUnit, metal, reveal } from '../../millwork'

export default defineModel({
  id: 'kitchen-counter', name: '厨房地柜', category: 'kitchen',
  tags: ['kitchen', 'counter', '橱柜', '抽屉', '地柜'],
  worktop: 0.9, footprint: [1.8, 0.65], height: 0.9, placement: 'indoor', wallAlign: true,
  parts: [
    ...baseUnit(1.8, 3, true, true),
    // Recessed compact microwave occupying the two upper drawer bays at left.
    rbox(0.596, 0.453, 0.04, 0.002, -0.6, 0.623, 0.287, '#757475', metal),
    box(0.463, 0.364, 0.007, -0.649, 0.622, 0.31, '#18191b', { mat: 'gloss' }),
    box(0.355, 0.233, 0.004, -0.649, 0.622, 0.315, '#35383b'),
    ...Array.from({ length: 18 }, (_, i) => box(0.352, 0.002, 0.002, -0.649, 0.517 + i * 0.012, 0.318, '#77787a', metal)),
    box(0.079, 0.36, 0.006, -0.36, 0.623, 0.31, reveal),
    box(0.06, 0.032, 0.002, -0.36, 0.764, 0.314, '#090a0c'),
    ...[0.517,0.564,0.611,0.68].map((h,i) => cyl(i===3 ? 0.023:0.01,0.012,0.01,-0.36,h,0.318,'#b8b7b3',{mat:'metal',rot:[Math.PI/2,0,0]},24)),
  ],
})
