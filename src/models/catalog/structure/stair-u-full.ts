import { defineModel } from '../../kit'
import { switchbackStair } from '../../staircase'

export default defineModel({
  id:'stair-u-full',name:'紧凑双跑楼梯 · 4.6 m',category:'structure',
  tags:['stairs','switchback','楼梯','双跑'],
  footprint:[2.6,4.2],height:5.6,placement:'indoor',
  ...switchbackStair(4.6,28,0.22,2.6,4.2,1.1),
})
