import type { Part, Vec2, Vec3 } from '../editor/types'
import { box, cyl, lathe, prism, rbox, tube } from './kit'

// The section is measured along the axle. Positive height points outboard on
// either side, so the disc, wheel centre and fasteners remain on the visible face.
export function roadWheel(x: number, z: number, r: number, width: number, rim: number,
  tire: string, alloy: string, spokes = 5): Part[] {
  const side = Math.sign(x), h = width/2
  const axis: [number,number,number] = [0,0,-side*Math.PI/2]
  const face = x + side*h
  const hub = rim * 0.36
  const metal = { mat:'metal', rot:axis } as const
  const graphite = '#37393b'
  return [
    lathe([[rim-0.005,-h*0.84],[r*0.84,-h],[r*0.94,-h*0.96],[r*0.99,-h*0.82],
      [r,-h*0.66],[r,h*0.66],[r*0.99,h*0.82],[r*0.95,h*0.97],[r*0.88,h],
      [rim+0.009,h*0.98],[rim-0.005,h*0.94],[rim-0.005,-h*0.84]],
      x,r,z,tire,{mat:'matte',rot:axis}),
    // Recessed barrel, turned lip, rotor, centre cap and spoke web.
    lathe([[rim-0.022,-h*0.86],[rim,-h*0.86],[rim,h-0.003],[rim+0.002,h+0.001],
      [rim-0.003,h+0.004],[rim-0.014,h+0.004],[rim-0.019,h],[rim-0.022,-h*0.86]],
      x,r,z,alloy,metal),
    cyl(rim-0.016,rim-0.016,0.012,face-side*0.016,r,z,graphite,metal,48),
    cyl(rim*0.75,rim*0.75,0.01,face-side*0.007,r,z,'#676969',metal,40),
    cyl(hub,hub+0.012,0.028,face-side*0.005,r,z,alloy,metal,32),
    cyl(hub*0.41,hub*0.45,0.006,face+side*0.012,r,z,graphite,metal,24),
    ...Array.from({length:spokes},(_,i) => {
      const a = i*2*Math.PI/spokes
      const y = Math.cos(a), dz = Math.sin(a)
      return box(0.016,rim*0.63,rim*0.19, face+side*0.001,r+rim*0.626*y,z+rim*0.626*dz,
        alloy,{mat:'metal',rot:[a+side*0.12,0,0],edge:0.002})
    }),
    ...Array.from({length:5},(_,i) => {
      const a = (2*i+1)*Math.PI/5
      return cyl(0.008,0.009,0.007,face+side*0.012,r+hub*0.71*Math.cos(a),z+hub*0.71*Math.sin(a),
        '#505358',metal,8)
    }),
  ]
}

// The lower body panel has true wheel openings, cut in the longitudinal profile.
export function carBody(w: number, length: number, belt: number, sill: number,
  front: number, rear: number, radius: number, paint: string, trim: string): Part[] {
  const clearance = radius + 0.025
  const shoulder = radius + clearance + 0.016
  const points: Vec2[] = [[-length/2,shoulder],[-length/2,sill+0.05],[-length/2+0.065,sill]]
  for (const axle of [front, rear]) {
    points.push([-axle-clearance,sill])
    for (let i=0; i<=24; i++) {
      const a = Math.PI*i/24
      points.push([-axle-clearance*Math.cos(a), radius+clearance*Math.sin(a)])
    }
    points.push([-axle+clearance,sill])
  }
  points.push([length/2-0.065,sill],[length/2,sill+0.05],[length/2,shoulder])
  return [
    ...[front,rear].flatMap(axle => [-1,1].map(side => {
      const arch: Vec3[] = Array.from({length:13},(_,i)=>{
        const a = i*Math.PI/12
        return [side*w/2, radius+clearance*Math.sin(a), axle+clearance*Math.cos(a)]
      })
      return tube(arch,0.012,trim,{mat:'matte'})
    })),
    prism(points,w-0.006,0,0,0,paint,{mat:'gloss',rot:[0,Math.PI/2,0]}),
    rbox(w,belt-shoulder+0.07,length+0.008,0.064,0,(belt+shoulder-0.07)/2,0,paint,{mat:'gloss'}),
    rbox(w-0.48,0.22,length-0.18,0.05,0,sill+0.02,0,trim),
    rbox(w+0.01,0.095,front-rear-clearance*2-0.02,0.024,0,sill-0.03,(front+rear)/2,trim),
  ]
}
