#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { join, resolve } from 'node:path'

const EXPLICIT_BASE = (process.env.CIVITAS_URL || '').replace(/\/+$/, '')
const TOKEN = (process.env.CIVITAS_TOKEN || '').trim()
const PORT_SCAN = 24

const rawArgs = process.argv.slice(2)
const command = rawArgs[0]

function usage() {
  console.log(`Civitas Studio operator CLI

Usage:
  node civitas.mjs status
  node civitas.mjs scene [--entities] [--circulation] [--limit 200] [--brief]
  node civitas.mjs find [--kind building|wall|opening|object|path|slab|roof] [--model ID] [--level ID] [--query TEXT] [--limit 200]
                        [--near x,z | --near-id ID] [--radius metres] [--rect minX,minZ,maxX,maxZ] [--contained]
  node civitas.mjs tools [tool]
  node civitas.mjs call <tool> [json|@file|-] [--brief]
  node civitas.mjs batch <file.json|-> [--dry-run] [--if-revision N]
  node civitas.mjs views [--id ID] [--x 0 --z 0] [--ring 8] [--views overview,top,north]
                         [--elevation 30] [--distance 30] [--max 900] [--current]
                         [--out shots]
  node civitas.mjs cameras
  node civitas.mjs shot [json|@file|-] [--interior ID] [--style NAME] [--clean] [--png] [--max 1280] [--out shots]
  node civitas.mjs styles [json|@file|-] [--interior ID] [--styles architectural,graphite,studio] [--max 1280] [--out shots]
  node civitas.mjs render [json|@file|-] [--interior ID] [--light day|interior|sunset|overcast]
                          [--azimuth 156] [--elevation 40] [--exposure 0] [--samples 64]
                          [--max 1920] [--cpu] [--transparent] [--out shots]
  node civitas.mjs undo | redo | focus-all

Environment:
  CIVITAS_URL     default http://127.0.0.1:8971 (auto-scans 8971-8994 when unset)
  CIVITAS_TOKEN   optional bearer token configured in the app MCP panel

Notes:
  - Uses local HTTP for tools and schema discovery. Desktop app must be running.
  - Use - for UTF-8 JSON on stdin. Windows PowerShell 5.1 can strip inline quotes.
    Example: '{"includeEntities":true,"kind":"wall"}' | node civitas.mjs call get_scene -
  - Spatial find uses the desktop find tool. Plain filters also work on older builds via get_scene.
  - shot and styles use the viewport. styles saves clean PNGs of all nine styles by default.
  - render requires the desktop Cycles integration and a local Blender installation.
  - Use cameras to look up an active-level entity ID, or pass {"eye":[2,2,3],"target":[0,1,0]}.
  - Azimuth is clockwise from north in degrees. Output defaults to ./civitas-shots.
`)
}

function parseFlags(argv) {
  const flags = Object.create(null)
  const switches = new Set(['contained','dry-run','brief','entities','circulation','current','noClean','png','cpu','transparent'])
  const positional = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg.startsWith('--')) {
      const key = arg.slice(2)
      const next = argv[i + 1]
      if (switches.has(key) || (key === 'clean' && !['true','false'].includes(next))) {
        flags[key] = true
      } else if (next && !next.startsWith('--')) {
        flags[key] = next
        i++
      } else {
        throw new Error(`--${key} needs a value`)
      }
    } else {
      positional.push(arg)
    }
  }
  return { flags, positional }
}

function authHeaders() {
  const headers = { 'Content-Type': 'application/json' }
  if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`
  return headers
}

let cachedBase = null

async function apiBase() {
  if (cachedBase) return cachedBase
  if (EXPLICIT_BASE && !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(EXPLICIT_BASE)) {
    throw new Error('CIVITAS_URL must be http://127.0.0.1:PORT')
  }
  const candidates = EXPLICIT_BASE
    ? [EXPLICIT_BASE]
    : Array.from({ length: PORT_SCAN }, (_, index) => `http://127.0.0.1:${8971 + index}`)
  for (const base of candidates) {
    try {
      const response = await fetch(`${base}/api`, {
        redirect: 'error',
        signal: AbortSignal.timeout(1500),
      })
      const info = await response.json()
      if ((response.ok && info.name === 'civitas-studio') ||
          (response.status === 401 && info.error === 'invalid or missing MCP token')) {
        cachedBase = base
        return base
      }
    } catch {
      // try the next port
    }
  }
  throw new Error(
    `Cannot reach the Civitas Studio MCP server on ${EXPLICIT_BASE || '127.0.0.1:8971-8994'}. ` +
      'Start the desktop app (npm run tauri:dev or Civitas Studio.exe) and enable the MCP service, then retry.',
  )
}

// Use node:http to avoid the fetch header timeout on long Cycles jobs.
// Requests never follow redirects and never leave loopback.
async function send(path, payload, timeout = 130000) {
  const base = await apiBase()
  return new Promise((resolve, reject) => {
    const req = request(base + path, {
      method: payload === undefined ? 'GET' : 'POST',
      headers: authHeaders(),
      signal: AbortSignal.timeout(timeout),
    }, response => {
      const chunks = []
      response.on('error', reject)
      response.on('data', chunk => chunks.push(chunk))
      response.on('end', () => {
        const status = response.statusCode
        if (status === 401) return reject(new Error('Unauthorized. Set CIVITAS_TOKEN from the desktop MCP panel.'))
        let json
        try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
        catch { return reject(new Error(`Non-JSON response (HTTP ${status})`)) }
        if (status !== 200) return reject(new Error(json.error || `HTTP ${status}`))
        resolve(json)
      })
    })
    req.on('error', reject)
    req.end(JSON.stringify(payload))
  })
}

async function callTool(name, payload = {}) {
  if (!/^[a-z][a-z0-9_]*$/.test(name)) throw new Error(`Invalid tool name: ${name}`)
  if (!payload || Array.isArray(payload) || typeof payload !== 'object') throw new Error('Expected a JSON object')
  if (name === 'apply_actions' && (payload.dryRun || payload.ifRevision !== undefined || payload.focus === false)) {
    const props = (await listTools()).find(tool => tool.name === name)?.inputSchema?.properties
    for (const key of ['dryRun','ifRevision','focus']) {
      if (payload[key] !== undefined && !props?.[key]) throw new Error('Desktop build lacks ' + key + '. No actions sent.')
    }
  }
  const cycles = name === 'get_screenshot' && payload.renderer === 'cycles'
  const json = await send('/api/tools/' + name, payload, cycles ? 1810000 : 130000)
  if (json.ok === false) {
    throw new Error(json.error || json.summary || 'Tool failed')
  }
  if (cycles && json.data?.renderer !== 'cycles') throw new Error('This desktop build did not render with Cycles. Update Civitas Studio.')
  return json
}

function stripImageData(value) {
  if (Array.isArray(value)) return value.map(stripImageData)
  if (!value || typeof value !== 'object') return value
  const result = {}
  for (const [key, entry] of Object.entries(value)) {
    if (key === 'data' && typeof entry === 'string' && (value.mime || entry.length > 800)) {
      result.bytes = Buffer.from(entry, 'base64').length
      result.omitted = 'base64'
      continue
    }
    if (key === 'dataUrl' && typeof entry === 'string' && entry.startsWith('data:')) {
      result.omitted = 'dataUrl'
      continue
    }
    result[key] = stripImageData(entry)
  }
  return result
}

function printResult(json, brief = false) {
  const base = {
    ok: json.ok,
    summary: json.summary,
    scene: json.scene,
    error: json.error,
  }
  if (brief) {
    const keys = json.data && typeof json.data === 'object' ? Object.keys(json.data) : []
    const audit = json.data?.circulation
    const circulation = audit && {
      checked: audit.checked, connected: audit.connected, unknown: audit.unknown,
      blocked: audit.stairs.filter(stair => !stair.connected).map(({id, buildingId, issues}) => ({id, buildingId, issues})),
      withWarnings: audit.stairs.filter(stair => stair.warnings.length).length,
    }
    console.log(JSON.stringify({ ...base, dataKeys: keys, circulation }, null, 2))
    return
  }
  console.log(JSON.stringify(stripImageData(json), null, 2))
}

function parseJsonArgument(value) {
  if (value === undefined) return {}
  const source = value === '-' ? readFileSync(0, 'utf8')
    : value.startsWith('@') ? readFileSync(resolve(value.slice(1)), 'utf8') : value
  try {
    return JSON.parse(source.replace(/^\uFEFF/, ''))
  } catch (error) {
    throw new Error(`Invalid JSON: ${error.message}. Windows PowerShell may strip quotes. Pipe UTF-8 JSON to - or use "@file.json".`)
  }
}

function numberFlag(flags, key) {
  if (flags[key] === undefined) return undefined
  if (typeof flags[key] !== 'string' || !flags[key].trim()) throw new Error(`--${key} must be a number`)
  const parsed = Number(flags[key])
  if (!Number.isFinite(parsed)) throw new Error(`--${key} must be a number`)
  return parsed
}

function saveImages(payload, outDir, style) {
  const images = payload?.data?.images ?? payload?.images ?? []
  const directory = resolve(outDir || 'civitas-shots')
  if (!Array.isArray(images) || images.length === 0) {
    throw new Error('No images returned')
  }
  mkdirSync(directory, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace(/Z$/, '')
  const saved = []
  images.forEach((image, index) => {
    if (!image?.data || !['image/jpeg','image/png'].includes(image.mime)) throw new Error('Invalid image response')
    const ext = image.mime === 'image/png' ? 'png' : 'jpg'
    const label = String(image.label || `image-${index + 1}`).replace(/[^a-z0-9_-]+/gi, '-')
    const data = Buffer.from(image.data, 'base64')
    if (!data.length) throw new Error('Empty image')
    const stem = [stamp, style, String(index+1).padStart(2,'0'), label].filter(Boolean).join('-')
    let file
    for (let n = 0; ; n++) {
      file = join(directory, stem + (n ? '-' + n : '') + '.' + ext)
      try { writeFileSync(file, data, {flag:'wx'}); break }
      catch (error) { if (error.code !== 'EEXIST') throw error }
    }
    saved.push({
      file,
      label: image.label,
      width: image.width,
      height: image.height,
      bytes: data.length, mime: image.mime, style,
      eye: image.eye,
      target: image.target,
    })
  })
  return { directory, saved, count: saved.length }
}

function buildViewArgs(flags) {
  const valid = ['id','x','y','z','distance','elevation','ring','max','maxSize','views','current','clean','noClean','out']
  for (const key of Object.keys(flags)) if (!valid.includes(key)) throw new Error(`Unknown views flag --${key}`)
  const payload = {}
  if (flags.id) payload.id = String(flags.id)
  for (const key of ['x', 'y', 'z', 'distance', 'elevation', 'ring']) {
    const value = numberFlag(flags, key)
    if (value !== undefined) payload[key] = value
  }
  const maxSize = numberFlag(flags, 'max') ?? numberFlag(flags, 'maxSize')
  if (maxSize !== undefined) payload.maxSize = maxSize
  if (flags.views) payload.views = String(flags.views)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
  if (flags.current) payload.includeCurrent = true
  if (flags.clean === false || flags.clean === 'false') payload.clean = false
  if (flags.noClean) payload.clean = false
  if (!payload.views && flags.ring === undefined) {
    payload.views = ['overview', 'top', 'north', 'east']
  }
  return payload
}

async function listTools() {
  const json = await send('/mcp', { jsonrpc:'2.0', id:1, method:'tools/list', params:{} })
  if (!Array.isArray(json.result?.tools)) throw new Error(json.error?.message || 'No tools returned')
  return json.result.tools
}

async function main() {
  if (!command || command === 'help' || command === '--help') {
    usage()
    return
  }
  const { flags, positional } = parseFlags(rawArgs.slice(1))

  if (command !== 'batch' && (flags['dry-run'] || flags['if-revision'] !== undefined)) {
    throw new Error('Use batch with --dry-run or --if-revision. No actions sent.')
  }

  if (command === 'status') {
    const base = await apiBase()
    const json = await send('/api')
    console.log(JSON.stringify({ base, status: 200, ...json }, null, 2))
    return
  }

  if (command === 'tools') {
    const tools = await listTools()
    if (positional.length) {
      const tool = tools.find(t => t.name === positional[0])
      if (!tool) throw new Error(`Unknown API tool: ${positional[0]}. Run tools to list names.`)
      console.log(JSON.stringify(tool, null, 2))
      return
    }
    console.log(`${tools.length} tools`)
    console.log(tools.map((tool) => tool.name).join('\n'))
    return
  }

  if (command === 'scene') {
    const payload = {}
    if (flags.entities) payload.includeEntities = true
    if (flags.circulation) payload.includeCirculation = true
    const limit = numberFlag(flags, 'limit')
    if (limit !== undefined) payload.entityLimit = limit
    const json = await callTool('get_scene', payload)
    if (flags.circulation && json.ok && !json.data?.circulation) throw new Error('The running desktop build does not expose circulation audits. Rebuild or restart the updated app.')
    printResult(json, Boolean(flags.brief))
    return
  }

  if (command === 'find') {
    const query = flags.query?.toLowerCase()
    const limit = Math.max(1, Math.trunc(numberFlag(flags, 'limit') ?? 200))
    const coordinates = (key, size) => {
      if (flags[key] === undefined) return undefined
      const parts = flags[key].split(',')
      if (parts.length !== size || parts.some(p => !p.trim() || !Number.isFinite(Number(p)))) {
        throw new Error('--' + key + ' needs ' + size + ' comma-separated numbers')
      }
      return parts.map(Number)
    }
    const spatial = {
      near: coordinates('near', 2), nearId: flags['near-id'], radius: numberFlag(flags, 'radius'),
      rect: coordinates('rect', 4), contained: flags.contained,
    }
    const useFind = Object.values(spatial).some(value => value !== undefined)
    const filters = { kind: flags.kind, modelId: flags.model, levelId: flags.level }
    const matches = []
    let revision
    let offset = 0
    while (matches.length <= limit) {
      const { data, scene } = useFind
        ? await callTool('find', { ...filters, ...spatial, limit: 1000, offset })
        : await callTool('get_scene', { ...filters, includeEntities: true, entityLimit: 1000, entityOffset: offset })
      const entities = data.entities ?? []
      const pageOffset = useFind ? data.offset : data.entityOffset
      const total = useFind ? data.total : data.entityTotal
      if (offset && (pageOffset !== offset || revision !== scene?.revision)) throw new Error('Scene changed during pagination. Retry find.')
      revision = scene?.revision
      for (const entity of entities) {
        if (!query || JSON.stringify(entity).toLowerCase().includes(query)) matches.push(entity)
      }
      offset += entities.length
      if (!entities.length || offset >= total) break
      if (pageOffset === undefined) {
        console.error(`Older desktop build: searched only ${offset} of ${total} entities. Narrow filters or update.`)
        break
      }
    }
    console.log(JSON.stringify(matches.slice(0, limit), null, 2))
    if (matches.length > limit) console.error('More matches omitted. Raise --limit.')
    return
  }

  if (command === 'call') {
    const tool = positional[0]
    if (!tool || positional.length > 2) throw new Error('Usage: call <tool> [json|@file|-] [--brief]')
    const payload = parseJsonArgument(positional[1])
    const json = await callTool(tool, payload)
    printResult(json, Boolean(flags.brief))
    return
  }

  if (command === 'batch') {
    const file = positional[0]
    if (!file || positional.length !== 1 || Object.keys(flags).some(key => !['dry-run','if-revision'].includes(key))) {
      throw new Error('Usage: batch <file.json|-> [--dry-run] [--if-revision N]')
    }
    const parsed = parseJsonArgument(file === '-' ? '-' : '@' + file)
    const payload = Array.isArray(parsed) ? { actions: parsed } : parsed
    if (!Array.isArray(payload?.actions)) throw new Error('Batch file must be an array or {actions:[...],allowDestructive?}')
    if (flags['dry-run']) payload.dryRun = true
    if (flags['if-revision'] !== undefined) payload.ifRevision = numberFlag(flags, 'if-revision')
    const json = await callTool('apply_actions', payload)
    printResult(json, false)
    return
  }

  if (command === 'cameras') {
    const json = await callTool('get_scene')
    const views = json.data?.interiorViews
    if (!Array.isArray(views)) throw new Error('Interior camera discovery needs an updated desktop build.')
    console.log(JSON.stringify(views, null, 2))
    return
  }

  if (['shot','styles','render','views'].includes(command)) {
    const payload = command === 'views' ? buildViewArgs(flags) : parseJsonArgument(positional[0])
    if (!payload || Array.isArray(payload) || typeof payload !== 'object') throw new Error('Expected a JSON object')
    if (positional.length > (command === 'views' ? 0 : 1)) throw new Error('Expected at most one pose argument')
    const multiple = ['views','ring','id','includeCurrent','x','y','z'].some(key => payload[key] !== undefined)
    const tool = flags.tool || (multiple ? 'capture_views' : 'get_screenshot')
    if (!['capture_views','get_screenshot'].includes(tool)) throw new Error('Use shot only with screenshot tools')
    if (command !== 'views') {
      const valid = ['out','interior','max','clean','png',...(command === 'render'
        ? ['light','azimuth','elevation','samples','exposure','cpu','transparent']
        : command === 'styles' ? ['styles'] : ['style','tool'])]
      for (const key of Object.keys(flags)) if (!valid.includes(key)) throw new Error(`Unknown ${command} flag --${key}`)
      if (flags.interior) payload.interiorId = flags.interior
      if (flags.style) payload.visualStyle = flags.style
      if (flags.png) payload.format = 'png'
      if (flags.clean !== undefined) payload.clean = flags.clean !== 'false'
      if (flags.max !== undefined) payload.maxSize = numberFlag(flags,'max')
    }
    if (command === 'render') {
      payload.renderer = 'cycles'
      if (flags.light) payload.lighting = flags.light
      if (flags.cpu) payload.device = 'cpu'
      if (flags.transparent) payload.transparent = true
      for (const [flag,key] of Object.entries({azimuth:'sunAzimuth',elevation:'sunElevation',samples:'samples',exposure:'exposure'})) {
        if (flags[flag] !== undefined) payload[key] = numberFlag(flags, flag)
      }
    }
    if (tool === 'capture_views' && (payload.interiorId || payload.visualStyle || payload.renderer || payload.format || command === 'styles')) {
      throw new Error('Multi-angle views use viewport JPEG. For styles or Cycles use a single pose.')
    }
    let styles = [payload.visualStyle]
    if (command === 'styles' || payload.visualStyle || payload.interiorId || payload.renderer === 'cycles') {
      const spec = (await listTools()).find(t => t.name === 'get_screenshot')?.inputSchema?.properties
      if (!Array.isArray(spec?.visualStyle?.enum) || !spec.renderer) throw new Error('Update the desktop build for camera, style and Cycles controls.')
      if (command === 'styles') {
        if (payload.renderer === 'cycles') throw new Error('styles uses the viewport only')
        styles = flags.styles ? [...new Set(flags.styles.split(',').map(s => s.trim()))] : spec.visualStyle.enum
        payload.format = 'png'
        payload.clean = true
      }
      for (const style of styles) {
        if (style !== undefined && !spec.visualStyle.enum.includes(style)) throw new Error('Unknown style: ' + style)
      }
    }
    const images = []
    let result
    for (const style of styles) {
      const json = await callTool(tool, { ...payload, visualStyle:style })
      const saved = saveImages(json, flags.out, style)
      images.push(...saved.saved)
      const { focus, renderer, options, elapsedMs } = json.data
      result = { ok:json.ok, summary:styles.length===1 ? json.summary : undefined, tool, renderer, options, elapsedMs, focus, directory:saved.directory, scene:json.scene }
    }
    console.log(JSON.stringify({...result, images}, null, 2))
    return
  }

  if (command === 'undo' || command === 'redo') {
    const json = await callTool(command, {})
    printResult(json, true)
    return
  }

  if (command === 'focus-all') {
    const json = await callTool('focus_all', {})
    printResult(json, true)
    return
  }

  throw new Error(`Unknown command: ${command}. Run "node civitas.mjs help".`)
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`CIVITAS ERROR: ${message}`)
  process.exitCode = message.includes('Cannot reach') ? 2 : 1
})
