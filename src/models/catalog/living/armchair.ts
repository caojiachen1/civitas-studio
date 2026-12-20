import { C, cyl, defineModel, rbox, tube } from '../../kit'
import { cushion } from '../../textiles'

const leather = '#956e51'

export default defineModel({
  id: 'armchair',
  name: '单人扶手椅',
  category: 'living',
  tags: ['armchair', 'lounge', '扶手椅', '单人椅', 'leather', 'walnut'],
  footprint: [0.95, 0.92],
  height: 0.94,
  placement: 'indoor',
  wallAlign: true,
  parts: [
    rbox(0.826,0.073,0.798,0.014,0,0.275,0,C.walnut,{mat:'wood'}),
    rbox(0.768,0.58,0.06,0.024,0,0.59,-0.37,C.walnut,{mat:'wood',rot:[-0.18,0,0]}),
    ...[-1,1].flatMap(s => [
      ...[-1,1].flatMap(t => [
        tube([[s*0.43,0.009,t*0.394],[s*0.404,0.59,t*0.307]],0.023,C.walnut,{mat:'wood'}),
        cyl(0.0235,0.0235,0.014,s*0.43,0.007,t*0.394,C.brass,{mat:'metal'},16),
      ]),
      rbox(0.115,0.044,0.785,0.018,s*0.413,0.6,0,C.walnut,{mat:'wood'}),
      rbox(0.107,0.038,0.426,0.018,s*0.413,0.63,0.082,leather,{mat:'leather'}),
    ]),
    cushion([0.752,0.75,0.159],[0,0.381,0.072],leather,[-Math.PI/2,0,0],0.8),
    cushion([0.733,0.554,0.187],[0,0.659,-0.235],leather,[-0.21,0,0],0.55),
    cushion([0.467,0.214,0.137],[0.035,0.531,-0.025],C.linen,[-0.36,0.08,-0.042]),
  ],
})
