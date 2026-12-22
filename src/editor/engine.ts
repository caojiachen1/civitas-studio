import { handleEditShortcut } from './shortcuts'
import { BuildingCache, type ShellView } from './buildingCache'
import { ObjectInstances } from './objectInstances'
import { stairContinuations } from './circulation'
import { canLinkStair, openingStatus } from './stairOpenings'
import { stairFloorReference, stairFloorSnap, type StairFloorSnap } from './stairStack'
import { nearestRoadPoint, roadNetwork, type RoadLayout } from './roadNetwork'
import { relationalPathPoint, relationalRectCorner, relationalWallPoint, relationalEntityPoint } from './relationalSnap'
import { cyclesPacket, type RenderOptions } from './cycles'
import { objectScale } from './objectSize'
import { spatialDistance, surfaceSnap } from './measure'
import { Linework } from './linework'
import * as THREE from 'three'
import { interiorViews } from './interiorViews'
import { SectionCaps } from './section'
import { siteEntity, siteModel } from './planSize'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { draftPoint, endPoint, formatLength, parseValue, wallAngle } from './precision'
import { PlanDrawing } from './planDrawing'
import { groupPlacementError, groupSelectionIds, transformEntity } from './groupTransform'
import { screenBoundsSelected, screenRectFromPoints, type ScreenRect } from './screenSelection'
import { CameraRig } from './cameraRig'
import { setupEnvironment, type EnvironmentRig } from './environment'
import { useEditor, uid, type EditorState } from './store'
import { useRuntime } from './runtime'
import {
  DOOR_STYLES,
  ELEVATIONS,
  type Projection,
  WINDOW_STYLES,
  type EditorDocument,
  type BuildingSession,
  type BuildingEntity,
  type Entity,
  type ModelDef,
  type ObjectEntity,
  type OpeningEntity,
  type PathEntity,
  type RoofEntity,
  type SlabEntity,
  type Vec2,
  usesDepthPass,
  type ViewState,
  type WallEntity,
  type RenderQuality,
  type VisualStyle,
} from './types'
import { squareEnds, wallJoints, type WallEnds } from './wallJoints'
import { buildWall } from './builders/walls'
import { buildPath, tickWater } from './builders/paths'
import { buildSlab, moveSlabHoles } from './builders/slabs'
import { buildRoof } from './builders/roofs'
import { roomAtPoint } from './builders/rooms'
import { createModelObject } from '../models/kit'
import { getModel, getModelFootprints } from '../models/registry'
import { createCustomInstance, hydrateCustomAssets } from '../models/custom'
import {
  clamp,
  dist2,
  getPathBundle,
  nearestPointOnWalls,
  projectPointOnSegment,
  snapValue,
} from './geom'
import {
  checkBuildingPlacement,
  checkObjectPlacement,
  objectOBB,
  onWorktop,
  checkOpeningPlacement,
  checkPathPlacement,
  checkWallPlacement,
  checkWallEdit,
} from './validation'
import { applyGhost, GHOST_INVALID_MATERIAL, GHOST_VALID_MATERIAL } from './visuals'
import { createPlanRoom, isTopLevel, planPlacementError } from './plan'
import { buildBuildingShell, createBuildingEntity, getBuildingTemplate, type BuildingTemplate } from './buildings'

const PLAN_OUTLINE_VALID = new THREE.LineBasicMaterial({
  color: '#f5f5f5',
  transparent: true,
  opacity: 0.95,
  depthTest: false,
})
const PLAN_OUTLINE_INVALID = new THREE.LineBasicMaterial({
  color: '#ff5a56',
  transparent: true,
  opacity: 0.95,
  depthTest: false,
})

function boundsPayload(box: THREE.Box3): SceneBounds {
  const center = box.getCenter(new THREE.Vector3())
  const size = box.getSize(new THREE.Vector3())
  return {
    center: [center.x, center.y, center.z],
    size: [size.x, size.y, size.z],
  }
}

function readCanvas(source: HTMLCanvasElement, options: SceneCaptureOptions): Omit<SceneCaptureResult, 'eye' | 'target'> {
  const maxSize = Math.max(96, Math.min(4096, Math.round(options.maxSize ?? 1280)))
  const ratio = Math.min(1, maxSize / Math.max(source.width, source.height))
  const width = Math.max(1, Math.round(source.width * ratio))
  const height = Math.max(1, Math.round(source.height * ratio))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建截图画布。')
  ctx.fillStyle = '#202020'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(source, 0, 0, width, height)
  const mime = options.format === 'png' ? 'image/png' : 'image/jpeg'
  const dataUrl = canvas.toDataURL(mime, options.quality ?? 0.86)
  return {
    mime,
    dataUrl,
    base64: dataUrl.split(',')[1] ?? '',
    width,
    height,
  }
}

interface EntityView {
  entity: Entity
  group: THREE.Group
  ownGeometry: boolean
  shell?: ShellView
  bounds?: THREE.Box3
}

interface HandleRef {
  handle: 'path-point' | 'wall-endpoint'
  entityId: string
  index?: number
  end?: 'a' | 'b'
}

interface WallDraft {
  points: Vec2[]
  createdIds: Set<string>
  historyStarted: boolean
}

interface SlabDrag {
  start: Vec2
  current: Vec2
}

interface WallRayHit {
  wall: WallEntity
  group: THREE.Group
  offset: number
  localY: number
  point: THREE.Vector3
}

interface BuildingPreview {
  templateId: string
  x: number
  z: number
  rot: number
  floors: number
  valid: boolean
  reason: string
}

interface ObjectPreview {
  modelId: string
  offsetY: number
  x: number
  z: number
  rot: number
  scale: number
  scaleX?: number
  scaleY?: number
  scaleZ?: number
  stairSnap?: StairFloorSnap
  valid: boolean
  reason: string
}

interface OpeningPreview {
  wallId: string
  offset: number
  width: number
  height: number
  sill: number
  valid: boolean
  reason: string
}

type InteractionEvent = PointerEvent | MouseEvent

const SHARED_HANDLE_GEOMETRY = new THREE.IcosahedronGeometry(1, 1)
const HANDLE_MATERIAL = new THREE.MeshBasicMaterial({
  color: '#f5f5f5',
  transparent: true,
  opacity: 0.98,
  depthTest: false,
})
const HANDLE_LINE_MATERIAL = new THREE.LineDashedMaterial({
  color: '#ffffff',
  transparent: true,
  opacity: 0.75,
  dashSize: 0.22,
  gapSize: 0.16,
  depthTest: false,
})
const SNAP_MATERIAL = new THREE.MeshBasicMaterial({
  color: '#ffffff',
  transparent: true,
  opacity: 0.92,
  depthTest: false,
  depthWrite: false,
  side: THREE.DoubleSide,
})
const DRAFT_MATERIAL = new THREE.MeshBasicMaterial({
  color: '#e8e8e8',
  transparent: true,
  opacity: 0.95,
  depthTest: false,
})
const PLACEHOLDER_GEOMETRY = new THREE.BoxGeometry(0.8, 0.8, 0.8)
const PLACEHOLDER_MATERIAL = new THREE.MeshStandardMaterial({
  color: '#8d9697',
  transparent: true,
  opacity: 0.5,
  wireframe: true,
})

export interface SceneBounds {
  center: [number, number, number]
  size: [number, number, number]
}

export interface SceneCaptureOptions {
  view?: ViewState
  visualStyle?: VisualStyle
  eye?: [number, number, number]
  target?: [number, number, number]
  fov?: number
  maxSize?: number
  clean?: boolean
  format?: 'jpeg' | 'png'
  quality?: number
}

export interface SceneCaptureResult {
  eye: [number, number, number]
  target: [number, number, number]
  mime: string
  dataUrl: string
  base64: string
  width: number
  height: number
}

export class EditorScene {
  private container: HTMLElement
  private renderer: THREE.WebGLRenderer
  private readonly gpu: string
  private scene = new THREE.Scene()
  private section = new SectionCaps()
  private sectionView?: ViewState
  private sectionLevel?: string
  private get cutting() {
    return !this.rig.planLock && this.state.settings.sectionHeight !== null
  }
  // Draw controls after the monochrome pass. Their selection and axis colours
  // must not depend on the material or the depth of the surface below.
  private guides = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private rig: CameraRig
  private env: EnvironmentRig
  private canvas: HTMLCanvasElement
  private state: EditorState
  private lastDoc: EditorDocument
  private wallEnds = new Map<string, WallEnds>()
  private buildings = new BuildingCache()
  private roadLayouts = new Map<string, RoadLayout>()
  private continuedStairs = new Set<string>()
  private previewRoads: THREE.Group[] = []
  private simplifiedRoads = new Set<string>()
  private viewMap = new Map<string, EntityView>()
  private world = new THREE.Group()
  private ghostGroup = new THREE.Group()
  private ghostKey = ''
  private ghostOwnGeometry = false
  private handleGroup = new THREE.Group()
  private draftGroup = new THREE.Group()
  private selectionBox = new THREE.Box3Helper(new THREE.Box3(), '#ffffff')
  private groupPivot = new THREE.Object3D()
  private groupTransformStart = new THREE.Vector3()
  private hoverBox = new THREE.Box3Helper(new THREE.Box3(), '#bdbdbd')
  private snapMarker = new THREE.Group()
  private transformControls: TransformControls
  private get transformMode() {
    return useRuntime.getState().transformMode
  }
  private footprints = new Map<string, [number, number]>()
  private raycaster = new THREE.Raycaster()
  private pointer = new THREE.Vector2()
  private hasPointer = false
  private shiftDown = false
  private baseHint = ''
  private snapLabel = ''
  private invalidReason = ''
  private placementRotation = 0
  private wallDraft: WallDraft | null = null
  private wallLengthText = ''
  private wallTarget: Vec2 | null = null
  private dragStart: EditorState | null = null
  private pathDraft: Vec2[] | null = null
  private pathClosed = false
  private slabDrag: SlabDrag | null = null
  private planDrag: SlabDrag | null = null
  private fixedRoom: SlabDrag | null = null
  private measurement: SlabDrag | null = null
  private spatialMeasure: { start: THREE.Vector3; current: THREE.Vector3 } | null = null
  private measured = false
  private planSavedView: ViewState | null = null
  private planActive = false
  private drawing = new PlanDrawing()
  private selectionMarquee!: HTMLDivElement
  private selectionDrag: {
    pointerId: number
    start: [number, number]
    current: [number, number]
    additive: boolean
    moved: boolean
  } | null = null
  private buildingSavedView: ViewState | null = null
  private planFog: THREE.Scene['fog'] = null
  private readonly planGround = new THREE.MeshBasicMaterial({ color: '#202020', toneMapped: false })
  private readonly planFloor = new THREE.MeshBasicMaterial({ color: '#303030', toneMapped: false })
  private readonly shadowGround = new THREE.ShadowMaterial({ opacity: 0.62, depthWrite: true, fog: false })
  private handleDrag: { ref: HandleRef } | null = null
  private handleDragHistory = false
  private resizeObserver: ResizeObserver
  private lastFrameTime = performance.now()
  private animationFrame = 0
  private destroyed = false
  private unsubscribe: () => void
  private fpsFrames = 0
  private fpsElapsed = 0
  private lastCursorUpdate = 0
  private lastLodAt = 0
  private lodHidden = new Set<string>()
  private shadowTarget = new THREE.Vector3(999, 0, 999)
  private lastShadowTime = 0
  private shadowDirty = true
  private tcHistoryPushed = false
  private tcMoved = false
  private tcEventsBound = false
  private tcCommitFrame = 0
  private tcPendingEntityId: string | null = null
  private assetLoadId = 0
  private lastClient = { x: 0, y: 0 }
  private objectPreview: ObjectPreview | null = null
  private buildingPreview: BuildingPreview | null = null
  private openingPreview: OpeningPreview | null = null
  private roofPreview: RoofEntity | null = null
  private activePointerId: number | null = null
  private effectiveQuality: Exclude<RenderQuality, 'auto'> = 'balanced'
  private appliedQuality: Exclude<RenderQuality, 'auto'> | null = null
  private appliedVisualStyle: VisualStyle | null = null
  private qualityCooldownUntil = performance.now() + 2500
  private highFpsWindows = 0
  private pointerMoveFrame = 0
  private pendingPointerEvent: PointerEvent | null = null

  private lastAzimuth = NaN
  private renderedCamera = -1
  private lastMotion = performance.now()
  private refined = false
  private redraw = true

  private invalidate = () => {
    this.redraw = true
  }

  constructor(container: HTMLElement) {
    this.container = container
    this.canvas = document.createElement('canvas')
    this.canvas.className = 'scene-canvas'
    this.canvas.style.position = 'absolute'
    this.canvas.tabIndex = 0
    this.canvas.id = 'civitas-viewport'
    this.canvas.setAttribute('data-automation-id', 'civitas-viewport')
    this.canvas.setAttribute('data-automation-auto', 'false')
    this.canvas.setAttribute('aria-label', '3D 场景视口')
    this.canvas.setAttribute('role', 'application')
    this.selectionMarquee = document.createElement('div')
    this.selectionMarquee.className = 'selection-marquee'
    this.selectionMarquee.hidden = true
    this.selectionMarquee.setAttribute('aria-hidden', 'true')
    container.append(this.canvas, this.drawing.canvas, this.selectionMarquee)
    this.state = useEditor.getState()
    this.lastDoc = this.state.doc

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    })
    const gl = this.renderer.getContext()
    const debug = gl.getExtension('WEBGL_debug_renderer_info')
    this.gpu = gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.04
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.shadowMap.autoUpdate = false

    this.camera = new THREE.PerspectiveCamera(48, 1, 0.45, 700)
    this.camera.layers.enable(1)
    this.raycaster.layers.enable(1)
    this.rig = new CameraRig(this.camera, this.canvas)
    this.rig.zoomAnchor = (x, y) => this.pickEntityAt(x,y)?.point ?? null
    this.rig.sectionLock = () => this.cutting
    this.rig.onRightClick = () => this.finishDraftFromRightClick()
    this.env = setupEnvironment(this.scene, this.renderer)
    // Occlude below-grade geometry without tinting the empty drawing plane.
    this.shadowGround.transparent = false
    this.shadowGround.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <tonemapping_fragment>',
        'gl_FragColor = vec4(vec3(0.014444) * (1.0 - gl_FragColor.a), 1.0);')
    }

    this.world.name = 'world'
    this.scene.add(this.world, this.section)
    this.groupPivot.name = 'selection-pivot'
    this.scene.add(this.groupPivot)
    this.ghostGroup.name = 'ghost-layer'
    this.scene.add(this.ghostGroup)
    this.handleGroup.name = 'handles'
    this.guides.add(this.handleGroup)
    this.draftGroup.name = 'draft'
    this.guides.add(this.draftGroup)

    this.selectionBox.visible = false
    const selectionMaterial = this.selectionBox.material as THREE.LineBasicMaterial
    selectionMaterial.depthTest = false
    selectionMaterial.transparent = true
    this.selectionBox.renderOrder = 40
    this.guides.add(this.selectionBox)
    this.hoverBox.visible = false
    const hoverMaterial = this.hoverBox.material as THREE.LineBasicMaterial
    hoverMaterial.depthTest = false
    hoverMaterial.transparent = true
    this.hoverBox.renderOrder = 39
    this.guides.add(this.hoverBox)

    const ring = new THREE.Mesh(new THREE.RingGeometry(0.11, 0.17, 32), SNAP_MATERIAL)
    ring.rotation.x = -Math.PI / 2
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.035, 16), SNAP_MATERIAL)
    dot.rotation.x = -Math.PI / 2
    dot.position.y = 0.001
    this.snapMarker.add(ring, dot)
    this.snapMarker.visible = false
    this.snapMarker.renderOrder = 45
    this.guides.add(this.snapMarker)

    this.transformControls = new TransformControls(this.camera, this.canvas)
    this.transformControls.setSize(0.65)
    this.transformControls.setColors('#f8f8f8','#b4b4b4','#c8c8c8','#888888')
    this.transformControls.setMode(this.transformMode)
    this.transformControls.showY = this.transformMode === 'rotate'
    this.transformControls.showX = this.transformControls.showZ = !this.transformControls.showY
    this.transformControls.getHelper().visible = false
    this.guides.add(this.transformControls.getHelper())

    this.bindDomEvents()
    this.bindTransformControls()
    this.unsubscribe = useEditor.subscribe((state) => this.onStoreChange(state))
    this.syncDocument(true)
    this.applySettings()
    this.updateBaseHint()
    this.publishHint()

    this.resizeObserver = new ResizeObserver(() => { this.needsResize = true })
    this.resizeObserver.observe(container)
    this.resize()
    this.ensureCustomAssets()
    this.animate()
  }

  private bindDomEvents() {
    this.canvas.addEventListener('webglcontextrestored', this.invalidate)
    this.canvas.addEventListener('pointerdown', this.onPointerDown)
    this.canvas.addEventListener('pointermove', this.onPointerMove)
    this.canvas.addEventListener('pointerup', this.onPointerUp)
    this.canvas.addEventListener('pointercancel', this.onPointerCancel)
    this.canvas.addEventListener('pointerleave', this.onPointerLeave)
    this.canvas.addEventListener('dblclick', this.onDoubleClick)
    this.canvas.addEventListener('contextmenu', (event) => event.preventDefault())
    window.addEventListener('keydown', this.onKeyDown)
  }

  private bindTransformControls() {
    if (this.tcEventsBound) return
    this.tcEventsBound = true
    this.transformControls.addEventListener('axis-changed', () => {
      this.invalidate()
      useRuntime.setState({ transformAxis: this.transformControls.axis ?? undefined })
    })
    this.transformControls.addEventListener('dragging-changed', (event) => {
      const dragging = Boolean((event as unknown as { value: boolean }).value)
      this.rig.enabled = !dragging
      if (!dragging) {
        window.requestAnimationFrame(() => this.refreshSelection())
      }
    })
    this.transformControls.addEventListener('mouseDown', () => {
      this.tcHistoryPushed = false
      this.tcMoved = false
      this.groupTransformStart.copy(this.groupPivot.position)
      this.cancelTransformCommit()
    })
    this.transformControls.addEventListener('objectChange', () => {
      const entity = this.selectedEntity()
      const object = this.transformControls.object
      if (!entity || !object) return
      if (this.hasGroupSelection()) {
        if (!this.tcHistoryPushed) {
          this.dragStart = this.state
          useEditor.getState().beginHistory('整体变换构件')
          this.tcHistoryPushed = true
        }
        this.tcMoved = true
        this.scheduleTransformCommit('__group__')
        this.updateSelectionBox()
        this.markShadowDirty()
        return
      }
      if (entity.kind === 'opening') return
      if (!this.tcHistoryPushed) {
        this.dragStart = this.state
        useEditor.getState().beginHistory('变换构件')
        this.tcHistoryPushed = true
      }
      this.tcMoved = true
      if (entity.kind === 'slab' || entity.kind === 'building') {
        object.position.y = this.levelElevation(entity.levelId)
      } else if (entity.kind === 'roof') {
        object.position.y = entity.eaveY
      }
      this.scheduleTransformCommit(entity.id)
      this.updateSelectionBox()
      this.markShadowDirty()
    })
    this.transformControls.addEventListener('mouseUp', () => {
      this.flushTransformCommit()
      this.finishTransformDrag()
    })
  }

  private scheduleTransformCommit(entityId: string) {
    this.tcPendingEntityId = entityId
    if (this.tcCommitFrame) return
    this.tcCommitFrame = window.requestAnimationFrame(() => {
      this.tcCommitFrame = 0
      this.commitTransformSample()
    })
  }

  private commitTransformSample() {
    const entity = this.selectedEntity()
    const object = this.transformControls.object
    const pendingId = this.tcPendingEntityId
    this.tcPendingEntityId = null
    const groupIds = this.groupSelectionIds()
    if (object && pendingId === '__group__' && this.hasGroupSelection() && this.dragStart) {
      this.snapLabel = ''
      this.hideSnapMarker()
      if (this.transformMode === 'translate' && !this.shiftDown) {
        const selected = new Set(groupIds)
        const others = Object.values(this.state.doc.entities).filter(item => !selected.has(item.id))
        const raw: Vec2 = [object.position.x, object.position.z]
        const moving = groupIds.flatMap(id => {
          const baseline = this.dragStart!.doc.entities[id]
          const next = baseline && transformEntity(baseline, {dx:raw[0]-this.groupTransformStart.x,
            dz:raw[1]-this.groupTransformStart.z,angle:0,origin:[this.groupTransformStart.x,this.groupTransformStart.z]})
          return next ? [next] : []
        })
        const relational = relationalEntityPoint(raw, moving, others, this.state.doc.activeLevelId, this.snapRadius * 1.15, this.footprints)
        if (relational) {
          object.position.x = relational.point[0]
          object.position.z = relational.point[1]
          this.snapLabel = relational.label
        }
      }
      const transformed = groupIds.flatMap(id => {
        const baseline = this.dragStart!.doc.entities[id]
        if (!baseline) return []
        const next = transformEntity(baseline, {
          dx: object.position.x - this.groupTransformStart.x,
          dz: object.position.z - this.groupTransformStart.z,
          angle: this.transformMode === 'rotate' ? object.rotation.y : 0,
          origin: [this.groupTransformStart.x, this.groupTransformStart.z],
        })
        return next ? [next] : []
      })
      useEditor.getState().transformEntities(transformed, this.dragStart.doc.entities)
      object.updateMatrix()
      this.updateSelectionBox()
      return
    }
    if (!entity || !object || !pendingId || entity.id !== pendingId) return
    if (entity.kind === 'opening') return
    this.snapLabel = ''
    this.hideSnapMarker()
    if (entity.kind === 'slab' || entity.kind === 'building') {
      object.position.y = this.levelElevation(entity.levelId)
    } else if (entity.kind === 'roof') {
      object.position.y = entity.eaveY
    } else if (entity.kind !== 'object') {
      return
    }
    let stairSnap: StairFloorSnap | null = null
    if (!this.shiftDown && this.planActive && this.transformMode === 'translate' && entity.kind === 'object' &&
        getModel(entity.modelId)?.stairs) {
      stairSnap = stairFloorSnap(this.state.doc, entity.modelId, entity.levelId,
        [object.position.x, object.position.z], Math.max(this.snapRadius, 0.25))
      if (stairSnap) {
        object.position.x = stairSnap.candidate.x
        object.position.z = stairSnap.candidate.z
        object.position.y = this.levelElevation(entity.levelId) + (stairSnap.candidate.offsetY ?? 0)
        object.rotation.y = stairSnap.candidate.rot
        object.scale.set(...objectScale(stairSnap.candidate))
        this.snapLabel = '吸附到下层同型号楼梯 · 位置、方向和层高已对齐'
        this.showSnapMarker([object.position.x, object.position.z], true)
      }
    }
    if (!stairSnap && !this.shiftDown && this.transformMode === 'translate') {
      const levelId = entity.levelId
      const others = Object.values(this.state.doc.entities).filter(item => item.id !== entity.id)
      const raw: Vec2 = [object.position.x, object.position.z]
      const relational = relationalEntityPoint(raw, [{...entity,x:raw[0],z:raw[1]}], others, levelId, this.snapRadius * 1.15, this.footprints)
      if (relational) {
        object.position.x = relational.point[0]
        object.position.z = relational.point[1]
        this.snapLabel = relational.label
      }
    }
    object.updateMatrix()
    useEditor.getState().updateEntity(
      entity.id,
      {
        ...(entity.kind === 'object' && this.transformMode === 'translate' && !this.planActive && this.transformControls.axis?.includes('Y')
          ? {offsetY: round3(object.position.y - this.levelElevation(entity.levelId))} : {}),
        ...(stairSnap ? {offsetY: stairSnap.candidate.offsetY ?? 0} : {}),
        ...(stairSnap ? { scale: stairSnap.candidate.scale, scaleX: stairSnap.candidate.scaleX,
          scaleY: stairSnap.candidate.scaleY, scaleZ: stairSnap.candidate.scaleZ } : {}),
        x: this.transformMode === 'rotate' ? entity.x : round3(object.position.x),
        z: this.transformMode === 'rotate' ? entity.z : round3(object.position.z),
        rot: this.transformMode === 'translate' ? stairSnap?.candidate.rot ?? entity.rot
          : Math.atan2(object.matrix.elements[8], object.matrix.elements[10]),
      },
      false,
      true,
    )
  }

  private cancelTransformCommit() {
    if (this.tcCommitFrame) {
      window.cancelAnimationFrame(this.tcCommitFrame)
      this.tcCommitFrame = 0
    }
    this.tcPendingEntityId = null
  }

  private flushTransformCommit() {
    if (this.tcCommitFrame) {
      window.cancelAnimationFrame(this.tcCommitFrame)
      this.tcCommitFrame = 0
    }
    this.commitTransformSample()
  }

  private finishTransformDrag() {
    if (!this.tcMoved) {
      return
    }
    const groupIds = this.groupSelectionIds()
    if (this.hasGroupSelection()) {
      const reason = groupPlacementError(this.allEntities(), this.dragStart?.doc.entities ?? this.state.doc.entities,
        groupIds, this.footprints, this.state.doc.levels, entity => this.modelForEntity(entity))
      if (reason) {
        this.restoreDrag()
        useRuntime.getState().toast(reason || '位置无效，整组已还原', 'warn')
      } else {
        for (const id of groupIds) {
          const entity = useEditor.getState().doc.entities[id]
          if (entity?.kind === 'slab' || (entity?.kind === 'object' && canLinkStair(entity))) {
            useEditor.getState().updateEntity(id, {}, false)
          }
        }
      }
      this.dragStart = null
      this.tcMoved = false
      this.markShadowDirty()
      this.snapLabel = ''
      this.hideSnapMarker()
      this.publishHint()
      window.requestAnimationFrame(() => this.refreshSelection())
      return
    }
    const entity = this.selectedEntity()
    if (!entity) return
    let valid = true
    let reason = ''
    if (entity.kind === 'object') {
      const model = this.modelForEntity(entity)
      if (model) {
        const result = checkObjectPlacement(
          model,
          entity.x,
          entity.z,
          entity.rot,
          entity.scale,
          entity.levelId,
          Object.values(this.state.doc.entities),
          this.footprints,
          entity.id,
          entity,
          undefined, this.state.doc.levels,
        )
        valid = result.valid
        reason = result.reason
      }
    }
    if (entity.kind === 'building') {
      const check = checkBuildingPlacement(entity, entity.levelId, this.allEntities(), this.footprints, entity.id)
      valid = check.valid
      reason = check.reason
    }
    if (!valid) {
      this.restoreDrag()
      useRuntime.getState().toast(reason || '位置无效，已还原', 'warn')
    } else if (entity.kind === 'slab' || canLinkStair(entity)) {
      useEditor.getState().updateEntity(entity.id, {})
      if (canLinkStair(entity)) {
        const status = openingStatus(useEditor.getState().doc, entity)
        if (status?.pending) useRuntime.getState().toast(status.text, 'warn')
      }
    }
    this.dragStart = null
    this.tcMoved = false
    this.markShadowDirty()
    this.snapLabel = ''
    this.hideSnapMarker()
    this.publishHint()
    window.requestAnimationFrame(() => this.refreshSelection())
  }

  setTransformMode(mode: 'translate' | 'rotate') {
    useRuntime.setState({ transformMode: mode })
    this.transformControls.setMode(mode)
    if (mode === 'rotate') {
      this.transformControls.showX = false
      this.transformControls.showY = true
      this.transformControls.showZ = false
    } else {
      this.transformControls.showX = true
      this.transformControls.showY = false
      this.transformControls.showZ = true
    }
    this.refreshSelection()
  }

  private onStoreChange(next: EditorState) {
    this.invalidate()
    const prev = this.state
    this.state = next
    const levelChanged = next.doc.activeLevelId !== prev.doc.activeLevelId
    const replaced = next.doc.entities !== prev.doc.entities && !next.dirty && next.revision !== prev.revision && !next.past.length
    if (replaced && !next.buildingSession) this.sectionView = undefined
    if (levelChanged || replaced) {
      this.previousDetailView = undefined
      useRuntime.setState({ interiorId: undefined })
    }
    const selectionChanged = prev.selectedId !== next.selectedId || prev.selectedIds.length !== next.selectedIds.length ||
      prev.selectedIds.some((id, index) => id !== next.selectedIds[index])
    if (selectionChanged) useRuntime.setState({ fixedWallEnd: 'a', planDimensions: [] })
    if (next.doc.customAssets !== prev.doc.customAssets) this.ensureCustomAssets()
    if (this.wallDraft && prev.doc !== next.doc && [...this.wallDraft.createdIds].some((id) => !next.doc.entities[id])) this.cancelDrafts()
    if (prev.tool !== next.tool) {
      this.cancelDrafts()
      this.placementRotation = 0
      this.buildingPreview = null
      this.clearGhost()
      this.applyCursor()
      this.refreshSelection()
    } else if (prev.activeModelId !== next.activeModelId) {
      this.clearGhost()
      this.placementRotation = 0
    } else if (prev.buildingDraft !== next.buildingDraft) {
      this.buildingPreview = null
      this.clearGhost()
      if (this.hasPointer && !this.handleDrag) this.refreshPreviewFromLastPointer()
    }
    if (prev.doc.activeLevelId !== next.doc.activeLevelId) {
      this.cancelDrafts()
      this.clearGhost()
      this.applyVisibility()
    }
    if (prev.doc !== next.doc) {
      if (this.spatialMeasure || this.measurement) this.cancelDrafts()
      this.syncDocument()
    }
    if (next.settings.planMode && (prev.doc.levels !== next.doc.levels || prev.doc.activeLevelId !== next.doc.activeLevelId)) {
      if (prev.doc.activeLevelId !== next.doc.activeLevelId) this.rig.setView(this.planViewForActiveLevel())
      else {
        this.rig.target.y = this.activeElevation() + 0.5
        this.rig.apply()
      }
    }
    if (selectionChanged && prev.doc === next.doc && prev.tool === next.tool) {
      this.refreshSelection()
    }
    if (prev.settings !== next.settings) {
      if (prev.settings.sectionHeight !== next.settings.sectionHeight) {
        this.clearHover()
        if (this.spatialMeasure) this.cancelDrafts()
      }
      this.applySettings()
      if (prev.settings.sectionHeight !== null && next.settings.sectionHeight === null && this.sectionView) {
        if (this.planActive) this.planSavedView = this.sectionView
        else this.setView(this.sectionView)
        this.sectionView = undefined
      }
      if (next.settings.planMode && prev.settings.planSite !== next.settings.planSite && !next.settings.planSite) {
        this.clearHover()
        this.rig.setView(this.planViewForActiveLevel())
      }
      if (prev.settings.lengthUnit !== next.settings.lengthUnit) {
        this.wallLengthText = ''
        if (this.measurement || this.spatialMeasure) this.updateMeasurementLabel()
      }
    }
    const prevSession = prev.buildingSession
    const nextSession = next.buildingSession
    if (!prevSession && nextSession) {
      this.buildingSavedView = this.rig.getView()
      this.focusBuilding(nextSession)
      this.applyVisibility()
    } else if (prevSession && !nextSession) {
      if (this.buildingSavedView) {
        this.rig.setView(this.buildingSavedView)
        this.buildingSavedView = null
      } else {
        this.rig.setView({ target: [0, 0.5, 0], distance: 32, azimuth: 0.4, polar: 1.02 })
      }
      this.applyVisibility()
    } else if (prevSession && nextSession) {
      if (!next.settings.planMode && (prevSession.mode !== nextSession.mode || prevSession.buildingId !== nextSession.buildingId ||
        prev.doc.activeLevelId !== next.doc.activeLevelId)) {
        this.focusBuilding(nextSession)
      }
      this.applyVisibility()
    }
    if (this.cutting && this.sectionLevel !== next.doc.activeLevelId) {
      this.sectionLevel = next.doc.activeLevelId
      this.isometricView()
    }
    this.updateBaseHint()
    this.publishHint()
    if (this.wallDraft || this.pathDraft) this.refreshDraftMarkers()
    if ((prev.toolOptions !== next.toolOptions || prev.settings !== next.settings) && this.hasPointer && !this.handleDrag) {
      this.refreshPreviewFromLastPointer()
    }
  }

  private async ensureCustomAssets() {
    const id = ++this.assetLoadId
    const assets = this.state.doc.customAssets
    if (!assets.length) return
    await hydrateCustomAssets(assets)
    if (this.destroyed || this.assetLoadId !== id) return
    this.syncDocument(true)
  }

  private refreshFootprints() {
    this.footprints = getModelFootprints()
    for (const asset of this.state.doc.customAssets) {
      this.footprints.set(asset.id, asset.footprint)
    }
  }

  private levelElevation(levelId: string): number {
    return this.state.doc.levels.find((level) => level.id === levelId)?.elevation ?? 0
  }

  private activeElevation(): number {
    return this.levelElevation(this.state.doc.activeLevelId)
  }

  private modelForEntity(entity: ObjectEntity): ModelDef | null {
    const builtin = getModel(entity.modelId)
    if (builtin) return builtin
    const asset = this.state.doc.customAssets.find((item) => item.id === entity.modelId)
    if (!asset) return null
    return {
      id: asset.id,
      name: asset.name,
      category: 'custom',
      footprint: asset.footprint,
      height: asset.height,
      placement: 'any',
      parts: [],
    }
  }

  private makeObjectGroup(entity: ObjectEntity): { group: THREE.Group; ownGeometry: boolean } {
    const builtin = getModel(entity.modelId)
    if (builtin) return { group: createModelObject(builtin,this.continuedStairs.has(entity.id)), ownGeometry: false }
    const custom = createCustomInstance(entity.modelId)
    if (custom) return { group: custom, ownGeometry: false }
    const group = new THREE.Group()
    const placeholder = new THREE.Mesh(PLACEHOLDER_GEOMETRY, PLACEHOLDER_MATERIAL)
    placeholder.position.y = 0.4
    group.add(placeholder)
    return { group, ownGeometry: false }
  }

  private createView(entity: Entity, elevation: number, openings: OpeningEntity[] = []): EntityView | null {
    if (entity.kind === 'opening') return null
    let group: THREE.Group
    let shell: ShellView | undefined
    let ownGeometry = true
    if (entity.kind === 'wall') {
      group = buildWall(entity, openings, elevation, this.wallEnds.get(entity.id))
    } else if (entity.kind === 'path') {
      const interactive = entity.pathType === 'road' && this.handleDrag?.ref.handle === 'path-point'
      if (interactive) this.simplifiedRoads.add(entity.id)
      group = buildPath(entity, elevation, { layouts: this.roadLayouts, interactive })
    } else if (entity.kind === 'slab') {
      group = buildSlab(entity, elevation)
    } else if (entity.kind === 'roof') {
      group = buildRoof(entity)
    } else if (entity.kind === 'object') {
      const created = this.makeObjectGroup(entity)
      group = created.group
      ownGeometry = created.ownGeometry
      group.position.set(entity.x, elevation + (entity.offsetY ?? 0), entity.z)
      group.rotation.y = entity.rot
      group.scale.set(...objectScale(entity))
    } else if (entity.kind === 'building') {
      shell = this.buildings.acquire(entity)
      group = shell.group
      ownGeometry = false
      group.position.set(entity.x, elevation, entity.z)
      group.rotation.y = entity.rot
    } else {
      return null
    }
    // The orthographic drawing supplies wall cuts and symbols. Keep their 3D
    // meshes available for picking, perspective captures and shadows only.
    if (entity.kind === 'wall') group.traverse((child) => child.layers.set(1))
    group.userData.entityId = entity.id
    group.userData.levelId = entity.levelId
    group.traverse((child) => {
      if (!child.userData.entityId) child.userData.entityId = entity.id
    })
    group.updateMatrixWorld(true)
    this.world.add(group)
    return { entity, group, ownGeometry, shell, bounds: (shell || entity.kind==='object') ? new THREE.Box3().setFromObject(group) : undefined }
  }

  private removeView(id: string) {
    const view = this.viewMap.get(id)
    if (!view) return
    if (this.transformControls.object === view.group) {
      this.transformControls.detach()
      this.transformControls.getHelper().visible = false
    }
    if (view.ownGeometry) {
      view.group.traverse((child) => {
        if (child instanceof THREE.Mesh) child.geometry.dispose()
      })
    }
    view.shell?.release()
    this.lodHidden.delete(id)
    view.group.removeFromParent()
    this.viewMap.delete(id)
  }

  private canFastApply(prev: Entity, next: Entity): boolean {
    if (prev.kind !== next.kind) return false
    if (next.kind === 'object' && prev.kind === 'object') {
      return prev.modelId === next.modelId && prev.levelId === next.levelId
    }
    if (next.kind === 'slab' && prev.kind === 'slab') {
      // A rigid move changes world-space hole coordinates, but the local mesh is identical.
      const holes = moveSlabHoles(prev, next)
      return (
        JSON.stringify(holes ?? []) === JSON.stringify(next.holes ?? []) &&
        prev.levelId === next.levelId &&
        prev.w === next.w &&
        prev.d === next.d &&
        prev.thickness === next.thickness &&
        prev.style === next.style
      )
    }
    if (next.kind === 'roof' && prev.kind === 'roof') {
      return (
        prev.levelId === next.levelId &&
        prev.w === next.w &&
        prev.d === next.d &&
        prev.style === next.style &&
        prev.finish === next.finish &&
        prev.pitch === next.pitch &&
        prev.overhang === next.overhang
      )
    }
    if (next.kind === 'building' && prev.kind === 'building') {
      return (
        prev.levelId === next.levelId &&
        prev.templateId === next.templateId &&
        prev.width === next.width &&
        prev.depth === next.depth &&
        prev.floors === next.floors &&
        prev.floorHeight === next.floorHeight &&
        prev.interior === next.interior
      )
    }
    return false
  }

  private applyFastTransform(view: EntityView, entity: Entity) {
    if (entity.kind === 'opening') return
    const elevation = this.levelElevation(entity.levelId)
    if (entity.kind === 'object' && view.entity.kind === 'object') {
      view.group.position.set(entity.x, elevation + (entity.offsetY ?? 0), entity.z)
      view.group.rotation.set(0, entity.rot, 0)
      view.group.scale.set(...objectScale(entity))
    } else if (entity.kind === 'slab') {
      view.group.position.set(entity.x, elevation, entity.z)
      view.group.rotation.set(0, entity.rot, 0)
    } else if (entity.kind === 'roof') {
      view.group.position.set(entity.x, entity.eaveY, entity.z)
      view.group.rotation.set(0, entity.rot, 0)
    } else if (entity.kind === 'building' && view.entity.kind === 'building') {
      view.group.position.set(entity.x, elevation, entity.z)
      view.group.rotation.set(0, entity.rot, 0)
    }
    view.entity = entity
    view.group.updateMatrixWorld(true)
    view.bounds?.setFromObject(view.group)
  }

  private syncDocument(force = false) {
    const doc = this.state.doc
    const prevDoc = this.lastDoc
    if (force || prevDoc.customAssets !== doc.customAssets) this.refreshFootprints()
    const previousLayouts = this.roadLayouts
    const roadChanged = force ||
      Object.values(prevDoc.entities).some(entity => entity.kind === 'path' && doc.entities[entity.id] !== entity) ||
      Object.values(doc.entities).some(entity => entity.kind === 'path' && prevDoc.entities[entity.id] !== entity)
    if (roadChanged) this.roadLayouts = roadNetwork(Object.values(doc.entities))
    const priorStairs=this.continuedStairs
    if (force || prevDoc.levels!==doc.levels || prevDoc.entities!==doc.entities) {
      this.continuedStairs=stairContinuations(doc)
    }
    const elevations = new Map(doc.levels.map((level) => [level.id, level.elevation]))
    const movedLevels = new Set(prevDoc.levels.filter((level) => elevations.get(level.id) !== level.elevation).map((l) => l.id))
    const changedWalls = new Set<string>()
    const openings = new Map<string, OpeningEntity[]>()
    for (const entity of Object.values(doc.entities)) {
      if (entity.kind !== 'opening') continue
      const list = openings.get(entity.wallId) ?? []
      list.push(entity)
      openings.set(entity.wallId, list)
      if (prevDoc.entities[entity.id] !== entity) changedWalls.add(entity.wallId)
    }
    if (prevDoc.entities !== doc.entities) {
      for (const entity of Object.values(prevDoc.entities)) {
        if (entity.kind === 'opening' && doc.entities[entity.id] !== entity) changedWalls.add(entity.wallId)
      }
    }
    if (force || [doc, prevDoc].some(d => Object.values(d.entities).some(e =>
      e.kind === 'wall' && doc.entities[e.id] !== prevDoc.entities[e.id]))) {
      const joints = wallJoints(Object.values(doc.entities))
      for (const [id, ends] of joints) {
        const previous = this.wallEnds.get(id) ?? squareEnds
        if (ends.some((v, i) => v !== previous[i])) changedWalls.add(id)
      }
      this.wallEnds = joints
    }
    const currentIds = new Set<string>()
    for (const [id, entity] of Object.entries(doc.entities)) {
      if (entity.kind === 'opening') continue
      currentIds.add(id)
      const existing = this.viewMap.get(id)
      const levelMoved = movedLevels.has(entity.levelId)
      const guardChanged = entity.kind==='object' && priorStairs.has(id)!==this.continuedStairs.has(id)
      const mustRebuild =
        force ||
        guardChanged ||
        levelMoved ||
        !existing ||
        existing.entity !== entity ||
        (entity.kind === 'path' && (previousLayouts.get(id)?.key !== this.roadLayouts.get(id)?.key ||
          (!this.handleDrag && this.simplifiedRoads.has(id)))) ||
        (entity.kind === 'wall' && changedWalls.has(id))
      if (existing && !mustRebuild) continue
      if (existing && !force && !levelMoved && !guardChanged && existing.entity !== entity) {
        if (this.canFastApply(existing.entity, entity)) {
          this.applyFastTransform(existing, entity)
          continue
        }
      }
      if (existing) this.removeView(id)
      const view = this.createView(entity, elevations.get(entity.levelId) ?? 0, openings.get(id))
      if (view) this.viewMap.set(id, view)
    }
    for (const id of [...this.viewMap.keys()]) {
      if (!currentIds.has(id)) this.removeView(id)
    }
    if (!this.handleDrag) this.simplifiedRoads.clear()
    this.lastDoc = doc
    this.applyVisibility()
    this.refreshSelection()
    this.markShadowDirty()
  }

  private entityLevelId(entity: Entity): string {
    if (entity.kind === 'opening') {
      const wall = this.state.doc.entities[entity.wallId]
      return wall && wall.kind === 'wall' ? wall.levelId : this.state.doc.activeLevelId
    }
    return entity.levelId
  }

  private isEntityVisible(entity: Entity): boolean {
    const state = this.state
    const active = state.doc.activeLevelId
    if (this.rig.planLock) return entity.kind !== 'roof' && this.entityLevelId(entity) === active &&
      (state.settings.planSite || !siteEntity(entity))
    if (this.cutting) return entity.kind !== 'roof' && this.entityLevelId(entity) === active && !siteEntity(entity) &&
      (entity.kind !== 'object' || (entity.offsetY ?? 0) < this.section.plane.constant - this.activeElevation())
    if (this.rig.projection in ELEVATIONS && (entity.kind === 'path' ||
      (entity.kind === 'object' && siteModel(entity.modelId)))) return false
    const session = state.buildingSession
    if (session) {
      if (session.mode === 'interior') {
        if (entity.kind === 'roof') return false
        if (entity.kind === 'slab') return this.levelElevation(entity.levelId) <= this.activeElevation()
        // Keep the arriving flight and its guard visible through the current floor.
        if (entity.kind==='object' && entity.levelId!==active) {
          const spec=getModel(entity.modelId)?.stairs
          if (spec) return Math.abs(this.levelElevation(entity.levelId)+(entity.offsetY??0)+
            spec.rise*objectScale(entity)[1]-this.activeElevation())<=.01
        }
        return this.entityLevelId(entity) === active
      }
      return !(entity.kind === 'roof' && !state.settings.showRoofs)
    }
    return (
      (!state.settings.isolateLevel || this.entityLevelId(entity) === active) &&
      !(entity.kind === 'roof' && !state.settings.showRoofs)
    )
  }

  getRenderDiagnostics() {
    let visibleViews = 0
    for (const view of this.viewMap.values()) if (view.group.visible) visibleViews++
    const { calls, triangles } = this.renderer.info.render
    return { views: this.viewMap.size, visibleViews, lodHidden: this.lodHidden.size,
      gpu: this.gpu, drawCalls: calls, triangles, fps: useRuntime.getState().perf.fps,
      instancedObjects:this.objectInstances.instances,objectBatches:this.objectInstances.draws,
      pixelRatio: this.renderer.getPixelRatio(), msaaSamples: this.linework.samples }
  }

  private updateObjectLod() {
    const state = this.state
    if (state.buildingSession || state.settings.planMode) return
    if (this.refined || state.settings.quality === 'high') {
      if (this.lodHidden.size > 0) {
        this.lodHidden.clear()
        this.applyVisibility()
      }
      return
    }
    const viewport = this.canvas.clientHeight
    if (viewport < 50) return
    const fov = (this.camera.fov * Math.PI) / 180
    const scale = viewport / (2 * Math.tan(fov / 2))
    let changed = false
    for (const [id, view] of this.viewMap) {
      const entity = view.entity
      if (entity.kind !== 'object') continue
      const model = getModel(entity.modelId)
      const asset = model ? null : state.doc.customAssets.find((item) => item.id === entity.modelId)
      const worldHeight = (model?.height ?? asset?.height ?? 1) * entity.scale * (entity.scaleY ?? 1)
      const elevation = this.levelElevation(entity.levelId)
      const dx = this.camera.position.x - entity.x
      const dy = this.camera.position.y - (elevation + (entity.offsetY ?? 0) + worldHeight / 2)
      const dz = this.camera.position.z - entity.z
      const distance = this.rig.parallel ? this.rig.distance : Math.sqrt(dx * dx + dy * dy + dz * dz)
      const footprint = model?.footprint ?? asset?.footprint ?? [0,0]
      const [sx,,sz] = objectScale(entity)
      const extent = Math.max(worldHeight, footprint[0]*sx, footprint[1]*sz)
      const pixels = (extent / Math.max(distance, 0.1)) * scale
      const shouldHide = pixels < 6 && !state.selectedIds.includes(id) && this.isEntityVisible(entity)
      if (shouldHide !== this.lodHidden.has(id)) {
        if (shouldHide) this.lodHidden.add(id)
        else this.lodHidden.delete(id)
        changed = true
      }
    }
    if (changed) this.applyVisibility()
  }

  private applyVisibility(updateControls = true, capture = false) {
    this.invalidate()
    const state = this.state
    const height = state.settings.sectionHeight
    this.section.visible = this.cutting
    if (this.cutting && height !== null) {
      this.section.update(state.doc.entities,this.wallEnds,state.doc.activeLevelId,this.activeElevation(),height)
      this.section.updateMatrixWorld()
    } else if (height === null && this.section.children.length) this.section.clearMeshes()
    this.env.ground.visible = this.rig.planLock || !(this.rig.projection in ELEVATIONS)
    this.env.grid.visible = this.env.ground.visible && state.settings.showGrid && !this.rig.planLock
    this.env.grid.position.y = this.cutting ? this.activeElevation() - 0.008 : 0.006
    this.env.ground.material = this.rig.planLock ? this.planGround
      : state.settings.visualStyle === 'graphite' ? this.shadowGround : this.env.groundMaterial
    this.env.ground.position.y = this.rig.planLock || this.cutting ? this.activeElevation() - 0.015 : -0.015
    if (state.buildingSession || state.settings.planMode) this.lodHidden.clear()
    const selectedIds = new Set(state.selectedIds)
    for (const view of this.viewMap.values()) {
      if (view.entity.kind === 'opening') continue
      const lodHidden = !capture && this.lodHidden.has(view.entity.id) && !selectedIds.has(view.entity.id)
      view.group.visible = this.isEntityVisible(view.entity) && !lodHidden
      if (view.entity.kind === 'slab') {
        for (const child of view.group.children) {
          if (!(child instanceof THREE.Mesh) || child.userData.surface !== 'floor-top') continue
          child.userData.surfaceMaterial ??= child.material
          child.material = this.rig.planLock ? this.planFloor : child.userData.surfaceMaterial
        }
      }
    }
    if (updateControls && state.selectedIds.length) {
      const visible = state.selectedIds.some(id => {
        const entity = state.doc.entities[id]
        return Boolean(entity && this.isEntityVisible(entity))
      })
      this.selectionBox.visible = Boolean(
        visible &&
          this.selectionBox.box &&
          !this.selectionBox.box.isEmpty(),
      )
      this.handleGroup.visible = Boolean(visible)
      if (!visible) {
        this.transformControls.detach()
        this.transformControls.getHelper().visible = false
      }
    }
  }

  private applySettings() {
    const settings = this.state.settings
    if (this.appliedVisualStyle !== settings.visualStyle) {
      this.needsResize = true
      this.appliedVisualStyle = settings.visualStyle
      this.env.applyStyle(settings.visualStyle)
      this.markShadowDirty()
    }
    const previousShadows = this.renderer.shadowMap.enabled
    const shadows = settings.shadows && !settings.planMode && settings.sectionHeight === null
    this.renderer.shadowMap.enabled = shadows
    this.env.sun.castShadow = shadows
    this.transformControls.setSize(settings.planMode ? 0.45 : 0.65)
    this.transformControls.setTranslationSnap(settings.gridSnap ? this.gridStep : null)
    this.transformControls.setRotationSnap(settings.angleSnap ? Math.PI / 12 : null)
    if (previousShadows !== shadows) {
      this.scene.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          const materials = Array.isArray(child.material) ? child.material : [child.material]
          materials.forEach((material) => {
            if (material instanceof THREE.MeshStandardMaterial) material.needsUpdate = true
          })
        }
      })
    }
    this.syncQuality()
    this.applyPlanMode()
    this.syncProjection()
    this.applyVisibility()
    this.refreshSelection()
    this.markShadowDirty()
  }

  private applyPlanMode() {
    const enabled = this.state.settings.planMode
    if (enabled === this.planActive) return
    this.cancelDrafts()
    this.planActive = enabled
    this.drawing.canvas.hidden = true
    useRuntime.setState({ planDimensions: [] })
    this.rig.planLock = enabled
    this.canvas.setAttribute('aria-label', enabled ? '楼层平面视口' : '3D 场景视口')
    if (enabled) {
      this.planSavedView = this.rig.getView()
      this.planFog = this.scene.fog
      this.scene.fog = null
      this.rig.setView(this.planViewForActiveLevel())
      return
    }
    this.scene.fog = this.planFog
    this.env.applyStyle(this.state.settings.visualStyle)
    if (this.planSavedView) {
      this.rig.setView(this.planSavedView)
      this.planSavedView = null
    } else {
      this.rig.setView({
        target: [0, this.activeElevation() + 0.5, 0],
        distance: 32,
        azimuth: 0.4,
        polar: 1.02,
      })
    }
  }

  private planViewForActiveLevel(): ViewState {
    const levelId = this.state.doc.activeLevelId
    const box = new THREE.Box3()
    // Keep the editable building in frame even when a site has long roads and rivers.
    const site = new THREE.Box3()
    for (const view of this.viewMap.values()) {
      if (view.entity.kind === 'opening' || view.entity.kind === 'roof') continue
      if (this.entityLevelId(view.entity) !== levelId) continue
      const isPlan = view.entity.kind === 'wall' || view.entity.kind === 'slab' || view.entity.kind === 'building'
      if (isPlan && (this.state.settings.planSite || !siteEntity(view.entity))) box.expandByObject(view.group)
      else site.expandByObject(view.group)
    }
    if (box.isEmpty()) box.copy(site)
    if (box.isEmpty()) {
      return {
        target: [0, this.activeElevation() + 0.5, 0],
        distance: 32,
        azimuth: 0,
        polar: 0,
      }
    }
    const center = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3())
    return {
      target: [center.x, this.activeElevation() + 0.5, center.z],
      distance: this.rig.planDistance(size.x, size.z),
      azimuth: 0,
      polar: 0,
    }
  }

  private focusBuilding(session: BuildingSession) {
    const level = this.state.doc.levels.find((item) => item.id === this.state.doc.activeLevelId)
    const floorY = level?.elevation ?? session.baseElevation
    if (session.mode === 'interior') {
      const tx = session.center[0] - session.width * 0.22
      const tz = session.center[1] - session.depth * 0.28
      const camX = session.center[0] - session.width * 0.4
      const camZ = session.center[1] + session.depth * 0.34
      const dx = camX - tx
      const dz = camZ - tz
      const horizontal = Math.hypot(dx, dz)
      const vertical = 1.3
      const distance = Math.hypot(horizontal, vertical)
      this.rig.setView({
        target: [tx, floorY + 1.2, tz],
        distance: clamp(distance, 4, 16),
        azimuth: Math.atan2(dx, dz),
        polar: Math.acos(clamp(vertical / Math.max(0.01, distance), -1, 1)),
      })
      return
    }
    this.rig.setView({
      target: [session.center[0], floorY + session.floorHeight * 0.5, session.center[1]],
      distance: Math.max(16, Math.max(session.width, session.depth) * 1.7 + 8),
      azimuth: 0.6,
      polar: 1.0,
    })
  }

  private syncQuality() {
    const requested = this.state.settings.quality
    const effective: Exclude<RenderQuality, 'auto'> =
      requested === 'auto'
        ? this.effectiveQuality
        : requested === 'high' || requested === 'low'
          ? requested
          : 'balanced'
    this.effectiveQuality = effective
    if (this.appliedQuality === effective && this.planActive === this.state.settings.planMode) return
    this.appliedQuality = effective
    const pixelCaps = { high: 2, balanced: 1.5, low: 1.25 }
    const shadowSizes = { high: 2048, balanced: 1024, low: 512 }
    this.pixelCap = this.state.settings.planMode ? 2 : pixelCaps[effective]
    const sun = this.env.sun
    const shadowSize = shadowSizes[effective]
    if (sun.shadow.mapSize.x !== shadowSize) {
      sun.shadow.mapSize.set(shadowSize, shadowSize)
      sun.shadow.map?.dispose()
      sun.shadow.map = null
    }
    this.needsResize = true
    this.markShadowDirty()
  }

  private updateAutoQuality(fps: number, now: number) {
    if (this.planActive || this.state.settings.quality !== 'auto') {
      this.highFpsWindows = 0
      return
    }
    if (now < this.qualityCooldownUntil) return
    if (fps < 36 && this.effectiveQuality !== 'low') {
      this.effectiveQuality = this.effectiveQuality === 'high' ? 'balanced' : 'low'
      this.highFpsWindows = 0
      this.qualityCooldownUntil = now + 5000
      this.appliedQuality = null
      this.syncQuality()
      return
    }
    if (fps < 52 && this.effectiveQuality === 'high') {
      this.effectiveQuality = 'balanced'
      this.highFpsWindows = 0
      this.qualityCooldownUntil = now + 5000
      this.appliedQuality = null
      this.syncQuality()
      return
    }
    if (fps >= 56) this.highFpsWindows++
    else this.highFpsWindows = 0
    if (this.highFpsWindows >= 3 && this.effectiveQuality !== 'high') {
      this.effectiveQuality = this.effectiveQuality === 'low' ? 'balanced' : 'high'
      this.highFpsWindows = 0
      this.qualityCooldownUntil = now + 6000
      this.appliedQuality = null
      this.syncQuality()
    }
  }

  private refreshSelection() {
    if (this.destroyed) return
    this.invalidate()
    if (this.transformControls.dragging) {
      this.updateSelectionBox()
      return
    }
    const groupIds = this.groupSelectionIds()
    if (this.hasGroupSelection() && this.state.tool === 'select') {
      this.clearHandleGroup()
      const bounds = new THREE.Box3()
      for (const id of groupIds) {
        const entity = this.state.doc.entities[id]
        if (!entity) continue
        const box = this.entityBox(entity)
        if (box && !box.isEmpty()) bounds.union(box)
      }
      if (bounds.isEmpty()) {
        this.selectionBox.visible = false
        this.transformControls.detach()
        this.transformControls.getHelper().visible = false
        return
      }
      this.selectionBox.box.copy(bounds).expandByScalar(0.04)
      this.selectionBox.updateMatrixWorld(true)
      this.selectionBox.visible = true
      const center = bounds.getCenter(new THREE.Vector3())
      this.groupPivot.position.copy(center)
      this.groupPivot.rotation.set(0, 0, 0)
      if (this.transformControls.object !== this.groupPivot) this.transformControls.attach(this.groupPivot)
      this.transformControls.setMode(this.transformMode)
      this.transformControls.showX = this.transformMode === 'translate'
      this.transformControls.showY = this.transformMode === 'rotate'
      this.transformControls.showZ = this.transformMode === 'translate'
      this.transformControls.getHelper().visible = true
      this.transformControls.getHelper().updateMatrixWorld(true)
      this.handleGroup.visible = false
      return
    }
    const entity = this.selectedEntity()
    this.clearHandleGroup()
    if (!entity) {
      this.selectionBox.visible = false
      this.transformControls.detach()
      this.transformControls.getHelper().visible = false
      return
    }
    const view =
      entity.kind === 'opening'
        ? this.viewMap.get(entity.wallId)
        : this.viewMap.get(entity.id)
    if (!view || !view.group.visible) {
      this.selectionBox.visible = false
      this.transformControls.detach()
      this.transformControls.getHelper().visible = false
      return
    }
    this.handleGroup.visible = true
    const box = this.entityBox(entity)
    if (!box || box.isEmpty()) {
      this.selectionBox.visible = false
      return
    }
    if (entity.kind === 'path' || (this.planActive && ['wall','opening','object','slab'].includes(entity.kind))) {
      this.selectionBox.visible = false
    } else {
      this.selectionBox.box.copy(box).expandByScalar(0.025)
      this.selectionBox.updateMatrixWorld(true)
      this.selectionBox.visible = true
    }

    if (entity.kind === 'wall') {
      this.addWallHandles(entity)
    } else if (entity.kind === 'path') {
      this.addPathHandles(entity)
    }

    const transformable =
      entity.kind === 'object' ||
      entity.kind === 'slab' ||
      entity.kind === 'roof' ||
      entity.kind === 'building'
    if (transformable && this.state.tool === 'select') {
      if (this.transformControls.object !== view.group) this.transformControls.attach(view.group)
      this.transformControls.setMode(this.transformMode)
      this.transformControls.showY = this.transformMode === 'rotate' || (entity.kind === 'object' && !this.planActive)
      this.transformControls.getHelper().visible = true
      this.transformControls.getHelper().updateMatrixWorld(true)
    } else {
      this.transformControls.detach()
      this.transformControls.getHelper().visible = false
    }
  }

  private updateSelectionBox() {
    const groupIds = this.groupSelectionIds()
    if (this.hasGroupSelection()) {
      const bounds = new THREE.Box3()
      for (const id of groupIds) {
        const entity = this.state.doc.entities[id]
        if (!entity) continue
        const box = this.entityBox(entity)
        if (box && !box.isEmpty()) bounds.union(box)
      }
      if (bounds.isEmpty()) {
        this.selectionBox.visible = false
        return
      }
      this.selectionBox.box.copy(bounds).expandByScalar(0.04)
      this.selectionBox.updateMatrixWorld(true)
      this.selectionBox.visible = true
      return
    }
    const entity = this.selectedEntity()
    if (!entity || (this.planActive && (entity.kind === 'object' || entity.kind === 'slab'))) return
    const view = this.viewMap.get(entity.id)
    if (!view) return
    const box = this.entityBox(entity)
    if (!box || box.isEmpty()) {
      this.selectionBox.visible = false
      return
    }
    this.selectionBox.box.copy(box).expandByScalar(0.025)
    this.selectionBox.updateMatrixWorld(true)
    this.selectionBox.visible = true
  }

  private clearHandleGroup() {
    this.handleGroup.traverse((child) => {
      if ((child instanceof THREE.Mesh || child instanceof THREE.Line) && child.userData.ownGeometry) {
        child.geometry.dispose()
      }
    })
    this.handleGroup.clear()
  }

  private handleScale(): number {
    return this.planActive ? 6 * this.rig.metresPerPixel : clamp(this.rig.distance * 0.0085, 0.015, 0.32)
  }

  private addHandle(position: THREE.Vector3, data: Record<string, unknown>) {
    const mesh = new THREE.Mesh(SHARED_HANDLE_GEOMETRY, HANDLE_MATERIAL)
    mesh.position.copy(position)
    mesh.scale.setScalar(this.handleScale())
    mesh.renderOrder = 30
    mesh.userData = { ...data }
    this.handleGroup.add(mesh)
  }

  private addWallHandles(wall: WallEntity) {
    const elevation = this.levelElevation(wall.levelId)
    this.addHandle(new THREE.Vector3(wall.a[0], elevation + 0.16, wall.a[1]), {
      handle: 'wall-endpoint',
      entityId: wall.id,
      end: 'a',
    })
    this.addHandle(new THREE.Vector3(wall.b[0], elevation + 0.16, wall.b[1]), {
      handle: 'wall-endpoint',
      entityId: wall.id,
      end: 'b',
    })
  }

  private addPathHandles(path: PathEntity) {
    const elevation = this.levelElevation(path.levelId)
    const linePoints = path.points.map((point) => new THREE.Vector3(point[0], elevation + 0.1, point[1]))
    for (let i = 0; i < linePoints.length; i++) {
      this.addHandle(linePoints[i].clone().setY(elevation + 0.16), {
        handle: 'path-point',
        entityId: path.id,
        index: i,
      })
    }
    const geometry = new THREE.BufferGeometry().setFromPoints(linePoints)
    const line = new THREE.Line(geometry, HANDLE_LINE_MATERIAL)
    line.computeLineDistances()
    line.userData.ownGeometry = true
    line.renderOrder = 28
    this.handleGroup.add(line)
  }

  private selectedEntity(): Entity | null {
    const id = this.state.selectedId
    if (!id) return null
    return this.state.doc.entities[id] ?? null
  }

  private groupSelectionIds() {
    return groupSelectionIds(this.state.selectedIds, this.state.doc.entities)
  }

  private hasGroupSelection() {
    return this.state.selectedIds.length > 1 && this.groupSelectionIds().length > 0
  }

  private refreshDraftMarkers() {
    this.clearDraftGroup()
    const elevation = this.activeElevation()
    const scale = this.planActive ? 4 * this.rig.metresPerPixel : clamp(this.rig.distance * 0.007, 0.015, 0.26)
    if (this.wallDraft) {
      for (const point of this.wallDraft.points) {
        const marker = new THREE.Mesh(SHARED_HANDLE_GEOMETRY, DRAFT_MATERIAL)
        marker.position.set(point[0], elevation + 0.14, point[1])
        marker.scale.setScalar(scale)
        marker.renderOrder = 29
        this.draftGroup.add(marker)
      }
    }
    if (this.pathDraft) {
      const points = this.pathDraft.map((point) => new THREE.Vector3(point[0], elevation + 0.12, point[1]))
      for (const point of points) {
        const marker = new THREE.Mesh(SHARED_HANDLE_GEOMETRY, DRAFT_MATERIAL)
        marker.position.copy(point)
        marker.scale.setScalar(scale)
        marker.renderOrder = 29
        this.draftGroup.add(marker)
      }
      if (points.length > 1) {
        const geometry = new THREE.BufferGeometry().setFromPoints(points)
        const line = new THREE.Line(geometry, HANDLE_LINE_MATERIAL)
        line.userData.ownGeometry = true
        line.renderOrder = 28
        this.draftGroup.add(line)
      }
    }
  }

  private showSnapMarker(point: Vec2, valid: boolean) {
    const elevation = this.activeElevation()
    this.snapMarker.position.set(point[0], elevation + 0.02, point[1])
    this.snapMarker.scale.setScalar(this.planActive ? this.rig.metresPerPixel * 50 : clamp(this.rig.distance * 0.055, 0.08, 2.4))
    SNAP_MATERIAL.color.set(valid ? '#ffffff' : '#ff5a56')
    this.snapMarker.visible = true
  }

  private hideSnapMarker() {
    this.snapMarker.visible = false
  }

  private clearGhost() {
    if (this.ghostGroup.children.length > 0) {
      if (this.ghostOwnGeometry) {
        this.ghostGroup.traverse((child) => {
          if (child instanceof THREE.Mesh || child instanceof THREE.Line) child.geometry.dispose()
        })
      }
      this.ghostGroup.clear()
    }
    this.ghostKey = ''
    this.ghostOwnGeometry = false
    this.previewRoads.length = 0
  }

  private setGhostRaw(group: THREE.Group, key: string, ownGeometry: boolean) {
    if (this.ghostKey === key) {
      if (ownGeometry) {
        group.traverse((child) => {
          if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments || child instanceof THREE.Line) {
            child.geometry.dispose()
          }
        })
      }
      return
    }
    this.clearGhost()
    this.ghostGroup.add(group)
    this.ghostKey = key
    this.ghostOwnGeometry = ownGeometry
  }

  private clearDraftGroup() {
    this.draftGroup.traverse((child) => {
      if ((child instanceof THREE.Mesh || child instanceof THREE.Line) && child.userData.ownGeometry) {
        child.geometry.dispose()
      }
    })
    this.draftGroup.clear()
  }

  private markShadowDirty() {
    this.shadowDirty = true
  }

  private publishHint() {
    if (this.state.tool !== 'select') this.invalidate()
    useRuntime.getState().setHint(this.baseHint, this.snapLabel, this.invalidReason)
  }

  private setHover(nullOrBox: THREE.Box3 | null, color = '#bdbdbd') {
    if (!nullOrBox || nullOrBox.isEmpty()) {
      this.clearHover()
      return
    }
    nullOrBox = nullOrBox.clone().expandByScalar(0.025)
    if (!this.hoverBox.visible || !this.hoverBox.box.equals(nullOrBox)) this.invalidate()
    this.hoverBox.box.copy(nullOrBox)
    ;(this.hoverBox.material as THREE.LineBasicMaterial).color.set(color)
    this.hoverBox.updateMatrixWorld(true)
    this.hoverBox.visible = true
  }

  private applyCursor() {
    const tool = this.state.tool
    this.canvas.style.cursor =
      tool === 'select'
        ? 'default'
        : tool === 'erase'
          ? 'pointer'
          : tool === 'object' || tool === 'building'
            ? 'copy'
            : 'crosshair'
  }

  private updateBaseHint() {
    const s = this.state
    const selected = this.selectedEntity()
    switch (s.tool) {
      case 'select':
        this.baseHint = s.selectedIds.length > 1
          ? `已选中 ${s.selectedIds.length} 项 · 拖动控制器整体移动/旋转 · 拖拽框选添加 · Ctrl+左键切换选择 · Delete 批量删除`
          : !selected
          ? s.settings.planMode
            ? '拖拽框选 · 左→右完全包含，右→左交叉选择 · Ctrl拖拽加选 · 中键平移 · 滚轮缩放'
            : '拖拽框选 · 左→右完全包含，右→左交叉选择 · Ctrl拖拽加选 · Alt+左键平移 · Alt+右键旋转 · WASD 移动 · 滚轮缩放'
          : selected.kind === 'wall'
            ? '拖动端点调整墙体 · 单击平面标注修改长度 · 双击聚焦'
            : selected.kind === 'path'
              ? '拖动控制点重塑曲线 · Delete 删除 · 双击聚焦'
              : selected.kind === 'opening'
                ? '单击平面标注调整洞口宽度或边距 · Delete 删除'
                : s.settings.planMode && s.settings.showDimensions && (selected.kind === 'slab' || selected.kind === 'object')
                  ? '单击白色标注修改局部宽度或进深 · R 旋转 · F 聚焦'
                  : '拖动坐标轴移动 · R 旋转 · F 聚焦 · Delete 删除'
        break
      case 'erase':
        this.baseHint = '点击构件将其删除 · 删除墙体时门窗会一并移除'
        break
      case 'measure':
        this.baseHint = (this.measurement || this.spatialMeasure) && !this.measured ? '单击确定终点 · 右键取消' : '单击开始测量 · 右键清除'
        break
      case 'plan':
        this.baseHint = s.toolOptions.plan.fixedSize ? '单击定位房间左上角 · Esc 退出平面模式' : this.planDrag
          ? '拖动确定房间大小 · 松开自动生成墙体/楼板/门窗 · Esc 取消'
          : '按住左键拖出房间范围 · 自动生成墙体、楼板、门窗与可选屋顶'
        break
      case 'wall':
        this.baseHint = this.wallDraft
          ? '输入墙长或长度<角度，按 Enter 确定 · Shift 取消吸附 · 右键结束'
          : '点击地面确定墙体起点 · 靠近已有墙端点会自动吸附'
        break
      case 'slab':
        this.baseHint = '按住左键拖出楼板范围 · 松开完成 · 尺寸可在属性面板调整'
        break
      case 'door':
        this.baseHint = '将鼠标移到墙体上，点击放置门 · 自动避让已有门窗'
        break
      case 'window':
        this.baseHint = '将鼠标移到墙体上，点击放置窗 · 自动避让已有门窗'
        break
      case 'roof':
        this.baseHint = '点击由墙体围合的房间自动生成屋顶 · 屋顶可按房间外接矩形自动适配'
        break
      case 'path':
        this.baseHint = this.pathDraft
          ? '点击添加曲线控制点 · 点击起点闭合 · 右键 / Enter 完成'
          : `${pathTypeName(s.toolOptions.path.type)}：点击地面开始绘制，路径会自动平滑成曲线`
        break
      case 'object': {
        const model = getModel(s.activeModelId)
        this.baseHint = model?.stairs && s.settings.planMode
          ? `放置「${model.name}」时靠近下层楼梯轮廓可吸附位置和层高 · 方向继承下层，R 旋转 15° · Shift 关闭吸附`
          : model
            ? `左键放置「${model.name}」 · R 旋转 · Shift 暂时关闭吸附 · Esc 退出`
            : '从左侧组件库选择要放置的构件'
        break
      }
      case 'building': {
        const draft = s.buildingDraft
        const template = draft ? getBuildingTemplate(draft.templateId) : null
        this.baseHint = template
          ? `左键放置「${template.name}」 · R 旋转 · 松开可连续放置 · Esc 退出`
          : '从左侧建筑面板选择模板'
        break
      }
    }
    this.applyCursor()
  }

  private needsResize = true
  private pixelCap = 1.15

  private resize() {
    const width = this.container.clientWidth
    const height = this.container.clientHeight
    if (width === 0 || height === 0) return
    this.needsResize = false
    // Keep a stable drawing buffer across pointer down/up. Allow some
    // supersampling even at 1x DPI, within an explicit fill-rate budget.
    const fine = this.effectiveQuality === 'high' || this.planActive
    const budget = fine ? 3200000 : this.effectiveQuality === 'low' ? 1400000 : 2200000
    const supersample = Math.min(fine ? 1.6 : 1.25, Math.sqrt(budget/(width*height)))
    const ratio = Math.min(Math.max(window.devicePixelRatio || 1,supersample), this.pixelCap)
    const size = this.renderer.getSize(new THREE.Vector2())
    if (width !== size.x || height !== size.y || this.renderer.getPixelRatio() !== ratio) {
      this.renderer.setDrawingBufferSize(width, height, ratio)
    }
    if (width !== size.x || height !== size.y || this.camera.aspect !== width / height) {
      this.camera.aspect = width / height
      this.camera.updateProjectionMatrix()
      this.rig.resize()
    }
  }

  private readonly linework = new Linework()
  private readonly objectInstances = new ObjectInstances()

  private readonly proxies: ShellView[] = []
  private readonly batches = new Set<ShellView['batch']>()
  private readonly frustum = new THREE.Frustum()
  private readonly viewProjection = new THREE.Matrix4()
  private showDistantBuildings() {
    const camera = this.rig.activeCamera
    this.frustum.setFromProjectionMatrix(this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    const scale = this.canvas.clientHeight * 0.5 / Math.tan(this.camera.fov * Math.PI / 360)
    for (const {entity,group,shell,bounds} of this.viewMap.values()) {
      if (!shell || !group.visible || entity.kind !== 'building' || this.state.selectedIds.includes(entity.id)) continue
      const distance = this.rig.parallel ? this.rig.distance : this.camera.position.distanceTo(group.position)
      const extent = Math.max(entity.width,entity.depth,entity.floors*entity.floorHeight)
      if (extent * scale > distance * 160) continue
      if (!bounds || this.frustum.intersectsBox(bounds) || this.renderer.shadowMap.needsUpdate) {
        if (!shell.batch.append(group)) continue
        this.batches.add(shell.batch)
      }
      group.visible = false
      this.proxies.push(shell)
    }
    for (const batch of this.batches) batch.upload()
  }

  private renderViewport(visualStyle = this.state.settings.visualStyle, capture = false) {
    const { lineWeight } = this.state.settings
    const fine = capture || this.refined || this.state.settings.quality === 'high'
    const weight = Math.min(2, lineWeight * Math.sqrt(this.renderer.getPixelRatio()))
    const camera = this.rig.activeCamera
    const previousPlanes = this.renderer.clippingPlanes
    const fog = this.scene.fog
    const scale = usesDepthPass(visualStyle) && !this.rig.planLock ? Math.max(1,this.rig.distance/75) : 1
    const originalFog = fog instanceof THREE.Fog ? [fog.near,fog.far] : null
    const replaced = !capture && this.ghostGroup.visible ? this.previewRoads.filter(g=>g.visible) : []
    try {
      for (const group of replaced) group.visible = false
      if (fog instanceof THREE.Fog) {
        fog.near *= scale
        fog.far *= scale
      }
      if (this.cutting) this.renderer.clippingPlanes = this.section.planes
      if (!capture && !this.planActive && !this.cutting && this.state.settings.quality !== 'high' &&
        performance.now() - this.lastMotion < 420) this.showDistantBuildings()
      if(!capture && !this.planActive && !this.cutting) {
        this.frustum.setFromProjectionMatrix(this.viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
        for(const {entity,group,bounds} of this.viewMap.values()) {
          if(entity.kind!=='object' || !getModel(entity.modelId) || this.state.selectedIds.includes(entity.id) || !group.visible) continue
          if(bounds && !this.frustum.intersectsBox(bounds) && !this.renderer.shadowMap.needsUpdate) continue
          this.objectInstances.collect(group)
        }
        this.objectInstances.prepare(this.world)
      }
      this.linework.render(this.renderer, this.scene, camera, this.rig.planLock ? 'plan' : visualStyle, weight, fine, scale)
    } finally {
      this.objectInstances.restore()
      for (const group of replaced) group.visible = true
      for (const {group} of this.proxies) group.visible = true
      for (const batch of this.batches) batch.hide()
      this.batches.clear()
      if (fog instanceof THREE.Fog && originalFog) [fog.near,fog.far] = originalFog
      this.proxies.length = 0
      this.renderer.clippingPlanes = previousPlanes
    }
    if (!this.guides.children.some(child => child.visible && (!(child instanceof THREE.Group) || child.children.length))) return
    const clear = this.renderer.autoClear, reset = this.renderer.info.autoReset
    try {
      this.renderer.autoClear = false
      this.renderer.info.autoReset = false
      this.renderer.render(this.guides, camera)
    } finally {
      this.renderer.autoClear = clear
      this.renderer.info.autoReset = reset
    }
  }

  private animate = () => {
    if (this.destroyed) return
    this.animationFrame = window.requestAnimationFrame(this.animate)
    const now = performance.now()
    const rawDt = (now - this.lastFrameTime) / 1000
    const dt = Math.min(rawDt, 0.1)
    this.lastFrameTime = now
    const elapsed = now / 1000
    this.rig.update(dt)
    this.syncProjection()
    if (this.lastAzimuth !== this.rig.azimuth) {
      this.lastAzimuth = this.rig.azimuth
      this.container.style.setProperty('--north', this.rig.azimuth + 'rad')
    }
    // Refine lighting and restore full geometry after motion, keeping AA stable.
    const { quality, visualStyle } = this.state.settings
    const automatic = quality === 'auto' && (this.planActive || usesDepthPass(visualStyle))
    const cameraMoved = this.rig.revision !== this.renderedCamera
    if (cameraMoved || this.transformControls.dragging || this.handleDrag || (this.redraw && this.state.tool !== 'select')) {
      this.lastMotion = now
    }
    const refine = automatic && now - this.lastMotion >= 420
    if (refine !== this.refined) {
      this.refined = refine
      this.redraw = true
      if (refine) this.shadowDirty = true
    }
    if (refine && !this.redraw && !this.shadowDirty && !this.needsResize) return
    this.updateInteriorCutaway()
    if (refine || now - this.lastLodAt > 250) {
      this.lastLodAt = now
      this.updateObjectLod()
    }
    if (this.rig.target.distanceToSquared(this.shadowTarget) > (cameraMoved ? 36 : 2.25)) {
      this.shadowTarget.copy(this.rig.target)
      this.env.update(this.rig.target)
      this.shadowDirty = true
    }
    // Project loading and background-tab pauses are not navigation samples.
    if (!refine && rawDt < 0.25) {
      this.fpsFrames++
      this.fpsElapsed += rawDt
    }
    if (this.fpsElapsed >= 0.5 || refine) {
      const info = this.renderer.info.render
      const fps = this.fpsElapsed > 0 ? Math.round(this.fpsFrames / this.fpsElapsed) : useRuntime.getState().perf.fps
      if (!refine) this.updateAutoQuality(fps, now)
      useRuntime.getState().setPerf({
        gpu: this.gpu,
        fps,
        drawCalls: info.calls,
        triangles: info.triangles,
        objects: this.state.doc.entityOrder.length,
        quality: refine ? 'high' : this.effectiveQuality,
      })
      this.fpsFrames = 0
      this.fpsElapsed = 0
    }
    // Changing the drawing buffer clears it. Resize only immediately before rendering.
    if (this.needsResize) this.resize()
    tickWater(elapsed)
    if (this.shadowDirty && (!(this.transformControls.dragging || this.handleDrag) || now-this.lastShadowTime > 140)) {
      this.lastShadowTime = now
      this.renderer.shadowMap.needsUpdate = true
      this.shadowDirty = false
    }
    this.handleGroup.children.forEach((child) => {
      if (child instanceof THREE.Mesh && child.userData.handle) child.scale.setScalar(this.handleScale())
    })
    if (this.snapMarker.visible && this.state.tool === 'measure' && !this.planActive) {
      this.snapMarker.quaternion.copy(this.camera.quaternion)
      this.snapMarker.rotateX(Math.PI / 2)
      const depth = this.rig.parallel ? this.rig.distance : -this.snapMarker.position.clone().applyMatrix4(this.camera.matrixWorldInverse).z
      this.snapMarker.scale.setScalar(42 * this.rig.metresPerPixel * Math.max(0, depth) / this.rig.distance)
    }
    this.renderViewport()
    this.renderedCamera = this.rig.revision
    this.redraw = false
    if (this.planActive) this.drawPlan()
    else if (this.spatialMeasure) this.drawing.drawSpatial(this.rig, this.spatialMeasure, this.state.settings.lengthUnit)
    else this.drawing.canvas.hidden = true
  }

  private drawPlan(clean = false) {
    const pos = this.snapMarker.position
    const planDimensions = this.drawing.draw(this.state, this.rig, {
      clean,
      start: !clean && this.hasPointer ? this.wallDraft?.points.at(-1) : undefined,
      end: this.wallTarget ?? undefined,
      rectangle: clean ? null : this.slabDrag ?? this.planDrag ?? this.fixedRoom,
      measurement: clean ? null : this.measurement,
      opening: clean ? null : this.openingPreview,
      stairReference: !clean ? (() => {
        const selected = this.selectedEntity()
        const preview = this.objectPreview
        const selectedStair = selected?.kind === 'object' && getModel(selected.modelId)?.stairs ? selected : null
        const modelId = preview?.modelId ?? (this.state.tool === 'object' ? this.state.activeModelId : selectedStair?.modelId)
        const levelId = preview ? this.state.doc.activeLevelId : selectedStair?.levelId
        const point: Vec2 | null = preview ? [preview.x, preview.z]
          : selectedStair ? [this.transformControls.object?.position.x ?? selectedStair.x,
            this.transformControls.object?.position.z ?? selectedStair.z]
            : this.hasPointer ? [pos.x, pos.z] : null
        if (!modelId || !levelId || !point || !getModel(modelId)?.stairs) return undefined
        const reference = stairFloorReference(this.state.doc, modelId, levelId, point)
        if (!reference) return undefined
        const snapped = preview?.stairSnap?.reference.id === reference.entity.id
        return { entity: reference.entity, referenceDirection: reference.upDirection,
          upDirection: snapped ? preview!.stairSnap!.upDirection : undefined, snapped, disabled: this.shiftDown }
      })() : undefined,
      snap: !clean && this.snapMarker.visible ? [pos.x, pos.z] : undefined,
      invalid: Boolean(this.invalidReason),
    })
    if (planDimensions && (planDimensions.length || useRuntime.getState().planDimensions.length)) {
      useRuntime.setState({ planDimensions })
    }
  }

  private updateInteriorCutaway() {
    const session = this.state.buildingSession
    if (!session || session.mode !== 'interior' || this.rig.planLock || this.cutting) return
    const active = this.state.doc.activeLevelId
    const cx = session.center[0]
    const cz = session.center[1]
    const dx = this.rig.activeCamera.position.x - cx
    const dz = this.rig.activeCamera.position.z - cz
    for (const view of this.viewMap.values()) {
      if (view.entity.kind !== 'wall' || !session.shellWallIds.includes(view.entity.id)) continue
      if (view.entity.levelId !== active) {
        view.group.visible = false
        continue
      }
      const wall = view.entity
      const mx = (wall.a[0] + wall.b[0]) / 2 - cx
      const mz = (wall.a[1] + wall.b[1]) / 2 - cz
      view.group.visible = mx * dx + mz * dz < 0.1
    }
  }

  focusEntityIds(ids: string[]) {
    const box = new THREE.Box3()
    let found = false
    for (const id of ids) {
      const entity = this.state.doc.entities[id]
      if (!entity || !this.isEntityVisible(entity)) continue
      const bounds = this.entityBox(entity)
      if (!bounds) continue
      box.union(bounds)
      found = true
    }
    if (found && !box.isEmpty()) this.rig.focusBox(box)
  }

  getProjectView(): ViewState {
    // Section planes are transient. Reopen at the last uncut camera so a roof
    // cannot obscure what the user was inspecting when they saved the file.
    return (this.state.settings.sectionHeight !== null ? this.sectionView : undefined) ?? this.planSavedView ?? this.rig.getView()
  }

  getView(): ViewState {
    return this.rig.getView()
  }

  private syncProjection() {
    // The plan camera and model camera have different picking and gizmo matrices.
    if (this.transformControls.camera !== this.rig.activeCamera) this.transformControls.camera = this.rig.activeCamera
    const projection = this.rig.projection
    if (useRuntime.getState().projection !== projection) {
      useRuntime.setState({ projection })
      this.applyVisibility()
      this.refreshSelection()
      this.markShadowDirty()
    }
  }

  setProjection(projection: Projection) {
    if (this.planActive) return
    const view = this.rig.getView()
    if (this.state.tool !== 'measure') this.cancelDrafts()
    this.clearHover()
    if (projection === 'perspective' || projection === 'parallel') {
      if (this.rig.projection in ELEVATIONS) {
        view.azimuth += Math.PI / 4
        view.polar = Math.acos(1 / Math.sqrt(3))
      }
      this.setView({ ...view, parallel: projection === 'parallel' })
      return
    }
    const box = new THREE.Box3()
    for (const {entity, group} of this.viewMap.values()) {
      if (entity.kind !== 'wall' && entity.kind !== 'roof' && entity.kind !== 'slab' && entity.kind !== 'building') continue
      if (this.isEntityVisible(entity)) box.expandByObject(group)
    }
    if (!box.isEmpty()) {
      const size = box.getSize(new THREE.Vector3())
      const width = projection === 'south' || projection === 'north' ? size.x : size.z
      const span = Math.max(width / this.camera.aspect, size.y, 0.5)
      view.target = box.getCenter(new THREE.Vector3()).toArray()
      view.distance = span * 0.565 / Math.tan(this.camera.fov * Math.PI / 360)
    }
    this.setView({ ...view, parallel: true, azimuth: ELEVATIONS[projection], polar: Math.PI / 2 })
  }

  setView(view: ViewState) {
    this.rig.setView(view)
    this.syncProjection()
    this.markShadowDirty()
    this.env.update(this.rig.target)
    this.shadowTarget.copy(this.rig.target)
  }

  private previousDetailView?: ViewState

  interiorView(id: string): ViewState | undefined {
    const item = this.state.doc.entities[id]
    if (this.planActive || item?.kind !== 'object' || item.levelId !== this.state.doc.activeLevelId) return
    const view = interiorViews.find(p => p.model === item.modelId)
    if (!view) return
    const {x, z, rot} = item
    const c = Math.cos(rot), s = Math.sin(rot)
    const [sx, sy, sz] = objectScale(item)
    const [dx,dy,dz] = view.target
    return {
      target: [x + c*dx*sx + s*dz*sz, this.activeElevation() + (item.offsetY ?? 0) + dy*sy, z - s*dx*sx + c*dz*sz],
      distance: view.distance * Math.min(1.446, Math.max(1, 1.61 / this.camera.aspect)) * Math.max(sx, sy, sz),
      azimuth: rot + view.azimuth, polar: view.polar,
    }
  }

  showInterior(id: string) {
    const view = this.interiorView(id)
    if (!view) return
    const current = useRuntime.getState().interiorId
    if (!current || !this.state.doc.entities[current] || !this.previousDetailView) this.previousDetailView = this.getView()
    useRuntime.setState({interiorId:id})
    this.setView(view)
  }

  restoreOverview() {
    if (this.previousDetailView) this.setView(this.previousDetailView)
    this.previousDetailView = undefined
    useRuntime.setState({interiorId:undefined})
  }

  focusSelection() {
    if (this.state.selectedIds.length > 1) return this.focusEntityIds(this.state.selectedIds)
    const entity = this.selectedEntity()
    if (!entity) return
    const box = this.entityBox(entity)
    if (box && !box.isEmpty()) this.rig.focusBox(box)
  }

  topView() {
    if (this.planActive) {
      this.rig.setView(this.planViewForActiveLevel())
      return
    }
    this.setView({ ...this.getView(), parallel: true, azimuth: 0, polar: 0 })
  }

  toggleSection() {
    if (this.planActive) return
    this.cancelDrafts()
    this.clearHover()
    if (this.cutting) {
      useEditor.getState().patchSettings({sectionHeight:null})
      return
    }
    this.sectionView = this.getView()
    this.sectionLevel = this.state.doc.activeLevelId
    const selected = this.selectedEntity()
    if (selected && (selected.kind === 'roof' || siteEntity(selected) || (selected.kind === 'object' && (selected.offsetY ?? 0) >= 1.2) ||
        this.entityLevelId(selected) !== this.state.doc.activeLevelId)) {
      useEditor.getState().select(null)
    }
    useEditor.getState().setTool('select')
    useEditor.getState().patchSettings({sectionHeight:1.2})
    this.isometricView()
  }

  isometricView() {
    if (this.planActive) return
    const box = new THREE.Box3()
    for (const {entity, group} of this.viewMap.values()) {
      if (entity.kind === 'opening' || siteEntity(entity) || !this.isEntityVisible(entity)) continue
      box.expandByObject(group)
    }
    const view = this.getView()
    if (this.cutting && !box.isEmpty()) box.max.y = Math.max(box.min.y,Math.min(box.max.y,this.section.plane.constant))
    if (!box.isEmpty()) {
      view.target = box.getCenter(new THREE.Vector3()).toArray()
      const size = box.getSize(new THREE.Vector3())
      const spanX = (size.x + size.z) / Math.SQRT2
      const spanY = (size.x + size.z + 2 * size.y) / Math.sqrt(6)
      view.distance = Math.max(spanX / this.camera.aspect, spanY) * 0.55 / Math.tan(this.camera.fov * Math.PI / 360)
    }
    this.setView({ ...view, parallel: true, azimuth: Math.PI / 4, polar: Math.acos(1/Math.sqrt(3)) })
  }

  focusAll() {
    if (this.viewMap.size === 0) {
      this.rig.target.set(0, 0.5, 0)
      this.rig.distance = 30
      this.rig.apply()
      return
    }
    const box = new THREE.Box3()
    for (const view of this.viewMap.values()) {
      if (view.group.visible) box.expandByObject(view.group)
    }
    if (!box.isEmpty()) this.rig.focusBox(box)
  }

  getEntityBounds(id: string): SceneBounds | null {
    const entity = this.state.doc.entities[id]
    const box = entity && this.entityBox(entity)
    if (!box) return null
    if (box.isEmpty()) return null
    return boundsPayload(box)
  }

  getSceneBounds(visibleOnly = true): SceneBounds | null {
    const box = new THREE.Box3()
    for (const view of this.viewMap.values()) {
      if (visibleOnly && !view.group.visible) continue
      box.expandByObject(view.group)
    }
    if (box.isEmpty()) return null
    return boundsPayload(box)
  }

  getRenderAspect() {
    if (this.needsResize) this.resize()
    const projection = this.rig.activeCamera.projectionMatrix.elements
    return projection[5] / projection[0]
  }

  prepareRender(options: RenderOptions, target = this.rig.target) {
    if (this.planActive || this.cutting) throw new Error('请返回未剖切的三维视图再渲染。')
    if (this.needsResize) this.resize()
    this.updateInteriorCutaway()
    // Include distant objects culled only to maintain interactive frame rate.
    const groups = [...this.viewMap.values()]
      .filter(({group,entity}) => this.isEntityVisible(entity) && (group.visible || this.lodHidden.has(entity.id)))
      .map(view => view.group)
    return cyclesPacket(this.rig.activeCamera,groups,this.env.ground.visible,options,target)
  }

  getCameraPosition(): [number, number, number] {
    return this.rig.activeCamera.position.toArray()
  }

  // All camera overrides are synchronous. Restore the live rig before waiting
  // for a renderer, so orbiting or editing during a long render stays safe.
  prepareRenderAt(options: RenderOptions, pose: SceneCaptureOptions) {
    return this.withCaptureView(pose, (eye,target) => ({
      eye, target, packet:this.prepareRender(options,new THREE.Vector3(...target)),
    }))
  }

  capture(options: SceneCaptureOptions = {}): SceneCaptureResult {
    return this.withCaptureView(options, (eye,target,planCapture) => {
      this.renderer.shadowMap.needsUpdate = true
      this.renderViewport(options.visualStyle, true)
      const measure = !options.clean && !options.view && !options.eye && this.spatialMeasure
      if (planCapture || measure) {
        if (planCapture) this.drawPlan(options.clean)
        else if (measure) this.drawing.drawSpatial(this.rig, measure, this.state.settings.lengthUnit)
        const composite = document.createElement('canvas')
        composite.width = this.drawing.canvas.width
        composite.height = this.drawing.canvas.height
        const ctx = composite.getContext('2d')!
        ctx.drawImage(this.canvas, 0, 0, composite.width, composite.height)
        ctx.drawImage(this.drawing.canvas, 0, 0)
        return { ...readCanvas(composite, options), eye, target }
      }
      return { ...readCanvas(this.canvas, options), eye, target }
    })
  }

  private withCaptureView<T>(options:SceneCaptureOptions, read:(eye:[number,number,number], target:[number,number,number], plan:boolean)=>T):T {
    if (this.needsResize) this.resize()
    const originalView = this.rig.getView()
    const originalTarget = this.rig.target.clone()
    const originalPosition = this.camera.position.clone()
    const originalQuaternion = this.camera.quaternion.clone()
    const originalFov = this.camera.fov
    const originalNear = this.camera.near
    const decorations = [
      this.env.grid,
      this.selectionBox,
      this.hoverBox,
      this.snapMarker,
      this.ghostGroup,
      this.handleGroup,
      this.draftGroup,
      this.transformControls.getHelper(),
    ]
    const visibility = decorations.map((object) => object.visible)
    const planCapture = this.planActive && !options.view && !options.eye
    const refreshVisibility = options.view || options.eye || this.lodHidden.size > 0
    const previousGround = this.env.ground.material
    const style = options.visualStyle
    const override = style && !planCapture && style !== this.state.settings.visualStyle
    try {
      if (override) this.env.applyStyle(style)
      if (!planCapture) this.rig.planLock = false
      if (options.view) {
        this.rig.setView(options.view)
        this.env.update(this.rig.target)
        this.shadowTarget.copy(this.rig.target)
      } else if (options.eye) {
        this.rig.parallel = false
        this.camera.position.set(options.eye[0], options.eye[1], options.eye[2])
        const target = options.target
          ? new THREE.Vector3(options.target[0], options.target[1], options.target[2])
          : originalTarget.clone()
        this.camera.near = clamp(this.camera.position.distanceTo(target) * 0.012, 0.003, 0.45)
        this.camera.updateProjectionMatrix()
        this.camera.lookAt(target)
        this.camera.updateMatrixWorld()
        this.env.update(target)
        this.shadowTarget.copy(target)
      }
      if (!planCapture && typeof options.fov === 'number' && Number.isFinite(options.fov)) {
        this.camera.fov = clamp(options.fov, 24, 90)
        this.camera.updateProjectionMatrix()
        if (this.rig.parallel) this.rig.apply()
      }
      if (refreshVisibility) this.applyVisibility(false,true)
      if (override) this.env.ground.material = style === 'graphite' ? this.shadowGround : this.env.groundMaterial
      this.updateInteriorCutaway()
      if (options.clean) {
        for (const object of decorations) object.visible = false
      }
      const target = options.eye && !options.view && options.target ? options.target : this.rig.getView().target
      return read(this.getCameraPosition(), target, planCapture)
    } finally {
      if (override) {
        this.env.applyStyle(this.state.settings.visualStyle)
        this.env.ground.material = previousGround
      }
      for (let index = 0; index < decorations.length; index++) {
        decorations[index].visible = visibility[index]
      }
      this.rig.planLock = this.planActive
      this.camera.fov = originalFov
      this.camera.near = originalNear
      this.rig.setView(originalView)
      this.camera.position.copy(originalPosition)
      this.camera.quaternion.copy(originalQuaternion)
      this.camera.updateProjectionMatrix()
      this.camera.updateMatrixWorld()
      this.env.update(originalTarget)
      this.shadowTarget.copy(originalTarget)
      this.shadowDirty = true
      // A temporary capture must be followed by a redraw of the live view,
      // without mistaking the restored camera for an interactive orbit.
      this.invalidate()
      this.renderedCamera = this.rig.revision
      if (refreshVisibility) this.applyVisibility(false)
      this.updateInteriorCutaway()
    }
  }

  dispose() {
    this.destroyed = true
    window.cancelAnimationFrame(this.animationFrame)
    this.unsubscribe()
    this.resizeObserver.disconnect()
    this.rig.dispose()
    this.transformControls.dispose()
    this.clearGhost()
    for (const id of [...this.viewMap.keys()]) this.removeView(id)
    this.cancelTransformCommit()
    window.cancelAnimationFrame(this.pointerMoveFrame)
    this.selectionBox.dispose()
    this.hoverBox.dispose()
    this.snapMarker.children.forEach(child => { if (child instanceof THREE.Mesh) child.geometry.dispose() })
    this.section.dispose()
    this.shadowGround.dispose()
    this.planFloor.dispose()
    this.planGround.dispose()
    this.clearDraftGroup()
    this.clearHandleGroup()
    this.buildings.dispose()
    this.objectInstances.dispose()
    this.linework.dispose()
    this.renderer.dispose()
    useRuntime.setState({ planDimensions: [], interiorId:undefined, transformAxis:undefined })
    this.drawing.canvas.remove()
    this.selectionMarquee.remove()
    this.canvas.remove()
    window.removeEventListener('keydown', this.onKeyDown)
    this.canvas.removeEventListener('webglcontextrestored', this.invalidate)
    this.canvas.removeEventListener('pointerdown', this.onPointerDown)
    this.canvas.removeEventListener('pointermove', this.onPointerMove)
    this.canvas.removeEventListener('pointerup', this.onPointerUp)
    this.canvas.removeEventListener('pointercancel', this.onPointerCancel)
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave)
    this.canvas.removeEventListener('dblclick', this.onDoubleClick)
  }

  private updatePointer(event: InteractionEvent) {
    const rect = this.canvas.getBoundingClientRect()
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
    this.hasPointer = true
    this.lastClient.x = event.clientX
    this.lastClient.y = event.clientY
  }

  private groundPointAt(clientX: number, clientY: number): THREE.Vector3 | null {
    this.updatePointer({ clientX, clientY } as MouseEvent)
    this.raycaster.setFromCamera(this.pointer, this.rig.activeCamera)
    if (Math.abs(this.raycaster.ray.direction.y) < 1e-8) return null
    const elevation = this.activeElevation()
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -elevation)
    const out = new THREE.Vector3()
    return this.raycaster.ray.intersectPlane(plane, out)
  }

  private allEntities(): Entity[] {
    return Object.values(this.state.doc.entities)
  }

  private wallsOnActiveLevel(): WallEntity[] {
    return this.allEntities().filter(
      (entity): entity is WallEntity =>
        entity.kind === 'wall' && entity.levelId === this.state.doc.activeLevelId,
    )
  }

  private entityBox(entity: Entity): THREE.Box3 | null {
    if (entity.kind === 'opening') {
      const wall = this.state.doc.entities[entity.wallId]
      if (!wall || wall.kind !== 'wall') return null
      const wallView = this.viewMap.get(wall.id)
      if (!wallView) return null
      const thickness = wall.thickness / 2 + 0.04
      const points: THREE.Vector3[] = []
      for (const x of [entity.offset - entity.width / 2, entity.offset + entity.width / 2]) {
        for (const y of [entity.sill, entity.sill + entity.height]) {
          for (const z of [-thickness, thickness]) {
            points.push(wallView.group.localToWorld(new THREE.Vector3(x, y, z)))
          }
        }
      }
      return new THREE.Box3().setFromPoints(points)
    }
    const view = this.viewMap.get(entity.id)
    if (!view) return null
    if (view.bounds && !this.transformControls.dragging) return view.bounds.clone()
    view.group.updateWorldMatrix(true, true)
    return new THREE.Box3().setFromObject(view.group)
  }

  private climbToEntity(object: THREE.Object3D): string | null {
    let current: THREE.Object3D | null = object
    while (current) {
      if (typeof current.userData.entityId === 'string') return current.userData.entityId
      current = current.parent
    }
    return null
  }

  private openingAtLocal(wall: WallEntity, x: number, y: number): OpeningEntity | null {
    for (const entity of this.allEntities()) {
      if (entity.kind !== 'opening' || entity.wallId !== wall.id) continue
      if (x < entity.offset - entity.width / 2 - 0.02 || x > entity.offset + entity.width / 2 + 0.02) continue
      if (!this.planActive && (y < entity.sill - 0.02 || y > entity.sill + entity.height + 0.02)) continue
      return entity
    }
    return null
  }

  private visibleHits(roots: THREE.Object3D[]) {
    if (this.cutting) roots.push(this.section)
    // Raycaster ignores renderer clipping planes and material visibility.
    const hits = this.raycaster.intersectObjects(roots,true)
    return hits.filter(hit => hit.object.visible && (!this.cutting || hit.point.y <= this.section.plane.constant + 1e-7))
  }

  private pickEntityAt(clientX: number, clientY: number): { entity: Entity; group: THREE.Group; point: THREE.Vector3 } | null {
    this.updatePointer({ clientX, clientY } as MouseEvent)
    this.raycaster.setFromCamera(this.pointer, this.rig.activeCamera)
    if (this.planActive) {
      const wall = this.pickWallAt(clientX, clientY)
      if (wall && wall.point.distanceTo(wall.group.localToWorld(new THREE.Vector3(wall.offset, 0, 0))) <=
        wall.wall.thickness / 2 + this.rig.metresPerPixel * 3) {
        return { entity: this.openingAtLocal(wall.wall, wall.offset, 0) ?? wall.wall, group: wall.group, point: wall.point }
      }
    }
    const roots = [...this.viewMap.values()]
      .filter((view) => view.group.visible && !(this.planActive && view.entity.kind === 'wall') &&
        (!view.bounds || this.raycaster.ray.intersectsBox(view.bounds)))
      .map((view) => view.group)
    if (roots.length === 0) return null
    const hits = this.visibleHits(roots)
    for (const hit of hits) {
      const id = this.climbToEntity(hit.object)
      if (!id) continue
      const entity = this.state.doc.entities[id]
      if (!entity) continue
      const view = this.viewMap.get(id)
      if (!view) continue
      if (entity.kind === 'wall' && hit.object.parent !== this.section) {
        const local = view.group.worldToLocal(hit.point.clone())
        const opening = this.openingAtLocal(entity, local.x, local.y)
        if (opening) {
          return { entity: opening, group: view.group, point: hit.point.clone() }
        }
      }
      return { entity, group: view.group, point: hit.point.clone() }
    }
    return null
  }

  /** Pick against the live view without moving the user's preview cursor. */
  viewportPoint([u, v]: Vec2) {
    const { left, top, width, height } = this.canvas.getBoundingClientRect()
    if (!width || !height) return null
    const x = left + u * width, y = top + v * height
    const pointer = this.pointer.clone(), ray = this.raycaster.ray.clone()
    const last = { ...this.lastClient }, active = this.hasPointer
    try {
      this.rig.activeCamera.updateMatrixWorld()
      const hit = this.pickEntityAt(x, y)
      const point = this.planActive || !hit ? this.groundPointAt(x, y) : hit.point
      if (!point) return null
      return { id: hit?.entity.id ?? null, point: point.toArray(), surface: !this.planActive && hit ? 'mesh' : 'level' }
    } finally {
      this.pointer.copy(pointer)
      this.raycaster.ray.copy(ray)
      this.lastClient = last
      this.hasPointer = active
    }
  }

  private screenBoundsForEntity(entity: Entity, viewport: DOMRect) {
    const box = this.entityBox(entity)
    if (!box || box.isEmpty()) return null
    const camera = this.rig.activeCamera
    camera.updateMatrixWorld()
    const points: [number, number][] = []
    for (const x of [box.min.x, box.max.x]) {
      for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z]) {
          const world = new THREE.Vector3(x, y, z)
          const cameraPoint = world.clone().applyMatrix4(camera.matrixWorldInverse)
          if (cameraPoint.z >= -camera.near) continue
          const projected = world.project(camera)
          if (projected.z < -1 || projected.z > 1) continue
          points.push([
            viewport.left + (projected.x + 1) * viewport.width / 2,
            viewport.top + (1 - projected.y) * viewport.height / 2,
          ])
        }
      }
    }
    if (!points.length) return null
    return screenRectFromPoints(
      [Math.min(...points.map(point => point[0])), Math.min(...points.map(point => point[1]))],
      [Math.max(...points.map(point => point[0])), Math.max(...points.map(point => point[1]))],
    )
  }

  private selectInScreenRect(rect: ScreenRect, crossing: boolean, additive: boolean) {
    useEditor.getState().selectMany(this.entitiesInScreenRect(rect, crossing), additive)
  }

  viewportSelection(rect: number[], crossing: boolean) {
    const { left, top, width, height } = this.canvas.getBoundingClientRect()
    return this.entitiesInScreenRect(screenRectFromPoints(
      [left + rect[0] * width, top + rect[1] * height],
      [left + rect[2] * width, top + rect[3] * height],
    ), crossing)
  }

  private entitiesInScreenRect(rect: ScreenRect, crossing: boolean) {
    const viewport = this.canvas.getBoundingClientRect()
    const matches: string[] = []
    for (const entity of Object.values(this.state.doc.entities)) {
      if (!this.isEntityVisible(entity)) continue
      if (entity.kind === 'opening') {
        const wallView = this.viewMap.get(entity.wallId)
        if (!wallView?.group.visible) continue
      } else if (!this.viewMap.get(entity.id)?.group.visible) continue
      const bounds = this.screenBoundsForEntity(entity, viewport)
      if (bounds && screenBoundsSelected(bounds, rect, crossing)) matches.push(entity.id)
    }
    return matches
  }

  private updateSelectionMarquee(event: PointerEvent) {
    const drag = this.selectionDrag
    if (!drag || drag.pointerId !== event.pointerId) return
    drag.current = [event.clientX, event.clientY]
    if (!drag.moved && Math.hypot(drag.current[0] - drag.start[0], drag.current[1] - drag.start[1]) >= 5) {
      drag.moved = true
    }
    if (!drag.moved) return
    const viewport = this.canvas.getBoundingClientRect()
    const rect = screenRectFromPoints(drag.start, drag.current)
    const leftToRight = drag.current[0] >= drag.start[0]
    this.selectionMarquee.className = `selection-marquee ${leftToRight ? 'selection-marquee-window' : 'selection-marquee-crossing'}`
    this.selectionMarquee.style.left = `${rect.left - viewport.left}px`
    this.selectionMarquee.style.top = `${rect.top - viewport.top}px`
    this.selectionMarquee.style.width = `${rect.right - rect.left}px`
    this.selectionMarquee.style.height = `${rect.bottom - rect.top}px`
    this.selectionMarquee.hidden = false
    this.invalidate()
  }

  private finishSelectionDrag(event: PointerEvent) {
    const drag = this.selectionDrag
    if (!drag || drag.pointerId !== event.pointerId) return false
    drag.current = [event.clientX, event.clientY]
    this.selectionDrag = null
    this.selectionMarquee.hidden = true
    if (drag.moved) {
      const rect = screenRectFromPoints(drag.start, drag.current)
      this.selectInScreenRect(rect, drag.current[0] < drag.start[0], drag.additive)
    } else {
      const picked = this.pickEntityAt(event.clientX, event.clientY)
      useEditor.getState().select(picked?.entity.id ?? null, drag.additive)
    }
    this.invalidate()
    return true
  }

  private cancelSelectionDrag() {
    this.selectionDrag = null
    this.selectionMarquee.hidden = true
    this.invalidate()
  }

  private pickWallAt(clientX: number, clientY: number): WallRayHit | null {
    this.updatePointer({ clientX, clientY } as MouseEvent)
    this.raycaster.setFromCamera(this.pointer, this.rig.activeCamera)
    if (this.planActive) {
      const ground = this.groundPointAt(clientX, clientY)
      if (!ground) return null
      const hit = nearestPointOnWalls(ground.x, ground.z, this.wallsOnActiveLevel(), Math.max(0.3, this.snapRadius))
      if (!hit || hit.wall.kind !== 'wall' || hit.distance > Math.max(this.snapRadius, hit.wall.thickness / 2)) return null
      const group = this.viewMap.get(hit.wall.id)?.group
      return group ? { wall: hit.wall, group, offset: hit.offset, localY: 0, point: ground } : null
    }
    const roots: THREE.Group[] = []
    for (const view of this.viewMap.values()) {
      if (view.entity.kind === 'wall' && view.group.visible && view.entity.levelId === this.state.doc.activeLevelId) {
        roots.push(view.group)
      }
    }
    if (roots.length === 0) return null
    const hits = this.visibleHits(roots)
    for (const hit of hits) {
      const id = this.climbToEntity(hit.object)
      if (!id) continue
      const wall = this.state.doc.entities[id]
      if (!wall || wall.kind !== 'wall') continue
      const group = this.viewMap.get(id)?.group
      if (!group) continue
      const local = group.worldToLocal(hit.point.clone())
      return { wall, group, offset: local.x, localY: local.y, point: hit.point.clone() }
    }
    return null
  }

  private pickHandle(clientX: number, clientY: number): HandleRef | null {
    this.updatePointer({ clientX, clientY } as MouseEvent)
    this.raycaster.setFromCamera(this.pointer, this.rig.activeCamera)
    const hits = this.raycaster.intersectObjects(this.handleGroup.children, true)
    for (const hit of hits) {
      if (hit.object.userData.handle) {
        return {
          handle: hit.object.userData.handle as HandleRef['handle'],
          entityId: hit.object.userData.entityId as string,
          index: hit.object.userData.index as number | undefined,
          end: hit.object.userData.end as 'a' | 'b' | undefined,
        }
      }
    }
    return null
  }

  private updateHover(clientX: number, clientY: number, erase: boolean) {
    const picked = this.pickEntityAt(clientX, clientY)
    if (!picked || this.state.selectedIds.includes(picked.entity.id)) {
      this.setHover(null)
      return
    }
    const box = this.entityBox(picked.entity)
    this.setHover(box, erase ? '#ff625d' : '#bdbdbd')
  }

  private clearHover() {
    if (this.hoverBox.visible) this.invalidate()
    this.hoverBox.visible = false
  }

  private get gridStep() {
    return this.state.settings.gridStepMm / 1000
  }

  private get snapRadius() {
    return clamp(this.rig.metresPerPixel * 12, 0.001, 0.65)
  }

  private snapToWallEndpoints(
    raw: Vec2,
    excludeWallIds?: Set<string>,
  ): { point: Vec2; label: string } | null {
    let best: { point: Vec2; label: string; distance: number } | null = null
    for (const wall of this.wallsOnActiveLevel()) {
      if (excludeWallIds?.has(wall.id)) continue
      for (const endpoint of [wall.a, wall.b]) {
        const d = dist2(raw, endpoint)
        if (d < this.snapRadius && (!best || d < best.distance)) {
          best = { point: [endpoint[0], endpoint[1]], label: '吸附到墙体端点', distance: d }
        }
      }
    }
    return best ? { point: best.point, label: best.label } : null
  }

  private snapToWallSegments(
    raw: Vec2,
    excludeWallIds?: Set<string>,
  ): { point: Vec2; label: string } | null {
    let best: { point: Vec2; label: string; distance: number } | null = null
    for (const wall of this.wallsOnActiveLevel()) {
      if (excludeWallIds?.has(wall.id)) continue
      const projected = projectPointOnSegment(raw, wall.a, wall.b)
      if (projected.distance > this.snapRadius * 0.75 || projected.t <= 0 || projected.t >= 1) continue
      if (!best || projected.distance < best.distance) {
        const length = dist2(wall.a, wall.b)
        const offset = projected.t * length
        const middle = Math.abs(offset - length / 2) < this.snapRadius * 0.65
        const along = middle ? length / 2 : clamp(snapValue(offset, this.state.settings.gridSnap ? this.gridStep : 0.001), 0, length)
        const point = endPoint(wall.a, along, wallAngle(wall.a, wall.b))
        best = { point, label: middle ? '墙体中点' : '墙体轴线', distance: projected.distance }
      }
    }
    return best ? { point: best.point, label: best.label } : null
  }

  private computeWallPoint(raw: Vec2): { point: Vec2; label: string } {
    const last = this.wallDraft?.points.at(-1)
    if (!this.shiftDown) {
      const first = this.wallDraft?.points[0]
      if (first && this.wallDraft!.points.length >= 3 && dist2(raw, first) < this.snapRadius) {
        return { point: first, label: '闭合到起点' }
      }
      const endpoint = this.snapToWallEndpoints(raw, this.wallDraft?.createdIds)
      if (endpoint) return endpoint
      const segment = this.snapToWallSegments(raw, this.wallDraft?.createdIds)
      if (segment) return segment
      const relational = relationalWallPoint(raw, last, this.allEntities(), this.state.doc.activeLevelId, this.snapRadius, this.footprints, this.state.settings.angleSnap)
      if (relational) return { point: relational.point, label: relational.label }
    }
    return draftPoint(raw, last, this.state.settings, this.shiftDown)
  }

  private computeWallHandlePoint(raw: Vec2, wallId: string): { point: Vec2; label: string } {
    if (!this.shiftDown) {
      const excluded = new Set([wallId])
      const drag = this.handleDrag?.ref
      const original = this.dragStart?.doc ?? this.state.doc
      const wall = original.entities[wallId]
      if (this.state.settings.joinWallEnds && drag?.end && wall?.kind === 'wall') {
        const joint = wall[drag.end]
        for (const e of Object.values(original.entities)) {
          if (e.kind !== 'wall' || e.levelId !== wall.levelId) continue
          if (dist2(joint, e.a) <= 0.001 || dist2(joint, e.b) <= 0.001) excluded.add(e.id)
        }
      }
      const snap = this.snapToWallEndpoints(raw, excluded) ?? this.snapToWallSegments(raw, excluded)
      if (snap) return snap
      const fixed = drag?.end === 'a' ? 'b' : 'a'
      const relational = wall?.kind === 'wall'
        ? relationalWallPoint(raw, drag?.end ? wall[fixed] : undefined,
          Object.values(original.entities).filter(item=>!excluded.has(item.id)), wall.levelId, this.snapRadius, this.footprints, this.state.settings.angleSnap)
        : null
      if (relational) return { point: relational.point, label: relational.label }
    }
    return draftPoint(raw, undefined, this.state.settings, this.shiftDown)
  }

  private pathRadius(type: string) {
    if (type === 'road') return 2.2
    if (type === 'bridge') return 2.4
    if (type === 'river') return 2.6
    if (type === 'footpath') return 1.4
    return 1.2
  }

  private compatiblePathType(a: string, b: string) {
    return a === b
  }

  private computePathPoint(
    raw: Vec2,
    type: string,
    excludeId?: string,
  ): { point: Vec2; label: string } {
    const radius = this.shiftDown ? 0 : Math.min(this.pathRadius(type), this.snapRadius * 2)
    let point: Vec2 = [raw[0], raw[1]]
    let label = ''
    if (!excludeId && this.pathDraft && this.pathDraft.length >= 3) {
      const first = this.pathDraft[0]
      if (dist2(raw, first) < radius) {
        point = [first[0], first[1]]
        label = '闭合路径'
      }
    }
    if (!label) {
      let best: { point: Vec2; distance: number; label: string } | null = null
      for (const entity of this.allEntities()) {
        if (entity.kind !== 'path' || entity.id === excludeId) continue
        if (entity.levelId !== this.state.doc.activeLevelId) continue
        if (!this.compatiblePathType(entity.pathType, type)) continue
        const endpoints = [entity.points[0], entity.points[entity.points.length - 1]]
        for (const endpoint of endpoints) {
          if (!endpoint) continue
          const d = dist2(raw, endpoint)
          if (d < radius && (!best || d < best.distance)) {
            best = { point: [endpoint[0], endpoint[1]], distance: d, label: `吸附到${pathTypeName(entity.pathType)}端点` }
          }
        }
      }
      if (best) {
        point = best.point
        label = best.label
      }
    }
    if (label) return { point, label }
    if (!radius) return draftPoint(raw,this.pathDraft?.at(-1),this.state.settings,true)
    const others = this.allEntities().filter(e=>e.id!==excludeId && e.kind==='path' && e.pathType===type)
    if (type==='road') {
      const junction = nearestRoadPoint(raw,others,this.state.doc.activeLevelId,radius)
      if (junction) return {point:junction,label:'吸附到道路中心线'}
    }
    const relational = relationalPathPoint(raw, this.pathDraft?.at(-1), others, this.state.doc.activeLevelId, radius)
    if (relational) return { point: relational.point, label: relational.label }
    const alignment = relationalWallPoint(raw, this.pathDraft?.at(-1), this.allEntities().filter(item=>item.id!==excludeId),
      this.state.doc.activeLevelId, this.snapRadius, this.footprints, this.state.settings.angleSnap)
    if (alignment) return { point: alignment.point, label: alignment.label }
    return draftPoint(raw, this.pathDraft?.at(-1), this.state.settings, this.shiftDown)
  }

  private computeObjectSnap(
    raw: Vec2,
    model: ModelDef,
  ): { x: number; z: number; rot: number; label: string; stairSnap?: StairFloorSnap } {
    let x = raw[0]
    let z = raw[1]
    let rot = this.placementRotation
    let label = ''
    const stairSnap = this.planActive && !this.shiftDown
      ? stairFloorSnap(this.state.doc, model.id, this.state.doc.activeLevelId, raw, Math.max(this.snapRadius, 0.25), this.placementRotation)
      : null
    if (stairSnap) {
      return {
        x: stairSnap.candidate.x,
        z: stairSnap.candidate.z,
        rot: stairSnap.candidate.rot,
        label: '吸附到下层同型号楼梯 · 位置、方向和层高已对齐',
        stairSnap,
      }
    }
    if (!this.shiftDown && model.wallAlign) {
      const walls = this.wallsOnActiveLevel()
      const hit = nearestPointOnWalls(raw[0], raw[1], walls, 0.9)
      if (hit && hit.wall.kind === 'wall') {
        const wall = hit.wall
        const dx = wall.b[0] - wall.a[0]
        const dz = wall.b[1] - wall.a[1]
        const len = Math.hypot(dx, dz) || 1
        const nx = dz / len
        const nz = -dx / len
        const sideRaw = (raw[0] - hit.point[0]) * nx + (raw[1] - hit.point[1]) * nz
        const side = sideRaw >= 0 ? 1 : -1
        const gap = model.footprint[1] / 2 + wall.thickness / 2 + 0.025
        x = hit.point[0] + nx * side * gap
        z = hit.point[1] + nz * side * gap
        rot = Math.atan2(nx * side, nz * side)
        label = '吸附到墙面'
      }
    }
    if (!label && !this.shiftDown) {
      const moving: ObjectEntity = {id:'preview-object',kind:'object',levelId:this.state.doc.activeLevelId,modelId:model.id,x:raw[0],z:raw[1],rot,scale:1}
      const relational = relationalEntityPoint(raw, [moving], this.allEntities(), this.state.doc.activeLevelId, this.snapRadius * 1.15, this.footprints)
      if (relational) {
        x = relational.point[0]
        z = relational.point[1]
        label = relational.label
      }
    }
    if (!label && this.state.settings.gridSnap && !this.shiftDown) {
      x = snapValue(x, this.gridStep)
      z = snapValue(z, this.gridStep)
      label = '网格对齐'
    }
    return { x: round3(x), z: round3(z), rot, label }
  }

  private worktopPoint(clientX: number, clientY: number, model: ModelDef) {
    if (this.planActive || this.shiftDown || model.wallAlign || Math.max(...model.footprint) > 0.95) return
    const hit = this.pickEntityAt(clientX, clientY)
    if (hit?.entity.kind !== 'object' || hit.entity.levelId !== this.state.doc.activeLevelId) return
    const e = hit.entity
    const host = getModel(e.modelId)
    if (!host?.worktop) return
    const offsetY = (e.offsetY ?? 0) + host.worktop * objectScale(e)[1]
    const top = this.activeElevation() + offsetY
    let point = hit.point
    if (Math.abs(point.y - top) > 0.0001) {
      // A ray through the cut-out hits the recessed steel bowl. Keep the preview
      // at the rim so the invalid placement is visible at the cursor.
      if (!host.basin || point.y > top || this.raycaster.ray.direction.y >= 0) return
      const rim = this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -top), new THREE.Vector3())
      if (!rim) return
      const local = hit.group.worldToLocal(rim.clone())
      const [cx, cz, w, d] = host.basin
      if (Math.abs(local.x - cx) > w / 2 || Math.abs(local.z - cz) > d / 2) return
      point = rim
    }
    const {x,z,rot} = this.computeObjectSnap([point.x,point.z], model)
    const support = objectOBB(e.x,e.z,e.rot,...host.footprint,e.scale,e)
    const supported = onWorktop(support,host,objectOBB(x,z,rot,...model.footprint))
    return {x,z,rot,offsetY,supported,label:'台面 · ' + formatLength(offsetY, this.state.settings.lengthUnit)}
  }

  private validateObject(model: ModelDef, x: number, z: number, rot: number, levelId: string, offsetY: number,
    shape: Partial<Pick<ObjectEntity, 'scale' | 'scaleX' | 'scaleY' | 'scaleZ'>> = {}) {
    return checkObjectPlacement(
      model,
      x,
      z,
      rot,
      shape.scale ?? 1,
      levelId,
      Object.values(this.state.doc.entities),
      this.footprints,
      undefined, { ...shape, offsetY }, undefined, this.state.doc.levels,
    )
  }

  private makeWallEntity(a: Vec2, b: Vec2): WallEntity {
    return {
      id: uid('wall'),
      kind: 'wall',
      levelId: this.state.doc.activeLevelId,
      a,
      b,
      height: this.state.toolOptions.wall.height,
      thickness: this.state.toolOptions.wall.thickness,
      color: this.state.toolOptions.wall.color,
    }
  }

  private makePathEntity(type: string, points: Vec2[], closed = false): PathEntity {
    const options = this.state.toolOptions.path
    return {
      id: uid('path'),
      kind: 'path',
      levelId: this.state.doc.activeLevelId,
      pathType: type as PathEntity['pathType'],
      points,
      width: options.width,
      style: options.style,
      sidewalk: options.sidewalk,
      lanes: options.lanes,
      bridgeHeight: options.bridgeHeight,
      railings: options.railings,
      closed,
    }
  }

  private makeSlabEntityFromRect(rect: { x: number; z: number; w: number; d: number }): SlabEntity {
    return {
      id: uid('slab'),
      kind: 'slab',
      levelId: this.state.doc.activeLevelId,
      x: rect.x,
      z: rect.z,
      w: rect.w,
      d: rect.d,
      rot: 0,
      thickness: this.state.toolOptions.slab.thickness,
      style: this.state.toolOptions.slab.style,
    }
  }

  private get activeModel(): ModelDef | null {
    const id = this.state.activeModelId
    if (!id) return null
    const builtin = getModel(id)
    if (builtin) return builtin
    const asset = this.state.doc.customAssets.find((item) => item.id === id)
    if (!asset) return null
    return {
      id: asset.id,
      name: asset.name,
      category: 'custom',
      footprint: asset.footprint,
      height: asset.height,
      placement: 'any',
      parts: [],
    }
  }

  private buildObjectGhost(model: ModelDef, x: number, z: number, rot: number, valid: boolean, offsetY: number,
    shape: Partial<Pick<ObjectEntity, 'scale' | 'scaleX' | 'scaleY' | 'scaleZ'>> = {}) {
    const key = `object|${model.id}|${valid}`
    if (this.ghostKey !== key) {
      const temp: ObjectEntity = {
        id: 'preview-object',
        kind: 'object',
        levelId: this.state.doc.activeLevelId,
        modelId: model.id,
        x,
        z,
        rot,
        scale: shape.scale ?? 1,
        scaleX: shape.scaleX,
        scaleY: shape.scaleY,
        scaleZ: shape.scaleZ,
      }
      const created = this.makeObjectGroup(temp)
      applyGhost(created.group, valid)
      this.setGhostRaw(created.group, key, created.ownGeometry)
    }
    const group = this.ghostGroup.children[0]
    if (!group) return
    group.position.set(x, this.activeElevation() + offsetY, z)
    group.rotation.y = rot
    group.scale.set(...objectScale({ scale: shape.scale ?? 1, scaleX: shape.scaleX, scaleY: shape.scaleY,
      scaleZ: shape.scaleZ }))
  }

  private buildWallGhost(a: Vec2, b: Vec2, valid: boolean) {
    const { height, thickness } = this.state.toolOptions.wall
    const key = ['wall', ...a, ...b, height, thickness, this.activeElevation(), valid].join('|')
    if (this.ghostKey === key) return
    const group = buildWall(this.makeWallEntity(a, b), [], this.activeElevation())
    applyGhost(group, valid)
    this.setGhostRaw(group, key, true)
  }

  private buildPathGhost(path: PathEntity, valid: boolean) {
    const {points, pathType:type, closed} = path
    const key = JSON.stringify([this.state.toolOptions.path,closed,points,valid])
    if (this.ghostKey === key) return
    if (type === 'road' && valid) {
      const roads = this.allEntities().filter((e): e is PathEntity =>
        e.kind==='path' && e.pathType==='road' && e.levelId===path.levelId)
      const layouts = roadNetwork([...roads,path])
      const preview = new THREE.Group()
      const replaced: THREE.Group[] = []
      for (const road of [...roads,path]) {
        if (road!==path && this.roadLayouts.get(road.id)?.key===layouts.get(road.id)?.key) continue
        const view = this.viewMap.get(road.id)
        if (view) replaced.push(view.group)
        preview.add(buildPath(road,this.activeElevation(),{layouts,interactive:true}))
      }
      this.setGhostRaw(preview,key,true)
      this.previewRoads = replaced
      return
    }
    // Drawing a road with the full detail builder rebuilds markings/drains/trees on
    // every pointer move; a single ribbon is enough for placement feedback.
    const bundle = getPathBundle(path)
    const half = type === 'fence' ? 0.16 : Math.max(0.4, path.width / 2)
    const positions = new Float32Array(bundle.samples.length * 6)
    bundle.samples.forEach((sample, index) => {
      const offset = index * 6
      positions[offset] = sample.pos.x + sample.side.x * half
      positions[offset + 1] = sample.pos.y + 0.055
      positions[offset + 2] = sample.pos.z + sample.side.z * half
      positions[offset + 3] = sample.pos.x - sample.side.x * half
      positions[offset + 4] = sample.pos.y + 0.055
      positions[offset + 5] = sample.pos.z - sample.side.z * half
    })
    const indices: number[] = []
    for (let index = 0; index < bundle.samples.length - 1; index++) {
      const a = index * 2
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    const mesh = new THREE.Mesh(geometry, valid ? GHOST_VALID_MATERIAL : GHOST_INVALID_MATERIAL)
    mesh.renderOrder = 5
    const group = new THREE.Group()
    group.position.y = this.activeElevation()
    group.add(mesh)
    this.setGhostRaw(group, key, true)
  }

  private buildSlabGhost(rect: { x: number; z: number; w: number; d: number }, valid: boolean) {
    const { thickness, style } = this.state.toolOptions.slab
    const key = ['slab', rect.x, rect.z, rect.w, rect.d, thickness, style, this.activeElevation(), valid].join('|')
    if (this.ghostKey === key) return
    const group = buildSlab(this.makeSlabEntityFromRect(rect), this.activeElevation())
    applyGhost(group, valid)
    this.setGhostRaw(group, key, true)
  }

  private buildRoofGhost(entity: RoofEntity, valid: boolean) {
    const key = ['roof', entity.x, entity.z, entity.w, entity.d, entity.rot, entity.style, entity.finish, entity.pitch, entity.eaveY, valid].join('|')
    if (this.ghostKey === key) return
    const group = buildRoof(entity)
    applyGhost(group, valid)
    this.setGhostRaw(group, key, true)
  }

  private buildInvalidFootprintGhost(x: number, z: number) {
    const group = new THREE.Group()
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(4.5, 0.12, 4.5),
      GHOST_INVALID_MATERIAL,
    )
    mesh.position.set(x, this.activeElevation() + 0.08, z)
    group.add(mesh)
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(mesh.geometry),
      PLAN_OUTLINE_INVALID,
    )
    edges.position.copy(mesh.position)
    group.add(edges)
    const key = `invalid|${x.toFixed(3)}|${z.toFixed(3)}`
    this.setGhostRaw(group, key, true)
  }

  private buildOpeningGhost(hit: WallRayHit, width: number, height: number, sill: number, offset: number, valid: boolean) {
    const group = new THREE.Group()
    group.position.set(hit.wall.a[0], this.activeElevation(), hit.wall.a[1])
    group.rotation.y = -Math.atan2(hit.wall.b[1] - hit.wall.a[1], hit.wall.b[0] - hit.wall.a[0])
    const depth = hit.wall.thickness + 0.045
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      valid ? GHOST_VALID_MATERIAL : GHOST_INVALID_MATERIAL,
    )
    mesh.position.set(offset, sill + height / 2, 0)
    group.add(mesh)
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(mesh.geometry),
      valid ? PLAN_OUTLINE_VALID : PLAN_OUTLINE_INVALID,
    )
    edges.position.copy(mesh.position)
    group.add(edges)
    const key = `opening|${hit.wall.id}|${offset.toFixed(3)}|${width}|${height}|${sill}|${valid}`
    this.setGhostRaw(group, key, true)
  }

  private updateWallPreview(clientX: number, clientY: number) {
    const ground = this.groundPointAt(clientX, clientY)
    if (!ground) {
      this.clearGhost()
      this.hideSnapMarker()
      return
    }
    const raw: Vec2 = [ground.x, ground.z]
    const snapped = this.wallCandidate(raw)
    this.snapLabel = this.wallLengthText ? this.wallLengthText.replace('<', ' ∠ ') + (this.wallLengthText.includes('<') ? '°' : ' ' + this.state.settings.lengthUnit) + ' ↵' : snapped.label
    if (!this.wallDraft) {
      this.clearGhost()
      this.invalidReason = ''
      if (snapped.label) this.showSnapMarker(snapped.point, true)
      else this.hideSnapMarker()
      this.publishHint()
      return
    }
    const last = this.wallDraft.points[this.wallDraft.points.length - 1]
    const target = snapped.point
    this.wallTarget = target
    if (snapped.error || dist2(last, target) < 0.03) {
      this.clearGhost()
      this.hideSnapMarker()
      this.invalidReason = snapped.error ?? '点击其他位置继续绘制'
      this.publishHint()
      return
    }
    const check = checkWallPlacement(
      last,
      target,
      this.state.toolOptions.wall.thickness,
      this.state.doc.activeLevelId,
      this.allEntities(),
    )
    const length = formatLength(dist2(last, target), this.state.settings.lengthUnit)
    this.snapLabel = [this.wallLengthText ? this.snapLabel : length, this.wallLengthText.includes('<') ? '' : snapped.label].filter(Boolean).join(' · ')
    this.invalidReason = check.valid ? '' : check.reason
    this.showSnapMarker(target, check.valid)
    this.buildWallGhost(last, target, check.valid)
    this.publishHint()
  }

  private updatePathPreview(clientX: number, clientY: number) {
    const ground = this.groundPointAt(clientX, clientY)
    if (!ground) {
      this.clearGhost()
      this.hideSnapMarker()
      return
    }
    const type = this.state.toolOptions.path.type
    const snapped = this.computePathPoint([ground.x, ground.z], type)
    this.snapLabel = snapped.label
    if (!this.pathDraft) {
      this.clearGhost()
      this.invalidReason = ''
      if (snapped.label) this.showSnapMarker(snapped.point, true)
      else this.hideSnapMarker()
      this.publishHint()
      return
    }
    const closing = snapped.label === '闭合路径'
    const last = this.pathDraft[this.pathDraft.length - 1]
    let previewPoints: Vec2[]
    if (closing) {
      previewPoints = [...this.pathDraft]
    } else {
      if (dist2(last, snapped.point) < 0.04) {
        this.clearGhost()
        this.invalidReason = '路径太短'
        this.hideSnapMarker()
        this.publishHint()
        return
      }
      previewPoints = [...this.pathDraft, snapped.point]
    }
    const path = this.makePathEntity(type, previewPoints, closing)
    const check = checkPathPlacement(path, this.allEntities())
    this.invalidReason = check.valid ? '' : check.reason
    this.showSnapMarker(snapped.point, check.valid)
    this.buildPathGhost(path, check.valid)
    this.publishHint()
  }

  private updateObjectPreview(clientX: number, clientY: number) {
    const model = this.activeModel
    if (!model) {
      this.clearGhost()
      this.objectPreview = null
      this.invalidReason = '请先在组件库中选择一件物品'
      this.hideSnapMarker()
      this.publishHint()
      return
    }
    const support = this.worktopPoint(clientX, clientY, model)
    const ground = support ?? this.groundPointAt(clientX, clientY)
    if (!ground) {
      this.objectPreview = null
      this.clearGhost()
      this.hideSnapMarker()
      return
    }
    const snapped = support ?? this.computeObjectSnap([ground.x, ground.z], model)
    const stairSnap = 'stairSnap' in snapped ? snapped.stairSnap : undefined
    const shape = stairSnap?.candidate
    const offsetY = shape?.offsetY ?? support?.offsetY ?? model.mountHeight ?? 0
    this.snapLabel = snapped.label
    const check = support && !support.supported ? {valid: false, reason: '物件超出台面或覆盖水槽'} :
      this.validateObject(model, snapped.x, snapped.z, snapped.rot, this.state.doc.activeLevelId, offsetY, shape)
    this.invalidReason = check.valid ? '' : check.reason
    this.objectPreview = {
      offsetY,
      modelId: model.id,
      x: snapped.x,
      z: snapped.z,
      rot: snapped.rot,
      scale: shape?.scale ?? 1,
      scaleX: shape?.scaleX,
      scaleY: shape?.scaleY,
      scaleZ: shape?.scaleZ,
      stairSnap,
      valid: check.valid,
      reason: check.reason,
    }
    this.showSnapMarker([snapped.x, snapped.z], check.valid)
    this.snapMarker.position.y += offsetY
    this.buildObjectGhost(model, snapped.x, snapped.z, snapped.rot, check.valid, offsetY, shape)
    this.publishHint()
  }

  private updateBuildingPreview(clientX: number, clientY: number) {
    const draft = this.state.buildingDraft
    if (!draft) {
      this.clearGhost()
      this.buildingPreview = null
      this.invalidReason = '请先在建筑面板选择模板'
      this.hideSnapMarker()
      this.publishHint()
      return
    }
    if (this.state.buildingSession) {
      this.clearGhost()
      this.buildingPreview = null
      this.invalidReason = '请先退出建筑内部编辑'
      this.hideSnapMarker()
      this.publishHint()
      return
    }
    const ground = this.groundPointAt(clientX, clientY)
    if (!ground) {
      this.clearGhost()
      this.buildingPreview = null
      this.hideSnapMarker()
      return
    }
    const template = getBuildingTemplate(draft.templateId)
    let x = ground.x
    let z = ground.z
    if (this.state.settings.gridSnap && !this.shiftDown) {
      x = snapValue(x, this.gridStep)
      z = snapValue(z, this.gridStep)
    }
    const rot = this.placementRotation
    const moving = {kind:'building',id:'preview-building',levelId:this.state.doc.activeLevelId,x:ground.x,z:ground.z,
      width:template.width,depth:template.depth,rot} as BuildingEntity
    const relational = !this.shiftDown ? relationalEntityPoint([ground.x,ground.z], [moving], this.allEntities(), this.state.doc.activeLevelId, this.snapRadius * 1.15, this.footprints) : null
    if (relational) {
      x = relational.point[0]
      z = relational.point[1]
      this.snapLabel = relational.label
    }
    const check = checkBuildingPlacement(
      { x, z, rot, width: template.width, depth: template.depth, balconyDepth:!template.glassy && draft.floors>1 ? 1.5 : 0 },
      this.state.doc.activeLevelId,
      this.allEntities(),
      this.footprints,
    )
    this.buildingPreview = {
      templateId: template.id,
      x,
      z,
      rot,
      floors: draft.floors,
      valid: check.valid,
      reason: check.reason,
    }
    this.snapLabel = this.snapLabel || ''
    this.invalidReason = check.valid ? '' : check.reason
    this.showSnapMarker([x, z], check.valid)
    this.buildBuildingGhost(template, draft.floors, x, z, rot, check.valid)
    this.publishHint()
  }

  private buildBuildingGhost(
    template: BuildingTemplate,
    floors: number,
    x: number,
    z: number,
    rot: number,
    valid: boolean,
  ) {
    const draft = this.state.buildingDraft
    if (!draft) return
    const key = ['building',template.id,floors,draft.wallColor,draft.roofFinish,draft.windowStyle,valid].join('|')
    if (this.ghostKey !== key) {
      // Build once per draft. Pointer motion only changes the world transform.
      const building = createBuildingEntity(template.id,this.state.doc.activeLevelId,0,0,0,undefined,floors,draft)
      const group = buildBuildingShell(building)
      if (!valid) applyGhost(group,false)
      this.setGhostRaw(group, key, true)
    }
    const group = this.ghostGroup.children[0]
    if (!group) return
    group.position.set(x, this.activeElevation(), z)
    group.rotation.y = rot
  }

  private placeBuildingDraft() {
    const preview = this.buildingPreview
    const draft = this.state.buildingDraft
    if (!preview || !draft) return
    if (!preview.valid) {
      useRuntime.getState().toast(preview.reason || '无法在此处放置建筑', 'warn')
      return
    }
    const id = useEditor.getState().placeBuilding(draft.templateId, preview.x, preview.z, preview.rot, {
      floors: draft.floors,
      wallColor: draft.wallColor,
      roofFinish: draft.roofFinish,
      windowStyle: draft.windowStyle,
      furnished: draft.furnished,
      garden: draft.garden,
    })
    if (!id) {
      useRuntime.getState().toast('请先退出建筑内部编辑', 'warn')
      return
    }
    useEditor.getState().select(null)
    this.buildingPreview = null
    this.clearGhost()
    this.hideSnapMarker()
    this.invalidReason = ''
    this.snapLabel = ''
    this.updateBaseHint()
    this.publishHint()
    useRuntime.getState().toast('建筑已放置 · 继续点击可连续放置 · Esc 退出', 'success')
  }

  private updateOpeningPreview(clientX: number, clientY: number) {
    const hit = this.pickWallAt(clientX, clientY)
    if (!hit) {
      this.clearGhost()
      this.openingPreview = null
      this.snapLabel = ''
      this.invalidReason = '请将鼠标移到墙体上'
      this.hideSnapMarker()
      this.publishHint()
      return
    }
    const isWindow = this.state.tool === 'window'
    const style = isWindow
      ? WINDOW_STYLES.find((item) => item.id === this.state.toolOptions.openings.windowStyle) ?? WINDOW_STYLES[0]
      : DOOR_STYLES.find((item) => item.id === this.state.toolOptions.openings.doorStyle) ?? DOOR_STYLES[0]
    const width = style.width
    const height = style.height
    const sill = isWindow ? (style as { sill: number }).sill : 0
    const length = dist2(hit.wall.a, hit.wall.b)
    const step = this.state.settings.gridSnap && !this.shiftDown ? this.gridStep : 0.001
    const offset = clamp(snapValue(hit.offset, step), width / 2 + 0.12, length - width / 2 - 0.12)
    const openings = this.allEntities().filter((entity) => entity.kind === 'opening' && entity.wallId === hit.wall.id)
    const check = checkOpeningPlacement(hit.wall, offset, width, height, sill, openings)
    const reason = length < width + 0.24 - 1e-9 ? '墙体长度不足，无法放置这个门窗' : check.reason
    const valid = check.valid && length >= width + 0.24 - 1e-9
    this.invalidReason = valid ? '' : reason
    this.openingPreview = {
      wallId: hit.wall.id,
      offset,
      width,
      height,
      sill,
      valid,
      reason,
    }
    const dirX = (hit.wall.b[0] - hit.wall.a[0]) / (length || 1)
    const dirZ = (hit.wall.b[1] - hit.wall.a[1]) / (length || 1)
    this.showSnapMarker([hit.wall.a[0] + dirX * offset, hit.wall.a[1] + dirZ * offset], valid)
    this.buildOpeningGhost(hit, width, height, sill, offset, valid)
    this.snapLabel = '中心距起点 ' + formatLength(offset, this.state.settings.lengthUnit)
    this.publishHint()
  }

  private updateRoofPreview(clientX: number, clientY: number) {
    this.roofPreview = null
    const ground = this.groundPointAt(clientX, clientY)
    if (!ground) {
      this.clearGhost()
      this.hideSnapMarker()
      return
    }
    const room = roomAtPoint(this.state.doc, this.state.doc.activeLevelId, [ground.x, ground.z])
    const options = this.state.toolOptions.roof
    if (room && room.area > 1.2) {
      const overhang = options.overhang
      const preview: RoofEntity = {
        id: 'preview-roof',
        kind: 'roof',
        levelId: this.state.doc.activeLevelId,
        x: room.rect.center[0],
        z: room.rect.center[1],
        w: Math.max(1, room.rect.width + overhang * 2),
        d: Math.max(1, room.rect.depth + overhang * 2),
        rot: room.rect.rot,
        style: options.style,
        finish: options.finish,
        pitch: options.pitch,
        eaveY: this.activeElevation() + room.maxWallHeight + 0.02,
        overhang,
      }
      this.roofPreview = preview
      this.invalidReason = ''
      this.snapLabel = '已识别闭合房间'
      this.hideSnapMarker()
      this.buildRoofGhost(preview, true)
      this.publishHint()
    } else {
      this.roofPreview = null
      this.invalidReason = '请点击由墙体完整围合的房间'
      this.snapLabel = ''
      this.hideSnapMarker()
      this.buildInvalidFootprintGhost(ground.x, ground.z)
      this.publishHint()
    }
  }

  private updateSlabDrag(_event: PointerEvent) {
    if (!this.slabDrag) return
    const ground = this.groundPointAt(_event.clientX, _event.clientY)
    if (!ground) return
    const raw: Vec2 = [ground.x, ground.z]
    const snapped = !this.shiftDown ? relationalRectCorner(this.slabDrag.start, raw, this.allEntities(), this.state.doc.activeLevelId, this.snapRadius) ??
      relationalWallPoint(raw, undefined, this.allEntities(), this.state.doc.activeLevelId, this.snapRadius, this.footprints) : null
    const [x, z] = (snapped?.point ?? draftPoint(raw, undefined, this.state.settings, this.shiftDown).point)
    this.slabDrag.current = [x, z]
    this.snapLabel = snapped?.label ?? ''
    const rect = this.rectFromDrag(this.slabDrag)
    const valid = rect.w >= 0.5 && rect.d >= 0.5
    this.invalidReason = valid ? '' : '楼板尺寸至少为 0.5 × 0.5 m'
    if (rect.w > 0.15 && rect.d > 0.15) {
      this.buildSlabGhost(rect, valid)
    } else {
      this.clearGhost()
    }
    this.snapLabel = this.rectLabel(rect)
    this.hideSnapMarker()
    this.publishHint()
  }

  private rectLabel(rect: { w: number; d: number }) {
    const unit = this.state.settings.lengthUnit
    return formatLength(rect.w, unit) + ' × ' + formatLength(rect.d, unit)
  }

  private rectFromDrag(drag: SlabDrag) {
    const x1 = Math.min(drag.start[0], drag.current[0])
    const x2 = Math.max(drag.start[0], drag.current[0])
    const z1 = Math.min(drag.start[1], drag.current[1])
    const z2 = Math.max(drag.start[1], drag.current[1])
    return {
      x: (x1 + x2) / 2,
      z: (z1 + z2) / 2,
      w: round3(x2 - x1),
      d: round3(z2 - z1),
    }
  }

  private finishSlabDrag() {
    if (!this.slabDrag) return
    const rect = this.rectFromDrag(this.slabDrag)
    if (rect.w >= 0.5 && rect.d >= 0.5) {
      const entity = this.makeSlabEntityFromRect(rect)
      useEditor.getState().addEntity(entity, true)
      useRuntime.getState().toast('楼板已放置', 'success')
    }
    this.slabDrag = null
    this.clearGhost()
    this.hideSnapMarker()
    this.invalidReason = ''
    this.snapLabel = ''
    this.updateBaseHint()
    this.publishHint()
  }

  private measureSurface(event: PointerEvent, click: boolean) {
    this.updatePointer(event)
    this.raycaster.setFromCamera(this.pointer, this.rig.activeCamera)
    const roots = [...this.viewMap.values()].filter(v => v.group.visible).map(v => v.group)
    const hit = this.visibleHits(roots).find(i => i.object.visible && i.object instanceof THREE.Mesh)
    const snapped = hit && surfaceSnap(hit, this.rig.activeCamera, this.canvas.clientWidth, this.canvas.clientHeight, event.shiftKey,
      this.cutting ? this.section.plane.constant : Infinity)
    const point = snapped?.point ?? this.groundPointAt(event.clientX, event.clientY)
    if (!point) {
      this.hideSnapMarker()
      useRuntime.getState().setCursor(null)
      return
    }
    useRuntime.getState().setCursor([point.x,point.y,point.z])
    this.showSnapMarker([point.x,point.z], true)
    this.snapMarker.position.copy(point)
    this.snapLabel = snapped?.label ?? '楼层基面'
    if (click && (!this.spatialMeasure || this.measured)) {
      this.spatialMeasure = { start: point.clone(), current: point }
      this.measured = false
    } else if (this.spatialMeasure) {
      this.spatialMeasure.current = point
      this.updateMeasurementLabel()
      if (click) this.measured = true
    }
    this.updateBaseHint()
    this.publishHint()
  }

  private updateMeasurementLabel() {
    if (this.spatialMeasure) {
      const { start, current } = this.spatialMeasure
      this.snapLabel = spatialDistance(start, current, this.state.settings.lengthUnit)
      return
    }
    if (!this.measurement) return
    const { start, current } = this.measurement
    const fmt = (v: number) => formatLength(v, this.state.settings.lengthUnit)
    this.snapLabel = [fmt(dist2(start, current)), 'ΔX ' + fmt(current[0] - start[0]), 'ΔZ ' + fmt(current[1] - start[1])].join(' · ')
  }

  private measure(event: PointerEvent, click: boolean) {
    if (this.measured && !click) return
    if (!this.planActive) return this.measureSurface(event, click)
    const ground = this.groundPointAt(event.clientX, event.clientY)
    if (!ground) return
    const { point, label } = this.computeWallPoint([ground.x, ground.z])
    this.snapLabel = label
    this.showSnapMarker(point, true)
    if (click && (!this.measurement || this.measured)) {
      this.measurement = { start: point, current: point }
      this.measured = false
    } else if (this.measurement) {
      this.measurement.current = point
      this.updateMeasurementLabel()
      if (click) this.measured = true
    }
    this.updateBaseHint()
    this.publishHint()
  }

  private previewFixedRoom(x: number, y: number) {
    const ground = this.groundPointAt(x, y)
    if (!ground) return
    const { width, depth } = this.state.toolOptions.plan
    const { point: start } = this.computeWallPoint([ground.x, ground.z])
    this.fixedRoom = { start, current: [start[0] + width, start[1] + depth] }
    this.previewRoom(this.fixedRoom)
    this.showSnapMarker(start, !this.invalidReason)
  }

  private startPlanDrag(event: PointerEvent) {
    if (this.state.toolOptions.plan.fixedSize) {
      this.previewFixedRoom(event.clientX, event.clientY)
      this.planDrag = this.fixedRoom
      this.fixedRoom = null
      this.finishPlanDrag()
      return
    }
    const ground = this.groundPointAt(event.clientX, event.clientY)
    if (!ground) return
    const { point } = this.computeWallPoint([ground.x, ground.z])
    this.planDrag = { start: point, current: point }
    this.capturePointer(event)
    this.invalidReason = ''
    this.publishHint()
  }

  private updatePlanDrag(clientX: number, clientY: number) {
    if (!this.planDrag) return
    const ground = this.groundPointAt(clientX, clientY)
    if (!ground) return
    this.planDrag.current = this.computeWallPoint([ground.x, ground.z]).point
    this.previewRoom(this.planDrag)
  }

  private previewRoom(drag: SlabDrag) {
    const rect = this.rectFromDrag(drag)
    this.invalidReason = planPlacementError(rect, this.state.doc, this.state.toolOptions.wall.thickness) ?? ''
    const valid = !this.invalidReason
    this.snapLabel = this.rectLabel(rect)
    if (rect.w > 0.2 && rect.d > 0.2) {
      this.buildPlanGhost(rect, valid)
    } else {
      this.clearGhost()
    }
    this.hideSnapMarker()
    this.publishHint()
  }

  private finishPlanDrag() {
    if (!this.planDrag) return
    const rect = this.rectFromDrag(this.planDrag)
    const attempted = rect.w > 0.2 && rect.d > 0.2
    const error = planPlacementError(rect, this.state.doc, this.state.toolOptions.wall.thickness)
    if (attempted && !error) {
      const level = this.state.doc.levels.find((item) => item.id === this.state.doc.activeLevelId)
      if (level) {
        const entities = createPlanRoom(
          rect,
          level,
          this.state.doc,
          this.state.toolOptions,
          this.state.toolOptions.plan,
          isTopLevel(this.state.doc, level.id),
        )
        if (entities.length === 0) {
          useRuntime.getState().toast('这个位置已经有完整房间', 'info')
        } else {
          useEditor.getState().beginHistory('平面生成房间')
          useEditor.getState().addEntities(entities, false)
          useRuntime.getState().toast('已生成 ' + this.rectLabel(rect) + ' 房间', 'success')
        }
      }
    } else if (attempted && error) {
      useRuntime.getState().toast(error, 'warn')
    }
    this.planDrag = null
    this.clearGhost()
    this.hideSnapMarker()
    this.invalidReason = ''
    this.snapLabel = ''
    this.updateBaseHint()
    this.publishHint()
  }

  private buildPlanGhost(rect: { x: number; z: number; w: number; d: number }, valid: boolean) {
    const elevation = this.activeElevation()
    const thickness = this.state.toolOptions.wall.thickness
    const height = this.state.toolOptions.wall.height
    const material = valid ? GHOST_VALID_MATERIAL : GHOST_INVALID_MATERIAL
    const group = new THREE.Group()
    const floor = new THREE.Mesh(new THREE.BoxGeometry(rect.w, 0.06, rect.d), material)
    floor.position.set(rect.x, elevation + 0.03, rect.z)
    group.add(floor)
    const x0 = rect.x - rect.w / 2
    const x1 = rect.x + rect.w / 2
    const z0 = rect.z - rect.d / 2
    const z1 = rect.z + rect.d / 2
    const walls: [number, number, number, number, number, number][] = [
      [rect.w, height, thickness, rect.x, elevation + height / 2, z0],
      [rect.w, height, thickness, rect.x, elevation + height / 2, z1],
      [thickness, height, rect.d, x0, elevation + height / 2, rect.z],
      [thickness, height, rect.d, x1, elevation + height / 2, rect.z],
    ]
    for (const [w, h, d, x, y, z] of walls) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material)
      mesh.position.set(x, y, z)
      group.add(mesh)
    }
    const outline = new THREE.LineSegments(
      new THREE.EdgesGeometry(floor.geometry),
      valid ? PLAN_OUTLINE_VALID : PLAN_OUTLINE_INVALID,
    )
    outline.position.set(rect.x, elevation + 0.08, rect.z)
    outline.renderOrder = 6
    group.add(outline)
    const key = `plan|${rect.x.toFixed(3)}|${rect.z.toFixed(3)}|${rect.w.toFixed(3)}|${rect.d.toFixed(3)}|${thickness}|${height}|${valid}`
    this.setGhostRaw(group, key, true)
  }

  private refreshPreviewFromLastPointer() {
    if (!this.hasPointer) return
    const x = this.lastClient.x
    const y = this.lastClient.y
    if (this.state.tool === 'plan' && this.state.toolOptions.plan.fixedSize) this.previewFixedRoom(x, y)
    else if (this.state.tool === 'plan') this.updatePlanDrag(x, y)
    else if (this.state.tool === 'wall') this.updateWallPreview(x, y)
    else if (this.state.tool === 'path') this.updatePathPreview(x, y)
    else if (this.state.tool === 'object') this.updateObjectPreview(x, y)
    else if (this.state.tool === 'building') this.updateBuildingPreview(x, y)
    else if (this.state.tool === 'door' || this.state.tool === 'window') this.updateOpeningPreview(x, y)
    else if (this.state.tool === 'roof') this.updateRoofPreview(x, y)
  }

  private cancelDrafts() {
    this.invalidate()
    this.releasePointer()
    this.wallLengthText = ''
    this.wallTarget = null
    this.wallDraft = null
    this.pathDraft = null
    this.pathClosed = false
    this.slabDrag = null
    this.planDrag = null
    this.fixedRoom = null
    this.measurement = null
    this.spatialMeasure = null
    if (!this.planActive) this.drawing.canvas.hidden = true
    this.snapMarker.rotation.set(0, 0, 0)
    this.measured = false
    this.handleDrag = null
    this.handleDragHistory = false
    this.objectPreview = null
    this.openingPreview = null
    this.roofPreview = null
    this.invalidReason = ''
    this.snapLabel = ''
    this.clearDraftGroup()
    this.clearGhost()
    this.hideSnapMarker()
    if (this.simplifiedRoads.size) this.syncDocument()
    this.updateBaseHint()
    this.publishHint()
  }

  private finishDraftFromRightClick() {
    if (this.measurement || this.spatialMeasure) this.cancelDrafts()
    else if (this.wallDraft || this.pathDraft) this.finishDraft()
  }

  private finishDraft() {
    if (this.wallDraft) {
      this.wallLengthText = ''
      this.wallTarget = null
      this.wallDraft = null
      this.snapLabel = ''
      this.invalidReason = ''
      this.clearDraftGroup()
      this.clearGhost()
      this.hideSnapMarker()
      this.updateBaseHint()
      this.publishHint()
      return
    }
    if (!this.pathDraft) return
    const cleaned: Vec2[] = []
    for (const point of this.pathDraft) {
      const prev = cleaned[cleaned.length - 1]
      if (!prev || dist2(prev, point) > 0.04) cleaned.push([point[0], point[1]])
    }
    if (cleaned.length >= 3 && dist2(cleaned[0], cleaned[cleaned.length - 1]) < 0.06) {
      cleaned.pop()
    }
    if (cleaned.length < (this.pathClosed ? 3 : 2)) {
      useRuntime.getState().toast(this.pathClosed ? '闭合路径至少需要三个控制点' : '路径至少需要两个控制点', 'warn')
      return
    }
    const entity = this.makePathEntity(this.state.toolOptions.path.type, cleaned, this.pathClosed)
    const check = checkPathPlacement(entity, this.allEntities())
    if (!check.valid) {
      useRuntime.getState().toast(check.reason, 'warn')
      return
    }
    this.pathDraft = null
    this.pathClosed = false
    this.clearGhost()
    this.clearDraftGroup()
    this.hideSnapMarker()
    this.invalidReason = ''
    this.snapLabel = ''
    useEditor.getState().addEntity(entity, true)
    useRuntime.getState().toast(`${pathTypeName(entity.pathType)}已放置`, 'success')
    this.updateBaseHint()
    this.publishHint()
  }

  private placeObject() {
    const preview = this.objectPreview
    const model = this.activeModel
    if (!preview || !model) return
    if (!preview.valid) {
      useRuntime.getState().toast(preview.reason || '无法在此处放置', 'warn')
      return
    }
    const entity: ObjectEntity = {
      id: uid('obj'),
      kind: 'object',
      levelId: this.state.doc.activeLevelId,
      modelId: preview.modelId,
      offsetY: preview.offsetY || undefined,
      x: preview.x,
      z: preview.z,
      rot: preview.rot,
      scale: preview.scale,
      scaleX: preview.scaleX,
      scaleY: preview.scaleY,
      scaleZ: preview.scaleZ,
      autoOpening: preview.stairSnap ? true : undefined,
    }
    useEditor.getState().addEntity(entity, true)
    const status = openingStatus(useEditor.getState().doc, entity)
    if (status) useRuntime.getState().toast(status.text, status.pending ? 'warn' : 'success')
    this.objectPreview = null
    this.clearGhost()
    this.hideSnapMarker()
    this.snapLabel = ''
    this.invalidReason = ''
    this.updateBaseHint()
    this.publishHint()
  }

  private placeOpening() {
    const preview = this.openingPreview
    if (!preview) return
    if (!preview.valid) {
      useRuntime.getState().toast(preview.reason || '无法在此处放置门窗', 'warn')
      return
    }
    const isWindow = this.state.tool === 'window'
    const openings = this.state.toolOptions.openings
    const entity: OpeningEntity = {
      id: uid('opening'),
      kind: 'opening',
      type: isWindow ? 'window' : 'door',
      wallId: preview.wallId,
      offset: preview.offset,
      width: preview.width,
      height: preview.height,
      sill: preview.sill,
      style: isWindow ? openings.windowStyle : openings.doorStyle,
      ...(isWindow
        ? {}
        : {
            openAngle: clamp(openings.doorOpenAngle, -135, 135),
            hinge: openings.doorHinge,
          }),
    }
    useEditor.getState().addEntity(entity, true)
    this.openingPreview = null
    this.clearGhost()
    this.hideSnapMarker()
    this.snapLabel = ''
    this.invalidReason = ''
    this.updateBaseHint()
    this.publishHint()
  }

  private placeRoof() {
    const preview = this.roofPreview
    if (!preview) {
      useRuntime.getState().toast(this.invalidReason || '无法生成屋顶', 'warn')
      return
    }
    useEditor.getState().addEntity({ ...preview, id: uid('roof'), levelId: this.state.doc.activeLevelId }, true)
    this.roofPreview = null
    this.clearGhost()
    this.invalidReason = ''
    this.snapLabel = ''
    useRuntime.getState().toast('屋顶已生成，可在属性面板调整样式和坡度', 'success')
    this.updateBaseHint()
    this.publishHint()
  }

  private capturePointer(event: PointerEvent) {
    this.activePointerId = event.pointerId
    try {
      this.canvas.setPointerCapture(event.pointerId)
    } catch {
      // Pointer capture can fail for synthetic events; dragging still works via window-like canvas events.
    }
  }

  private releasePointer() {
    if (this.activePointerId === null) return
    try {
      this.canvas.releasePointerCapture(this.activePointerId)
    } catch {
      // ignore
    }
    this.activePointerId = null
  }

  private restoreDrag() {
    const start = this.dragStart
    this.dragStart = null
    if (start) useEditor.setState({ doc: start.doc, past: start.past, future: start.future, dirty: start.dirty, revision: start.revision })
  }

  private startHandleDrag(ref: HandleRef, event: PointerEvent) {
    const entity = this.state.doc.entities[ref.entityId]
    if (!entity) return
    this.handleDrag = { ref }
    this.dragStart = this.state
    this.handleDragHistory = false
    this.clearGhost()
    this.clearHover()
    this.capturePointer(event)
  }

  private updateHandleDrag(event: PointerEvent) {
    const drag = this.handleDrag
    if (!drag) return
    const entity = this.state.doc.entities[drag.ref.entityId]
    if (!entity) return
    const ground = this.groundPointAt(event.clientX, event.clientY)
    if (!ground) return
    this.shiftDown = event.shiftKey
    const raw: Vec2 = [ground.x, ground.z]
    if (drag.ref.handle === 'wall-endpoint' && entity.kind === 'wall' && drag.ref.end) {
      const snapped = this.computeWallHandlePoint(raw, entity.id)
      const old = entity[drag.ref.end]
      if (dist2(old, snapped.point) < 1e-8) return
      const error = useEditor.getState().editWall({ ...entity, [drag.ref.end]: snapped.point }, !this.handleDragHistory, this.dragStart?.doc)
      if (error) {
        this.invalidReason = error
        this.showSnapMarker(snapped.point, false)
        this.publishHint()
        return
      }
      this.handleDragHistory = true
      this.snapLabel = snapped.label
      this.invalidReason = ''
      if (snapped.label) this.showSnapMarker(snapped.point, true)
      else this.hideSnapMarker()
      this.publishHint()
    } else if (drag.ref.handle === 'path-point' && entity.kind === 'path' && typeof drag.ref.index === 'number') {
      const snapped = this.computePathPoint(raw, entity.pathType, entity.id)
      const index = drag.ref.index
      const points = entity.points.map((point) => [point[0], point[1]] as Vec2)
      if (!points[index]) return
      if (dist2(points[index], snapped.point) < 1e-8) return
      points[index] = snapped.point
      if (!this.handleDragHistory) {
        useEditor.getState().beginHistory('调整路径')
        this.handleDragHistory = true
      }
      useEditor.getState().updateEntity(entity.id, { points }, false)
      this.snapLabel = snapped.label
      this.invalidReason = ''
      if (snapped.label) this.showSnapMarker(snapped.point, true)
      else this.hideSnapMarker()
      this.publishHint()
    }
  }

  private finishHandleDrag() {
    const drag = this.handleDrag
    if (!drag) return
    this.handleDrag = null
    const entity = this.state.doc.entities[drag.ref.entityId]
    if (this.handleDragHistory && entity) {
      let result = { valid: true, reason: '' }
      if (entity.kind === 'wall') {
        result = checkWallEdit(entity, this.allEntities())
      } else if (entity.kind === 'path') {
        result = checkPathPlacement(entity, this.allEntities(), entity.id)
      }
      if (!result.valid) {
        this.restoreDrag()
        useRuntime.getState().toast(result.reason || '调整后的位置无效，已还原', 'warn')
      }
    }
    if (this.simplifiedRoads.size) this.syncDocument()
    this.dragStart = null
    this.handleDragHistory = false
    this.hideSnapMarker()
    this.snapLabel = ''
    this.invalidReason = ''
    this.refreshSelection()
    this.updateBaseHint()
    this.publishHint()
  }

  private startSlabDrag(event: PointerEvent) {
    const ground = this.groundPointAt(event.clientX, event.clientY)
    if (!ground) return
    const raw: Vec2 = [ground.x,ground.z]
    const [x, z] = (!event.shiftKey ? relationalWallPoint(raw,undefined,this.allEntities(),this.state.doc.activeLevelId,this.snapRadius,this.footprints)?.point : null) ??
      draftPoint(raw, undefined, this.state.settings, event.shiftKey).point
    this.slabDrag = { start: [x, z], current: [x, z] }
    this.capturePointer(event)
    this.invalidReason = ''
    this.publishHint()
  }

  private wallCandidate(raw: Vec2): { point: Vec2; label: string; error?: string } {
    const snap = this.computeWallPoint(raw)
    const origin = this.wallDraft?.points.at(-1)
    if (!origin || !this.wallLengthText) return snap
    const [distance, degrees] = this.wallLengthText.split('<')
    const length = parseValue(distance, this.state.settings.lengthUnit)
    if (!length || length < 0.25 || length > 1000) {
      return { point: origin, label: '', error: '请输入 250 mm 至 1000 m 的墙长' }
    }
    const angle = degrees === undefined ? wallAngle(origin, snap.point) : parseValue(degrees)
    if (angle === null) return { point: origin, label: '', error: '请输入方向角，0° 指向 +X，90° 指向 +Z' }
    return {
      point: endPoint(origin, length, angle),
      label: angle.toFixed(2) + '°',
    }
  }

  private onWallClick(event: Pick<PointerEvent, 'clientX' | 'clientY'>) {
    const ground = this.groundPointAt(event.clientX, event.clientY)
    if (!ground) return
    const snapped = this.wallCandidate([ground.x, ground.z])
    if (snapped.error) {
      useRuntime.getState().toast(snapped.error, 'warn')
      return
    }
    this.snapLabel = snapped.label
    if (!this.wallDraft) {
      this.wallDraft = { points: [snapped.point], createdIds: new Set(), historyStarted: false }
      this.refreshDraftMarkers()
      this.showSnapMarker(snapped.point, true)
      this.invalidReason = ''
      this.updateBaseHint()
      this.publishHint()
      return
    }
    const first = this.wallDraft.points[0]
    const last = this.wallDraft.points[this.wallDraft.points.length - 1]
    const closing = this.wallDraft.points.length >= 3 && dist2(snapped.point, first) < 1e-7
    if (!closing && dist2(snapped.point, last) < 0.03) return
    const check = checkWallPlacement(
      last,
      snapped.point,
      this.state.toolOptions.wall.thickness,
      this.state.doc.activeLevelId,
      this.allEntities(),
    )
    if (!check.valid) {
      useRuntime.getState().toast(check.reason, 'warn')
      return
    }
    if (!this.wallDraft.historyStarted) {
      useEditor.getState().beginHistory('绘制墙体')
      this.wallDraft.historyStarted = true
    }
    this.wallLengthText = ''
    this.wallTarget = null
    this.clearGhost()
    this.invalidReason = ''
    const wall = this.makeWallEntity(last, closing ? first : snapped.point)
    this.wallDraft.createdIds.add(wall.id)
    useEditor.getState().addEntity(wall, false)
    if (closing) {
      this.finishDraft()
      useRuntime.getState().toast('墙体已闭合', 'success')
    } else {
      this.wallDraft.points.push(snapped.point)
      this.refreshDraftMarkers()
      this.updateBaseHint()
      this.publishHint()
    }
    this.showSnapMarker(snapped.point, true)
  }

  private onPathClick(event: PointerEvent) {
    const ground = this.groundPointAt(event.clientX, event.clientY)
    if (!ground) return
    const type = this.state.toolOptions.path.type
    const snapped = this.computePathPoint([ground.x, ground.z], type)
    this.snapLabel = snapped.label
    if (!this.pathDraft) {
      this.pathClosed = false
      this.pathDraft = [snapped.point]
      this.refreshDraftMarkers()
      this.showSnapMarker(snapped.point, true)
      this.invalidReason = ''
      this.updateBaseHint()
      this.publishHint()
      return
    }
    if (snapped.label === '闭合路径') {
      this.pathClosed = true
      this.showSnapMarker(snapped.point, true)
      this.finishDraft()
      return
    }
    const last = this.pathDraft[this.pathDraft.length - 1]
    if (dist2(last, snapped.point) < 0.04) return
    this.pathDraft.push(snapped.point)
    this.refreshDraftMarkers()
    this.showSnapMarker(snapped.point, true)
    this.invalidReason = ''
    this.updateBaseHint()
    this.publishHint()
  }

  private onPointerDown = (event: PointerEvent) => {
    if (event.altKey) return
    this.invalidate()
    if (event.button !== 0) return
    this.canvas.focus()
    this.flushPointerMove()
    this.updatePointer(event)
    this.shiftDown = event.shiftKey
    if (this.transformControls.object && this.transformControls.axis) return
    const tool = this.state.tool
    if (tool === 'select') {
      this.clearGhost()
      this.hideSnapMarker()
      this.setHover(null)
      const handle = event.ctrlKey || event.metaKey ? null : this.pickHandle(event.clientX, event.clientY)
      if (handle) {
        this.startHandleDrag(handle, event)
        return
      }
      this.selectionDrag = {
        pointerId: event.pointerId,
        start: [event.clientX, event.clientY],
        current: [event.clientX, event.clientY],
        additive: event.ctrlKey || event.metaKey,
        moved: false,
      }
      try { this.canvas.setPointerCapture(event.pointerId) } catch { /* The pointer may already have been released. */ }
      return
    }
    if (tool === 'erase') {
      const picked = this.pickEntityAt(event.clientX, event.clientY)
      if (picked) {
        useEditor.getState().removeEntity(picked.entity.id, true)
        this.setHover(null)
        useRuntime.getState().toast('构件已删除', 'info')
      }
      return
    }
    if (tool === 'measure') return this.measure(event, true)
    if (tool === 'plan') {
      this.startPlanDrag(event)
      return
    }
    if (tool === 'wall') {
      this.onWallClick(event)
      return
    }
    if (tool === 'path') {
      this.onPathClick(event)
      return
    }
    if (tool === 'slab') {
      this.startSlabDrag(event)
      return
    }
    if (tool === 'object') {
      this.updateObjectPreview(event.clientX, event.clientY)
      this.placeObject()
      return
    }
    if (tool === 'building') {
      this.updateBuildingPreview(event.clientX, event.clientY)
      this.placeBuildingDraft()
      return
    }
    if (tool === 'door' || tool === 'window') {
      this.updateOpeningPreview(event.clientX, event.clientY)
      this.placeOpening()
      return
    }
    if (tool === 'roof') {
      this.updateRoofPreview(event.clientX, event.clientY)
      this.placeRoof()
    }
  }

  dragPlacement(event: PointerEvent, drop: boolean) {
    const rect = this.canvas.getBoundingClientRect()
    const {clientX:x,clientY:y} = event
    this.invalidate()
    if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom ||
      document.elementFromPoint(x,y) !== this.canvas) {
      if (this.hasPointer) this.onPointerLeave()
      return
    }
    this.updatePointer(event)
    this.shiftDown = event.shiftKey
    this.refreshPreviewFromLastPointer()
    if (!drop) return
    const tool = this.state.tool
    if (tool === 'object') this.placeObject()
    else if (tool === 'building') this.placeBuildingDraft()
    else if (tool === 'door' || tool === 'window') this.placeOpening()
    else if (tool === 'roof') this.placeRoof()
    this.onPointerLeave()
  }

  private onPointerMove = (event: PointerEvent) => {
    if ((event.altKey && !this.selectionDrag) || (event.buttons & 4) !== 0) {
      this.pendingPointerEvent = null
      return
    }
    this.pendingPointerEvent = event
    if (this.pointerMoveFrame) return
    this.pointerMoveFrame = window.requestAnimationFrame(() => {
      this.pointerMoveFrame = 0
      const pending = this.pendingPointerEvent
      this.pendingPointerEvent = null
      if (pending) this.processPointerMove(pending)
    })
  }

  private flushPointerMove() {
    if (this.pointerMoveFrame) {
      window.cancelAnimationFrame(this.pointerMoveFrame)
      this.pointerMoveFrame = 0
    }
    const pending = this.pendingPointerEvent
    this.pendingPointerEvent = null
    if (pending) this.processPointerMove(pending)
  }

  private processPointerMove = (event: PointerEvent) => {
    if (this.selectionDrag) {
      this.updateSelectionMarquee(event)
      return
    }
    if (event.altKey) return
    if (this.state.tool !== 'select' || this.handleDrag) this.invalidate()
    this.shiftDown = event.shiftKey
    const now = performance.now()
    if (this.state.tool === 'measure' && !this.planActive) {
      this.clearHover()
      return this.measure(event, false)
    }
    if (this.state.tool === 'object' && !this.planActive) {
      this.clearHover()
      this.updateObjectPreview(event.clientX, event.clientY)
      const p = this.snapMarker.position
      useRuntime.getState().setCursor(this.objectPreview ? [p.x, this.activeElevation() + this.objectPreview.offsetY, p.z] : null)
      return
    }
    if (now - this.lastCursorUpdate > 32) {
      this.lastCursorUpdate = now
      const hit = this.groundPointAt(event.clientX, event.clientY)
      useRuntime.getState().setCursor(hit ? [round3(hit.x), this.activeElevation(), round3(hit.z)] : null)
    }
    if (this.handleDrag) {
      this.updateHandleDrag(event)
      return
    }
    if (this.slabDrag) {
      this.updateSlabDrag(event)
      return
    }
    if (this.planDrag) {
      this.updatePointer(event)
      this.updatePlanDrag(event.clientX, event.clientY)
      return
    }
    this.updatePointer(event)
    const tool = this.state.tool
    if (tool === 'select') {
      this.clearGhost()
      this.hideSnapMarker()
      this.snapLabel = ''
      this.invalidReason = ''
      this.updateHover(event.clientX, event.clientY, false)
      this.publishHint()
      return
    }
    if (tool === 'erase') {
      this.clearGhost()
      this.hideSnapMarker()
      this.snapLabel = ''
      this.invalidReason = ''
      this.updateHover(event.clientX, event.clientY, true)
      this.publishHint()
      return
    }
    this.clearHover()
    if (tool === 'measure') return this.measure(event, false)
    if (tool === 'door' || tool === 'window') {
      this.updateOpeningPreview(event.clientX, event.clientY)
      return
    }
    const ground = this.groundPointAt(event.clientX, event.clientY)
    if (!ground) {
      this.clearGhost()
      this.hideSnapMarker()
      this.invalidReason = ''
      useRuntime.getState().setCursor(null)
      return
    }
    if (tool === 'plan') {
      if (this.state.toolOptions.plan.fixedSize) return this.previewFixedRoom(event.clientX, event.clientY)
      this.clearGhost()
      this.hideSnapMarker()
      this.invalidReason = ''
      this.snapLabel = ''
      this.publishHint()
    } else if (tool === 'wall') {
      this.updateWallPreview(event.clientX, event.clientY)
    } else if (tool === 'path') {
      this.updatePathPreview(event.clientX, event.clientY)
    } else if (tool === 'object') {
      this.updateObjectPreview(event.clientX, event.clientY)
    } else if (tool === 'building') {
      this.updateBuildingPreview(event.clientX, event.clientY)
    } else if (tool === 'roof') {
      this.updateRoofPreview(event.clientX, event.clientY)
    } else if (tool === 'slab' && !this.slabDrag) {
      this.clearGhost()
      this.hideSnapMarker()
      this.invalidReason = ''
      this.snapLabel = ''
      this.publishHint()
    }
  }

  private onPointerCancel = () => {
    this.pendingPointerEvent = null
    if (this.selectionDrag) this.cancelSelectionDrag()
    if (this.handleDrag && this.handleDragHistory) this.restoreDrag()
    this.cancelDrafts()
  }

  private onPointerUp = (event: PointerEvent) => {
    this.invalidate()
    if (this.activePointerId !== null && this.activePointerId !== event.pointerId) return
    this.flushPointerMove()
    if (this.finishSelectionDrag(event)) return
    if (this.slabDrag) {
      this.finishSlabDrag()
      this.releasePointer()
    }
    if (this.planDrag) {
      this.finishPlanDrag()
      this.releasePointer()
    }
    if (this.handleDrag) {
      this.finishHandleDrag()
      this.releasePointer()
    }
    this.activePointerId = null
  }

  private onPointerLeave = () => {
    if (this.slabDrag || this.planDrag || this.handleDrag || this.selectionDrag) return
    this.hasPointer = false
    this.fixedRoom = null
    this.openingPreview = null
    this.pendingPointerEvent = null
    this.clearGhost()
    this.hideSnapMarker()
    this.clearHover()
    if (!this.measured) this.snapLabel = ''
    this.invalidReason = ''
    this.publishHint()
    useRuntime.getState().setCursor(null)
  }

  private onDoubleClick = (event: MouseEvent) => {
    if (this.wallDraft || this.pathDraft) {
      this.finishDraft()
      return
    }
    if (this.state.tool === 'select') {
      const picked = this.pickEntityAt(event.clientX, event.clientY)
      if (picked) {
        if (picked.entity.kind === 'building') {
          useEditor.getState().enterBuilding(picked.entity.id)
        } else {
          useEditor.getState().select(picked.entity.id)
          window.requestAnimationFrame(() => this.focusSelection())
        }
      }
    }
  }

  private isTypingTarget(target: EventTarget | null) {
    if (!(target instanceof HTMLElement)) return false
    const tag = target.tagName.toLowerCase()
    return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (this.isTypingTarget(event.target) || event.isComposing || event.defaultPrevented) return
    this.invalidate()
    const key = event.key.toLowerCase()
    const ctrl = event.ctrlKey || event.metaKey
    if (handleEditShortcut(event,useEditor.getState(),()=>this.cancelDrafts())) return
    if (ctrl && key === 's') {
      event.preventDefault()
      window.dispatchEvent(new CustomEvent('civitas:save-project'))
      return
    }
    if (ctrl && key === 'o') {
      event.preventDefault()
      window.dispatchEvent(new CustomEvent('civitas:open-project'))
      return
    }
    if (ctrl || event.altKey) return
    if (this.wallDraft) this.flushPointerMove()
    if (this.wallDraft && this.hasPointer) {
      if (/^[0-9.,<>-]$/.test(key)) {
        event.preventDefault()
        const next = this.wallLengthText + key.replace(',', '.').replace('>', '<')
        if (/^\d{0,7}(?:\.\d{0,3})?(?:<-?\d{0,3}(?:\.\d{0,4})?)?$/.test(next)) this.wallLengthText = next
        this.refreshPreviewFromLastPointer()
        return
      }
      if (this.wallLengthText && ['backspace', 'escape', 'enter'].includes(key)) {
        event.preventDefault()
        if (key === 'enter') {
          this.onWallClick({ clientX: this.lastClient.x, clientY: this.lastClient.y })
          return
        } else this.wallLengthText = key === 'escape' ? '' : this.wallLengthText.slice(0, -1)
        this.refreshPreviewFromLastPointer()
        return
      }
    }
    if (key === 'escape') {
      event.preventDefault()
      if (useRuntime.getState().helpOpen) {
        useRuntime.getState().setHelpOpen(false)
        return
      }
      if (this.handleDrag) this.onPointerCancel()
      else if (this.selectionDrag) this.cancelSelectionDrag()
      else if (this.measurement || this.spatialMeasure || this.wallDraft || this.pathDraft || this.slabDrag || this.planDrag) this.cancelDrafts()
      else if (this.state.settings.planMode) useEditor.getState().patchSettings({ planMode: false })
      else if (this.state.buildingSession) {
        if (this.state.selectedIds.length) useEditor.getState().select(null)
        else if (this.state.tool !== 'select') useEditor.getState().setTool('select')
        else useEditor.getState().exitBuilding()
      } else if (this.state.tool !== 'select') useEditor.getState().setTool('select')
      else useEditor.getState().select(null)
      useRuntime.getState().setHelpOpen(false)
      return
    }
    if (key === 'enter') {
      event.preventDefault()
      this.finishDraft()
      return
    }
    if (key === 'backspace' || key === 'delete') {
      if (this.pathDraft) {
        event.preventDefault()
        this.pathDraft.pop()
        if (this.pathDraft.length === 0) {
          this.cancelDrafts()
        } else {
          this.refreshDraftMarkers()
          this.clearGhost()
          this.hideSnapMarker()
          this.updateBaseHint()
          this.publishHint()
        }
        return
      }
      if (this.wallDraft) {
        event.preventDefault()
        const created = [...this.wallDraft.createdIds]
        if (created.length > 0) {
          const lastId = created[created.length - 1]
          this.wallDraft.createdIds.delete(lastId)
          useEditor.getState().removeEntity(lastId, false)
          this.wallDraft.points.pop()
          this.refreshDraftMarkers()
          this.clearGhost()
          this.updateBaseHint()
          this.publishHint()
        } else if (this.wallDraft.points.length > 0) {
          this.wallDraft.points.pop()
          this.refreshDraftMarkers()
          if (this.wallDraft.points.length === 0) this.cancelDrafts()
        }
        return
      }
      if (this.state.selectedIds.length) {
        event.preventDefault()
        useEditor.getState().removeEntities(this.state.selectedIds, true)
      }
      return
    }
    if (key === 'r') {
      event.preventDefault()
      const selected = this.selectedEntity()
      if (
        selected &&
        (selected.kind === 'object' ||
          selected.kind === 'slab' ||
          selected.kind === 'roof' ||
          selected.kind === 'building')
      ) {
        useEditor.getState().beginHistory('旋转构件')
        useEditor
          .getState()
          .updateEntity(selected.id, { rot: selected.rot + Math.PI / 12 }, false)
      } else if (this.state.tool === 'object' || this.state.tool === 'building') {
        this.placementRotation += Math.PI / 12
        this.refreshPreviewFromLastPointer()
      }
      return
    }
    if (key === 'f') {
      event.preventDefault()
      this.focusSelection()
      return
    }
    if (key === '1') {
      this.setTransformMode('translate')
      return
    }
    if (key === '2') {
      this.setTransformMode('rotate')
      return
    }
    if (key === '?') {
      useRuntime.getState().setHelpOpen(!useRuntime.getState().helpOpen)
    }
  }

}

function round3(value: number) {
  return Math.round(value * 1000) / 1000
}

function pathTypeName(type: string) {
  if (type === 'road') return '城市道路'
  if (type === 'river') return '河流'
  if (type === 'bridge') return '桥梁'
  if (type === 'footpath') return '人行步道'
  return '围栏'
}
