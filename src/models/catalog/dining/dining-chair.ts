import { C, cyl, defineModel, rbox, tube } from '../../kit'
import { cushion } from '../../textiles'

export default defineModel({
  id: 'dining-chair',
  name: '餐椅',
  category: 'dining',
  tags: ['dining', 'chair', 'upholstered', '餐椅', '椅子', '软包'],
  footprint: [0.5, 0.54],
  height: 0.86,
  placement: 'indoor',
  parts: [
    rbox(0.456,0.041,0.432,0.018,0,0.396,0.014,C.walnut,{mat:'wood'}),
    cushion([0.47,0.457,0.079],[0,0.446,0.027],C.linen,[-Math.PI/2,0,0],0.81),
    ...[-1,1].flatMap(s => [
      ...[-1,1].flatMap(t => [
        tube([[s*0.209,0.008,t*0.209],[s*0.18,0.394,t*0.157]],0.016,C.walnut,{mat:'wood'}),
        cyl(0.016,0.016,0.014,s*0.209,0.007,t*0.209,C.brass,{mat:'metal'},18),
      ]),
      tube([[s*0.18,0.38,-0.16],[s*0.201,0.501,-0.208],[s*0.208,0.746,-0.207]],0.019,C.walnut,{mat:'wood'}),
      rbox(0.033,0.047,0.327,0.006,0.18*s,0.36,0,C.walnut,{mat:'wood'}),
    ]),
    cushion([0.491,0.245,0.079],[0,0.733,-0.168],'#b6ab9d',[-0.13,0,0],0.53),
    tube([[-0.224,0.812,-0.193],[-0.113,0.831,-0.235],[0,0.837,-0.246],[0.113,0.831,-0.235],[0.224,0.812,-0.193]],0.02,C.walnut,{mat:'wood'}),
  ],
})
