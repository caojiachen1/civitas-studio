import type { PointerEvent as ReactPointerEvent } from 'react'
import { getEditorScene } from '../editor/engineRef'
import { useEditor } from '../editor/store'

// Keep ordinary clicks and keyboard activation. Pointer capture also works in the
// desktop WebView where native file drops can intercept HTML drag events.
export function placementCard(arm: () => void) {
  return {
    onClick: arm,
    onPointerDown(e: ReactPointerEvent<HTMLButtonElement>) {
      if (e.button !== 0 || !e.isPrimary || e.pointerType === 'touch') return
      const source = e.currentTarget
      const editor = getEditorScene()
      if (!editor) return
      const { clientX:x, clientY:y, pointerId } = e
      const previousSelection = useEditor.getState().selectedId
      let dragging = false
      const move = (event: PointerEvent) => {
        if (pointerId !== event.pointerId) return
        if (!dragging) {
          if (Math.hypot(event.clientX-x,event.clientY-y)<6) return
          dragging = true
          source.setPointerCapture(pointerId)
          source.classList.add('placing')
          arm()
        }
        editor.dragPlacement(event,false)
      }
      const finish = (event?: PointerEvent) => {
        if (event && event.pointerId !== pointerId) return
        window.removeEventListener('pointermove',move)
        window.removeEventListener('pointerup',finish)
        window.removeEventListener('pointercancel',finish)
        window.removeEventListener('blur',cancel)
        window.removeEventListener('keydown',escape,true)
        if (!dragging) return
        source.classList.remove('placing')
        if (source.hasPointerCapture(pointerId)) source.releasePointerCapture(pointerId)
        // Capturing the pointer makes a release over the canvas generate a synthetic
        // click on the source button. Cancelled drags can also end back on the card.
        const prevent = (ev: MouseEvent) => { ev.preventDefault(); ev.stopPropagation() }
        const release = () => window.setTimeout(()=>source.removeEventListener('click',prevent,true),0)
        source.addEventListener('click',prevent,{capture:true,once:true})
        if (event?.type === 'pointerup') {
          release()
          editor.dragPlacement(event,true)
        } else if (!event && document.hasFocus()) {
          window.addEventListener('pointerup',release,{once:true})
        } else release()
        useEditor.getState().setTool('select')
        if (!event && previousSelection && useEditor.getState().doc.entities[previousSelection]) {
          useEditor.getState().select(previousSelection)
        }
      }
      const cancel = ()=>finish()
      const escape = (event: KeyboardEvent) => {
        if (event.key === 'Escape' && dragging) {
          event.preventDefault()
          event.stopPropagation()
          cancel()
        }
      }
      window.addEventListener('pointermove',move)
      window.addEventListener('pointerup',finish)
      window.addEventListener('pointercancel',finish)
      window.addEventListener('blur',cancel)
      window.addEventListener('keydown',escape,true)
    },
  }
}
