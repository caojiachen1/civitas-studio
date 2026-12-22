# Civitas Studio workflow recipes

Assumes the desktop app is running and the MCP service is on. Run everything from this skill's directory (the folder containing `references/` and `scripts/`); the commands below use relative paths.

```bash
node scripts/civitas.mjs status
node scripts/civitas.mjs scene --brief
```

If `status` fails: start `Civitas Studio.exe` (or `npm run tauri:dev`), open the plug panel and start MCP, then retry. The CLI auto-scans ports 8971-8994 when `CIVITAS_URL` is unset.

---

## Windows PowerShell 5.1

The inline JSON examples in Bash blocks use shell quoting that Windows PowerShell can strip. From this skill directory, set UTF-8 for the current shell and pipe JSON to `-`. To use a UTF-8 file instead, run `node scripts/civitas.mjs call get_scene "@request.json"`. Use `batch plan.json` or `batch -` for action lists. Pin `$env:CIVITAS_URL` to your instance before discovery if multiple apps are open.

```powershell
$cli = 'scripts/civitas.mjs'
[Console]::OutputEncoding = $OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$base = (node $cli status | ConvertFrom-Json).base
node $cli tools draw_path
'{"includeEntities":true,"kind":"opening"}' | node $cli call get_scene - --brief
'{"eye":[12,6,17],"target":[0,1,0]}' | node $cli shot - --clean --png --out shots
```

For direct REST calls on an app without a token, use the discovered `$base` above. Explicit UTF-8 bytes preserve Chinese text in project names and paths. On a token-protected app, add `-Headers @{Authorization="Bearer $env:CIVITAS_TOKEN"}` to the request and keep the token private.

```powershell
function Invoke-CivitasTool([string] $Tool, [hashtable] $Arguments) {
    $json = ConvertTo-Json -InputObject $Arguments -Compress -Depth 30
    $body = [Text.Encoding]::UTF8.GetBytes($json)
    $result = Invoke-RestMethod -Uri "$base/api/tools/$Tool" -Method Post `
        -ContentType 'application/json; charset=utf-8' -Body $body
    if (-not $result.ok) { throw $result.error }
    return $result
}

$scene = Invoke-CivitasTool 'get_scene' @{includeEntities=$true; kind='wall'}
$scene.scene.projectName
$scene.data.entities | Select-Object id, a, b
$shot = Invoke-CivitasTool 'get_screenshot' @{format='png'; clean=$true; maxSize=720}
$image = $shot.data.images[0]
if ($image.mime -ne 'image/png' -or -not $image.data) { throw 'Expected PNG data' }
$file = Join-Path $env:TEMP ("Civitas-" + [guid]::NewGuid() + ".png")
[IO.File]::WriteAllBytes($file, [Convert]::FromBase64String($image.data))
Get-Item -LiteralPath $file | Select-Object FullName, Length
```

For a user-requested save, choose a new absolute filename. For example, after inspecting the live scene, run `$path = Join-Path $env:TEMP ("一楼别墅-" + [guid]::NewGuid() + ".civitas")` and then `Invoke-CivitasTool 'save_project' @{path=$path}`. Saving changes the editor's current file path.

## Preview and commit a plan

Use the intended desktop instance and inspect the active floor first. This example assumes a free 16 × 8 m area, with the first room centred on the origin. It draws two adjacent rooms, reuses the shared wall, adds a connecting door and lays the floor. The plan changes the editor's automatic room options. Save the following as `rooms.json`.

```json
{
  "actions": [
    {"type":"set_plan_options","autoSlab":false,"autoWindow":false,"autoDoor":false,"autoRoof":false},
    {"type":"plan_room","x":0,"z":0,"width":8,"depth":8,"as":"left"},
    {"type":"plan_room","x":8,"z":0,"width":8,"depth":8},
    {"type":"add_opening","wallId":{"$ref":"left","index":1},"openingType":"door","as":"passage"},
    {"type":"edit_dimension","id":{"$ref":"passage"},"field":"width","metres":1.25},
    {"type":"fill_floor","source":"rooms"}
  ]
}
```

On the empty site the first room creates four walls in order, starting on the minimum-Z side and proceeding to the maximum-X side. If walls already exist, inspect the IDs with `find` and reference the intended wall explicitly. Use PowerShell to inspect the preview.

```powershell
$cli = 'scripts/civitas.mjs'
$preview = node $cli batch rooms.json --dry-run | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$preview.data.dryRun) { throw 'Preview failed' }
$preview.data.steps | Format-Table type, ids, changed, removed
```

After checking the steps, commit against that document revision. If it changed, re-read the project before retrying. Verify seven walls, one opening, slab coverage and the camera view. Use `undo` once to reverse the document edits.

```powershell
node $cli batch rooms.json --if-revision $preview.scene.revision
node $cli find --kind wall --rect "-5,-5,13,5" --contained
node $cli find --kind opening --near "4,0" --radius 1
node $cli shot --clean --png --out shots/rooms
```

To repeat a group, inspect `find` first. Select explicit IDs or use a bounded query with an explicit level. Check all returned IDs before moving or cutting. In a batch the following three actions duplicate nearby objects 10 m along X on the active level.

```json
[
  {"type":"select_entities","query":{"kind":"object","levelId":"level-0","near":[0,0],"radius":3}},
  {"type":"clipboard","operation":"copy"},
  {"type":"clipboard","operation":"paste","offset":[10,0]}
]
```

Use `measure` with `{"from":[0.5,0.5],"to":[0.6,0.5]}` to pick and measure against the current view. For a visual selection use `select_entities` with `{"viewport":[0.2,0.2,0.8,0.8],"crossing":true}`. Run these outside a batch. Temporary screenshot poses do not change the live view.

## 1. Build a custom two-room house atomically

Use `apply_actions` so the entire shell is one undo step. Give walls stable ids so doors/windows in the same plan can reference them.

Create `two-room.json`:

```json
{
  "actions": [
    { "type": "add_wall", "id": "w_n", "a": [-5, -4], "b": [5, -4] },
    { "type": "add_wall", "id": "w_e", "a": [5, -4], "b": [5, 4] },
    { "type": "add_wall", "id": "w_s", "a": [5, 4], "b": [-5, 4] },
    { "type": "add_wall", "id": "w_w", "a": [-5, 4], "b": [-5, -4] },
    { "type": "add_wall", "id": "w_mid", "a": [0, -4], "b": [0, 4], "thickness": 0.12 },
    { "type": "add_opening", "wallId": "w_s", "openingType": "door", "style": "single", "offset": 2.5 },
    { "type": "add_opening", "wallId": "w_mid", "openingType": "door", "style": "single", "offset": 4 },
    { "type": "add_opening", "wallId": "w_n", "openingType": "window", "style": "wide", "offset": 2.5 },
    { "type": "add_opening", "wallId": "w_n", "openingType": "window", "style": "wide", "offset": 7.5 },
    { "type": "add_opening", "wallId": "w_e", "openingType": "window", "style": "standard", "offset": 4 },
    { "type": "add_slab", "x": 0, "z": 0, "width": 10, "depth": 8 }
  ]
}
```

Finish the roof with `complete_rooms` after the shell exists:

```bash
node scripts/civitas.mjs batch two-room.json
node scripts/civitas.mjs call set_plan_options '{"autoSlab":false,"autoDoor":false,"autoWindow":false,"autoRoof":true}'
node scripts/civitas.mjs call complete_rooms '{}'
node scripts/civitas.mjs views --x 0 --z 0 --ring 6 --max 900 --out shots/two-room
```

Alternative, for a simple room, use the high-level action:

```bash
node scripts/civitas.mjs call build_room '{"roomType":"bedroom","width":6,"depth":5,"roof":true,"furnish":true}'
```

---

## 1b. Stairs, escalators and floor openings

Choose the stair by tread rise from `list_models.stairs`. New building templates use `stair-u-storey` at 3.2 m. For 4.6 m public floors, `stair-u-public` provides 280 mm treads in a 3.0 × 5.4 m plan. The legacy `stair-u-full` retains its 2.6 × 4.2 m footprint and 220 mm treads. Its flight and support geometry is repaired, while its compact proportions remain a warning. `fire-escape` has 16 risers, a 2.72 m rise and 825 mm modeled clear width. The escalator has a nominal 4.0 m rise and 23 steps. A 4.6 m floor requires `scaleY:1.15`; its scaled object-based upper opening is about 1.2 × 5.15 m.

```bash
node scripts/civitas.mjs call place_model '{"modelId":"stair-u-public","x":52,"z":33}'
node scripts/civitas.mjs find --kind object --model stair-u-public
node scripts/civitas.mjs call cut_floor_opening '{"objectId":"obj_xxx"}'
node scripts/civitas.mjs scene --circulation
```

Inspect `circulation.stairs` for height mismatch, unsupported tread centres, missing slab support, wall collision and headroom. Check sample failure positions from a close interior camera, then recapture. `connected:true` describes the sampled geometry. Review warnings and building regulations separately. Escalators are checked in a static pose, so the audit does not verify moving steps or mechanical operation. Old projects keep their saved placement and hole dimensions. Rerun the audit after adjusting an old installation. Spiral models have restricted width and tread depth, and are excluded from the automatic building templates.

To repeat a selected stair through a multi-storey building, select its object from either plan or 3D and use **跨楼层楼梯对齐** in the Inspector. Review every listed floor pair before applying. The tool keeps the same horizontal position, rotation and dimensions, matches vertical scale to each floor rise, and previews opening fit. Existing same-model stairs are aligned. Other stair types, collisions, ambiguous multiple stairs and missing or conflicting upper slabs are skipped with a reason. Applying the usable rows creates one undo step.

For an elevator shaft, place its cab at the bottom and cut every level above.

```bash
node scripts/civitas.mjs call place_model '{"modelId":"elevator-shaft","x":30,"z":33,"scaleY":1.44}'
node scripts/civitas.mjs call cut_floor_opening '{"objectId":"obj_lift","allAbove":true}'
```

Object-based stair openings use the defined clear opening, leaving a supported rim for guards. Manual rectangles must fit within one slab. Use `levelId` for a target floor and `fromLevelId` for a source floor. Compatible automatic openings follow their stair through moves, rotations, slab edits and level-height changes. The Inspector reports when a cut is pending and can disable auto-linking while preserving manual holes. **沿下层铺板** fills a blank level from its neighbor without overwriting existing boards.

---

## 2. Villa, enterable building and interiors

`build_villa` produces a fast one-storey villa from walls, rooms and furniture (it is not a single enterable `building` entity):

```bash
node scripts/civitas.mjs call build_villa '{"width":16,"depth":9,"withPool":true,"withGarden":true}'
node scripts/civitas.mjs views --ring 6 --max 900 --out shots/villa
```

For a building you can enter and edit floor by floor, use a whole-building template or the city generator:

```bash
node scripts/civitas.mjs call place_building '{"templateId":"villa","furnished":true,"garden":true}'
node scripts/civitas.mjs find --kind building
node scripts/civitas.mjs call enter_building '{"id":"building_xxx"}'
node scripts/civitas.mjs call set_building_mode '{"mode":"interior"}'
node scripts/civitas.mjs views --views current,overview,top --max 900 --out shots/interior
node scripts/civitas.mjs call exit_building '{}'
```

Inside a building, `doc.activeLevelId` is an interior level. `generate_city`/`place_building` are rejected until you exit.

Furnish/landscape a whole-building entity from the city:

```bash
node scripts/civitas.mjs call furnish_building '{"id":"building_xxx"}'
node scripts/civitas.mjs call landscape_building '{"id":"building_xxx"}'
```

---

## 3. Whole district

```bash
node scripts/civitas.mjs call generate_city '{"preset":"riverside","size":"medium","furnished":true}'
node scripts/civitas.mjs views --ring 8 --elevation 38 --max 1000 --out shots/city
```

Presets: `lakeside`, `downtown`, `garden`, `riverside`. Sizes: `small`, `medium`, `large`.
The district is one undo step. Generate next to existing content by passing `centerX/centerZ`; otherwise it anchors near the camera target.

Skyline row:

```bash
node scripts/civitas.mjs call place_skyline '{"count":6}'
```

---

## 4. Visual QA loop

The point of the vision API is to close the loop, not just screenshot once.

1. Capture a baseline: `views --ring 8 --max 900 --out shots/before`.
2. Inspect the saved JPEG or PNG files reported by the CLI at an appropriate zoom.
3. Fix with `update_entity`, `add_opening`, `set_settings`, etc.
4. Capture the same angles: `views --ring 8 --max 900 --out shots/after`.
5. Read back `get_scene` counts / `get_entity` to confirm geometry.

Useful camera recipes:

```bash
# Top-down plan check
node scripts/civitas.mjs call set_camera '{"top":true}'

# Front/back/left/right plus corners
node scripts/civitas.mjs views --views north,south,east,west,northeast,northwest,southeast,southwest --max 800 --out shots/elevations

# Look at one building from 8 angles
node scripts/civitas.mjs views --id building_xxx --ring 8 --elevation 25 --max 900 --out shots/building

# Eye-level interior check
node scripts/civitas.mjs shot '{"eye":[2,1.7,1],"target":[6,1.5,4],"fov":60,"clean":true}'
```

Inside a building session, `id`-targeted views only see entities on the current interior document. Exit first if you need the city exterior.

---

## 5. Import a custom model

```bash
node scripts/civitas.mjs call import_model '{"path":"D:/assets/bench.glb","name":"长椅","x":12,"z":4}'
```

The result contains `data.modelId` (for example `custom_xxx`). Place more copies:

```bash
node scripts/civitas.mjs call place_model '{"modelId":"custom_xxx","x":18,"z":4,"rot":1.5708}'
```

If placement fails, move to a free spot or omit `x/z` when importing to only register the asset.

---

## 6. Save, export, reopen

```bash
node scripts/civitas.mjs call save_project '{"path":"D:/projects/demo.civitas"}'
node scripts/civitas.mjs call export_scene '{"format":"glb","path":"D:/projects/demo.glb"}'
node scripts/civitas.mjs call open_project '{"path":"D:/projects/demo.civitas","confirm":true}'
```

All paths must be absolute. `open_project` and `new_project` require `confirm:true` and replace the current document.

---

## 7. Editing existing entities

Always read before writing:

```bash
node scripts/civitas.mjs scene --entities --limit 200 --brief
node scripts/civitas.mjs find --kind wall
node scripts/civitas.mjs call get_entity '{"id":"wall_xxx"}'
```

Examples:

```bash
# Move/enlarge a wall, change color
node scripts/civitas.mjs call update_entity '{"id":"wall_xxx","a":[-4,-3],"b":[4,-3],"height":3.6,"thickness":0.24,"color":"#55606e"}'

# Change a door style and swing
node scripts/civitas.mjs call update_entity '{"id":"opening_xxx","style":"glass","openAngle":45,"hinge":"right"}'

# Reshape a path
node scripts/civitas.mjs call update_entity '{"id":"path_xxx","points":[[-10,0],[-4,3],[2,0],[8,4]],"width":3,"style":"gravel"}'

# Roof material/pitch
node scripts/civitas.mjs call update_entity '{"id":"roof_xxx","finish":"slate","pitch":40,"overhang":0.7}'
```

`update_entity` returns an error and leaves the document unchanged when the new geometry is invalid (wall overlap, opening out of wall, object collision, path crossing water).

---

## 8. Direct MCP / third-party agents

MCP endpoint: `http://127.0.0.1:8971/mcp` (streamable HTTP). Initialize, then `tools/list`, then `tools/call`.

```bash
curl -s -X POST http://127.0.0.1:8971/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"capture_views","arguments":{"ring":8,"maxSize":900}}}'
```

Image tools return native `image` content blocks plus a text copy with base64 removed. If a bearer token is configured, send `Authorization: Bearer <token>` on REST and MCP requests.

---

## Repeatable drawings and Cycles

From the skill folder, inspect the active project before requesting a render. These commands use the current pose for drawings. Running `styles` without a list saves all nine presets. Keep the view and window size stable during a comparison.

```bash
node scripts/civitas.mjs scene
node scripts/civitas.mjs cameras
node scripts/civitas.mjs styles --styles architectural,graphite,hiddenLine,studio --out shots/comparison
node scripts/civitas.mjs shot --clean --png --style blueprint --out shots/lines
```

The following example uses a kitchen island. Replace `sample-island` with an entity ID actually returned by `cameras`. An empty list means no matching furniture on this level. Use a custom pose instead, without opening a different project.

```bash
node scripts/civitas.mjs shot --interior sample-island --style studio --png --clean --out shots/proof
node scripts/civitas.mjs render --interior sample-island --light interior --max 960 --samples 16 --out shots/proof
node scripts/civitas.mjs render --interior sample-island --light interior --max 2560 --samples 128 --exposure 0.25 --out shots/final
```

To compare daylight with low evening sun, save a file named `pose.json` with the desired framing, for example `{"eye":[12,6,17],"target":[0,1,0],"fov":48}`. Use the same file for each image. For a parallel camera use `{"view":{"target":[0,1,0],"distance":32,"parallel":true,"azimuth":0.785398,"polar":0.955317}}`.

```bash
node scripts/civitas.mjs shot @pose.json --clean --png --out shots/proof
node scripts/civitas.mjs render @pose.json --light day --azimuth 131 --elevation 36 --out shots/day
node scripts/civitas.mjs render @pose.json --light sunset --azimuth 245 --elevation 12 --out shots/evening
node scripts/civitas.mjs render @pose.json --light overcast --transparent --out shots/cutout
node scripts/civitas.mjs scene
```

Check actual PNG dimensions and edges, especially glass and plants. Compare `data.view`, `data.cameraEye`, selection, settings and dirty state before and after. Transparent output retains modeled roads, slabs, paths and water. The rendered environment still lights the scene. Confirm `renderer` is `cycles` and inspect the result before describing it as final. To use a custom Blender path, set `CIVITAS_BLENDER` in the desktop app's environment and relaunch when the user's project is safe.

## 9. Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| JSON parse error, HTTP 400, or garbled Chinese | Use the [PowerShell examples](#windows-powershell-51). Check the active desktop build and JSON charset. |
| Unknown tool `find` | Older desktop build. Use CLI `find --kind wall` or call `get_scene` with `{"includeEntities":true,"kind":"wall"}`. |
| Hedge looks like wood | Check `tools draw_path` for `style`. Use an updated build and verify with `get_entity`. |
| `Cannot reach ... 127.0.0.1:8971-8994` | App not running, or MCP service stopped. Start the desktop app, open the plug panel, start MCP. |
| `Unauthorized` / 401 | Set `CIVITAS_TOKEN` to the token from the MCP panel. |
| Request times out | Allow up to 1800 s for Cycles or 120 s for ordinary calls. Try a lower sample count or smaller batch. |
| `未找到 wallId 对应的墙体` in `apply_actions` | Verify the wall ID, or give an earlier `add_wall` step `"as":"front"` and use `"wallId":{"$ref":"front"}`. |
| `请先退出建筑内部编辑` | Call `exit_building` before city/building operations. |
| `附近没有足够的空地` | Move the camera or pass `centerX/centerZ`; clear space with `delete_entities`/`clear_level`. |
| `与已有墙体重叠` | Adjust `a/b`, thickness, or delete the old wall; `update_entity` validates too. |
| `未知 modelId` | Use an id from `list_models`; imported models use the `custom_...` id returned by `import_model`. |
| Images not visible in an MCP client | The client may not render image content. Use REST and decode `data.images[0].data`, or run `views` to save files. |
| Port changed | MCP startup retries 8971..8994. Set `CIVITAS_URL` to the port shown in the panel. |
| Scene looks wrong after edits | `get_scene` counts and `get_entity` are authoritative; re-capture with `clean:true` to remove gizmos and ghosts. |

---

## 10. Safety

- The API is localhost-only; still treat the port as a control surface. Do not expose it.
- Destructive tools: `clear_level`, `new_project`, `open_project`; `apply_actions` containing `clear_level` requires `allowDestructive:true`.
- All edits are undoable except `new_project`/`open_project`; when unsure, save first.
- Do not write arbitrary code through the API — there is no code-evaluation endpoint.

## Relational snapping, fused roads and performance QA

For precision drafting, leave snapping enabled and use Shift only for a deliberate free placement. The viewport combines grid snapping with nearby wall and road endpoints, midpoints, same-axis alignment, parallel and perpendicular directions, global 45° directions, and nearby segment lengths. Segment lengths also expose common fractions including 1/2, 1/3, 2/3, 1/4 and 3/4. Moving furniture, slabs, roofs, buildings, roads and other components can align any visible corner, edge midpoint or rotated footprint edge to another component. Same-X is reported as **垂直平齐**, same-Z as **水平平齐**, and both axes together as **水平与垂直平齐**. Endpoint and midpoint junction snaps outrank alignment when they describe a real connection. The hint beside the cursor reports the chosen relation. Shift disables relational snapping for the current drag.

For multi-selection, hold **Ctrl** on Windows or **Cmd** on macOS while left-clicking components. Click a selected item again with the modifier to remove it from the set. The last clicked item remains the primary selection for Inspector fields. Move or rotate the shared gizmo to transform the selected components together. Openings selected with their host wall are transformed once through the wall, supported worktop items follow the counter, and slab holes stay attached to the slab. Batch delete, duplicate, undo and redo preserve the set as one operation. Use **1** for translation and **2** for rotation.

Roads on one level are analysed when path geometry changes. Approach meshes end at the junction boundary. One owning road supplies the carriageway polygon, curved kerbs and sidewalk returns. Zebra stripes and incoming stop bars are attached to real junction mouths. Trees, centre lines and straight kerbs stop outside the junction. Bridge meshes retain their elevation and are excluded from at-grade road junctions.

In a disposable test project, place a road ending near the centreline of an existing curved road and verify a T junction appears in the placement preview. Drag the endpoint through the existing road and check the T becomes a four-way junction before release. Release, undo, redo, cancel a second drag with Escape, then remove the branch and undo. Check neighbouring road geometry on every step. Preview mode omits trees and drains to keep pointer movement responsive and restores them at release.

Use `get_scene` → `data.render` to read the actual `gpu`, `fps`, `drawCalls`, `triangles`, `pixelRatio` and `msaaSamples`. On Windows, a newly launched desktop WebView2 requests the high-performance GPU. Confirm its renderer string before attributing a benchmark to a discrete card. Do not compare differently sized viewports or substitute repeated-villa results for a mixed skyline. During motion, repeated distant shells share an instanced draw. All nine styles keep multisampling, FXAA and bounded detail sharpening active. Selection, idle refinement and exports restore complete geometry.
