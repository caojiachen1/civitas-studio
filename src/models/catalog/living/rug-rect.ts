import { box, defineModel, rbox } from '../../kit'

export default defineModel({
  id: 'rug-rect',
  name: '客厅地毯',
  category: 'living',
  tags: ['rug', 'carpet', '地毯', 'living room', 'linen', 'textile'],
  footprint: [2.6, 1.88],
  height: 0.025,
  placement: 'indoor',
  noCollide: true,
  shadow: false,
  parts: [
    rbox(2.6,0.02,1.8,0.008,0,0.01,0,'#9d9286',{mat:'fabric'}),
    rbox(2.56,0.004,1.76,0.001,0,0.021,0,'#c1b9ab',{mat:'fabric'}),
    ...[-1,1].flatMap(s => [
      ...[0,0.019,0.11].map((v,i) => box(2.56,0.002,i === 2 ? 0.003 : 0.009,0,0.024,s*(0.774-v),'#887e73',{mat:'fabric'})),
      ...Array.from({length:126}, (_,i) => box(0.008,0.004,0.05,(i-62.5)*0.02,0.005,s*0.915,'#cbc3b6',{mat:'fabric'})),
    ]),
  ],
})
