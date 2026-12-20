import { C, cyl, defineModel, rbox } from '../../kit'
import { cushion, quilt } from '../../textiles'

export default defineModel({
  id: 'bed-double',
  name: '双人床',
  category: 'bedroom',
  tags: ['bed', 'double bed', '双人床', '卧室', 'upholstered', '软包'],
  footprint: [1.75, 2.15],
  height: 1.15,
  placement: 'indoor',
  wallAlign: true,
  parts: [
    // 1600 × 1900 mm mattress over a recessed oak platform.
    ...[-1,1].flatMap(s => [-0.824,0.864].map(z =>
      cyl(0.049,0.039,0.134,0.738*s,0.067,z,C.walnut,{mat:'wood'},24))),
    rbox(1.648,0.144,1.984,0.018,0,0.201,0.034,C.walnut,{mat:'wood'}),
    rbox(1.615,0.033,1.945,0.007,0,0.289,0.025,C.oak,{mat:'wood'}),
    rbox(1.6,0.244,1.9,0.043,0,0.424,0.026,'#ede7de',{mat:'fabric'}),
    rbox(1.75,1.012,0.076,0.021,0,0.644,-1.037,C.walnut,{mat:'wood'}),
    ...Array.from({length: 8}, (_,i) => rbox(0.208,0.78,0.073,0.033,(i-3.5)*0.213,0.739,-0.967,'#aa9987',{mat:'fabric'})),
    ...[-1,1].flatMap(s => [
      cushion([0.749,0.464,0.196],[s*0.389,0.739,-0.725],C.white,[-0.436,s*0.034,s*0.041]),
      cushion([0.629,0.367,0.155],[s*0.342,0.697,-0.516],'#ddd4c4',[-0.51,-s*0.073,-s*0.036]),
    ]),
    quilt([1.732,0.109,1.51],[0,0.599,0.311],'#f0ede7',0.271,true),
    quilt([1.741,0.061,0.247],[0,0.666,-0.332],'#dbd4ca',0.253),
    quilt([1.75,0.044,0.461],[0,0.668,0.617],'#807568',0.308),
    quilt([1.75,0.022,0.062],[0,0.693,0.441],'#aaa091',0.31),
  ],
})
