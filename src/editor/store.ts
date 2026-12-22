import { create, type StateCreator } from 'zustand'
import {
  DOOR_STYLES,
  LEVEL_HEIGHT,
  PATH_PRESETS,
  WINDOW_STYLES,
  type BuildingDraft,
  type BuildingPlacementOptions,
  type BuildingSession,
  type BuildingTemplateId,
  type CustomAsset,
  type EditorDocument,
  type EditorSettings,
  type Entity,
  type Level,
  type ModelCategory,
  type PathOptions,
  type PathType,
  type PlacementDefaults,
  type RoofStyle,
  type SlabEntity,
  type SlabStyle,
  type ToolId,
  type Vec2,
  type WallEntity,
} from './types'
import { checkOpeningPlacement, checkWorktopResize, moveWorktopItems, wallJointEdit } from './validation'
import { groupSelectionIds, groupTransformChanges } from './groupTransform'
import { dist2 } from './geom'
import { endPoint, wallAngle, type DimensionField } from './precision'
import { roofEdit } from './builders/roofs'
import { footprintOf, siteEntity, siteModel } from './planSize'
import { checkSlabHoles, moveSlabHoles } from './builders/slabs'
import { buildLevelCopy, completeLevelRooms } from './plan'
import { subtractPanel } from './slabOutline'
import { adjacentLevel, containsPanel, floorLayout } from './floorLayout'
import { canLinkStair, openingStatus, syncStairOpenings } from './stairOpenings'
import { previewStairStack, stairStackCandidateChanged, type StairStackApplyResult } from './stairStack'
import {
  cityDocWithInterior,
  createBuildingEntity,
  getBuildingTemplate,
  interiorToWorld,
} from './buildings'
import { DEFAULT_CITY_OPTIONS, cityFootprint, findCityAnchor, generateCity, type CityGenOptions, type CityGenResult } from './citygen'
import { furnishActiveLevel, furnishInterior, type FurnishResult } from './furnish'
import { landscapeBuilding, type LandscapeResult } from './landscape'

export function uid(prefix = 'e'): string {
  const raw =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : Math.random().toString(36).slice(2, 12)
  return `${prefix}_${raw}`
}

export function createBlankDocument(): EditorDocument {
  const level: Level = { id: 'level-0', name: '一层', elevation: 0 }
  return {
    schemaVersion: 1,
    projectName: '未命名城市',
    levels: [level],
    activeLevelId: level.id,
    entities: {},
    entityOrder: [],
    customAssets: [],
  }
}

interface DocSnapshot {
  projectName: string
  levels: Level[]
  activeLevelId: string
  entities: Record<string, Entity>
  entityOrder: string[]
}

interface HistoryEntry {
  label: string
  doc: DocSnapshot
}

export interface FloorResult {
  slabs: SlabEntity[]
  message: string
  warning: boolean
}

export interface EditorState {
  doc: EditorDocument
  tool: ToolId
  activeModelId: string | null
  selectedId: string | null
  selectedIds: string[]
  toolOptions: PlacementDefaults
  settings: EditorSettings
  past: HistoryEntry[]
  future: HistoryEntry[]
  revision: number
  dirty: boolean
  buildingSession: BuildingSession | null
  buildingDraft: BuildingDraft | null
  cityOptions: CityGenOptions

  setTool: (tool: ToolId, modelId?: string | null) => void
  setActiveModel: (modelId: string) => void
  select: (id: string | null, additive?: boolean) => void
  selectMany: (ids: string[], additive?: boolean) => void
  setProjectName: (name: string) => void
  armBuilding: (templateId: BuildingTemplateId) => void
  setBuildingDraft: (patch: Partial<BuildingDraft>) => void
  cancelBuildingDraft: () => void
  setCityOptions: (patch: Partial<CityGenOptions>) => void
  generateCity: (options: CityGenOptions, center: Vec2) => CityGenResult | null
  furnishLevel: () => FurnishResult
  furnishBuilding: (buildingId: string, maxFloors?: number) => FurnishResult
  landscapeSelectedBuilding: (buildingId?: string) => LandscapeResult | null

  setWallDefaults: (patch: Partial<PlacementDefaults['wall']>) => void
  setSlabDefaults: (patch: Partial<PlacementDefaults['slab']>) => void
  setOpeningDefaults: (patch: Partial<PlacementDefaults['openings']>) => void
  setRoofDefaults: (patch: Partial<PlacementDefaults['roof']>) => void
  setPathOptions: (patch: Partial<PathOptions>) => void
  setPlanOptions: (patch: Partial<PlacementDefaults['plan']>) => void
  placeBuilding: (
    templateId: BuildingTemplateId,
    x: number,
    z: number,
    rot?: number,
    options?: BuildingPlacementOptions,
  ) => string | null
  placeSkyline: (centerX: number, centerZ: number, count?: number) => number
  enterBuilding: (id: string) => void
  exitBuilding: () => void
  setBuildingMode: (mode: BuildingSession['mode']) => void
  setPathType: (type: PathType) => void
  setDoorStyle: (style: string) => void
  setWindowStyle: (style: string) => void
  setRoofStyle: (style: RoofStyle) => void
  setSlabStyle: (style: SlabStyle) => void
  patchSettings: (patch: Partial<EditorSettings>) => void

  beginHistory: (label?: string) => void
  addEntity: (entity: Entity, history?: boolean) => void
  addEntities: (entities: Entity[], history?: boolean) => void
  transformEntities: (entities: Entity[], source?: Record<string, Entity>) => void
  editDimension: (id: string, field: DimensionField, metres: number, fixed: 'a' | 'b') => string | null
  editWall: (wall: WallEntity, history: boolean, dragOrigin?: EditorDocument) => string | null
  updateEntity: (id: string, patch: Record<string, unknown>, history?: boolean, deferOpenings?: boolean) => void
  removeEntity: (id: string, history?: boolean) => void
  removeEntities: (ids: string[], history?: boolean) => void
  clipboard: { entities: Entity[]; elevation: number } | null
  pasteCount: number
  copySelected: () => void
  cutSelected: () => void
  pasteClipboard: (offset?: Vec2) => void
  selectAll: () => void
  duplicateSelected: () => void
  alignStairStack: (anchorId: string) => StairStackApplyResult
  undo: () => void
  redo: () => void

  setActiveLevel: (id: string) => void
  addLevel: (history?: boolean, inheritSlabs?: boolean) => FloorResult
  fillRooms: () => FloorResult
  fillFromBelow: () => FloorResult
  duplicateLevel: (sourceLevelId: string, options?: { withFurniture?: boolean }) => boolean
  updateLevel: (id: string, patch: Partial<Level>) => void
  deleteLevel: (id: string) => void
  registerCustomAsset: (asset: CustomAsset) => void
  loadDocument: (doc: EditorDocument) => void
  newProject: (doc?: EditorDocument) => void
  markClean: () => void
}

const defaultOptions: PlacementDefaults = {
  wall: { height: LEVEL_HEIGHT, thickness: 0.16, color: '#e8e0d2' },
  slab: { style: 'wood', thickness: 0.2 },
  openings: {
    doorStyle: DOOR_STYLES[0].id,
    windowStyle: WINDOW_STYLES[0].id,
    doorOpenAngle: 0,
    doorHinge: 'left',
  },
  roof: { style: 'gable', finish: 'terracotta', pitch: 32, overhang: 0.45 },
  path: {
    type: 'road',
    width: PATH_PRESETS.road.width,
    style: PATH_PRESETS.road.style,
    sidewalk: true,
    lanes: 2,
    bridgeHeight: 2.6,
    railings: true,
  },
  plan: {
    fixedSize: false,
    width: 6,
    depth: 4,
    autoSlab: true,
    autoDoor: true,
    autoWindow: true,
    autoRoof: false,
  },
}

const defaultSettings: EditorSettings = {
  gridSnap: true,
  gridStepMm: 10,
  lengthUnit: 'mm',
  showDimensions: true,
  joinWallEnds: true,
  angleSnap: true,
  showGrid: true,
  showRoofs: true,
  isolateLevel: false,
  planMode: false,
  planSite: false,
  sectionHeight: null,
  shadows: true,
  quality: 'auto',
  visualStyle: 'architectural',
  lineWeight: 1,
}

function liftBuildingRoofs(state: EditorState, level: Level, top: number, copies: Entity[]) {
  const entities = { ...state.doc.entities }
  const slabs = copies.filter(e => e.kind === 'slab')
  for (const [id, entity] of Object.entries(entities)) {
    if (entity.kind !== 'roof') continue
    const roofLevel = state.doc.levels.find((item) => item.id === entity.levelId)
    if (!roofLevel || Math.abs(roofLevel.elevation - top) > 0.001) continue
    if (!state.buildingSession && !slabs.some(s => containsPanel(s, { ...entity, w: 0, d: 0 }))) continue
    entities[id] = { ...entity, levelId: level.id, eaveY: entity.eaveY + level.elevation - top }
  }
  return entities
}

function upperFloor(state: EditorState, source: Level, target: Level, create: boolean, inherit = true) {
  const layout = inherit ? floorLayout(state.doc, source.id, state.toolOptions.slab) : null
  const below = adjacentLevel(state.doc.levels, source.id, -1)
  const step = layout?.wallHeight ?? state.buildingSession?.floorHeight ??
    (below ? source.elevation - below.elevation : LEVEL_HEIGHT)
  const level = create ? { ...target, elevation: source.elevation + step } : target
  const existing = Object.values(state.doc.entities).filter((e): e is SlabEntity => e.kind === 'slab' && e.levelId === level.id)
  const added: SlabEntity[] = []
  for (const panel of layout?.panels ?? []) {
    for (const part of subtractPanel(panel,[...existing,...added])) {
      added.push({ ...panel, ...part, kind:'slab', id:uid('slab'), levelId:level.id })
    }
  }
  const entities = liftBuildingRoofs(state, level, source.elevation, added)
  for (const slab of added) entities[slab.id] = slab
  const doc = syncStairOpenings({
    ...state.doc, entities, activeLevelId: level.id,
    levels: create ? [...state.doc.levels, level] : state.doc.levels,
    entityOrder: [...state.doc.entityOrder, ...added.map(e => e.id)],
  }, added)
  const slabs = added.map(s => doc.entities[s.id] as SlabEntity)
  const holes = slabs.reduce((n, s) => n + (s.holes?.length ?? 0), 0)
  const issue = inherit && Object.values(entities).find(e => canLinkStair(e) && e.levelId === source.id &&
    openingStatus(doc, e)?.pending)
  const notes = [create ? `已新增${level.name}` : level.name]
  const warnings: string[] = []
  if (!inherit) notes.push('空白层')
  else if (slabs.length) notes.push(`沿用${source.name}轮廓铺设 ${slabs.length} 块楼板`)
  else if (!layout?.panels.length) warnings.push('下层缺少可用楼板或闭合墙环')
  else notes.push('已有楼板覆盖下层轮廓')
  if (holes) notes.push(`自动开洞 ${holes} 处`)
  if (create && layout?.mixedHeights) warnings.push(`墙高不一，按主要墙高 ${step} m 加层`)
  if (issue && canLinkStair(issue)) warnings.push(openingStatus(doc, issue)!.text)
  const result = { slabs, message: [...notes, ...warnings].join(' · '), warning: !!warnings.length }
  return { doc, result }
}

function takeSnapshot(state: EditorState): DocSnapshot {
  return {
    projectName: state.doc.projectName,
    // Store actions replace records and arrays immutably. Reuse unchanged geometry on undo.
    levels: state.doc.levels,
    activeLevelId: state.doc.activeLevelId,
    entities: state.doc.entities,
    entityOrder: state.doc.entityOrder,
  }
}

function withSnapshot(state: EditorState, snap: DocSnapshot): Partial<EditorState> {
  const selectedIds = state.selectedIds.filter(id => Boolean(snap.entities[id]))
  const selected = state.selectedId && snap.entities[state.selectedId] ? state.selectedId : selectedIds.at(-1) ?? null
  const hasLevel = snap.levels.some((l) => l.id === snap.activeLevelId)
  return {
    doc: {
      ...state.doc,
      projectName: snap.projectName,
      levels: snap.levels,
      activeLevelId: hasLevel ? snap.activeLevelId : (snap.levels[0]?.id ?? 'level-0'),
      entities: snap.entities,
      entityOrder: snap.entityOrder,
    },
    selectedId: selected,
    selectedIds: selected ? selectedIds.includes(selected) ? selectedIds : [...selectedIds, selected] : selectedIds,
    revision: state.revision + 1,
    dirty: true,
  }
}

function drawsSite(tool: ToolId, model: string | null, slabStyle: SlabStyle) {
  return tool === 'path' || (tool === 'object' && siteModel(model)) || (tool === 'slab' && slabStyle === 'deck')
}

// Reveal a tool's geometry before the first preview, even when switching
// through the catalog, a preset or a floor plan with a suspended 3D cut.
function settingsForTool(s: EditorState, tool: ToolId, model = s.activeModelId, style = s.toolOptions.slab.style) {
  const site = drawsSite(tool, model, style)
  const settings = s.settings
  const planSite = settings.planSite || (settings.planMode && site)
  const sectionHeight = site || tool === 'roof' || tool === 'building' ? null : settings.sectionHeight
  return planSite === settings.planSite && sectionHeight === settings.sectionHeight
    ? settings : { ...settings, planSite, sectionHeight }
}

const editorState: StateCreator<EditorState> = (set, get) => ({
  doc: createBlankDocument(),
  tool: 'select',
  activeModelId: null,
  selectedId: null,
  selectedIds: [],
  toolOptions: defaultOptions,
  settings: defaultSettings,
  past: [],
  future: [],
  revision: 0,
  dirty: false,
  buildingSession: null,
  buildingDraft: null,
  cityOptions: DEFAULT_CITY_OPTIONS,

  setTool: (tool, modelId = null) =>
    set((s) => ({
      tool,
      settings: settingsForTool(s, tool, modelId ?? s.activeModelId),
      activeModelId: tool === 'object' ? (modelId ?? s.activeModelId) : null,
      selectedId: tool === 'select' ? s.selectedId : null,
      selectedIds: tool === 'select' ? s.selectedIds : [],
      buildingDraft: tool === 'building' ? s.buildingDraft : null,
    })),

  armBuilding: (templateId) => {
    const current = get()
    if (current.tool === 'building' && current.buildingDraft?.templateId === templateId) return
    const template = getBuildingTemplate(templateId)
    set({
      tool: 'building',
      settings: settingsForTool(current, 'building'),
      activeModelId: null,
      selectedId: null,
      selectedIds: [],
      buildingDraft: {
        templateId: template.id,
        floors: template.floors,
        wallColor: template.wallColor,
        roofFinish: template.roofFinish,
        windowStyle: template.windowStyle,
        furnished: true,
        garden: true,
      },
    })
  },

  setBuildingDraft: (patch) =>
    set((s) => (s.buildingDraft ? { buildingDraft: { ...s.buildingDraft, ...patch } } : {})),

  cancelBuildingDraft: () => set({ buildingDraft: null, tool: 'select', selectedId: null, selectedIds: [] }),

  setCityOptions: (patch) => set((s) => ({ cityOptions: { ...s.cityOptions, ...patch } })),

  setActiveModel: (modelId) => set(s => ({ tool: 'object', activeModelId: modelId, selectedId: null, selectedIds: [],
    settings: settingsForTool(s, 'object', modelId) })),

  select: (id, additive = false) =>
    set((s) => {
      let selectedIds = id ? additive ? [...s.selectedIds] : [] : []
      if (id) {
        if (additive && selectedIds.includes(id)) selectedIds = selectedIds.filter(item => item !== id)
        else if (!selectedIds.includes(id)) selectedIds.push(id)
      }
      const selectedId = id && selectedIds.includes(id) ? id : selectedIds.at(-1) ?? null
      return {
        selectedId,
        selectedIds,
        settings: s.settings.planMode && selectedId && siteEntity(s.doc.entities[selectedId]) && !s.settings.planSite
          ? { ...s.settings, planSite: true } : s.settings,
        tool: selectedId && s.tool === 'erase' ? 'select' : s.tool,
        activeModelId: selectedId ? null : s.activeModelId,
      }
    }),

  selectMany: (ids, additive = false) =>
    set((s) => {
      const selectedIds = additive ? [...s.selectedIds] : []
      const matches = [...new Set(ids)].filter((id) => Boolean(s.doc.entities[id]))
      for (const id of matches) {
        if (!selectedIds.includes(id)) selectedIds.push(id)
      }
      const selectedId = matches.at(-1) ?? (additive ? s.selectedId : null)
      return {
        selectedId: selectedId && selectedIds.includes(selectedId) ? selectedId : selectedIds.at(-1) ?? null,
        selectedIds,
        settings: s.settings.planMode && selectedId && siteEntity(s.doc.entities[selectedId]) && !s.settings.planSite
          ? { ...s.settings, planSite: true }
          : s.settings,
        activeModelId: selectedIds.length ? null : s.activeModelId,
      }
    }),

  setProjectName: (name) => {
    if (!name.trim() || name === get().doc.projectName) return
    get().beginHistory('重命名')
    set((s) => ({ doc: { ...s.doc, projectName: name }, dirty: true, revision: s.revision + 1 }))
  },

  setWallDefaults: (patch) => set((s) => ({ toolOptions: { ...s.toolOptions, wall: { ...s.toolOptions.wall, ...patch } } })),
  setSlabDefaults: (patch) => set((s) => ({
    settings: settingsForTool(s, s.tool, s.activeModelId, patch.style),
    toolOptions: { ...s.toolOptions, slab: { ...s.toolOptions.slab, ...patch } },
  })),
  setOpeningDefaults: (patch) =>
    set((s) => ({ toolOptions: { ...s.toolOptions, openings: { ...s.toolOptions.openings, ...patch } } })),
  setRoofDefaults: (patch) => set((s) => ({ toolOptions: { ...s.toolOptions, roof: { ...s.toolOptions.roof, ...patch } } })),
  setPathOptions: (patch) =>
    set((s) => ({ toolOptions: { ...s.toolOptions, path: { ...s.toolOptions.path, ...patch } } })),
  setPlanOptions: (patch) =>
    set((s) => ({ toolOptions: { ...s.toolOptions, plan: { ...s.toolOptions.plan, ...patch } } })),

  placeBuilding: (templateId, x, z, rot = 0, options) => {
    const state = get()
    if (state.buildingSession) return null
    const level = state.doc.levels.find((item) => item.id === state.doc.activeLevelId) ?? state.doc.levels[0]
    if (!level) return null
    const template = getBuildingTemplate(templateId)
    const count = Object.values(state.doc.entities).filter((entity) => entity.kind === 'building').length
    const entity = createBuildingEntity(
      templateId,
      level.id,
      x,
      z,
      rot,
      `${template.name} ${count + 1}`,
      options?.floors,
      {
        wallColor: options?.wallColor,
        roofFinish: options?.roofFinish,
        windowStyle: options?.windowStyle,
      },
    )
    if (options?.furnished) {
      furnishInterior(entity.interior, {
        maxFloors: template.glassy ? 2 : 3,
        openPlan: template.glassy,
      })
    }
    state.beginHistory('放置建筑')
    state.addEntity(entity, false)
    if (options?.garden) {
      const landscape = landscapeBuilding(entity, [...Object.values(state.doc.entities), entity])
      if (landscape.entities.length > 0) state.addEntities(landscape.entities, false)
    }
    state.select(entity.id)
    return entity.id
  },

  generateCity: (options, center) => {
    const state = get()
    if (state.buildingSession) return null
    const level = state.doc.levels.find((item) => item.id === state.doc.activeLevelId) ?? state.doc.levels[0]
    if (!level) return null
    const span = cityFootprint(options)
    const anchor = findCityAnchor(state.doc, level.id, span.width, span.depth, center)
    const result = generateCity(options, level.id, anchor)
    if (result.entities.length === 0) return null
    state.beginHistory('一键建城')
    state.addEntities(result.entities, false)
    set((s) => ({
      cityOptions: options,
      selectedId: null,
      selectedIds: [],
      tool: 'select',
      activeModelId: null,
      buildingDraft: null,
      settings: { ...s.settings, planMode: false, planSite: false, sectionHeight: null },
    }))
    return result
  },

  furnishLevel: () => {
    const state = get()
    const session = state.buildingSession
    const template = session ? getBuildingTemplate(session.templateId) : null
    const result = furnishActiveLevel(state.doc, state.doc.activeLevelId, {
      openPlan: Boolean(template?.glassy),
    })
    if (result.entities.length > 0) {
      state.beginHistory('一键精装')
      state.addEntities(result.entities, false)
    }
    return result
  },

  furnishBuilding: (buildingId, maxFloors = 40) => {
    const state = get()
    const building = state.doc.entities[buildingId]
    if (!building || building.kind !== 'building') {
      return { entities: [], rooms: 0, items: 0, skipped: 0 }
    }
    const interior = structuredClone(building.interior)
    const template = getBuildingTemplate(building.templateId)
    const result = furnishInterior(interior, { maxFloors, openPlan: template.glassy })
    if (result.items > 0) {
      state.beginHistory('精装建筑')
      state.updateEntity(buildingId, { interior, floors: interior.levels.length }, false)
    }
    return result
  },

  landscapeSelectedBuilding: (buildingId) => {
    const state = get()
    const id = buildingId ?? state.selectedId
    const selected = id ? state.doc.entities[id] : null
    if (!selected || selected.kind !== 'building') return null
    const result = landscapeBuilding(selected, Object.values(state.doc.entities))
    if (result.entities.length > 0) {
      state.beginHistory('布置庭院')
      state.addEntities(result.entities, false)
    }
    return result
  },

  placeSkyline: (centerX, centerZ, count = 6) => {
    const state = get()
    if (state.buildingSession) return 0
    const level = state.doc.levels.find((item) => item.id === state.doc.activeLevelId) ?? state.doc.levels[0]
    if (!level) return 0
    const picks: { id: BuildingTemplateId; floors: number }[] = [
      { id: 'tower', floors: 12 },
      { id: 'tower', floors: 8 },
      { id: 'office', floors: 6 },
      { id: 'tower', floors: 16 },
      { id: 'townhouse', floors: 3 },
      { id: 'tower', floors: 10 },
      { id: 'villa', floors: 2 },
      { id: 'tower', floors: 14 },
    ]
    const total = Math.max(3, Math.min(picks.length, Math.round(count)))
    const selected = picks.slice(0, total)
    const gap = 5
    const widths = selected.map((pick) => getBuildingTemplate(pick.id).width)
    const span = widths.reduce((sum, width) => sum + width, 0) + gap * (total - 1)
    let cursor = centerX - span / 2
    const entities = selected.map((pick, index) => {
      const width = widths[index]
      const entity = createBuildingEntity(
        pick.id,
        level.id,
        cursor + width / 2,
        centerZ,
        0,
        `${getBuildingTemplate(pick.id).name} ${index + 1}`,
        pick.floors,
      )
      cursor += width + gap
      return entity
    })
    state.beginHistory('生成天际线')
    state.addEntities(entities, false)
    state.select(null)
    return entities.length
  },

  enterBuilding: (id) => {
    const state = get()
    if (state.buildingSession) return
    const cityDoc = structuredClone(state.doc)
    const building = cityDoc.entities[id]
    if (!building || building.kind !== 'building') return
    const level = cityDoc.levels.find((item) => item.id === building.levelId)
    const baseElevation = level?.elevation ?? 0
    const world = interiorToWorld(building.interior, building, baseElevation, cityDoc.customAssets)
    if (world.levels.length === 0) return
    const session: BuildingSession = {
      buildingId: id,
      name: building.name,
      templateId: building.templateId,
      cityDoc,
      cityLevelId: cityDoc.activeLevelId,
      baseElevation,
      center: [building.x, building.z],
      width: building.width,
      depth: building.depth,
      floors: building.floors,
      floorHeight: building.floorHeight,
      shellWallIds: [...building.interior.shellWallIds],
      mode: 'interior',
    }
    set((s) => ({
      doc: world,
      buildingSession: session,
      selectedId: null,
      selectedIds: [],
      tool: 'select',
      activeModelId: null,
      buildingDraft: null,
      past: [],
      future: [],
      revision: s.revision + 1,
      settings: { ...s.settings, planMode: false, planSite: false, sectionHeight: null },
    }))
  },

  exitBuilding: () => {
    const state = get()
    const session = state.buildingSession
    if (!session) return
    const city = cityDocWithInterior(session, state.doc)
    set((s) => ({
      doc: city,
      buildingSession: null,
      selectedId: session.buildingId,
      selectedIds: [session.buildingId],
      tool: 'select',
      activeModelId: null,
      buildingDraft: null,
      past: [],
      future: [],
      revision: s.revision + 1,
      dirty: true,
      settings: { ...s.settings, planMode: false, planSite: false, sectionHeight: null },
    }))
  },

  setBuildingMode: (mode) =>
    set((s) =>
      s.buildingSession
        ? { buildingSession: { ...s.buildingSession, mode } }
        : {},
    ),

  setPathType: (type) =>
    set((s) => {
      const preset = PATH_PRESETS[type]
      return {
        tool: 'path',
        selectedId: null,
        selectedIds: [],
        activeModelId: null,
        settings: settingsForTool(s, 'path'),
        toolOptions: {
          ...s.toolOptions,
          path: {
            ...s.toolOptions.path,
            type,
            width: preset.width,
            style: preset.style,
            railings: type === 'bridge' || type === 'fence' ? true : s.toolOptions.path.railings,
          },
        },
      }
    }),
  setDoorStyle: (style) =>
    set((s) => ({ toolOptions: { ...s.toolOptions, openings: { ...s.toolOptions.openings, doorStyle: style } } })),
  setWindowStyle: (style) =>
    set((s) => ({ toolOptions: { ...s.toolOptions, openings: { ...s.toolOptions.openings, windowStyle: style } } })),
  setRoofStyle: (style) =>
    set((s) => ({ toolOptions: { ...s.toolOptions, roof: { ...s.toolOptions.roof, style } } })),
  setSlabStyle: (style) => get().setSlabDefaults({style}),
  patchSettings: (patch) => set(s => {
    const settings = { ...s.settings, ...patch }
    if (settings.sectionHeight !== null && (!Number.isFinite(settings.sectionHeight) || settings.sectionHeight <= 0)) {
      settings.sectionHeight = null
    }
    const selectedSite = siteEntity(s.doc.entities[s.selectedId ?? ''])
    const drawingSite = drawsSite(s.tool, s.activeModelId, s.toolOptions.slab.style)
    if (patch.planMode && patch.planSite === undefined && (drawingSite || selectedSite ||
        !Object.values(s.doc.entities).some(e => e.kind === 'wall' && e.levelId === s.doc.activeLevelId))) {
      settings.planSite = true
    }
    const hideSite = settings.planMode && patch.planSite === false
    const exitPlan = patch.planMode === false && (s.tool === 'plan' || s.tool === 'measure')
    const selectedIds = hideSite ? s.selectedIds.filter(id => !siteEntity(s.doc.entities[id])) : s.selectedIds
    const selectedId = s.selectedId && selectedIds.includes(s.selectedId) ? s.selectedId : selectedIds.at(-1) ?? null
    return {
      settings,
      selectedId: hideSite && selectedSite ? selectedId : s.selectedId,
      selectedIds,
      activeModelId: hideSite && drawingSite ? null : s.activeModelId,
      tool: exitPlan || (hideSite && drawingSite) ? 'select' : s.tool,
    }
  }),

  beginHistory: (label = '编辑') =>
    set((s) => ({
      past: [...s.past.slice(-49), { label, doc: takeSnapshot(s) }],
      future: [],
    })),

  addEntity: (entity, history = true) => get().addEntities([entity], history),

  addEntities: (entities, history = true) => {
    if (entities.length === 0) return
    if (history) get().beginHistory('添加')
    set((s) => {
      const map = { ...s.doc.entities }
      for (const entity of entities) map[entity.id] = entity
      return {
        settings: s.settings.planMode && !s.settings.planSite && entities.some(siteEntity) ? { ...s.settings, planSite:true } : s.settings,
        doc: syncStairOpenings({ ...s.doc, entities: map, entityOrder: [...s.doc.entityOrder, ...entities.map((e) => e.id)] }, entities),
        revision: s.revision + 1,
        dirty: true,
      }
    })
  },

  transformEntities: (entities, source) => {
    if (entities.length === 0) return
    set((s) => {
      const map = { ...s.doc.entities }
      const changed: Entity[] = []
      for (const entity of groupTransformChanges(entities, source ?? s.doc.entities, s.settings.joinWallEnds).values()) {
        const previous = map[entity.id]
        if (!previous) continue
        map[entity.id] = entity
        changed.push(previous, entity)
      }
      if (changed.length === 0) return s
      return {
        doc: syncStairOpenings({ ...s.doc, entities: map }, changed),
        revision: s.revision + 1,
        dirty: true,
      }
    })
  },

  editDimension: (id, field, metres, fixed) => {
    const state = get()
    const entity = state.doc.entities[id]
    if (!Number.isFinite(metres) || metres <= 0) return '请输入有效的正长度'
    if (entity?.kind === 'wall' && field === 'length') {
      if (metres < 0.25 || metres > 1000) return '请输入 250 mm 至 1000 m 的墙长'
      const moving = fixed === 'a' ? 'b' : 'a'
      const point = endPoint(entity[fixed], metres, wallAngle(entity[fixed], entity[moving]))
      return state.editWall({ ...entity, [moving]: point }, true)
    }
    if (field === 'sizeX' || field === 'sizeZ') {
      const width = field === 'sizeX'
      if (entity?.kind === 'slab') {
        if (metres < 0.3 || metres > 200) return '楼板边长应在 300 mm 至 200 m 之间'
        const patch = width ? { w: metres } : { d: metres }
        const error = checkSlabHoles({ ...entity, ...patch })
        if (error) return error
        state.updateEntity(id, patch, true)
        return null
      }
      if (entity?.kind !== 'object') return '请选择构件或楼板'
      const size = footprintOf(state.doc, entity)
      if (!size) return '找不到构件的原始尺寸'
      if (metres < 0.001 || metres > 1000) return '构件尺寸应在 1 mm 至 1000 m 之间'
      const factor = metres / (entity.scale * size[width ? 0 : 1])
      if (!Number.isFinite(factor) || factor <= 0) return '构件比例无效'
      const patch = width ? { scaleX: factor } : { scaleZ: factor }
      const error = checkWorktopResize(entity, { ...entity, ...patch }, Object.values(state.doc.entities))
      if (error) return error
      state.updateEntity(id, patch, true)
      return null
    }
    if (entity?.kind !== 'opening' || field === 'length') return '此标注无法修改'
    const wall = state.doc.entities[entity.wallId]
    if (wall?.kind !== 'wall') return '找不到所属墙体'
    const width = field === 'width' ? metres : entity.width
    if (field === 'width' && width < 0.3) return '洞口宽度不能小于 300 mm'
    const offset = field === 'startGap' ? metres + width / 2
      : field === 'endGap' ? dist2(wall.a, wall.b) - metres - width / 2 : entity.offset
    const check = checkOpeningPlacement(wall, offset, width, entity.height, entity.sill, Object.values(state.doc.entities), id)
    if (!check.valid) return check.reason
    state.updateEntity(id, { offset, width }, true)
    return null
  },

  editWall: (wall, history, dragOrigin) => {
    const state = get()
    // Resolve joint membership at pointer-down. Snapping past a new corner must
    // not attach that corner to the rest of this drag.
    const source = dragOrigin ?? state.doc
    const before = source.entities[wall.id]
    if (before?.kind !== 'wall') return '墙体不存在'
    const edit = wallJointEdit(before, wall, Object.values(source.entities), state.settings.joinWallEnds)
    if (!edit.valid) return edit.reason
    if (history) state.beginHistory('调整墙体')
    const entities = { ...state.doc.entities }
    for (const [id, changed] of edit.changes) entities[id] = changed
    set({ doc: { ...state.doc, entities }, revision: state.revision + 1, dirty: true })
    return null
  },

  updateEntity: (id, patch, history = false, deferOpenings = false) => {
    const existing = get().doc.entities[id]
    if (!existing) return
    if (existing.kind === 'roof') patch = roofEdit(existing, patch, get().doc.levels)
    if (existing.kind === 'slab' && existing.holes?.length && patch.holes === undefined) {
      patch = { ...patch, holes: moveSlabHoles(existing, { ...existing, ...patch }) }
    }
    const updated = { ...existing, ...patch } as Entity
    const supported = existing.kind === 'object' && updated.kind === 'object'
      ? Object.fromEntries(moveWorktopItems(existing, updated, Object.values(get().doc.entities))) : {}
    if (history) get().beginHistory('修改')
    set((s) => ({
      doc: syncStairOpenings({
        ...s.doc,
        entities: { ...s.doc.entities, ...supported, [id]: updated },
      }, deferOpenings ? [] : [existing, updated]),
      settings: s.settings.planMode && !s.settings.planSite && siteEntity(updated) ? { ...s.settings, planSite:true } : s.settings,
      revision: s.revision + 1,
      dirty: true,
    }))
  },

  removeEntity: (id, history = true) => get().removeEntities([id], history),

  removeEntities: (ids, history = true) => {
    if (ids.length === 0) return
    if (history) get().beginHistory('删除')
    set((s) => {
      const entities = { ...s.doc.entities }
      const toRemove = new Set(ids)
      for (const id of ids) {
        const entity = entities[id]
        if (entity?.kind === 'wall') {
          for (const [otherId, other] of Object.entries(entities)) {
            if (other.kind === 'opening' && other.wallId === id) toRemove.add(otherId)
          }
        }
      }
      for (const id of toRemove) delete entities[id]
      return {
        doc: syncStairOpenings({
          ...s.doc,
          entities,
          entityOrder: s.doc.entityOrder.filter((id) => !toRemove.has(id)),
        }, ids.map(id => s.doc.entities[id]).filter(Boolean)),
        selectedId: s.selectedId && !toRemove.has(s.selectedId) ? s.selectedId : s.selectedIds.find(id => !toRemove.has(id)) ?? null,
        selectedIds: s.selectedIds.filter(id => !toRemove.has(id)),
        revision: s.revision + 1,
        dirty: true,
      }
    })
  },

  clipboard: null,
  pasteCount: 0,
  copySelected: () => {
    const s=get()
    const ids=groupSelectionIds(s.selectedIds.length?s.selectedIds:s.selectedId?[s.selectedId]:[],s.doc.entities)
    const selected=new Set(ids)
    const entities=Object.values(s.doc.entities).filter(e=>selected.has(e.id) || (e.kind==='opening' && selected.has(e.wallId)))
    if (entities.length) set({clipboard:{entities:structuredClone(entities),elevation:s.doc.levels.find(l=>l.id===s.doc.activeLevelId)?.elevation??0},pasteCount:0})
  },
  cutSelected: () => {
    const s=get()
    if (!s.selectedIds.length && !s.selectedId) return
    s.copySelected()
    if (get().clipboard) s.removeEntities(get().clipboard!.entities.map(e=>e.id))
  },
  selectAll: () => {
    const s=get()
    s.selectMany(s.doc.entityOrder.filter(id=>{
      const e=s.doc.entities[id]
      return e.kind!=='opening' && e.levelId===s.doc.activeLevelId
    }))
  },
  pasteClipboard: (translation) => {
    const s=get(), clipboard=s.clipboard
    if (!clipboard?.entities.length) return
    const offset=.7*(s.pasteCount+1)
    const [dx,dz]=translation??[offset,offset]
    const elevation=(s.doc.levels.find(l=>l.id===s.doc.activeLevelId)?.elevation??0)-clipboard.elevation
    const ids=new Map(clipboard.entities.map(e=>[e.id,uid(e.kind)]))
    const copies=structuredClone(clipboard.entities).map((e):Entity=>{
      const id=ids.get(e.id)!
      if (e.kind==='opening') return {...e,id,wallId:ids.get(e.wallId)!}
      const base={...e,id,levelId:s.doc.activeLevelId}
      if (base.kind==='wall') return {...base,a:[base.a[0]+dx,base.a[1]+dz],b:[base.b[0]+dx,base.b[1]+dz]}
      if (base.kind==='path') return {...base,points:base.points.map(([x,z])=>[x+dx,z+dz])}
      base.x+=dx
      base.z+=dz
      if (base.kind==='roof') base.eaveY+=elevation
      if (base.kind==='building') base.name+= ' 副本'
      if (base.kind==='slab' && e.kind==='slab') base.holes=moveSlabHoles(e,base)?.filter(h=>!h.stairId).map(h=>({...h,id:uid('hole')}))
      return base
    })
    s.beginHistory('粘贴')
    s.addEntities(copies,false)
    const selectedIds=copies.filter(e=>e.kind!=='opening').map(e=>e.id)
    set({selectedId:selectedIds.at(-1)??null,selectedIds,pasteCount:s.pasteCount+1,tool:'select',activeModelId:null})
  },
  duplicateSelected: () => {
    const previous=get().clipboard, count=get().pasteCount
    get().copySelected()
    if (get().clipboard!==previous) {
      const sources=get().clipboard!.entities
      const building=sources.length===1 && sources[0].kind==='building' ? sources[0] : null
      get().pasteClipboard(building?[building.width+4,0]:undefined)
    }
    set({clipboard:previous,pasteCount:count})
  },
  fillRooms: () => {
    const s=get()
    const result=completeLevelRooms(s.doc,s.doc.activeLevelId,s.toolOptions,{...s.toolOptions.plan,autoSlab:true,autoDoor:false,autoWindow:false,autoRoof:false})
    const slabs=result.entities.filter((e):e is SlabEntity=>e.kind==='slab')
    if(slabs.length) s.addEntities(slabs)
    return {slabs,message:slabs.length?`已按房间轮廓补齐 ${slabs.length} 块楼板`:result.rooms?'现有楼板已覆盖所有房间':'请先用墙围合房间',warning:!result.rooms}
  },

  alignStairStack: (anchorId) => {
    const state = get()
    const plan = previewStairStack(state.doc, anchorId)
    const skipped = plan.rows.filter(row => !row.ready).map(row => `${row.levelName}：${row.message}`)
    const additions: Entity[] = []
    const changes: Entity[] = []
    let aligned = 0
    for (const row of plan.rows) {
      if (!row.ready || !row.candidate) continue
      const candidate = { ...row.candidate }
      const existing = state.doc.entities[candidate.id]
      if (existing?.kind === 'object') {
        if (!stairStackCandidateChanged(existing, candidate)) continue
        changes.push(candidate)
        aligned++
      } else {
        candidate.id = uid('object')
        additions.push(candidate)
      }
    }
    const added = additions.length
    if (!added && !aligned) {
      return { added, aligned, skipped, message: plan.error ?? (skipped.length ? `没有可安全应用的楼层 · ${skipped.join('；')}` : '楼梯位置与尺寸已对齐，无需修改') }
    }
    const edits = [...changes, ...additions]
    const entities = { ...state.doc.entities }
    for (const entity of edits) entities[entity.id] = entity
    const doc = syncStairOpenings({
      ...state.doc,
      entities,
      entityOrder: [...state.doc.entityOrder, ...additions.map(entity => entity.id)],
    }, edits)
    state.beginHistory('跨楼层楼梯对齐')
    set({ doc, selectedId: anchorId, selectedIds: [anchorId], revision: state.revision + 1, dirty: true })
    const parts = []
    if (added) parts.push(`新增 ${added} 部`)
    if (aligned) parts.push(`对齐 ${aligned} 部`)
    if (skipped.length) parts.push(`跳过 ${skipped.length} 层：${skipped.join('；')}`)
    return { added, aligned, skipped, message: parts.join(' · ') }
  },

  undo: () =>
    set((s) => {
      const previous = s.past[s.past.length - 1]
      if (!previous) return s
      const current = takeSnapshot(s)
      return {
        ...withSnapshot(s, previous.doc),
        past: s.past.slice(0, -1),
        future: [{ label: previous.label, doc: current }, ...s.future].slice(0, 50),
      }
    }),

  redo: () =>
    set((s) => {
      const next = s.future[0]
      if (!next) return s
      const current = takeSnapshot(s)
      return {
        ...withSnapshot(s, next.doc),
        past: [...s.past.slice(-49), { label: next.label, doc: current }],
        future: s.future.slice(1),
      }
    }),

  setActiveLevel: (id) => {
    if (!get().doc.levels.some((level) => level.id === id)) return
    set((s) => ({
      doc: { ...s.doc, activeLevelId: id }, selectedId: null, selectedIds: [],
      revision: s.revision + Number(s.doc.activeLevelId !== id),
    }))
  },

  addLevel: (history = true, inheritSlabs = true) => {
    const state = get()
    const top = state.doc.levels.reduce((a, b) => a.elevation >= b.elevation ? a : b)
    const { doc, result } = upperFloor(state, top, {
      id: uid('level'), name: `第${state.doc.levels.length + 1}层`, elevation: 0,
    }, true, inheritSlabs)
    if (history) get().beginHistory('新增楼层')
    set({ doc, selectedId: null, selectedIds: [], revision: state.revision + 1, dirty: true })
    return result
  },

  fillFromBelow: () => {
    const state = get()
    const target = state.doc.levels.find(l => l.id === state.doc.activeLevelId)!
    const source = adjacentLevel(state.doc.levels, target.id, -1)
    if (!source) return { slabs: [], message: '当前层下方没有楼层', warning: true }
    const { doc, result } = upperFloor(state, source, target, false)
    if (result.slabs.length) {
      state.beginHistory('沿下层轮廓铺板')
      set({ doc, revision: state.revision + 1, dirty: true })
    }
    return result
  },

  duplicateLevel: (sourceLevelId, options) => {
    const state = get()
    const source = state.doc.levels.find((level) => level.id === sourceLevelId)
    if (!source) return false
    const targetId = uid('level')
    const copies = buildLevelCopy(
      Object.values(state.doc.entities),
      sourceLevelId,
      targetId,
      options?.withFurniture ?? false,
    )
    if (copies.length === 0) return false
    get().beginHistory('复制楼层平面')
    set((s) => {
      const top = Math.max(...s.doc.levels.map((level) => level.elevation))
      const level: Level = {
        id: targetId,
        name: `第${s.doc.levels.length + 1}层`,
        elevation: top + (s.buildingSession?.floorHeight ?? LEVEL_HEIGHT),
      }
      const entities = liftBuildingRoofs(s, level, top, copies)
      for (const entity of copies) entities[entity.id] = entity
      return {
        doc: syncStairOpenings({
          ...s.doc,
          levels: [...s.doc.levels, level],
          activeLevelId: level.id,
          entities,
          entityOrder: [...s.doc.entityOrder, ...copies.map((entity) => entity.id)],
        }, copies),
        selectedId: null,
        selectedIds: [],
        revision: s.revision + 1,
        dirty: true,
      }
    })
    return true
  },

  updateLevel: (id, patch) => {
    const state = get()
    const level = state.doc.levels.find((item) => item.id === id)
    if (!level) return
    const elevation = patch.elevation ?? level.elevation
    const name = patch.name?.trim() || level.name
    if (!Number.isFinite(elevation) || (elevation === level.elevation && name === level.name)) return
    const delta = elevation - level.elevation
    const entities = { ...state.doc.entities }
    if (delta) {
      for (const entity of Object.values(entities)) {
        if (entity.kind === 'roof' && entity.levelId === id) {
          entities[entity.id] = { ...entity, eaveY: entity.eaveY + delta }
        }
      }
    }
    state.beginHistory('修改楼层')
    const levels = state.doc.levels.map((item) => item.id === id ? { id, name, elevation } : item)
    set({ doc: syncStairOpenings({ ...state.doc, levels, entities }, [], state.doc.levels), revision: state.revision + 1, dirty: true })
  },

  deleteLevel: (id) => {
    const snapshot = get()
    if (snapshot.doc.levels.length <= 1) return
    const relevant = Object.values(snapshot.doc.entities).filter(
      (e) => e.kind !== 'opening' && e.levelId === id,
    )
    const wallIds = new Set(relevant.filter((e) => e.kind === 'wall').map((e) => e.id))
    const openings = Object.values(snapshot.doc.entities).filter(
      (e) => e.kind === 'opening' && wallIds.has(e.wallId),
    )
    if (relevant.length + openings.length > 0) return
    get().beginHistory('删除楼层')
    set((s) => {
      const levels = s.doc.levels.filter((l) => l.id !== id)
      return {
        doc: syncStairOpenings({
          ...s.doc,
          entities: { ...s.doc.entities },
          levels,
          activeLevelId: s.doc.activeLevelId === id ? levels[0].id : s.doc.activeLevelId,
        }, [], s.doc.levels),
        revision: s.revision + 1,
        dirty: true,
      }
    })
  },

  registerCustomAsset: (asset) =>
    set((s) => ({
      doc: { ...s.doc, customAssets: [...s.doc.customAssets.filter((a) => a.id !== asset.id), asset] },
      revision: s.revision + 1,
      dirty: true,
    })),

  loadDocument: (doc) =>
    set((s) => ({
      doc: structuredClone(doc),
      clipboard: null,
      pasteCount: 0,
      buildingSession: null,
      selectedId: null,
      selectedIds: [],
      past: [],
      future: [],
      revision: s.revision + 1,
      dirty: false,
      tool: 'select',
      activeModelId: null,
      buildingDraft: null,
      settings: { ...s.settings, planMode: false, planSite: false, sectionHeight: null },
    })),

  newProject: (doc = createBlankDocument()) =>
    set((s) => ({
      doc: structuredClone(doc),
      clipboard: null,
      pasteCount: 0,
      buildingSession: null,
      selectedId: null,
      selectedIds: [],
      past: [],
      future: [],
      revision: s.revision + 1,
      dirty: false,
      tool: 'select',
      activeModelId: null,
      buildingDraft: null,
      toolOptions: { ...s.toolOptions, path: { ...s.toolOptions.path, type: 'road' } },
      settings: { ...s.settings, planMode: false, planSite: false, sectionHeight: null },
    })),

  markClean: () => set({ dirty: false }),
})

// Keep synchronous edits private until validation finishes. Store actions and
// imperative getState/setState callers (including the AI executor) share the
// same draft. React, rendering and autosave see only the committed state.
let draft: EditorState | undefined

export const useEditor = create<EditorState>()((set, get, api) => {
  api.getState = () => draft ?? get()
  api.setState = (patch, replace?: boolean) => {
    if (!draft) {
      if (replace) set(patch as EditorState, true)
      else set(patch)
      return
    }
    const next = typeof patch === 'function' ? patch(draft) : patch
    if (next !== draft) draft = replace ? next as EditorState : { ...draft, ...next }
  }
  return editorState(api.setState, api.getState, api)
})

export const inAtomicEdit = () => draft !== undefined

export function atomicEdit(label: string, edit: () => void, commit = true) {
  if (draft) throw new Error('不支持嵌套编辑事务。')
  const before = useEditor.getState()
  draft = before
  let after: EditorState
  try {
    edit()
    after = useEditor.getState()
  } finally {
    draft = undefined
  }
  if (!commit || after === before) return
  // Selection and clipboard-only operations preserve the redo chain.
  if (after.past !== before.past) {
    after = { ...after, past: [...before.past.slice(-49), { label, doc: takeSnapshot(before) }], future: [] }
  }
  useEditor.setState(after, true)
}

export const MODEL_CATEGORY_LABELS: Record<ModelCategory, string> = {
  living: '客厅',
  bedroom: '卧室',
  dining: '餐厅',
  kitchen: '厨房',
  bathroom: '卫浴',
  office: '书房',
  laundry: '洗衣房',
  outdoor: '户外生活',
  vegetation: '植被园艺',
  street: '街道设施',
  infrastructure: '道路与市政',
  vehicles: '交通工具',
  structure: '结构构件',
  custom: '导入模型',
}
