import { siteEntity } from '../editor/planSize'
import { useMemo, useState } from 'react'
import { Boxes, ChevronRight, Layers, Search, X, BrickWall, DoorOpen, PanelsTopLeft, Home, Building2, Box, Route, Square } from 'lucide-react'
import { useEditor } from '../editor/store'
import { getEditorScene } from '../editor/engineRef'
import { levelRooms } from '../editor/builders/rooms'
import { dist2 } from '../editor/geom'
import { formatLength } from '../editor/precision'
import type { Entity, WallEntity } from '../editor/types'
import { entityDisplayName } from './labels'

const groups = [
  ['wall', '墙体'], ['door', '门'], ['window', '窗'], ['slab', '楼板'],
  ['roof', '屋顶'], ['building', '建筑'], ['object', '组件'], ['path', '道路与水系'],
] as const

const groupIcons = { wall: BrickWall, door: DoorOpen, window: PanelsTopLeft, slab: Square, roof: Home, building: Building2, object: Box, path: Route }

export function ProjectBrowser() {
  const doc = useEditor((s) => s.doc)
  const settings = useEditor((s) => s.settings)
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState<string[]>(['wall'])
  const level = doc.levels.find((item) => item.id === doc.activeLevelId)!
  const query = search.trim().toLowerCase()
  const { items, rooms, totalLength } = useMemo(() => {
    const items = new Map<string, Entity[]>()
    for (const id of doc.entityOrder) {
      const item = doc.entities[id]
      const host = item.kind === 'opening' ? doc.entities[item.wallId] : item
      if (!host || host.kind === 'opening' || host.levelId !== doc.activeLevelId) continue
      const key = item.kind === 'opening' ? item.type : item.kind
      const list = items.get(key) ?? []
      list.push(item)
      items.set(key, list)
    }
    const walls = (items.get('wall') ?? []) as WallEntity[]
    const rooms = levelRooms(doc, doc.activeLevelId)
    return { items, rooms, totalLength: walls.reduce((sum, e) => sum + dist2(e.a, e.b), 0) }
  }, [doc])

  const results = groups.map(([key, title]) => {
    const list = (items.get(key) ?? []).map((entity, i) => ({
      entity, name: entityDisplayName(entity) + ' ' + String(i + 1).padStart(2, '0'),
    }))
    const filtered = query ? list.filter(({ name, entity }) => (title + name + entity.id).toLowerCase().includes(query)) : list
    return { key, title, list: filtered }
  }).filter(({ list }) => list.length > 0)

  const select = (entity: Entity) => {
    const editor = useEditor.getState()
    if (editor.settings.sectionHeight !== null && (entity.kind === 'roof' || siteEntity(entity) ||
        (entity.kind === 'object' && (entity.offsetY ?? 0) >= editor.settings.sectionHeight))) {
      if (editor.settings.planMode) editor.patchSettings({planMode:false})
      getEditorScene()?.toggleSection()
    }
    if (entity.kind === 'roof') {
      if (editor.buildingSession) editor.setBuildingMode('shell')
      editor.patchSettings({ showRoofs: true, planMode: false })
    }
    editor.setTool('select')
    editor.select(entity.id)
    getEditorScene()?.focusSelection()
  }

  return (
    <aside className="inspector browser-panel" data-ui-scope="project-browser">
      <header className="dock-title"><Boxes size={16} />项目浏览器</header>
      <div className="inspector-scroll">
        <label className="search-field">
          <Search size={15} />
          <input placeholder="搜索名称或构件编号" value={search} aria-label="搜索本层构件" onChange={(e) => setSearch(e.target.value)} />
          {search && <button type="button" title="取消搜索" onClick={() => setSearch('')}><X size={14} /></button>}
        </label>
        <h3 className="browser-caption">楼层视图</h3>
        {doc.levels.map((item) => (
          <button key={item.id} className="tree-row level-node" type="button" aria-pressed={level.id === item.id}
            onClick={() => useEditor.getState().setActiveLevel(item.id)}
            onDoubleClick={() => useEditor.getState().patchSettings({ planMode: true })}>
            <Layers size={14} /><span>{item.name}</span><small>{formatLength(item.elevation, settings.lengthUnit)}</small>
          </button>
        ))}
        <h3 className="browser-caption">本层构件</h3>
        {!results.length && <p className="micro-hint">{query ? '本层未找到匹配构件' : '本层尚无构件'}</p>}
        {results.map(({ key, title, list }) => {
          const Icon = groupIcons[key]
          const open = expanded.includes(key) || Boolean(query)
          return (
            <div key={key} className="tree-group">
              <button type="button" className="tree-row group-node" aria-expanded={open} aria-disabled={Boolean(query)}
                onClick={() => !query && setExpanded(open ? expanded.filter((id) => id !== key) : [...expanded, key])}>
                <ChevronRight size={13} /><Icon size={14} /><span>{title}</span><small>{list.length}</small>
              </button>
              {open && list.slice(0, 100).map(({ entity, name }) => (
                <button key={entity.id} type="button" className="tree-row entity-node" title={entity.id} onClick={() => select(entity)}>
                  <span>{name}</span>
                  <small>{entity.kind === 'wall' ? formatLength(dist2(entity.a, entity.b), settings.lengthUnit) : entity.id.slice(-7)}</small>
                </button>
              ))}
              {open && list.length > 100 && <p className="micro-hint">显示前 100 个构件，可输入编号查找。</p>}
            </div>
          )
        })}
        <p className="micro-hint">单击构件定位并编辑属性，双击楼层打开平面图。</p>
        <h3 className="browser-caption">本层工程量</h3>
        <div className="readout-row"><span>墙体轴线总长</span><strong>{formatLength(totalLength, settings.lengthUnit)}</strong></div>
        <div className="readout-row"><span>封闭空间</span><strong>{rooms.length}</strong></div>
        <div className="readout-row"><span>轴线围合面积</span><strong>{rooms.reduce((sum, room) => sum + room.area, 0).toFixed(2)} m²</strong></div>
      </div>
    </aside>
  )
}
