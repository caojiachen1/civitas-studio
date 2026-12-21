import { C, box, defineModel, rbox } from '../../kit'

export default defineModel({
  id:'balcony-chair',name:'阳台休闲椅',category:'outdoor',
  tags:['阳台','椅子','户外','balcony','chair'],footprint:[.48,.52],height:.84,exterior:true,
  parts:[
    ...Array.from({length:4},(_,i)=>rbox(.44,.027,.11,.004,0,.443,-.165+i*.115,C.oak,{mat:'wood'})),
    ...[-1,1].flatMap(x=>[-1,1].map(z=>box(.027,.43,.027,x*.205,.215,z*.215,C.blackMetal,{mat:'metal'}))),
    ...[-1,1].map(x=>box(.027,.43,.027,x*.205,.625,-.215,C.blackMetal,{mat:'metal'})),
    ...[.58,.68,.78].map(y=>rbox(.44,.075,.025,.004,0,y,-.22,C.oak,{mat:'wood'})),
    ...[-1,1].map(x=>box(.025,.025,.43,x*.205,.22,0,C.blackMetal,{mat:'metal'})),
  ],
})
