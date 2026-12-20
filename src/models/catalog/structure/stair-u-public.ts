import { defineModel } from '../../kit'
import { switchbackStair } from '../../staircase'

export default defineModel({
  id:'stair-u-public',name:'公共建筑双跑楼梯 · 4.6 m',category:'structure',
  tags:['stairs','storey','楼梯','全层高','双跑','4.6m'],
  footprint:[3,5.4],height:5.6,placement:'indoor',
  ...switchbackStair(4.6,28,0.28,3,5.4,1.3),
})
