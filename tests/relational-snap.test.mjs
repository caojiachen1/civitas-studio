import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const vite=await createServer({configFile:false,appType:'custom',server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}})
after(()=>vite.close())
const {relationalWallPoint,relationalPathPoint}=await vite.ssrLoadModule('/src/editor/relationalSnap.ts')

const wall={id:'w',kind:'wall',levelId:'l',a:[0,0],b:[4,0],height:3,thickness:.15,color:'#aaa'}
const snap=(raw,origin,entities=[wall],tolerance=.12)=>relationalWallPoint(raw,origin,entities,'l',tolerance)

test('wall draft keeps near-vertical cursor direction without requiring a matching reference length',()=>{
  const result=snap([.2,3.18],[0,0])
  assert.ok(result)
  assert.equal(result.kind,'perpendicular')
  assert.equal(result.label,'垂直方向吸附')
  assert.ok(Math.abs(result.point[0])<1e-8)
  assert.ok(Math.abs(result.point[1]-Math.hypot(.2,3.18))<1e-8)
})

test('45 degree direction snapping works in either cursor quadrant when a reference exists',()=>{
  for(const raw of [[2.02,1.98],[-2.02,-1.98]]){
    const result=snap(raw,[0,0])
    assert.ok(result)
    assert.equal(result.kind,'angle')
    assert.ok(Math.abs(Math.abs(result.point[0])-Math.abs(result.point[1]))<1e-8)
  }
})

test('global 45 degree direction snapping is available without wall or road references',()=>{
  const result=relationalWallPoint([2.02,1.98],[0,0],[],'l',.12)
  assert.ok(result)
  assert.equal(result.kind,'angle')
  assert.equal(result.label,'方向 45°')
  assert.ok(Math.abs(result.point[0]-result.point[1])<1e-8)
})

test('plan references from slabs and objects provide X and Z alignment candidates',()=>{
  const entities=[
    {id:'s',kind:'slab',levelId:'l',x:6,z:7,w:4,d:2,rot:0,thickness:.2,style:'concrete'},
    {id:'o',kind:'object',levelId:'l',modelId:'chair',x:10,z:12,rot:0,scale:1},
  ]
  const horizontal=snap([4.03,3.4],undefined,entities)
  assert.ok(horizontal)
  assert.equal(horizontal.kind,'alignment')
  assert.equal(horizontal.point[0],4)
  assert.equal(horizontal.label,'垂直平齐')
  const vertical=snap([9.2,12.04],undefined,entities)
  assert.ok(vertical)
  assert.equal(vertical.kind,'alignment')
  assert.equal(vertical.point[1],12)
  assert.equal(vertical.label,'水平平齐')
})

test('rotated slab alignment candidates match the plan view positive-Y rotation',()=>{
  const slab={id:'rotated',kind:'slab',levelId:'l',x:6,z:7,w:4,d:2,rot:Math.PI/4,thickness:.2,style:'concrete'}
  // planCorners() places this corner at approximately (3.8787, 7.7071).
  const result=relationalWallPoint([3.89,7.95],undefined,[slab],'l',.05)
  assert.ok(result)
  assert.equal(result.kind,'alignment')
  assert.equal(result.label,'垂直平齐')
  assert.ok(Math.abs(result.point[0]-(6-Math.sqrt(2)-Math.sqrt(2)/2))<1e-8)
})

test('path endpoint snaps remain preferred when a projected equal-length point is closer',()=>{
  const endpointPath={id:'endpoint',kind:'path',pathType:'road',levelId:'l',points:[[10,.1],[10,4]],width:3,style:'asphalt'}
  const lengthReference={id:'length',kind:'path',pathType:'road',levelId:'l',points:[[100,20],[110,20]],width:3,style:'asphalt'}
  const result=relationalPathPoint([10.05,0],[0,0],[endpointPath,lengthReference],'l',.12)
  assert.ok(result)
  assert.equal(result.kind,'endpoint')
  assert.deepEqual(result.point,[10,.1])
})

test('endpoint and midpoint snaps remain preferred over alignment',()=>{
  const result=snap([4.02,.01],undefined,[wall])
  assert.ok(result)
  assert.equal(result.kind,'endpoint')
})
