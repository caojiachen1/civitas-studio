import { box, cyl, defineModel } from '../../kit'
import { lacquer, marble, metal, reveal, steel, stone } from '../../millwork'

// 3.8 m wall run, aligned to the countertop / range / sink modules.
export default defineModel({
  id: 'wall-cabinets', name: '吊柜组合 · 烟机与背板', category: 'kitchen',
  tags: ['kitchen', 'wall cabinets', '烟机', '吊柜', '挡水板'],
  footprint: [3.8, 0.48], height: 2.2, placement: 'indoor', wallAlign: true, noCollide: true,
  parts: [
    box(3.8, 0.686, 0.018, 0, 1.243, -0.231, marble, stone),
    box(3.796, 0.614, 0.334, 0, 1.893, -0.073, reveal),
    ...[-1, -0.1, 0.7].map(x => box(0.006, 0.605, 0.019, x, 1.893, 0.1035, reveal)),
    ...[[-1.45,0.9],[-0.55,0.9],[0.3,0.8],[1.3,1.2]].flatMap(([x,w],i) => [
      box(w-0.007, 0.605, 0.021, x, 1.893, 0.1045, ['#977662','#907261','#997967','#896b59'][i], {mat:'wood'}),
      box(w-0.004, 0.012, 0.023, x, 1.586, 0.094, lacquer, metal),
      box(w-0.024, 0.004, 0.012, x, 1.584, 0.038, '#fff2dc', {mat:'emissive'}),
    ]),
    box(0.79, 0.046, 0.46, 0.3, 1.557, 0.01, steel, metal),
    box(0.756, 0.009, 0.351, 0.3, 1.5295, 0.012, reveal),
    ...Array.from({length: 19}, (_,i) => box(0.68,0.005,0.006,0.3,1.523,-0.132+i*0.016,'#777779',metal)),
    ...[-1,1].map(s=>cyl(0.023,0.023,0.005,0.3+s*0.335,1.531,0.213,'#fff5dc',{mat:'emissive'})),
    ...[-0.8, 1.075].flatMap(x => [
      box(0.145,0.078,0.009,x,1.115,-0.217,'#d6d5d4'),
      ...[-1,1].flatMap(s=>[
        cyl(0.024,0.024,0.005,x+s*0.035,1.115,-0.21,'#cac7c3',{rot:[Math.PI/2,0,0]},32),
        ...[-1,1].map(t=>cyl(0.0027,0.0027,0.001,x+s*0.035+t*0.0095,1.115,-0.207,'#333333',{rot:[Math.PI/2,0,0]})),
        ...[-1,1].map(t=>box(0.008,0.004,0.002,x+s*0.035,1.115+t*0.02,-0.207,steel,metal)),
      ]),
    ]),
  ],
})
