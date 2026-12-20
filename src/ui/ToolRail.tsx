import {
  Armchair,
  BrickWall,
  Building2,
  Car,
  Columns3,
  DoorOpen,
  Eraser,
  Grid2X2,
  Home,
  Layers,
  MousePointer2,
  Box,
  Scaling,
  Route,
  Ruler,
  Sparkles,
  Trees,
  Umbrella,
  Waves,
} from 'lucide-react'
import { useEditor } from '../editor/store'
import { GRID_STEPS_MM, type GridStep } from '../editor/types'
import type { PanelId } from './panels'

const GROUPS: { title: string; items: [PanelId, string, typeof MousePointer2][] }[] = [
  { title: '修改', items: [['select', '选择', MousePointer2], ['measure', '测量', Ruler], ['erase', '擦除', Eraser]] },
  { title: '建筑', items: [['plan', '房间', Grid2X2], ['wall', '墙体', BrickWall], ['openings', '门窗', DoorOpen],
    ['slab', '楼板', Layers], ['roof', '屋顶', Home], ['structure', '构件', Columns3]] },
  { title: '布置', items: [['furniture', '家具', Armchair], ['outdoor', '户外', Umbrella], ['vegetation', '植被', Trees]] },
  { title: '场地', items: [['roads', '道路', Route], ['water', '水系', Waves], ['city', '市政', Building2], ['vehicles', '车辆', Car]] },
  { title: '生成', items: [['building', '建筑', Building2], ['citygen', '街区', Sparkles]] },
]

export function ToolRail({
  activePanel,
  onActivate,
}: {
  activePanel: PanelId
  onActivate: (id: PanelId) => void
}) {
  const settings = useEditor((s) => s.settings)
  const patch = useEditor((s) => s.patchSettings)
  return (
    <nav className="ribbon" data-ui-scope="tool-rail" aria-label="建模工具">
      {GROUPS.map(({ title, items }) => (
        <div className="ribbon-group" key={title}>
          <div className="ribbon-actions">
            {items.map(([id, label, Icon]) => (
              <button key={id} type="button" aria-pressed={id === activePanel} title={id === 'plan' ? '平面建造 · 绘制房间' : label}
                data-automation-id={'tool-' + id} onClick={() => onActivate(id)}>
                <Icon size={21} strokeWidth={1.65} />{label}
              </button>
            ))}
          </div>
          <span>{title}</span>
        </div>
      ))}
      <div className="ribbon-group view-group">
        <div className="ribbon-actions">
          <button type="button" data-automation-id="view-3d" aria-pressed={!settings.planMode} onClick={() => patch({ planMode: false })}><Box size={21} />三维</button>
          <button type="button" data-automation-id="view-plan" aria-pressed={settings.planMode} onClick={() => patch({ planMode: true })}><Grid2X2 size={21} />平面</button>
          <button type="button" title="平面图尺寸与轴线围合面积" data-automation-id="view-dims" aria-pressed={settings.showDimensions} onClick={() => patch({ showDimensions: !settings.showDimensions })}><Scaling size={21} />标注</button>
        </div>
        <span>视图</span>
      </div>
      <div className="precision-controls">
        <label>单位<select aria-label="长度单位" value={settings.lengthUnit} onChange={(e) => patch({ lengthUnit: e.target.value === 'm' ? 'm' : 'mm' })}>
          <option value="mm">毫米 mm</option><option value="m">米 m</option>
        </select></label>
        <label>吸附<select aria-label="吸附步长" value={settings.gridSnap ? settings.gridStepMm : 0} onChange={(e) => {
          const value = Number(e.target.value)
          patch(value ? { gridStepMm: value as GridStep, gridSnap: true } : { gridSnap: false })
        }}>
          <option value="0">关闭</option>
          {GRID_STEPS_MM.map((step) => <option key={step} value={step}>{step} mm</option>)}
        </select></label>
      </div>
    </nav>
  )
}
