import { defineModel } from '../../kit'
import { switchbackStair } from '../../staircase'

export default defineModel({
  id:'stair-u',name:'双跑楼梯 · 升高 2.88 m',category:'structure',
  tags:['stairs','switchback','楼梯','双跑'],
  footprint:[2.6,4.0],height:3.88,placement:'indoor',
  ...switchbackStair(2.88,18,0.3,2.6,4.0,1.1),
})
