import { CircleHelp, Grid2X2 } from 'lucide-react'
import { useEditor } from '../editor/store'
import { useRuntime } from '../editor/runtime'
import { pathTypeLabel, toolLabelForState } from './labels'

export function StatusBar({ children }: { children: React.ReactNode }) {
  const hint = useRuntime((state) => state.hint)
  const snapLabel = useRuntime((state) => state.snapLabel)
  const invalidReason = useRuntime((state) => state.invalidReason)
  const axis = useRuntime((state) => state.transformAxis)
  const mode = useRuntime((state) => state.transformMode)
  const cursor = useRuntime((state) => state.cursor)
  const projection = useRuntime((state) => state.projection)
  const perf = useRuntime((state) => state.perf)
  const setHelpOpen = useRuntime((state) => state.setHelpOpen)
  const tool = useEditor((state) => state.tool)
  const { planMode, lengthUnit } = useEditor((state) => state.settings)
  const coord = (v: number) => lengthUnit === 'mm' ? Math.round(v * 1000) : v.toFixed(3)
  const patchSettings = useEditor((state) => state.patchSettings)
  const activeModelId = useEditor((state) => state.activeModelId)
  const pathType = useEditor((state) => state.toolOptions.path.type)
  const label = tool === 'path' ? pathTypeLabel(pathType) : toolLabelForState(tool, activeModelId)
  const direction = axis && tool === 'select' && (
    mode === 'rotate' ? '绕 Y 轴旋转' : axis === 'XYZ' ? '自由移动' : axis.length > 1 ? axis + ' 平面移动' : '沿 ' + axis + ' 轴移动'
  )

  return (
    <footer className="statusbar" data-ui-scope="statusbar">
      <div className="status-left">
        <span className={`status-indicator ${invalidReason ? 'is-error' : snapLabel ? 'is-snap' : ''}`} />
        <span className="status-tool">{direction || label}</span>
        {planMode && (
          <button type="button" className="status-chip plan-chip" data-automation-id="status-exit-plan" onClick={() => patchSettings({ planMode: false })}>
            <Grid2X2 size={12} /> 平面模式 · 退出
          </button>
        )}
        <span className="status-hint">{hint}</span>
        {snapLabel && !invalidReason && <span className="status-chip is-snap">{snapLabel}</span>}
        {invalidReason && <span className="status-chip is-error">{invalidReason}</span>}
      </div>
      <div className="status-center">
        {cursor ? (
          <span className="mono coords">
            X {coord(cursor[0])} <em>·</em> Y {coord(cursor[1])} <em>·</em> Z {coord(cursor[2])} {lengthUnit}
          </span>
        ) : (
          <span className="coords muted">将鼠标移入场景</span>
        )}
      </div>
      <div className="status-right">
        {children}
        <span className="metric mono" title={`${perf.gpu ?? ''}\n${perf.fps} FPS · ${perf.drawCalls} calls · ${(perf.triangles/1000).toFixed(1)}k tris`}>{perf.objects} 个构件</span>
        <span className="metric">{planMode ? '正交平面' : projection === 'perspective' ? '三维透视' : '正交投影'}</span>
        <button type="button" className="status-help" data-automation-id="status-help" onClick={() => setHelpOpen(true)} title="帮助与快捷键 (?)">
          <CircleHelp size={13} />
        </button>
      </div>
    </footer>
  )
}
