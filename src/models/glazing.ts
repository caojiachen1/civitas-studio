import type { Part } from '../editor/types'
import { box, cyl, prism, rbox, torus, tube } from './kit'

interface Cabin {
  halfWidth: number
  belt: number
  roof: number
  // Bottom and top of the front and rear screens along the vehicle Z axis.
  front: [number,number]
  rear: [number,number]
  pillars: number[]
  mirrorZ: number
  paint: string
  tint: string
}

// Use the same rake and end points for the glass, gasket and posts. Each
// window is a thin independent solid, leaving air and seats inside the cabin.
export function carGlazing({halfWidth:w, belt, roof, front, rear, pillars, mirrorZ, paint, tint}: Cabin): Part[] {
  const seal = '#25292b'
  const h = roof - belt, y = (belt+roof)/2
  const parts: Part[] = []
  for (const [bottom,top] of [front,rear]) {
    const angle = Math.atan2(top-bottom,h), length = Math.hypot(h,top-bottom)
    const z = (bottom+top)/2
    const rot: [number,number,number] = [angle,0,0]
    parts.push(box(w*2-0.044,length,0.009,0,y,z,tint,{mat:'glass',rot}))
    for (const side of [-1,1]) {
      const thick = bottom>0 ? 0.072 : 0.142
      parts.push(
        rbox(0.072,length+0.018,thick,0.024,side*w,y,z,paint,{mat:'gloss',rot}),
        box(0.012,length,0.025,side*(w-0.037),y,z,seal,{rot}),
      )
    }
  }
  for (const side of [-1,1]) {
    parts.push(
      tube([[side*w,belt+0.046,mirrorZ+0.034],[side*(w+0.096),belt+0.088,mirrorZ]],0.013,seal),
      rbox(0.132,0.092,0.104,0.035,side*(w+0.096),belt+0.1,mirrorZ,paint,{mat:'gloss'}),
      rbox(0.118,0.072,0.012,0.005,side*(w+0.096),belt+0.1,mirrorZ-0.049,'#8a969e',{mat:'metal'}),
      prism([[-front[0],belt],[-rear[0],belt],[-rear[1],roof],[-front[1],roof]],
        0.009,side*w,0,0,tint,{mat:'glass',rot:[0,Math.PI/2,0]}),
      rbox(0.044,0.032,front[0]-rear[0],0.009, side*w,belt,(front[0]+rear[0])/2,seal),
      rbox(0.044,0.032,front[1]-rear[1],0.009, side*w,roof-0.01,(front[1]+rear[1])/2,seal),
      ...pillars.map(z => rbox(0.036,h,0.089,0.012,side*w,y,z,seal,{mat:'gloss'})),
    )
    // Head restraints and seat backs just below the window line.
    for (const z of [front[0]-0.9,rear[0]+0.41]) {
      parts.push(
        rbox(0.432,h*0.86,0.135,0.064,side*w*0.49,belt+h*0.09,z,seal,{mat:'leather',rot:[-0.18,0,0]}),
        rbox(0.246,0.143,0.115,0.047,side*w*0.49,belt+h*0.57,z-0.034,seal,{mat:'leather'}),
      )
    }
  }
  parts.push(
    rbox(2*w+0.08,0.089,front[1]-rear[1]+0.14,0.044,0,roof+0.026,(front[1]+rear[1])/2,paint,{mat:'gloss'}),
    rbox(2*w-0.02,0.072,0.264,0.028,0,belt+0.045,front[0]-0.16,seal,{mat:'leather'}),
    rbox(2*w-0.02,0.032,0.38,0.014,0,belt+0.012,rear[0]+0.19,seal),
  )
  const wheelX = -w*0.49, wheelY = belt+0.086, wheelZ = front[0]-0.39
  parts.push(
    torus(0.158,0.015,wheelX,wheelY,wheelZ,seal,{mat:'leather',rot:[-0.37,0,0]},40),
    cyl(0.052,0.047,0.18,wheelX,wheelY-0.024,wheelZ+0.08,seal,{rot:[1.86,0,0]}),
    rbox(0.296,0.048,0.042,0.017,wheelX,wheelY,wheelZ,seal,{mat:'leather'}),
    rbox(0.126,0.093,0.054,0.024,wheelX,wheelY,wheelZ,seal,{mat:'leather'}),
  )
  // Resting blades sit just outside the front glazing.
  const rake = Math.atan2(front[1]-front[0],h)
  const lift = Math.min(0.15,h*0.33)
  for (const side of [-1,1]) {
    parts.push(box(0.46,0.013,0.012,side*0.34,belt+lift,front[0]+lift*Math.tan(rake)+0.014,
      seal,{rot:[rake,0,-0.048]}))
  }
  return parts
}
