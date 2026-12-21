import { C, box, cyl, defineModel, prism } from '../../kit'

export default defineModel({
  id:'wall-art',name:'山景装饰壁画',category:'living',
  tags:['壁画','挂画','装饰画','墙饰','wall art','painting'],footprint:[1.2,.055],height:.8,wallAlign:true,mountHeight:1.25,placement:'indoor',
  parts:[
    box(1.2,.8,.04,0,.4,0,C.walnut,{mat:'wood'}),
    box(1.15,.75,.012,0,.4,.025,C.linen),
    box(1.04,.64,.008,0,.4,.034,'#bdd0cf'),
    cyl(.09,.09,.006,.29,.6,.041,'#e3b77d',{rot:[Math.PI/2,0,0]},40),
    prism([[-.52,0],[-.52,.12],[-.2,.48],[.07,.13],[.32,.38],[.52,.16],[.52,0]],.006,0,.08,.044,'#758f8c'),
    prism([[-.52,0],[-.52,.07],[-.3,.24],[0,.09],[.24,.28],[.52,.08],[.52,0]],.006,0,.08,.051,'#415c60'),
  ],
})
