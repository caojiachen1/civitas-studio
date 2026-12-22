import { atomicEdit, useEditor } from '../editor/store'

type Args = Record<string, unknown>

// Only synchronous, reversible editor actions. File I/O, rendering and building
// sessions must never enter the draft, even if new tools are registered later.
export const batchTypes = [
  'build_villa', 'build_room', 'plan_room', 'furnish_room', 'place_model',
  'add_wall', 'add_opening', 'add_slab', 'cut_floor_opening', 'fill_floor',
  'draw_path', 'add_pond', 'add_roof', 'add_vegetation', 'align_stair_stack',
  'add_level', 'set_active_level', 'update_level', 'duplicate_level', 'delete_level',
  'complete_rooms', 'set_plan_options', 'set_project_name', 'modify_selected',
  'update_entity', 'edit_dimension', 'select_entity', 'select_entities', 'clipboard',
  'transform_selection', 'duplicate_selected', 'delete_selected', 'delete_entities',
  'place_building', 'place_skyline', 'generate_city', 'furnish_building', 'landscape_building',
  'clear_level', 'focus_all', 'undo', 'redo',
]

interface Step {
  type: string
  ids: string[]
  levelId?: string
  summary?: string
  changed: number
  removed: number
}

function resolve(value: unknown, aliases: Map<string, Step>): unknown {
  if (Array.isArray(value)) return value.map(item => resolve(item, aliases))
  if (!value || typeof value !== 'object') return value
  const record = value as Args
  if (!Object.hasOwn(record, '$ref')) {
    return Object.fromEntries(Object.entries(record).map(([k, v]) => [k, resolve(v, aliases)]))
  }
  if (typeof record.$ref !== 'string' || Object.keys(record).some(key => key !== '$ref' && key !== 'index')) {
    throw new Error('引用只接受字符串 $ref 和可选的 index。')
  }
  const step = aliases.get(record.$ref)
  if (!step) throw new Error('未知或尚未创建的 $ref。')
  const index = record.index === undefined ? 0 : record.index
  if (!Number.isInteger(index)) throw new Error('$ref.index 必须为整数。')
  const id = step.levelId && record.index === undefined ? step.levelId : step.ids[Number(index)]
  if (!id) throw new Error('$ref 没有对应的新增 ID。')
  return id
}

type Dispatch = (type: string, args: Args) => {
  ok: boolean
  error?: string
  summary?: string
  warnings?: string[]
}

export function runBatch(actions: Args[], allowDestructive: boolean, dispatch: Dispatch, dryRun = false) {
  const aliases = new Map<string, Step>()
  const steps: Step[] = []
  const warnings: string[] = []
  const added = new Set<string>()
  let created = 0
  let focusAll = false
  atomicEdit('MCP · apply_actions', () => {
    for (const [index, action] of actions.entries()) {
      const { type, as, ...fields } = action
      try {
        if (typeof type !== 'string' || !batchTypes.includes(type)) throw new Error('不支持此批处理动作。')
        if (type === 'undo' || type === 'redo') throw new Error('撤销/重做必须单独执行。')
        if (as !== undefined && (typeof as !== 'string' || !as.trim() || aliases.has(as))) {
          throw new Error('as 必须是唯一的非空名称。')
        }
        const args = resolve(fields, aliases) as Args
        if (type === 'clear_level') {
          if (!allowDestructive || (args.confirm !== undefined && args.confirm !== true)) throw new Error('清空楼层需要 allowDestructive=true。')
          args.confirm = true
        }
        if (type === 'select_entities' && args.viewport) throw new Error('视口框选请在批处理外调用。')
        const before = useEditor.getState().doc
        if (type === 'delete_entities' && Array.isArray(args.ids) &&
            args.ids.some(id => !Object.hasOwn(before.entities, id))) throw new Error('待删除构件不存在。')
        const result = type === 'focus_all' ? undefined : dispatch(type, args)
        if (result && !result.ok) throw new Error(result.error ?? result.summary)
        if (type === 'focus_all') {
          if (Object.keys(args).length) throw new Error('全览无需额外参数。')
          focusAll = true
        }
        if (result?.warnings) warnings.push(...result.warnings)
        const doc = useEditor.getState().doc
        const ids = doc.entityOrder.filter(id => !Object.hasOwn(before.entities, id))
        const levelId = doc.levels.find(level => !before.levels.some(prev => prev.id === level.id))?.id
        created += ids.length
        if (created > 600) throw new Error('批处理新增构件超过 600 个，请拆分。')
        for (const id of ids) added.add(id)
        const changed = before.entityOrder.filter(id => doc.entities[id] && doc.entities[id] !== before.entities[id]).length
        const removed = before.entityOrder.length + ids.length - doc.entityOrder.length
        const step = { type, ids, changed, removed, levelId, summary: result?.summary }
        if (typeof as === 'string') {
          if (!ids.length && !levelId) throw new Error('as 只能用于产生新 ID 的动作。')
          aliases.set(as, step)
        }
        steps.push(step)
      } catch (error) {
        throw new Error(`actions[${index}].${String(type)}: ${error instanceof Error ? error.message : error}`)
      }
    }
  }, !dryRun)
  const doc = useEditor.getState().doc
  const focusIds = dryRun ? [] : [...added].filter(id => Object.hasOwn(doc.entities, id))
  return { steps, created, focusIds, warnings, focusAll }
}
