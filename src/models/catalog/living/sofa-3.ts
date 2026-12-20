import { C, cyl, defineModel, rbox } from '../../kit'
import { cushion } from '../../textiles'

const frame = '#827e72', linen = '#b5b0a4'
const legs = [-1,1].flatMap(s => [-0.33,0.36].flatMap(z => [
  cyl(0.026, 0.018, 0.12, s*1.02, 0.07, z, C.walnut, { mat:'wood' }, 20),
  cyl(0.018, 0.018, 0.01, s*1.02, 0.005, z, C.brass, { mat:'metal' }, 20),
]))

export default defineModel({
  id: 'sofa-3',
  name: '三人沙发',
  category: 'living',
  tags: ['sofa', 'couch', '沙发', '三人位', 'seating', 'linen'],
  footprint: [2.35, 0.95],
  height: 0.86,
  placement: 'indoor',
  wallAlign: true,
  parts: [
    ...legs,
    rbox(2.28,0.045,0.87,0.009,0,0.147,0,C.walnut,{mat:'wood'}),
    rbox(2.35,0.156,0.93,0.044,0,0.245,0,frame,{mat:'fabric'}),
    rbox(2.33,0.38,0.16,0.044,0,0.49,-0.395,frame,{mat:'fabric'}),
    ...[-1,1].map(s => rbox(0.186,0.335,0.86,0.055,s*1.082,0.474,0.02,frame,{mat:'fabric'})),
    ...[-0.656,0,0.656].flatMap(x => [
      cushion([0.656,0.763,0.156],[x,0.393,0.093],linen,[-Math.PI/2,0,0],0.92),
      cushion([0.665,0.525,0.218],[x,0.594,-0.234],linen,[-0.205,0,0],0.46),
    ]),
    cushion([0.388,0.383,0.155],[-0.764,0.624,0.028],'#e4dcce',[-0.32,0.29,0.15]),
    cushion([0.382,0.367,0.163],[0.785,0.623,0.036],'#857969',[-0.34,-0.33,-0.22]),
    cushion([0.429,0.236,0.138],[0.57,0.561,0.167],'#d7cdbc',[-0.21,-0.13,-0.085]),
  ],
})
