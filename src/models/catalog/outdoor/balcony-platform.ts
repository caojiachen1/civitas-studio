import { C, box, defineModel } from '../../kit'

export default defineModel({
  id:'balcony-platform',name:'阳台平台',category:'structure',
  tags:['阳台','平台','露台','balcony','deck'],footprint:[3.2,1.5],height:.18,exterior:true,
  parts:[
    box(3.2,.15,1.5,0,-.105,0,C.concrete),
    ...Array.from({length:16},(_,i)=>box(.194,.03,1.5,-1.5+i*.2,-.015,0,i%2?C.oak:C.walnut,{mat:'wood'})),
    box(3.2,.06,.025,0,-.09,.752,C.graphite,{mat:'metal'}),
  ],
})
