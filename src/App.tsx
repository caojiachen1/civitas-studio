import { useEffect, useRef, useState } from 'react'
import { EditorScene } from './editor/engine'
import { setEditorScene } from './editor/engineRef'
import { useEditor } from './editor/store'
import { useRuntime } from './editor/runtime'
import { createSampleDocument, SAMPLE_VIEW } from './editor/sample'
import { isAutosaveBlocked, openProjectFromFile, readAutosave, saveProjectToFile, writeAutosave } from './editor/fileIO'
import { Topbar } from './ui/Topbar'
import { ToolRail } from './ui/ToolRail'
import { LeftPanel } from './ui/LeftPanel'
import { Inspector } from './ui/Inspector'
import { StatusBar } from './ui/StatusBar'
import { HelpModal, SceneOverlay, Toasts, ViewTabs } from './ui/Overlays'
import { AiDrawer } from './ui/AiDrawer'
import { initMcp, useMcp } from './mcp/store'
import { PanelLeft, PanelRight } from 'lucide-react'
import { installAutomationIds } from './ui/automation'
import type { PanelId } from './ui/panels'

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null)
  const [activePanel, setActivePanel] = useState<PanelId>('select')
  const [ready, setReady] = useState(false)
  const [left, setLeft] = useState(true)
  const [right, setRight] = useState(true)
  const [bootstrapError, setBootstrapError] = useState('')

  useEffect(() => {
    if (!ready) return
    void initMcp()
    const timer = window.setInterval(() => void useMcp.getState().refresh(), 4000)
    return () => window.clearInterval(timer)
  }, [ready])

  useEffect(() => installAutomationIds(), [])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let engine: EditorScene | null = null
    let autosaveTimer = 0
    let lastDoc = useEditor.getState().doc
    let warnedQuota = false
    try {
      const saved = readAutosave()
      useEditor.getState().newProject(saved?.doc ?? createSampleDocument())
      if (saved?.dirty) useEditor.setState({ dirty: true })
      if (isAutosaveBlocked()) {
        warnedQuota = true
        useRuntime.getState().toast('无法读取或复制原备份，自动备份已暂停。请使用 Ctrl+S 保存项目文件', 'warn')
      }
      engine = new EditorScene(container)
      setEditorScene(engine)
      engine.setView(saved?.view ?? SAMPLE_VIEW)
      if (saved?.doc) {
        useRuntime.getState().toast('已恢复上次会话的自动备份', 'info')
      }
      lastDoc = useEditor.getState().doc
      queueMicrotask(() => { if (engine) setReady(true) })
    } catch (error) {
      console.error(error)
      engine?.dispose()
      setEditorScene(null)
      queueMicrotask(() => setBootstrapError(error instanceof Error ? error.message : String(error)))
      return
    }

    const scheduleAutosave = () => {
      window.clearTimeout(autosaveTimer)
      autosaveTimer = window.setTimeout(() => {
        const ok = writeAutosave(engine)
        if (!ok && !warnedQuota) {
          warnedQuota = true
          useRuntime.getState().toast('自动备份失败（项目可能超过浏览器存储限制），请及时保存项目文件', 'warn')
        }
      }, 650)
    }

    const unsubscribe = useEditor.subscribe((state, prev) => {
      if (state.doc !== lastDoc || state.dirty !== prev.dirty) {
        lastDoc = state.doc
        scheduleAutosave()
      }
    })

    const saveOnUnload = () => writeAutosave(engine)
    const handleSave = () => {
      void saveProjectToFile(engine)
    }
    const handleOpen = () => {
      void openProjectFromFile(engine)
    }
    window.addEventListener('beforeunload', saveOnUnload)
    window.addEventListener('civitas:save-project', handleSave)
    window.addEventListener('civitas:open-project', handleOpen)

    return () => {
      window.clearTimeout(autosaveTimer)
      window.removeEventListener('beforeunload', saveOnUnload)
      window.removeEventListener('civitas:save-project', handleSave)
      window.removeEventListener('civitas:open-project', handleOpen)
      unsubscribe()
      setEditorScene(null)
      engine?.dispose()
      engine = null
    }
  }, [])

  const activatePanel = (id: PanelId) => {
    setLeft(true)
    const store = useEditor.getState()
    if (id === 'plan' && store.tool === 'plan' && store.settings.planMode) {
      store.patchSettings({ planMode: false })
      return
    }
    const keepPlan = !['citygen', 'building'].includes(id)
    if (store.settings.planMode && !keepPlan) store.patchSettings({ planMode: false })
    setActivePanel(id)
    if (id === 'select' || id === 'citygen') store.setTool('select')
    else if (id === 'measure') store.setTool('measure')
    else if (id === 'plan') {
      store.setTool(id)
      if (!store.settings.planMode) store.patchSettings({ planMode: true })
    } else if (id === 'building') store.setTool('select')
    else if (id === 'wall') store.setTool('wall')
    else if (id === 'openings') {
      if (store.tool !== 'door' && store.tool !== 'window') store.setTool('door')
    } else if (id === 'slab') store.setTool('slab')
    else if (id === 'roof') store.setTool('roof')
    else if (id === 'roads') store.setPathType('road')
    else if (id === 'water') store.setPathType('river')
    else if (id === 'erase') store.setTool('erase')
    else {
      store.setTool('select')
    }
  }

  const panel = useEditor((s) => s.tool === 'select' && ['wall', 'measure', 'erase', 'slab', 'openings', 'plan', 'roof', 'roads', 'water'].includes(activePanel) ? 'select' : activePanel)
  return (
    <div className={['app-shell', !left && 'hide-left', !right && 'hide-right'].filter(Boolean).join(' ')} data-ui-scope="app">
      <Topbar />
      <ToolRail activePanel={panel} onActivate={activatePanel} />
      <LeftPanel activePanel={panel} />
      <div className="view-workspace">
        <ViewTabs />
        <main className="viewport" ref={containerRef} data-ui-scope="viewport">
          {ready && <SceneOverlay />}
          {!ready && (
            <div className="boot-overlay">
              <div className="boot-mark">
                <span />
                <span />
                <span />
              </div>
              <strong>{bootstrapError ? '场景初始化失败' : '正在准备建造场地'}</strong>
              <p>{bootstrapError || '加载几何、材质与示例城市…'}</p>
            </div>
          )}
        </main>
      </div>
      <Inspector />
      <StatusBar>
        <div className="dock-toggles">
          <button type="button" className="icon-button" aria-pressed={left} aria-label="工具面板" title="显示或隐藏工具面板" onClick={() => setLeft(!left)}><PanelLeft size={15}/></button>
          <button type="button" className="icon-button" aria-pressed={right} aria-label="项目与属性面板" title="显示或隐藏项目与属性面板" onClick={() => setRight(!right)}><PanelRight size={15}/></button>
        </div>
      </StatusBar>
      <AiDrawer />
      <Toasts />
      <HelpModal />
    </div>
  )
}
