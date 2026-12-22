import { after, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import * as THREE from 'three'

// Use the same module transforms as the app, including import.meta.glob in the catalog.
const vite = await createServer({
  configFile: false,
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => vite.close())
const load = (name) => vite.ssrLoadModule('/src/' + name + '.ts')
const { useEditor } = await load('editor/store')
const { snapValue, dist2, pathCenterlinesCross, distanceToPathCenter } = await load('editor/geom')
const { parseValue, draftPoint, wallAngle, endPoint } = await load('editor/precision')
const { detectRooms } = await load('editor/builders/rooms')
const { checkWallPlacement, checkWallEdit, checkOpeningPlacement } = await load('editor/validation')
const { checkSlabHoles, moveSlabHoles } = await load('editor/builders/slabs')
const { buildRoof, roofRise } = await load('editor/builders/roofs')
const { cutFloorOpening } = await load('editor/slabHoles')
const { openingStatus, syncStairOpenings } = await load('editor/stairOpenings')
const { previewStairStack, stairFloorReference, stairFloorSnap } = await load('editor/stairStack')
const { containsPanel, panelsIntersect } = await load('editor/floorLayout')
const { polygonArea, footprintPolygon } = await load('editor/slabOutline')
const { createBuildingEntity, interiorToWorld, worldToInterior } = await load('editor/buildings')
const { createPlanRoom, completeLevelRooms, planPlacementError } = await load('editor/plan')
const { createSampleDocument, SAMPLE_VIEW } = await load('editor/sample')
const { getProjectPayload, parseProjectText, isValidDocument, readAutosave, writeAutosave, clearAutosave } = await load('editor/fileIO')
const { executePlan } = await load('ai/executor')
const { runMcpTool, MCP_TOOLS } = await load('mcp/tools')
const { planCorners } = await load('editor/planSize')
const { objectSize } = await load('editor/objectSize')
const { onWorktop, checkObjectPlacement, objectOBB } = await load('editor/validation')
const { CATALOG_MODELS, MODEL_MAP, getModel, getModelFootprints } = await load('models/registry')
const { setEditorScene } = await load('editor/engineRef')
const { cyclesPacket, renderSize, parseRenderOptions, pngSize } = await load('editor/cycles')
const { easedBox } = await load('models/profiles')
const { DOOR_STYLES, WINDOW_STYLES, ROOF_STYLES, VISUAL_STYLES, hasLinework, usesDepthPass, windowPaneCount } = await load('editor/types')
const { buildModelTemplate, createModelObject, disposeModelCache } = await load('models/kit')
const { surfaceSnap, spatialDistance } = await load('editor/measure')
const { wallJoints, squareEnds } = await load('editor/wallJoints')
const { wallSection, SectionCaps } = await load('editor/section')
const { buildWall } = await load('editor/builders/walls')
const { buildExportScene } = await load('editor/fileIO')
const { snapLength, snapFractions, relationalWallPoint, relationalRectCorner } = await load('editor/relationalSnap')
const { roadNetwork, roadSections, junctionCorners, nearestRoadPoint } = await load('editor/roadNetwork')
const { buildPath } = await load('editor/builders/paths')
const { roadCrossingCenters } = await load('editor/builders/roadDetails')
const { auditStairs, stairOpening, stairPoint, stairMetrics, circulationClearances } = await load('editor/circulation')
const { furnishInterior } = await load('editor/furnish')
const { ObjectInstances } = await load('editor/objectInstances')
const { transformEntity } = await load('editor/groupTransform')
const { planSelectionOutline } = await load('editor/planDrawing')
const { screenRectFromPoints, screenBoundsSelected } = await load('editor/screenSelection')
const { verticalRayScene } = await load('editor/verticalRay')
const { BuildingCache, shellKey } = await load('editor/buildingCache')

const get = useEditor.getState
const initial = get()
beforeEach(() => useEditor.setState(initial, true))
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, actual + ' != ' + expected)
const levelId = 'level-0'
const wall = (id, a, b) => ({ id, kind: 'wall', a, b, levelId, height: 3.2, thickness: 0.16, color: '#ffffff' })
const box = [wall('a', [0, 0], [6, 0]), wall('b', [6, 0], [6, 4]), wall('c', [6, 4], [0, 4]), wall('d', [0, 4], [0, 0])]
const door = { id: 'door', kind: 'opening', type: 'door', wallId: 'a', width: 1, height: 2.1, offset: 2, sill: 0, style: 'single' }
const hole = { id: 'h', x: 2, z: 1, w: 1.6, d: 0.6, rot: Math.PI / 6 }
const slab = { id: 's', kind: 'slab', levelId, x: 0, z: 0, w: 8, d: 6, rot: 0, thickness: 0.2, style: 'tile', holes: [hole] }

test('Ctrl selection adds and toggles members while ordinary and empty selection replace the set', () => {
  get().newProject()
  get().addEntities([wall('select-a', [0, 0], [4, 0]), wall('select-b', [0, 2], [4, 2])], false)
  get().select('select-a')
  get().select('select-b', true)
  assert.equal(get().selectedId, 'select-b')
  assert.deepEqual(get().selectedIds, ['select-a', 'select-b'])
  get().select('select-a', true)
  assert.equal(get().selectedId, 'select-b')
  assert.deepEqual(get().selectedIds, ['select-b'])
  get().select('select-a')
  assert.deepEqual(get().selectedIds, ['select-a'])
  get().select(null)
  assert.equal(get().selectedId, null)
  assert.deepEqual(get().selectedIds, [])
})

test('drag selection uses contain and crossing windows and applies additive sets atomically', () => {
  const leftToRight = screenRectFromPoints([10, 10], [80, 80])
  const rightToLeft = screenRectFromPoints([80, 80], [10, 10])
  const inside = { left: 20, top: 20, right: 70, bottom: 70 }
  const partial = { left: 70, top: 20, right: 100, bottom: 70 }
  assert.deepEqual(leftToRight, rightToLeft)
  assert.equal(screenBoundsSelected(inside, leftToRight, false), true)
  assert.equal(screenBoundsSelected(partial, leftToRight, false), false)
  assert.equal(screenBoundsSelected(partial, rightToLeft, true), true)

  get().newProject()
  get().addEntities([wall('box-a', [0, 0], [4, 0]), wall('box-b', [0, 2], [4, 2]), wall('box-c', [0, 4], [4, 4])], false)
  get().selectMany(['box-a', 'box-b', 'box-a', 'missing'])
  assert.equal(get().selectedId, 'box-b')
  assert.deepEqual(get().selectedIds, ['box-a', 'box-b'])
  get().selectMany(['box-b', 'box-c'], true)
  assert.equal(get().selectedId, 'box-c')
  assert.deepEqual(get().selectedIds, ['box-a', 'box-b', 'box-c'])
  get().selectMany([], true)
  assert.equal(get().selectedId, 'box-c')
  assert.deepEqual(get().selectedIds, ['box-a', 'box-b', 'box-c'])
  get().selectMany([])
  assert.equal(get().selectedId, null)
  assert.deepEqual(get().selectedIds, [])
})

test('group transforms apply one rigid translation, preserve slab holes and undo as one edit', () => {
  const sourceWall = wall('move-wall', [0, 0], [4, 0])
  const sourceSlab = structuredClone(slab)
  sourceSlab.id = 'move-slab'
  get().newProject()
  get().addEntities([sourceWall, sourceSlab], false)
  get().select(sourceWall.id)
  get().select(sourceSlab.id, true)
  get().beginHistory('整体移动')
  get().transformEntities([
    transformEntity(sourceWall, { dx: 3, dz: -2, angle: 0, origin: [2, 1] }),
    transformEntity(sourceSlab, { dx: 3, dz: -2, angle: 0, origin: [2, 1] }),
  ])
  assert.deepEqual(get().doc.entities[sourceWall.id].a, [3, -2])
  assert.deepEqual(get().doc.entities[sourceWall.id].b, [7, -2])
  assert.deepEqual(get().doc.entities[sourceSlab.id].holes, moveSlabHoles(sourceSlab, get().doc.entities[sourceSlab.id]))
  get().undo()
  assert.deepEqual(get().doc.entities[sourceWall.id], sourceWall)
  assert.deepEqual(get().doc.entities[sourceSlab.id], sourceSlab)
})

test('plan selection outlines cover individually selected objects, slabs, buildings and paths', () => {
  const document = structuredClone(get().doc)
  const placedSlab = { ...structuredClone(slab), id: 'outline-slab', x: 4, z: -2, rot: Math.PI / 4 }
  const placedObject = { id: 'outline-object', kind: 'object', levelId, modelId: 'monitor-27', x: -3, z: 1, rot: Math.PI / 2, scale: 1 }
  const placedBuilding = { id: 'outline-building', kind: 'building', levelId, templateId: 'villa', name: 'A', x: 10, z: 8,
    width: 12, depth: 7, rot: Math.PI / 4, floors: 1, floorHeight: 3.2, interior: createBuildingEntity('villa', levelId, 10, 8).interior }
  const placedPath = { id: 'outline-path', kind: 'path', levelId, pathType: 'road', points: [[-2, -3], [0, -1], [3, -2]],
    width: 4, style: 'asphalt', sidewalk: false, lanes: 2, bridgeHeight: 2.6, railings: true }
  document.entities = { [placedSlab.id]: placedSlab, [placedObject.id]: placedObject, [placedBuilding.id]: placedBuilding, [placedPath.id]: placedPath }
  const slabOutline = planSelectionOutline(document, placedSlab)
  assert.equal(slabOutline.length, 4)
  near(slabOutline[0][0], 4 - 7 * Math.SQRT1_2)
  near(slabOutline[0][1], -2 + Math.SQRT1_2)
  assert.equal(planSelectionOutline(document, placedObject).length, 4)
  const buildingOutline = planSelectionOutline(document, placedBuilding)
  assert.equal(buildingOutline.length, 4)
  near(buildingOutline[0][0], 10 - 9.5 * Math.SQRT1_2)
  near(buildingOutline[0][1], 8 + 2.5 * Math.SQRT1_2)
  assert.deepEqual(planSelectionOutline(document, placedPath), placedPath.points)
})

test('wall cuts respect sill, head, mitres and the active storey', () => {
  const window = { ...door, type: 'window', id: 'w', offset: 4, sill: 0.9, width: 1.4, height: 1.5 }
  const area = y => {
    const mesh = wallSection(box[0], squareEnds, [window, door, { ...door, wallId: 'b', offset: 5 }], y)
    let sum = 0
    for (let i = 0; i < mesh.length; i += 9) {
      const [x,,z, u,,v, a,,b] = mesh.slice(i, i+9)
      sum += Math.abs((u-x)*(b-z) - (a-x)*(v-z))/2
    }
    return sum
  }
  near(area(0.5), 5 * 0.16)
  near(area(1.2), 3.6 * 0.16)
  near(area(2.2), 4.6 * 0.16)
  near(area(2.6), 6 * 0.16)
  near(area(3.2), 0)
  const caps = new SectionCaps()
  const above = { ...box[1], id: 'upper', levelId: 'upper' }
  const entities = Object.fromEntries([...box, above, door, window].map(e => [e.id, e]))
  const joints = wallJoints(Object.values(entities))
  caps.update(entities, joints, levelId, 0, 1.2)
  assert.equal(caps.children.length, 4)
  const first = caps.children.find(c => c.userData.entityId === 'a')
  const attr = first.geometry.getAttribute('position')
  assert.equal(attr.count, 18)
  assert.equal(attr.getX(0), Math.fround(-0.08))
  assert.equal(attr.getX(1), Math.fround(0.08))
  caps.update(entities, joints, 'upper', 3.2, 0.943)
  near(caps.plane.constant, 4.143)
  assert.deepEqual(caps.children.map(c => c.userData.entityId), ['upper'])
  caps.dispose()
  assert.equal(caps.children.length, 0)
})

test('tools reveal hidden geometry without adding edits to the history', () => {
  get().patchSettings({sectionHeight:1.2})
  get().setTool('wall')
  assert.equal(get().settings.sectionHeight,1.2)
  get().setTool('roof')
  assert.equal(get().settings.sectionHeight,null)
  get().patchSettings({sectionHeight:0.943})
  get().setPathType('road')
  assert.equal(get().settings.sectionHeight,null)
  get().setTool('slab')
  get().patchSettings({sectionHeight:1.2, planMode:true, planSite:false})
  get().setSlabStyle('deck')
  assert.equal(get().settings.planSite,true)
  assert.equal(get().settings.sectionHeight,null)
  assert.equal(get().past.length,0)
  assert.equal(get().dirty,false)
})

test('metric inputs and symmetric nearest grid points', () => {
  for (const raw of ['4321', '4.321m', '4321 mm', '432,1厘米', '4.321 米']) assert.equal(parseValue(raw, 'mm'), 4.321)
  for (const value of ['', 'm', '1+2', '3 km', 'NaN']) assert.equal(parseValue(value, 'm'), null)
  for (const sign of [-1, 1]) near(snapValue(sign * 1.005, 0.01), sign * 1.01)
  assert.deepEqual(draftPoint([3.4561, -2.2116], undefined, get().settings, true).point, [3.456, -2.212])
})

test('constrained diagonal preserves exact length independently of grid endpoints', () => {
  const a = [-0.052, 1.111]
  const b = endPoint(a, 4.321, 45)
  near(dist2(a, b), 4.321)
  near(wallAngle(a, b), 45)
  const { point } = draftPoint(b, a, get().settings, false)
  near(dist2(a, point), 4.32)
  near(wallAngle(a, point), 45)
})

test('relational snapping preserves equal lengths, fractions, axes and rectangles', () => {
  near(snapLength(5.98, [6], 0.05).value, 6)
  assert.ok(snapFractions([6]).includes(3))
  const entities = [
    wall('ref', [0,0], [6,0]),
    wall('vertical', [10,0], [10,4]),
  ]
  const equal = relationalWallPoint([5.98,0.3], [0,0], entities, levelId, 0.12)
  assert.equal(equal?.label, '相同长度并行')
  assert.deepEqual(equal?.point, [6,0])
  const axis = relationalWallPoint([0.03,2.2], undefined, entities, levelId, 0.05)
  assert.equal(axis?.label, '垂直平齐')
  const rect = relationalRectCorner([0,0], [2.98,1.98], entities, levelId, 0.08)
  assert.deepEqual(rect?.point, [3,2])
})

test('distant shells instance identical geometry and release only after the last building', () => {
  const a = createBuildingEntity('villa', levelId, 0, 0)
  const b = createBuildingEntity('villa', levelId, 10, 20, 1)
  assert.equal(shellKey(a), shellKey(b))
  const cache = new BuildingCache(), world = new THREE.Group()
  const first = cache.acquire(a), second = cache.acquire(b)
  assert.equal(first.batch, second.batch)
  world.add(first.group, second.group)
  second.group.position.set(10,0,20)
  for (const view of [first,second]) assert.ok(view.batch.append(view.group))
  first.batch.upload()
  const mesh = world.children.find(m => m.isInstancedMesh)
  assert.equal(mesh.count,2)
  const matrix = new THREE.Matrix4()
  mesh.getMatrixAt(1,matrix)
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(matrix).toArray(),[10,0,20])
  first.batch.hide()
  assert.equal(mesh.visible,false)
  assert.equal(mesh.count,0)
  first.release()
  assert.equal(mesh.parent,world)
  second.release()
  assert.equal(mesh.parent,null)
  cache.dispose()
  Object.values(b.interior.entities).find(e=>e.kind==='slab').holes = [hole]
  assert.notEqual(shellKey(a), shellKey(b))
})

test('roads create one fused junction patch and do not duplicate the node', () => {
  const roads = [
    { id:'road-a', kind:'path', levelId, pathType:'road', points:[[-10,0],[10,0]], width:6, style:'urban', sidewalk:true, lanes:2, bridgeHeight:0, railings:false },
    { id:'road-b', kind:'path', levelId, pathType:'road', points:[[0,-10],[0,10]], width:4, style:'urban', sidewalk:true, lanes:2, bridgeHeight:0, railings:false },
  ]
  const layouts = roadNetwork(roads)
  const patched = [...layouts.values()].filter(l => l.patches.length)
  assert.equal(patched.length, 1)
  assert.equal(patched[0].patches.length, 1)
  const group = buildPath(roads[0], 0, { layouts })
  assert.ok(group.children.length >= 3)
  group.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose() })
})

test('T and angled road contacts share one layout without duplicate patches', () => {
  const roads = [
    { id:'main', kind:'path', levelId, pathType:'road', points:[[-12,0],[12,0]], width:8, style:'urban', sidewalk:true, lanes:4, bridgeHeight:0, railings:false },
    { id:'tee', kind:'path', levelId, pathType:'road', points:[[0,0],[0,10]], width:3, style:'urban', sidewalk:false, lanes:1, bridgeHeight:0, railings:false },
    { id:'angle', kind:'path', levelId, pathType:'road', points:[[0,0],[8,8]], width:4, style:'urban', sidewalk:true, lanes:2, bridgeHeight:0, railings:false },
  ]
  const layouts = roadNetwork(roads)
  const owners = [...layouts.values()].filter(layout => layout.patches.length)
  assert.equal(owners.length, 1)
  assert.equal(owners[0].patches[0].arms.length, 4)
})

const testRoad = (id,points,width=7,extra={}) => ({
  id,kind:'path',levelId,pathType:'road',points,width,style:'urban',
  sidewalk:true,lanes:2,bridgeHeight:0,railings:false,...extra,
})

test('junctions clip approaches at matching vertices and keep the carriageway free of kerbs', () => {
  for (const points of [[[0,-40],[0,40]], [[0,0],[0,40]], [[-20,-40],[20,40]]]) {
    const roads=[testRoad('main',[[-40,0],[40,0]],14),testRoad('branch',points,7)]
    const layouts=roadNetwork(roads)
    const node=[...layouts.values()].flatMap(l=>l.patches)[0]
    const corners=junctionCorners(node)
    for (const [i,corner] of corners.entries()) {
      const arm=node.arms[i], next=node.arms[(i+1)%node.arms.length]
      assert.ok(corner.frames[0].pos.distanceTo(arm.mouth.pos.clone().addScaledVector(arm.mouth.side,-arm.direction*arm.road.width/2))<1e-9)
      assert.ok(corner.frames.at(-1).pos.distanceTo(next.mouth.pos.clone().addScaledVector(next.mouth.side,next.direction*next.road.width/2))<1e-9)
      for (const frame of corner.frames) assert.ok([...frame.pos.toArray(),...frame.side.toArray()].every(Number.isFinite))
    }
    const group=new THREE.Group()
    for (const road of roads) {
      const sections=roadSections(road,layouts.get(road.id))
      assert.ok(sections.length)
      for (const section of sections) {
        near(section.samples[0].distance,0)
        assert.ok(section.samples.at(-1).distance>0)
        assert.ok(section.start || section.end)
      }
      group.add(buildPath(road,0,{layouts}))
    }
    group.updateMatrixWorld(true)
    for (const [x,z] of [[0,0],[1,1],[-1,-1]]) {
      const ray=new THREE.Raycaster(new THREE.Vector3(x,10,z),new THREE.Vector3(0,-1,0))
      const hits=ray.intersectObject(group,true)
      assert.ok(hits.length)
      assert.ok(Math.abs(hits[0].point.y-0.052)<1e-6)
    }
    group.traverse(o=>{if(o.isMesh)o.geometry.dispose()})
  }
})

test('road edits invalidate neighbours and crossings are tied to actual junctions', () => {
  const a=testRoad('a',[[-35,0],[35,0]],12)
  const b=testRoad('b',[[0,-35],[0,35]],7)
  const before=roadNetwork([a,b])
  const after=roadNetwork([a,{...b,width:10}])
  assert.notEqual(before.get('a').key,after.get('a').key)
  assert.notEqual(before.get('b').key,after.get('b').key)
  assert.equal(roadNetwork([a]).size,0)
  assert.deepEqual(roadCrossingCenters(a,70),[])
  assert.deepEqual(roadCrossingCenters({...a,start:true,end:true},30),[1.75,28.25])
  assert.deepEqual(roadCrossingCenters({...a,start:true,end:true},8),[])
  // Identical plan coordinates on another level must be independent nodes.
  const upper=[a,b].map(r=>({...r,id:r.id+'-upper',levelId:'upper'}))
  const nodes=[...roadNetwork([a,b,...upper]).values()].flatMap(l=>l.patches)
  assert.equal(nodes.length,2)
  assert.ok(nodes.every(node=>new Set(node.arms.map(a=>a.road.levelId)).size===1))
})

test('endpoint joins, closed curves and width transitions use finite road geometry', () => {
  const sets=[
    [testRoad('a',[[-25,0],[0,0]],7),testRoad('b',[[0,0],[25,0]],10)],
    [testRoad('a',[[-25,0],[0,0]],7),testRoad('b',[[0,0],[0,25]],10)],
    [testRoad('loop',[[-25,-25],[25,-25],[25,25],[-25,25]],7,{closed:true}),
      testRoad('through',[[-60,0],[60,0]],10)],
  ]
  for (const roads of sets) {
    const layouts=roadNetwork(roads)
    assert.ok(layouts.size)
    for (const road of roads) {
      const group=buildPath(road,0,{layouts})
      group.traverse(o=>{
        if(!o.isMesh) return
        assert.ok(Array.from(o.geometry.attributes.position.array).every(Number.isFinite))
        o.geometry.dispose()
      })
    }
  }
  const curved=testRoad('curved',[[-20,0],[0,-8],[20,0]])
  const point=nearestRoadPoint([0,-7.9],[curved],levelId,0.3)
  assert.ok(point)
  assert.ok(roadNetwork([curved,testRoad('tee',[[0,-25],point])]).size)
  assert.equal(nearestRoadPoint([0,-7.9],[curved],levelId,0.3,'curved'),undefined)
  assert.equal(nearestRoadPoint([0,-7.9],[curved],'upper',0.3),undefined)
})

test('room faces exclude exterior, preserve shared walls, and split crossing partitions', () => {
  assert.deepEqual(detectRooms(box).map((r) => r.area), [24])
  const x = wall('x', [3, 0], [3, 4]), y = wall('y', [0, 2], [6, 2])
  assert.deepEqual(detectRooms([...box, x]).map((r) => r.area), [12, 12])
  assert.deepEqual(detectRooms([...box, x, y]).map((r) => r.area), [6, 6, 6, 6])
  const [room] = detectRooms([...box, wall('spur', [2, 4], [2, 1])])
  near(room.area, 24)
  assert.ok(!room.wallIds.includes('spur'))
  assert.equal(detectRooms([...box.slice(0, 3), { ...box[3], b: [0, 0.005] }]).length, 0)
})

test('adjacent plans reuse one shared wall and reassign hosted openings on floor copies', () => {
  for (const x of [0, 6]) {
    const { doc, toolOptions } = get()
    get().addEntities(createPlanRoom({x, z: 0, w: 6, d: 4}, doc.levels[0], doc, toolOptions, toolOptions.plan, true))
  }
  const walls = Object.values(get().doc.entities).filter((e) => e.kind === 'wall')
  assert.equal(walls.length, 7)
  assert.equal(detectRooms(walls).length, 2)
  assert.ok(get().duplicateLevel(levelId))
  assert.ok(isValidDocument(get().doc))
  assert.ok(Object.values(get().doc.entities).some((e) => e.kind === 'opening' && get().doc.entities[e.wallId].levelId === get().doc.activeLevelId))
})

test('wall overlap uses local orientation, touching ends and perpendicular joints remain valid', () => {
  const check = (a, b, host) => checkWallPlacement(a, b, 0.16, levelId, [host]).valid
  assert.ok(!check([6, 3], [6, 1], box[1]))
  assert.ok(check([6, 4], [6, 7], box[1]))
  assert.ok(check([2, 0], [2, 1], box[0]))
  assert.ok(!check([1, 1], [3, 3], wall('diag', [0, 0], [2, 2])))
})

test('opening clearance is inclusive at its boundary and wall edits preserve hosted openings', () => {
  const fits = (offset) => checkOpeningPlacement(box[0], offset, 1, 2.1, 0, [door]).valid
  assert.ok(fits(0.62) && fits(3.1))
  assert.ok(!fits(0.619) && !fits(3.099))
  assert.ok(!checkWallEdit({ ...box[0], b: [2.619, 0] }, [door]).valid)
  assert.ok(checkWallEdit({ ...box[0], b: [2.62, 0] }, [door]).valid)
  assert.ok(!checkWallEdit({ ...box[0], height: 2.159 }, [door]).valid)
})

test('path distance and intersections include short crossings between samples and endpoint contact', () => {
  const path = (...points) => ({ kind: 'path', pathType: 'road', points, width: 3 })
  const road = path([-200, 0], [200, 0])
  near(distanceToPathCenter(3.471, 0.123, road), 0.123)
  assert.ok(pathCenterlinesCross(road, path([3.471, -1], [3.471, 1])))
  assert.ok(pathCenterlinesCross(road, path([200, 0], [230, 4])))
  assert.ok(!pathCenterlinesCross(road, path([-3, 0.001], [3, 0.001])))
})

test('hip roof pitch uses its short span for either ridge orientation', () => {
  for (const [w, d] of [[6, 12], [12, 6], [6, 6]]) near(roofRise({style: 'hip', pitch: 45, w, d}), 3)
})

test('rigid slab transforms preserve holes and prevent intersections', () => {
  const moved = { ...slab, x: 3, z: 5, rot: Math.PI / 2 }
  const [h] = moveSlabHoles(slab, moved)
  near(h.x, 4); near(h.z, 3); near(h.rot, hole.rot + Math.PI / 2)
  assert.equal(checkSlabHoles({ ...moved, holes: [h] }), null)
  assert.ok(checkSlabHoles({ ...slab, holes: [hole, { ...hole, id: 'h2', rot: -hole.rot }] }))
  get().addEntity(slab)
  get().updateEntity('s', { x: 3, z: 5, rot: Math.PI / 2 }, true)
  assert.deepEqual(get().doc.entities.s.holes, [h])
  get().undo()
  assert.deepEqual(get().doc.entities.s.holes, [hole])
})

test('multi-floor cutting skips absent slabs and rejects partial overlap without losing old holes', () => {
  get().addLevel()
  const above = get().doc.activeLevelId
  get().addEntity({...slab, levelId: above})
  get().addLevel(true, false)
  const cut = (x, z) => cutFloorOpening({x, z, width: 1.1, depth: 1, fromLevelId: levelId, allAbove: true})
  assert.ok(cut(2.5, 1).error)
  assert.deepEqual(get().doc.entities.s.holes, [hole])
  assert.deepEqual(cut(-2, 1).levels, [above])
  assert.equal(get().doc.entities.s.holes.length, 2)
  const revision = get().revision
  assert.deepEqual(cut(-2, 1), { holes: 0, slabs: [], levels: [] })
  assert.equal(get().revision, revision)
  assert.ok(cut(80, 80).error)
  get().undo()
  assert.equal(get().doc.entities.s.holes.length, 1)
})

const basePanel = { ...slab, w: 12, d: 10, holes: undefined }
const flight = { id: 'flight', kind: 'object', levelId, x: 0, z: 0, rot: 0, scale: 1, modelId: 'stair-u-storey' }

function stairStackDocument({ middleStair = true, topSlab = true, otherType = false } = {}) {
  const levels = [
    { id: 'stack-1', name: '一层', elevation: 0 },
    { id: 'stack-2', name: '二层', elevation: 3.2 },
    { id: 'stack-3', name: '三层', elevation: 6.8 },
  ]
  const entities = {
    'stack-slab-2': { ...basePanel, id: 'stack-slab-2', levelId: 'stack-2' },
    ...(topSlab ? { 'stack-slab-3': { ...basePanel, id: 'stack-slab-3', levelId: 'stack-3' } } : {}),
    'stack-stair-1': { ...flight, id: 'stack-stair-1', levelId: 'stack-1', x: 1.237, z: -0.458, rot: 0.37, scale: 1.1, scaleX: 1.04, scaleZ: 0.96 },
    ...(middleStair ? { 'stack-stair-2': { ...flight, id: 'stack-stair-2', levelId: 'stack-2', x: 3.2, z: -0.458, rot: 0.37, scale: 1.1, scaleX: 1.04, scaleZ: 0.96 } } : {}),
    ...(otherType ? { 'stack-stair-other': { ...flight, id: 'stack-stair-other', levelId: 'stack-2', modelId: 'fire-escape', x: 1.237, z: -0.458 } } : {}),
  }
  return { schemaVersion: 1, projectName: 'Stair stack test', levels, activeLevelId: levels[0].id, entities,
    entityOrder: Object.keys(entities), customAssets: [] }
}

test('stair stack preview aligns matching flights and applies height-specific scale with one undo', () => {
  get().loadDocument(stairStackDocument())
  const before = structuredClone(get().doc)
  const plan = previewStairStack(get().doc, 'stack-stair-1')
  assert.equal(plan.rows.length, 2)
  assert.deepEqual(plan.rows.map(row => row.action), ['align', 'align'])
  assert.ok(plan.rows.every(row => row.ready))
  near(plan.rows[0].candidate.x, 1.237)
  near(plan.rows[1].candidate.x, 1.237)
  near(plan.rows[0].candidate.scaleY, 3.2 / (3.2 * 1.1))
  near(plan.rows[1].candidate.scaleY, 3.6 / (3.2 * 1.1))
  assert.equal(plan.rows[0].candidate.scaleX, 1.04)
  assert.equal(plan.rows[1].candidate.scaleZ, 0.96)
  const result = get().alignStairStack('stack-stair-1')
  assert.equal(result.aligned, 2)
  assert.equal(result.added, 0)
  assert.equal(get().past.length, 1)
  assert.equal(openingStatus(get().doc, get().doc.entities['stack-stair-1']).pending, false)
  assert.equal(openingStatus(get().doc, get().doc.entities['stack-stair-2']).pending, false)
  const after = structuredClone(get().doc)
  get().undo()
  assert.deepEqual(get().doc, before)
  get().redo()
  assert.deepEqual(get().doc, after)
})

test('plan stair snapping works across the lower stair footprint and fits the active-to-upper floor rise', () => {
  const doc = stairStackDocument({ middleStair: false })
  const snap = stairFloorSnap(doc, 'stair-u-storey', 'stack-2', [1.4, -0.3], 0.3)
  assert.ok(snap)
  assert.equal(snap.reference.id, 'stack-stair-1')
  assert.equal(snap.candidate.levelId, 'stack-2')
  near(snap.candidate.x, 1.237)
  near(snap.candidate.z, -0.458)
  near(snap.candidate.rot, 0.37)
  near(snap.candidate.scale, 1.1)
  near(snap.candidate.scaleX, 1.04)
  near(snap.candidate.scaleZ, 0.96)
  near(snap.candidate.offsetY, 0)
  near(snap.candidate.scale * snap.candidate.scaleY * getModel('stair-u-storey').stairs.rise, 3.6)
  assert.ok(snap.referenceDirection[0].some((value, index) => Math.abs(value - snap.referenceDirection[1][index]) > 0.1))
  assert.deepEqual(snap.upDirection, snap.referenceDirection)
  const openingDoc = structuredClone(doc)
  openingDoc.entities[snap.candidate.id] = snap.candidate
  syncStairOpenings(openingDoc, [snap.candidate])
  assert.equal(openingStatus(openingDoc, snap.candidate).pending, false)
})

test('plan stair snapping uses only matching stairs on the immediately lower floor and the footprint edge', () => {
  const doc = stairStackDocument({ middleStair: false })
  assert.equal(stairFloorSnap(doc, 'fire-escape', 'stack-2', [1.237, -0.458], 0.3), null)
  assert.ok(stairFloorSnap(doc, 'stair-u-storey', 'stack-2', [2, -0.458], 0.3))
  assert.equal(stairFloorSnap(doc, 'stair-u-storey', 'stack-2', [4.5, -0.458], 0.3), null)
  assert.equal(stairFloorSnap(doc, 'stair-u-storey', 'stack-1', [1.237, -0.458], 0.3), null)
  assert.equal(stairFloorReference(doc, 'stair-u-storey', 'stack-1', [1.237, -0.458]), null)
})

test('plan stair snapping can deliberately rotate away from the inherited lower-floor direction', () => {
  const doc = stairStackDocument({ middleStair: false })
  const snap = stairFloorSnap(doc, 'stair-u-storey', 'stack-2', [1.237, -0.458], 0.25, Math.PI)
  assert.ok(snap)
  near(snap.candidate.rot, 0.37 + Math.PI)
  const up = [snap.upDirection[1][0] - snap.upDirection[0][0], snap.upDirection[1][1] - snap.upDirection[0][1]]
  const reference = [snap.referenceDirection[1][0] - snap.referenceDirection[0][0],
    snap.referenceDirection[1][1] - snap.referenceDirection[0][1]]
  assert.ok(up[0] * reference[0] + up[1] * reference[1] < -0.8)
})

test('plan stair snap still inherits plan geometry on a top floor with no upper level yet', () => {
  const doc = stairStackDocument()
  const snap = stairFloorSnap(doc, 'stair-u-storey', 'stack-3', [3.2, -0.458], 0.25)
  assert.ok(snap)
  assert.equal(snap.reference.id, 'stack-stair-2')
  near(snap.candidate.x, snap.reference.x)
  near(snap.candidate.z, snap.reference.z)
  near(snap.candidate.scaleY, snap.reference.scaleY ?? 1)
  near(snap.candidate.offsetY, 0)
})

test('stair stack creates missing levels and previews blockers without replacing other stair types', () => {
  get().loadDocument(stairStackDocument({ middleStair: false }))
  let plan = previewStairStack(get().doc, 'stack-stair-1')
  assert.equal(plan.rows[0].action, 'align')
  assert.equal(plan.rows[1].action, 'add')
  assert.ok(plan.rows[1].ready)
  let result = get().alignStairStack('stack-stair-1')
  assert.equal(result.aligned, 1)
  assert.equal(result.added, 1)
  const created = Object.values(get().doc.entities).find(e => e.kind === 'object' && e.levelId === 'stack-2')
  assert.ok(created)
  assert.equal(openingStatus(get().doc, created).pending, false)
  get().undo()

  get().loadDocument(stairStackDocument({ middleStair: false, topSlab: false }))
  plan = previewStairStack(get().doc, 'stack-stair-1')
  assert.equal(plan.rows[1].action, 'skip')
  assert.match(plan.rows[1].message, /楼板/)
  result = get().alignStairStack('stack-stair-1')
  assert.equal(result.aligned, 1)
  assert.equal(result.added, 0)

  get().loadDocument(stairStackDocument({ middleStair: false, otherType: true }))
  plan = previewStairStack(get().doc, 'stack-stair-1')
  assert.equal(plan.rows[1].action, 'skip')
  assert.match(plan.rows[1].message, /另一种楼梯/)
  result = get().alignStairStack('stack-stair-1')
  assert.equal(result.skipped.length, 1)
  assert.equal(get().doc.entities['stack-stair-other'].modelId, 'fire-escape')
})

test('stair stack preview skips a target floor when its aligned footprint hits a wall', () => {
  const doc = stairStackDocument({ middleStair: false })
  const obstacle = { ...wall('stack-obstacle', [0, -0.458], [3, -0.458]), levelId: 'stack-2', height: 3.2 }
  doc.entities[obstacle.id] = obstacle
  doc.entityOrder.push(obstacle.id)
  get().loadDocument(doc)
  const plan = previewStairStack(get().doc, 'stack-stair-1')
  assert.equal(plan.rows[1].action, 'skip')
  assert.equal(plan.rows[1].message, '与墙体碰撞')
  const result = get().alignStairStack('stack-stair-1')
  assert.equal(result.added, 0)
  assert.equal(result.skipped.length, 1)
  assert.equal(Object.values(get().doc.entities).some(e => e.kind === 'object' && e.levelId === 'stack-2'), false)
})

test('new storey copies exact independent floor footprints, raises the matching roof and cuts only the arriving flight', () => {
  const source = { ...basePanel, x: -5.029, z: 8.332, rot: .37, holes: [{...hole, x:-6, z:8}] }
  const other = { ...basePanel, x: 18, id: 'other', style: 'oak', thickness: .235 }
  const roof = { ...createSampleDocument().entities['sample-roof-main'], id: 'roof', x:source.x,z:source.z }
  const stair = { ...flight, x: other.x }
  get().addEntities([source, other, {...other, id:'deck', style:'deck', x:40}, roof, {...roof, id:'shed', x:75}, stair])
  const before = get().doc
  const { slabs, warning } = get().addLevel()
  const upper = get().doc.activeLevelId
  assert.equal(warning, false)
  assert.equal(slabs.length, 2)
  for (const [i, original] of [source,other].entries()) {
    assert.notEqual(slabs[i].id, original.id)
    for (const k of ['x','z','rot','w','d','style','thickness']) assert.equal(slabs[i][k], original[k])
  }
  assert.equal(slabs[0].holes, undefined)
  assert.equal(slabs[1].holes[0].stairId, stair.id)
  assert.equal(get().doc.entities.roof.levelId, upper)
  near(get().doc.entities.roof.eaveY, roof.eaveY + 3.2)
  assert.equal(get().doc.entities.shed.levelId, levelId)
  assert.equal(auditStairs(get().doc)[0].connected, true)
  const after = get().doc
  get().undo()
  assert.deepEqual(get().doc, before)
  get().redo()
  assert.deepEqual(get().doc, after)
  get().setActiveLevel(levelId)
  const third = get().addLevel()
  assert.equal(third.slabs.length, 2)
  assert.ok(third.slabs.every(s => !s.holes?.length))
  near(get().doc.levels.at(-1).elevation, 6.4)
})

test('rotated L-shaped and oblique walls generate exact polygon floors at the real wall height', () => {
  const c = Math.cos(.72), s = Math.sin(.72)
  const transform = ([x,z]) => [5.005+x*c+z*s, -2.123-x*s+z*c]
  const loop = points => points.map((p, i) => ({ ...wall('w'+i, transform(p),transform(points[(i+1)%points.length])), height:3.65 }))
  get().addEntities(loop([[0,0],[8,0],[8,3],[4,3],[4,7],[0,7]]))
  const { slabs } = get().addLevel()
  near(get().doc.levels[1].elevation,3.65)
  assert.equal(slabs.length,1)
  near(polygonArea(slabs.map(footprintPolygon)),40)
  const [x,z]=transform([6,5])
  assert.ok(slabs.every(p=>!containsPanel(p,{x,z,w:0,d:0,rot:0})))
  get().undo()
  get().undo()
  get().addEntities(loop([[0,0],[8,0],[5,5]]))
  const result = get().addLevel()
  assert.equal(result.slabs.length,1)
  near(polygonArea(result.slabs.map(footprintPolygon)),20)
  assert.equal(result.warning,false)
})

test('blank floors can be filled once without duplicating slabs, overriding edits or losing redo', () => {
  get().addEntities([basePanel,{...basePanel,id:'east',x:14}, flight])
  get().addLevel(true,false)
  const upper = get().doc.activeLevelId
  const existing = {...basePanel,id:'existing',levelId:upper,x:14.5}
  get().addEntity(existing)
  const filled = get().fillFromBelow()
  assert.equal(filled.slabs.length,2)
  assert.equal(filled.warning,false)
  assert.ok(!panelsIntersect(filled.slabs[1],existing))
  assert.equal(filled.slabs[0].holes[0].stairId,flight.id)
  assert.equal(get().doc.entities.existing,existing)
  const state=get()
  assert.equal(get().fillFromBelow().slabs.length,0)
  assert.equal(get(),state)
  const room=createPlanRoom({x:2,z:0,w:3,d:3},state.doc.levels[1],state.doc,state.toolOptions,state.toolOptions.plan,true)
  assert.equal(room.filter(e=>e.kind==='slab').length,0)
  get().undo()
  assert.equal(get().doc.entities[filled.slabs[0].id], undefined)
  assert.equal(get().doc.entities.existing, existing)
})

test('completing an orthogonal L-shaped room adds one exact polygon slab preserving its empty corner', () => {
  const c=Math.cos(.41), s=Math.sin(.41)
  const transform=([x,z])=>[-8+x*c+z*s,6-x*s+z*c]
  const points=[[0,0],[7,0],[7,3],[3,3],[3,6],[0,6]]
  const walls=points.map((point,i)=>wall('complete'+i,transform(point),transform(points[(i+1)%points.length])))
  get().addEntities(walls)
  const result=completeLevelRooms(get().doc,levelId,get().toolOptions,get().toolOptions.plan)
  const slabs=result.entities.filter(e=>e.kind==='slab')
  assert.equal(slabs.length,1)
  near(polygonArea(slabs.map(footprintPolygon)),30)
  const [x,z]=transform([5,5])
  assert.ok(slabs.every(p=>!containsPanel(p,{x,z,w:0,d:0,rot:0})))
})

test('a linked opening follows stair and slab edits, survives project IO, undo and removal', () => {
  get().addEntity(basePanel)
  const { slabs:[top] } = get().addLevel()
  get().addEntity(flight)
  const read=()=>get().doc.entities[top.id].holes?.[0]
  const id=read().id
  assert.ok(id)
  get().updateEntity(flight.id,{rot:.53,x:1.201,z:.334,scaleX:1.11,scaleZ:.96},true)
  const moved=stairOpening(get().doc.entities[flight.id],getModel(flight.modelId))
  assert.deepEqual(read(),{...moved,id,stairId:flight.id})
  get().updateEntity(top.id,{x:.8,z:.4,rot:.23},true)
  assert.deepEqual(read(),{...moved,id,stairId:flight.id})
  const saved=parseProjectText(JSON.stringify(getProjectPayload(null))).doc
  get().loadDocument(saved)
  get().removeEntity(flight.id)
  assert.equal(read(),undefined)
  get().undo()
  assert.deepEqual(get().doc,saved)
  get().updateEntity(flight.id,{autoOpening:false},true)
  assert.equal(read(),undefined)
  get().undo()
  get().updateEntity(flight.id,{x:42},true)
  assert.equal(read(),undefined)
  get().undo()
  assert.equal(read().id,id)
  get().redo()
  assert.equal(read(),undefined)
})

test('stair cuts wait for compatible elevation and fit, follow level order and respect manual voids', () => {
  get().addEntity(flight)
  assert.ok(openingStatus(get().doc,flight).pending)
  get().addLevel(true,false)
  const upper = get().doc.activeLevelId
  get().addEntity({...basePanel,levelId:upper,id:'u',holes:[{...hole,x:1.5}]})
  assert.match(openingStatus(get().doc,flight).text,/冲突/)
  assert.equal(get().doc.entities.u.holes.length,1)
  get().updateEntity(flight.id,{x:-2.5},true)
  assert.equal(get().doc.entities.u.holes.length,2)
  get().updateLevel(upper,{elevation:3.6})
  assert.equal(get().doc.entities.u.holes.length,1)
  get().updateEntity(flight.id,{scaleY:3.6/3.2},true)
  assert.equal(get().doc.entities.u.holes.length,2)
  get().addLevel()
  const third=get().doc.activeLevelId
  get().updateLevel(upper,{elevation:9})
  get().updateLevel(third,{elevation:3.6})
  assert.equal(get().doc.entities.u.holes.length,1)
  const top=Object.values(get().doc.entities).find(e=>e.levelId===third)
  assert.equal(top.holes[0].stairId,flight.id)
  get().updateEntity(flight.id,{x:-5},true)
  assert.match(openingStatus(get().doc,get().doc.entities.flight).text,/越界/)
  assert.equal(get().doc.entities[top.id].holes,undefined)
  assert.deepEqual(get().doc.entities.u.holes,[{...hole,x:1.5}])
})

test('existing manual opening stays independent, outdoor steps and copying a floor do not create phantom shafts', () => {
  get().addLevel(true,false)
  const upper=get().doc.activeLevelId
  const existing = { ...hole,x:0,z:0,w:3,d:5,rot:0 }
  get().addEntities([{...basePanel,levelId:upper,holes:[existing]},flight])
  assert.match(openingStatus(get().doc,flight).text,/沿用/)
  get().removeEntity(flight.id)
  assert.deepEqual(get().doc.entities.s.holes,[existing])
  for (const modelId of ['stair-public','stair-stone']) {
    get().addEntity({...flight,modelId,id:modelId,scaleY:3.2/getModel(modelId).stairs.rise})
  }
  get().updateEntity('s',{holes:[]})
  assert.equal(get().doc.entities.s.holes.length,0)
  get().addEntity(flight)
  assert.equal(get().doc.entities.s.holes.length,1)
  assert.ok(get().duplicateLevel(upper))
  const copy=Object.values(get().doc.entities).find(e=>e.levelId===get().doc.activeLevelId)
  assert.ok(!copy.holes?.length)
})

test('MCP and atomic plans expose inherited or blank levels and avoid double cutting', async () => {
  get().addEntities([basePanel,flight])
  const added = await runMcpTool('add_level',{})
  assert.ok(added.ok)
  assert.equal(added.created,1)
  const panel=added.focusIds[0]
  assert.equal(get().doc.entities[panel].holes[0].stairId,flight.id)
  const old=get()
  const repeat=await runMcpTool('cut_floor_opening',{objectId:flight.id})
  assert.ok(repeat.ok)
  assert.equal(repeat.data.holes,0)
  assert.equal(get(),old)
  assert.ok((await runMcpTool('update_entity',{id:flight.id,autoOpening:false})).ok)
  assert.equal(get().doc.entities[panel].holes,undefined)
  assert.ok((await runMcpTool('update_entity',{id:flight.id,autoOpening:true})).ok)
  assert.equal(get().doc.entities[panel].holes.length,1)
  const blank=await runMcpTool('apply_actions',{actions:[{type:'add_level',inheritSlabs:false}]})
  assert.ok(blank.ok)
  assert.equal(blank.created,0)
  assert.equal(get().doc.levels.length,3)
  get().undo()
  assert.equal(get().doc.levels.length,2)
})

test('rotated building interior round trip includes hole transforms and elevations', () => {
  const building = createBuildingEntity('villa', levelId, 13, -6, 0.82)
  const inside = building.interior
  inside.entities.s = {...slab, levelId: inside.levels[0].id}
  inside.entityOrder.push('s')
  const world = interiorToWorld(inside, building, 5, [])
  assert.ok(isValidDocument(world))
  assert.notEqual(world.entities.s.holes[0].x, hole.x)
  const local = worldToInterior(world, building, 5)
  for (const key of ['x', 'z', 'rot']) near(local.entities.s.holes[0][key], hole[key])
  assert.equal(local.levels.length, inside.levels.length)
  for (const [i, level] of local.levels.entries()) {
    assert.equal(level.id, inside.levels[i].id)
    near(level.elevation, inside.levels[i].elevation)
  }
})

test('joint edits move adjacent endpoints once and abort atomically if a hosted door would be lost', () => {
  get().addEntities([...box, { ...door, wallId: 'b', offset: 3 }])
  const previous = get()
  assert.ok(get().editWall({ ...box[0], b: [6, 1] }, true))
  assert.equal(get(), previous)
  assert.equal(get().editWall({ ...box[0], b: [6.231, 0] }, true), null)
  assert.deepEqual(get().doc.entities.b.a, [6.231, 0])
  assert.equal(detectRooms(Object.values(get().doc.entities).filter((e) => e.kind === 'wall')).length, 1)
  get().undo()
  assert.deepEqual(get().doc, previous.doc)
  get().patchSettings({ joinWallEnds: false })
  get().editWall({ ...box[0], b: [6.231, 0] }, true)
  assert.deepEqual(get().doc.entities.b.a, [6, 0])
})

test('a shorter shared wall is reused while partial overlap is rejected before placement', () => {
  get().addEntities(box)
  const { doc, toolOptions } = get()
  const rect = {x: 8, z: 1.5, w: 4, d: 3}
  assert.equal(planPlacementError(rect, doc, 0.16), null)
  const added = createPlanRoom(rect, doc.levels[0], doc, toolOptions, toolOptions.plan, true)
  assert.equal(added.filter((e) => e.kind === 'wall').length, 3)
  assert.ok(planPlacementError({ ...rect, z: 3.5 }, doc, 0.16))
})

test('duplicating a building level lifts the roof and preserves project naming', () => {
  const house = createBuildingEntity('villa', levelId, 0, 0, 0, 'House', 1)
  get().addEntity(house)
  get().enterBuilding(house.id)
  const roof = Object.values(get().doc.entities).find((e) => e.kind === 'roof')
  assert.ok(get().duplicateLevel(get().doc.activeLevelId))
  const lifted = get().doc.entities[roof.id]
  assert.equal(lifted.levelId, get().doc.activeLevelId)
  near(lifted.eaveY, roof.eaveY + house.floorHeight)
  get().setProjectName('House 2')
  const payload = getProjectPayload(null)
  assert.equal(payload.doc.entities[house.id].name, 'House 2')
  assert.ok(isValidDocument(payload.doc))
})

test('wall copies carry hosted openings and undo in a single step', () => {
  get().addEntities([box[0], door]); get().select('a'); get().duplicateSelected()
  assert.equal(get().doc.entityOrder.length, 4)
  assert.ok(Object.values(get().doc.entities).some((e) => e.wallId === get().selectedId))
  get().undo()
  assert.deepEqual(get().doc.entityOrder, ['a', 'door'])
})

test('rename, level elevation and attached roof have coherent undo and redo history', () => {
  get().loadDocument(createSampleDocument())
  const original = get().doc
  const roof = Object.values(original.entities).find((e) => e.kind === 'roof')
  get().setProjectName('Test'); get().updateLevel(levelId, {elevation: 3.771})
  near(get().doc.entities[roof.id].eaveY, roof.eaveY + 3.771)
  get().undo(); get().undo()
  assert.deepEqual(get().doc, original)
  get().redo(); assert.equal(get().doc.projectName, 'Test')
})

test('failed AI plan preserves document and the previous redo branch', () => {
  get().setProjectName('Redo target'); get().undo()
  const before = get()
  const result = executePlan({reply: 'two walls', actions: [
    {type: 'add_wall', id: 'one', a: [0, 0], b: [6, 0]},
    {type: 'add_wall', id: 'two', a: [1, 0], b: [5, 0]},
  ]})
  assert.equal(result.ok, false)
  assert.equal(get().doc, before.doc)
  assert.equal(get().future, before.future)
  get().redo(); assert.equal(get().doc.projectName, 'Redo target')
})

test('v1 project validation checks references, order, dimensions and optional camera', () => {
  get().loadDocument(createSampleDocument())
  const payload = getProjectPayload({getProjectView: () => SAMPLE_VIEW})
  assert.deepEqual(parseProjectText(JSON.stringify(payload)), {doc: get().doc, view: SAMPLE_VIEW})
  assert.equal(parseProjectText(JSON.stringify({...payload, view: {target: [0]}})).view, undefined)
  for (const breakDoc of [d => d.entityOrder.push(d.entityOrder[0]), d => d.activeLevelId = 'missing',
    d => d.entities['sample-wall-east'].a = null, d => d.entities['sample-door-south'].wallId = 'missing',
    d => d.entities['sample-floor-main'].holes = [null], d => d.levels[0].elevation = Infinity]) {
    const doc = structuredClone(payload.doc)
    breakDoc(doc)
    assert.throws(() => parseProjectText(JSON.stringify(doc)))
  }
})

test('MCP batches resolve IDs, commit once and roll back edits, clipboard and selection without publishing', async () => {
  get().newProject()
  const publications = []
  const unsubscribe = useEditor.subscribe(s => publications.push(s))
  const start = get()
  try {
    const batch = await runMcpTool('apply_actions', {actions:[
      {type:'add_wall',a:[0,0],b:[5,0],as:'wall'},
      {type:'add_opening',wallId:{$ref:'wall'},openingType:'door',as:'door'},
      {type:'edit_dimension',id:{$ref:'door'},field:'width',metres:1.3},
      {type:'select_entities',ids:[{$ref:'wall'},{$ref:'door'}]},
      {type:'transform_selection',dx:3,dz:2,rotateByDeg:90,origin:[0,0]},
      {type:'clipboard',operation:'copy'},
      {type:'clipboard',operation:'paste',offset:[5,0],as:'copies'},
      {type:'update_entity',id:{$ref:'copies',index:1},openAngle:50},
      {type:'add_level',inheritSlabs:false,as:'upper'},
      {type:'update_level',levelId:{$ref:'upper'},name:'二楼'},
      {type:'set_active_level',levelId:{$ref:'upper'}},
    ]})
    assert.ok(batch.ok,batch.error)
    assert.equal(publications.length,1)
    assert.equal(get().past.length,1)
    assert.equal(batch.created,4)
    const [a,b,c,d]=batch.focusIds.map(id=>get().doc.entities[id])
    assert.deepEqual(a.a,[3,2])
    near(a.b[1],-3)
    assert.equal(b.width,1.3)
    assert.equal(d.wallId,c.id)
    assert.equal(d.openAngle,50)
    assert.equal(get().doc.levels[1].name,'二楼')
    const committed=get()
    get().undo()
    assert.deepEqual(get().doc,start.doc)
    get().redo()
    assert.deepEqual(get().doc,committed.doc)
    get().undo()
    const before=get()
    const n=publications.length
    for (const invalid of [
      {type:'save_project',path:'never'}, {type:'apply_actions',actions:[]}, {type:'enter_building',id:'x'},
      {type:'undo'}, {type:'clear_level',confirm:true}, {type:'select_entities',viewport:[0,0,1,1]},
      {type:'add_opening',openingType:'door',wallId:{$ref:'unknown'}},
      {type:'add_wall',a:[0,2],b:[5,2],as:'wall'}, {type:'select_entities',ids:[{$ref:'wall',index:1}]},
      {type:'delete_entities',ids:['missing']}, {type:'place_model',modelId:'missing'},
    ]) {
      const result=await runMcpTool('apply_actions',{actions:[
        {type:'set_project_name',name:'cancelled'},
        {type:'add_wall',a:[0,0],b:[5,0],as:'wall'},
        {type:'clipboard',operation:'cut'}, invalid,
      ]})
      assert.equal(result.ok,false,JSON.stringify(invalid))
      assert.equal(get(),before)
      assert.equal(publications.length,n)
    }
  } finally { unsubscribe() }
})

test('MCP preview discards all changes and an obsolete revision cannot commit a plan', async () => {
  get().newProject()
  const start = get()
  const actions = [{type:'add_wall',a:[0,0],b:[4,0]}, {type:'clipboard',operation:'copy'}]
  const preview = await runMcpTool('apply_actions',{actions,dryRun:true})
  assert.ok(preview.ok,preview.error)
  assert.equal(preview.created,1)
  assert.equal(get(),start)
  const plan = {actions,ifRevision:preview.scene.revision}
  assert.ok((await runMcpTool('apply_actions',plan)).ok)
  const committed = get()
  assert.match((await runMcpTool('apply_actions',plan)).error,/版本/)
  assert.equal(get(),committed)
  assert.equal((await runMcpTool('apply_actions',{actions:[{type:'add_level',inheritSlab:false}]})).ok,false)
  assert.equal(get(),committed)
  const clear = await runMcpTool('apply_actions',{actions:[{type:'clear_level'}],allowDestructive:true})
  assert.equal(clear.data.steps[0].removed,1)
  get().undo()
  assert.deepEqual(get().doc,committed.doc)
})

test('MCP find uses wall thickness, opening span, rotated bounds and stable pagination', async () => {
  get().newProject()
  get().addEntities([...box,door,{...slab,rot:Math.PI/2}])
  const find=async args=>(await runMcpTool('find',args)).data
  assert.deepEqual((await find({kind:'wall',nearId:'door',radius:0})).ids,['a'])
  assert.deepEqual((await find({kind:'opening',levelId,rect:[1.51,0,1.6,1]})).ids,['door'])
  assert.equal((await find({kind:'opening',contained:true,rect:[1.51,0,1.6,1]})).total,0)
  const page=await find({kind:'wall',near:[0,0],limit:1,offset:1})
  assert.equal(page.total,4)
  assert.deepEqual(page.ids,['d'])
  const s=(await find({kind:'slab',near:[4,0]})).entities[0]
  near(s.distance,1)
  near(s.bounds[3],4)
  for (const query of [{nearId:'missing'},{radius:1},{near:[1,2],nearId:'a'},{rect:[1,1,0,0]},{knd:'wall'}]) {
    assert.equal((await runMcpTool('select_entities',{query})).ok,false)
  }
  assert.equal((await runMcpTool('measure',{from:[1.1,0]})).ok,false)
})

test('MCP group collision leaves no undo entry, clipboard manages dependencies and delete removes the group', async () => {
  get().newProject()
  get().addEntities([box[0],door,box[2]])
  await runMcpTool('select_entities',{ids:['a','door']})
  const before=get()
  const collision=await runMcpTool('transform_selection',{dz:4})
  assert.equal(collision.ok,false)
  assert.equal(get(),before)
  const toggle=await runMcpTool('select_entities',{ids:['door','c'],mode:'toggle'})
  assert.deepEqual(toggle.data.ids,['a','c'])
  const cut=await runMcpTool('clipboard',{operation:'cut'})
  assert.equal(cut.data.sourceIds.length,3)
  assert.equal(get().doc.entityOrder.length,0)
  const pasted=await runMcpTool('clipboard',{operation:'paste',offset:[2,3]})
  assert.equal(pasted.data.pastedIds.length,3)
  assert.equal((await runMcpTool('duplicate_selected',{})).data.selectedIds.length,2)
  assert.equal((await runMcpTool('delete_selected',{})).data.removed.length,3)
  assert.equal(get().doc.entityOrder.length,3)
  get().newProject()
  assert.equal((await runMcpTool('clipboard',{operation:'paste'})).ok,false)
})

test('MCP plans share walls, fill slabs, align stairs, batch imported models and preserve project geometry', async () => {
  get().newProject()
  get().registerCustomAsset({id:'custom-test',name:'模型',footprint:[2,1],height:2})
  const result=await runMcpTool('apply_actions',{actions:[
    {type:'set_plan_options',autoDoor:false,autoWindow:false,autoSlab:false,autoRoof:false},
    {type:'plan_room',x:0,z:0,width:8,depth:8},
    {type:'plan_room',x:8,z:0,width:8,depth:8},
    {type:'fill_floor',source:'rooms'},
    {type:'place_model',modelId:'custom-test',x:24,z:0,offsetY:1.5},
    {type:'place_model',modelId:'stair-u-storey',x:0,z:0},
    {type:'add_level',inheritSlabs:false},
    {type:'fill_floor',source:'below'},
    {type:'add_level'},
  ]})
  assert.ok(result.ok,result.error)
  assert.equal(result.scene.counts.wall,7)
  assert.equal(get().doc.entities[result.data.steps[4].ids[0]].offsetY,1.5)
  const anchorId=result.data.steps[5].ids[0]
  const before=get()
  const preview=await runMcpTool('align_stair_stack',{anchorId})
  assert.equal(preview.data.plan.rows.length,2)
  assert.equal(get(),before)
  const applied=await runMcpTool('align_stair_stack',{anchorId,apply:true})
  assert.equal(applied.data.result.added,1)
  get().undo()
  assert.deepEqual(get().doc,before.doc)
})

test('MCP enforces batch creation budget even when the creations are later removed', async () => {
  get().newProject()
  get().addEntities(Array.from({length:301},(_,i)=>({...slab,id:'panel-'+i,x:i})))
  const before=get()
  const result=await runMcpTool('apply_actions',{actions:[
    {type:'select_entities',all:true},{type:'duplicate_selected'},{type:'delete_selected'},
    {type:'select_entities',all:true},{type:'duplicate_selected'},
  ]})
  assert.match(result.error,/600/)
  assert.equal(get(),before)
})

test('MCP validates whole-building placements and edits against surrounding buildings', async () => {
  get().newProject()
  const place=(x)=>runMcpTool('place_building',{templateId:'villa',x,z:0})
  const first=await place(0)
  assert.ok(first.ok,first.error)
  assert.equal((await place(0)).ok,false)
  const second=await place(50)
  assert.equal((await runMcpTool('update_entity',{id:second.data.id,x:0})).ok,false)
  assert.equal(get().doc.entities[second.data.id].x,50)
  get().selectMany([first.data.id,second.data.id])
  const state = get()
  assert.equal((await runMcpTool('modify_selected',{x:0})).ok,false)
  assert.equal(get(),state)
  assert.ok((await runMcpTool('modify_selected',{x:60,rotateByDeg:90})).ok)
  assert.deepEqual(get().selectedIds,state.selectedIds)
  near(get().doc.entities[second.data.id].rot,Math.PI/2)
})

test('desktop tool settings retain the existing catalog and reject invalid grid steps', async () => {
  assert.equal(new Set(MCP_TOOLS.map((t) => t.name)).size, 67)
  assert.ok((await runMcpTool('set_settings', {lengthUnit: 'mm', gridStepMm: 1})).ok)
  assert.ok(!(await runMcpTool('set_settings', {gridStepMm: 3})).ok)
  assert.equal(get().settings.gridStepMm, 1)
})

test('a moving endpoint can pass another corner without dragging it along', () => {
  const other = wall('fixed', [7, 0], [7, -2])
  get().addEntities([box[0], box[1], other])
  const origin = get().doc
  for (const x of [7, 8]) {
    assert.equal(get().editWall({ ...box[0], b: [x, 0] }, x === 7, origin), null)
  }
  assert.deepEqual(get().doc.entities.fixed, other)
  assert.deepEqual(get().doc.entities.b.a, [8, 0])
  get().undo()
  assert.deepEqual(get().doc, origin)
})

test('desktop edits retain joined endpoints and reject cuts through openings without history', async () => {
  get().addEntities([box[0], box[1], door])
  const before = get()
  assert.equal((await runMcpTool('update_entity', { id: 'a', b: [2.1, 0] })).ok, false)
  assert.equal(get(), before)
  assert.equal((await runMcpTool('update_entity', { id: 'a', b: [5.832, 0] })).ok, true)
  assert.deepEqual(get().doc.entities.b.a, [5.832, 0])
  get().undo()
  assert.deepEqual(get().doc, before.doc)
})

test('autosave retains dirty state and preserves unreadable data on quota failure', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const key = 'civitas-studio:autosave:v1'
  const storage = new Map()
  let full = false
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, value) => { if (full) throw Error('quota exceeded'); storage.set(k, value) },
    removeItem: (k) => storage.delete(k),
  } })
  try {
    get().addEntity(box[0])
    assert.ok(writeAutosave(null))
    assert.equal(readAutosave().dirty, true)
    get().markClean()
    assert.ok(writeAutosave(null))
    assert.equal(readAutosave().dirty, false)
    storage.set(key, JSON.stringify(getProjectPayload(null)))
    assert.equal(readAutosave().dirty, true)
    storage.set(key, 'partial backup')
    full = true
    assert.equal(readAutosave(), null)
    full = false
    assert.equal(writeAutosave(null), false)
    assert.equal(storage.get(key), 'partial backup')
    assert.equal(readAutosave(), null)
    assert.equal(storage.get(key + ':recovery'), 'partial backup')
    assert.equal(writeAutosave(null), true)
    storage.set(key, 'another unreadable backup')
    assert.equal(readAutosave(), null)
    assert.equal(writeAutosave(null), false)
    assert.equal(storage.get(key + ':recovery'), 'partial backup')
  } finally {
    clearAutosave()
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  }
})

test('editing plan dimensions respects the fixed endpoint, jamb distances and undo', () => {
  get().addEntities([...box, door])
  const change = (id, field, value, fixed = 'a') => get().editDimension(id, field, value, fixed)
  assert.equal(change('a', 'length', 6.543, 'b'), null)
  near(get().doc.entities.a.a[0], -0.543)
  assert.deepEqual(get().doc.entities.a.b, [6, 0])
  near(get().doc.entities.d.b[0], -0.543)
  get().undo()
  assert.equal(change('door', 'startGap', 1.343), null)
  near(get().doc.entities.door.offset, 1.843)
  assert.equal(change('door', 'endGap', 1.234), null)
  near(get().doc.entities.door.offset, 4.266)
  assert.equal(change('door', 'width', 1.312), null)
  near(get().doc.entities.door.width, 1.312)
  near(get().doc.entities.door.offset, 4.266)
  const before = get()
  assert.ok(change('door', 'width', 4))
  assert.ok(change('door', 'endGap', 0.119))
  assert.ok(change('a', 'length', NaN))
  assert.equal(get(), before)
  get().undo()
  near(get().doc.entities.door.width, 1)
})

test('roof overhang and level reassignment update geometry with explicit dimensions taking priority', async () => {
  get().loadDocument(createSampleDocument())
  const roof = get().doc.entities['sample-roof-main']
  get().updateEntity(roof.id, {overhang: 0.715}, true)
  near(get().doc.entities[roof.id].d, roof.d + .43)
  near(get().doc.entities[roof.id].w, roof.w + .43)
  get().undo()
  get().addLevel(true, false)
  const target = get().doc.levels.at(-1)
  const result = await runMcpTool('update_entity', {id: roof.id, levelId: target.id, overhang: .735, width: 20})
  assert.ok(result.ok)
  const changed = get().doc.entities[roof.id]
  near(changed.w, 20)
  near(changed.d, roof.d + .47)
  near(changed.eaveY, target.elevation + roof.eaveY)
  get().undo()
  assert.deepEqual(get().doc.entities[roof.id], roof)
})

test('independent dimensions, elevation, orthographic view and export survive a project round trip', async () => {
  const island = createSampleDocument().entities['sample-island']
  get().addEntities([island])
  const shape = { scaleX: 1.065, scaleZ: 0.8, scaleY: 1.5, offsetY: 0.033 }
  assert.ok((await runMcpTool('update_entity', {id: island.id, ...shape})).ok)
  const item = get().doc.entities[island.id]
  const [x, y, z] = objectSize(item, [1.8, 0.95], 1.442)
  near(x, 1.917)
  near(y, 2.163)
  near(z, 0.76)
  const view = { ...SAMPLE_VIEW, parallel: true }
  const file = JSON.stringify(getProjectPayload({getProjectView: () => view}))
  const loaded = parseProjectText(file)
  assert.deepEqual(loaded.view, view)
  loaded.doc.levels[0].elevation = 3.2
  const root = await buildExportScene(loaded.doc)
  const mesh = root.getObjectByName('object-' + island.id)
  near(mesh.position.y, 3.233)
  assert.deepEqual(mesh.scale.toArray(), [1.065, 1.5, 0.8])
  for (const face of mesh.children) {
    for (const name of ['aFinish','aRoughness','aMetalness']) assert.equal(face.geometry.getAttribute(name), undefined)
    assert.ok(face.geometry.getAttribute('color'))
  }
  assert.ok(buildModelTemplate(getModel(island.modelId))[0].geometry.getAttribute('aFinish'))
  get().undo()
  assert.deepEqual(get().doc.entities[island.id], island)
  for (const patch of [{scaleX: 0}, {scaleZ: -1}, {scaleY: null}, {offsetY: '3.2'}]) {
    const doc = JSON.parse(file).doc
    Object.assign(doc.entities[island.id], patch)
    assert.equal(isValidDocument(doc), false)
  }
})

test('worktop support accounts for unequal axes, rotation, the sink opening and tap base', () => {
  const model = getModel('kitchen-island')
  const base = objectOBB(4, 6, Math.PI / 2, ...model.footprint, 1, {scaleX: 2, scaleZ: 0.8})
  const fits = (x,z,w) => onWorktop(base, model, objectOBB(4 + z * 0.8, 6 - x * 2, Math.PI / 2, w, 0.04))
  assert.equal(fits(0.5, 0, 0.4), true)
  assert.equal(fits(-0.295, -0.158, 0.1), false)
  assert.equal(fits(-0.295, 0.087, 0.06), false)
  assert.equal(fits(0.86, 0, 0.2), false)
  const island = createSampleDocument().entities['sample-island']
  const place = (x, offsetY) => checkObjectPlacement(getModel('coffee-machine'), x, -2.59, 0, 1,
    island.levelId, [island], getModelFootprints(), undefined, {offsetY}).valid
  assert.equal(place(1.07, 0.94), true)
  assert.equal(place(0.99, 0.94), false)
  assert.equal(place(1.07, 0.939), false)
})

test('supported items follow the host across transforms and undo in one operation', async () => {
  const doc = createSampleDocument()
  const island = doc.entities['sample-island'], plant = doc.entities['sample-herbs']
  const floor = { ...plant, id:'floor', x: -2, offsetY:0 }
  get().addEntities([island, plant, floor])
  const count = get().past.length
  const result = await runMcpTool('update_entity', {id:island.id, x:3, z:4, scaleX:1.3, scaleY:1.12, offsetY:0.03, rot:Math.PI/2})
  assert.ok(result.ok, result.error)
  const moved = get().doc.entities[plant.id]
  near(moved.x, 3 + plant.z - island.z)
  near(moved.z, 4 - (plant.x - island.x)*1.3)
  near(moved.offsetY, 0.03 + 0.94 * 1.12)
  near(moved.rot, plant.rot + Math.PI/2)
  near(moved.scale, plant.scale)
  assert.deepEqual(get().doc.entities.floor, floor)
  assert.equal(get().past.length,count+1)
  get().undo()
  assert.deepEqual(get().doc.entities[plant.id],plant)
  assert.deepEqual(get().doc.entities[island.id],island)
})

test('3D snaps use visible corners and crease midpoints but skip face triangulation', () => {
  const camera = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.01, 100)
  camera.position.z = 5
  camera.updateMatrixWorld()
  const cube = new THREE.Mesh(new THREE.BoxGeometry(2,2,2))
  const snap = (x,y,free = false) => {
    const ray = new THREE.Raycaster()
    ray.setFromCamera(new THREE.Vector2(x/2,y/2), camera)
    return surfaceSnap(ray.intersectObject(cube)[0], camera, 800, 800, free)
  }
  assert.equal(snap(0,0).label, '表面')
  assert.equal(snap(0.995,0.995,true).label, '表面')
  assert.equal(snap(0.995,0.995).label, '顶点')
  assert.equal(snap(0,0.995).label, '棱边中点')
  const edge = snap(-0.435,0.995)
  assert.equal(edge.label, '棱边')
  near(edge.point.x,-0.435)
  near(edge.point.y,1)
  assert.equal(spatialDistance(snap(0,0.995).point, snap(0.995,0.995).point, 'mm'),
    '1000 mm · ΔX 1000 mm · ΔY 0 mm · ΔZ 0 mm')
  cube.geometry.dispose()
  cube.material.dispose()
})

test('wall corner mitres meet on both faces, partitions stop at tees, isolated lengths remain exact', () => {
  const partition = wall('tee', [3,0], [3,4])
  const joints = wallJoints([...box, partition])
  assert.deepEqual(joints.get('a'), [-0.08, 0.08, 0.08, -0.08])
  assert.deepEqual(joints.get('tee'), [0.08, 0.08, -0.08, -0.08])
  const standalone = new THREE.Box3().setFromObject(buildWall(box[0], [], 0))
  near(standalone.max.x - standalone.min.x, 6)
  const thick = { ...box[1], thickness: 0.24 }
  const corner = wallJoints([box[0], thick])
  near(corner.get('a')[2], 0.12)
  near(corner.get('b')[0], -0.08)
  assert.deepEqual(wallJoints([box[0], {...thick, levelId: 'above'}]).get('a'), [0,0,0,0])
  const diagonal = wall('diagonal', [6,0], [8,2])
  const mitre = wallJoints([box[0], diagonal])
  near(mitre.get('a')[2], 0.08 * Math.tan(Math.PI / 8))
  near(mitre.get('diagonal')[0], -mitre.get('a')[2])
})

test('continuous wall solids have paired edges, true jambs and the expected net volume', () => {
  const win = { ...door, id: 'w', type: 'window', sill: 0.8, offset: 4.5, width: 1.8, height: 1.4 }
  const group = buildWall(box[0], [door,win], 0, wallJoints(box).get('a'))
  const mesh = group.children.find(m => m.material.color.getHex() === 0xffffff)
  const p = mesh.geometry.getAttribute('position')
  const edges = new Map()
  let volume = 0
  for (let i = 0; i < p.count; i += 3) {
    const tri = [0,1,2].map(j => new THREE.Vector3().fromBufferAttribute(p, i+j))
    volume += tri[0].dot(tri[1].clone().cross(tri[2])) / 6
    for (let j=0; j<3; j++) {
      const a = tri[j].toArray().join(), b = tri[(j+1)%3].toArray().join()
      const key = [a,b].sort().join('/')
      if (!edges.has(key)) edges.set(key,[])
      edges.get(key).push(a < b ? 1 : -1)
    }
  }
  for (const directions of edges.values()) assert.deepEqual(directions.sort(),[-1,1])
  assert.ok(Math.abs(volume - (6 * 3.2 - 2.1 - 1.8 * 1.4) * 0.16) < 1e-6)
  const ray = (x,y) => new THREE.Raycaster(new THREE.Vector3(x,y,1), new THREE.Vector3(0,0,-1)).intersectObject(mesh)
  assert.equal(ray(4.5,1.5).length,0)
  assert.equal(ray(2,1).length,0)
  assert.equal(ray(4.5,0.3).length,1)
  assert.equal(ray(2,2.6).length,1)
  for (const child of group.children) child.geometry.dispose()
})

test('sliding leaves stay within their double track and clear the opening in both directions', () => {
  for (const angle of [-135, 0, 135]) {
    const group = buildWall(box[0], [{...door, width: 1.8, style: 'sliding', openAngle: angle}], 0)
    const glass = group.children.find(m => m.material.transparent)
    const bounds = new THREE.Box3().setFromObject(glass)
    assert.ok(bounds.min.x >= 1.1 && bounds.max.x <= 2.9)
    assert.ok(Math.max(-bounds.min.z,bounds.max.z) < 0.08)
    assert.ok(angle === 0 ? bounds.max.x - bounds.min.x > 1.6 : bounds.max.x - bounds.min.x < 1)
  }
})

test('local plan dimensions retain a rotated object centre, height and untouched axes', () => {
  const item = { ...createSampleDocument().entities['sample-sofa'], rot: -2.8, scale:0.7, scaleY:1.3, offsetY:0.023 }
  get().addEntity(item)
  for (const [field,value] of [['sizeX',1.912],['sizeZ',1.033]]) {
    assert.equal(get().editDimension(item.id,field,value),null)
  }
  const changed = get().doc.entities[item.id]
  const [a,b,c] = planCorners(get().doc,changed)
  near(dist2(a,b),1.912)
  near(dist2(b,c),1.033)
  near((a[0]+c[0])/2,item.x)
  near((a[1]+c[1])/2,item.z)
  near(b[1]-a[1],-Math.sin(item.rot)*1.912)
  for (const key of ['rot','scale','scaleY','offsetY']) near(changed[key],item[key])
  get().undo()
  assert.equal(get().doc.entities[item.id].scaleZ,undefined)
  get().undo()
  assert.deepEqual(get().doc.entities[item.id],item)
})

test('slab dimensions and worktop support reject an invalid shrink before history changes', () => {
  const doc = createSampleDocument()
  const island = doc.entities['sample-island'], plant = doc.entities['sample-herbs']
  get().addEntities([island,plant,slab])
  const original = get().doc, history = get().past.length
  assert.match(get().editDimension('s','sizeX',3),/洞口/)
  assert.match(get().editDimension(island.id,'sizeX',0.3),/台面/)
  assert.match(get().editDimension(plant.id,'sizeX',1.2),/台面/)
  assert.equal(get().past.length,history)
  assert.equal(get().doc,original)
  assert.equal(get().editDimension(island.id,'sizeX',2.034),null)
  near(get().doc.entities[plant.id].x, island.x + (plant.x-island.x)*2.034/1.8)
  get().undo()
  assert.deepEqual(get().doc.entities[plant.id],plant)
  assert.equal(get().editDimension('s','sizeZ',7.123),null)
  near(get().doc.entities.s.d,7.123)
  assert.deepEqual(get().doc.entities.s.holes,slab.holes)
})

test('perspective snap respects screen position on a foreshortened crease', () => {
  const camera = new THREE.PerspectiveCamera(42, 1.6, 0.01, 100)
  camera.position.set(3,3,4)
  camera.lookAt(0,0,0)
  camera.updateMatrixWorld()
  const cube = new THREE.Mesh(new THREE.BoxGeometry(2,2,2))
  const projected = new THREE.Vector3(-0.36,1,1).project(camera)
  const ray = new THREE.Raycaster()
  ray.setFromCamera(new THREE.Vector2(projected.x,projected.y),camera)
  const snap = surfaceSnap(ray.intersectObject(cube)[0],camera,1200,750)
  assert.equal(snap.label,'棱边')
  near(snap.point.x,-0.36)
  near(snap.point.y,1)
  near(snap.point.z,1)
  cube.geometry.dispose()
  cube.material.dispose()
})

test('floor plans reveal the site for paths or outdoor components and clear hidden selections', async () => {
  const doc = createSampleDocument()
  get().addEntities(Object.values(doc.entities))
  get().patchSettings({planMode:true})
  assert.equal(get().settings.planSite,false)
  get().setPathType('road')
  assert.equal(get().settings.planSite,true)
  get().patchSettings({planSite:false})
  assert.equal(get().tool,'select')
  get().setActiveModel('tree-oak')
  assert.equal(get().settings.planSite,true)
  get().setTool('select')
  get().select('sample-road')
  assert.ok((await runMcpTool('set_settings',{planSite:false,visualStyle:'graphite'})).ok)
  assert.equal(get().selectedId,null)
  assert.equal(get().settings.planSite,false)
  get().select('sample-deck')
  assert.equal(get().settings.planSite,true)
})

test('door hardware follows hinge rotation and a raised sill offsets both faces', () => {
  for (const hinge of ['left','right']) {
    for (const style of ['single','double']) {
      const panel = buildWall(box[0],[{...door,hinge,style,openAngle:90,sill:0.42}],0)
      const metal = panel.children.find(child => child.material.metalness > 0.2)
      const bounds = new THREE.Box3().setFromObject(metal)
      assert.ok(bounds.min.y > 0.42 && bounds.max.y < 2.52)
      assert.ok(bounds.min.z < (style === 'single' ? -0.75 : -0.32))
      for (const m of panel.children) m.geometry.dispose()
    }
  }
})

test('linework presets validate weights without applying a partial settings patch', async () => {
  assert.ok((await runMcpTool('set_settings', {visualStyle: 'hiddenLine', lineWeight: 1.65})).ok)
  for (const args of [{visualStyle:'architectural', lineWeight: 4}, {visualStyle:'unknown', lineWeight:1}]) {
    assert.equal((await runMcpTool('set_settings', args)).ok, false)
    assert.equal(get().settings.visualStyle, 'hiddenLine')
    assert.equal(get().settings.lineWeight, 1.65)
  }
})

test('all built-in models generate nonempty geometry and aligned finite material attributes', () => {
  assert.equal(CATALOG_MODELS.length, MODEL_MAP.size)
  assert.ok(MODEL_MAP.has('wall-cabinets'))
  assert.ok(CATALOG_MODELS.length >= 216)
  assert.ok(new Set(CATALOG_MODELS.map(m=>m.category)).size >= 13)
  const a = new THREE.Vector3(), b = a.clone(), c = a.clone()
  try {
    for (const model of CATALOG_MODELS) {
      const parts = buildModelTemplate(model)
      assert.ok(parts.length, model.id)
      assert.ok([...model.footprint, model.height].every(n => Number.isFinite(n) && n > 0), model.id)
      for (const {geometry} of parts) {
        const count = geometry.getAttribute('position').count
        assert.ok(count > 0 && count % 3 === 0, model.id)
        const position = geometry.getAttribute('position')
        const at = (p,i) => p.fromBufferAttribute(position,geometry.index?.getX(i) ?? i)
        for (let i=0; i<(geometry.index?.count ?? count); i+=3) {
          at(a,i)
          at(b,i+1).sub(a)
          at(c,i+2).sub(a)
          if (!(b.cross(c).lengthSq() > 1e-20)) assert.fail(model.id+' degenerate triangle '+i/3)
        }
        for (const attr of ['position','normal','aFinish','color','aRoughness','aMetalness']) {
          const data = geometry.getAttribute(attr)
          assert.equal(data.count, count, model.id + ' ' + attr)
          assert.ok(data.array.every(Number.isFinite), model.id + ' ' + attr)
        }
      }
    }
  } finally {
    disposeModelCache()
  }
})

test('eased edges preserve overall dimensions, unit normals and outward winding on every patch', () => {
  const g = easedBox([2,0.02,1],0.0015)
  g.computeBoundingBox()
  const size = g.boundingBox.getSize(new THREE.Vector3())
  assert.ok(size.distanceTo(new THREE.Vector3(2,0.02,1)) < 1e-8)
  assert.equal(g.index.count,44*3)
  const vertex = (i,attr) => new THREE.Vector3().fromBufferAttribute(g.getAttribute(attr),g.index.getX(i))
  for (let i=0; i<g.index.count; i+=3) {
    const a = vertex(i,'position')
    const cross = vertex(i+1,'position').sub(a).cross(vertex(i+2,'position').sub(a)).normalize()
    assert.ok(cross.dot(a)>0,'inward triangle '+i/3)
    for (let j=i; j<i+3; j++) {
      const normal = vertex(j,'normal')
      near(normal.length(),1)
      assert.ok(cross.dot(normal)>0)
    }
  }
  g.dispose()
})

test('ceramic bowls have recessed floors and the outdoor polygonal roofs retain their outlines', () => {
  for (const [id,x,z,y] of [['bathtub',0,0,0.098],['freestanding-bathtub',0,-0.01,0.116],
    ['pedestal-sink',0.06,0.02,0.722],['double-vanity',0.61,0.03,0.839],
    ['vanity-mirror',0.06,0.04,0.858],['laundry-sink',0,0,0.804]]) {
    const model = createModelObject(getModel(id))
    const ray = new THREE.Raycaster(new THREE.Vector3(x,2,z),new THREE.Vector3(0,-1,0))
    const [hit] = ray.intersectObject(model)
    assert.ok(hit && Math.abs(hit.point.y-y)<0.004,id+' floor '+hit?.point.y)
  }
  for (const [id,sides,radius] of [['gazebo',4,Math.SQRT2*1.6],['patio-umbrella',8,0.95]]) {
    const def = getModel(id)
    const canopy = def.parts.find(p=>p.shape==='cyl' && p.opts?.polygonal)
    assert.equal(canopy.seg,sides)
    near(canopy.rBottom,radius)
    const bounds = new THREE.Box3().setFromObject(createModelObject(def))
    assert.ok(bounds.max.x >= def.footprint[0]/2 - 0.025)
  }
})

test('all door, window and roof choices construct finite geometry', () => {
  const check = (group,id) => {
    const bounds = new THREE.Box3().setFromObject(group)
    assert.ok(!bounds.isEmpty() && bounds.getSize(new THREE.Vector3()).toArray().every(Number.isFinite),id)
    group.traverse(m=>m.geometry?.dispose())
  }
  for (const op of [...DOOR_STYLES, ...WINDOW_STYLES]) {
    const type = WINDOW_STYLES.includes(op) ? 'window' : 'door'
    if (type === 'window') assert.equal(windowPaneCount(op.id),op.panes)
    check(buildWall(box[0],[{ ...door,type,style:op.id,width:op.width,height:op.height,sill:op.sill??0 }],0),op.id)
  }
  const roof = createSampleDocument().entities['sample-roof-main']
  for (const {id} of ROOF_STYLES) check(buildRoof({...roof,style:id}),id)
})

const options = { longEdge:1920, lighting:'interior', samples:64, exposure:0, device:'auto' }
function decodePacket(packet) {
  const length = new DataView(packet.buffer).getUint32(0,true)
  const header = JSON.parse(new TextDecoder().decode(packet.subarray(4,4+length)))
  for (const mesh of header.meshes) {
    for (const key of ['position','normal','index','paint','uv','slots']) if (mesh[key]) {
      const [start,size] = mesh[key]
      assert.ok(start>=0 && size>0 && start+size<=packet.byteLength-4-length,key)
    }
  }
  return header
}

test('Cycles preserves camera framing, visibility, materials and instanced world transforms', () => {
  const camera = new THREE.PerspectiveCamera(54,16/9,0.01,200)
  camera.position.set(1,2,3)
  const model = createModelObject(getModel('kitchen-island'))
  const root = new THREE.Group()
  const copy = model.clone()
  copy.position.x = 3
  root.position.x = 6
  const hidden = model.clone()
  hidden.visible = false
  root.add(model,copy,hidden)
  const packet = decodePacket(cyclesPacket(camera,[root],true,options))
  assert.equal(packet.width,1920)
  assert.equal(packet.height,1080)
  assert.equal(packet.camera.parallel,false)
  near(packet.camera.span,2*Math.tan(54*Math.PI/360)*16/9)
  assert.equal(packet.meshes.length,model.children.length)
  assert.equal(packet.instances.length,2*model.children.length)
  assert.deepEqual([...new Set(packet.instances.map(p=>p.matrix[12]))],[6,9])
  const materials = packet.meshes.flatMap(m=>m.surfaces)
  assert.ok(materials.some(m=>m.finish===4 && m.rough<0.3))
  assert.ok(materials.some(m=>m.finish===7 && m.metal>0.8))
  const ortho = new THREE.OrthographicCamera(-4,4,6,-6,0.01,500)
  ortho.zoom = 2
  ortho.updateProjectionMatrix()
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial(),2)
  mesh.setMatrixAt(1,new THREE.Matrix4().makeTranslation(0,1,7))
  const second = decodePacket(cyclesPacket(ortho,[mesh],false,options))
  assert.equal(second.camera.parallel,true)
  assert.equal(second.camera.span,4)
  assert.deepEqual([second.width,second.height],[1280,1920])
  assert.equal(second.instances[1].matrix[14],7)
  assert.equal(second.meshes.length,1)
  assert.equal(second.meshes[0].index[1],36*4)
  assert.throws(()=>cyclesPacket(ortho,[],false,options),/没有可渲染/)
  assert.deepEqual(renderSize(1,3840),{width:3840,height:3840})
})

test('Cycles validates light, sample and resolution controls and exports an alpha receiver', () => {
  assert.deepEqual(parseRenderOptions({ lighting: 'sunset', maxSize: 3840, samples: 512, exposure: -1.25, sunAzimuth: 245, sunElevation: 12, transparent: true }), {
    longEdge: 3840, samples: 512, exposure: -1.25, lighting: 'sunset', device: 'auto',
    sunAzimuth: 245, sunElevation: 12, transparent: true,
  })
  assert.equal(parseRenderOptions({}, true).lighting, 'interior')
  assert.equal(parseRenderOptions({lighting:'sunset'}).sunElevation,13)
  for (const args of [{maxSize:159},{maxSize:3841},{samples:1.5},{samples:513},{device:'gpu'},
    {lighting:'studio'},{transparent:'yes'},{exposure:-3.1},{sunElevation:0},{sunAzimuth:361}]) {
    assert.throws(() => parseRenderOptions(args))
  }
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial())
  for (const transparent of [true,false]) {
    const camera = new THREE.OrthographicCamera(-1,1,1,-1)
    const config = parseRenderOptions({transparent,sunAzimuth:284,sunElevation:18})
    const packet = decodePacket(cyclesPacket(camera,[mesh],true,config))
    assert.equal(packet.ground,!transparent)
    assert.deepEqual(packet.options,config)
    assert.equal(packet.instances.length,1)
  }
  mesh.geometry.dispose()
  mesh.material.dispose()
  const png = Uint8Array.from([
    0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a, 0,0,0,13, 0x49,0x48,0x44,0x52,
    0,0,0,160, 0,0,0,90,
  ]).buffer
  assert.deepEqual(pngSize(png), { width: 160, height: 90 })
  assert.throws(()=>pngSize(png.slice(0,16)))
})

test('MCP rejects invalid input before applying defaults or a partial plan', async () => {
  get().newProject()
  const original = get()
  const valid = {type:'add_wall', a:[0,0], b:[5,0]}
  const path = {type:'draw_path', pathType:'fence', points:[[0,2],[5,2]], style:'hedge'}
  for (const [name, args] of [
    ['build_villa', []], ['add_slab', {}], ['add_wall', {...valid, levelId:'missing'}],
    ['set_active_level', {index:9}], ['delete_level', {index:0.5}], ['update_level', {index:99,name:'wrong'}],
    ['set_settings', {showGrid:'false'}], ['capture_views', {views:['typo']}],
    ['draw_path', {...path, points:[[0,1]]}], ['draw_path', {...path, points:[[0,null],[5,1]]}],
    ['draw_path', {...path, style:'gravel'}], ['draw_path', {...path, closed:true}],
    ['apply_actions', {actions:Array(25).fill({type:'add_level'})}],
    ...[{type:'unknown'}, {type:'add_wall'}, {type:'place_model',modelId:'missing'},
        {type:'add_slab',x:1,z:1,holes:[{x:1,z:1}]}, {...path,points:[]},
        {type:'add_opening',wallId:'missing',openingType:'door'}, {type:'clear_level'}]
      .map(action => ['apply_actions',{actions:[valid,action]}]),
  ]) {
    const response = await runMcpTool(name, args)
    assert.equal(response.ok, false, name + JSON.stringify(args))
    assert.ok(response.error)
    assert.equal(get().doc, original.doc)
    assert.equal(get().past, original.past)
    assert.equal(get().dirty, original.dirty)
  }
})

test('MCP paths, hosted openings and batch transforms survive readback and one undo', async () => {
  get().newProject()
  const path = await runMcpTool('draw_path', {pathType:'fence',points:[[0,10],[8,10]],style:'hedge'})
  assert.equal(path.ok, true, path.error)
  const fence = get().doc.entities[path.focusIds[0]]
  assert.equal(fence.style, 'hedge')
  assert.equal((await runMcpTool('update_entity',{id:fence.id,points:[[0,0]]})).ok, false)
  const result = await runMcpTool('apply_actions', {actions:[
    {type:'add_wall',id:'north',a:[0,0],b:[8,0]},
    {type:'add_opening',wallId:'north',openingType:'door',offset:2},
    {type:'add_opening',wallId:'north',openingType:'window',offset:6,sill:0.9},
    {type:'add_slab',x:10,z:2,rotDeg:90},
    {type:'place_model',modelId:'stair-u-storey',x:22,z:22,scaleY:1.1,offsetY:0.25},
    {type:'draw_path',pathType:'footpath',points:[[0,16],[8,16]],style:'gravel'},
  ]})
  assert.equal(result.ok, true, result.error)
  assert.equal(result.created, 6)
  const {data} = await runMcpTool('get_scene',{includeEntities:true,kind:'opening',levelId,entityLimit:1,entityOffset:1})
  assert.equal(data.entityTotal,2)
  assert.equal(data.entityOffset,1)
  assert.equal(data.entities.length,1)
  const [opening] = data.entities
  assert.equal(opening.offset,6)
  assert.equal(opening.levelId,levelId)
  assert.equal(opening.wallId,'north')
  assert.equal(opening.sill,0.9)
  assert.deepEqual((await runMcpTool('get_entity',{id:'north'})).data.entity.openings[1],opening)
  const entities = (await runMcpTool('get_scene',{includeEntities:true})).data.entities
  near(entities.find(e=>e.kind==='slab').rot,Math.PI/2)
  const stair = entities.find(e=>e.modelId==='stair-u-storey')
  near(stair.scaleY,1.1)
  near(stair.offsetY,0.25)
  assert.deepEqual(entities.filter(e=>e.kind==='path').map(e=>e.style),['hedge','gravel'])
  get().undo()
  assert.deepEqual(Object.keys(get().doc.entities),[fence.id])
})

test('capture_views reports the current camera independently of the requested focus', async () => {
  const previous = globalThis.window
  const eye = [12,4,5], target = [6,1,2]
  globalThis.window = { requestAnimationFrame: callback => callback() }
  setEditorScene({capture: options => ({
    eye:options.eye ?? eye, target:options.target ?? target, width:320, height:200,
    mime:'image/jpeg', base64:'YQ==',
  })})
  try {
    const result = await runMcpTool('capture_views',{views:['current','south'],x:50,y:3,z:20})
    assert.equal(result.ok,true,result.error)
    const [current, south] = result.data.images
    assert.deepEqual(current.eye,eye)
    assert.deepEqual(current.target,target)
    assert.deepEqual(south.target,[50,3,20])
  } finally {
    setEditorScene(null)
    if (previous === undefined) delete globalThis.window
    else globalThis.window = previous
  }
})

test('active level camera discovery and section height updates are independent of entity filters', async () => {
  get().loadDocument(createSampleDocument())
  const result = await runMcpTool('get_scene',{includeEntities:true, kind:'wall', entityLimit:1})
  assert.equal(result.data.entities.length,1)
  assert.equal(result.data.interiorViews.length,4)
  assert.ok(result.data.interiorViews.find(v=>v.id==='sample-island' && v.modelId==='kitchen-island'))
  for (const value of [0,-1,Infinity,'5']) {
    assert.equal((await runMcpTool('set_settings',{sectionHeight:value,visualStyle:'studio'})).ok,false)
    assert.equal(get().settings.sectionHeight,null)
  }
  for (const sectionHeight of [1.215,null]) {
    assert.ok((await runMcpTool('set_settings',{sectionHeight})).ok)
    assert.equal(get().settings.sectionHeight,sectionHeight)
  }
})

test('screenshot schema and dispatcher validate temporary poses and keep the original settings', async () => {
  const props = MCP_TOOLS.find(tool => tool.name === 'get_screenshot').inputSchema.properties
  assert.deepEqual(props.renderer.enum, ['viewport','cycles'])
  assert.deepEqual(props.visualStyle.enum, Object.keys(VISUAL_STYLES))
  assert.deepEqual(props.format.enum, ['jpeg','png'])
  const settings = get().settings
  const view = {target:[0,1,0],distance:10,azimuth:1,polar:1.3}
  let calls = 0
  setEditorScene({
    getView:()=>view, interiorView:id=>id==='chair' ? view : undefined,
    capture:args=>{
      calls++
      assert.equal(args.visualStyle,'blueprint')
      assert.deepEqual(args.view,view)
      return {width:240,height:160,mime:'image/png',base64:'example',target:view.target,eye:[1,2,3]}
    },
  })
  try {
    const shot = args=>runMcpTool('get_screenshot',args)
    for (const args of [{renderer:'other'},{lighting:'day'},{interiorId:'missing'},{eye:[0,1,0]},
      {eye:[1,1,1],view},{target:[0,1,0]},{view:{target:[0,null,2]}},{view:{distance:'bad'}},
      {renderer:'cycles',visualStyle:'daylight'},{renderer:'cycles',format:'jpeg'}]) {
      assert.equal((await shot(args)).ok,false)
    }
    const result = await shot({interiorId:'chair',visualStyle:'blueprint',format:'png',clean:true})
    assert.equal(result.data.renderer,'viewport')
    assert.equal(calls,1)
    assert.equal(get().settings,settings)
  } finally { setEditorScene(null) }
})

test('garage shutter clears the lower part of the opening first and keeps both guides fixed', () => {
  for (const angle of [0,67.5,135,-135]) {
    const group = buildWall(box[0],[{...door,style:'garage',offset:3,width:3.2,height:2.35,openAngle:angle}],0)
    group.updateMatrixWorld(true)
    const hit = (x,y)=>new THREE.Raycaster(new THREE.Vector3(x,y,1),new THREE.Vector3(0,0,-1)).intersectObject(group,true).length>0
    assert.equal(hit(3,0.75),angle===0)
    assert.equal(hit(3,1.65),Math.abs(angle)<135)
    assert.ok(hit(1.48,1) && hit(4.52,1))
    assert.ok(hit(3,2.18))
    group.traverse(node=>node.geometry?.dispose())
  }
})

test('drawing styles expose line weights and use the depth pass',()=>{
  for(const style of ['architectural','graphite','hiddenLine','blueprint','mono']) {
    assert.ok(hasLinework(style))
    assert.ok(usesDepthPass(style))
  }
  for(const style of ['clay','studio']) {
    assert.ok(usesDepthPass(style))
    assert.equal(hasLinework(style),false)
  }
})

test('every viewport mode can be selected through the editor API',async()=>{
  assert.ok(Object.keys(VISUAL_STYLES).length>=9)
  for(const visualStyle of Object.keys(VISUAL_STYLES)) {
    assert.equal((await runMcpTool('set_settings',{visualStyle})).ok,true)
    assert.equal(get().settings.visualStyle,visualStyle)
  }
})

test('Cycles skips hidden material groups, respects draw ranges, and retains visible child meshes', () => {
  const camera = new THREE.PerspectiveCamera()
  const geo = new THREE.BoxGeometry()
  geo.setDrawRange(6,18)
  const materials = Array.from({length:6},()=>new THREE.MeshStandardMaterial())
  materials[2].visible = false
  const root = new THREE.Mesh(geo,materials)
  const omitted = new THREE.Mesh(geo,materials[2])
  const child = new THREE.Mesh(new THREE.BoxGeometry(),materials[0])
  omitted.add(child)
  root.add(omitted)
  const packet = decodePacket(cyclesPacket(camera,[root],false,options))
  assert.equal(packet.meshes.length,2)
  assert.equal(packet.meshes[0].slots[1],4*2)
  assert.equal(packet.meshes[0].index[1],4*3*4)
  assert.equal(packet.meshes[1].index[1],36*4)
})


test('template stair routes connect every storey through actual slab openings', () => {
  let checked=0
  for(const template of ['villa','townhouse','office','tower']) {
    const building=createBuildingEntity(template,levelId,18,-11,0.72)
    const doc=interiorToWorld(building.interior,building,1.4,[])
    const reports=auditStairs(doc)
    assert.equal(reports.length,building.floors-1)
    for(const report of reports) {
      assert.equal(report.connected,true,template+' '+JSON.stringify(report))
      near(report.rise,3.2)
      near(report.riser,.16)
      near(report.going,.28)
      assert.ok(report.samples>70)
      assert.ok(report.minimumHeadroom===null || report.minimumHeadroom>=1.99)
      checked++
    }
    furnishInterior(building.interior,{maxFloors:40,openPlan:['office','tower'].includes(template)})
    for(const report of auditStairs(building.interior)) assert.equal(report.connected,true,template+' furnished '+JSON.stringify(report))
  }
  assert.equal(checked,19)
})

test('stair audit detects scaled flights, missing holes, blocked exits and low ceilings', () => {
  const b=createBuildingEntity('villa',levelId,0,0)
  const stair=Object.values(b.interior.entities).find(e=>e.kind==='object')
  const slab=Object.values(b.interior.entities).find(e=>e.kind==='slab' && e.levelId!==stair.levelId)
  stair.scale=.7
  assert.ok(stairMetrics(stair,b.interior.levels).issues.some(s=>s.includes('踏步升高')))
  stair.scale=1
  slab.holes=[]
  assert.equal(auditStairs(b.interior)[0].connected,false)
  slab.holes=[{id:'hole',...stairOpening(stair,getModel(stair.modelId))}]
  const blocker={id:'block',kind:'wall',levelId:stair.levelId,a:[stair.x-2,stair.z+2.55],b:[stair.x+2,stair.z+2.55],height:3.2,thickness:.16,color:'#fff'}
  b.interior.entities.block=blocker
  assert.ok(auditStairs(b.interior)[0].issues.includes('行走路线与墙体碰撞'))
  delete b.interior.entities.block
  b.interior.entities.ceiling={...slab,id:'ceiling',levelId:'low',holes:[],w:14,d:10}
  b.interior.levels.push({id:'low',name:'low',elevation:1.9})
  assert.ok(auditStairs(b.interior)[0].issues.some(s=>s.includes('净高')))
})

test('full-storey and compact U stairs have precise rise and supported stacked routes', () => {
  for(const modelId of ['stair-u-storey','stair-u-public','stair-u-full','stair-u']) {
    const def=getModel(modelId),rise=def.stairs.rise
    const objects=[0,1].map(i=>({id:'st'+i,kind:'object',levelId:'l'+i,modelId,x:0,z:0,rot:0,scale:1}))
    const slabs=[0,1,2].map(i=>({id:'sl'+i,kind:'slab',levelId:'l'+i,x:0,z:0,w:14,d:14,rot:0,style:'concrete',thickness:.2,
      holes:i ? [{id:'h'+i,...stairOpening(objects[0],def)}] : []}))
    const doc={levels:[0,1,2].map(i=>({id:'l'+i,name:''+i,elevation:i*rise})),entities:Object.fromEntries([...objects,...slabs].map(e=>[e.id,e]))}
    for(const report of auditStairs(doc)) assert.equal(report.connected,true,modelId+' '+JSON.stringify(report))
    const mesh=createModelObject(def)
    const bounds=new THREE.Box3().setFromObject(mesh)
    assert.ok(bounds.min.y>=-.015,modelId+' below floor '+bounds.min.y)
    assert.ok(bounds.max.y<=def.height+.01,modelId+' height '+bounds.max.y)
    assert.ok(bounds.min.x>=-def.footprint[0]/2-.01 && bounds.max.x<=def.footprint[0]/2+.01)
    assert.ok(bounds.min.z>=-def.footprint[1]/2-.01 && bounds.max.z<=def.footprint[1]/2+.01)
  }
})

test('every catalog stair describes actual tread rise independently from rail height', () => {
  const stairs=CATALOG_MODELS.filter(m=>m.id.startsWith('stair-'))
  assert.equal(stairs.length,12)
  for(const def of stairs) {
    assert.ok(def.stairs,def.id)
    assert.ok(def.stairs.rise>0 && def.stairs.rise<def.height,def.id)
    assert.ok(def.stairs.walk.length>=def.stairs.risers,def.id)
    const bounds=new THREE.Box3().setFromObject(createModelObject(def))
    assert.ok(bounds.max.y<=def.height+.01,def.id+' height '+bounds.max.y)
    assert.ok(bounds.min.x>=-def.footprint[0]/2-.012 && bounds.max.x<=def.footprint[0]/2+.012,def.id+' X '+bounds.min.x+'..'+bounds.max.x)
    assert.ok(bounds.min.z>=-def.footprint[1]/2-.012 && bounds.max.z<=def.footprint[1]/2+.012,def.id+' Z '+bounds.min.z+'..'+bounds.max.z)
    assert.ok(circulationClearances([{id:'x',kind:'object',levelId,modelId:def.id,x:4,z:5,rot:.5,scale:1}],levelId).length>=3)
  }
})


test('catalog stair geometry supports a floor-to-floor route',()=>{
  const results=[]
  for(const def of CATALOG_MODELS.filter(m=>m.id.startsWith('stair-')||m.id==='fire-escape')) {
    const object={id:'st',kind:'object',levelId:'l0',modelId:def.id,x:0,z:0,rot:0,scale:1}
    const slabs=[0,1].map(i=>({id:'sl'+i,kind:'slab',levelId:'l'+i,x:0,z:0,w:30,d:30,rot:0,style:'concrete',thickness:.2,
      holes:i ? [{id:'h',...stairOpening(object,def)}] : []}))
    const doc={levels:[0,1].map(i=>({id:'l'+i,name:''+i,elevation:i*def.stairs.rise})),entities:Object.fromEntries([object,...slabs].map(e=>[e.id,e]))}
    if(def.placement==='outdoor' && def.id!=='fire-escape') {slabs[1].holes=[];slabs[1].d=10;slabs[1].z=-def.stairs.opening.d/2-5}
    const report=auditStairs(doc)[0]
    if(!report.connected) results.push({id:def.id,issues:report.issues,failures:report.failures})
  }
  assert.deepEqual(results,[])
})

test('stacked escalators retain 2 m headroom and supported upper exits',()=>{
  const model=getModel('escalator')
  assert.equal(model.stairs.risers,23)
  for(const scaleY of [1,1.15]) {
    const floorRise=model.stairs.rise*scaleY
    const objects=[0,1].map(i=>({id:'es'+i,kind:'object',levelId:'l'+i,modelId:'escalator',x:0,z:0,rot:0,scale:1,scaleY}))
    const slabs=[0,1,2].map(i=>({id:'sf'+i,kind:'slab',levelId:'l'+i,x:0,z:0,w:20,d:20,rot:0,style:'concrete',thickness:.2,
      holes:i?objects.filter(o=>o.levelId===`l${i-1}`).map(o=>({id:'h'+o.id,...stairOpening(o,model)})):[]}))
    const doc={levels:[0,1,2].map(i=>({id:'l'+i,name:''+i,elevation:i*floorRise})),entities:Object.fromEntries([...objects,...slabs].map(e=>[e.id,e]))}
    const reports=auditStairs(doc)
    assert.equal(reports.length,2)
    for(const report of reports) {
      assert.equal(report.connected,true,JSON.stringify(report))
      near(report.rise,floorRise)
      near(report.riser,model.stairs.rise*scaleY/model.stairs.risers)
      assert.ok(report.minimumHeadroom>=1.99)
      assert.ok(report.samples>100)
    }
    const opening=stairOpening(objects[0],model)
    const exit=stairPoint(objects[0],model.stairs.walk.at(-1))
    assert.ok(opening.d<model.footprint[1]*.7)
    assert.ok(Math.abs(exit[2]-opening.z)>opening.d/2)
  }
})


test('catalog instances retain transforms and shared resources through edit, deletion and capture restoration',()=>{
  const batches=new ObjectInstances(),world=new THREE.Group(),a=createModelObject(getModel('stair-u-storey')),b=createModelObject(getModel('stair-u-storey'))
  world.position.set(3,1,-4);world.rotation.y=.3
  b.position.set(4,.2,-3);b.rotation.y=.7;b.scale.set(1.2,1.1,.9)
  world.add(a,b);world.updateMatrixWorld(true)
  const source=a.children[0],other=b.children[0]
  let released=0;source.geometry.addEventListener('dispose',()=>released++)
  batches.collect(a);batches.collect(b);batches.prepare(world)
  const instance=world.children.find(o=>o.isInstancedMesh)
  assert.ok(instance);assert.equal(instance.count,2);assert.equal(source.visible,false)
  const matrix=new THREE.Matrix4();instance.getMatrixAt(1,matrix);matrix.premultiply(world.matrixWorld)
  for(let i=0;i<16;i++) assert.ok(Math.abs(matrix.elements[i]-other.matrixWorld.elements[i])<1e-6)
  batches.restore()
  assert.equal(source.visible,true);assert.equal(other.visible,true);assert.equal(instance.visible,false)
  b.position.x=6;world.updateMatrixWorld(true)
  batches.collect(a);batches.collect(b);batches.prepare(world);batches.restore()
  batches.collect(a);batches.prepare(world);batches.restore()
  assert.ok(!world.children.some(o=>o.isInstancedMesh))
  assert.equal(released,0)
  batches.dispose();assert.equal(released,0)
})

test('accelerated vertical rays agree with triangle raycasting after arbitrary mesh transforms',()=>{
  const scene=new THREE.Group()
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(2,.3,3),new THREE.MeshBasicMaterial({side:THREE.DoubleSide}))
  mesh.position.set(4,2,-3);mesh.rotation.set(.31,.73,.24);mesh.scale.set(1.1,1.2,.8);mesh.userData.auditId='box';scene.add(mesh)
  const fast=verticalRayScene(scene),ray=new THREE.Raycaster()
  for(let x=2;x<=6;x+=.2) for(let z=-5;z<=-1;z+=.2) {
    ray.set(new THREE.Vector3(x,5,z),new THREE.Vector3(0,-1,0));ray.far=10
    const a=fast(x,5,z,false,10),b=ray.intersectObject(mesh)[0]
    assert.equal(!!a,!!b)
    if(a) assert.ok(Math.abs(a.y-b.point.y)<1e-6)
  }
})

test('circulation API is opt-in, read-only and exposes actual riser metadata',async()=>{
  const b=createBuildingEntity('villa',levelId,0,0)
  get().addEntity(b)
  const original=get().doc,past=get().past
  const plain=await runMcpTool('get_scene',{})
  assert.equal(plain.data.circulation,undefined)
  const checked=await runMcpTool('get_scene',{includeCirculation:true})
  assert.equal(checked.data.circulation.checked,1)
  assert.equal(checked.data.circulation.connected,1)
  assert.equal(get().doc,original);assert.equal(get().past,past)
  const models=await runMcpTool('list_models',{query:'stair-u-storey'})
  assert.equal(models.data.models[0].stairs.rise,3.2)
})
