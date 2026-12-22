# Civitas Studio · 城市建造工坊

A desktop 3D city & building construction studio built with Tauri 2, React 19 and Three.js. Draw freeform roads, rivers and bridges, assemble walls/doors/windows/roofs, place whole building templates that open into editable shells/interiors, furnish rooms from a 216-piece catalog, and export the result as GLB/glTF/OBJ/STL. A built-in AI Copilot can also build and edit the scene from natural-language instructions.

> **AI agents receiving this repo:** start at [`AGENTS.md`](AGENTS.md). It explains how to run the desktop app, connect to the local MCP API, import the bundled `drive-civitas-studio` skill (`npm run skill:install`), and verify all 67 tools.

## Highlights

- **AI Copilot** — press `Ctrl+K` and describe what you want. It turns Chinese/English requests into validated editor actions: whole villas, individual furnished rooms, furniture, freeform roads/rivers/bridges/ponds, vegetation, roofs, walls/doors/windows/slabs, levels, selected-object edits, and opening/closing doors to a chosen angle. With an OpenAI-compatible provider it also **sees the live scene**: current view or multi-angle screenshots are attached to every request, and a result snapshot is shown after each build. The local planner works offline; an optional OpenAI-compatible provider can be configured for stronger language understanding. Every AI plan is a single undo step, and dangerous actions require confirmation.
- **External agent API (MCP)** — the desktop build serves MCP over HTTP on `127.0.0.1` plus a plain REST mirror, exposing 67 tools (`build_room`, `add_wall`, `capture_views`, `generate_city`, `furnish_building`, …). Screenshots come back as native MCP image content, so an external agent can look at the scene from any angle, act, and look again. Any third-party agent can connect to the running app and drive AI auto-modeling end to end. Localhost-only, optional bearer token, whitelisted action schemas, and destructive calls require `confirm=true`.
- **Windows UI automation ready** — every control has a unique automation id exposed through WebView2 UIA (stable ids for key controls, generated scope/label ids for the rest), the 3D canvas is `civitas-viewport`, and the window starts maximized. `list_ui_controls` returns the full inventory for agents.
- **Bundled agent skill** — `.agents/skills/drive-civitas-studio/` contains a ready-to-import skill in the vendor-neutral Agent Skills layout (SKILL.md, full 67-tool API reference, workflow recipes, and a zero-dependency CLI). `npm run skill:install` copies it to the generic user-level `~/.agents/skills`; AI agents receiving this repo should start at `AGENTS.md`.
- **One-click city generator** — the Build-City workspace generates a complete district in a single undo step: road grid with sidewalks and crosswalks, residential blocks or glass towers, a central park (pond, gazebo or plaza), street trees, lamps, benches, planters and parked cars. Four presets (lakeside town, downtown blocks, garden suburb, riverside district) and three sizes; it automatically finds free ground next to the existing scene.
- **Furnish and landscape in one click** — closed rooms are detected (including rooms sharing a wall) and typed as living room, bedroom, kitchen/dining, bathroom, office or open-plan lobby, then furnished from the existing catalog while avoiding doors, stairs and overlaps. Any building can also get a generated front path, trees, flower beds, lamps, benches and an office plaza.
- **Architectural plans** — switch between a perspective model and a north-up orthographic floor plan. The plan shows the active level with wall cuts, swing symbols, a scale bar, editable dimensions and room areas. Use the ribbon to draw rooms or walls, measure distances and choose units. Search the project browser by name or ID to locate a component and open its properties.
- **Whole buildings with editable interiors** — pick a villa, townhouse, office or tower template and a valid/invalid ghost follows the cursor; `R` rotates, clicks keep placing, and floors, façade color, roof finish, window style, auto-furnishing and gardens are chosen before you drop it. Buildings move/rotate as one unit; double-click (or use the Inspector) to enter. Inside, switch between **shell** (walls, windows, doors, stairs) and **interior** (furniture) modes, change floors in the top bar, and exit back to the city at any time. The city view renders a merged shell derived from the edited exterior walls, so changes made inside are reflected outside.
- **Skyline brush** — the Buildings panel can place a template at the view centre or generate a 4/6/8-building skyline row with varied tower heights in one click; buildings remain individually movable units.
- **Architectural views** — the editor uses neutral panels on #202020. The viewport defaults to material linework (材质线稿). Switch to studio materials, daylight, sunset, clay, monochrome linework, hidden line, blueprints with white contours or a light-on-dark drawing. Choose perspective, parallel projection, four elevations, isometric, or top view. Line weights, contact shading and annotations are viewport effects. Mesh exports retain the modeled geometry.
- **Freeform infrastructure** — roads, rivers, footpaths, bridges and fences are smooth Catmull-Rom curves with draggable control points. Close a river path to fill a pond; bridges get automatic railings, piers and ramps.
- **Component library** — 216 modeled components across living, bedroom, dining, kitchen, bathroom, office, laundry, outdoor, street, infrastructure, vegetation, vehicles and structure categories, plus imported custom models. The infrastructure set covers viaduct decks, curved/ramp segments, Y-piers, cloverleaf loops, pedestrian bridges, tunnel portals and toll booths alongside W-beam/concrete/pedestrian guardrails, sound barriers, median strips, sign gantries, highway lighting and lane markings; structure adds U-shaped, full-storey U, curved, public-plaza, stone, open-double, square-spiral and terrace stairs plus fire escapes, ladders and escalators.
- **Construction feedback** — valid placements use a translucent neutral preview. Invalid placements turn red with a specific reason (collision, wall fit, overlap, water, road-only/water-only rules). Walls, path endpoints and wall-backed furniture snap automatically with generous, distance-aware thresholds.
- **Parametric building** — walls support doors/windows with real openings and frames; doors can be left closed or opened to any angle from -135° to 135° with left/right hinges (single, double and glass leaves swing around the hinge; sliding panels stack on two tracks within the jambs, and garage shutters roll into the head box with travel proportional to the absolute angle). Slabs have generated surface textures and real floor openings: stair/escalator placements can cut the slab above, elevator shafts can cut every floor above, and hole outlines are editable in the Inspector. Automatic roofs recognize closed wall loops in gable/hip/flat/shed styles; multi-level floors and roof hiding make interior work easy.
- **Project workflow** — autosave to local storage, `.civitas` JSON projects, undo/redo, copy/delete, native save/open dialogs, and GLB/glTF/OBJ/STL import & export.
- **Performance** — shared merged geometry, a single vertex-PBR material per model batch, batched wall/path meshes, on-demand shadow updates, incremental scene sync, frustum culling, a capped pixel ratio, lightweight ribbon previews while drawing roads, and distance LOD that hides sub-pixel street props (automatically off when quality is explicitly set to High).
- **Map fidelity** — 1K procedural ground with a bump map, textured asphalt and pavement with metre-based UVs, 0.32 m curve sampling for roads/rivers, and 1K floor textures for slabs. Roads add lane markings, crosswalks, reflective studs, drainage inlets, raised sidewalks, tactile paving and tree pits; rivers/ponds get three animated wave layers, foam, bank strata, reeds, rocks and lily pads; bridges add railing posts, piers, expansion joints and head reflectors. Quality still scales with the adaptive render presets.

## Run

```bash
npm install
npm run dev          # browser (http://localhost:1420)
npm run tauri:dev    # desktop shell
```

Use Node 24 or newer. The desktop shell also needs the Rust toolchain and the platform prerequisites for Tauri 2. Run these checks from the repository root.

```bash
npm run build
npm run lint
npm test
cargo test --manifest-path src-tauri/Cargo.toml --locked
```

## Inspecting a model

Save the current project before loading **示例场景**. Use the style menu above the model to switch between colored materials and drafting views. In automatic quality, linework is refined after navigation stops. This holds a still frame, including water, until the next change. Use a fixed quality for continuous updates. For lossless captures, pass `format: "png"` to `get_screenshot`.

- **厨房视角** frames a kitchen island on the active level. The adjacent menu also frames the first three-seat sofa, double bed and dining table found on that level. The wheel zooms about the surface under the pointer. Use **返回视角** to restore the previous camera.
- **剖切** opens a horizontal cut through the active building level, initially at 1200 mm. Set **剖切高度** above the viewport to inspect a different height. Wall caps follow their joints and openings. Other geometry is clipped without caps. Toggle **剖切** again to restore the original camera. The cut is temporary and leaves exported meshes intact. Choosing a site, roof or building tool also closes the cut.
- **测量** in 3D samples the visible surface and snaps to nearby vertices, crease midpoints and points along visible edges of the hit triangle. Shift bypasses snapping. The reading includes the straight-line distance and signed X/Y/Z components. Right-click clears it.
- The Inspector uses nominal model dimensions. **宽度 X**, **进深 Z** and **高度 Y** scale local axes independently, including attached details. **离地高度** measures from the object origin to its level. Small items can snap to compatible worktops in 3D. The footprint must fit on the top and avoid the sink and tap. Shift bypasses worktop snapping. Moving, rotating or resizing a counter carries supported built-in items with it while keeping their sizes.
- Elevations temporarily hide roads, landscape and outdoor furniture. Middle-drag pans the projection. Wheel zoom in orthographic views keeps the cursor fixed. Rotate with Alt+right-drag to leave a fixed elevation.
- The line pass and procedural grain appear in the viewport and screenshots. Mesh exports keep geometry and transforms. Material support depends on the format, and the custom shader effects are not baked into textures.

Drag a catalog item, imported mesh, building, door, window or roof card into the viewport. Release to place once, or press Esc to cancel. A click arms the tool for repeated placement. The preview uses the same snapping and placement checks as the click tool.

## Rendering with Blender Cycles

Install Blender locally for offline rendering. The desktop app checks the CIVITAS_BLENDER environment variable (absolute executable path), Windows installation records, the standard macOS location and PATH. Restart the app after changing environment variables. Tested with Blender 5.1.2.

Open an uncut perspective or orthographic 3D view and select **渲染**. Choose lighting, exposure, long-edge resolution (960–3840 pixels), sample limit (16–512) and device. Set **太阳方位** clockwise from north (−Z) and **太阳高度** above the horizon in degrees. **透明背景 PNG** removes the sky and default ground while retaining site geometry, illumination and reflections. **开始渲染** starts Blender in the background. Compare the result with the viewport, inspect it at 1∶1 and save PNG. Automatic device selection prefers a supported GPU and can fall back to CPU. Browser mode supports viewport PNG export only.

From the bundled skill directory, run the following against a running desktop instance. These commands leave the active camera and drawing style in place. For a specific furnished room, append `--interior ID` using the ID from `cameras`.

```bash
node scripts/civitas.mjs cameras
node scripts/civitas.mjs styles --styles architectural,graphite,studio --out shots/views
node scripts/civitas.mjs render --light day --azimuth 131 --elevation 36 --max 1920 --samples 64 --out shots/day
node scripts/civitas.mjs render --light overcast --transparent --out shots/alpha
```

The render uses visible geometry and original materials. Drafting overlays, selection, grid and placement previews stay out of the render. Imported base-color textures, vertex colors and scalar roughness/metallic values transfer. Custom shaders, normal maps, animated deformation and the editor's live water shader can differ. The mesh and texture snapshot is limited to 384 MiB. Use fewer visible levels for very large scenes.

## Drawing and editing a plan

1. Open **平面** or double-click a level in **项目浏览器**. North is −Z, right is +X and down is +Z. Pan with the middle button and zoom around the pointer with the wheel. **建筑平面** hides paths, decking and outdoor objects. Use **含场地总平** to show them and **全览** to fit everything visible. **建筑范围** restores the closer framing.
2. Choose **墙体**. Click the start, aim, type a length in the ribbon unit and press Enter. For a sloped wall type `4321<32.5` and press Enter with millimetres selected. This draws a 4321 mm wall at 32.5° from +X toward +Z. Right-click to finish the chain. Endpoints, midpoints and axes snap at a zoom-dependent distance. Hold Shift for free placement at millimetre resolution. The default grid step is 10 mm and the smallest selectable step is 1 mm. The visible grid adapts to the zoom level.
3. With **选择** active, select a wall and click its white dimension. Enter a length and press Enter to apply or Esc to cancel. The Inspector can fix A or B and edit angle, endpoints, height and thickness. **联动相接墙端** moves coincident endpoints within 1 mm on the same level. A T-junction on the middle of a wall does not bind the two walls together.
4. Place a door or window with **门窗**. Click its middle dimension to change the width about its centre. Either outer dimension sets the distance from the jamb to the corresponding wall endpoint. Edits that would leave a hosted opening outside the wall are rejected. Use **测量** to check a distance and its X/Z components. Right-click to clear it.
5. Click either dimension of a selected object or slab to edit its local width or depth about its centre. Dimensions follow the rotation and use nominal footprints. Resizing checks slab penetrations and supported worktop items. Undo restores the previous dimensions and supported item positions together.
6. **房间** draws a rectangle, or accepts width and depth before you click the upper-left corner. The tool can generate a slab, openings and a roof. A shared side can reuse an existing wall when the wall covers the full side. **复制到新楼层** copies the layout to the next elevation.

Length fields use millimetres by default. Explicit suffixes such as `3600mm`, `360cm` and `3.6m` override the display unit. Shift+Up/Down adjusts a length field in the Inspector by 1 mm. The v1 project format and API keep distances in metres and rotations in radians unless a field specifies another unit. The plan tab preserves the 3D view and projection for saving. The browser autosave retains the project's unsaved status.

Plan dimensions and enclosed areas use wall centrelines. Check clear floor areas separately. Automatic slabs and roofs use oriented bounding rectangles, so irregular footprints may need manual adjustments. Generated surfaces do not resize automatically with later wall edits.

## Build desktop app

```bash
npm run tauri:build
```

Prebuilt Windows x64 artifacts are in `release/` (version 0.3.0, rebuilt 2026-10-31 02:43):

- `Civitas Studio.exe` — portable app (13.55 MB)
- `Civitas Studio_0.3.0_x64-setup.exe` — NSIS installer (3.46 MiB)
- `Civitas Studio_0.3.0_x64_en-US.msi` — MSI installer (4.84 MiB)

The prebuilt artifacts predate the architectural workspace and precision tools. Run `npm run tauri:dev` to use the working tree.

The previous 2026-10-28 build is kept in `release/old-0.3.0-1028/`.

## AI Copilot

- **内置规划器** — works offline and sends no data. Understands Chinese build/edit instructions and creates deterministic action plans.
- **大语言模型** — optional. Configure any OpenAI-compatible `/v1/chat/completions` endpoint, model and API key under the AI panel's gear icon. The key is stored only in local app storage, never in project files. Desktop requests go through the Rust backend to avoid browser CORS limits.
- **场景视觉** — with vision enabled, each request carries labelled JPEG screenshots of the live viewport (current view or overview + top + four compass directions). The model is told to inspect them before planning, the chat shows the exact frames it saw, and a result snapshot is attached after execution. Use `场景视觉 → 关闭` for text-only endpoints.
- AI edits are applied as a single history entry; undo once with `Ctrl+Z`. Destructive plans (currently clearing a floor) always ask for confirmation.

## External agent API (MCP / HTTP)

The desktop app exposes a local **Model Context Protocol** server so any third-party agent (Claude Desktop, Qoder, a Python script, `curl`) can drive the editor and do AI auto-modeling from outside. The server runs in the Rust shell and dispatches each call into the webview, so tools execute against the *live* scene you are looking at.

Open the panel with the plug icon in the top bar (or `Ctrl+K` → MCP tab) to see the real endpoint, start/stop the server, set the port/token, copy the client config, and watch a live call log.

| Endpoint | Purpose |
| --- | --- |
| `POST /mcp` | MCP Streamable HTTP — JSON-RPC 2.0 (`initialize`, `tools/list`, `tools/call`). `GET /mcp` provides SSE keepalives. Close the client stream to disconnect. This stateless server acknowledges `DELETE /mcp`. |
| `GET /api` | Discovery document: name, version, transport, endpoints, auth mode. |
| `POST /api/tools/<name>` | Plain REST call for a single tool — no MCP client required. |

```jsonc
// mcpServers snippet
{
  "mcpServers": {
    "civitas-studio": {
      "url": "http://127.0.0.1:8971/mcp"
      // "headers": { "Authorization": "Bearer <token>" }   // only when a token is set
    }
  }
}
```

```bash
# No MCP client needed:
curl -X POST http://127.0.0.1:8971/api/tools/build_room \
  -H "Content-Type: application/json" \
  -d '{"roomType":"bedroom","width":5,"depth":4.5,"furnish":true}'
```

### Windows PowerShell 5.1

From the repository root, check the running desktop app before editing. If several instances are running, set `$env:CIVITAS_URL` to the intended loopback URL shown in the plug panel. PowerShell can remove double quotes from inline JSON passed to native commands. Use UTF-8 stdin or a quoted file argument such as `"@request.json"`.

```powershell
$cli = '.agents/skills/drive-civitas-studio/scripts/civitas.mjs'
[Console]::OutputEncoding = $OutputEncoding = New-Object System.Text.UTF8Encoding($false)
node $cli status
node $cli tools draw_path
node $cli scene --brief
'{"includeEntities":true,"kind":"wall"}' | node $cli call get_scene -
node $cli find --kind opening
'{"eye":[12,6,17],"target":[0,1,0]}' | node $cli shot - --clean --png --out shots
```

`tools <name>` prints the running app's input schema. Check for `apply_actions.dryRun` before sending a preview to an older app. The CLI checks support automatically. For spatial queries use `find` over MCP or REST, or run `node .agents/skills/drive-civitas-studio/scripts/civitas.mjs find --kind wall --near 0,0 --radius 5`. Plain CLI filters page through `get_scene` for compatibility. [PowerShell REST examples](.agents/skills/drive-civitas-studio/references/workflows.md#windows-powershell-51) cover Chinese text and image decoding.

### Tools (67)

| Group | Tools |
| --- | --- |
| Read | `find` `measure` `get_scene` `get_entity` `list_ui_controls` `list_models` `get_selection` |
| View & vision | `select_entity` `select_entities` `set_camera` `focus_selection` `set_transform_mode` `focus_all` `get_screenshot` `capture_views` |
| Build | `build_villa` `build_room` `add_wall` `add_opening` `add_slab` `cut_floor_opening` `furnish_room` `place_model` `draw_path` `add_pond` `add_roof` `add_vegetation` |
| Edit | `transform_selection` `clipboard` `edit_dimension` `modify_selected` `update_entity` `duplicate_selected` `delete_selected` `delete_entities` `clear_level` `undo` `redo` |
| Levels & plan | `plan_room` `fill_floor` `align_stair_stack` `add_level` `set_active_level` `update_level` `duplicate_level` `delete_level` `complete_rooms` `set_plan_options` |
| Buildings | `list_building_templates` `place_building` `place_skyline` `generate_city` `furnish_building` `landscape_building` `enter_building` `exit_building` `set_building_mode` |
| Batch | `apply_actions` (atomic edits, preflight and references to newly created IDs) |
| Files & project | `save_project` `open_project` `new_project` `set_project_name` `import_model` `export_scene` |
| Settings | `set_settings` `set_quality` `set_visual_style` |

### Automating an editing session

Use `get_scene` to inspect the active project, level and revision. For a live viewport screenshot, `measure` maps normalized coordinates to a picked ID and a world point. Use `find` for world-space bounds, then `select_entities` by explicit IDs, a query or viewport rectangle. `transform_selection` rotates and translates the group. `clipboard` copies or cuts the selection and pastes on the active floor. A selected opening brings its host wall and siblings along for copy, cut and group transforms. Deleting an opening alone leaves its wall intact.

For complex edits, [preview and commit a plan](.agents/skills/drive-civitas-studio/references/workflows.md#preview-and-commit-a-plan). The batch accepts 1–24 actions and up to 600 new top-level entities. Use `as` and `{"$ref":"name"}` to connect steps. The editor publishes a successful batch once and records document edits as one undo step. A failed batch leaves the document, history, selection and clipboard intact. Use standalone calls for import, export, file changes, building entry/exit, rendering and viewport picking. Import a model once, then use its returned ID in batch `place_model` actions.

Check the REST result's `ok` field even on HTTP 200. MCP clients can check `result.isError` and read `result.structuredContent`. Editor results include `scene` and may include `summary`, `data` or `error`. Action plans report `created`, `focusIds` and `warnings` at the top level. Malformed requests can fail before reaching the editor and have no scene. `get_scene` also returns the live camera, settings and undo/redo labels; `get_entity` returns all editable fields plus bounds.

`set_camera` and the `view` argument of `get_screenshot` accept `parallel` for orthographic projection. `set_settings` accepts `visualStyle` (including `architectural` and `hiddenLine`), `lineWeight` (0.7, 1 or 1.65), `lengthUnit` (`mm` or `m`), `gridStepMm`, `showDimensions`, `joinWallEnds`, `planSite` and `sectionHeight` (positive metres above the active level, or null to clear). `update_entity` respects the joined endpoint setting for wall edits and uses the same geometry checks as the Inspector. It accepts kind-aware fields for every entity type (wall endpoints/height/thickness/color, opening style/offset/sill/openAngle/hinge, object x/z/offsetY/rot/scale/scaleX/scaleY/scaleZ, slab/roof dimensions and finish, path control points/lanes/railings, building x/z/rot). Slabs support real world-space holes; `add_slab` can cut them directly and `cut_floor_opening` cuts the slab above a stair/escalator (or every level above an elevator) using the object's exact footprint when given `objectId`. The Inspector's stairwell buttons and slab hole editor use the same exact-footprint logic. `add_wall` accepts an optional stable `id` so a single `apply_actions` plan can draw walls and then cut doors/windows into them atomically.

For a hedge, call `draw_path` with `{"pathType":"fence","style":"hedge","points":[[0,0],[8,0]]}` on free ground. Read back `data.entity.style` with `get_entity`. Omitting points enables automatic placement. Explicit paths require 2–24 valid coordinate pairs and closed paths require at least three. An invalid action or more than 24 actions rejects the whole batch.

### Seeing the scene

| Tool | What it does |
| --- | --- |
| `get_screenshot` | A viewport JPEG/PNG with an optional temporary `visualStyle`, or a Blender PNG with `renderer:"cycles"`. Choose an `interiorId` from `get_scene.data.interiorViews`, `eye` with `target`, an orbit `view`, or the current camera. `clean=true` hides the grid, selection and gizmos. |
| `capture_views` | Multi-angle capture: `views: ["overview","top","north","east","south","west",corners]`, `ring: 8` for an 8-direction orbit, optional `id`/`x,y,z` target, `distance`, `elevation`, `maxSize`. Each image carries a label plus camera eye/target. |
| `set_camera` | Move the live camera (`target/distance/azimuth/polar`, `eye`, `top=true`, `focusId`). |

Images are returned as **native MCP image content blocks** (`type: "image"`), followed by a text/structured copy of the result with the base64 removed and the decoded byte count. REST callers decode `data.images[i].data` as base64 and use `data.images[i].mime` for the file type.

```bash
# Look at a building from eight angles, then read back the geometry
curl -X POST http://127.0.0.1:8971/api/tools/capture_views -H "Content-Type: application/json" \
  -d '{"ring":8,"elevation":32,"maxSize":900}'
```

The built-in Copilot uses the same capture pipeline: in AI settings choose **场景视觉 → 当前视角 / 多角度** to attach screenshots to each model request; after execution it appends a result snapshot to the chat. Text-only models fall back automatically to a text-only retry.

### Bundled agent skill (for AI assistants)

This repository ships a complete skill for agents that should operate the app:

```text
.agents/skills/drive-civitas-studio/
├── SKILL.md                 # trigger words, golden workflow, critical rules
├── references/api.md        # all 67 tools, result shape, limits
├── references/workflows.md  # recipes: custom house, city, interior, visual QA, import, troubleshooting
└── scripts/civitas.mjs      # status/scene/find/call/batch/views/shot CLI, saves screenshots
```

- **Project-level** — the skill lives in the generic `.agents/skills/` directory. Agents that support the Agent Skills convention can load it directly; otherwise point them at `SKILL.md` or install the user-level copy.
- **Install for all projects** — `npm run skill:install` updates the four bundled files in `~/.agents/skills/drive-civitas-studio` and keeps other files such as screenshots (optional `--target <dir>`, `--dry-run`).
- **Other runtimes** — read `SKILL.md` directly and use `scripts/civitas.mjs` or the raw REST/MCP endpoints; no installation required.
- **AI receiving this repo** — read `AGENTS.md` for the complete handoff: start the desktop app, wait for MCP, install the skill, and verify with `node .agents/skills/drive-civitas-studio/scripts/civitas.mjs tools` (must print 67 tools).

### Safety model

- **Local clients** — the listener binds `127.0.0.1` and accepts the loopback IP or localhost with the active port as Host. Browser requests that supply an Origin must match that HTTP origin.
- **Optional bearer token** — send `Authorization: Bearer <token>` or `X-Mcp-Token`. An empty token allows local clients without authentication. Configure a token for shared machines.
- **Whitelisted actions, never code** — the server accepts only the validated tool/action schemas above. There is no endpoint that evaluates scripts.
- **Destructive calls need an explicit opt-in** — obtain user confirmation and save before replacing a project. Direct calls to `clear_level`, `new_project` and `open_project` require `confirm:true`. A batch containing `clear_level` requires `allowDestructive:true` on the plan. The API executes authorized calls without an additional UI prompt.
- **Your LLM key stays local** — the AI provider key lives in local app storage only, is never written into `.civitas` or exported scene files, and desktop inference goes through the Rust proxy.
- If the configured port is busy, startup tries the next ports (up to 24) and the panel shows the port actually in use. Requests time out after 120 s, with 1800 s allowed for Cycles renders.

### Windows UI automation

Every interactive control receives a unique HTML `id`, which WebView2 exposes to Windows UI Automation as its **AutomationId**. Key controls use stable ids (`topbar-save`, `topbar-undo`, `tool-citygen`, `tool-building`, `city-generate`, `city-preset-*`, `building-template-*`, `catalog-model-*`, `level-*`, `mcp-*`, `ai-*`, `status-*`, `session-*`); the rest are generated from panel scope + section + label + role with automatic de-duplication. The 3D canvas is exposed as `civitas-viewport` (role `application`).

Call the `list_ui_controls` MCP tool (or inspect the UIA tree) to get every control's automation id, name, role, disabled state and screen rect. The desktop window starts **maximized**; WebView2 is launched with `--force-renderer-accessibility` so the full DOM tree is visible to UIA clients.

```bash
curl -X POST http://127.0.0.1:8971/api/tools/list_ui_controls   -H "Content-Type: application/json" -d '{"limit":1000}'
```

The API is desktop-only: in `npm run dev` (browser) the panel reports that the MCP server runs only in the desktop build.

## Controls

| Input | Action |
| --- | --- |
| Ribbon → 街区 | Generate a district in one undo step |
| Ribbon → 房间 | Enter plan view and draw a room |
| Ribbon → 测量 | Pick two points to measure a distance |
| Blue plan dimension | Edit wall length, opening width or offset |
| 1 / 2 | Move / rotate selected component |
| F | Frame the selection |
| Left click | Select / place / add path or wall point |
| Middle drag / Alt + left drag | Pan camera |
| Alt + right drag | Orbit the 3D camera |
| WASD + wheel | Pan / zoom camera |
| R | Rotate placement preview (furniture, building, path snapping) or selected object |
| Shift | Temporarily disable snapping |
| Digits then Enter | Place a wall at the specified length |
| Enter without digits / right click | Finish wall or path |
| Esc | Cancel current operation / return to Select |
| Delete | Delete selected component |
| Ctrl+Z / Ctrl+Shift+Z | Undo / redo |
| Ctrl+C / Ctrl+X / Ctrl+V | Copy / cut / paste the selection, including hosted doors and windows |
| Ctrl+A | Select all components on the active level |
| Ctrl+D | Duplicate selected components while retaining the clipboard |
| Ctrl+S / Ctrl+O | Save / open project |
| Ctrl+K | Open the AI Copilot |
| F | Focus selection |

On macOS, use Cmd for these editing shortcuts. Text fields retain their native copy, paste and selection behavior. The scene clipboard lasts for the current app session. Each paste creates an independent copy on the active floor, offset by another 0.7 m along X and Z, and can be undone in one step. Alt-left and middle-button dragging pan along the current camera's screen axes, including vertical movement in perspective views.

### Irregular floors and balconies

In the slab panel, **按本层房间生成楼板** merges closed room outlines, including concave and diagonal plans, and fills uncovered areas while preserving existing slabs. Adjacent rooms share a polygon floor and disconnected areas receive separate slabs. The room completion action and inherited upper floors use the same polygon geometry. Outlines retain their shape through rotation, dimension edits, project saving and floor copies. Manual and automatic stair openings must fit inside the actual contour.

New villa and townhouse templates include projecting upper-floor balconies with sliding doors, deck slabs and three-sided railings. Exterior models remain visible in the city shell, and structural railings follow floor copies. Saved buildings keep their existing geometry. The catalog also provides a square dining table, balcony platform, railing, compact table and chair, landscape wall art and a stylized family portrait. Wall art snaps to walls and starts at a suitable mounting height, adjustable in the Inspector.

Object placement uses the rendered part triangles and loaded imported meshes for collision checks. Concave corners, gaps between parts and open cavities remain available. Face contact is permitted, while penetration and full containment count as overlap. Missing imported geometry contributes no invisible collision proxy.

## Project layout

- `src/editor` — engine, interaction, snapping/validation, parametric builders, multi-angle capture (`capture.ts`), shared wall/opening/slab factory (`entityOps.ts`), 2D plan-to-3D generation (`plan.ts`), whole-building templates and inside/outside sessions (`buildings.ts`), automatic room furnishing (`furnish.ts`), generated gardens (`landscape.ts`), one-click districts (`citygen.ts`), project I/O.
- `src/models/catalog` — one module per component model, auto-registered through `src/models/registry.ts`.
- `src/ai` — AI planner, action validation/execution, scene-building helpers, provider client and chat store.
- `src/mcp` — tool schemas and dispatcher, the Tauri event bridge, and the MCP connection settings store.
- `src/ui` — React panels, catalog, inspector, status bar and overlays.
- `src-tauri` — Tauri 2 shell, native file dialogs, file read/write commands, the AI provider proxy, and the axum MCP/HTTP server (`src/mcp.rs`).
- `.agents/skills/drive-civitas-studio` — agent skill in the generic Agent Skills layout: `SKILL.md`, 67-tool API reference, workflow recipes and the `civitas.mjs` CLI.
- `scripts/install-skill.mjs` — copies the bundled skill to `~/.agents/skills` (`npm run skill:install`).
- `AGENTS.md` — handoff instructions for AI agents receiving this repository (run the app, connect MCP, import the skill, verify 67 tools).
