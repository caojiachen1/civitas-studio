import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createServer } from 'vite'

const vite = await createServer({ configFile:false, appType:'custom',
  server:{middlewareMode:true, hmr:false, watch:null, ws:false}, optimizeDeps:{noDiscovery:true} })
after(() => vite.close())
const load = name => vite.ssrLoadModule('/src/'+name+'.ts')
const { box, cyl, torus, prism, rbox, sphere, cone, lathe } = await load('models/kit')
const { obbOverlap } = await load('editor/geom')
const { MODEL_MAP, getModel, getModelFootprints } = await load('models/registry')
const { modelCollider, collidersOverlap } = await load('editor/modelCollision')
const { checkObjectPlacement } = await load('editor/validation')
const { loadCustomAsset, clearCustomTemplates, getCustomTemplate } = await load('models/custom')
const level = 'level-0'
const definitions = []
function model(id, parts, footprint=[6,6], height=6) {
  const def={id:'collision-test-'+id,name:id,category:'structure',footprint,height,parts}
  MODEL_MAP.set(def.id,def)
  definitions.push(def.id)
  return def
}
after(() => { for (const id of definitions) MODEL_MAP.delete(id); clearCustomTemplates() })
const cube = model('cube',[box(1,1,1,0,.5,0,'#fff',{edge:0})],[1,1],1)
const small = model('small',[box(.1,.1,.1,0,.05,0,'#fff',{edge:0})],[.1,.1],.1)
const object = (def,patch={}) => ({id:'obstacle',kind:'object',levelId:level,modelId:def.id,x:0,z:0,rot:0,scale:1,...patch})
const place = (def,x,z,entities,shape={},rot=0,scale=1,ignoreId,ignoreCollisions) =>
  checkObjectPlacement(def,x,z,rot,scale,level,entities,getModelFootprints(),ignoreId,shape,ignoreCollisions).valid
const at = (def,x=0,z=0,shape={},rot=0,scale=1) => modelCollider(def,x,z,rot,scale,shape)

test('round outlines leave their empty bounding-box corners available', () => {
  const round=model('round',[cyl(1,1,1,0,.5,0,'#fff')],[2,2],1)
  assert.equal(place(small,.9,.9,[object(round)]),true)
  assert.equal(place(small,.65,.65,[object(round)]),false)
  assert.equal(place(round,0,0,[object(small,{x:.9,z:.9})]),true)
})

test('concave parts, hollow rings and the spaces between separate parts remain empty', () => {
  const concave=model('concave',[prism([[-2,0],[2,0],[2,1],[-1,1],[-1,3],[-2,3]],1,0,0,0,'#fff')])
  assert.equal(place(small,0,0,[object(concave)],{offsetY:2}),true)
  assert.equal(place(small,-1.5,0,[object(concave)],{offsetY:2}),false)
  const ring=model('ring',[torus(1,.15,0,1,0,'#fff')])
  assert.equal(place(small,0,0,[object(ring)],{offsetY:.95}),true)
  assert.equal(place(small,1,0,[object(ring)],{offsetY:.95}),false)
  const split=model('split',[box(.2,1,.2,-1,.5,0,'#fff'),box(.2,1,.2,1,.5,0,'#fff')])
  assert.equal(place(small,0,0,[object(split)]),true)
  assert.equal(place(small,1,0,[object(split)]),false)
})

test('table undersides allow an object while the top and legs still block it', () => {
  const table=model('table',[box(2,.1,2,0,1,0,'#fff'),
    ...[-.8,.8].flatMap(x=>[-.8,.8].map(z=>box(.1,1,.1,x,.5,z,'#fff')))])
  assert.equal(place(small,0,0,[object(table)],{offsetY:.3}),true)
  assert.equal(place(small,0,0,[object(table)],{offsetY:1}),false)
  assert.equal(place(small,.8,.8,[object(table)],{offsetY:.3}),false)
  assert.equal(place(small,0,0,[object(table)],{offsetY:1.05}),true)
})

test('catalog round tables use the rendered geometry for empty corners and real surfaces', () => {
  const def=getModel('round-dining-table')
  assert.ok(def)
  const [w,d]=def.footprint
  assert.equal(place(small,w/2-.03,d/2-.03,[object(def)],{offsetY:.7}),true)
  assert.equal(place(small,0,0,[object(def)],{offsetY:.71}),false)
})

test('geometry bounds include off-centre parts and actual heights beyond metadata', () => {
  const offset=model('offset',[box(.4,.4,.4,3,2,0,'#fff',{edge:0})],[1,1],.1)
  assert.equal(place(small,0,0,[object(offset)]),true)
  assert.equal(place(small,3,0,[object(offset)],{offsetY:1.9}),false)
  assert.equal(place(offset,0,0,[object(small,{x:3,offsetY:1.9})]),false)
  assert.equal(place(small,3,0,[object(offset)],{offsetY:3}),true)
})

test('containment, identical models and aligned partial penetrations are detected', () => {
  assert.equal(collidersOverlap(at(cube),at(cube)),true)
  assert.equal(collidersOverlap(at(cube),at(small,0,0,{offsetY:.4})),true)
  assert.equal(collidersOverlap(at(cube),at(cube,.999)),true)
  assert.equal(collidersOverlap(at(cube),at(cube,0,0,{offsetY:.999})),true)
  const across=model('across',[box(4,.2,.2,0,.5,0,'#fff',{edge:0})])
  assert.equal(collidersOverlap(at(across),at(across,0,0,{},Math.PI/2)),true)
  assert.equal(collidersOverlap(at(across,0,0,{},Math.PI/2),at(across)),true)
})

test('face, edge and corner contacts are valid and millimetre penetration is rejected', () => {
  for (const [x,z,y] of [[1,0,0],[1,1,0],[1,1,1],[0,0,1]]) {
    assert.equal(place(cube,x,z,[object(cube)],{offsetY:y}),true,JSON.stringify([x,z,y]))
  }
  assert.equal(place(cube,.999,0,[object(cube)]),false)
  assert.equal(place(cube,1.001,0,[object(cube)]),true)
  for (const angle of [.1,Math.PI/4,Math.PI/2,2]) {
    const fixed=at(cube,0,0,{},angle)
    assert.equal(collidersOverlap(fixed,at(cube,Math.cos(angle),-Math.sin(angle),{},angle)),false)
    assert.equal(collidersOverlap(fixed,at(cube,.999*Math.cos(angle),-.999*Math.sin(angle),{},angle)),true)
  }
})

test('triangle detection agrees with an independent box SAT over randomized poses', () => {
  let seed=0x518fe
  const random=()=>{ seed=(Math.imul(seed,1664525)+1013904223)>>>0; return seed/2**32 }
  const pose=()=>({x:random()*3-1.5,z:random()*3-1.5,rot:random()*Math.PI*2,
    scale:.3+random()*1.5,scaleX:.4+random()*1.5,scaleY:.4+random()*1.5,scaleZ:.4+random()*1.5,offsetY:random()*2-1})
  const obb=p=>({x:p.x,z:p.z,rot:p.rot,hw:p.scale*p.scaleX/2,hd:p.scale*p.scaleZ/2})
  for (let i=0;i<600;i++) {
    const a=pose(),b=pose()
    const expected=obbOverlap(obb(a),obb(b)) && a.offsetY < b.offsetY+b.scale*b.scaleY && b.offsetY < a.offsetY+a.scale*a.scaleY
    const ca=at(cube,a.x,a.z,a,a.rot,a.scale),cb=at(cube,b.x,b.z,b,b.rot,b.scale)
    assert.equal(collidersOverlap(ca,cb),expected,JSON.stringify({a,b}))
    assert.equal(collidersOverlap(cb,ca),expected,'reversed '+i)
  }
  const fixed=at(cube)
  const offsets=[-1.001,-1,-.999,-.5,0,.5,.999,1,1.001]
  for (const x of offsets) for (const z of offsets) for (const y of offsets) {
    assert.equal(collidersOverlap(fixed,at(cube,x,z,{offsetY:y})),
      Math.abs(x)<1 && Math.abs(z)<1 && Math.abs(y)<1,JSON.stringify([x,z,y]))
  }
})

test('curved primitives and hollow ceramic profiles preserve containment and cavities', () => {
  const parts=[rbox(2,2,2,.2,0,1,0,'#fff'),sphere(1,0,1,0,'#fff'),cone(1,2,0,1,0,'#fff')]
  for (const [i,part] of parts.entries()) {
    const def=model('curved-'+i,[part])
    assert.equal(place(small,0,0,[object(def)],{offsetY:.5}),false,'contained '+i)
    assert.equal(place(small,.99,.99,[object(def)],{offsetY:1.94}),true,'empty corner '+i)
  }
  const bowl=model('bowl',[lathe([[.9,0],[1,1],[.9,1],[.8,.1],[0,.1],[0,0]],0,0,0,'#fff')])
  assert.equal(place(small,0,0,[object(bowl)],{offsetY:.5}),true)
  assert.equal(place(small,.9,0,[object(bowl)],{offsetY:.5}),false)
})

test('rotated anisotropic scaling applies to geometry and its local offsets', () => {
  const offset=model('transform',[box(.2,.4,.2,1,.2,0,'#fff',{edge:0})])
  const obstacle=object(offset,{x:4,z:5,rot:Math.PI/2,scale:2,scaleX:1.5,scaleY:.5,scaleZ:2,offsetY:1})
  assert.equal(place(small,4,2,[obstacle],{offsetY:1.1}),false)
  assert.equal(place(small,4,5,[obstacle],{offsetY:1.1}),true)
  assert.equal(place(small,4,2,[obstacle],{offsetY:1.5}),true)
})

test('deleted, moved, ignored and different-level entities leave no phantom occupancy', () => {
  const old=object(cube)
  assert.equal(place(small,0,0,[old]),false)
  assert.equal(place(small,0,0,[]),true)
  assert.equal(place(small,0,0,[{...old,x:5}]),true)
  assert.equal(place(small,0,0,[old],{},0,1,old.id),true)
  assert.equal(place(small,0,0,[old],{},0,1,undefined,new Set([old.id])),true)
  assert.equal(place(small,0,0,[{...old,levelId:'other'}]),true)
  assert.equal(place(small,0,0,[{...old,modelId:'missing-asset'}]),true)
  assert.equal(place({...cube,noCollide:true},0,0,[old]),true)
})

test('wall apertures, frames and an opened door follow the actual wall geometry', () => {
  const wall={id:'wall',kind:'wall',levelId:level,a:[-2,0],b:[2,0],height:3,thickness:.2,color:'#fff'}
  const opening={id:'door',kind:'opening',wallId:wall.id,type:'door',offset:2,width:1.2,height:2.2,sill:0,style:'single',openAngle:90}
  assert.equal(place(small,0,0,[wall,opening],{offsetY:.8}),true)
  assert.equal(place(small,1,0,[wall,opening],{offsetY:.8}),false)
  assert.equal(place(small,0,0,[wall,opening],{offsetY:2.3}),false)
  assert.equal(place(small,-.57,0,[wall,opening],{offsetY:.8}),false)
  assert.equal(place(small,-.54,-.5,[wall,opening],{offsetY:.8}),false)
  assert.equal(place(small,0,0,[wall,{...opening,openAngle:0}],{offsetY:.8}),false)
  assert.equal(place(small,0,0,[wall,opening],{offsetY:.8}),true)
  assert.equal(place(small,0,0,[wall],{offsetY:.8}),false)
})

test('a continued stair does not retain the terminal guard removed from the rendered model', () => {
  const stairs=model('stairs',[box(.1,.1,.1,3,.05,0,'#fff')])
  stairs.stairs={rise:1,risers:6,going:.3,clearWidth:1,walk:[[0,0,0],[0,1,1]],opening:{x:0,z:0,w:1,d:1},
    terminalGuard:[box(.4,.4,.4,0,1.5,0,'#fff',{edge:0})]}
  const levels=[{id:level,name:'ground',elevation:0},{id:'upper',name:'upper',elevation:1}]
  const lower=object(stairs), upper=object(stairs,{id:'upper-stairs',levelId:'upper'})
  const check=entities=>checkObjectPlacement(small,0,0,0,1,level,entities,getModelFootprints(),undefined,
    {offsetY:1.45},undefined,levels).valid
  assert.equal(check([lower]),false)
  assert.equal(check([lower,upper]),true)
  assert.equal(check([lower]),false)
})

// An embedded GLB avoids external files and exercises the real import loader.
function glb(geometry, nodes=[{mesh:0}]) {
  const g=geometry.index ? geometry.toNonIndexed() : geometry
  const positions=g.getAttribute('position').array
  const bin=Buffer.from(positions.buffer,positions.byteOffset,positions.byteLength)
  const bounds=new THREE.Box3().setFromBufferAttribute(g.getAttribute('position'))
  const json={asset:{version:'2.0'},scene:0,scenes:[{nodes:nodes.map((_,i)=>i)}],nodes,
    meshes:[{primitives:[{attributes:{POSITION:0}}]}],buffers:[{byteLength:bin.length}],
    bufferViews:[{buffer:0,byteOffset:0,byteLength:bin.length}],
    accessors:[{bufferView:0,componentType:5126,count:positions.length/3,type:'VEC3',min:bounds.min.toArray(),max:bounds.max.toArray()}]}
  const text=Buffer.from(JSON.stringify(json)), jsonLength=Math.ceil(text.length/4)*4
  const total=12+8+jsonLength+8+bin.length
  const result=Buffer.alloc(total,0x20)
  result.writeUInt32LE(0x46546c67,0); result.writeUInt32LE(2,4); result.writeUInt32LE(total,8)
  result.writeUInt32LE(jsonLength,12); result.writeUInt32LE(0x4e4f534a,16); text.copy(result,20)
  const offset=20+jsonLength
  result.writeUInt32LE(bin.length,offset); result.writeUInt32LE(0x004e4942,offset+4); bin.copy(result,offset+8)
  return 'data:model/gltf-binary;base64,'+result.toString('base64')
}

test('imported meshes use loaded normalized geometry, finite height and refreshed templates', async () => {
  const imported={id:'collision-imported',name:'imported',category:'custom',footprint:[4,4],height:4,parts:[]}
  const geometry=new THREE.BoxGeometry(.4,.4,.4)
  const asset={...imported,dataUrl:glb(geometry,[{mesh:0,translation:[-1,0,0]},{mesh:0,translation:[1,0,0]}])}
  assert.ok(await loadCustomAsset(asset))
  assert.equal(place(small,0,0,[object(imported)]),true)
  assert.equal(place(small,1,0,[object(imported)]),false)
  assert.equal(place(small,1,0,[object(imported)],{offsetY:5}),true)
  assert.equal(place(imported,0,0,[object(small)]),true)
  assert.equal(place(imported,0,0,[object(small,{x:1})]),false)
  clearCustomTemplates()
  assert.equal(place(small,1,0,[object(imported)]),true)
  assert.ok(await loadCustomAsset({...asset,dataUrl:glb(geometry)}))
  assert.equal(place(small,0,0,[object(imported)]),false)
  assert.equal(place(small,1,0,[object(imported)]),true)
  geometry.dispose()
})

test('open imported surfaces do not create an infinite filled half-space', async () => {
  const imported={id:'collision-open',name:'open',category:'custom',footprint:[4,4],height:4,parts:[]}
  const geometry=new THREE.PlaneGeometry(4,4).rotateX(-Math.PI/2)
  assert.ok(await loadCustomAsset({...imported,dataUrl:glb(geometry)}))
  assert.equal(place(small,0,0,[object(imported)],{offsetY:.5}),true)
  assert.equal(place(small,0,0,[object(imported)],{offsetY:-.5}),true)
  assert.equal(place(small,0,0,[object(imported)],{offsetY:-.05}),false)
  geometry.dispose()
})

test('hidden imported groups and invisible material faces cannot block empty space', async () => {
  const imported={id:'collision-hidden',name:'hidden',category:'custom',footprint:[4,4],height:4,parts:[]}
  const geometry=new THREE.BoxGeometry(.4,.4,.4)
  const template=await loadCustomAsset({...imported,dataUrl:glb(geometry,[{mesh:0,translation:[-1,0,0]},{mesh:0,translation:[1,0,0]}])})
  assert.ok(template)
  const meshes=[]
  template.traverse(o=>{if(o instanceof THREE.Mesh) meshes.push(o)})
  meshes[0].visible=false
  meshes[1].material=meshes[1].material.clone()
  meshes[1].material.opacity=0
  assert.equal(place(small,-1,0,[object(imported)]),true)
  assert.equal(place(small,1,0,[object(imported)]),true)
  assert.ok(getCustomTemplate(imported.id))
  geometry.dispose()
})
