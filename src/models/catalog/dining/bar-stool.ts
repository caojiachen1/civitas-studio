import { cyl, defineModel, tube } from '../../kit'
import { metal, reveal, steel } from '../../millwork'

export default defineModel({
  id: 'bar-stool', name: '曲面吧凳', category: 'dining',
  tags: ['dining', 'bar stool', 'counter stool', '吧凳', '吧椅', '高脚凳'],
  footprint: [0.45, 0.45], height: 0.79, placement: 'indoor',
  parts: [
    { shape: 'shell', size: [0.45, 0.047, 0.42], lift: 0.13, pos: [0, 0.685, 0], color: '#202022', opts: {mat: 'leather'} },
    ...[-1, 1].flatMap(s => [
      tube([[-0.198, 0.009, s*0.186], [-0.148, 0.604, s*0.121], [-0.142, 0.65, s*0.118],
        [-0.113, 0.677, s*0.112], [0, 0.678, s*0.112], [0.113, 0.677, s*0.112],
        [0.142, 0.65, s*0.118], [0.148, 0.604, s*0.121], [0.198, 0.009, s*0.186]], 0.009, steel),
      tube([[s*0.179, 0.225, -0.164], [s*0.179, 0.225, 0.164]], 0.007, steel),
      tube([[-0.179, 0.225, s*0.164], [0.179, 0.225, s*0.164]], 0.007, steel),
      ...[-1,1].flatMap(t => [
        cyl(0.011, 0.012, 0.012, s*0.198, 0.006, t*0.186, reveal),
        cyl(0.021, 0.018, 0.018, s*0.087, t < 0 ? 0.696 : 0.675, t*0.112, reveal, metal),
      ]),
    ]),
  ],
})
