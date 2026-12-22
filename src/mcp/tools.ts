import { validateArgument, type ArgumentSchema } from './arguments'
import { objectSize } from '../editor/objectSize'
import { auditDocumentStairs, stairOpening } from '../editor/circulation'
import { canLinkStair, openingStatus } from '../editor/stairOpenings'
import { isVisualStyle, VISUAL_STYLES } from '../editor/types'
import { invoke } from '@tauri-apps/api/core'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js'
import { STLExporter } from 'three/addons/exporters/STLExporter.js'
import { roofEdit } from '../editor/builders/roofs'
import { atomicEdit, createBlankDocument, inAtomicEdit, useEditor, uid } from '../editor/store'
import { BUILDING_TEMPLATES } from '../editor/buildings'
import { createSampleDocument, SAMPLE_VIEW } from '../editor/sample'
import { getEditorScene } from '../editor/engineRef'
import { useRuntime } from '../editor/runtime'
import { auditAutomationIds } from '../ui/automation'
import { bytesToBase64, isTauriHost } from '../editor/platform'
import { lightNames, parseRenderOptions, pngSize } from '../editor/cycles'
import { interiorViews } from '../editor/interiorViews'
import {
  getProjectPayload,
  buildExportScene,
  importModelFromBytes,
  parseProjectText,
  resetCurrentProjectPath,
  setCurrentProjectPath,
  type ExportFormat,
} from '../editor/fileIO'
import { CATALOG_MODELS, MODEL_MAP, getModel, getModelFootprints } from '../models/registry'
import { loadCustomAsset } from '../models/custom'
import { buildSceneContext } from '../ai/context'
import { executePlan, planShouldFocus } from '../ai/executor'
import { resolveColor } from '../editor/colors'
import { batchTypes, runBatch } from './batch'
import { boundsOf, findEntities, pointSchema, querySchema } from './spatial'
import { groupPlacementError, groupSelectionIds, transformEntity } from '../editor/groupTransform'
import { previewStairStack } from '../editor/stairStack'
import type { DimensionField } from '../editor/precision'
import type { AiAction, AiActionPlan, AiExecutionResult, AiRoomType } from '../ai/types'
import { ROOM_TYPE_LABELS } from '../ai/types'
import { completeLevelRooms, createPlanRoom, isTopLevel, planPlacementError, roomCompletionSummary } from '../editor/plan'
import { cutFloorOpening } from '../editor/slabHoles'
import { checkSlabHoles, moveSlabHoles } from '../editor/builders/slabs'
import {
  checkBuildingPlacement,
  checkObjectPlacement,
  moveWorktopItems,
  checkOpeningPlacement,
  checkPathPlacement,
} from '../editor/validation'
import { captureViewNames, captureViews } from '../editor/capture'
import { createOpeningEntity, createSlabEntity, createWallEntity } from '../editor/entityOps'
import { DOOR_STYLES, GRID_STEPS_MM, SLAB_STYLES, WINDOW_STYLES } from '../editor/types'
import type {
  BuildingTemplateId,
  EditorSettings,
  Entity,
  ModelDef,
  ObjectEntity,
  OpeningEntity,
  PathEntity,
  RoofEntity,
  RoofFinish,
  SlabEntity,
  SlabHole,
  SlabStyle,
  Vec2,
  WallEntity,
} from '../editor/types'

export interface McpToolSpec {
  name: string
  title: string
  description: string
  inputSchema: ArgumentSchema
}

type Args = Record<string, unknown>

const num = (value: unknown, fallback: number, min: number, max: number) => {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback
}

const str = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback)
const bool = (value: unknown, fallback = false) => (typeof value === 'boolean' ? value : fallback)

function getContext() {
  const state = useEditor.getState()
  const target = getEditorScene()?.getView().target ?? [0, 0, 0]
  return buildSceneContext(state.doc, state.doc.activeLevelId, [target[0], target[2]], state.selectedId)
}

function selectedPayload() {
  const state = useEditor.getState()
  const entity = state.selectedId ? state.doc.entities[state.selectedId] : null
  if (!entity) return null
  if (entity.kind === 'building') {
    return {
      id: entity.id,
      kind: entity.kind,
      levelId: entity.levelId,
      name: entity.name,
      templateId: entity.templateId,
      x: entity.x,
      z: entity.z,
      rot: entity.rot,
      width: entity.width,
      depth: entity.depth,
      floors: entity.floors,
      floorHeight: entity.floorHeight,
      interiorEntityCount: Object.keys(entity.interior.entities).length,
      displayName: entity.name,
    }
  }
  return {
    ...entity,
    displayName:
      entity.kind === 'object'
          ? objectModel(entity.modelId)?.name ?? entity.modelId
        : entity.kind === 'wall'
          ? '墙体'
          : entity.kind === 'path'
            ? '路径'
            : entity.kind,
  }
}

function sceneSummary() {
  const state = useEditor.getState()
  const counts: Record<string, number> = {}
  for (const entity of Object.values(state.doc.entities)) {
    counts[entity.kind] = (counts[entity.kind] ?? 0) + 1
  }
  return {
    projectName: state.doc.projectName,
    counts,
    activeLevelId: state.doc.activeLevelId,
    levels: state.doc.levels,
    selectedId: state.selectedId,
    selectedIds: state.selectedIds,
    revision: state.revision,
    tool: state.tool,
    dirty: state.dirty,
    settings: state.settings,
    buildingSession: state.buildingSession
      ? {
          buildingId: state.buildingSession.buildingId,
          name: state.buildingSession.name,
          mode: state.buildingSession.mode,
          floors: state.buildingSession.floors,
        }
      : null,
    history: {
      canUndo: state.past.length > 0,
      canRedo: state.future.length > 0,
      undo: state.past.slice(-6).map((entry) => entry.label),
      redo: state.future.slice(0, 6).map((entry) => entry.label),
    },
  }
}

function executeForMcp(
  actions: AiAction[],
  reply: string,
  allowDestructive = false,
): AiExecutionResult & { scene?: ReturnType<typeof sceneSummary> } {
  const plan: AiActionPlan = { reply, actions, mode: 'local' }
  const result = executePlan(plan, { allowDestructive })
  if (!inAtomicEdit() && result.ok && planShouldFocus(plan) && result.focusIds.length > 0 && getEditorScene()) {
    window.requestAnimationFrame(() => getEditorScene()?.focusEntityIds(result.focusIds))
  }
  return { ...result, scene: sceneSummary() }
}

function toolResult(payload: unknown, summary?: string) {
  return { ok: true, summary, data: payload, scene: sceneSummary() }
}

function errorResult(message: string) {
  return { ok: false, error: message, scene: sceneSummary() }
}

function entitySummary(entity: Entity) {
  const base: Record<string, unknown> = { id: entity.id, kind: entity.kind }
  if (entity.kind !== 'opening') base.levelId = entity.levelId
  else {
    const wall = useEditor.getState().doc.entities[entity.wallId]
    if (wall?.kind === 'wall') base.levelId = wall.levelId
  }
  if (entity.kind === 'object') {
    base.modelId = entity.modelId
    base.name = objectModel(entity.modelId)?.name ?? entity.modelId
    base.x = entity.x
    base.z = entity.z
    base.rot = entity.rot
    base.scale = entity.scale
    base.scaleX = entity.scaleX ?? 1
    base.scaleY = entity.scaleY ?? 1
    base.scaleZ = entity.scaleZ ?? 1
    base.offsetY = entity.offsetY ?? 0
  } else if (entity.kind === 'slab' || entity.kind === 'roof') {
    base.x = entity.x
    base.z = entity.z
    base.w = entity.w
    base.d = entity.d
    base.rot = entity.rot
    base.style = entity.style
    if (entity.kind === 'slab') base.holeCount = (entity.holes ?? []).length
  } else if (entity.kind === 'wall') {
    base.a = entity.a
    base.b = entity.b
    base.height = entity.height
    base.color = entity.color
  } else if (entity.kind === 'path') {
    base.pathType = entity.pathType
    base.style = entity.style
    base.points = entity.points
    base.width = entity.width
    base.closed = entity.closed
  } else if (entity.kind === 'building') {
    base.name = entity.name
    base.templateId = entity.templateId
    base.x = entity.x
    base.z = entity.z
    base.rot = entity.rot
    base.floors = entity.floors
    base.width = entity.width
    base.depth = entity.depth
  } else if (entity.kind === 'opening') {
    base.type = entity.type
    base.wallId = entity.wallId
    base.offset = entity.offset
    base.sill = entity.sill
    base.style = entity.style
    base.width = entity.width
    base.height = entity.height
    if (entity.type === 'door') {
      base.openAngle = entity.openAngle ?? 0
      base.hinge = entity.hinge ?? 'left'
    }
  }
  return base
}

function base64OfBytes(bytes: Uint8Array) {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

async function saveBytes(path: string, bytes: Uint8Array) {
  if (!isTauriHost()) throw new Error('文件写入仅支持桌面版。')
  await invoke('save_file', { path, base64Data: base64OfBytes(bytes) })
}

async function exportBytes(format: ExportFormat): Promise<{ bytes: Uint8Array; ext: string }> {
  const doc = useEditor.getState().doc
  const root = await buildExportScene(doc)
  if (root.children.length === 0) throw new Error('场景为空，无法导出。')
  if (format === 'glb' || format === 'gltf') {
    const exporter = new GLTFExporter()
    const result = await exporter.parseAsync(root, {
      binary: format === 'glb',
      onlyVisible: true,
      maxTextureSize: 2048,
    })
    if (format === 'glb') {
      if (!(result instanceof ArrayBuffer)) throw new Error('GLB 生成失败。')
      return { bytes: new Uint8Array(result), ext: 'glb' }
    }
    return { bytes: new TextEncoder().encode(JSON.stringify(result, null, 2)), ext: 'gltf' }
  }
  if (format === 'obj') {
    const text = new OBJExporter().parse(root)
    return { bytes: new TextEncoder().encode(text), ext: 'obj' }
  }
  const text = new STLExporter().parse(root, { binary: false }) as string
  return { bytes: new TextEncoder().encode(text), ext: 'stl' }
}

async function readFileBytes(path: string): Promise<ArrayBuffer> {
  if (!isTauriHost()) throw new Error('按路径读取文件仅支持桌面版。')
  const base64 = await invoke<string>('read_file_base64', { path })
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

function asPoint(value: unknown): Vec2 | null {
  if (!Array.isArray(value) || value.length < 2) return null
  const x = Number(value[0])
  const z = Number(value[1])
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null
  return [Math.min(280, Math.max(-280, x)), Math.min(280, Math.max(-280, z))]
}

function asVec3(value: unknown): [number, number, number] | null {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite)) return null
  return [value[0], value[1], value[2]]
}

function parseHoles(value: unknown): SlabHole[] | null {
  if (value === undefined) return null
  if (!Array.isArray(value) || value.length > 12) return null
  const holes: SlabHole[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') return null
    const input = entry as Args
    const x = Number(input.x)
    const z = Number(input.z)
    const w = Number(input.w ?? input.width)
    const d = Number(input.d ?? input.depth)
    if (![x, z, w, d].every((item) => Number.isFinite(item))) return null
    if (w < 0.2 || d < 0.2) return null
    holes.push({
      id: typeof input.id === 'string' && input.id.trim() ? input.id.trim().slice(0, 64) : uid('hole'),
      x: Math.min(400, Math.max(-400, x)),
      z: Math.min(400, Math.max(-400, z)),
      w: Math.min(40, w),
      d: Math.min(40, d),
      rot: Number.isFinite(Number(input.rot)) ? Number(input.rot) : 0,
    })
  }
  return holes
}

function levelIdFromArgs(args: Args): string {
  const state = useEditor.getState()
  return typeof args.levelId === 'string' &&
    state.doc.levels.some((level) => level.id === args.levelId)
    ? args.levelId
    : state.doc.activeLevelId
}

function findLevel(args: Args) {
  const state = useEditor.getState()
  if (typeof args.levelId === 'string') {
    return state.doc.levels.find((level) => level.id === args.levelId) ?? null
  }
  if (typeof args.index === 'number') {
    return state.doc.levels[args.index] ?? null
  }
  return state.doc.levels.find((level) => level.id === state.doc.activeLevelId) ?? null
}

function objectModel(modelId: string): ModelDef | null {
  const builtin = getModel(modelId)
  if (builtin) return builtin
  const asset = useEditor.getState().doc.customAssets.find((item) => item.id === modelId)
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

function objectFootprints(): Map<string, [number, number]> {
  const footprints = getModelFootprints()
  for (const asset of useEditor.getState().doc.customAssets) footprints.set(asset.id, asset.footprint)
  return footprints
}

function placeObject(modelId: string, x: number, z: number, rot: number, scale: number, scaleY = 1, offsetY?: number) {
  const state = useEditor.getState()
  const model = objectModel(modelId)
  if (!model) return { error: `未知 modelId：${modelId}` }
  offsetY ??= model.mountHeight ?? 0
  const check = checkObjectPlacement(
    model,
    x,
    z,
    rot,
    scale,
    state.doc.activeLevelId,
    Object.values(state.doc.entities),
    objectFootprints(),
    undefined, {scaleY, offsetY}, undefined, state.doc.levels,
  )
  if (!check.valid) return { error: `无法放置：${check.reason}` }
  const entity: ObjectEntity = {
    id: uid('obj'),
    kind: 'object',
    levelId: state.doc.activeLevelId,
    modelId,
    x,
    z,
    rot,
    scale,
    offsetY: offsetY || undefined,
    scaleY: scaleY === 1 ? undefined : scaleY,
  }
  state.beginHistory('放置模型')
  state.addEntity(entity, false)
  state.select(entity.id)
  return { entity }
}

interface EntityPatchOutcome {
  patch?: Record<string, unknown>
  error?: string
}

function buildEntityPatch(entity: Entity, args: Args): EntityPatchOutcome {
  const state = useEditor.getState()
  const entities = Object.values(state.doc.entities)
  const patch: Record<string, unknown> = {}
  const levelId =
    typeof args.levelId === 'string'
      ? state.doc.levels.some((level) => level.id === args.levelId)
        ? args.levelId
        : '__invalid__'
      : undefined
  if (levelId === '__invalid__') return { error: '未知 levelId。' }
  const rotation =
    args.rotDeg !== undefined
      ? (num(args.rotDeg, 0, -3600, 3600) * Math.PI) / 180
      : args.rot !== undefined
        ? num(args.rot, 0, -Math.PI * 20, Math.PI * 20)
        : undefined

  if (entity.kind === 'wall') {
    const a = args.a !== undefined ? asPoint(args.a) : entity.a
    const b = args.b !== undefined ? asPoint(args.b) : entity.b
    if (!a || !b) return { error: '墙体控制点必须是 [x, z]。' }
    if (typeof args.color === 'string' && !resolveColor(args.color)) return { error: '无法识别墙体颜色。' }
    const next: WallEntity = {
      ...entity,
      a,
      b,
      height: args.height !== undefined ? num(args.height, entity.height, 0.6, 8) : entity.height,
      thickness:
        args.thickness !== undefined ? num(args.thickness, entity.thickness, 0.06, 0.6) : entity.thickness,
      color: typeof args.color === 'string' ? resolveColor(args.color) ?? entity.color : entity.color,
      levelId: levelId ?? entity.levelId,
    }
    Object.assign(patch, {
      a: next.a,
      b: next.b,
      height: next.height,
      thickness: next.thickness,
      color: next.color,
      levelId: next.levelId,
    })
    return { patch }
  }

  if (entity.kind === 'opening') {
    const wall = state.doc.entities[entity.wallId]
    if (!wall || wall.kind !== 'wall') return { error: '门窗所属墙体不存在。' }
    if (levelId !== undefined && levelId !== wall.levelId) return { error: '门窗所在楼层由宿主墙决定。' }
    if (entity.type !== 'door' && (args.openAngle !== undefined || args.hinge !== undefined)) return { error: '仅门支持开启角度和铰链。' }
    const styles = entity.type === 'door' ? DOOR_STYLES : WINDOW_STYLES
    const style =
      typeof args.style === 'string' ? styles.find((item) => item.id === args.style) ?? null : null
    if (args.style !== undefined && !style) return { error: `未知门窗样式：${str(args.style)}` }
    const base = style ?? styles.find((item) => item.id === entity.style) ?? styles[0]
    const width = args.width !== undefined ? num(args.width, entity.width, 0.3, 8) : style ? base.width : entity.width
    const height =
      args.height !== undefined ? num(args.height, entity.height, 0.3, 4) : style ? base.height : entity.height
    const sill =
      entity.type === 'window'
        ? args.sill !== undefined
          ? num(args.sill, entity.sill, 0, 3)
          : style
            ? (base as { sill: number }).sill
            : entity.sill
        : 0
    const wallLength = Math.hypot(wall.b[0] - wall.a[0], wall.b[1] - wall.a[1])
    const offset =
      args.offset !== undefined
        ? num(args.offset, entity.offset, 0.1, wallLength - 0.1)
        : style
          ? Math.min(wallLength - width / 2 - 0.1, Math.max(width / 2 + 0.1, entity.offset))
          : entity.offset
    const check = checkOpeningPlacement(
      wall,
      offset,
      width,
      height,
      sill,
      entities.filter((item) => item.kind === 'opening'),
      entity.id,
    )
    if (!check.valid) return { error: check.reason }
    patch.offset = offset
    patch.width = width
    patch.height = height
    patch.sill = sill
    if (style) patch.style = style.id
    if (args.openAngle !== undefined) patch.openAngle = num(args.openAngle, 0, -135, 135)
    if (args.hinge === 'left' || args.hinge === 'right') patch.hinge = args.hinge
    return { patch }
  }

  if (entity.kind === 'object') {
    const x = args.x !== undefined ? num(args.x, entity.x, -280, 280) : entity.x
    const z = args.z !== undefined ? num(args.z, entity.z, -280, 280) : entity.z
    const rot = rotation ?? entity.rot
    const scale = args.scale !== undefined ? num(args.scale, entity.scale, 0.2, 8) : entity.scale
    const scaleX = args.scaleX !== undefined ? num(args.scaleX, entity.scaleX ?? 1, 0.001, 100) : (entity.scaleX ?? 1)
    const scaleZ = args.scaleZ !== undefined ? num(args.scaleZ, entity.scaleZ ?? 1, 0.001, 100) : (entity.scaleZ ?? 1)
    const offsetY = args.offsetY !== undefined ? num(args.offsetY, entity.offsetY ?? 0, -500, 500) : (entity.offsetY ?? 0)
    const scaleY =
      args.scaleY !== undefined ? num(args.scaleY, entity.scaleY ?? 1, 0.2, 6) : (entity.scaleY ?? 1)
    const nextLevelId = levelId ?? entity.levelId
    const model = objectModel(entity.modelId)
    if (model) {
      const moved = moveWorktopItems(entity, { ...entity, x, z, rot, scale, scaleX, scaleY, scaleZ, offsetY, levelId: nextLevelId }, entities)
      const check = checkObjectPlacement(
        model,
        x,
        z,
        rot,
        scale,
        nextLevelId,
        moved.size ? entities.map(e => moved.get(e.id) ?? e) : entities,
        objectFootprints(),
        entity.id, {scaleX, scaleY, scaleZ, offsetY}, undefined, state.doc.levels,
      )
      if (!check.valid) return { error: check.reason }
    }
    if (args.autoOpening !== undefined) {
      if (!canLinkStair(entity) || typeof args.autoOpening !== 'boolean') return { error: 'autoOpening 仅适用于跨层楼梯或扶梯，必须为布尔值。' }
      patch.autoOpening = args.autoOpening
    }
    Object.assign(patch, { x, z, rot, scale, offsetY: offsetY || undefined,
      scaleX: scaleX === 1 ? undefined : scaleX, scaleZ: scaleZ === 1 ? undefined : scaleZ, scaleY: scaleY === 1 ? undefined : scaleY, levelId: nextLevelId })
    return { patch }
  }

  if (entity.kind === 'slab') {
    const style = typeof args.style === 'string' ? args.style : ''
    if (style && !SLAB_STYLES.some((item) => item.id === style)) return { error: `未知楼板材质：${style}` }
    const x = args.x !== undefined ? num(args.x, entity.x, -280, 280) : entity.x
    const z = args.z !== undefined ? num(args.z, entity.z, -280, 280) : entity.z
    const w =
      args.width !== undefined
        ? num(args.width, entity.w, 0.3, 200)
        : args.w !== undefined
          ? num(args.w, entity.w, 0.3, 200)
          : entity.w
    const d =
      args.depth !== undefined
        ? num(args.depth, entity.d, 0.3, 200)
        : args.d !== undefined
          ? num(args.d, entity.d, 0.3, 200)
          : entity.d
    const rot = rotation ?? entity.rot
    const thickness =
      args.thickness !== undefined ? num(args.thickness, entity.thickness, 0.04, 1) : entity.thickness
    const holes = args.holes === undefined ? moveSlabHoles(entity, { x, z, rot }) : parseHoles(args.holes)
    if (args.holes !== undefined && !holes) return { error: 'holes 必须是 1..12 个有效矩形洞口。' }
    if (holes?.length) {
      const candidate: SlabEntity = { ...entity, x, z, w, d, rot, thickness, holes }
      const error = checkSlabHoles(candidate)
      if (error) return { error }
    }
    Object.assign(patch, {
      x,
      z,
      w,
      d,
      rot,
      thickness,
      style: (style || entity.style) as SlabStyle,
      levelId: levelId ?? entity.levelId,
    })
    if (args.holes !== undefined) patch.holes = holes ?? []
    return { patch }
  }

  if (entity.kind === 'roof') {
    const styles = ['gable', 'hip', 'flat', 'shed']
    const finishes = ['terracotta', 'slate', 'charcoal', 'copper', 'shingle']
    if (args.style !== undefined && !styles.includes(str(args.style))) return { error: '未知屋顶形式。' }
    if (args.finish !== undefined && !finishes.includes(str(args.finish))) return { error: '未知屋面材质。' }
    Object.assign(patch, roofEdit(entity, {
      x: args.x !== undefined ? num(args.x, entity.x, -280, 280) : entity.x,
      z: args.z !== undefined ? num(args.z, entity.z, -280, 280) : entity.z,
      w: args.width !== undefined ? num(args.width, entity.w, 0.5, 200) : args.w !== undefined ? num(args.w, entity.w, 0.5, 200) : undefined,
      d: args.depth !== undefined ? num(args.depth, entity.d, 0.5, 200) : args.d !== undefined ? num(args.d, entity.d, 0.5, 200) : undefined,
      rot: rotation ?? entity.rot,
      style: (str(args.style) || entity.style) as RoofEntity['style'],
      finish: (str(args.finish) || entity.finish) as RoofFinish,
      pitch: args.pitch !== undefined ? num(args.pitch, entity.pitch, 0, 70) : entity.pitch,
      eaveY: args.eaveY !== undefined ? num(args.eaveY, entity.eaveY, -10, 120) : undefined,
      overhang: args.overhang !== undefined ? num(args.overhang, entity.overhang, 0, 2) : entity.overhang,
      levelId: levelId ?? entity.levelId,
    }, state.doc.levels))
    return { patch }
  }

  if (entity.kind === 'path') {
    const next: PathEntity = {
      ...entity,
      points: Array.isArray(args.points) ? args.points.map(point => asPoint(point)!) : entity.points,
      width: args.width !== undefined ? num(args.width, entity.width, 0.1, 45) : entity.width,
      style: typeof args.style === 'string' ? args.style.slice(0, 30) : entity.style,
      sidewalk: args.sidewalk !== undefined ? bool(args.sidewalk, entity.sidewalk) : entity.sidewalk,
      lanes: args.lanes !== undefined ? (Number(args.lanes) === 4 ? 4 : 2) : entity.lanes,
      bridgeHeight:
        args.bridgeHeight !== undefined ? num(args.bridgeHeight, entity.bridgeHeight, 0.8, 20) : entity.bridgeHeight,
      railings: args.railings !== undefined ? bool(args.railings, entity.railings) : entity.railings,
      closed: args.closed !== undefined ? bool(args.closed, Boolean(entity.closed)) : entity.closed,
      levelId: levelId ?? entity.levelId,
    }
    if (next.closed && next.points.length < 3) return { error: '闭合路径至少需要 3 个控制点。' }
    const check = checkPathPlacement(next, entities, entity.id)
    if (!check.valid) return { error: check.reason }
    Object.assign(patch, {
      points: next.points,
      width: next.width,
      style: next.style,
      sidewalk: next.sidewalk,
      lanes: next.lanes,
      bridgeHeight: next.bridgeHeight,
      railings: next.railings,
      closed: next.closed,
      levelId: next.levelId,
    })
    return { patch }
  }

  if (entity.kind === 'building') {
    Object.assign(patch, {
      x: args.x !== undefined ? num(args.x, entity.x, -400, 400) : entity.x,
      z: args.z !== undefined ? num(args.z, entity.z, -400, 400) : entity.z,
      rot: rotation ?? entity.rot,
      levelId: levelId ?? entity.levelId,
    })
    if (patch.x !== entity.x || patch.z !== entity.z || patch.rot !== entity.rot || patch.levelId !== entity.levelId) {
      const check = checkBuildingPlacement({ ...entity, ...patch }, levelId ?? entity.levelId, entities, objectFootprints(), entity.id)
      if (!check.valid) return { error: check.reason }
    }
    if (typeof args.name === 'string') {
      if (!args.name.trim()) return { error: '建筑名称不能为空。' }
      patch.name = args.name.trim().slice(0, 60)
    }
    return { patch }
  }

  return { error: '不支持修改该构件。' }
}

function updateEntityFromArgs(args: Args, select = true) {
  const state = useEditor.getState()
  const id = str(args.id)
  const entity = state.doc.entities[id]
  if (!entity) return { error: `未找到构件：${id || '(空)'}` }
  const built = buildEntityPatch(entity, args)
  if (built.error || !built.patch) return { error: built.error ?? '没有可修改的字段。' }
  if (entity.kind === 'wall') {
    const error = state.editWall({ ...entity, ...built.patch }, true)
    if (error) return { error }
  } else {
    state.beginHistory('修改构件')
    state.updateEntity(id, built.patch, false)
  }
  if (select) state.select(id)
  return { id, patch: built.patch }
}

const viewportPoint: ArgumentSchema = { ...pointSchema, items: { type: 'number', minimum: 0, maximum: 1 } }

export const MCP_TOOLS: McpToolSpec[] = [
  {
    name: 'measure',
    title: '拾取构件与测距',
    description: 'Pick from live viewport [u,v] in 0..1 from top left. Returns entity ID and world [x,y,z] on visible geometry or active floor (always floor in plan). Add to for distance and delta in metres.',
    inputSchema: { type: 'object', required: ['from'], properties: { from: viewportPoint, to: viewportPoint } },
  },
  {
    name: 'find',
    title: '按位置和属性查找构件',
    description: 'Read plan bounds in metres across levels. Filter by rect or sort by distance from near / nearId. Uses axis-aligned footprint bounds, not mesh collisions. Returns ids, entities, total, offset and limit.',
    inputSchema: querySchema,
  },
  {
    name: 'select_entities',
    title: '多选与框选',
    description: 'Use exactly one of ids, all (active level), query (one find page), or viewport ([left,top,right,bottom] in 0..1). Last match becomes primary. Viewport is standalone only.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      ids: { type: 'array', items: { type: 'string' }, maxItems: 1000 },
      all: { type: 'boolean' },
      query: querySchema,
      viewport: { type: 'array', minItems: 4, maxItems: 4, items: { type: 'number', minimum: 0, maximum: 1 } },
      crossing: { type: 'boolean', description: 'Include partial viewport intersections.' },
      mode: { type: 'string', enum: ['replace','add','remove','toggle'] },
    } },
  },
  {
    name: 'transform_selection',
    title: '整体移动或旋转',
    description: 'Rotate selection about origin [x,z] (default plan bounds centre) then translate by dx,dz metres. Positive degrees rotate +X toward -Z. Openings move with their host walls.',
    inputSchema: { type: 'object', properties: {
      dx: { type: 'number', minimum: -1000, maximum: 1000 },
      dz: { type: 'number', minimum: -1000, maximum: 1000 },
      rotateByDeg: { type: 'number', minimum: -3600, maximum: 3600 },
      origin: pointSchema,
    } },
  },
  {
    name: 'clipboard',
    title: '复制、剪切或粘贴',
    description: 'Editor clipboard. Copy/cut includes host walls and openings. Paste on active level with optional [dx,dz] translation in metres.',
    inputSchema: { type: 'object', required: ['operation'], properties: {
      operation: { type: 'string', enum: ['copy','cut','paste'] }, offset: pointSchema,
    } },
  },
  {
    name: 'edit_dimension',
    title: '编辑尺寸标注',
    description: 'Edit wall length (fixed endpoint a/b), opening startGap/width/endGap, or slab/object sizeX/sizeZ in metres.',
    inputSchema: { type: 'object', required: ['id','field','metres'], properties: {
      id: { type: 'string' }, metres: { type: 'number', exclusiveMinimum: 0 },
      field: { type: 'string', enum: ['length','startGap','width','endGap','sizeX','sizeZ'] },
      fixed: { type: 'string', enum: ['a','b'] },
    } },
  },
  {
    name: 'plan_room',
    title: '按平面坐标绘制房间',
    description: 'Draw a precise rectangular room at centre x,z on active level. Share existing walls and use current set_plan_options defaults.',
    inputSchema: { type: 'object', required: ['x','z','width','depth'], properties: {
      x: { type: 'number', minimum: -400, maximum: 400 }, z: { type: 'number', minimum: -400, maximum: 400 },
      width: { type: 'number', minimum: 2, maximum: 200 }, depth: { type: 'number', minimum: 2, maximum: 200 },
    } },
  },
  {
    name: 'fill_floor',
    title: '按房间或下层轮廓铺板',
    description: 'Fill missing slabs on the active floor using enclosed rooms or the level below.',
    inputSchema: { type: 'object', required: ['source'], properties: {
      source: { type: 'string', enum: ['rooms','below'] },
    } },
  },
  {
    name: 'align_stair_stack',
    title: '预览或对齐跨层楼梯',
    description: 'Preview stair stack candidates. Set apply=true to add or align safe flights and report skipped levels.',
    inputSchema: { type: 'object', required: ['anchorId'], properties: {
      anchorId: { type: 'string' }, apply: { type: 'boolean', default: false },
    } },
  },
  {
    name: 'get_scene',
    title: '读取场景摘要',
    description:
      'Return active-level interiorViews (entity IDs for get_screenshot) and project summary: levels, counts, camera target, selected entity, detected rooms and optionally all entities. Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        includeEntities: { type: 'boolean', description: 'Include entity list (default false).' },
        includeCirculation: { type: 'boolean', description: 'Run read-only geometric stair connectivity, support, wall collision and 2 m headroom checks, including building interiors (default false).' },
        entityLimit: { type: 'integer', minimum: 1, maximum: 1000, description: 'Max entities to return (default 300, max 1000).' },
        entityOffset: { type: 'integer', minimum: 0, description: 'Skip this many filtered entities for pagination.' },
        levelId: { type: 'string', description: 'Only entities on this level (openings follow their wall).' },
        kind: { type: 'string', description: 'Only this entity kind: wall/opening/object/path/slab/roof/building.' },
        modelId: { type: 'string', description: 'Only objects with this catalog/custom model id.' },
      },
    },
  },
  {
    name: 'get_entity',
    title: '读取单个构件',
    description:
      'Return one entity by id with all editable fields, its level, floor openings when it is a wall, and its world bounds. Read-only.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: { id: { type: 'string' } },
    },
  },
  {
    name: 'list_ui_controls',
    title: '列出 UI 控件与 automation id',
    description:
      'Return every interactive control in the app with its Windows UIA automation id, role, accessible name, disabled state, scope/group and screen rect. Use these ids with UIA or an accessibility agent. Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        includeHidden: { type: 'boolean', description: 'Include controls without a visible box (default false).' },
        query: { type: 'string', description: 'Filter by automation id, name, role or group.' },
        limit: { type: 'number', description: 'Max controls to return (default 500, max 1000).' },
      },
    },
  },
  {
    name: 'list_models',
    title: '列出组件库',
    description: 'List available model IDs with names, category, footprint and placement rule. Use the returned id for place_model.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string' },
        query: { type: 'string', description: 'Match id, name or tag.' },
        placement: { type: 'string', enum: ['indoor', 'outdoor', 'on-road', 'on-water', 'any'] },
      },
    },
  },
  {
    name: 'get_selection',
    title: '读取当前选中构件',
    description: 'Return the selected entity and its editable fields.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'select_entity',
    title: '选中构件',
    description: 'Select an entity by id, or select the nearest entity with a given model id. Returns the selection.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        modelId: { type: 'string' },
        x: { type: 'number' },
        z: { type: 'number' },
        clear: { type: 'boolean', description: 'Clear the current selection instead.' },
      },
    },
  },
  {
    name: 'set_camera',
    title: '设置相机',
    description:
      'Move the live orbit camera. Use target/distance/azimuth/polar, an explicit eye + target point, top=true for a top-down plan view, or focusId to frame one entity.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
        eye: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
        distance: { type: 'number' },
        azimuth: { type: 'number' },
        polar: { type: 'number' },
        parallel: { type: 'boolean', description: 'Use parallel projection in the 3D viewport.' },
        top: { type: 'boolean', description: 'Switch to the near top-down plan view.' },
        preset: { type: 'string', enum: ['isometric','interior','restore'] },
        interiorId: { type: 'string', description: 'Object id from get_scene.interiorViews for preset=interior.' },
        focusId: { type: 'string', description: 'Frame this entity id with the camera.' },
      },
    },
  },
  {
    name: 'focus_selection',
    title: '聚焦当前选中',
    description: 'Frame the entire selection with the camera.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'set_transform_mode',
    title: '切换变换手柄',
    description: 'Switch the selected-object gizmo between translate and rotate.',
    inputSchema: {
      type: 'object',
      required: ['mode'],
      properties: { mode: { type: 'string', enum: ['translate', 'rotate'] } },
    },
  },
  {
    name: 'get_screenshot',
    title: '截取场景画面',
    description:
      'Capture a viewport JPEG/PNG or render an original-material PNG via local Blender (renderer=cycles). Use one temporary pose: interiorId from get_scene.interiorViews, eye/target, or orbit view. Returns the original camera after capture.',
    inputSchema: {
      type: 'object',
      properties: {
        renderer: { type:'string', enum:['viewport','cycles'] },
        interiorId: { type:'string', description:'Active-level furniture entity with an interior camera preset.' },
        visualStyle: { type:'string', enum:Object.keys(VISUAL_STYLES), description:'Temporary 3D viewport style. Omit for Cycles.' },
        lighting: { type:'string', enum:Object.keys(lightNames), description:'Cycles lighting preset.' },
        samples: { type:'integer', minimum:1, maximum:512 },
        device: { type:'string', enum:['auto','cpu'] },
        exposure: { type:'number', minimum:-3, maximum:3 },
        sunAzimuth: { type:'number', minimum:0, maximum:360, description:'Degrees clockwise from north (-Z).' },
        sunElevation: { type:'number', minimum:1, maximum:90, description:'Degrees above horizon.' },
        transparent: { type:'boolean', description:'Cycles RGBA, removing the sky and default ground only.' },
        maxSize: { type:'integer', minimum:160, maximum:3840, description:'Longest edge. Viewport caps at 2560 (default 1280). Cycles defaults to 1920.' },
        clean: { type: 'boolean', description: 'Hide selection boxes, gizmos and ghost previews (default false).' },
        format: { type: 'string', enum: ['jpeg','png'], description: 'JPEG by default. PNG preserves fine drawing lines.' },
        view: {
          type: 'object',
          properties: {
            target: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
            distance: { type: 'number' },
            azimuth: { type: 'number' },
            polar: { type: 'number' },
            parallel: { type: 'boolean' },
          },
        },
        eye: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
        target: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
        fov: { type: 'number', description: 'Vertical field of view in degrees (24-90).' },
      },
    },
  },
  {
    name: 'capture_views',
    title: '多角度查看场景',
    description:
      'Capture several labelled JPEG views of the scene or one entity for visual inspection. Pick preset views (overview/top/north/east/south/west/corners), an orbiting ring of N angles, or the current camera. Images come back as MCP image content; eye/target for each shot are included.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Frame this entity id (building, room wall, model…).' },
        x: { type: 'number' },
        y: { type: 'number' },
        z: { type: 'number' },
        views: {
          type: 'array',
          items: { type: 'string', enum: captureViewNames() },
          description: 'Preset viewpoints. Default: current + overview.',
        },
        ring: { type: 'integer', minimum: 2, maximum: 16, description: 'Capture N evenly spaced orbit views.' },
        elevation: { type: 'number', minimum: 4, maximum: 86, description: 'Ring camera elevation in degrees (default 30).' },
        distance: { type: 'number', description: 'Camera distance in metres; defaults to fit the target.' },
        maxSize: { type: 'number', description: 'Longest edge per image, default 1024.' },
        clean: { type: 'boolean', description: 'Hide selection/gizmo overlays (default true).' },
        includeCurrent: { type: 'boolean', description: 'Also capture the live viewport camera.' },
      },
    },
  },
  {
    name: 'build_villa',
    title: '建造别墅',
    description: 'Build and furnish a complete single-storey modern villa near the camera (or at centerX/centerZ), with optional pool, carport and garden.',
    inputSchema: {
      type: 'object',
      properties: {
        width: { type: 'number', minimum: 10, maximum: 30 },
        depth: { type: 'number', minimum: 6, maximum: 18 },
        centerX: { type: 'number' },
        centerZ: { type: 'number' },
        withPool: { type: 'boolean' },
        withCarport: { type: 'boolean' },
        withGarden: { type: 'boolean' },
      },
    },
  },
  {
    name: 'build_room',
    title: '建造房间',
    description: 'Build one enclosed, optionally furnished room with a door, window, floor and roof. Omit coordinates to auto-place on free land.',
    inputSchema: {
      type: 'object',
      properties: {
        roomType: { type: 'string', enum: ['living', 'bedroom', 'kitchen', 'dining', 'bathroom', 'office', 'generic'] },
        width: { type: 'number', minimum: 2.4, maximum: 22 },
        depth: { type: 'number', minimum: 2.4, maximum: 22 },
        centerX: { type: 'number' },
        centerZ: { type: 'number' },
        roof: { type: 'boolean' },
        furnish: { type: 'boolean' },
      },
    },
  },
  {
    name: 'add_wall',
    title: '绘制墙体',
    description:
      'Draw one parametric wall segment between two [x,z] points on the active (or given) level. Validates overlaps and water. Combine several calls through apply_actions for a single undo step.',
    inputSchema: {
      type: 'object',
      required: ['a', 'b'],
      properties: {
        id: { type: 'string', description: 'Optional stable id so later actions can reference this wall.' },
        a: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
        b: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
        height: { type: 'number', minimum: 0.6, maximum: 8 },
        thickness: { type: 'number', minimum: 0.06, maximum: 0.6 },
        color: { type: 'string', description: 'Hex color or Chinese/English wall color name.' },
        levelId: { type: 'string' },
      },
    },
  },
  {
    name: 'add_opening',
    title: '开出门窗',
    description:
      'Cut a door or window into an existing wall. Offset is measured from wall point A; omit it to centre the opening. Validates wall bounds, height and overlaps.',
    inputSchema: {
      type: 'object',
      required: ['wallId', 'openingType'],
      properties: {
        wallId: { type: 'string' },
        openingType: { type: 'string', enum: ['door', 'window'] },
        style: { type: 'string', description: 'Door style id (single/double/sliding/glass/garage) or window style id (standard/wide/picture/slim/small).' },
        offset: { type: 'number', description: 'Distance from wall point A in metres.' },
        width: { type: 'number' },
        height: { type: 'number' },
        sill: { type: 'number', description: 'Window sill height in metres.' },
        openAngle: { type: 'number', minimum: -135, maximum: 135, description: 'Door leaf angle; 0 = closed.' },
        hinge: { type: 'string', enum: ['left', 'right'] },
      },
    },
  },
  {
    name: 'add_slab',
    title: '绘制楼板',
    description:
      'Add a rectangular floor slab/platform at the active (or given) level. Optional holes cut real stair/atrium voids through the slab.',
    inputSchema: {
      type: 'object',
      required: ['x', 'z'],
      properties: {
        x: { type: 'number' },
        z: { type: 'number' },
        width: { type: 'number', minimum: 0.3, maximum: 200, description: 'Width along X (default 6).' },
        depth: { type: 'number', minimum: 0.3, maximum: 200, description: 'Depth along Z (default 4).' },
        rot: { type: 'number', description: 'Rotation in radians.' },
        rotDeg: { type: 'number', description: 'Rotation in degrees (overrides rot).' },
        thickness: { type: 'number', minimum: 0.04, maximum: 1 },
        style: { type: 'string', enum: SLAB_STYLES.map((item) => item.id) },
        levelId: { type: 'string' },
        holes: {
          type: 'array',
          maxItems: 12,
          description: 'World-space rectangular holes cut through the slab.',
          items: {
            type: 'object',
            required: ['x', 'z'],
            properties: {
              x: { type: 'number' },
              z: { type: 'number' },
              w: { type: 'number' },
              d: { type: 'number' },
              width: { type: 'number' },
              depth: { type: 'number' },
              rot: { type: 'number' },
            },
          },
        },
      },
    },
  },
  {
    name: 'cut_floor_opening',
    title: '楼板开洞 / 楼梯井',
    description:
      'Cut a rectangular opening through the slab above the active (or fromLevelId) level, or through all levels above for an elevator shaft. Pass objectId to use the model clear opening or its footprint when unspecified. Alternatively supply x/z/width/depth manually. Use levelId to cut a specific level.',
    inputSchema: {
      type: 'object',
      properties: {
        objectId: { type: 'string', description: 'Stair/escalator/elevator object id. Uses its local opening, scale, position, rotation and level.' },
        x: { type: 'number' },
        z: { type: 'number' },
        width: { type: 'number', minimum: 0.4, maximum: 40 },
        depth: { type: 'number', minimum: 0.4, maximum: 40 },
        rot: { type: 'number', description: 'Opening rotation in radians (world-space).' },
        levelId: { type: 'string', description: 'Cut exactly this level instead of the next level above.' },
        fromLevelId: { type: 'string', description: 'Source level for above/allAbove (default active level).' },
        allAbove: { type: 'boolean', description: 'Cut every level above the source level (elevator shaft).' },
      },
    },
  },
  {
    name: 'furnish_room',
    title: '布置房间',
    description: 'Furnish an existing enclosed room near the camera or at centerX/centerZ. Existing furniture is respected.',
    inputSchema: {
      type: 'object',
      properties: {
        roomType: { type: 'string', enum: ['living', 'bedroom', 'kitchen', 'dining', 'bathroom', 'office', 'generic'] },
        centerX: { type: 'number' },
        centerZ: { type: 'number' },
      },
    },
  },
  {
    name: 'place_model',
    title: '放置组件',
    description: 'Place a catalog or imported model. Provide x/z for custom models and offsetY placements. For catalog models, omit x/z to automatically find a legal spot (indoor objects go to the nearest room, vehicles to roads, boats to water).',
    inputSchema: {
      type: 'object',
      required: ['modelId'],
      properties: {
        modelId: { type: 'string' },
        x: { type: 'number' },
        z: { type: 'number' },
        rot: { type: 'number', description: 'Rotation in radians.' },
        scale: { type: 'number', minimum: 0.2, maximum: 8 },
        offsetY: { type: 'number', minimum: -500, maximum: 500, description: 'Height above the level in metres.' },
        scaleY: { type: 'number', minimum: 0.2, maximum: 6, description: 'Vertical-only scale (stairs/elevators can be stretched to floor height).' },
      },
    },
  },
  {
    name: 'draw_path',
    title: '绘制路径',
    description: 'Draw a road, river, bridge, footpath or fence. Omit points to auto-generate a gentle curve near the camera; a bridge with no points crosses the nearest river.',
    inputSchema: {
      type: 'object',
      required: ['pathType'],
      properties: {
        pathType: { type: 'string', enum: ['road', 'river', 'bridge', 'footpath', 'fence'] },
        style: { type: 'string', description: 'Fence: wood, metal, hedge, stone. Footpath: stone, gravel. Road: urban, stone.' },
        points: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 }, minItems: 2, maxItems: 24 },
        width: { type: 'number' },
        closed: { type: 'boolean' },
        sidewalk: { type: 'boolean' },
        lanes: { type: 'number', enum: [2, 4] },
        bridgeHeight: { type: 'number' },
        railings: { type: 'boolean' },
        length: { type: 'number' },
        curve: { type: 'number' },
        centerX: { type: 'number' },
        centerZ: { type: 'number' },
      },
    },
  },
  {
    name: 'add_pond',
    title: '开挖池塘',
    description: 'Create a natural closed pond.',
    inputSchema: {
      type: 'object',
      properties: {
        centerX: { type: 'number' },
        centerZ: { type: 'number' },
        radius: { type: 'number', minimum: 3, maximum: 32 },
      },
    },
  },
  {
    name: 'add_roof',
    title: '生成屋顶',
    description: 'Generate a roof for an existing room near the camera (or at x/z).',
    inputSchema: {
      type: 'object',
      properties: {
        x: { type: 'number' },
        z: { type: 'number' },
        style: { type: 'string', enum: ['gable', 'hip', 'flat', 'shed'] },
        finish: { type: 'string', enum: ['terracotta', 'slate', 'charcoal', 'copper', 'shingle'] },
        pitch: { type: 'number' },
      },
    },
  },
  {
    name: 'add_vegetation',
    title: '种植植被',
    description: 'Plant trees, bushes and flower beds around an area while avoiding buildings and roads.',
    inputSchema: {
      type: 'object',
      properties: {
        centerX: { type: 'number' },
        centerZ: { type: 'number' },
        radius: { type: 'number', minimum: 4, maximum: 45 },
        count: { type: 'number', minimum: 1, maximum: 20 },
      },
    },
  },
  {
    name: 'add_level',
    title: '新增楼层',
    description: 'Activate a new top storey. Inherit slab footprints and cut aligned stair openings by default.',
    inputSchema: { type: 'object', properties: {
      inheritSlabs: { type: 'boolean', default: true, description: 'Set false to start with a blank floor.' },
    } },
  },
  {
    name: 'set_active_level',
    title: '切换楼层',
    description: 'Set the active level by levelId or zero-based index.',
    inputSchema: {
      type: 'object',
      properties: { levelId: { type: 'string' }, index: { type: 'integer', minimum: 0 } },
    },
  },
  {
    name: 'update_level',
    title: '修改楼层',
    description: 'Rename a level or change its elevation. Identify the level by levelId or zero-based index.',
    inputSchema: {
      type: 'object',
      properties: {
        levelId: { type: 'string' },
        index: { type: 'integer', minimum: 0 },
        name: { type: 'string' },
        elevation: { type: 'number', minimum: -20, maximum: 300 },
      },
    },
  },
  {
    name: 'duplicate_level',
    title: '复制楼层平面',
    description:
      'Copy walls, doors/windows and slabs from one level to a new level above the top storey (same as the Plan panel\'s copy-to-new-floor). Optionally include furniture.',
    inputSchema: {
      type: 'object',
      properties: {
        levelId: { type: 'string' },
        index: { type: 'integer', minimum: 0 },
        withFurniture: { type: 'boolean' },
      },
    },
  },
  {
    name: 'delete_level',
    title: '删除楼层',
    description: 'Delete an empty level. Fails if the level still contains entities or it is the only level.',
    inputSchema: {
      type: 'object',
      properties: {
        levelId: { type: 'string' },
        index: { type: 'integer', minimum: 0 },
      },
    },
  },
  {
    name: 'complete_rooms',
    title: '补全闭合房间',
    description:
      'Detect closed wall loops on a level and add missing slabs, doors, windows or a top-storey roof according to the plan options (set_plan_options).',
    inputSchema: {
      type: 'object',
      properties: { levelId: { type: 'string' } },
    },
  },
  {
    name: 'set_plan_options',
    title: '设置平面补全选项',
    description: 'Set auto slab/door/window/roof behaviour used by complete_rooms and plan drawing.',
    inputSchema: {
      type: 'object',
      properties: {
        autoSlab: { type: 'boolean' },
        autoDoor: { type: 'boolean' },
        autoWindow: { type: 'boolean' },
        autoRoof: { type: 'boolean' },
      },
    },
  },
  {
    name: 'modify_selected',
    title: '修改选中构件',
    description:
      'Modify the primary selected entity: rotate by degrees, change wall color, move, scale, resize a slab/roof, change roof pitch/finish, or set a selected door open angle (-135..135, 0 = closed) and hinge side.',
    inputSchema: {
      type: 'object',
      properties: {
        rotateByDeg: { type: 'number' },
        color: { type: 'string', description: 'Hex color or Chinese/English wall color name.' },
        x: { type: 'number' },
        z: { type: 'number' },
        scale: { type: 'number' },
        height: { type: 'number' },
        width: { type: 'number' },
        depth: { type: 'number' },
        pitch: { type: 'number' },
        finish: { type: 'string', enum: ['terracotta', 'slate', 'charcoal', 'copper', 'shingle'] },
        openAngle: {
          type: 'number',
          minimum: -135,
          maximum: 135,
          description: 'Door leaf opening angle in degrees; 0 = closed, negative swings to the other side.',
        },
        hinge: { type: 'string', enum: ['left', 'right'], description: 'Door hinge side.' },
      },
    },
  },
  {
    name: 'update_entity',
    title: '编辑任意构件',
    description:
      'Edit any entity by id with kind-aware validation. Walls take a/b/height/thickness/color and move adjacent endpoints when joinWallEnds is enabled. Openings take style/offset/width/height/sill/openAngle/hinge; objects take x/z/offsetY/rot/scale/scaleX/scaleY/scaleZ; slabs take x/z/width/depth/rot/thickness/style/holes; roofs take dimensions/rot/style/finish/pitch/eaveY/overhang; paths take points/width/style/sidewalk/lanes/bridgeHeight/railings/closed; buildings take x/z/rot/name. Openings inherit levelId from the host wall.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string' },
        levelId: { type: 'string' },
        a: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
        b: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
        x: { type: 'number' },
        z: { type: 'number' },
        rot: { type: 'number', description: 'Rotation in radians.' },
        rotDeg: { type: 'number', description: 'Rotation in degrees (overrides rot).' },
        scale: { type: 'number' },
        offsetY: { type: 'number', minimum: -500, maximum: 500, description: 'Height above the level in metres.' },
        scaleX: { type: 'number', minimum: 0.001, maximum: 100 },
        scaleY: { type: 'number', minimum: 0.2, maximum: 6, description: 'Vertical-only scale for objects.' },
        autoOpening: { type: 'boolean', description: 'Link a flight to its upper slab. Turning off removes only its automatic cuts.' },
        scaleZ: { type: 'number', minimum: 0.001, maximum: 100 },
        width: { type: 'number' },
        height: { type: 'number' },
        depth: { type: 'number' },
        w: { type: 'number', description: 'Slab/roof width alias.' },
        d: { type: 'number', description: 'Slab/roof depth alias.' },
        thickness: { type: 'number' },
        color: { type: 'string' },
        style: { type: 'string' },
        finish: { type: 'string', enum: ['terracotta', 'slate', 'charcoal', 'copper', 'shingle'] },
        pitch: { type: 'number' },
        eaveY: { type: 'number' },
        overhang: { type: 'number' },
        offset: { type: 'number' },
        sill: { type: 'number' },
        openAngle: { type: 'number', minimum: -135, maximum: 135 },
        hinge: { type: 'string', enum: ['left', 'right'] },
        points: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 }, minItems: 2, maxItems: 40 },
        sidewalk: { type: 'boolean' },
        lanes: { type: 'number', enum: [2, 4] },
        bridgeHeight: { type: 'number' },
        railings: { type: 'boolean' },
        closed: { type: 'boolean' },
        name: { type: 'string', description: 'Building display name.' },
        holes: {
          type: 'array',
          maxItems: 12,
          description: 'Replace slab holes with these world-space rectangles (empty array removes holes).',
          items: {
            type: 'object',
            required: ['x', 'z'],
            properties: {
              id: { type: 'string' },
              x: { type: 'number' },
              z: { type: 'number' },
              w: { type: 'number' },
              d: { type: 'number' },
              width: { type: 'number' },
              depth: { type: 'number' },
              rot: { type: 'number' },
            },
          },
        },
      },
    },
  },
  {
    name: 'duplicate_selected',
    title: '复制选中构件',
    description: 'Duplicate the entire selection including hosted openings and select the copies.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'delete_entities',
    title: '批量删除构件',
    description: 'Delete one or more entities by id. Deleting a wall also removes its doors/windows. Undoable.',
    inputSchema: {
      type: 'object',
      required: ['ids'],
      properties: { ids: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 200 } },
    },
  },
  {
    name: 'delete_selected',
    title: '删除选中构件',
    description: 'Delete the entire selection including openings of deleted walls. Undoable.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'clear_level',
    title: '清空当前楼层',
    description: 'Delete all entities on the active level. Destructive: requires confirm=true.',
    inputSchema: {
      type: 'object',
      required: ['confirm'],
      properties: { confirm: { type: 'boolean', const: true } },
    },
  },
  {
    name: 'undo',
    title: '撤销',
    description: 'Undo one editor history step.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'redo',
    title: '重做',
    description: 'Redo one editor history step.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'focus_all',
    title: '全览场景',
    description: 'Frame the whole scene with the camera.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'set_quality',
    title: '设置画质',
    description: 'Set render quality (auto/high/balanced/low).',
    inputSchema: {
      type: 'object',
      required: ['quality'],
      properties: { quality: { type: 'string', enum: ['auto', 'high', 'balanced', 'low'] } },
    },
  },
  {
    name: 'list_building_templates',
    title: '建筑模板列表',
    description: 'List the built-in whole-building templates (villa, townhouse, office, tower) with size and floor count.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'place_building',
    title: '放置整栋建筑',
    description:
      'Place a whole building as one entity. It can be moved/rotated as a unit and entered for shell/interior editing. Optionally set floors, façade color, roof finish, window style, and auto-furnish/garden.',
    inputSchema: {
      type: 'object',
      required: ['templateId'],
      properties: {
        templateId: { type: 'string', enum: ['villa', 'townhouse', 'office', 'tower'] },
        x: { type: 'number' },
        z: { type: 'number' },
        rot: { type: 'number' },
        floors: { type: 'number', minimum: 1, maximum: 24 },
        wallColor: { type: 'string' },
        roofFinish: { type: 'string', enum: ['terracotta', 'slate', 'charcoal', 'copper', 'shingle'] },
        windowStyle: { type: 'string', enum: ['standard', 'wide', 'picture', 'slim', 'small'] },
        furnished: { type: 'boolean' },
        garden: { type: 'boolean' },
      },
    },
  },
  {
    name: 'place_skyline',
    title: '生成天际线',
    description:
      'Place a row of 3-8 whole buildings with varied tower heights around a centre point (defaults to the camera target). Same as the Buildings panel skyline button.',
    inputSchema: {
      type: 'object',
      properties: {
        count: { type: 'number', minimum: 3, maximum: 8 },
        centerX: { type: 'number' },
        centerZ: { type: 'number' },
      },
    },
  },
  {
    name: 'generate_city',
    title: '一键生成城市',
    description:
      'Generate a complete city district in one undo step: road grid, buildings, park/pond or plaza, street trees, lamps and cars. Presets: lakeside, downtown, garden, riverside.',
    inputSchema: {
      type: 'object',
      properties: {
        preset: { type: 'string', enum: ['lakeside', 'downtown', 'garden', 'riverside'] },
        size: { type: 'string', enum: ['small', 'medium', 'large'] },
        centerX: { type: 'number' },
        centerZ: { type: 'number' },
        furnished: { type: 'boolean' },
        streetTrees: { type: 'boolean' },
        streetLights: { type: 'boolean' },
        vehicles: { type: 'boolean' },
      },
    },
  },
  {
    name: 'furnish_building',
    title: '一键精装',
    description:
      'Furnish closed rooms automatically. With id, furnishes every floor inside that building; without id, furnishes the active level.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        maxFloors: { type: 'number', minimum: 1, maximum: 40 },
      },
    },
  },
  {
    name: 'landscape_building',
    title: '布置建筑庭院',
    description:
      'Add a front path, trees, flower beds, lamps, benches and (for office/tower) a plaza around the given building, avoiding roads and existing props.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: { id: { type: 'string' } },
    },
  },
  {
    name: 'enter_building',
    title: '进入建筑内部',
    description: 'Enter a building instance and switch the editor to its own floors (shell/interior editing).',
    inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
  },
  {
    name: 'exit_building',
    title: '退出建筑内部',
    description: 'Save the current building interior and return to the city scene.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'set_building_mode',
    title: '切换建筑编辑模式',
    description: 'Inside a building, switch between shell (walls/windows/doors/stairs) and interior (furniture) views.',
    inputSchema: {
      type: 'object',
      required: ['mode'],
      properties: { mode: { type: 'string', enum: ['shell', 'interior'] } },
    },
  },
  {
    name: 'set_visual_style',
    title: '设置画面风格',
    description: 'Switch the viewport display preset. See the style enum for all available modes.',
    inputSchema: {
      type: 'object',
      required: ['style'],
      properties: { style: { type: 'string', enum: Object.keys(VISUAL_STYLES) } },
    },
  },
  {
    name: 'apply_actions',
    title: '执行动作计划',
    description:
      `Atomic edit. Use standalone tool fields with type and optional as. Refer to new IDs via {"$ref":"alias","index":0}. clear_level needs allowDestructive=true. undo/redo must stand alone. Actions: ${batchTypes.join(', ')}.`,
    inputSchema: {
      type: 'object',
      required: ['actions'],
      additionalProperties: false,
      properties: {
        dryRun: { type: 'boolean', description: 'Validate against a private draft and discard it. IDs are provisional.' },
        ifRevision: { type: 'integer', minimum: 0, description: 'Reject if scene.revision changed since inspection.' },
        actions: { type: 'array', items: { type: 'object', required: ['type'], properties: {
          type: { type: 'string', enum: batchTypes }, as: { type: 'string' },
        } }, minItems: 1, maxItems: 24 },
        focus: { type: 'boolean', description: 'Frame surviving creations after commit (default true).' },
        allowDestructive: { type: 'boolean' },
      },
    },
  },
  {
    name: 'set_settings',
    title: '设置编辑器开关',
    description:
      'Change editor settings: snapping, grid, shadows, level isolation, roof visibility, plan mode, render quality and visual style.',
    inputSchema: {
      type: 'object',
      properties: {
        gridSnap: { type: 'boolean' },
        gridStepMm: { type: 'integer', enum: GRID_STEPS_MM },
        lengthUnit: { type: 'string', enum: ['mm', 'm'] },
        showDimensions: { type: 'boolean' },
        joinWallEnds: { type: 'boolean' },
        angleSnap: { type: 'boolean' },
        showGrid: { type: 'boolean' },
        showRoofs: { type: 'boolean' },
        isolateLevel: { type: 'boolean' },
        planMode: { type: 'boolean', description: 'Lock the top-down plan workspace on/off.' },
        planSite: { type: 'boolean', description: 'Show site paths, decking and outdoor components in plan.' },
        sectionHeight: { type:['number','null'], exclusiveMinimum:0, description:'Horizontal cut in metres above active level. Null clears the cut.' },
        shadows: { type: 'boolean' },
        quality: { type: 'string', enum: ['auto', 'high', 'balanced', 'low'] },
        lineWeight: { type: 'number', enum: [0.7, 1, 1.65] },
        visualStyle: { type: 'string', enum: Object.keys(VISUAL_STYLES) },
      },
    },
  },
  {
    name: 'set_project_name',
    title: '重命名项目',
    description: 'Set the project name shown in the top bar and saved into .civitas files.',
    inputSchema: {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string' } },
    },
  },
  {
    name: 'open_project',
    title: '打开项目文件',
    description: 'Load a .civitas/.json project from an absolute path, replacing the current document. Destructive: requires confirm=true.',
    inputSchema: {
      type: 'object',
      required: ['path', 'confirm'],
      properties: {
        path: { type: 'string' },
        confirm: { type: 'boolean', const: true },
      },
    },
  },
  {
    name: 'import_model',
    title: '导入 3D 模型',
    description:
      'Import a GLB/glTF/OBJ/STL file into the project custom catalog. Optionally place it immediately with x/z/rot/scale. Returns the custom modelId for later place_model calls.',
    inputSchema: {
      type: 'object',
      required: ['path'],
      properties: {
        path: { type: 'string' },
        name: { type: 'string', description: 'Optional display name; defaults to the file name.' },
        x: { type: 'number' },
        z: { type: 'number' },
        rot: { type: 'number' },
        scale: { type: 'number', minimum: 0.2, maximum: 8 },
      },
    },
  },
  {
    name: 'save_project',
    title: '保存项目',
    description: 'Save the current .civitas project to an absolute file path on this machine.',
    inputSchema: {
      type: 'object',
      required: ['path'],
      properties: { path: { type: 'string' } },
    },
  },
  {
    name: 'export_scene',
    title: '导出场景文件',
    description: 'Export the scene to an absolute file path as glb, gltf, obj or stl.',
    inputSchema: {
      type: 'object',
      required: ['format', 'path'],
      properties: {
        format: { type: 'string', enum: ['glb', 'gltf', 'obj', 'stl'] },
        path: { type: 'string' },
      },
    },
  },
  {
    name: 'new_project',
    title: '新建项目',
    description: 'Replace the current document with a blank or sample project. Destructive: requires confirm=true.',
    inputSchema: {
      type: 'object',
      required: ['confirm'],
      properties: {
        sample: { type: 'boolean' },
        confirm: { type: 'boolean', const: true },
      },
    },
  },
]

function runSingle(action: AiAction, reply: string, allowDestructive = false) {
  return executeForMcp([action], reply, allowDestructive)
}

const pathStyles: Record<PathEntity['pathType'], string[]> = {
  road: ['urban', 'stone'], bridge: ['urban'], river: ['river'],
  fence: ['wood', 'metal', 'hedge', 'stone'], footpath: ['stone', 'gravel'],
}

const editableFields: Record<Entity['kind'], string[]> = {
  wall: ['a','b','height','thickness','color','levelId'],
  opening: ['style','offset','width','height','sill','openAngle','hinge','levelId'],
  object: ['x','z','offsetY','rot','rotDeg','scale','scaleX','scaleY','scaleZ','autoOpening','levelId'],
  slab: ['x','z','width','depth','w','d','rot','rotDeg','thickness','style','holes','levelId'],
  roof: ['x','z','width','depth','w','d','rot','rotDeg','style','finish','pitch','eaveY','overhang','levelId'],
  path: ['points','width','style','sidewalk','lanes','bridgeHeight','railings','closed','levelId'],
  building: ['x','z','rot','rotDeg','name','levelId'],
}

function validateToolArgs(name: string, args: Args, strict = false) {
  const spec = MCP_TOOLS.find(tool => tool.name === name)
  if (!spec) return
  validateArgument(strict ? { ...spec.inputSchema, additionalProperties: false } : spec.inputSchema, args, name)
  if (name === 'update_entity' && !Object.keys(args).some(key => key !== 'id' && Object.hasOwn(spec.inputSchema.properties!, key))) {
    throw new Error('请至少指定一项构件属性。')
  }
  if (name !== 'get_scene' && args.levelId !== undefined && !findLevel(args)) throw new Error(`${name} 未知 levelId。`)
  const entity = name === 'update_entity' ? useEditor.getState().doc.entities[str(args.id)] : undefined
  if (entity?.kind) {
    const unsupported = Object.keys(args).filter(key => key !== 'id' && !editableFields[entity.kind].includes(key))
    if (unsupported.length) throw new Error(`${entity.kind} 不支持修改 ${unsupported.join(', ')}。`)
  }
  const pathType = name === 'draw_path' ? args.pathType as PathEntity['pathType']
    : entity?.kind === 'path' ? entity.pathType : undefined
  if (pathType && args.style !== undefined && !pathStyles[pathType].includes(str(args.style))) {
    throw new Error(`${name} 的 ${pathType} 样式可选值为 ${pathStyles[pathType].join(', ')}。`)
  }
  if (name === 'draw_path' && args.closed && Array.isArray(args.points) && args.points.length < 3) {
    throw new Error(`${name} 闭合路径至少需要 3 个控制点。`)
  }
}

export async function runMcpTool(name: string, args: Args): Promise<unknown> {
  try {
    validateToolArgs(name, args)
    switch (name) {
      case 'get_screenshot': {
        const engine = getEditorScene()
        if (!engine) return errorResult('场景尚未就绪。')
        const cycles = args.renderer === 'cycles'
        if (args.renderer !== undefined && !cycles && args.renderer !== 'viewport') return errorResult('未知 renderer。')
        if (args.visualStyle !== undefined && (typeof args.visualStyle !== 'string' || !isVisualStyle(args.visualStyle))) return errorResult('未知 visualStyle。')
        const visualStyle = typeof args.visualStyle === 'string' && isVisualStyle(args.visualStyle) ? args.visualStyle : undefined
        if (cycles && (visualStyle || (args.format !== undefined && args.format !== 'png'))) return errorResult('Cycles 使用模型原材质并输出 PNG。')
        if (cycles && (useEditor.getState().settings.planMode || useEditor.getState().settings.sectionHeight !== null)) {
          return errorResult('请返回未剖切的三维视图再渲染。')
        }
        if ([args.interiorId,args.eye,args.view].filter(v=>v!==undefined).length>1) return errorResult('请选择一个机位参数：interiorId、eye 或 view。')
        const interior = typeof args.interiorId === 'string' ? engine.interiorView(args.interiorId) : undefined
        if (args.interiorId !== undefined && !interior) return errorResult('未找到此室内机位，请从 get_scene 的 interiorViews 选择当前楼层构件。')
        if (!cycles && ['lighting','samples','device','exposure','sunAzimuth','sunElevation','transparent'].some(key => args[key] !== undefined)) {
          return errorResult('光照、采样、曝光、计算设备和透明背景需要 renderer="cycles"。')
        }
        if (!cycles && args.format !== undefined && !['jpeg','png'].includes(str(args.format))) return errorResult('截图格式应为 jpeg 或 png。')
        if (visualStyle && useEditor.getState().settings.planMode && !args.eye && !args.view) return errorResult('临时画面风格需要三维视图或指定机位。')
        const maxSize = Math.round(num(args.maxSize, 1280, 160, 2560))
        const view = args.view && typeof args.view === 'object' ? args.view as Args : null
        const eye = asVec3(args.eye)
        const target = asVec3(args.target)
        if (args.eye !== undefined && !eye || args.target !== undefined && !target || args.view !== undefined && (!view || Array.isArray(view))) {
          return errorResult('机位参数无效。')
        }
        if (target && !eye) return errorResult('target 需要与 eye 一起传入，环绕机位请使用 view.target。')
        const current = engine.getView()
        const focus = target ?? current.target
        if (eye && eye.every((v,i)=>v===focus[i])) return errorResult('相机与目标点不能重合。')
        if (view && ((view.target !== undefined && !asVec3(view.target)) ||
            ['distance','azimuth','polar'].some(key => view[key] !== undefined && !Number.isFinite(view[key])) ||
            (view.parallel !== undefined && typeof view.parallel !== 'boolean'))) return errorResult('环绕机位参数无效。')
        const customView = view
          ? {
              target: asVec3(view.target) ?? current.target,
              distance: num(view.distance, current.distance, 0.12, 480),
              azimuth: num(view.azimuth, current.azimuth, -Math.PI * 20, Math.PI * 20),
              polar: num(view.polar, current.polar, view.parallel === true ? 0 : 0.02, Math.PI - 0.02),
              parallel: bool(view.parallel),
            }
          : interior
        const pose = {
          view:customView, eye:eye ?? undefined, target:focus,
          fov: args.fov === undefined ? undefined : num(args.fov, 48, 24, 90),
        }
        if (cycles) {
          const options = parseRenderOptions(args,Boolean(interior || (!eye && !customView && useRuntime.getState().interiorId)))
          if (!isTauriHost()) return errorResult('Cycles 需要桌面版和本机 Blender。')
          const start = performance.now()
          const frame = engine.prepareRenderAt(options,pose)
          const png = await invoke<ArrayBuffer>('cycles_render',frame.packet)
          const size = pngSize(png)
          const elapsedMs = Math.round(performance.now()-start)
          return toolResult({
            renderer:'cycles', options, elapsedMs, mime:'image/png', ...size,
            images:[{label:'cycles-'+options.lighting,mime:'image/png',...size,eye:frame.eye,target:frame.target,data:bytesToBase64(new Uint8Array(png))}],
          }, `Cycles · ${size.width} × ${size.height} · ${(elapsedMs/1000).toFixed(1)} s`)
        }
        const shot = engine.capture({
          ...pose, visualStyle, maxSize,
          format: args.format === 'png' ? 'png' : 'jpeg',
          clean: bool(args.clean, false),
        })
        return toolResult({
          renderer:'viewport',
          mime: shot.mime,
          width: shot.width,
          height: shot.height,
          images: [
            {
              label: customView || eye ? 'custom' : 'current',
              mime: shot.mime,
              width: shot.width,
              height: shot.height,
              eye: shot.eye,
              target: shot.target,
              data: shot.base64,
            },
          ],
        })
      }
      case 'capture_views': {
        const shots = await captureViews({
          id: typeof args.id === 'string' ? args.id : undefined,
          x: args.x === undefined ? undefined : num(args.x, 0, -280, 280),
          y: args.y === undefined ? undefined : num(args.y, 0, -20, 300),
          z: args.z === undefined ? undefined : num(args.z, 0, -280, 280),
          views: Array.isArray(args.views) ? args.views.filter((item): item is string => typeof item === 'string') : undefined,
          ring: args.ring === undefined ? 0 : Math.round(num(args.ring, 0, 0, 16)),
          distance: args.distance === undefined ? undefined : num(args.distance, 30, 0.12, 480),
          elevation: args.elevation === undefined ? undefined : num(args.elevation, 30, 4, 86),
          maxSize: Math.round(num(args.maxSize, 1024, 160, 2560)),
          clean: bool(args.clean, true),
          includeCurrent: bool(args.includeCurrent),
        })
        const images = shots.shots.map((shot) => ({
          label: shot.label,
          mime: shot.mime,
          width: shot.width,
          height: shot.height,
          eye: shot.eye,
          target: shot.target,
          data: shot.data,
        }))
        return toolResult(
          { focus: shots.focus, count: images.length, images },
          `已生成 ${images.length} 个视角：${images.map((image) => image.label).join('、')}`,
        )
      }
      case 'open_project': {
        if (args.confirm !== true) return errorResult('打开项目会替换当前场景，需要 confirm=true。')
        const path = str(args.path)
        if (!path) return errorResult('必须提供绝对文件路径 path。')
        const before = useEditor.getState()
        const bytes = await readFileBytes(path)
        if (useEditor.getState().doc !== before.doc) return errorResult('读取期间工程已更改，请重新确认后再打开。')
        const { doc, view } = parseProjectText(new TextDecoder().decode(bytes))
        useEditor.getState().loadDocument(doc)
        setCurrentProjectPath(path)
        const engine = getEditorScene()
        if (engine) {
          if (view) engine.setView(view)
          else engine.focusAll()
        }
        return toolResult(
          { path, projectName: doc.projectName, levels: doc.levels.length, counts: sceneSummary().counts },
          `已打开「${doc.projectName}」`,
        )
      }
      case 'import_model': {
        const path = str(args.path)
        if (!path) return errorResult('必须提供模型文件绝对路径 path。')
        const before = useEditor.getState()
        const bytes = await readFileBytes(path)
        const fileName = path.split(/[\\/]/).pop() ?? 'imported-model.glb'
        const asset = await importModelFromBytes(fileName, bytes)
        const displayName = str(args.name).trim()
        if (displayName) asset.name = displayName.slice(0, 60)
        const loaded = await loadCustomAsset(asset)
        if (!loaded) return errorResult('模型解析成功，但加载到场景失败。')
        if (useEditor.getState().doc !== before.doc) return errorResult('导入期间工程已更改，请重试。')
        useEditor.getState().registerCustomAsset(asset)
        let placedId: string | null = null
        if (args.x !== undefined || args.z !== undefined) {
          const placed = placeObject(
            asset.id,
            num(args.x, 0, -270, 270),
            num(args.z, 0, -270, 270),
            num(args.rot, 0, -Math.PI * 20, Math.PI * 20),
            num(args.scale, 1, 0.2, 8),
          )
          if (placed.error) {
            return toolResult(
              {
                modelId: asset.id,
                name: asset.name,
                footprint: asset.footprint,
                height: asset.height,
                placed: false,
                warning: placed.error,
              },
              `已导入「${asset.name}」，但指定位置无法放置：${placed.error}`,
            )
          }
          placedId = placed.entity!.id
        }
        return toolResult(
          {
            modelId: asset.id,
            name: asset.name,
            footprint: asset.footprint,
            height: asset.height,
            placedId,
          },
          `已导入「${asset.name}」`,
        )
      }
      case 'save_project': {
        const path = str(args.path)
        if (!path) return errorResult('必须提供绝对文件路径 path。')
        const revision = useEditor.getState().revision
        const payload = getProjectPayload(getEditorScene())
        const bytes = new TextEncoder().encode(JSON.stringify(payload, null, 2))
        await saveBytes(path, bytes)
        const current = useEditor.getState().revision === revision
        if (current) {
          setCurrentProjectPath(path)
          useEditor.getState().markClean()
        }
        return toolResult({ path, bytes: bytes.byteLength, current }, `已保存项目到 ${path}`)
      }
      case 'export_scene': {
        const format = str(args.format) as ExportFormat
        const path = str(args.path)
        if (!['glb', 'gltf', 'obj', 'stl'].includes(format)) return errorResult('format 必须是 glb/gltf/obj/stl。')
        if (!path) return errorResult('必须提供绝对文件路径 path。')
        const exported = await exportBytes(format)
        await saveBytes(path, exported.bytes)
        return toolResult({ path, format, bytes: exported.bytes.length }, `已导出 ${format.toUpperCase()} 到 ${path}`)
      }
      case 'apply_actions': {
        if (args.ifRevision !== undefined && args.ifRevision !== useEditor.getState().revision) {
          return errorResult('场景版本已变化，请重新读取并检查计划。')
        }
        const actions = args.actions as Args[]
        const single = actions[0]
        const dryRun = bool(args.dryRun)
        if (actions.length === 1 && (single.type === 'undo' || single.type === 'redo')) {
          if (dryRun || single.as !== undefined) return errorResult('撤销/重做不支持 dryRun 或 as。')
          if (Object.keys(single).length !== 1) return errorResult('撤销/重做无需额外参数。')
          return dispatch(single.type, {})
        }
        const { steps, created, focusIds, warnings, focusAll } = runBatch(actions, bool(args.allowDestructive), (type, fields) => {
          validateToolArgs(type, fields, true)
          return dispatch(type, fields)
        }, dryRun)
        if (!dryRun && focusAll) getEditorScene()?.focusAll()
        else if (focusIds.length && args.focus !== false) getEditorScene()?.focusEntityIds(focusIds)
        const summary = dryRun ? '预检通过，未应用任何更改。' : steps.map(step => step.summary ?? step.type).join('；')
        return { ...toolResult({ steps, dryRun }, summary), created, focusIds, warnings }
      }
      default:
        return dispatch(name, args)
    }
  } catch (error) {
    return errorResult(error instanceof Error ? error.message : String(error))
  }
}

function dispatch(name: string, args: Args) {
  try {
    switch (name) {
      case 'get_scene': {
        const context = getContext()
        const includeEntities = bool(args.includeEntities)
        const limit = Math.round(num(args.entityLimit, 300, 1, 1000))
        const levelFilter = str(args.levelId)
        const kindFilter = str(args.kind)
        const modelFilter = str(args.modelId)
        const state = useEditor.getState()
        const levelOf = (entity: Entity): string | undefined => {
          if (entity.kind !== 'opening') return entity.levelId
          const wall = state.doc.entities[entity.wallId]
          return wall?.kind === 'wall' ? wall.levelId : undefined
        }
        const filtered = Object.values(state.doc.entities).filter((entity) => {
          if (kindFilter && entity.kind !== kindFilter) return false
          if (modelFilter && (entity.kind !== 'object' || entity.modelId !== modelFilter)) return false
          if (levelFilter && levelOf(entity) !== levelFilter) return false
          return true
        })
        const offset = num(args.entityOffset, 0, 0, filtered.length)
        const entities = includeEntities ? filtered.slice(offset, offset + limit).map(entitySummary) : undefined
        return toolResult({
          context,
          perf: useRuntime.getState().perf,
          render: getEditorScene()?.getRenderDiagnostics() ?? null,
          circulation: bool(args.includeCirculation) ? auditDocumentStairs(state.doc) : undefined,
          view: getEditorScene()?.getView() ?? null,
          cameraEye: getEditorScene()?.getCameraPosition() ?? null,
          interiorViews: state.doc.entityOrder.flatMap(id=>{
            const entity = state.doc.entities[id]
            if (entity.kind !== 'object' || entity.levelId !== state.doc.activeLevelId) return []
            const preset = interiorViews.find(v=>v.model === entity.modelId)
            return preset ? [{id, label:preset.label, modelId:entity.modelId}] : []
          }),
          selection: selectedPayload(),
          entities,
          entityTotal: filtered.length,
          entityLimit: limit,
          entityOffset: offset,
        })
      }
      case 'get_entity': {
        const id = str(args.id)
        const entity = useEditor.getState().doc.entities[id]
        if (!Object.hasOwn(useEditor.getState().doc.entities, id)) return errorResult(`未找到构件：${id || '(空)'}`)
        const payload = entitySummary(entity)
        if (entity.kind === 'wall') {
          Object.assign(payload, {
            openings: Object.values(useEditor.getState().doc.entities)
              .filter((item): item is OpeningEntity => item.kind === 'opening' && item.wallId === id)
              .map(entitySummary),
          })
        }
        return toolResult({
          entity: { ...entity, ...payload },
          bounds: getEditorScene()?.getEntityBounds(id) ?? null,
        })
      }
      case 'list_ui_controls': {
        const audit = auditAutomationIds({
          includeHidden: bool(args.includeHidden, false),
          query: str(args.query),
          limit: Math.round(num(args.limit, 500, 1, 1000)),
        })
        return toolResult({
          total: audit.total,
          interactive: audit.interactive,
          missing: audit.missing,
          duplicates: audit.duplicates,
          count: audit.controls.length,
          controls: audit.controls,
        })
      }
      case 'list_models': {
        const category = str(args.category).toLowerCase()
        const query = str(args.query).toLowerCase()
        const placement = str(args.placement)
        const models = CATALOG_MODELS.filter((model) => {
          if (category && model.category !== category) return false
          if (placement && model.placement !== placement) return false
          if (!query) return true
          return `${model.id} ${model.name} ${(model.tags ?? []).join(' ')}`.toLowerCase().includes(query)
        }).map((model) => ({
          id: model.id,
          name: model.name,
          category: model.category,
          tags: model.tags,
          footprint: model.footprint,
          height: model.height,
          stairs: model.stairs ? {rise:model.stairs.rise,risers:model.stairs.risers,going:model.stairs.going,clearWidth:model.stairs.clearWidth,opening:model.stairs.opening} : undefined,
          placement: model.placement,
          wallAlign: Boolean(model.wallAlign),
          mountHeight: model.mountHeight,
          exterior: model.exterior,
        }))
        const custom = useEditor.getState().doc.customAssets.filter(asset =>
          (!category || category === 'custom') && (!placement || placement === 'any') &&
          (!query || `${asset.id} ${asset.name}`.toLowerCase().includes(query))
        ).map((asset) => ({
          id: asset.id,
          name: asset.name,
          category: 'custom',
          footprint: asset.footprint,
          height: asset.height,
          placement: 'any',
        }))
        return toolResult({ models: [...models, ...custom], count: models.length + custom.length })
      }
      case 'measure': {
        const engine = getEditorScene()
        if (!engine) return errorResult('场景尚未就绪。')
        const from = engine.viewportPoint(args.from as Vec2)
        if (!from) return errorResult('起点未击中构件或楼层基面。')
        if (!args.to) return toolResult({ from })
        const to = engine.viewportPoint(args.to as Vec2)
        if (!to) return errorResult('终点未击中构件或楼层基面。')
        const delta = to.point.map((value, i) => value - from.point[i])
        return toolResult({ from, to, delta, distance: Math.hypot(...delta) })
      }
      case 'find': {
        const { page, ...meta } = findEntities(useEditor.getState().doc, args)
        return toolResult({ ...meta, entities: page.map(({ entity, bounds, distance }) =>
          ({ ...entitySummary(entity), bounds, distance })) })
      }
      case 'select_entities': {
        const state = useEditor.getState()
        if ([args.ids, args.all, args.query, args.viewport].filter(Boolean).length !== 1) {
          return errorResult('请指定 ids、all=true、query 或 viewport 中的一项。')
        }
        let ids: string[]
        if (args.viewport) {
          const engine = getEditorScene()
          if (!engine) return errorResult('场景尚未就绪。')
          ids = engine.viewportSelection(args.viewport as number[], bool(args.crossing))
        } else if (args.query) {
          ids = findEntities(state.doc, args.query as Args).ids
        } else if (args.all) {
          ids = state.doc.entityOrder.filter(id => {
            const entity = state.doc.entities[id]
            return entity.kind !== 'opening' && entity.levelId === state.doc.activeLevelId
          })
        } else ids = [...new Set(args.ids as string[])]
        if (ids.some(id => !Object.hasOwn(state.doc.entities, id))) return errorResult('选区包含不存在的构件。')
        if (args.mode === 'remove' || args.mode === 'toggle') {
          const matches = new Set(ids)
          const keep = state.selectedIds.filter(id => !matches.has(id))
          if (args.mode === 'toggle') keep.push(...ids.filter(id => !state.selectedIds.includes(id)))
          state.selectMany(keep)
        } else state.selectMany(ids, args.mode === 'add')
        return toolResult({ ids: useEditor.getState().selectedIds, selection: selectedPayload() })
      }
      case 'transform_selection': {
        const state = useEditor.getState()
        const source = state.doc.entities
        const ids = groupSelectionIds(state.selectedIds, source)
        if (!ids.length) return errorResult('当前没有选中的构件。')
        const dx = Number(args.dx ?? 0), dz = Number(args.dz ?? 0)
        const angle = Number(args.rotateByDeg ?? 0) * Math.PI / 180
        if (!dx && !dz && !angle) return errorResult('请指定移动距离或旋转角度。')
        const boxes = ids.map(id => boundsOf(state.doc, source[id]))
        const origin: Vec2 = args.origin as Vec2 ?? [
          (Math.min(...boxes.map(b => b[0])) + Math.max(...boxes.map(b => b[2]))) / 2,
          (Math.min(...boxes.map(b => b[1])) + Math.max(...boxes.map(b => b[3]))) / 2,
        ]
        const moved = ids.map(id => transformEntity(source[id], { dx, dz, angle, origin })!)
        const apply = () => {
          state.beginHistory('整体变换')
          state.transformEntities(moved, source)
          const doc = useEditor.getState().doc
          const error = groupPlacementError(Object.values(doc.entities), source, ids, objectFootprints(),
            doc.levels, entity => objectModel(entity.modelId))
          if (error) throw new Error(error)
        }
        if (inAtomicEdit()) apply()
        else atomicEdit('整体变换', apply)
        const doc = useEditor.getState().doc
        return toolResult({ ids, origin, changed: doc.entityOrder.filter(id => doc.entities[id] !== source[id]) })
      }
      case 'clipboard': {
        const state = useEditor.getState()
        if (args.operation === 'paste') {
          if (!state.clipboard?.entities.length) return errorResult('编辑器剪贴板为空。')
          state.pasteClipboard(args.offset as Vec2 | undefined)
        } else {
          if (!state.selectedIds.length) return errorResult('当前没有选中的构件。')
          if (args.offset) return errorResult('仅粘贴支持 offset。')
          if (args.operation === 'copy') state.copySelected()
          else state.cutSelected()
        }
        const next = useEditor.getState()
        return toolResult({ sourceIds: next.clipboard?.entities.map(e => e.id), selectedIds: next.selectedIds,
          pastedIds: next.doc.entityOrder.filter(id => !Object.hasOwn(state.doc.entities, id)) })
      }
      case 'edit_dimension': {
        const id = str(args.id)
        const error = useEditor.getState().editDimension(id, args.field as DimensionField, Number(args.metres),
          args.fixed === 'b' ? 'b' : 'a')
        if (error) return errorResult(error)
        return toolResult({ entity: entitySummary(useEditor.getState().doc.entities[id]) })
      }
      case 'plan_room': {
        const { doc, toolOptions, addEntities } = useEditor.getState()
        const level = doc.levels.find(l => l.id === doc.activeLevelId)!
        const rect = { x: Number(args.x), z: Number(args.z), w: Number(args.width), d: Number(args.depth) }
        const error = planPlacementError(rect, doc, toolOptions.wall.thickness)
        if (error) return errorResult(error)
        const entities = createPlanRoom(rect, level, doc, toolOptions, toolOptions.plan, isTopLevel(doc, level.id))
        if (entities.length) addEntities(entities)
        return toolResult({ ids: entities.map(e => e.id), sharedWalls: 4 - entities.filter(e => e.kind === 'wall').length })
      }
      case 'fill_floor': {
        const state = useEditor.getState()
        const result = args.source === 'below' ? state.fillFromBelow() : state.fillRooms()
        if (!result.slabs.length && result.warning) return errorResult(result.message)
        return toolResult({ ids: result.slabs.map(e => e.id), warning: result.warning }, result.message)
      }
      case 'align_stair_stack': {
        const state = useEditor.getState()
        const id = str(args.anchorId)
        const plan = previewStairStack(state.doc, id)
        if (plan.error) return errorResult(plan.error)
        const result = args.apply ? state.alignStairStack(id) : undefined
        return toolResult({ plan, result }, result?.message)
      }
      case 'get_selection':
        return toolResult({ selection: selectedPayload(), ids: useEditor.getState().selectedIds,
          clipboardCount: useEditor.getState().clipboard?.entities.length ?? 0 })
      case 'select_entity': {
        const state = useEditor.getState()
        if (bool(args.clear)) {
          state.select(null)
          return toolResult({ selection: null })
        }
        let target: Entity | null = null
        if (typeof args.id === 'string') {
          if (Object.hasOwn(state.doc.entities, args.id)) target = state.doc.entities[args.id]
        } else if (typeof args.modelId === 'string') {
          const near = [num(args.x, 0, -300, 300), num(args.z, 0, -300, 300)]
          target = Object.values(state.doc.entities)
            .filter((entity) => entity.kind === 'object' && entity.modelId === args.modelId)
            .sort((a, b) => {
              if (a.kind !== 'object' || b.kind !== 'object') return 0
              return (
                Math.hypot(a.x - near[0], a.z - near[1]) - Math.hypot(b.x - near[0], b.z - near[1])
              )
            })[0] ?? null
        }
        if (!target) return errorResult('没有找到匹配的构件。')
        state.select(target.id)
        return toolResult({ selection: selectedPayload() })
      }
      case 'set_camera': {
        const engine = getEditorScene()
        if (!engine) return errorResult('场景尚未就绪。')
        if (args.preset) {
          if (args.preset === 'interior') {
            const id = str(args.interiorId)
            if (!id || !engine.interiorView(id)) return errorResult('请指定有效的室内机位 interiorId。')
            engine.showInterior(id)
          } else if (args.preset === 'restore') engine.restoreOverview()
          else engine.isometricView()
          return toolResult({ view: engine.getView() })
        }
        if (typeof args.focusId === 'string') {
          if (!useEditor.getState().doc.entities[args.focusId]) return errorResult('未找到该构件。')
          engine.focusEntityIds([args.focusId])
          return toolResult({ view: engine.getView(), focusId: args.focusId })
        }
        if (bool(args.top)) {
          engine.topView()
        }
        const current = engine.getView()
        const target = asVec3(args.target) ?? current.target
        const eye = asVec3(args.eye)
        let distance = current.distance
        let azimuth = current.azimuth
        let polar = current.polar
        if (eye) {
          const dx = eye[0] - target[0]
          const dy = eye[1] - target[1]
          const dz = eye[2] - target[2]
          distance = Math.min(480, Math.max(0.12, Math.hypot(dx, dy, dz)))
          polar = Math.min(Math.PI - 0.02, Math.max(0.02, Math.acos(Math.max(-1, Math.min(1, dy / (Math.hypot(dx, dy, dz) || 1))))))
          azimuth = Math.atan2(dx, dz)
        }
        const view = {
          target,
          distance: eye ? distance : num(args.distance, current.distance, 0.12, 480),
          azimuth: eye ? azimuth : num(args.azimuth, current.azimuth, -Math.PI * 20, Math.PI * 20),
          polar: eye ? polar : num(args.polar, current.polar, bool(args.parallel, current.parallel ?? false) ? 0 : 0.02, Math.PI - 0.02),
          parallel: eye ? false : bool(args.parallel, current.parallel ?? false),
        }
        engine.setView(view)
        return toolResult({ view })
      }
      case 'focus_selection': {
        const engine = getEditorScene()
        if (!engine) return errorResult('场景尚未就绪。')
        if (!useEditor.getState().selectedId) return errorResult('当前没有选中的构件。')
        engine.focusSelection()
        return toolResult({ view: engine.getView(), selectedId: useEditor.getState().selectedId })
      }
      case 'set_transform_mode': {
        const engine = getEditorScene()
        if (!engine) return errorResult('场景尚未就绪。')
        const mode = str(args.mode, 'translate')
        if (mode !== 'translate' && mode !== 'rotate') return errorResult('mode 必须是 translate 或 rotate。')
        engine.setTransformMode(mode)
        return toolResult({ mode })
      }
      case 'build_villa':
        return runSingle(
          {
            type: 'build_villa',
            width: num(args.width, 16, 10, 30),
            depth: num(args.depth, 9, 6, 18),
            centerX: args.centerX === undefined ? undefined : num(args.centerX, 0, -260, 260),
            centerZ: args.centerZ === undefined ? undefined : num(args.centerZ, 0, -260, 260),
            withPool: bool(args.withPool),
            withCarport: bool(args.withCarport),
            withGarden: bool(args.withGarden, true),
          },
          'MCP build_villa',
        )
      case 'build_room': {
        const roomType = (
          typeof args.roomType === 'string' ? args.roomType : 'generic'
        ) as AiRoomType
        return runSingle(
          {
            type: 'build_room',
            roomType,
            width: num(args.width, 5, 2.4, 22),
            depth: num(args.depth, 4, 2.4, 22),
            centerX: args.centerX === undefined ? undefined : num(args.centerX, 0, -260, 260),
            centerZ: args.centerZ === undefined ? undefined : num(args.centerZ, 0, -260, 260),
            roof: bool(args.roof, true),
            furnish: bool(args.furnish, true),
          },
          `MCP build_room ${ROOM_TYPE_LABELS[roomType] ?? roomType}`,
        )
      }
      case 'add_wall': {
        const a = asPoint(args.a)
        const b = asPoint(args.b)
        if (!a || !b) return errorResult('墙体端点 a/b 必须是 [x, z]。')
        const state = useEditor.getState()
        const wall = createWallEntity({
          id: typeof args.id === 'string' ? args.id : undefined,
          a,
          b,
          height: args.height === undefined ? undefined : num(args.height, 3.2, 0.6, 8),
          thickness: args.thickness === undefined ? undefined : num(args.thickness, 0.16, 0.06, 0.6),
          color: typeof args.color === 'string' ? args.color : undefined,
          levelId: typeof args.levelId === 'string' ? args.levelId : undefined,
        })
        state.beginHistory('绘制墙体')
        state.addEntity(wall, false)
        state.select(wall.id)
        return toolResult(
          { id: wall.id, wall },
          `已绘制墙体（${Math.hypot(b[0] - a[0], b[1] - a[1]).toFixed(2)} m）`,
        )
      }
      case 'add_opening': {
        const openingType = str(args.openingType)
        if (openingType !== 'door' && openingType !== 'window') {
          return errorResult('openingType 必须是 door 或 window。')
        }
        const state = useEditor.getState()
        const opening = createOpeningEntity({
          wallId: str(args.wallId),
          openingType,
          style: typeof args.style === 'string' ? args.style : undefined,
          offset: args.offset === undefined ? undefined : num(args.offset, 0, 0.1, 80),
          width: args.width === undefined ? undefined : num(args.width, 1, 0.3, 8),
          height: args.height === undefined ? undefined : num(args.height, 2, 0.3, 4),
          sill: args.sill === undefined ? undefined : num(args.sill, 0.9, 0, 3),
          openAngle: args.openAngle === undefined ? undefined : num(args.openAngle, 0, -135, 135),
          hinge: args.hinge === 'right' ? 'right' : args.hinge === 'left' ? 'left' : undefined,
        })
        state.beginHistory('开出门窗')
        state.addEntity(opening, false)
        state.select(opening.id)
        return toolResult(
          { id: opening.id, opening },
          `已在墙体上开出${openingType === 'door' ? '门' : '窗'}（${opening.style}）`,
        )
      }
      case 'add_slab': {
        const state = useEditor.getState()
        const x = num(args.x, 0, -280, 280)
        const z = num(args.z, 0, -280, 280)
        const width = num(args.width, 6, 0.3, 200)
        const depth = num(args.depth, 4, 0.3, 200)
        const rot =
          args.rotDeg !== undefined
            ? (num(args.rotDeg, 0, -3600, 3600) * Math.PI) / 180
            : num(args.rot, 0, -Math.PI * 20, Math.PI * 20)
        const thickness = num(args.thickness, 0.2, 0.04, 1)
        const style = str(args.style, 'wood')
        const holes = args.holes === undefined ? undefined : parseHoles(args.holes) ?? undefined
        if (args.holes !== undefined && !holes) {
          return errorResult('holes 必须是 1..12 个有效矩形洞口。')
        }
        if (holes?.length) {
          const candidate: SlabEntity = {
            id: 'candidate',
            kind: 'slab',
            levelId: levelIdFromArgs(args),
            x,
            z,
            w: width,
            d: depth,
            rot,
            thickness,
            style: style as SlabStyle,
            holes,
          }
          const error = checkSlabHoles(candidate)
          if (error) return errorResult(error)
        }
        const slab = createSlabEntity({
          x,
          z,
          width,
          depth,
          rot,
          thickness,
          style,
          levelId: typeof args.levelId === 'string' ? args.levelId : undefined,
          holes,
        })
        state.beginHistory('绘制楼板')
        state.addEntity(slab, false)
        state.select(slab.id)
        const placed = useEditor.getState().doc.entities[slab.id] as SlabEntity
        return toolResult(
          { id: slab.id, slab: placed },
          placed.holes?.length
            ? `已绘制楼板（${slab.w} × ${slab.d} m，${placed.holes.length} 个洞口）`
            : `已绘制楼板（${slab.w} × ${slab.d} m）`,
        )
      }
      case 'cut_floor_opening': {
        const state = useEditor.getState()
        let cutInput: Parameters<typeof cutFloorOpening>[0]
        const objectId = str(args.objectId)
        if (objectId) {
          const entity = state.doc.entities[objectId]
          if (!entity || entity.kind !== 'object') return errorResult('objectId 必须指向一个楼梯/扶梯/电梯对象。')
          const status = openingStatus(state.doc, entity)
          if (status && !status.pending && !args.levelId && !bool(args.allAbove)) {
            return toolResult({ slabs: [], levels: [], holes: 0 }, status.text)
          }
          const model = objectModel(entity.modelId)
          if (!model) return errorResult('无法读取该对象的占地尺寸。')
          const definition=getModel(entity.modelId)
          const opening=definition ? stairOpening(entity,definition) : null
          cutInput = {
            x: opening?.x ?? entity.x,
            z: opening?.z ?? entity.z,
            width: opening?.w ?? objectSize(entity, model.footprint, model.height)[0],
            depth: opening?.d ?? objectSize(entity, model.footprint, model.height)[2],
            rot: entity.rot,
            levelId: typeof args.levelId === 'string' ? args.levelId : undefined,
            fromLevelId: entity.levelId,
            allAbove: bool(args.allAbove),
          }
        } else {
          if (
            args.x === undefined ||
            args.z === undefined ||
            args.width === undefined ||
            args.depth === undefined
          ) {
            return errorResult('需要 objectId，或同时提供 x/z/width/depth。')
          }
          cutInput = {
            x: num(args.x, 0, -400, 400),
            z: num(args.z, 0, -400, 400),
            width: num(args.width, 3, 0.4, 40),
            depth: num(args.depth, 3, 0.4, 40),
            rot: args.rot === undefined ? 0 : num(args.rot, 0, -Math.PI * 2, Math.PI * 2),
            levelId: typeof args.levelId === 'string' ? args.levelId : undefined,
            fromLevelId: typeof args.fromLevelId === 'string' ? args.fromLevelId : undefined,
            allAbove: bool(args.allAbove),
          }
        }
        const result = cutFloorOpening(cutInput)
        if ('error' in result) return errorResult(result.error)
        if (!result.holes) return toolResult(result, '已有洞口覆盖该位置，无需重复开洞。')
        const levelNames = result.levels
          .map((id) => useEditor.getState().doc.levels.find((level) => level.id === id)?.name ?? id)
          .join('、')
        return toolResult(
          result,
          `已在 ${levelNames} 开洞（${result.slabs.length} 块楼板，尺寸 ${cutInput.width.toFixed(2)} × ${cutInput.depth.toFixed(2)} m）`,
        )
      }
      case 'furnish_room': {
        const roomType = (
          typeof args.roomType === 'string' ? args.roomType : 'living'
        ) as AiRoomType
        return runSingle(
          {
            type: 'furnish_room',
            roomType,
            centerX: args.centerX === undefined ? undefined : num(args.centerX, 0, -260, 260),
            centerZ: args.centerZ === undefined ? undefined : num(args.centerZ, 0, -260, 260),
          },
          'MCP furnish_room',
        )
      }
      case 'place_model': {
        const modelId = str(args.modelId)
        const x = args.x === undefined ? undefined : num(args.x, 0, -270, 270)
        const z = args.z === undefined ? undefined : num(args.z, 0, -270, 270)
        const rot = num(args.rot, 0, -Math.PI * 20, Math.PI * 20)
        const scale = num(args.scale, 1, 0.2, 8)
        const scaleY = num(args.scaleY, 1, 0.2, 6)
        const offsetY = num(args.offsetY, 0, -500, 500)
        if (args.offsetY !== undefined) {
          const center = getEditorScene()?.getView().target ?? [0,0,0]
          const result = placeObject(modelId, x ?? center[0], z ?? center[2], rot, scale, scaleY, offsetY)
          if (!result.entity) return errorResult(result.error)
          return toolResult({ id: result.entity.id, entity: result.entity })
        }
        if (MODEL_MAP.has(modelId)) {
          const result = runSingle(
            {
              type: 'place_model',
              modelId,
              x,
              z,
              rot,
              scale,
              scaleY,
            },
            `MCP place_model ${modelId}`,
          )
          if (scaleY !== 1 && result.ok && result.focusIds[0]) {
            result.summary = `${result.summary ?? ''}（高度缩放 ${scaleY.toFixed(2)}）`
          }
          return result
        }
        if (useEditor.getState().doc.customAssets.some((asset) => asset.id === modelId)) {
          const target = getEditorScene()?.getView().target ?? [0, 0, 0]
          const spot: [number, number] = [x ?? target[0], z ?? target[2]]
          const placed = placeObject(modelId, spot[0], spot[1], rot, scale, scaleY)
          if (placed.error) return errorResult(placed.error)
          return toolResult({ id: placed.entity!.id, custom: true, entity: placed.entity })
        }
        return errorResult(`未知 modelId：${modelId}`)
      }
      case 'draw_path': {
        const pathType = str(args.pathType) as 'road' | 'river' | 'bridge' | 'footpath' | 'fence'
        if (!['road', 'river', 'bridge', 'footpath', 'fence'].includes(pathType)) {
          return errorResult('pathType 必须是 road/river/bridge/footpath/fence。')
        }
        const points = args.points as Vec2[] | undefined
        return runSingle(
          {
            type: 'draw_path',
            pathType,
            points,
            style: str(args.style) || undefined,
            width: args.width === undefined ? undefined : num(args.width, 6, 0.1, 40),
            closed: bool(args.closed),
            sidewalk: args.sidewalk === undefined ? undefined : bool(args.sidewalk),
            lanes: args.lanes === 4 ? 4 : args.lanes === 2 ? 2 : undefined,
            bridgeHeight: args.bridgeHeight === undefined ? undefined : num(args.bridgeHeight, 2.6, 0.8, 20),
            railings: args.railings === undefined ? undefined : bool(args.railings),
            length: args.length === undefined ? undefined : num(args.length, 20, 4, 90),
            curve: args.curve === undefined ? undefined : num(args.curve, 0, -20, 20),
            centerX: args.centerX === undefined ? undefined : num(args.centerX, 0, -260, 260),
            centerZ: args.centerZ === undefined ? undefined : num(args.centerZ, 0, -260, 260),
          },
          `MCP draw_path ${pathType}`,
        )
      }
      case 'add_pond':
        return runSingle(
          {
            type: 'add_pond',
            centerX: args.centerX === undefined ? undefined : num(args.centerX, 0, -260, 260),
            centerZ: args.centerZ === undefined ? undefined : num(args.centerZ, 0, -260, 260),
            radius: num(args.radius, 9, 3, 32),
          },
          'MCP add_pond',
        )
      case 'add_roof':
        return runSingle(
          {
            type: 'add_roof',
            x: args.x === undefined ? undefined : num(args.x, 0, -270, 270),
            z: args.z === undefined ? undefined : num(args.z, 0, -270, 270),
            style: typeof args.style === 'string' ? (args.style as 'gable' | 'hip' | 'flat' | 'shed') : undefined,
            finish: typeof args.finish === 'string' ? (args.finish as 'terracotta' | 'slate' | 'charcoal' | 'copper' | 'shingle') : undefined,
            pitch: args.pitch === undefined ? undefined : num(args.pitch, 28, 0, 65),
          },
          'MCP add_roof',
        )
      case 'add_vegetation':
        return runSingle(
          {
            type: 'add_vegetation',
            centerX: args.centerX === undefined ? undefined : num(args.centerX, 0, -260, 260),
            centerZ: args.centerZ === undefined ? undefined : num(args.centerZ, 0, -260, 260),
            radius: num(args.radius, 14, 4, 45),
            count: num(args.count, 6, 1, 20),
          },
          'MCP add_vegetation',
        )
      case 'add_level':
        return runSingle({ type: 'add_level', inheritSlabs: bool(args.inheritSlabs, true) }, 'MCP add_level')
      case 'set_active_level': {
        if ((args.levelId === undefined) === (args.index === undefined)) return errorResult('请指定 levelId 或 index 中的一项。')
        const index = args.levelId === undefined ? Number(args.index)
          : useEditor.getState().doc.levels.findIndex(level => level.id === args.levelId)
        return runSingle({ type: 'set_active_level', index }, 'MCP set_active_level')
      }
      case 'update_level': {
        const level = findLevel(args)
        if (!level) return errorResult('未找到该楼层。')
        const patch: { name?: string; elevation?: number } = {}
        if (args.name !== undefined) {
          const name = str(args.name).trim().slice(0, 40)
          if (!name) return errorResult('楼层名称不能为空。')
          patch.name = name
        }
        if (args.elevation !== undefined) patch.elevation = num(args.elevation, level.elevation, -20, 300)
        if (Object.keys(patch).length === 0) return errorResult('至少提供 name 或 elevation。')
        useEditor.getState().updateLevel(level.id, patch)
        return toolResult({ level: { ...level, ...patch } }, `已更新${patch.name ?? level.name}`)
      }
      case 'duplicate_level': {
        const level = findLevel(args)
        if (!level) return errorResult('未找到该楼层。')
        const before = useEditor.getState().doc.levels.map((item) => item.id)
        const ok = useEditor.getState().duplicateLevel(level.id, {
          withFurniture: bool(args.withFurniture),
        })
        if (!ok) return errorResult('该楼层没有可复制的墙体、门窗或楼板。')
        const next = useEditor.getState()
        const created = next.doc.levels.find((item) => !before.includes(item.id))
        const entityCount = created
          ? Object.values(next.doc.entities).filter(
              (entity) => entity.kind !== 'opening' && entity.levelId === created.id,
            ).length
          : 0
        return toolResult(
          {
            levelId: created?.id ?? next.doc.activeLevelId,
            name: created?.name,
            elevation: created?.elevation,
            entities: entityCount,
          },
          `已复制${level.name}平面到${created?.name ?? '新楼层'}`,
        )
      }
      case 'delete_level': {
        const level = findLevel(args)
        if (!level) return errorResult('未找到该楼层。')
        const before = useEditor.getState().doc.levels.length
        useEditor.getState().deleteLevel(level.id)
        const after = useEditor.getState().doc.levels.length
        if (after === before) {
          return errorResult('该楼层仍有构件，或它是唯一楼层，无法删除。')
        }
        return toolResult({ removed: level.id }, `已删除${level.name}`)
      }
      case 'complete_rooms': {
        const state = useEditor.getState()
        const levelId =
          typeof args.levelId === 'string' &&
          state.doc.levels.some((level) => level.id === args.levelId)
            ? args.levelId
            : state.doc.activeLevelId
        const result = completeLevelRooms(state.doc, levelId, state.toolOptions, state.toolOptions.plan)
        if (result.entities.length > 0) {
          state.beginHistory('补全房间')
          state.addEntities(result.entities, false)
        }
        return toolResult(
          {
            levelId,
            rooms: result.rooms,
            slabs: result.slabs,
            roofs: result.roofs,
            doors: result.doors,
            windows: result.windows,
            ids: result.entities.map((entity) => entity.id),
          },
          result.entities.length > 0
            ? `补全 ${result.rooms} 个房间：${roomCompletionSummary(result)}`
            : result.rooms > 0
              ? '这些房间已经完整，没有需要补全的构件。'
              : '没有检测到闭合房间。',
        )
      }
      case 'set_plan_options': {
        const patch: Record<string, boolean> = {}
        for (const key of ['autoSlab', 'autoDoor', 'autoWindow', 'autoRoof'] as const) {
          if (args[key] !== undefined) patch[key] = bool(args[key])
        }
        if (Object.keys(patch).length === 0) return errorResult('至少提供一项平面补全选项。')
        useEditor.getState().setPlanOptions(patch)
        return toolResult({ plan: useEditor.getState().toolOptions.plan })
      }
      case 'modify_selected': {
        const state = useEditor.getState()
        const entity = state.selectedId ? state.doc.entities[state.selectedId] : null
        if (!entity) return errorResult('当前没有选中的构件。')
        const { rotateByDeg, ...fields } = args
        if (typeof rotateByDeg === 'number') {
          if (!('rot' in entity)) return errorResult('该构件不支持单独旋转，请使用 transform_selection。')
          fields.rot = entity.rot + rotateByDeg * Math.PI / 180
        }
        const patch = { ...fields, id: entity.id }
        validateToolArgs('update_entity', patch, true)
        const updated = updateEntityFromArgs(patch, false)
        if (updated.error) return errorResult(updated.error)
        return { ...toolResult({ id: entity.id, patch: updated.patch, selection: selectedPayload() }, '已修改主选构件'),
          created: 0, warnings: [], focusIds: [] }
      }
      case 'update_entity': {
        const updated = updateEntityFromArgs(args)
        if (updated.error) return errorResult(updated.error)
        const kind = useEditor.getState().doc.entities[updated.id!]?.kind ?? 'entity'
        return toolResult(
          { id: updated.id, patch: updated.patch, selection: selectedPayload() },
          `已修改${kind} ${updated.id}`,
        )
      }
      case 'delete_selected': {
        const state = useEditor.getState()
        if (!state.selectedIds.length) return errorResult('当前没有选中的构件。')
        state.removeEntities(state.selectedIds)
        const next = useEditor.getState()
        const removed = state.doc.entityOrder.filter(id => !Object.hasOwn(next.doc.entities, id))
        return toolResult({ removed }, `已删除 ${removed.length} 个构件`)
      }
      case 'duplicate_selected': {
        const state = useEditor.getState()
        if (!state.selectedId) return errorResult('当前没有选中的构件。')
        state.duplicateSelected()
        const next = useEditor.getState()
        return toolResult(
          { selectedId: next.selectedId, selectedIds: next.selectedIds, selection: selectedPayload() },
          next.selectedId ? `已复制为 ${next.selectedId}` : '该构件无法复制。',
        )
      }
      case 'delete_entities': {
        const ids = Array.isArray(args.ids)
          ? args.ids.filter((item): item is string => typeof item === 'string')
          : []
        const state = useEditor.getState()
        const existing = [...new Set(ids)].filter((id) => Object.hasOwn(state.doc.entities, id))
        if (existing.length === 0) return errorResult('没有找到可删除的构件。')
        state.removeEntities(existing, true)
        const next = useEditor.getState()
        const removed = state.doc.entityOrder.filter(id => !Object.hasOwn(next.doc.entities, id))
        return toolResult(
          { removed, missing: ids.filter(id => !Object.hasOwn(state.doc.entities, id)) },
          `已删除 ${removed.length} 个构件`,
        )
      }
      case 'clear_level':
        if (args.confirm !== true) return errorResult('清空楼层需要 confirm=true。')
        return runSingle({ type: 'clear_level' }, 'MCP clear_level', true)
      case 'undo':
        if (!useEditor.getState().past.length) return errorResult('没有可撤销的操作。')
        return runSingle({ type: 'undo' }, 'MCP undo')
      case 'redo':
        if (!useEditor.getState().future.length) return errorResult('没有可重做的操作。')
        return runSingle({ type: 'redo' }, 'MCP redo')
      case 'focus_all':
        return runSingle({ type: 'focus_all' }, 'MCP focus_all')
      case 'list_building_templates':
        return toolResult({
          templates: BUILDING_TEMPLATES.map((template) => ({
            id: template.id,
            name: template.name,
            subtitle: template.subtitle,
            width: template.width,
            depth: template.depth,
            floors: template.floors,
            floorHeight: template.floorHeight,
          })),
        })
      case 'place_building': {
        const templateId = str(args.templateId)
        if (!BUILDING_TEMPLATES.some((template) => template.id === templateId)) {
          return errorResult('未知建筑模板。')
        }
        const x = num(args.x, getEditorScene()?.getView().target[0] ?? 0, -400, 400)
        const z = num(args.z, getEditorScene()?.getView().target[2] ?? 0, -400, 400)
        const rot = num(args.rot, 0, -Math.PI * 2, Math.PI * 2)
        const template = BUILDING_TEMPLATES.find((item) => item.id === templateId)!
        const floors = args.floors === undefined ? template.floors : Math.round(num(args.floors, template.floors, 1, 24))
        const { doc } = useEditor.getState()
        const check = checkBuildingPlacement({
          x, z, rot, width: template.width, depth: template.depth, balconyDepth: !template.glassy && floors > 1 ? 1.5 : 0,
        }, doc.activeLevelId, Object.values(doc.entities), objectFootprints())
        if (!check.valid) return errorResult(check.reason)
        const id = useEditor.getState().placeBuilding(templateId as BuildingTemplateId, x, z, rot, {
          floors,
          wallColor: typeof args.wallColor === 'string' ? args.wallColor : undefined,
          roofFinish: ['terracotta', 'slate', 'charcoal', 'copper', 'shingle'].includes(str(args.roofFinish))
            ? (str(args.roofFinish) as 'terracotta' | 'slate' | 'charcoal' | 'copper' | 'shingle')
            : undefined,
          windowStyle: ['standard', 'wide', 'picture', 'slim', 'small'].includes(str(args.windowStyle))
            ? str(args.windowStyle)
            : undefined,
          furnished: bool(args.furnished, false),
          garden: bool(args.garden, false),
        })
        if (!id) return errorResult('当前楼层无法放置建筑。')
        if (!inAtomicEdit() && getEditorScene()) window.requestAnimationFrame(() => getEditorScene()?.focusEntityIds([id]))
        return toolResult({ id, templateId, scene: sceneSummary() }, `已放置建筑 ${templateId}`)
      }
      case 'place_skyline': {
        const view = getEditorScene()?.getView()
        const count = Math.round(num(args.count, 6, 3, 8))
        const centerX = num(args.centerX, view?.target[0] ?? 0, -240, 240)
        const centerZ = num(args.centerZ, view?.target[2] ?? 0, -240, 240)
        const placed = useEditor.getState().placeSkyline(centerX, centerZ, count)
        if (!placed) return errorResult('当前无法放置天际线：请先退出建筑内部编辑。')
        if (!inAtomicEdit() && getEditorScene()) window.requestAnimationFrame(() => getEditorScene()?.focusAll())
        return toolResult(
          { count: placed, centerX, centerZ },
          `已生成 ${placed} 栋建筑的天际线`,
        )
      }
      case 'generate_city': {
        const preset = str(args.preset, 'lakeside')
        const size = str(args.size, 'medium')
        if (!['lakeside', 'downtown', 'garden', 'riverside'].includes(preset)) {
          return errorResult('preset 必须是 lakeside、downtown、garden 或 riverside。')
        }
        if (!['small', 'medium', 'large'].includes(size)) {
          return errorResult('size 必须是 small、medium 或 large。')
        }
        const view = getEditorScene()?.getView()
        const center: [number, number] = [
          num(args.centerX, view?.target[0] ?? 0, -240, 240),
          num(args.centerZ, view?.target[2] ?? 0, -240, 240),
        ]
        const result = useEditor.getState().generateCity(
          {
            preset: preset as 'lakeside' | 'downtown' | 'garden' | 'riverside',
            size: size as 'small' | 'medium' | 'large',
            furnished: bool(args.furnished, true),
            streetTrees: bool(args.streetTrees, true),
            streetLights: bool(args.streetLights, true),
            vehicles: bool(args.vehicles, true),
          },
          center,
        )
        if (!result) return errorResult('当前无法生成城市：请先退出建筑内部编辑。')
        if (!inAtomicEdit() && getEditorScene()) window.requestAnimationFrame(() => getEditorScene()?.focusAll())
        return toolResult(
          {
            name: result.name,
            center: result.center,
            size: [result.width, result.depth],
            buildings: result.buildings,
            paths: result.paths,
            props: result.props,
            scene: sceneSummary(),
          },
          `已生成${result.name}：${result.buildings} 栋建筑、${result.props} 个街景构件`,
        )
      }
      case 'furnish_building': {
        const id = str(args.id)
        if (id) {
          const building = useEditor.getState().doc.entities[id]
          if (!building || building.kind !== 'building') return errorResult('未找到该建筑。')
          const result = useEditor
            .getState()
            .furnishBuilding(id, Math.round(num(args.maxFloors, 40, 1, 40)))
          return toolResult(
            { buildingId: id, rooms: result.rooms, items: result.items, scene: sceneSummary() },
            result.items > 0 ? `已精装「${building.name}」：${result.items} 件家具` : '没有可精装的闭合房间。',
          )
        }
        const result = useEditor.getState().furnishLevel()
        return toolResult(
          { levelId: useEditor.getState().doc.activeLevelId, rooms: result.rooms, items: result.items, scene: sceneSummary() },
          result.items > 0 ? `已精装当前楼层：${result.items} 件家具` : '当前层没有可精装的闭合房间。',
        )
      }
      case 'landscape_building': {
        const id = str(args.id)
        const building = id ? useEditor.getState().doc.entities[id] : null
        if (!building || building.kind !== 'building') return errorResult('未找到该建筑。')
        const result = useEditor.getState().landscapeSelectedBuilding(id)
        if (!result) return errorResult('未找到该建筑。')
        if (result.entities.length === 0) {
          return toolResult(
            { buildingId: id, props: 0, path: false, alreadyLandscaped: true, scene: sceneSummary() },
            `「${building.name}」周边已有庭院或空间不足，未新增构件`,
          )
        }
        return toolResult(
          { buildingId: id, props: result.props, path: result.path, scene: sceneSummary() },
          `已为「${building.name}」布置 ${result.props} 个庭院构件`,
        )
      }
      case 'enter_building': {
        const id = str(args.id)
        if (!id) return errorResult('必须提供建筑 id。')
        useEditor.getState().enterBuilding(id)
        const session = useEditor.getState().buildingSession
        if (!session || session.buildingId !== id) {
          return errorResult(useEditor.getState().buildingSession ? '请先退出当前建筑。' : '未找到该建筑。')
        }
        return toolResult({ session: { buildingId: session.buildingId, name: session.name, floors: session.floors, mode: session.mode, levels: useEditor.getState().doc.levels }, scene: sceneSummary() }, `已进入「${session.name}」`)
      }
      case 'exit_building': {
        if (!useEditor.getState().buildingSession) return errorResult('当前不在建筑内部。')
        useEditor.getState().exitBuilding()
        return toolResult({ scene: sceneSummary() }, '已退出建筑')
      }
      case 'set_building_mode': {
        if (!useEditor.getState().buildingSession) return errorResult('当前不在建筑内部。')
        const mode = str(args.mode, 'interior')
        if (!['shell', 'interior'].includes(mode)) return errorResult('mode 必须是 shell 或 interior。')
        useEditor.getState().setBuildingMode(mode as 'shell' | 'interior')
        return toolResult({ mode })
      }
      case 'set_visual_style': {
        const style = str(args.style, 'mono')
        if (!isVisualStyle(style)) {
          return errorResult('可选样式为 ' + Object.keys(VISUAL_STYLES).join(' / '))
        }
        useEditor.getState().patchSettings({ visualStyle: style })
        return toolResult({ style })
      }
      case 'set_quality': {
        const quality = str(args.quality, 'auto')
        if (!['auto', 'high', 'balanced', 'low'].includes(quality)) {
          return errorResult('quality 必须是 auto/high/balanced/low。')
        }
        useEditor.getState().patchSettings({ quality: quality as 'auto' | 'high' | 'balanced' | 'low' })
        return toolResult({ quality })
      }
      case 'set_settings': {
        const patch: Record<string, unknown> = {}
        for (const key of ['gridSnap', 'showDimensions', 'joinWallEnds', 'angleSnap', 'showGrid', 'showRoofs', 'isolateLevel', 'planMode', 'planSite', 'shadows'] as const) {
          if (args[key] !== undefined) patch[key] = bool(args[key])
        }
        if (args.sectionHeight !== undefined) {
          if (args.sectionHeight !== null && (typeof args.sectionHeight !== 'number' || !Number.isFinite(args.sectionHeight) || args.sectionHeight <= 0)) {
            return errorResult('剖切高度应为正数，使用 null 关闭剖切。')
          }
          patch.sectionHeight = args.sectionHeight
        }
        if (args.gridStepMm !== undefined) {
          if (!GRID_STEPS_MM.some((step) => step === args.gridStepMm)) return errorResult('不支持的吸附步长。')
          patch.gridStepMm = args.gridStepMm
        }
        if (args.lengthUnit !== undefined) {
          if (args.lengthUnit !== 'm' && args.lengthUnit !== 'mm') return errorResult('长度单位应为 m 或 mm。')
          patch.lengthUnit = args.lengthUnit
        }
        if (args.quality !== undefined) {
          const quality = str(args.quality)
          if (!['auto', 'high', 'balanced', 'low'].includes(quality)) return errorResult('未知 quality。')
          patch.quality = quality
        }
        if (args.lineWeight !== undefined) {
          if (typeof args.lineWeight !== 'number' || ![0.7, 1, 1.65].includes(args.lineWeight)) return errorResult('轮廓线宽无效。')
          patch.lineWeight = args.lineWeight
        }
        if (args.visualStyle !== undefined) {
          const style = str(args.visualStyle)
          if (!isVisualStyle(style)) return errorResult('未知 visualStyle。')
          patch.visualStyle = style
        }
        if (Object.keys(patch).length === 0) return errorResult('没有提供任何设置项。')
        useEditor.getState().patchSettings(patch as Partial<EditorSettings>)
        return toolResult({ settings: useEditor.getState().settings })
      }
      case 'set_project_name': {
        const name = str(args.name).trim().slice(0, 80)
        if (!name) return errorResult('项目名称不能为空。')
        useEditor.getState().setProjectName(name)
        return toolResult({ projectName: name }, `项目已重命名为「${name}」`)
      }
      case 'new_project': {
        if (args.confirm !== true) return errorResult('新建项目需要 confirm=true。')
        const store = useEditor.getState()
        resetCurrentProjectPath()
        store.newProject(bool(args.sample) ? createSampleDocument() : createBlankDocument())
        store.setTool('select')
        getEditorScene()?.setView(bool(args.sample) ? SAMPLE_VIEW : { target: [0, 0.5, 0], distance: 32, azimuth: 0.4, polar: 1.0 })
        return toolResult(sceneSummary(), bool(args.sample) ? '已载入示例项目' : '已新建空白项目')
      }
      default:
        return errorResult(`未知工具：${name}`)
    }
  } catch (error) {
    return errorResult(error instanceof Error ? error.message : String(error))
  }
}

export function mcpToolsPayload() {
  return {
    tools: MCP_TOOLS.map(({ name, title, description, inputSchema }) => ({
      name,
      title,
      description,
      inputSchema,
    })),
  }
}
