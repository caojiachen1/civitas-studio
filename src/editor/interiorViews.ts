import type { Vec3 } from './types'

interface InteriorView {
  label: string
  model: string
  target: Vec3
  distance: number
  azimuth: number
  polar: number
}

// Offsets are in the local model frame so presets work on other levels, in
// rotated rooms, and in projects created without the sample document.
export const interiorViews: InteriorView[] = [
  {label:'厨房', model:'kitchen-island', target:[-0.29, 0.865, -0.3], distance:3.1, azimuth:-0.41, polar:1.55},
  {label:'客厅', model:'sofa-3', target:[-0.05, 0.78, 0.72], distance:4.02, azimuth:0.34, polar:1.39},
  {label:'卧室', model:'bed-double', target:[0, 0.78, 0.12], distance:3.46, azimuth:-0.43, polar:1.32},
  {label:'餐厅', model:'dining-table', target:[0, 0.77, 0], distance:3.47, azimuth:2.63, polar:1.37},
]
