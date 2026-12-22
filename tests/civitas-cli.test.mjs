import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const cli = '.agents/skills/drive-civitas-studio/scripts/civitas.mjs'
const run = promisify(execFile)

test('CLI accepts UTF-8 stdin, keeps JSON complete and searches later entity pages', async t => {
  const calls = []
  let supportsPreview = true
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    const send = payload => res.end(JSON.stringify(payload))
    if (req.url === '/api') return send({name:'civitas-studio'})
    let body = ''
    for await (const chunk of req.setEncoding('utf8')) body += chunk
    const args = JSON.parse(body)
    calls.push([req.url, args])
    if (req.url === '/mcp') return send({result:{tools:[{name:'get_scene',inputSchema:{type:'object'}},{name:'apply_actions',inputSchema:{properties:supportsPreview?{dryRun:{},ifRevision:{}}:{}}}]}})
    if (req.url === '/api/tools/find') return send({ok:true,data:{offset:0,total:1,entities:[{id:'nearest',distance:0}]}})
    if (req.url === '/api/tools/get_scene') {
      const offset = args.entityOffset
      const entity = offset ? {id:'second',kind:'wall',a:[0,0],b:[5,0]} : {id:'first',kind:'wall'}
      return send({ok:true,data:{entityOffset:offset,entityTotal:2,entities:[entity]}})
    }
    return send({ok:true,data:{name:args.name,text:'长'.repeat(25000)}})
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(() => server.close())
  const env = {...process.env, CIVITAS_TOKEN:'', CIVITAS_URL:`http://127.0.0.1:${server.address().port}`}
  const invoke = async (args, stdin = '') => {
    const result = run(process.execPath, [cli,...args], {env})
    result.child.stdin.end(stdin)
    return JSON.parse((await result).stdout)
  }
  const name = '一楼别墅 · 测试'
  const response = await invoke(['call','set_project_name','-'], '\uFEFF' + JSON.stringify({name}))
  assert.equal(response.data.name,name)
  assert.equal(response.data.text.length,25000)
  assert.deepEqual(calls[0],['/api/tools/set_project_name',{name}])
  const actions = [{type:'add_wall',a:[0,0],b:[5,0]}]
  await invoke(['batch','-'],JSON.stringify(actions))
  assert.deepEqual(calls[1],['/api/tools/apply_actions',{actions}])
  const walls = await invoke(['find','--kind','wall','--query','second'])
  assert.deepEqual(walls,[{id:'second',kind:'wall',a:[0,0],b:[5,0]}])
  assert.equal((await invoke(['tools','get_scene'])).inputSchema.type,'object')
  const close = await invoke(['find','--near','-2,3','--radius','0','--rect','-3,0,0,4','--contained'])
  assert.equal(close[0].id,'nearest')
  assert.deepEqual(calls.at(-1),['/api/tools/find',{near:[-2,3],radius:0,rect:[-3,0,0,4],contained:true,offset:0,limit:1000}])
  await invoke(['batch','-','--dry-run','--if-revision','4'],JSON.stringify(actions))
  assert.deepEqual(calls.at(-1),['/api/tools/apply_actions',{actions,dryRun:true,ifRevision:4}])
  supportsPreview = false
  await assert.rejects(invoke(['batch','-','--dry-run'],JSON.stringify(actions)),/No actions sent/)
  assert.equal(calls.at(-1)[0],'/mcp')
  const count = calls.length
  await assert.rejects(invoke(['find','--near','1,']),/comma-separated/)
  await assert.rejects(invoke(['call','apply_actions','-','--dry-run'],JSON.stringify({actions})),/No actions sent/)
  await assert.rejects(invoke(['call','set_project_name','{name:test}']), /PowerShell/)
  await assert.rejects(invoke(['call','build_villa','[]']), /JSON object/)
  assert.equal(calls.length,count)
})

test('skill installation updates bundled files and preserves existing captures', async t => {
  const root = mkdtempSync(join(tmpdir(),'civitas-install-'))
  t.after(() => rmSync(root,{recursive:true,force:true}))
  const skill = join(root,'drive-civitas-studio')
  mkdirSync(join(skill,'shots'),{recursive:true})
  const capture = join(skill,'shots','一楼.png')
  writeFileSync(capture,'saved')
  writeFileSync(join(skill,'SKILL.md'),'old')
  await run(process.execPath,['scripts/install-skill.mjs','--target',root])
  assert.equal(readFileSync(capture,'utf8'),'saved')
  assert.match(readFileSync(join(skill,'SKILL.md'),'utf8'),/name: drive-civitas-studio/)
  assert.deepEqual(readFileSync(join(skill,'scripts','civitas.mjs')),readFileSync(cli))
})
