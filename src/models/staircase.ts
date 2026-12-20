import { C, box, cyl, tube } from './kit'
import type { Part, StairSpec, Vec3 } from '../editor/types'

/** Two complete flights, a full-width half landing and an open upper exit. */
export function switchbackStair(rise: number, risers: number, going: number,
  width: number, depth: number, flightWidth: number) {
  if (![rise,risers,going,width,depth,flightWidth].every(Number.isFinite) ||
    !Number.isInteger(risers) || risers < 4 || risers % 2 || rise <= 0 || going <= 0 ||
    flightWidth <= 0.14 || width < flightWidth*2+0.2 || depth-risers/2*going < flightWidth) {
    throw new Error('Invalid stair dimensions or landing depth')
  }
  const count = risers/2
  const step = rise/risers
  const front = depth/2
  const turn = front-count*going
  const back = -depth/2
  const landingDepth = turn-back
  const cx = (width-0.2-flightWidth)/2
  const railInset = flightWidth/2-0.045
  const parts: Part[] = []
  const walk: Vec3[] = [[-cx,0,front+0.45]]
  const beam = (a: Vec3,b: Vec3,w: number,h: number,color: string,metal=false) => {
    const dy=b[1]-a[1], dz=b[2]-a[2]
    parts.push(box(w,h,Math.hypot(dy,dz),a[0],(a[1]+b[1])/2,(a[2]+b[2])/2,
      color,{mat:metal ? 'metal' : 'wood',rot:[-Math.atan2(dy,dz),0,0]}))
  }
  const landingY = rise/2
  for (const lower of [true,false]) {
    const x = lower ? -cx : cx
    const tops: number[] = [], zs: number[] = []
    for (let i=0;i<count;i++) {
      const y=(lower ? 0 : landingY)+(i+1)*step
      const z=lower ? front-(i+0.5)*going : turn+(i+0.5)*going
      tops.push(y)
      zs.push(z)
      parts.push(box(flightWidth,0.07,going,x,y-0.035,z,C.oak,{mat:'wood'}))
      const edge=z+(lower ? 1 : -1)*going/2
      parts.push(box(flightWidth-0.012,step-0.018,0.025,x,y-step/2,
        edge+(lower ? -1 : 1)*0.0125,C.cream))
      parts.push(box(flightWidth-0.09,0.004,0.025,x,y+0.002,
        edge+(lower ? -1 : 1)*0.018,C.brass,{mat:'metal'}))
      for (const side of [-1,1]) {
        const rx=x+side*railInset
        parts.push(cyl(0.016,0.016,0.9,rx,y+0.45,z,C.blackMetal,{mat:'metal'},8))
        parts.push(cyl(0.028,0.03,0.012,rx,y+0.006,z,C.brass,{mat:'metal'},10))
      }
    }
    for (const side of [-1,1]) {
      const sx=x+side*(flightWidth/2-0.025)
      beam([sx,tops[0]-0.08,zs[0]],[sx,tops.at(-1)!-0.08,zs.at(-1)!],0.055,0.18,C.walnut)
      const rx=x+side*railInset
      parts.push(tube([[rx,tops[0]+0.9,zs[0]],[rx,tops.at(-1)!+0.9,zs.at(-1)!]],0.025,C.walnut,{mat:'wood'}))
    }
    if (!lower) {
      walk.push([-cx,landingY,back+landingDepth/2],[cx,landingY,back+landingDepth/2])
    }
    for (let i=0;i<count;i++) walk.push([x,tops[i],zs[i]])
  }
  walk.push([cx,rise,front+0.45])

  parts.push(box(width-0.1,0.16,landingDepth,0,landingY-0.08,(back+turn)/2,C.concrete,{mat:'stone'}))
  // Hang the half landing from a header fixed to the upper slab edge. Floor
  // posts here would end in the open stairwell when flights are stacked.
  parts.push(box(width-0.1,0.16,0.12,0,rise-0.08,back+0.11,C.graphite,{mat:'metal'}))
  for (const side of [-1,1]) {
    const x=side*(width/2-0.11)
    parts.push(cyl(0.023,0.023,landingY-0.16,x,landingY*1.5-0.08,back+0.12,C.steel,{mat:'metal'},12))
    for (const y of [landingY+0.01,rise-0.17]) {
      parts.push(box(0.095,0.02,0.095,x,y,back+0.12,C.graphite,{mat:'metal'}))
    }
  }
  const guard = (a:Vec3,b:Vec3,height=0.95) => {
    parts.push(tube([[a[0],a[1]+height,a[2]],[b[0],b[1]+height,b[2]]],0.025,C.walnut,{mat:'wood'}))
    const length=Math.hypot(b[0]-a[0],b[2]-a[2])
    const n=Math.max(1,Math.ceil(length/0.11))
    for (let i=0;i<=n;i++) {
      const x=a[0]+(b[0]-a[0])*i/n, z=a[2]+(b[2]-a[2])*i/n
      parts.push(cyl(0.012,0.012,height,x,a[1]+height/2,z,C.blackMetal,{mat:'metal'},8))
    }
  }
  const outer=cx+railInset
  guard([-outer,landingY,turn],[-outer,landingY,back+0.04],0.9)
  guard([outer,landingY,back+0.04],[outer,landingY,turn],0.9)
  guard([-outer,landingY,back+0.04],[outer,landingY,back+0.04],0.9)
  for (const side of [-1,1]) {
    parts.push(tube([[side*outer,landingY+0.9,turn],[side*outer,landingY+0.9+(side>0 ? step : 0),turn+going/2]],0.025,C.walnut,{mat:'wood'}))
  }
  // Rim plates also support the guard feet on older, full-footprint openings.
  const edge=width/2-0.025
  for(const side of [-1,1]) {
    parts.push(box(.06,.012,depth,side*(width/2-.03),rise+.006,0,C.graphite,{mat:'metal'}))
  }
  parts.push(box(width-.12,.012,.06,0,rise+.006,back+.03,C.graphite,{mat:'metal'}))
  guard([-edge,rise,front-0.025],[-edge,rise,back+0.025])
  guard([edge,rise,back+0.025],[edge,rise,front-0.025])
  guard([-edge,rise,back+0.025],[edge,rise,back+0.025])
  const startGuard=parts.length
  guard([-edge,rise,front-.025],[0,rise,front-.025])
  parts.push(box(width/2-.06,.012,.06,-width/4+.03,rise+.006,front-.03,C.graphite,{mat:'metal'}))
  parts.push(box(width/2-.06,.13,.045,-width/4+.03,rise-.065,front-.0225,C.graphite,{mat:'metal'}))
  const stairs: StairSpec = {
    rise,risers,going,clearWidth:flightWidth-0.14,walk,parallelRuns:true,terminalGuard:parts.splice(startGuard),
    opening:{x:0,z:0.025,w:width-0.1,d:depth-0.05},
  }
  return {parts,stairs}
}
