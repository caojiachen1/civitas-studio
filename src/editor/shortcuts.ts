import type { EditorState } from './store'

type ShortcutActions = Pick<EditorState, 'copySelected' | 'cutSelected' | 'pasteClipboard' |
  'selectAll' | 'duplicateSelected' | 'undo' | 'redo'>

export function handleEditShortcut(event: KeyboardEvent, actions: ShortcutActions, cancelDrafts: () => void) {
  if (event.defaultPrevented || event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey)) return false
  const target = event.target
  if (target instanceof HTMLElement && (['INPUT','TEXTAREA','SELECT'].includes(target.tagName) || target.isContentEditable)) return false
  const key = event.key.toLowerCase()
  const action = ({c: actions.copySelected, x: actions.cutSelected, v: actions.pasteClipboard,
    a: actions.selectAll, d: actions.duplicateSelected, z: event.shiftKey ? actions.redo : actions.undo,
    y: actions.redo} as Record<string, (() => void) | undefined>)[key]
  if (!action) return false
  event.preventDefault()
  cancelDrafts()
  action()
  return true
}
