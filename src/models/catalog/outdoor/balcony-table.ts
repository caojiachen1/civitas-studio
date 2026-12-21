import { C, box, defineModel, rbox } from '../../kit'

export default defineModel({
  id:'balcony-table',name:'阳台小方桌',category:'outdoor',
  tags:['阳台','小桌','方桌','户外','balcony','table'],footprint:[.6,.6],height:.72,worktop:.72,exterior:true,
  parts:[
    ...Array.from({length:5},(_,i)=>rbox(.114,.035,.6,.005,-.24+i*.12,.7025,0,C.oak,{mat:'wood'})),
    ...[-1,1].flatMap(x=>[-1,1].map(z=>box(.035,.685,.035,x*.24,.3425,z*.24,C.blackMetal,{mat:'metal'}))),
    ...[-1,1].map(z=>box(.48,.025,.025,0,.18,z*.24,C.blackMetal,{mat:'metal'})),
  ],
})
