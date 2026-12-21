import { C, box, defineModel } from '../../kit'

export default defineModel({
  id:'balcony-railing',name:'阳台竖杆栏杆',category:'structure',
  tags:['阳台','栏杆','护栏','balcony','railing'],footprint:[1.6,.06],height:1.1,exterior:true,
  parts:[
    box(1.6,.045,.06,0,1.0775,0,C.blackMetal,{mat:'metal'}),
    box(1.6,.035,.04,0,.1,0,C.blackMetal,{mat:'metal'}),
    ...[-.77,.77].map(x=>box(.045,1.055,.045,x,.5275,0,C.blackMetal,{mat:'metal'})),
    ...Array.from({length:14},(_,i)=>box(.015,.93,.02,-.7+i*1.4/13,.585,0,C.graphite,{mat:'metal'})),
  ],
})
