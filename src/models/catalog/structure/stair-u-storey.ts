import { defineModel } from '../../kit'
import { switchbackStair } from '../../staircase'

export default defineModel({
  id:'stair-u-storey',name:'标准层高双跑楼梯 · 3.2 m',category:'structure',
  tags:['stairs','storey','楼梯','全层高','双跑','3.2m'],
  footprint:[2.6,4.2],height:4.2,placement:'indoor',
  ...switchbackStair(3.2,20,0.28,2.6,4.2,1.1),
})
