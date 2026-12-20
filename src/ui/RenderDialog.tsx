import { useEffect, useRef, useState } from 'react'
import { Aperture, Download, Maximize2, Minimize2, X } from 'lucide-react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getEditorScene } from '../editor/engineRef'
import { renderSize, type RenderOptions } from '../editor/cycles'
import { dataUrlToBytes, isTauriHost, sanitizeFileName, saveFileWithDialog } from '../editor/platform'
import { VISUAL_STYLES } from '../editor/types'
import { useEditor } from '../editor/store'
import { useRuntime } from '../editor/runtime'
import './render.css'

const lights = { interior: '室内柔光', day: '晴天日光', overcast: '阴天漫射', sunset: '日落暖光' }
const stages: Record<string,string> = { START: '正在初始化设备', BUILD: '正在生成网格和材质', RENDER: '正在追踪光线与降噪', DONE: '正在读取图像' }
const sizes = [960, 1440, 1920, 2560, 3840]
const desktop = isTauriHost()

interface Result {
  bytes: Uint8Array
  url: string
  summary: string
  name: string
}

export function RenderDialog() {
  const dialog = useRef<HTMLDialogElement>(null)
  const compareButton = useRef<HTMLButtonElement>(null)
  const [preview,setPreview] = useState('')
  const [aspect,setAspect] = useState(1)
  const [result,setResult] = useState<Result>()
  const [compare,setCompare] = useState(false)
  const [zoom,setZoom] = useState(false)
  const [options,setOptions] = useState<RenderOptions>({longEdge:1920, samples:64, lighting:'day',device:'auto',exposure:0})
  const [stage,setStage] = useState('')
  const [engine,setEngine] = useState('')
  const [error,setError] = useState('')
  const [saving,setSaving] = useState(false)
  const [elapsed,setElapsed] = useState(0)
  const [available,setAvailable] = useState(false)
  const [manualLight,setManualLight] = useState(false)
  const [cancelling,setCancelling] = useState(false)
  const [canCancel,setCanCancel] = useState(false)
  const busy = !!stage
  const settings = useEditor(s=>s.settings)
  const name = useEditor(s=>s.doc.projectName)
  const blocked = settings.planMode || settings.sectionHeight !== null
  const showing = result && !compare ? result : undefined

  useEffect(()=>()=>{ if (result) URL.revokeObjectURL(result.url) },[result])
  // Starting or cancelling replaces the focused button. Keep shortcuts inside
  // the modal while WebView would otherwise send Esc to the drawing tools.
  useEffect(()=>{
    if (dialog.current?.open && !dialog.current.contains(document.activeElement)) {
      compareButton.current?.focus({preventScroll:true})
    }
  },[busy,cancelling,saving])
  useEffect(()=>{
    if (!busy) return
    const start = performance.now()
    const id = window.setInterval(()=>setElapsed(Math.floor((performance.now()-start)/1000)),500)
    return ()=>window.clearInterval(id)
  },[busy])

  async function open() {
    const editor = getEditorScene()
    if (!editor || blocked) return
    setZoom(false)
    setPreview('')
    setResult(undefined)
    setEngine('')
    setAvailable(false)
    setCompare(true)
    setError('')
    if (!manualLight) {
      const inside = useRuntime.getState().interiorId || editor.getView().distance < 6
      setOptions(prev=>({...prev, lighting:settings.visualStyle === 'sunset' ? 'sunset' : inside ? 'interior' : 'day'}))
    }
    dialog.current?.showModal()
    try {
      const shot = editor.capture({clean:true,format:'png',maxSize:4096})
      setAspect(editor.getRenderAspect())
      setPreview(shot.dataUrl)
      if (desktop) {
        await invoke('cycles_available')
        setAvailable(true)
      }
    } catch (e) { setError(String(e)); setAvailable(false) }
  }

  async function render() {
    const editor = getEditorScene()
    if (!editor || busy || blocked) return
    setError('')
    compareButton.current?.focus({preventScroll:true})
    setStage('正在准备模型和贴图')
    setEngine('')
    setZoom(false)
    setElapsed(0)
    const start = performance.now()
    let unlisten: (()=>void) | undefined
    try {
      unlisten = await listen<string>('cycles-stage',({payload})=>{
        if (payload === 'START') setCanCancel(true)
        if (payload.startsWith('DEVICE ')) setEngine(payload.slice(7))
        else if (stages[payload]) setStage(stages[payload])
      })
      const currentAspect = editor.getRenderAspect()
      if (Math.abs(currentAspect - aspect) > 1e-6) {
        setAspect(currentAspect)
        setPreview(editor.capture({clean:true,format:'png',maxSize:4096}).dataUrl)
      }
      const scene = editor.prepareRender(options)
      setStage('正在启动 Blender')
      const png = await invoke<ArrayBuffer>('cycles_render',scene)
      const seconds = ((performance.now()-start)/1000).toFixed(1)
      const header = new DataView(png)
      const width = header.getUint32(16), height = header.getUint32(20)
      const url = URL.createObjectURL(new Blob([png],{type:'image/png'}))
      const summary = [lights[options.lighting],width+' × '+height,options.samples+' 采样上限',seconds+' s'].join('   ·   ')
      setResult({bytes:new Uint8Array(png),url,summary,name})
      setCompare(false)
    } catch (e) { setError(String(e)) }
    finally { unlisten?.(); setStage(''); setCancelling(false); setCanCancel(false) }
  }

  async function saveImage() {
    if (saving || busy) return
    setSaving(true)
    setError('')
    try {
      const filename = sanitizeFileName(showing?.name ?? name) + (showing ? '-Cycles' : '-视口') + '.png'
      const saved = await saveFileWithDialog(filename,showing?.bytes ?? dataUrlToBytes(preview),[{name:'PNG',extensions:['png']}],'image/png')
      if (saved) useRuntime.getState().toast('图像已保存','success')
    } catch (e) { setError(String(e)) }
    finally { setSaving(false) }
  }

  return <>
    <button type="button" className="export-button render-launch" onClick={open} disabled={blocked}
      data-automation-id="topbar-render" title={blocked ? '请切回未剖切的三维视图' : '渲染当前视角 · Blender Cycles'}>
      <Aperture size={16}/><span>渲染</span>
    </button>
    <dialog ref={dialog} aria-label="渲染当前视角" className="render-dialog"
      onKeyDown={e=>{
        e.stopPropagation()
        if (e.key === 'Escape') {
          e.preventDefault()
          if (!busy && !saving) dialog.current?.close()
        }
      }} onCancel={e=>{if (busy || saving) e.preventDefault()}}>
      <div className="render-header">
        <Aperture size={18}/><strong>渲染当前视角</strong><span>Blender Cycles</span>
        <button disabled={busy || saving} type="button" title="关闭" onClick={()=>dialog.current?.close()}><X size={17}/></button>
      </div>
      <div className="render-layout">
        <div className="render-stage">
          <div className="render-toolbar">
            <button ref={compareButton} type="button" aria-pressed={!showing} onClick={()=>setCompare(true)}>视口预览</button>
            <button type="button" aria-pressed={!!showing} disabled={!result} onClick={()=>setCompare(false)}>渲染结果</button>
            <button type="button" title={zoom?'适应窗口':'原始尺寸'} onClick={()=>setZoom(!zoom)}>
              {zoom ? <Minimize2 size={14}/> : <Maximize2 size={14}/>}{zoom?'适应':'1 ∶ 1'}
            </button>
          </div>
          <div className={'render-image'+(zoom ? ' native' : '')}>
            {preview && <img alt={showing ? 'Cycles 渲染结果' : '当前视角'} src={showing?.url ?? preview}/>}
          </div>
          <div className="render-caption" role="status">
            {busy ? (cancelling ? '正在取消渲染' : stage)+' · '+elapsed+' s' : showing?.summary ?? VISUAL_STYLES[settings.visualStyle]+'   ·   当前视口'}
            {busy && <progress aria-label="渲染中"/>}
          </div>
        </div>
        <div className="render-controls">
          <h3>光照与相机</h3>
          <fieldset disabled={busy || !available}>
            <label>环境光<select aria-label="环境光" value={options.lighting} onChange={e=>{
              setManualLight(true); setOptions({...options,lighting:e.target.value as RenderOptions['lighting']})
            }}>{Object.entries(lights).map(([key,title])=><option key={key} value={key}>{title}</option>)}</select></label>
            <label>曝光 <output>{options.exposure.toFixed(2)} EV</output></label>
            <input aria-label="曝光" type="range" min={-3} max={3} step={0.25} value={options.exposure} onChange={e=>setOptions({...options,exposure:Number(e.target.value)})}/>
            <h3>输出设置</h3>
            <label>分辨率<select aria-label="分辨率" value={options.longEdge} onChange={e=>setOptions({...options,longEdge:Number(e.target.value)})}>
              {sizes.map(n=>{const size = renderSize(aspect,n); return <option key={n} value={n}>{size.width} × {size.height}</option>})}
            </select></label>
            <label>采样上限<select aria-label="采样上限" value={options.samples} onChange={e=>setOptions({...options,samples:Number(e.target.value)})}>
              {[16,64,128,256,512].map(n=><option value={n} key={n}>{n} 次</option>)}
            </select></label>
            <label>计算设备<select aria-label="计算设备" value={options.device} onChange={e=>setOptions({...options,device:e.target.value as RenderOptions['device']})}>
              <option value="auto">优先 GPU</option><option value="cpu">CPU</option>
            </select></label>
          </fieldset>
          <p>{desktop ? '保持当前构图，按模型原材质出图。启用自适应采样、降噪与 AgX 色彩管理。' : '网页版可保存视口图。请在桌面版中使用本机 Blender 渲染。'}</p>
          {engine && <small>{engine}</small>}
          {error && <p role="alert">{error}</p>}
          <div className="render-actions">
            {busy ? <button type="button" disabled={cancelling || !canCancel} onClick={async()=>{
              compareButton.current?.focus({preventScroll:true})
              setCancelling(true)
              try { await invoke('cycles_cancel') } catch (e) { setError(String(e)); setCancelling(false) }
            }}>取消渲染</button> : <button type="button" className="start" data-automation-id="cycles-start" disabled={!available || saving || blocked} onClick={render}><Aperture size={15}/>开始渲染</button>}
            <button type="button" disabled={!preview || busy || saving} onClick={saveImage}><Download size={15}/>{showing ? '保存 PNG' : '保存视口 PNG'}</button>
          </div>
        </div>
      </div>
    </dialog>
  </>
}
