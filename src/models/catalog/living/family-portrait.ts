import { C, box, cyl, defineModel, prism } from '../../kit'

export default defineModel({
  id:'family-portrait',name:'全家福相框',category:'living',
  tags:['全家福','相框','照片','挂画','墙饰','family','portrait'],footprint:[.9,.065],height:.67,wallAlign:true,mountHeight:1.35,placement:'indoor',
  parts:[
    box(.9,.67,.045,0,.335,0,C.walnut,{mat:'wood'}),
    box(.86,.63,.012,0,.335,.027,C.brass,{mat:'metal'}),
    box(.82,.59,.008,0,.335,.037,C.cream),
    box(.73,.5,.006,0,.335,.045,'#becbc4'),
    ...[[-.2,.37,.085,C.navy],[.2,.37,.085,C.blush],[0,.26,.062,C.sage]].flatMap(([x,y,r,color])=>[
      prism([[-Number(r)*1.2,0],[Number(r)*1.2,0],[Number(r)*.85,Number(r)*1.5],[-Number(r)*.85,Number(r)*1.5]],.007,Number(x),Number(y)-Number(r)*1.9,.055,String(color)),
      cyl(Number(r),Number(r),.008,Number(x),Number(y),.058,'#d3a77f',{rot:[Math.PI/2,0,0]},32),
      cyl(Number(r)*1.02,Number(r)*1.02,.006,Number(x),Number(y)+Number(r)*.18,.052,C.walnut,{rot:[Math.PI/2,0,0]},32),
      ...[-1,1].map(side=>box(.009,.01,.003,Number(x)+side*Number(r)*.32,Number(y)+.005,.064,C.ink)),
      box(Number(r)*.44,.006,.003,Number(x),Number(y)-Number(r)*.33,.064,'#a46f5f'),
    ]),
  ],
})
