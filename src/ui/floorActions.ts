import { useEditor } from '../editor/store'
import { useRuntime } from '../editor/runtime'

// Reveal the new working surface without deleting the lifted roof or changing
// camera settings for API calls.
export function placeFloor(action: 'add' | 'blank' | 'fill') {
  const state = useEditor.getState()
  const result = action === 'fill' ? state.fillFromBelow() : state.addLevel(true, action === 'add')
  const { doc, settings, buildingSession } = useEditor.getState()
  const reveal = result.slabs.length && settings.showRoofs && !settings.planMode &&
    buildingSession?.mode !== 'interior' && Object.values(doc.entities).some(e =>
      e.kind === 'roof' && e.levelId === doc.activeLevelId && e !== state.doc.entities[e.id])
  if (reveal) state.patchSettings({ showRoofs: false })
  useRuntime.getState().toast(result.message + (reveal ? ' · 屋顶已上移，可在顶部恢复显示' : ''),
    result.warning ? 'warn' : 'success')
}
