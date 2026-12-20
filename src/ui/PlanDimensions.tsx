import { useState } from 'react'
import { parseValue, type DimensionTarget } from '../editor/precision'
import { useRuntime } from '../editor/runtime'
import { useEditor } from '../editor/store'

const names = { sizeX: '局部宽度 X', sizeZ: '局部进深 Z', length: '墙体轴线长度', startGap: '洞口至墙起点净距', width: '洞口宽度', endGap: '洞口至墙终点净距' }

function Dimension({ target }: { target: DimensionTarget }) {
  const unit = useEditor((s) => s.settings.lengthUnit)
  const fixed = useRuntime((s) => s.fixedWallEnd)
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState('')
  const label = names[target.field]
  const current = Number((unit === 'mm' ? target.metres * 1000 : target.metres).toFixed(unit === 'mm' ? 3 : 6))
  const description = label + (target.field === 'length' ? ' · 固定 ' + fixed.toUpperCase() : '')
  const close = () => {
    setDraft(null)
    setError('')
  }
  const commit = () => {
    if (draft === null) return
    const value = parseValue(draft, unit)
    if (value === null) return setError('请输入长度，可使用 mm、cm 或 m')
    if (draft !== String(current) && Math.abs(value - target.metres) > 1e-9) {
      const reason = useEditor.getState().editDimension(target.id, target.field, value, fixed)
      if (reason) return setError(reason)
    }
    close()
  }
  if (draft === null) return (
    <button type="button" className="dimension-hit" aria-label={'编辑' + label} title={description + ' · 单击修改'}
      style={{ left: target.x, top: target.y, width: target.width, transform: 'translate(-50%, -50%) rotate(' + target.angle + 'rad)' }}
      onClick={() => setDraft(String(current))} />
  )
  return (
    <div className="dimension-edit" style={{ left: 'clamp(105px, ' + target.x + 'px, 100% - 105px)',
      top: 'clamp(65px, ' + target.y + 'px, 100% - 65px)' }}>
      <label>{description} · {unit}
        <input autoFocus aria-label={label} aria-invalid={!!error} value={draft} inputMode="decimal"
          onFocus={(e) => e.currentTarget.select()} onChange={(e) => { setDraft(e.target.value); setError('') }}
          onBlur={close} onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Escape') close()
            if (e.key === 'Enter') commit()
          }} />
      </label>
      <span role="status">{error || 'Enter 确定 · Esc 取消'}</span>
    </div>
  )
}

export function PlanDimensions() {
  const dimensions = useRuntime((s) => s.planDimensions)
  const selected = useEditor((s) => s.selectedId)
  const enabled = useEditor((s) => s.settings.showDimensions && s.tool === 'select')
  if (!enabled || !selected) return null
  return dimensions.map((target) => target.id === selected && (
    <Dimension target={target} key={target.id + ':' + target.field + ':' + target.metres} />
  ))
}
