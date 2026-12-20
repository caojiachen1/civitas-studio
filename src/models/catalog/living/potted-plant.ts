import type { Part, Vec3 } from '../../../editor/types'
import { cyl, defineModel, prism, torus, tube } from '../../kit'

// Branches share the same node coordinates as the leaves. Their alternating
// orientations let both sides of the olive spray read in elevation.
const stems: Part[] = []
const greens = ['#7c845a', '#566345', '#a4a77c', '#626e4b', '#979c71']
const leaf: [number,number][] = [[0,0],[0.024,0.042],[0.029,0.085],[0.016,0.135],[0,0.183],[-0.013,0.134],[-0.024,0.08],[-0.02,0.046]]
for (let i = 0; i < 8; i++) {
  const angle = i * 2.4
  const height = [1.175,0.933,1.06,0.895,1.13,0.963,0.85,1.01][i]
  const reach = [0.054,0.158,0.135,0.15,0.088,0.136,0.132,0.12][i]
  const point = (t: number): Vec3 => {
    const r = reach * (0.2 * t + 0.8 * t * t)
    return [Math.cos(angle) * r, 0.409 + (height - 0.409) * t, Math.sin(angle) * r]
  }
  stems.push(tube([point(0), point(0.48), point(0.8), point(1)], 0.005, '#675744', {mat:'wood'}))
  for (let j = 0; j < 8; j++) {
    const a = angle + (j % 2 ? 1 : -1) * (0.86 + j * 0.093)
    const tilt = j === 7 ? -0.36 : -0.98 + 0.38 * Math.sin(3.6 * j + i)
    const at = point(0.37 + j * 0.09)
    stems.push(prism(leaf, 0.002, ...at, greens[(i + j * 2) % greens.length],
      { mat:'foliage', side:'double', rot:[0, -a, tilt] }))
  }
}

export default defineModel({
  id: 'potted-plant', name: '陶罐橄榄枝', category: 'living',
  tags: ['plant', 'potted', '盆栽', '绿植', 'foliage', 'indoor', '花瓶', '橄榄枝'],
  footprint: [0.55, 0.55], height: 1.35, placement: 'indoor',
  parts: [
    cyl(0.17,0.158,0.019,0,0.0095,0,'#4b4642',{mat:'stone'},48),
    cyl(0.178,0.17,0.325,0,0.1815,0,'#8b8277',{mat:'stone'},56),
    ...Array.from({length: 36}, (_,i) => {
      const a = i * Math.PI / 18
      return cyl(0.009,0.008,0.32,0.173*Math.cos(a),0.182,0.173*Math.sin(a),'#978c80',
        {mat:'stone', rot:[0,-a,-0.024]}, 8)
    }),
    cyl(0.104,0.178,0.067,0,0.3775,0,'#91877b',{mat:'stone'},56),
    cyl(0.105,0.104,0.045,0,0.4335,0,'#726c65',{mat:'stone'},56),
    torus(0.098,0.008,0,0.456,0,'#a69f95',{mat:'stone', rot:[Math.PI / 2,0,0]},48),
    cyl(0.089,0.089,0.004,0,0.457,0,'#252522',{},36),
    ...stems,
  ],
})
