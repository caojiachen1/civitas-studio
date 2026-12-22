import { objectSize } from '../editor/objectSize'
import { createElement, useMemo, useState } from 'react'
import { auditStairs, stairMetrics, stairOpening, type StairAudit } from '../editor/circulation'
import { checkSlabHoles, moveSlabHoles } from '../editor/builders/slabs'
import { adjacentLevel, floorLayout, panelsIntersect } from '../editor/floorLayout'
import { canLinkStair, openingStatus } from '../editor/stairOpenings'
import { previewStairStack } from '../editor/stairStack'
import { checkWorktopResize, checkOpeningPlacement, checkPathPlacement } from '../editor/validation'
import { endPoint, formatLength, formatSize, wallAngle } from '../editor/precision'
import { getPathBundle } from '../editor/geom'
import { ProjectBrowser } from './ProjectBrowser'
import {
  Armchair,
  BrickWall,
  Building2,
  ChevronLeft,
  Copy,
  DoorOpen,
  Focus,
  Home,
  Layers,
  Route,
  Trash2,
  Trees,
  Waves,
  X,
} from 'lucide-react'
import { useEditor, uid } from '../editor/store'
import { useRuntime } from '../editor/runtime'
import { getEditorScene } from '../editor/engineRef'
import { cutFloorOpening } from '../editor/slabHoles'
import { BUILDING_TEMPLATES } from '../editor/buildings'
import { getModel } from '../models/registry'
import {
  DOOR_STYLES,
  SLAB_STYLES,
  WALL_COLORS,
  WINDOW_STYLES,
  type BuildingEntity,
  type Entity,
  type OpeningEntity,
  type PathEntity,
  type RoofEntity,
  type RoofFinish,
  type SlabEntity,
  type SlabStyle,
  type WallEntity,
} from '../editor/types'
import { NumberField, Section, Segmented, Slider, Swatch, Toggle } from './common'
import {
  ROOF_FINISH_LABELS,
  ROOF_STYLE_LABELS,
  entityDisplayName,
  pathTypeLabel,
  slabStyleLabel,
} from './labels'

type Update = (patch: Record<string, unknown>, history?: boolean) => void

const FINISHES: { id: RoofFinish; color: string }[] = [
  { id: 'terracotta', color: '#a75f46' },
  { id: 'slate', color: '#5f686b' },
  { id: 'charcoal', color: '#41474a' },
  { id: 'copper', color: '#6d8b7b' },
  { id: 'shingle', color: '#6c5b48' },
]

function entityIcon(entity: Entity) {
  if (entity.kind === 'wall') return BrickWall
  if (entity.kind === 'opening') return DoorOpen
  if (entity.kind === 'path') return entity.pathType === 'river' ? Waves : Route
  if (entity.kind === 'slab') return Layers
  if (entity.kind === 'roof') return Home
  if (entity.kind === 'building') return Building2
  return Armchair
}

function kindEyebrow(entity: Entity): string {
  if (entity.kind === 'wall') return 'WALL'
  if (entity.kind === 'opening') return entity.type === 'door' ? 'DOOR' : 'WINDOW'
  if (entity.kind === 'path') return 'PATH'
  if (entity.kind === 'slab') return 'FLOOR'
  if (entity.kind === 'roof') return 'ROOF'
  if (entity.kind === 'building') return 'BUILDING'
  return 'OBJECT'
}

function LevelSelect({
  entity,
  update,
  disabled = false,
}: {
  entity: Entity
  update: Update
  disabled?: boolean
}) {
  const levels = useEditor((state) => state.doc.levels)
  const unit = useEditor((state) => state.settings.lengthUnit)
  const wall = useEditor((state) =>
    entity.kind === 'opening' ? state.doc.entities[entity.wallId] : null,
  )
  const levelId = entity.kind === 'opening' && wall?.kind === 'wall' ? wall.levelId : entity.kind === 'opening' ? '' : entity.levelId

  return (
    <Section title="所属楼层">
      <label className="select-field">
        <span>楼层</span>
        <select
          value={levelId}
          disabled={disabled || entity.kind === 'opening'}
          onChange={(event) => update({ levelId: event.target.value }, true)}
        >
          {levels.map((level) => (
            <option key={level.id} value={level.id}>
              {level.name} · {formatLength(level.elevation, unit)}
            </option>
          ))}
        </select>
      </label>
      {entity.kind === 'opening' && <p className="micro-hint">门窗的楼层由所属墙体决定。</p>}
    </Section>
  )
}

function WallFields({ wall, update }: { wall: WallEntity; update: Update }) {
  const entities = useEditor((state) => state.doc.entities)
  const openings = useMemo(
    () => Object.values(entities).filter((entity) => entity.kind === 'opening' && entity.wallId === wall.id),
    [entities, wall.id],
  )
  const length = Math.hypot(wall.b[0] - wall.a[0], wall.b[1] - wall.a[1])
  const join = useEditor((state) => state.settings.joinWallEnds)
  const fixed = useRuntime((state) => state.fixedWallEnd)
  const angle = wallAngle(wall.a, wall.b)
  const reshape = (len: number, degrees: number) => update(fixed === 'a'
    ? { b: endPoint(wall.a, len, degrees) }
    : { a: endPoint(wall.b, len, degrees + 180) })
  const setEndpoint = (which: 'a' | 'b', axis: 0 | 1, value: number) => {
    const next: [number, number] = [...(which === 'a' ? wall.a : wall.b)] as [number, number]
    next[axis] = value
    update({ [which]: next })
  }

  return (
    <>
      <Section title="墙体几何">
        <Toggle checked={join} label="联动相接墙端" hint="移动共用端点时保持墙角闭合" onChange={(joinWallEnds) => useEditor.getState().patchSettings({ joinWallEnds })} />
        <Segmented value={fixed} onChange={(fixedWallEnd) => useRuntime.setState({ fixedWallEnd })} options={[{ value: 'a', label: '固定起点 A' }, { value: 'b', label: '固定终点 B' }]} />
        <div className="field-grid two">
          <NumberField label="轴线长度" value={length} min={0.25} step={0.001} suffix="m" onChange={(len) => reshape(len, angle)} />
          <NumberField label="方向角" value={angle} step={1} suffix="°" onChange={(degrees) => reshape(length, degrees)} />
        </div>
        <div className="field-grid two">
          <NumberField label="A · X" value={wall.a[0]} step={0.1} suffix="m" onChange={(value) => setEndpoint('a', 0, value)} />
          <NumberField label="A · Z" value={wall.a[1]} step={0.1} suffix="m" onChange={(value) => setEndpoint('a', 1, value)} />
          <NumberField label="B · X" value={wall.b[0]} step={0.1} suffix="m" onChange={(value) => setEndpoint('b', 0, value)} />
          <NumberField label="B · Z" value={wall.b[1]} step={0.1} suffix="m" onChange={(value) => setEndpoint('b', 1, value)} />
        </div>
        <p className="micro-hint">方向角从 +X 向 +Z 量取。按 Shift 加方向键可微调 1 mm。</p>
        <div className="field-grid two">
          <NumberField label="墙高" value={wall.height} min={0.6} max={8} step={0.1} suffix="m" onChange={(height) => update({ height })} />
          <NumberField
            label="墙厚"
            value={wall.thickness}
            min={0.06}
            max={0.6}
            step={0.01}
            suffix="m"
            onChange={(thickness) => update({ thickness })}
          />
        </div>
      </Section>
      <Section title="墙面颜色">
        <div className="swatch-grid">
          {WALL_COLORS.map((color) => (
            <Swatch
              key={color.id}
              color={color.color}
              name={color.name}
              selected={wall.color === color.color}
              onClick={() => update({ color: color.color })}
            />
          ))}
        </div>
      </Section>
      <Section title="墙体信息">
        <div className="readout-row">
          <span>门窗洞口</span>
          <strong>{openings.length}</strong>
        </div>
        <p className="micro-hint">单击平面图上的白底尺寸可修改墙长。拖动端点可吸附至邻近墙。</p>
      </Section>
    </>
  )
}

function OpeningFields({
  opening,
  update,
  begin,
}: {
  opening: OpeningEntity
  update: Update
  begin: () => void
}) {
  const wall = useEditor((state) => state.doc.entities[opening.wallId])
  const select = useEditor((state) => state.select)
  const unit = useEditor((state) => state.settings.lengthUnit)
  const wallLength = wall && wall.kind === 'wall' ? Math.hypot(wall.b[0] - wall.a[0], wall.b[1] - wall.a[1]) : 0
  const styles = opening.type === 'door' ? DOOR_STYLES : WINDOW_STYLES
  const current = styles.find((style) => style.id === opening.style) ?? styles[0]
  const maxOffset = Math.max(opening.width / 2 + 0.12, wallLength - opening.width / 2 - 0.12)

  return (
    <>
      <Section title="门窗样式">
        <div className="style-choice-list compact">
          {styles.map((style) => (
            <button
              key={style.id}
              type="button"
              className={`style-choice ${opening.style === style.id ? 'is-active' : ''}`}
              onClick={() =>
                update({
                  style: style.id,
                  width: style.width,
                  height: style.height,
                  sill: opening.type === 'window' ? (style as { sill: number }).sill : 0,
                })
              }
            >
              <span className={`choice-swatch ${opening.type === 'door' && (style as { glass?: boolean }).glass ? 'is-glass' : ''} ${opening.type === 'window' ? 'window' : 'door'}`} />
              <span className="choice-copy">
                <strong>{style.name}</strong>
                <small>
                  {formatSize(style.width, style.height, unit)}
                </small>
              </span>
            </button>
          ))}
        </div>
        <p className="micro-hint">
          当前样式：{current.name} · 墙体长度 {formatLength(wallLength, unit)}
        </p>
      </Section>
      {opening.type === 'door' && (
        <Section title="开启状态">
          {opening.style === 'garage' ? (
            <>
              <Slider label="卷帘开启" value={Math.abs(opening.openAngle ?? 0)}
                min={0} max={135} step={1} onBegin={begin}
                onChange={(openAngle) => update({ openAngle },false)}
                display={Math.round(Math.abs(opening.openAngle ?? 0)*100/135)+'%'} />
              <p className="micro-hint">卷帘向上收起，两侧导轨和顶部卷箱保留。</p>
            </>
          ) : (
            <>
              {!['double', 'sliding'].includes(opening.style) && (
                <Segmented
                  value={opening.hinge ?? 'left'}
                  onChange={(hinge) => update({ hinge })}
                  options={[
                    { value: 'left', label: '左开' },
                    { value: 'right', label: '右开' },
                  ]}
                />
              )}
              <Slider
                label={opening.style === 'sliding' ? '开启程度' : '开启角度'}
                value={opening.openAngle ?? 0}
                min={-135}
                max={135}
                step={1}
                onBegin={begin}
                onChange={(openAngle) => update({ openAngle }, false)}
                display={
                  opening.style === 'sliding'
                    ? `${Math.round((Math.abs(opening.openAngle ?? 0) / 135) * 100)}%${(opening.openAngle ?? 0) < 0 ? ' · 左滑' : ''}`
                    : `${Math.round(opening.openAngle ?? 0)}°`
                }
              />
              <p className="micro-hint">0° 为关闭；负值向墙体另一侧开启。</p>
            </>
          )}
        </Section>
      )}
      <Section title="洞口位置">
        <NumberField label="中心距墙起点" value={opening.offset} min={opening.width / 2 + 0.12} max={maxOffset} step={0.001} suffix="m" onChange={(offset) => update({ offset })} />
        <Slider
          label="距墙体起点"
          value={Math.min(opening.offset, maxOffset)}
          min={opening.width / 2 + 0.12}
          max={maxOffset}
          step={0.001}
          onBegin={begin}
          onChange={(offset) => update({ offset }, false)}
          display={formatLength(opening.offset, unit)}
        />
        <div className="field-grid two">
          <NumberField label="洞口宽" value={opening.width} min={0.3} max={Math.max(0.4, wallLength - 0.24)} step={0.05} suffix="m" onChange={(width) => update({ width })} />
          <NumberField label="洞口高" value={opening.height} min={0.3} max={4} step={0.05} suffix="m" onChange={(height) => update({ height })} />
        </div>
        {opening.type === 'window' && (
          <NumberField label="窗台高" value={opening.sill} min={0} max={3} step={0.05} suffix="m" onChange={(sill) => update({ sill })} />
        )}
      </Section>
      <Section title="关联墙体">
        <div className="readout-row">
          <span>墙体编号</span>
          <strong className="mono">{opening.wallId}</strong>
        </div>
        <button
          type="button"
          className="soft-button wide"
          onClick={() => select(opening.wallId)}
        >
          <BrickWall size={14} /> 选中所属墙体
        </button>
      </Section>
    </>
  )
}

function BuildingFields({ building }: { building: BuildingEntity }) {
  const unit = useEditor((state) => state.settings.lengthUnit)
  const enterBuilding = useEditor((state) => state.enterBuilding)
  const furnishBuilding = useEditor((state) => state.furnishBuilding)
  const landscapeSelectedBuilding = useEditor((state) => state.landscapeSelectedBuilding)
  const toast = useRuntime((state) => state.toast)
  const template = BUILDING_TEMPLATES.find((item) => item.id === building.templateId) ?? BUILDING_TEMPLATES[0]
  const interiorCount = Object.keys(building.interior.entities).length
  return (
    <>
      <Section title="建筑信息">
        <div className="readout-row">
          <span>模板</span>
          <strong>{template.name}</strong>
        </div>
        <div className="readout-row">
          <span>尺寸</span>
          <strong className="mono">
            {formatSize(building.width, building.depth, unit)}
          </strong>
        </div>
        <div className="readout-row">
          <span>层数 / 层高</span>
          <strong className="mono">
            {building.floors} 层 · {formatLength(building.floorHeight, unit)}
          </strong>
        </div>
        <div className="readout-row">
          <span>内部构件</span>
          <strong className="mono">{interiorCount}</strong>
        </div>
        <button type="button" className="soft-button wide" onClick={() => enterBuilding(building.id)}>
          <Building2 size={14} /> 进入建筑（外骨架 / 内饰）
        </button>
        <div className="button-row">
          <button
            type="button"
            className="soft-button"
            onClick={() => {
              const result = furnishBuilding(building.id)
              toast(
                result.items > 0
                  ? `已为 ${result.rooms} 个房间摆放 ${result.items} 件家具`
                  : '没有可精装的闭合房间',
                result.items > 0 ? 'success' : 'info',
              )
            }}
          >
            <Armchair size={14} /> 精装整栋
          </button>
          <button
            type="button"
            className="soft-button"
            onClick={() => {
              const result = landscapeSelectedBuilding(building.id)
              toast(
                result && result.entities.length > 0
                  ? `已布置 ${result.props} 个庭院构件${result.path ? '和门前步道' : ''}`
                  : '周边已有庭院或空间不足，未新增构件',
                result && result.entities.length > 0 ? 'success' : 'info',
              )
            }}
          >
            <Trees size={14} /> 布置庭院
          </button>
        </div>
        <p className="micro-hint">也可以直接双击城市中的建筑进入；进入后顶部栏切换骨架/内饰与楼层。「精装整栋」按房间识别类型并自动摆家具。</p>
      </Section>
    </>
  )
}

function PathFields({ path, update }: { path: PathEntity; update: Update }) {
  const length = getPathBundle(path).length
  const unit = useEditor((state) => state.settings.lengthUnit)

  const updatePoint = (index: number, axis: 0 | 1, value: number) => {
    const points = path.points.map((point) => [...point] as [number, number])
    points[index][axis] = value
    update({ points })
  }

  const addPoint = () => {
    if (path.points.length < 2) return
    const last = path.points[path.points.length - 1]
    const prev = path.points[path.points.length - 2]
    const dx = last[0] - prev[0]
    const dz = last[1] - prev[1]
    const len = Math.hypot(dx, dz) || 1
    const next: [number, number] = [last[0] + (dx / len) * 3, last[1] + (dz / len) * 3]
    update({ points: [...path.points, next] })
  }

  const removePoint = (index: number) => {
    if (path.points.length <= (path.closed ? 3 : 2)) return
    update({ points: path.points.filter((_, pointIndex) => pointIndex !== index) })
  }

  return (
    <>
      <Section title="路径参数">
        <div className="readout-row">
          <span>类型</span>
          <strong>{pathTypeLabel(path.pathType)}</strong>
        </div>
        {path.pathType !== 'fence' && !(path.pathType === 'river' && path.closed) && (
          <NumberField label="宽度" value={path.width} min={0.5} max={40} step={0.1} suffix="m" onChange={(width) => update({ width })} />
        )}
        {path.pathType === 'river' && path.closed && (
          <p className="micro-hint">闭合河流已生成池塘，水面由闭合曲线围合，岸带自动生成。</p>
        )}
        {(path.pathType === 'road' || path.pathType === 'bridge') && (
          <Segmented
            compact
            value={String(path.lanes) === '4' ? '4' : '2'}
            onChange={(value) => update({ lanes: Number(value) })}
            options={[
              { value: '2', label: '2 车道' },
              { value: '4', label: '4 车道' },
            ]}
          />
        )}
        {(path.pathType === 'road' || path.pathType === 'bridge') && (
          <Toggle checked={path.sidewalk} onChange={(sidewalk) => update({ sidewalk })} label="人行道" />
        )}
        {path.pathType === 'bridge' && (
          <>
            <NumberField label="桥面高度" value={path.bridgeHeight} min={0.8} max={20} step={0.2} suffix="m" onChange={(bridgeHeight) => update({ bridgeHeight })} />
            <Toggle checked={path.railings} onChange={(railings) => update({ railings })} label="桥梁护栏" />
          </>
        )}
        {path.pathType === 'fence' && (
          <Segmented
            value={path.style}
            onChange={(style) => update({ style })}
            options={[
              { value: 'wood', label: '木' },
              { value: 'metal', label: '金属' },
              { value: 'hedge', label: '绿篱' },
              { value: 'stone', label: '石墙' },
            ]}
          />
        )}
        {path.pathType === 'footpath' && (
          <Segmented
            value={path.style}
            onChange={(style) => update({ style })}
            options={[
              { value: 'stone', label: '石材' },
              { value: 'gravel', label: '碎石' },
            ]}
          />
        )}
        <div className="readout-row">
          <span>中心线长度</span>
          <strong>{formatLength(length, unit)}</strong>
        </div>
        {path.points.length >= 3 && (
          <Toggle
            checked={Boolean(path.closed)}
            onChange={(closed) => update({ closed })}
            label="闭合路径"
            hint="形成环路 / 池塘"
          />
        )}
      </Section>
      <Section
        title="曲线控制点"
        aside={
          <button type="button" className="text-button" onClick={addPoint}>
            追加点
          </button>
        }
      >
        <div className="point-list">
          {path.points.map((point, index) => (
            <div className="point-row" key={index}>
              <span className="point-index">{index + 1}</span>
              <NumberField
                value={point[0]} suffix="m"
                step={0.25}
                compact
                onChange={(value) => updatePoint(index, 0, value)}
              />
              <NumberField
                value={point[1]} suffix="m"
                step={0.25}
                compact
                onChange={(value) => updatePoint(index, 1, value)}
              />
              <button
                type="button"
                className="point-delete"
                disabled={path.points.length <= (path.closed ? 3 : 2)}
                onClick={() => removePoint(index)}
                title="删除控制点"
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
        <p className="micro-hint">
          选中路径后可直接拖动场景中的控制点；{path.closed ? '闭合' : '开放'}曲线共 {path.points.length} 个点。
        </p>
      </Section>
    </>
  )
}

function SlabFields({ slab, update }: { slab: SlabEntity; update: Update }) {
  const toast = useRuntime((state) => state.toast)
  const doc = useEditor(s => s.doc)
  const unit = useEditor(s => s.settings.lengthUnit)
  const defaults = useEditor(s => s.toolOptions.slab)
  const below = adjacentLevel(doc.levels, slab.levelId, -1)
  const panels = below ? floorLayout(doc, below.id, defaults).panels : []
  const [source, setSource] = useState(0)
  const index = source < panels.length ? source : 0
  const align = () => {
    const { x, z, rot, w, d, outline, voids } = panels[index]
    const aligned = { ...slab, x, z, rot, w, d, outline, voids }
    if (Object.values(doc.entities).some(e => e.kind === 'slab' && e.levelId === slab.levelId &&
      e.id !== slab.id && panelsIntersect(e, aligned))) return toast('目标位置已有其他楼板，请选择另一块下层楼板', 'warn')
    const manual = moveSlabHoles(slab, aligned)?.filter(h => !h.stairId)
    if (checkSlabHoles({ ...aligned, holes: manual })) return toast('对齐后手动洞口会超出范围，请先调整洞口', 'warn')
    update({ x, z, rot, w, d, outline, voids, holes: manual })
    toast(`已对齐${below!.name}，保留当前板厚和材质`, 'success')
  }
  const holes = slab.holes ?? []
  const updateHole = (index: number, patch: Record<string, number>) => {
    update({
      holes: holes.map((hole, holeIndex) =>
        holeIndex === index ? { ...hole, ...patch } : hole,
      ),
    })
  }
  return (
    <>
      <Section title="楼板尺寸">
        {panels.length > 0 && <>
          {panels.length > 1 && <label className="select-field">
            <span>下层轮廓</span>
            <select value={index} onChange={event => setSource(Number(event.target.value))}>
              {panels.map((p, i) => <option key={i} value={i}>
                {i + 1} · {formatSize(p.w, p.d, unit)} · X {formatLength(p.x, unit)} / Z {formatLength(p.z, unit)}
              </option>)}
            </select>
          </label>}
          <button type="button" className="soft-button" data-automation-id="align-slab-below" onClick={align}>
            <Layers size={14} /> 对齐下层楼板
          </button>
          <p className="micro-hint">{below!.name} · {formatSize(panels[index].w, panels[index].d, unit)} · 同步位置、尺寸和角度</p>
        </>}
        <div className="field-grid two">
          <NumberField label="宽度 X" value={slab.w} min={0.3} max={200} step={0.001} suffix="m" onChange={(w) => update({ w })} />
          <NumberField label="进深 Z" value={slab.d} min={0.3} max={200} step={0.001} suffix="m" onChange={(d) => update({ d })} />
          <NumberField label="板厚" value={slab.thickness} min={0.04} max={1} step={0.02} suffix="m" onChange={(thickness) => update({ thickness })} />
          <NumberField
            label="旋转"
            value={(slab.rot * 180) / Math.PI}
            step={5}
            suffix="°"
            precision={1}
            onChange={(degrees) => update({ rot: (degrees * Math.PI) / 180 })}
          />
        </div>
      </Section>
      <Section
        title="楼板洞口 / 楼梯井"
        aside={
          <button
            type="button"
            className="text-button"
            onClick={() => {
              const hole = {
                id: uid('hole'),
                x: slab.x,
                z: slab.z,
                w: Math.min(3, slab.w * 0.75),
                d: Math.min(4, slab.d * 0.75),
                rot: slab.rot,
              }
              const error = checkSlabHoles({ ...slab, holes: [...holes, hole] })
              if (error) return toast(error, 'warn')
              update({ holes: [...holes, hole] })
              toast('已在楼板中心开洞，可继续调整位置和尺寸', 'success')
            }}
          >
            + 添加洞口
          </button>
        }
      >
        {holes.length === 0 ? (
          <p className="micro-hint">暂无洞口，楼板是实心的。</p>
        ) : (
          <div className="hole-list">
            {holes.map((hole, index) => hole.stairId ? (
              <div className="hole-item" key={hole.id}>
                <div className="readout-row"><span>自动楼梯洞</span><strong>{formatSize(hole.w, hole.d, unit)}</strong></div>
                <button type="button" className="soft-button" onClick={() => {
                  const stair = doc.entities[hole.stairId!]
                  if (stair?.kind !== 'object') return
                  const state = useEditor.getState()
                  state.setActiveLevel(stair.levelId)
                  state.select(stair.id)
                }}>定位下层楼梯</button>
              </div>
            ) : (
              <div className="hole-item" key={hole.id}>
                <div className="point-row">
                  <span className="point-index">{index + 1}</span>
                  <NumberField
                    value={hole.x} suffix="m"
                    step={0.25}
                    compact
                    onChange={(x) => updateHole(index, { x })}
                  />
                  <NumberField
                    value={hole.z} suffix="m"
                    step={0.25}
                    compact
                    onChange={(z) => updateHole(index, { z })}
                  />
                  <button
                    type="button"
                    className="point-delete"
                    title="删除洞口"
                    onClick={() => update({ holes: holes.filter((_, holeIndex) => holeIndex !== index) })}
                  >
                    <X size={12} />
                  </button>
                </div>
                <div className="field-grid two">
                  <NumberField
                    label="洞宽"
                    value={hole.w}
                    min={0.2}
                    max={40}
                    step={0.1}
                    suffix="m"
                    onChange={(w) => updateHole(index, { w })}
                  />
                  <NumberField
                    label="洞深"
                    value={hole.d}
                    min={0.2}
                    max={40}
                    step={0.1}
                    suffix="m"
                    onChange={(d) => updateHole(index, { d })}
                  />
                </div>
                <NumberField label="洞口旋转" value={hole.rot * 180 / Math.PI} step={1} suffix="°" onChange={(degrees) => updateHole(index, { rot: degrees * Math.PI / 180 })} />
              </div>
            ))}
          </div>
        )}
        <p className="micro-hint">
          自动洞口跟随下层楼梯，可在楼梯属性中关闭联动。手动洞口可单独调整。
        </p>
      </Section>
      <Section title="面层材质">
        <div className="slab-style-grid compact">
          {SLAB_STYLES.map((style: { id: SlabStyle; name: string; top: string; color: string }) => (
            <button
              key={style.id}
              type="button"
              className={`slab-style ${slab.style === style.id ? 'is-active' : ''}`}
              onClick={() => update({ style: style.id })}
            >
              <span className="slab-preview" style={{ background: `linear-gradient(135deg, ${style.top}, ${style.color})` }} />
              <span>{style.name}</span>
            </button>
          ))}
        </div>
        <p className="micro-hint">当前：{slabStyleLabel(slab.style)}</p>
      </Section>
    </>
  )
}

function RoofFields({ roof, update }: { roof: RoofEntity; update: Update }) {
  return (
    <>
      <Section title="屋顶形式">
        <Segmented
          value={roof.style}
          onChange={(style) => update({ style })}
          options={[
            { value: 'gable', label: '双坡' },
            { value: 'hip', label: '四坡' },
            { value: 'flat', label: '平顶' },
            { value: 'shed', label: '单坡' },
          ]}
        />
        <p className="micro-hint">当前：{ROOF_STYLE_LABELS[roof.style]}</p>
      </Section>
      <Section title="尺寸与坡度">
        <div className="field-grid two">
          <NumberField label="宽度 X" value={roof.w} min={0.5} max={200} step={0.2} suffix="m" onChange={(w) => update({ w })} />
          <NumberField label="进深 Z" value={roof.d} min={0.5} max={200} step={0.2} suffix="m" onChange={(d) => update({ d })} />
          <NumberField
            label="旋转"
            value={(roof.rot * 180) / Math.PI}
            step={5}
            suffix="°"
            precision={1}
            onChange={(degrees) => update({ rot: (degrees * Math.PI) / 180 })}
          />
          <NumberField label="檐口标高" value={roof.eaveY} step={0.1} suffix="m" onChange={(eaveY) => update({ eaveY })} />
          <NumberField label="坡度" value={roof.pitch} min={0} max={70} step={1} suffix="°" precision={2} onChange={(pitch) => update({ pitch })} />
          <NumberField label="挑檐" value={roof.overhang} min={0} max={2} step={0.05} suffix="m" onChange={(overhang) => update({ overhang })} />
        </div>
        <p className="micro-hint">宽度和进深已包含挑檐。修改挑檐时，屋面四边会同步伸缩。</p>
      </Section>
      <Section title="屋面材质">
        <div className="finish-grid">
          {FINISHES.map((finish) => (
            <button
              key={finish.id}
              type="button"
              className={`finish-chip ${roof.finish === finish.id ? 'is-active' : ''}`}
              onClick={() => update({ finish: finish.id })}
            >
              <span style={{ background: finish.color }} />
              {ROOF_FINISH_LABELS[finish.id]}
            </button>
          ))}
        </div>
      </Section>
    </>
  )
}

function ObjectFields({ entity, update }: { entity: Extract<Entity, { kind: 'object' }>; update: Update }) {
  const doc = useEditor(state=>state.doc)
  const revision = useEditor(state=>state.revision)
  const [audit,setAudit] = useState<{revision:number;id:string;report:StairAudit} | null>(null)
  const model = getModel(entity.modelId)
  const asset = useEditor((state) => state.doc.customAssets.find((item) => item.id === entity.modelId))
  const toast = useRuntime((state) => state.toast)
  const unit = useEditor((state) => state.settings.lengthUnit)
  const modelHeight = model?.height ?? asset?.height
  const rule = model?.placement ?? 'any'
  const ruleLabel =
    rule === 'indoor'
      ? '室内构件'
      : rule === 'outdoor'
        ? '户外构件'
        : rule === 'on-road'
          ? '需放置在道路上'
          : rule === 'on-water'
            ? '需放置在水面上'
            : '任意位置'
  const stairLike = model?.stairs || /(stair|escalator|elevator)/.test(entity.modelId)
  const footprint = model?.footprint ?? asset?.footprint ?? [2.4, 2.4]
  const [width, height, depth] = objectSize(entity, footprint, modelHeight ?? 1)
  const metrics = stairMetrics(entity,doc.levels)
  const linked = canLinkStair(entity) && entity.autoOpening !== false
  const status = openingStatus(doc, entity)
  const stackPlan = useMemo(() => canLinkStair(entity) ? previewStairStack(doc, entity.id) : null, [doc, entity])
  const alignStairStack = useEditor(state => state.alignStairStack)
  const report = audit?.revision===revision && audit.id===entity.id ? audit.report : null
  const cutOpening = (allAbove: boolean) => {
    const opening=model ? stairOpening(entity,model) : {x:entity.x,z:entity.z,w:width,d:depth,rot:entity.rot}
    const result = cutFloorOpening({
      x: opening.x,
      z: opening.z,
      width:opening.w, depth:opening.d,
      rot: opening.rot,
      fromLevelId: entity.levelId,
      allAbove,
    })
    if ('error' in result) {
      toast(result.error, 'warn')
      return
    }
    toast(result.holes ? `已在 ${result.levels.length} 个楼层的 ${result.slabs.length} 块楼板上开洞` : '已有洞口覆盖该位置，无需重复开洞。', 'success')
  }
  return (
    <>
      <Section title="变换">
        <div className="field-grid two">
          <NumberField label="位置 X" value={entity.x} step={0.001} suffix="m" onChange={(x) => update({ x })} />
          <NumberField label="位置 Z" value={entity.z} step={0.001} suffix="m" onChange={(z) => update({ z })} />
          <NumberField label="离地高度" value={entity.offsetY ?? 0} step={0.001} suffix="m" onChange={offsetY => update({offsetY})} />
          <NumberField label="旋转" value={entity.rot * 180 / Math.PI} step={1} suffix="°" precision={3}
            onChange={degrees => update({ rot: degrees * Math.PI / 180 })} />
        </div>
      </Section>
      <Section title="局部尺寸">
        <div className="field-grid two">
          <NumberField label="宽度 X" value={width} min={0.001} step={0.001} suffix="m" onChange={v => update({scaleX: v / (entity.scale * footprint[0])})} />
          <NumberField label="进深 Z" value={depth} min={0.001} step={0.001} suffix="m" onChange={v => update({scaleZ: v / (entity.scale * footprint[1])})} />
          {modelHeight && <NumberField label="高度 Y" value={height} min={0.001} step={0.001} suffix="m" onChange={v => update({scaleY: v / (entity.scale * modelHeight)})} />}
          <NumberField label="整体缩放" value={entity.scale} min={0.1} max={10} step={0.01} precision={4} onChange={scale => update({scale})} />
        </div>
      </Section>
      <p className="micro-hint">宽、深、高按模型标称尺寸沿单轴缩放。离地高度相对于所属楼层。</p>
      {metrics && (
        <Section title="楼梯连通检查">
          <div className="readout-row"><span>实际踏步升高</span><strong>{formatLength(metrics.rise,unit)}</strong></div>
          <div className="readout-row"><span>目标层高</span><strong>{metrics.targetRise===null ? '无上层' : formatLength(metrics.targetRise,unit)}</strong></div>
          <div className="readout-row"><span>踢面 / 踏面</span><strong>{Math.round(metrics.riser*1000)} / {Math.round(metrics.going*1000)} mm</strong></div>
          <div className="readout-row"><span>梯段净宽</span><strong>{formatLength(metrics.clearWidth,unit)}</strong></div>
          {[...metrics.issues,...metrics.warnings].map(text=><p key={text} className="micro-hint">{text}</p>)}
          <div className="button-row">
            {metrics.targetRise!==null && metrics.targetRise>0 && <button type="button" className="soft-button" onClick={()=>update({scaleY:metrics.targetRise!/(model!.stairs!.rise*entity.scale)})}>踏步对齐上层</button>}
            <button type="button" className="soft-button" onClick={()=>{
              const checked=auditStairs(doc,entity.id)[0]
              if(checked) setAudit({revision,id:entity.id,report:checked})
            }}>检查实际通行</button>
          </div>
          {report && <>
            <p className="micro-hint">{report.connected ? '几何路线连通' : '通行检查发现问题'} · {report.samples} 个采样点{report.minimumHeadroom!==null ? ` · 最低净高 ${report.minimumHeadroom.toFixed(3)} m` : ''}</p>
            {report.issues.filter(text=>!metrics.issues.includes(text)).map(text=><p key={text} className="micro-hint">{text}</p>)}
            {report.failures.slice(0,1).map(({point,obstacleId})=><p className="micro-hint" key="location">
              首处异常 XYZ · {point.map(v=>formatLength(v,unit)).join(' / ')}{obstacleId && ' · '+obstacleId}
            </p>)}
          </>}
          <p className="micro-hint">检查脚下支撑、楼板洞口、墙体和 2 m 净高。调整高度后应重新检查踏步比例和洞口。此检查不构成建筑规范认证。</p>
        </Section>
      )}
      {canLinkStair(entity) && stackPlan && (
        <Section title="跨楼层楼梯对齐">
          <p className="micro-hint">以当前楼梯为位置模板，保持各层的中心、朝向和水平尺寸一致。垂直比例按相邻楼层净高匹配，并预检上层楼洞。</p>
          {stackPlan.error && <p className="micro-hint">{stackPlan.error}</p>}
          {stackPlan.rows.map(row => (
            <div key={row.levelId}>
              <div className="readout-row">
                <span>{row.levelName} → {row.upperLevelName}</span>
                <strong>{row.action === 'add' ? '新增' : row.action === 'align' ? '对齐' : row.action === 'keep' ? '已对齐' : '跳过'}</strong>
              </div>
              <p className="micro-hint">{row.message}</p>
            </div>
          ))}
          {!stackPlan.rows.length && !stackPlan.error && <p className="micro-hint">请先建立至少两层楼板。</p>}
          <button
            type="button"
            className="soft-button"
            data-automation-id="align-stair-stack"
            disabled={!stackPlan.rows.some(row => row.ready && row.action !== 'keep')}
            onClick={() => {
              const result = alignStairStack(entity.id)
              toast(result.message, result.skipped.length ? 'warn' : 'success')
            }}
          >
            对齐并补齐可用楼层
          </button>
        </Section>
      )}
      {stairLike && (
        <Section title="楼层洞口 / 楼梯井">
          {canLinkStair(entity) && <Toggle label="自动在上层开洞" checked={linked}
            hint="按净洞尺寸联动，关闭时填回自动洞口，保留手动洞口。"
            onChange={autoOpening => update({ autoOpening })} />}
          {status && <p className="micro-hint" data-automation-id="stair-opening-status">{status.text}</p>}
          {!linked && <div className="button-row">
            <button type="button" className="soft-button" onClick={() => cutOpening(false)}>
              在上一层开洞
            </button>
            {entity.modelId === 'elevator-shaft' && (
              <button type="button" className="soft-button" onClick={() => cutOpening(true)}>
                贯穿上方所有楼层
              </button>
            )}
          </div>}
          <p className="micro-hint">
            楼梯优先使用模型定义的净洞口，保留栏杆落脚处；电梯井可一次贯穿所有上层。
          </p>
        </Section>
      )}
      <Section title="组件信息">
        <div className="readout-row">
          <span>模型</span>
          <strong>{model?.name ?? asset?.name ?? entity.modelId}</strong>
        </div>
        <div className="readout-row">
          <span>占地尺寸</span>
          <strong>
            {model || asset ? formatSize(width, depth, unit) : '—'}
          </strong>
        </div>
        <div className="readout-row">
          <span>高度</span>
          <strong>{modelHeight ? formatLength(height, unit) : '—'}</strong>
        </div>
        <div className="readout-row">
          <span>放置约束</span>
          <strong>{ruleLabel}</strong>
        </div>
        <p className="micro-hint">
          放置时可检查半透明预览，红色提示表示发生冲突。
        </p>
      </Section>
    </>
  )
}

export function Inspector() {
  const selectedId = useEditor((state) => state.selectedId)
  const selectedIds = useEditor((state) => state.selectedIds)
  const entity = useEditor((state) => (state.selectedId ? state.doc.entities[state.selectedId] ?? null : null))
  const entityLevelName = useEditor((state) => {
    if (!state.selectedId) return '—'
    const selected = state.doc.entities[state.selectedId]
    if (!selected) return '—'
    let levelId: string | undefined
    if (selected.kind === 'opening') {
      const wall = state.doc.entities[selected.wallId]
      levelId = wall?.kind === 'wall' ? wall.levelId : undefined
    } else {
      levelId = selected.levelId
    }
    return state.doc.levels.find((level) => level.id === levelId)?.name ?? '—'
  })
  const updateEntity = useEditor((state) => state.updateEntity)
  const removeEntity = useEditor((state) => state.removeEntity)
  const removeEntities = useEditor((state) => state.removeEntities)
  const duplicateSelected = useEditor((state) => state.duplicateSelected)
  const select = useEditor((state) => state.select)
  const beginHistory = useEditor((state) => state.beginHistory)

  if (!entity || !selectedId) return <ProjectBrowser />

  const update: Update = (patch, history = true) => {
    const doc = useEditor.getState().doc
    const next = { ...entity, ...patch } as Entity
    const warn = (message: string) => useRuntime.getState().toast(message, 'warn')
    if (next.kind === 'wall' && (patch.a || patch.b || patch.levelId || patch.thickness || patch.height)) {
      const error = useEditor.getState().editWall(next, history)
      if (error) warn(error)
      return
    } else if (next.kind === 'opening') {
      const wall = doc.entities[next.wallId]
      if (wall?.kind !== 'wall') return warn('所属墙体不存在')
      const check = checkOpeningPlacement(wall, next.offset, next.width, next.height, next.sill, Object.values(doc.entities), next.id)
      if (!check.valid) return warn(check.reason)
    } else if (next.kind === 'object' && entity.kind === 'object' && (patch.scale || patch.scaleX || patch.scaleZ)) {
      const error = checkWorktopResize(entity, next, Object.values(doc.entities))
      if (error) return warn(error)
    } else if (next.kind === 'slab' && entity.kind === 'slab') {
      if (patch.holes === undefined) next.holes = moveSlabHoles(entity, next)
      const error = checkSlabHoles(next)
      if (error) return warn(error)
    } else if (next.kind === 'path' && patch.points) {
      const check = checkPathPlacement(next, Object.values(doc.entities), next.id)
      if (!check.valid) return warn(check.reason)
    }
    updateEntity(entity.id, patch, history)
  }
  const begin = () => beginHistory(`${entityDisplayName(entity)}属性`)
  const typeLine =
    entity.kind === 'path'
      ? pathTypeLabel(entity.pathType)
      : entity.kind === 'slab'
        ? slabStyleLabel(entity.style)
        : entity.kind === 'object'
          ? '场景物件'
          : entity.kind === 'building'
            ? '整栋建筑'
            : entityDisplayName(entity)

  return (
    <aside key={selectedId} className="inspector" data-ui-scope="inspector">
      <button type="button" className="browser-return" onClick={() => select(null)}><ChevronLeft size={15} />项目浏览器　/　构件属性</button>
      <div className="inspector-head">
        <span className="inspector-icon">
          {createElement(entityIcon(entity), { size: 18 })}
        </span>
        <div className="inspector-title">
          <span className="eyebrow">{kindEyebrow(entity)}</span>
          <h2>{entityDisplayName(entity)}</h2>
          <span className="entity-id mono">{entity.id}</span>
        </div>
        <div className="inspector-head-actions">
          <button type="button" title="聚焦" onClick={() => getEditorScene()?.focusSelection()}>
            <Focus size={15} />
          </button>
          <button type="button" title="取消选择" onClick={() => select(null)}>
            <X size={15} />
          </button>
        </div>
      </div>
      <div className="inspector-scroll">
        <div className="entity-strip">
          <span>{typeLine}</span>
          <span className="entity-strip-dot" />
          <span>{entityLevelName}</span>
          {selectedIds.length > 1 && <span className="entity-multi-count">已选 {selectedIds.length} 项 · Ctrl+左键增减</span>}
        </div>

        <LevelSelect entity={entity} update={update} />
        {(entity.kind === 'slab' || entity.kind === 'roof' || entity.kind === 'building') && (
          <Section title="定位">
            <div className="field-grid two">
              <NumberField label="中心 X" value={entity.x} step={0.001} suffix="m" onChange={(x) => update({ x })} />
              <NumberField label="中心 Z" value={entity.z} step={0.001} suffix="m" onChange={(z) => update({ z })} />
            </div>
            {entity.kind === 'building' && <NumberField label="旋转" value={entity.rot * 180 / Math.PI} step={1} suffix="°" onChange={(degrees) => update({ rot: degrees * Math.PI / 180 })} />}
          </Section>
        )}

        {entity.kind === 'wall' && <WallFields wall={entity} update={update} />}
        {entity.kind === 'opening' && <OpeningFields opening={entity} update={update} begin={begin} />}
        {entity.kind === 'path' && <PathFields path={entity} update={update} />}
        {entity.kind === 'slab' && <SlabFields slab={entity} update={update} />}
        {entity.kind === 'roof' && <RoofFields roof={entity} update={update} />}
        {entity.kind === 'object' && <ObjectFields entity={entity} update={update} />}
        {entity.kind === 'building' && <BuildingFields building={entity} />}

        <div className="inspector-footer">
          <button type="button" className="soft-button" onClick={() => duplicateSelected()} disabled={entity.kind === 'opening' && selectedIds.length < 2}>
            <Copy size={14} /> 复制
          </button>
          <button type="button" className="soft-button danger" onClick={() => selectedIds.length > 1
            ? removeEntities(selectedIds, true) : removeEntity(entity.id, true)}>
            <Trash2 size={14} /> {selectedIds.length > 1 ? `删除 ${selectedIds.length} 项` : '删除'}
          </button>
        </div>
        <p className="inspector-tip">{selectedIds.length > 1
          ? '拖动控制器整体移动，按 2 切换整体旋转。属性字段编辑当前主选构件。门窗随其宿主墙一起移动。'
          : '所有属性修改都会写入撤销历史；拖动滑块会合并为一次操作。'}</p>
      </div>
    </aside>
  )
}
