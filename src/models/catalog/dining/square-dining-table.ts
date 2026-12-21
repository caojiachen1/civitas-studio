import { C, box, cyl, defineModel, rbox } from '../../kit'

export default defineModel({
  id:'square-dining-table', name:'四人方形餐桌', category:'dining',
  tags:['方桌','方形桌','餐桌','square','table'], footprint:[1.1,1.1], height:.76, worktop:.76, placement:'indoor',
  parts:[
    rbox(1.1,.055,1.1,.018,0,.7325,0,C.oak,{mat:'wood'}),
    box(.96,.07,.035,0,.67,.46,C.walnut,{mat:'wood'}),
    box(.96,.07,.035,0,.67,-.46,C.walnut,{mat:'wood'}),
    box(.035,.07,.89,.46,.67,0,C.walnut,{mat:'wood'}),
    box(.035,.07,.89,-.46,.67,0,C.walnut,{mat:'wood'}),
    ...[-1,1].flatMap(x=>[-1,1].flatMap(z=>[
      box(.065,.68,.065,x*.44,.355,z*.44,C.walnut,{mat:'wood'}),
      cyl(.034,.034,.025,x*.44,.0125,z*.44,C.brass,{mat:'metal'},12),
    ])),
  ],
})
