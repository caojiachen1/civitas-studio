import { C, box, cyl, defineModel, prism } from '../../kit'
import type { Part, Vec2, Vec3 } from '../../../editor/types'

// A self-supporting truss spans the two slab edges. Free-standing columns
// below the incline would run through the escalator on the floor underneath.
const RISE = 4
const STEPS = 23
const STEP_RISE = RISE / STEPS
const PITCH = .4 * Math.cos(Math.PI / 6)
const START = STEPS * PITCH / 2
const END = START + .42
const LANDING = END - START
const OPENING_START = .75
const ANG = Math.atan2(RISE, 2 * START)
const LENGTH = Math.hypot(2 * START, RISE)
const HAND = .94
const parts: Part[] = []
const walk: Vec3[] = [[0,0,END+.45],[0,0,END-LANDING/2]]

for (let i = 0; i < STEPS; i++) {
  const front = START - i * PITCH
  const top = STEP_RISE * (i + 1)
  const z = front - PITCH / 2
  walk.push([0,top,z])
  // Adjacent moving steps overlap by 10 mm so the static proxy has no
  // numerical support gaps at tread-to-tread edges.
  parts.push(box(1,.05,PITCH+.01,0,top-.025,z,C.steel,{mat:'metal'}))
  parts.push(box(1,STEP_RISE-.05,.025,0,top-(STEP_RISE+.05)/2,front-.0125,C.graphite,{mat:'metal'}))
  parts.push(box(.98,.004,.025,0,top+.002,front-.013,C.brass,{mat:'metal'}))
  for (let rib=-16;rib<=16;rib++) {
    parts.push(box(.007,.002,PITCH-.036,rib*.029,top+.001,z-.013,C.graphite,{mat:'metal'}))
  }
}
walk.push([0,RISE,-END+LANDING/2],[0,RISE,-END-.45])

// Draw the side elevation in (-Z,Y), cutting the lower end flush at grade.
const truss:Vec2[]=[[-START,0],[START,RISE],[START,0],[-START,0]]
const glass:Vec2[]=[[-END,0],[-START,0],[START,RISE],[END,RISE],
  [END,RISE+HAND],[START,RISE+HAND],[-START,HAND],[-END,HAND]]
const casing = (profile:Vec2[],depth:number,x:number) =>
  prism(profile,depth,x,0,0,C.graphite,{mat:'metal',rot:[0,Math.PI/2,0]})
for (const side of [-1,1]) {
  const x=side*.55
  parts.push(casing(truss,.1,x))
  parts.push(prism(glass,.022,x,0,0,C.glass,{mat:'glass',side:'double',rot:[0,Math.PI/2,0]}))
  parts.push(box(.1,.078,LENGTH,x,RISE/2+HAND,0,C.blackMetal,{mat:'metal',rot:[ANG,0,0]}))
  parts.push(box(.08,.12,LENGTH,x,RISE/2+.09,0,C.graphite,{mat:'metal',rot:[ANG,0,0]}))
  for(const z of [3,1.5,0,-1.5,-3]) {
    parts.push(box(.044,HAND-.12,.035,x,(START-z)*Math.tan(ANG)+(HAND+.12)/2,z,C.steel,{mat:'metal'}))
  }
  for(const dir of [-1,1]) {
    const y=dir===1 ? 0 : RISE
    const z=dir*(START+LANDING/2)
    parts.push(box(.1,.078,LANDING-.035,x,y+HAND,z-dir*.0175,C.blackMetal,{mat:'metal'}))
    parts.push(box(.1,HAND-.035,.075,x,y+(HAND-.035)/2,dir*(END-.04),C.blackMetal,{mat:'metal'}))
    parts.push(cyl(.04,.04,.1,x,y+HAND-.002,dir*(END-.04),C.blackMetal,{mat:'metal',rot:[0,0,Math.PI/2]},16))
  }
}

for (const dir of [-1,1]) {
  const y=dir===1 ? 0 : RISE
  const z=dir*(START+LANDING/2)
  // A thin entry plate can sit on grade or bridge the lower slab's opening.
  const thickness=dir===1 ? .012 : .12
  parts.push(box(1.2,thickness,LANDING,0,y+(dir===1 ? .006 : -.06),z,C.steel,{mat:'metal'}))
  parts.push(box(1,.004,.055,0,y+(dir===1 ? .014 : .002),dir*(START+.03),C.brass,{mat:'metal'}))
  for(let i=-16;i<=16;i++) {
    parts.push(box(.008,.002,LANDING-.09,i*.029,y+(dir===1 ? .013 : .001),z+dir*.025,C.graphite,{mat:'metal'}))
  }
}

export default defineModel({
  id:'escalator',name:'自动扶梯',category:'structure',
  tags:['escalator','vertical transport','自动扶梯','电梯','扶梯'],
  footprint:[1.2,END*2],height:RISE+HAND+.1,placement:'indoor',
  stairs:{rise:RISE,risers:STEPS,going:PITCH,clearWidth:1,parallelRuns:true,
    // The upper opening starts before the route reaches 2 m below the slab underside.
    opening:{x:0,z:(OPENING_START-END)/2,w:1.2,d:END+OPENING_START},walk},
  parts,
})
