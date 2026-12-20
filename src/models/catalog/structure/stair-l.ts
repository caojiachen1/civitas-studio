import { C, box, cyl, defineModel, tube } from '../../kit'
import type { Part, Vec3 } from '../../../editor/types'

// Compact quarter-turn geometry keeps its legacy footprint. Its steep tread
// proportions are reported by the circulation inspector.
const parts:Part[]=[]
const walk:Vec3[]=[[-0.725,0,-2.05],[-0.725,0,-1.31]]
const step=0.2, going=0.18, n=8, width=1
function flight(start:Vec3,dx:number,dz:number) {
  const end:Vec3=[start[0]+dx*n*going,start[1]+n*step,start[2]+dz*n*going]
  for(let i=0;i<n;i++) {
    const x=start[0]+dx*(i+.5)*going,z=start[2]+dz*(i+.5)*going,y=start[1]+(i+1)*step
    parts.push(box(dx ? going : width,.07,dx ? width : going,x,y-.035,z,C.oak,{mat:'wood'}))
    parts.push(box(dx ? .025 : width,step-.018,dx ? width : .025,x-dx*(going/2-.0125),y-step/2,z-dz*(going/2-.0125),C.cream))
    parts.push(box(dx ? .02 : width-.08,.004,dx ? width-.08 : .02,x-dx*(going/2-.018),y+.002,z-dz*(going/2-.018),C.brass,{mat:'metal'}))
    walk.push([x,y,z])
    for(const side of [-1,1]) parts.push(cyl(.016,.016,.9,x+dz*side*.455,y+.45,z-dx*side*.455,C.blackMetal,{mat:'metal'},8))
  }
  for(const side of [-1,1]) {
    const x=dz*side*.455,z=-dx*side*.455
    parts.push(tube([[start[0]+dx*going/2+x,start[1]+step+.9,start[2]+dz*going/2+z],
      [end[0]-dx*going/2+x,end[1]+.9,end[2]-dz*going/2+z]],.025,C.walnut,{mat:'wood'}))
    parts.push(tube([[start[0]+dx*going/2+x,start[1]+step-.13,start[2]+dz*going/2+z],
      [end[0]-dx*going/2+x,end[1]-.13,end[2]-dz*going/2+z]],.055,C.graphite,{mat:'metal'}))
  }
}
parts.push(box(1,.12,.3,-.725,-.06,-1.45,C.concrete,{mat:'stone'}))
flight([-.725,0,-1.3],0,1)
parts.push(box(1,.16,1,-.725,1.52,.64,C.concrete,{mat:'stone'}))
walk.push([-.725,1.6,.64])
flight([-.225,1.6,.64],1,0)
walk.push([1.675,3.2,.64])
// Back and outside edges of the quarter landing. Entry and exit remain open.
for(const [a,b] of [[[-1.18,1.6,.14],[-1.18,1.6,1.1]],[[-1.18,1.6,1.1],[-.225,1.6,1.1]]] as [Vec3,Vec3][]) {
  parts.push(tube([[a[0],a[1]+.9,a[2]],[b[0],b[1]+.9,b[2]]],.025,C.walnut,{mat:'wood'}))
  for(let i=0;i<=9;i++) parts.push(cyl(.012,.012,.9,a[0]+(b[0]-a[0])*i/9,2.05,a[2]+(b[2]-a[2])*i/9,C.blackMetal,{mat:'metal'},8))
}
export default defineModel({
  id:'stair-l',name:'紧凑 L 形楼梯 · 3.2 m',category:'structure',
  tags:['stairs','corner stair','楼梯','转角楼梯'],footprint:[2.45,3.2],height:4.2,placement:'indoor',
  stairs:{rise:3.2,risers:16,going,clearWidth:.86,opening:{x:0,z:0,w:2.43,d:3.2},walk},parts,
})
