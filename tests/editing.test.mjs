import { after, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import * as THREE from 'three'

const vite = await createServer({configFile:false,appType:'custom',
  server:{middlewareMode:true,hmr:false,ws:false,watch:null},optimizeDeps:{noDiscovery:true}})
after(()=>vite.close())
const load=name=>vite.ssrLoadModule('/src/'+name+'.ts')
const {useEditor}=await load('editor/store')
const {footprintPolygon,polygonArea,polygonPanels,uncoveredPanels}=await load('editor/slabOutline')
const {containsPanel,panelsIntersect}=await load('editor/floorLayout')
const {buildSlab,slabHoleFits}=await load('editor/builders/slabs')
const {detectOuterBoundaries}=await load('editor/builders/rooms')
const {isValidDocument}=await load('editor/projectValidation')
const {planCorners}=await load('editor/planSize')
const {transformEntity}=await load('editor/groupTransform')
const {createBuildingEntity,buildBuildingShell,interiorToWorld,worldToInterior}=await load('editor/buildings')
const {shellKey}=await load('editor/buildingCache')
const {getModel,searchModels}=await load('models/registry')
const {createModelObject}=await load('models/kit')
const {CameraRig}=await load('editor/cameraRig')
const {handleEditShortcut}=await load('editor/shortcuts')
const {checkBuildingPlacement,checkOpeningPlacement}=await load('editor/validation')
const {SceneBuilder}=await load('ai/builder')
const {buildLevelCopy}=await load('editor/plan')
const {runMcpTool}=await load('mcp/tools')
const initial=useEditor.getState(), get=useEditor.getState
beforeEach(()=>useEditor.setState(initial,true))
const levelId='level-0'
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`)
const slab=(extra={})=>({id:'slab',kind:'slab',levelId,x:0,z:0,w:8,d:8,rot:0,thickness:.2,style:'oak',...extra})
const wall=(id,a,b)=>({id,kind:'wall',levelId,a,b,height:3.2,thickness:.16,color:'#ffffff'})
const loop=points=>points.map((p,i)=>wall('wall'+i,p,points[(i+1)%points.length]))
const object=(id,x=0)=>({id,kind:'object',levelId,modelId:'square-dining-table',x,z:0,rot:0,scale:1})
const rayHit=(group,x,z)=>{
  group.updateMatrixWorld(true)
  return new THREE.Raycaster(new THREE.Vector3(x,10,z),new THREE.Vector3(0,-1,0)).intersectObject(group,true).length>0
}

test('copy snapshots survive edits and deletion, repeated pastes are independent and undoable',()=>{
  get().addEntity(object('table'))
  get().select('table')
  const history=get().past.length, revision=get().revision
  get().copySelected()
  assert.equal(get().past.length,history)
  assert.equal(get().revision,revision)
  get().updateEntity('table',{x:20},true)
  get().removeEntity('table')
  get().pasteClipboard()
  const first=get().doc.entities[get().selectedId]
  near(first.x,.7)
  get().pasteClipboard()
  const second=get().doc.entities[get().selectedId]
  near(second.x,1.4)
  assert.notEqual(first.id,second.id)
  get().undo()
  assert.equal(get().doc.entities[second.id],undefined)
  assert.deepEqual(get().doc.entities[first.id],first)
  get().redo()
  assert.deepEqual(get().doc.entities[second.id],second)
})

test('cut carries hosted openings, can paste on another level and restores in one undo',()=>{
  const host=wall('wall',[0,0],[6,0])
  const door={id:'door',kind:'opening',type:'door',wallId:'wall',offset:3,width:1,height:2.1,sill:0,style:'single'}
  get().addEntities([host,door])
  get().select('door')
  get().cutSelected()
  assert.equal(get().doc.entityOrder.length,0)
  get().undo()
  assert.equal(get().doc.entityOrder.length,2)
  get().addLevel(true,false)
  const upper=get().doc.activeLevelId
  get().pasteClipboard()
  const copied=get().doc.entities[get().selectedId]
  assert.equal(copied.levelId,upper)
  const copiedDoor=Object.values(get().doc.entities).find(e=>e.kind==='opening' && e.wallId===copied.id)
  assert.ok(copiedDoor)
  assert.notEqual(copiedDoor.id,door.id)
  assert.ok(isValidDocument(get().doc))
})

test('multi-selection clipboard preserves holes and roof elevations, select-all stays on the active level',()=>{
  get().addEntities([slab({holes:[{id:'hole',x:1,z:1,w:1,d:1,rot:.2}]}),object('table'),
    {id:'roof',kind:'roof',levelId,x:0,z:0,w:8,d:8,rot:0,style:'flat',finish:'slate',pitch:0,eaveY:3.2,overhang:0}])
  get().selectAll()
  assert.equal(get().selectedIds.length,3)
  get().copySelected()
  get().addLevel(true,false)
  get().pasteClipboard()
  const copies=get().selectedIds.map(id=>get().doc.entities[id])
  assert.equal(copies.length,3)
  const copied=copies.find(e=>e.kind==='slab')
  near(copied.holes[0].x,1.7)
  assert.notEqual(copied.holes[0].id,'hole')
  near(copies.find(e=>e.kind==='roof').eaveY,6.4)
  get().selectAll()
  assert.equal(get().selectedIds.length,3)
})

test('Ctrl+D keeps the clipboard and the existing building spacing behavior',()=>{
  get().addEntity(object('table'))
  get().select('table')
  get().copySelected()
  const clipboard=get().clipboard
  const house=createBuildingEntity('villa',levelId,30,0)
  get().addEntity(house)
  get().select(house.id)
  get().duplicateSelected()
  near(get().doc.entities[get().selectedId].x,house.x+house.width+4)
  assert.equal(get().clipboard,clipboard)
})

test('keyboard shortcuts dispatch Ctrl and Cmd while preserving input editing, IME and browser state',()=>{
  const previous=globalThis.HTMLElement
  class Element {constructor(tagName,editable=false){this.tagName=tagName;this.isContentEditable=editable}}
  globalThis.HTMLElement=Element
  try {
    let called='',cancelled=0,prevented=0
    const names=['copySelected','cutSelected','pasteClipboard','selectAll','duplicateSelected','undo','redo']
    const actions=Object.fromEntries(names.map(name=>[name,()=>{called=name}]))
    const event=(key,extra={})=>({key,ctrlKey:true,metaKey:false,altKey:false,shiftKey:false,defaultPrevented:false,isComposing:false,target:null,preventDefault(){prevented++},...extra})
    for(const [key,name] of [['c','copySelected'],['x','cutSelected'],['v','pasteClipboard'],['a','selectAll'],['d','duplicateSelected'],['z','undo'],['y','redo']]) {
      assert.ok(handleEditShortcut(event(key),actions,()=>cancelled++))
      assert.equal(called,name)
      assert.ok(handleEditShortcut(event(key,{ctrlKey:false,metaKey:true}),actions,()=>cancelled++))
    }
    handleEditShortcut(event('z',{shiftKey:true}),actions,()=>{})
    assert.equal(called,'redo')
    const count=prevented
    for(const target of [new Element('INPUT'),new Element('TEXTAREA'),new Element('SELECT'),new Element('DIV',true)]) {
      assert.equal(handleEditShortcut(event('v',{target}),actions,()=>{}),false)
    }
    for(const extra of [{isComposing:true},{defaultPrevented:true},{altKey:true},{ctrlKey:false}]) {
      assert.equal(handleEditShortcut(event('v',extra),actions,()=>{}),false)
    }
    assert.equal(prevented,count)
    assert.equal(cancelled,14)
  } finally {globalThis.HTMLElement=previous}
})

test('arbitrary diagonal and concave rooms generate one exact floor and preserve empty space',()=>{
  get().addEntities(loop([[0,0],[7,0],[7,2],[4,2],[3,5],[0,5]]))
  const result=get().fillRooms()
  assert.equal(result.slabs.length,1)
  const floor=result.slabs[0]
  near(polygonArea([footprintPolygon(floor)]),24.5)
  assert.ok(floor.outline.length>4)
  assert.equal(containsPanel(floor,{x:6,z:4,w:0,d:0,rot:0}),false)
  const mesh=buildSlab(floor,0)
  assert.equal(rayHit(mesh,6,4),false)
  assert.equal(rayHit(mesh,2,4),true)
  const state=get()
  assert.equal(get().fillRooms().slabs.length,0)
  assert.equal(get(),state)
  assert.ok(isValidDocument(JSON.parse(JSON.stringify(get().doc))))
  const upper=get().addLevel()
  assert.deepEqual(upper.slabs[0].outline,floor.outline)
  near(polygonArea([footprintPolygon(upper.slabs[0])]),24.5)
})

test('auto floors cover the full irregular outer wall perimeter including areas without a room boundary',()=>{
  const perimeter=loop([[0,0],[8,0],[8,6],[5,6],[5,3],[3,3],[3,6],[0,6]])
  const partialPartitions=[wall('partial-a',[0,2],[2,2]),wall('partial-b',[2,2],[2,5])]
  get().addEntities([...perimeter,...partialPartitions])
  const boundaries=detectOuterBoundaries([...perimeter,...partialPartitions])
  assert.equal(boundaries.length,1)
  const boundaryArea=Math.abs(boundaries[0].reduce((sum,p,index)=>{
    const next=boundaries[0][(index+1)%boundaries[0].length]
    return sum+p[0]*next[1]-next[0]*p[1]
  },0))/2
  near(boundaryArea,42)
  const result=get().fillRooms()
  assert.equal(result.slabs.length,1)
  near(polygonArea(result.slabs.map(footprintPolygon)),42)
  assert.equal(containsPanel(result.slabs[0],{x:4,z:4,w:0,d:0,rot:0}),false)
  assert.equal(containsPanel(result.slabs[0],{x:1,z:4,w:0,d:0,rot:0}),true)
})

test('adjacent rooms form a merged floor while disconnected rooms stay separate',()=>{
  get().addEntities([...loop([[0,0],[8,0],[8,4],[0,4]]),wall('partition',[4,0],[4,4]),
    ...loop([[12,0],[15,0],[14,3]]).map(e=>({...e,id:'remote'+e.id}))])
  const result=get().fillRooms()
  assert.equal(result.slabs.length,2)
  near(polygonArea(result.slabs.map(footprintPolygon)),36.5)
  assert.ok(result.slabs.every(s=>!containsPanel(s,{x:10,z:2,w:0,d:0,rot:0})))
})

test('partial existing coverage is subtracted without replacement and persistent voids stay empty',()=>{
  get().addEntities(loop([[-4,-4],[4,-4],[4,4],[-4,4]]))
  const island=slab({id:'island',w:2,d:2,style:'tile'})
  get().addEntity(island)
  const {slabs:[floor]}=get().fillRooms()
  assert.equal(get().doc.entities.island,island)
  near(polygonArea([footprintPolygon(floor)]),60)
  assert.equal(floor.voids.length,1)
  assert.equal(panelsIntersect(floor,island),false)
  assert.equal(containsPanel(floor,{x:0,z:0,w:0,d:0,rot:0}),false)
  assert.equal(slabHoleFits(floor,{x:0,z:0,w:.5,d:.5,rot:0}),false)
  assert.equal(slabHoleFits(floor,{x:2.5,z:2.5,w:.5,d:.5,rot:0}),true)
  assert.equal(rayHit(buildSlab(floor,0),0,0),false)
  assert.equal(get().fillRooms().slabs.length,0)
  assert.ok(isValidDocument(get().doc))
  get().undo()
  assert.equal(get().doc.entities[floor.id],undefined)
  assert.equal(get().doc.entities.island,island)
})

test('polygon dimensions, rotation, selection and building conversions preserve their contour',()=>{
  const [panel]=polygonPanels([[[[0,0],[4,0],[4,1],[1,1],[1,4],[0,4]]]])
  const floor=slab({...panel})
  get().addEntity(floor)
  get().updateEntity(floor.id,{w:8,rot:.4,x:10},true)
  const scaled=get().doc.entities[floor.id]
  near(polygonArea([footprintPolygon(scaled)]),14)
  assert.deepEqual(planCorners(get().doc,scaled),footprintPolygon(scaled)[0])
  const moved=transformEntity(scaled,{dx:3,dz:-2,angle:.3,origin:[0,0]})
  assert.deepEqual(moved.outline,scaled.outline)
  const house=createBuildingEntity('villa',levelId,25,12,.7)
  const interiorLevel=house.interior.levels[0].id
  house.interior.entities[floor.id]={...floor,levelId:interiorLevel}
  house.interior.entityOrder.push(floor.id)
  const world=interiorToWorld(house.interior,house,0,[])
  assert.deepEqual(world.entities[floor.id].outline,floor.outline)
  assert.deepEqual(worldToInterior(world,house,0).entities[floor.id].outline,floor.outline)
})

test('concave hole fitting checks edges and rejects malformed saved outlines',()=>{
  const [panel]=polygonPanels([[[[-3,-3],[3,-3],[3,3],[1,3],[1,-1],[-1,-1],[-1,3],[-3,3]]]])
  const floor=slab(panel)
  assert.equal(slabHoleFits(floor,{x:0,z:1,w:4,d:1,rot:0}),false)
  get().addEntity(floor)
  assert.ok(isValidDocument(get().doc))
  for (const outline of [[[0,0],[1,0],[0,1]], [[-.5,-.5],[.5,.5],[-.5,.5],[.5,-.5]], [[0,0],[0,0],[.5,.5]], [[NaN,0],[.5,0],[0,.5]]]) {
    assert.equal(isValidDocument({...get().doc,entities:{slab:{...floor,outline}}}),false)
  }
})

test('balcony and decoration models are searchable, finite and wall art gets a default mounting height',()=>{
  const ids=['balcony-platform','balcony-railing','balcony-table','balcony-chair','square-dining-table','wall-art','family-portrait']
  for(const id of ids) {
    const model=getModel(id)
    assert.ok(model)
    assert.ok(createModelObject(model).children.length)
  }
  assert.equal(searchModels('阳台').length>=4,true)
  assert.ok(searchModels('方形桌').some(m=>m.id==='square-dining-table'))
  for(const id of ['wall-art','family-portrait']) {
    const builder=new SceneBuilder(get().doc,levelId)
    const placed=builder.addObject(id,0,0)
    assert.ok(placed)
    assert.equal(placed.offsetY,getModel(id).mountHeight)
    assert.ok(placed.offsetY>1)
  }
})

test('residential templates get accessible guarded upper balconies visible in the city shell',()=>{
  for(const template of ['villa','townhouse']) {
    const house=createBuildingEntity(template,levelId,0,0)
    const all=Object.values(house.interior.entities)
    const balconies=all.filter(e=>e.kind==='slab' && e.style==='deck')
    assert.equal(balconies.length,house.floors-1)
    assert.equal(all.filter(e=>e.modelId==='balcony-railing').length,3*(house.floors-1))
    for(const balcony of balconies) {
      const wall=all.find(e=>e.kind==='wall' && e.levelId===balcony.levelId && Math.abs((e.a[0]+e.b[0])/2-balcony.x)<.01 && Math.abs(e.a[1]-house.depth/2)<.01 && Math.abs(e.b[1]-house.depth/2)<.01)
      const openings=all.filter(e=>e.kind==='opening' && e.wallId===wall.id)
      const door=openings.find(e=>e.type==='door')
      assert.ok(door)
      assert.equal(door.sill,0)
      assert.ok(checkOpeningPlacement(wall,door.offset,door.width,door.height,door.sill,openings,door.id).valid)
    }
    const shell=buildBuildingShell(house)
    const bounds=new THREE.Box3().setFromObject(shell)
    assert.ok(bounds.max.z>house.depth/2+1.4)
    const key=shellKey(house)
    const railing=all.find(e=>e.modelId==='balcony-railing')
    house.interior.entities[railing.id]={...railing,offsetY:.2}
    assert.notEqual(shellKey(house),key)
    const before=get().doc
    get().addEntity(house)
    assert.ok(isValidDocument(get().doc))
    useEditor.setState({doc:before})
  }
  assert.equal(Object.values(createBuildingEntity('office',levelId,0,0).interior.entities).some(e=>e.modelId==='balcony-railing'),false)
})

test('building clearance includes balcony projections',()=>{
  const house=createBuildingEntity('villa',levelId,0,0)
  const obstacle=wall('obstacle',[2,house.depth/2+1],[5,house.depth/2+1])
  assert.equal(checkBuildingPlacement(house,levelId,[obstacle],new Map()).valid,false)
})

test('Alt-left and middle drags follow camera right and up in perspective, parallel and plan views',()=>{
  const previousWindow=globalThis.window
  globalThis.window=new EventTarget()
  const event=(type,props)=>Object.assign(new Event(type,{cancelable:true}),props)
  try {
    for(const projection of ['perspective','parallel','plan']) for(const azimuth of [0,.7,2.5]) for(const button of [0,1]) {
      const dom=new EventTarget()
      dom.clientWidth=1200
      dom.clientHeight=800
      const rig=new CameraRig(new THREE.PerspectiveCamera(50,1.5,.01,1200),dom)
      rig.parallel=projection==='parallel'
      rig.planLock=projection==='plan'
      rig.azimuth=azimuth
      rig.polar=projection==='parallel'?Math.PI/2:1.1
      rig.apply()
      const initialTarget=rig.target.clone()
      const right=new THREE.Vector3().setFromMatrixColumn(rig.activeCamera.matrix,0)
      const up=new THREE.Vector3().setFromMatrixColumn(rig.activeCamera.matrix,1)
      const normal=new THREE.Vector3().setFromMatrixColumn(rig.activeCamera.matrix,2)
      const scale=rig.metresPerPixel
      dom.dispatchEvent(event('pointerdown',{button,altKey:button===0,pointerId:1,clientX:100,clientY:100}))
      window.dispatchEvent(event('pointermove',{pointerId:1,clientX:120,clientY:130}))
      const delta=rig.target.clone().sub(initialTarget)
      near(delta.dot(right),-20*scale)
      near(delta.dot(up),30*scale)
      near(delta.dot(normal),0)
      if(projection!=='plan') assert.ok(delta.y>0)
      rig.dispose()
    }
  } finally {globalThis.window=previousWindow}
})

test('polygon subtraction preserves coverage across rotated existing panels',()=>{
  const target={x:0,z:0,w:8,d:8,rot:0}
  const existing={x:0,z:0,w:3,d:3,rot:.6}
  const result=uncoveredPanels([target],[existing])
  near(polygonArea(result.map(footprintPolygon)),55)
  assert.ok(result.every(part=>!panelsIntersect(part,existing)))
  assert.equal(uncoveredPanels([target],[existing,...result]).length,0)
})

test('copying a residential floor keeps structural balcony railings without indoor furniture',()=>{
  const house=createBuildingEntity('villa',levelId,0,0)
  const upper=house.interior.levels[1].id
  const sources=[...Object.values(house.interior.entities),{...object('table'),levelId:upper}]
  const copies=buildLevelCopy(sources,upper,'new-floor',false)
  assert.equal(copies.filter(e=>e.modelId==='balcony-railing').length,3)
  assert.equal(copies.some(e=>e.modelId==='square-dining-table'),false)
  assert.equal(copies.filter(e=>e.kind==='slab' && e.style==='deck').length,1)
})

test('MCP wall art uses the default mounting height and honors explicit zero',async()=>{
  const first=await runMcpTool('place_model',{modelId:'wall-art',x:0,z:0,offsetY:0})
  assert.ok(first.ok)
  near(Object.values(get().doc.entities)[0].offsetY??0,0)
  const second=await runMcpTool('place_model',{modelId:'family-portrait',x:5,z:0})
  assert.ok(second.ok)
  const portrait=Object.values(get().doc.entities).find(e=>e.modelId==='family-portrait')
  near(portrait.offsetY,getModel('family-portrait').mountHeight)
})
