---
name: drive-civitas-studio
description: >-
  Operate Civitas Studio (城市建造工坊) through the running desktop app’s local MCP or REST API.
  Use for Civitas modeling, floor plans, precise edits, interior cameras, multi-angle inspection,
  drawing styles, live relational snapping, fused road junctions, performance diagnostics,
  and real Blender Cycles PNG or transparent rendering. Supports 建模、平面图、剖切、多角度截图、
  建筑线稿、长度比例吸附、道路交汇、实时抗锯齿、日照方向、室内渲染 and visual QA.
---

# Drive Civitas Studio

Operate the live Civitas Studio desktop app via its localhost MCP/REST API. The API dispatches into the running webview, so edits affect the open project. Inspect it before editing. Temporary captures and Cycles renders restore the camera without committing a project change.

All commands below use paths relative to this skill directory (the folder containing this `SKILL.md`). `cd` there before running them; if the session cwd is elsewhere, resolve the skill folder first.

## Preflight

1. Confirm the desktop app is running (MCP is desktop-only; browser `npm run dev` has no API).
2. Check the service and discover its port:

```bash
node scripts/civitas.mjs status
```

The CLI auto-scans ports 8971-8994. If it reports `Cannot reach`, start `Civitas Studio.exe` (or `npm run tauri:dev`) and start MCP from the plug icon panel.
If a bearer token is configured, use `CIVITAS_TOKEN` privately. Never print or transmit it elsewhere. With multiple instances, pin `CIVITAS_URL=http://127.0.0.1:PORT` to the intended app before making changes. Run `node scripts/civitas.mjs tools` for the tool list. Current builds expose 67 tools. Check `tools apply_actions` for `dryRun` before previewing, and `cameras` for extended screenshot support.

### Windows PowerShell 5.1

Use UTF-8 stdin for JSON examples in this skill. PowerShell can strip the quotes from JSON passed as a native command argument.

```powershell
[Console]::OutputEncoding = $OutputEncoding = New-Object System.Text.UTF8Encoding($false)
node scripts/civitas.mjs tools get_scene
'{"includeEntities":true,"kind":"opening"}' | node scripts/civitas.mjs call get_scene -
'{"eye":[2,1.7,1],"target":[6,1.5,4]}' | node scripts/civitas.mjs shot - --clean --out shots
```

Use `-` for stdin with `call`, `batch`, `shot`, `styles` and `render`. File inputs use `"@request.json"` or `batch request.json`. See [direct PowerShell REST calls](references/workflows.md#windows-powershell-51) for Chinese paths and decoding images.

## Golden workflow

1. **Read first** — use `get_scene`, `list_models` and `get_entity`. The CLI shortcut `find --kind wall` calls `get_scene` with `{"includeEntities":true,"kind":"wall"}`. For plan distances use `find --near 0,0 --radius 5` or call the MCP/REST `find` tool. For viewport picks call `measure` with `{"from":[0.5,0.5]}`. Never guess ids. Use `tools <name>` to see the live schema.
2. **Choose the highest-level tool** — `build_villa`, `build_room`, `generate_city`, `place_building`, `furnish_building`, `landscape_building` before hand-drawing geometry.
3. **Batch custom work** — put walls/openings/slabs in one `apply_actions` call for a single undo step.
4. **See the result** — `capture_views` (ring or named views) or `get_screenshot` with `eye`/`target`.
5. **Inspect the images**, then fix with `update_entity`/`delete_entities` and re-capture.
6. **Verify** — read `scene.counts` / `get_entity` and report concrete numbers.

```bash
node scripts/civitas.mjs scene --brief
node scripts/civitas.mjs find --kind building
node scripts/civitas.mjs call build_room '{"roomType":"bedroom","width":6,"depth":5,"furnish":true}'
node scripts/civitas.mjs views --ring 6 --max 900 --out shots/bedroom
```

## Vision loop (the main advantage)

- `capture_views` supports:
  - named views: `overview`, `top`, `north`, `east`, `south`, `west`, diagonals, `current`
  - `ring: N` evenly spaced orbit angles with `elevation`
  - target by entity `id` or point `x/y/z`
  - `distance`, `maxSize`, `clean` (hides selection/gizmos)
- `get_screenshot` supports explicit `eye` + `target` + `fov` for arbitrary placements, including eye-level interior shots.
- Images arrive as MCP `image` content blocks; REST returns base64 in `data.images[i].data` and the file type in `data.images[i].mime`. Never print base64 — save files:

```bash
node scripts/civitas.mjs views --id building_xxx --ring 8 --max 900 --out shots/building
node scripts/civitas.mjs shot '{"eye":[2,1.7,1],"target":[6,1.5,4],"fov":60,"clean":true}'
```

Inspect saved images at the same angles before and after each material change. Record actual paths and sizes.

## Drawings and Cycles

Use the desktop app’s `get_screenshot` for both. Start with `scene` to check the current view, selection, settings and dirty state. For a fixed pose, pass a JSON file with an `eye` and `target`, or choose an entity ID from `cameras`. Keep the camera still during a style series. Avoid switching the live camera or permanently changing the project style for exports.

```bash
node scripts/civitas.mjs cameras
node scripts/civitas.mjs styles --styles architectural,graphite,hiddenLine,studio --max 1440 --out shots/drawings
node scripts/civitas.mjs shot --style blueprint --clean --png --max 1440 --out shots/drawings
node scripts/civitas.mjs render --light day --azimuth 156 --elevation 40 --samples 16 --max 960 --out shots/proof
node scripts/civitas.mjs render --light sunset --transparent --samples 128 --max 2560 --out shots/final
```

- For an interior, pass `--interior ID` to `shot`, `styles` or `render`. Choose an actual active-level entity, not a catalog model ID. See [worked examples](references/workflows.md#repeatable-drawings-and-cycles).
- `styles` defaults to nine clean viewport PNGs. The UI remains monochrome. For a flat plan use `shot --clean --png` in the plan workspace.
- Cycles uses original materials, the visible model, the viewport aspect ratio and a local Blender executable. It requires an uncut 3D view. Check `scene.settings.planMode` and `sectionHeight` before rendering. If a requested change to the live view is temporary, record and restore the prior settings and camera.
- Inspect a low-sample proof first. Check the returned renderer, pixel dimensions, framing, shadows, glazing and alpha. Use `--cpu` if required. Render one job at a time. Report missing Blender or a failed job explicitly. Never label a viewport screenshot as a Cycles render.

## Custom shell in one atomic plan

Give walls stable ids so openings can reference them inside the same `apply_actions` plan:

```json
{
  "actions": [
    { "type": "add_wall", "id": "w_n", "a": [-4,-3], "b": [4,-3] },
    { "type": "add_wall", "id": "w_s", "a": [4,3], "b": [-4,3] },
    { "type": "add_wall", "id": "w_e", "a": [4,-3], "b": [4,3] },
    { "type": "add_wall", "id": "w_w", "a": [-4,3], "b": [-4,-3] },
    { "type": "add_opening", "wallId": "w_s", "openingType": "door", "style": "single", "offset": 4 },
    { "type": "add_opening", "wallId": "w_n", "openingType": "window", "style": "wide", "offset": 4 },
    { "type": "add_slab", "x": 0, "z": 0, "width": 8, "depth": 6 }
  ]
}
```

```bash
node scripts/civitas.mjs batch room.json
node scripts/civitas.mjs call set_plan_options '{"autoRoof":true,"autoSlab":false,"autoDoor":false,"autoWindow":false}'
node scripts/civitas.mjs call complete_rooms '{}'
```

Plans accept 1–24 actions and up to 600 created entities. Unsupported actions reject the full plan. A geometry failure rolls back the edits. For `clear_level` inside a batch, set `allowDestructive:true` on the plan after confirmation. The standalone tool requires `confirm:true`.

### Editing without pointer gestures

- Inspect positions with `find`. Use `select_entities` with `ids`, a `query` matching one page of `find`, or a live `viewport` rectangle. Verify `scene.selectedIds` before cutting, transforming or deleting.
- Use `transform_selection` for rigid movement, `edit_dimension` for exact lengths, and `clipboard` for copy, cut and paste. A copied or cut opening includes the whole wall and its other openings. Paste uses the current level.
- Draw adjacent rooms with `plan_room` and use `fill_floor` to cover enclosed rooms or inherit the floor below. For a recurring flight, preview `align_stair_stack` with `anchorId` before setting `apply:true`.
- Follow [the preview workflow](references/workflows.md#preview-and-commit-a-plan) for changes spanning multiple tools. Use explicit IDs or resolve earlier creations with `as` and `{"$ref":"name"}`. Import custom assets outside the plan, then batch `place_model` using the returned model ID.
- Re-read geometry, use `get_scene` with `includeCirculation:true` for stair checks, and inspect screenshots after editing. A preview does not reserve IDs or freeze selection, camera or placement defaults.

## Stairs and floor openings

New building templates generate complete 3.2 m double-flight stairs and real openings. Catalog placement is independent. Place a stair, then call `cut_floor_opening` for the slab above. Elevator shafts can use `allAbove:true`.

For ordinary floors, the top-bar **+** and left-panel **新增楼层** inherit the top level’s non-deck slab positions, rotations, sizes, thicknesses and materials. If there is no slab, a closed orthogonal wall loop provides its footprint. Height follows the dominant wall height. Use **沿下层铺板** to fill a blank level without replacing existing boards, **新增空白层** to make an intentionally empty level, or the level-row copy button to also copy walls, doors and windows. Matching roofs move above the new floor and can be revealed with the roof toggle.

Compatible catalog stairs link to the first slab above when their rise matches the adjacent storey and the full clear opening fits inside a single slab. The automatic opening updates when a stair is placed or edited, when a slab or level elevation changes, and through undo and redo. A pending status explains cases with no upper slab, a mismatched rise or a cross-panel opening. Manual holes remain independent. Set `autoOpening:false` on `update_entity` to disable a stair link. The Inspector provides **自动在上层开洞**, **踏步对齐上层** and **检查实际通行**.

Choose by actual tread rise, available plan area and clear width. `height` includes rails and cannot determine floor connectivity. `list_models` returns `stairs.rise`, `risers`, `going`, `clearWidth` and the local opening rectangle.

| Model | Actual rise | Going | Footprint |
| --- | --- | --- | --- |
| `stair-u-storey` | 3.2 m, 20 risers | 280 mm | 2.6 × 4.2 m |
| `stair-u-public` | 4.6 m, 28 risers | 280 mm | 3.0 × 5.4 m |
| `stair-u-full` | 4.6 m, 28 risers | 220 mm, compact and steep | 2.6 × 4.2 m |
| `stair-u` | 2.88 m | 300 mm | 2.6 × 4.0 m |
| `stair-open-double` | 2.24 m, two exits | 280 mm | 4.24 × 4.0 m |
| `escalator` | 4.0 m, 23 steps | 346 mm horizontal pitch | 1.2 × 8.8 m overall, about 1.2 × 5.15 m upper opening |
| `fire-escape` | 2.72 m, 16 risers | 280 mm | 2.28 × 4.6 m |

```bash
node scripts/civitas.mjs call place_model '{"modelId":"stair-u-storey","x":0,"z":0}'
node scripts/civitas.mjs find --kind object --model stair-u-storey
node scripts/civitas.mjs call cut_floor_opening '{"objectId":"obj_stair_id"}'
node scripts/civitas.mjs scene --circulation
```

The object-based opening uses the model's clear opening metadata, preserving the slab rim below guard posts. Manual dimensions and hole rotation remain supported, and a hole must fit within one slab. Avoid using an old footprint value as the opening for a different stair. The Inspector provides opening controls, **踏步对齐上层** and **检查实际通行**. Height alignment is undoable and may change tread proportions, so recheck afterwards.

For a repeated stairwell across several levels, select a linked stair in either plan or 3D and use **跨楼层楼梯对齐** in the Inspector. The preview lists each adjacent floor pair, keeps the template's X/Z position, rotation and horizontal size, adjusts vertical scale to each storey's clear rise, and checks the matching upper slab opening. **对齐并补齐可用楼层** performs additions and alignment as one undoable operation. A missing or conflicting slab, a collision, multiple stairs on one level, or a different stair model is shown as skipped. Resolve the listed issue and run the operation again. Same-model stairs already on a floor are aligned to the selected template, so review the preview before applying.

For direct placement or repositioning in the 2D plan, choose the same stair model on the floor immediately above its existing instance. The lower stair is shown as a dashed reference before the snap activates. Move the cursor over its footprint, or within the snap tolerance beyond its edge, to inherit its X/Z position, rotation and horizontal scale. Vertical scale is calculated from the active floor to the next floor above, so unequal storey heights are respected. The plan shows an ascent arrow for each stair, and the preview arrow matches the lower stair unless you rotate it. Press **R** to rotate in 15° steps. Shift temporarily disables snapping. Normal placement checks and automatic upper-slab openings still apply. For a U-shaped stair, matching the same footprint does not prove that its upper entry meets the lower flight's exit. Use **检查实际通行** after placing a repeated flight and resolve any clearance or connection warning before treating the stairwell as walkable.

For a 4.6 m escalator storey, scale the nominal 4.0 m rise vertically to `1.15`, then cut the opening from the final placed object. Keep its lateral and depth scales at `1` unless the opening and neighbouring clearances are recalculated. Steps are a static geometric representation, not animated machinery.

`get_scene` with `includeCirculation:true` performs a read-only geometry audit, including building interiors. It checks actual rise, tread-centre support, interpolated routes, both exits of split stairs, landing support, wall openings, nearby models, roofs and a 2 m headroom target. Results include `connected`, issues, warnings and sample failure positions. A null minimum headroom means no overhead surface was found within the upward probe. The audit is opt-in and outside the render loop. Geometric sampling does not certify building regulations, structural safety or every point in the free volume. The camera has orbit navigation and does not simulate a walking character.

Old projects retain their stored placement, scales, walls and holes. Rebuilt catalog geometry is used on load. Review old holes and run the audit before calling a saved building traversable. Legacy installations can be outside their slabs or blocked by façades even when their model is valid in isolation. The compact `stair-u-full` has a narrow 220 mm going, and `fire-escape` has 825 mm modeled clear width. Both trigger review warnings. Narrow spiral stairs retain size limits and warnings. Never silently resize an existing building or replace an open project to repair it.

## Coordinates and units

- Metres; X/Z ground plane, +Y up.
- `rot` is radians; `rotDeg` is degrees (accepted by `update_entity`, `add_slab`; `place_model` uses `rot` only).
- Directions are camera positions around a target: north = -Z, east = +X, south = +Z, west = -X.
- Walls: `a`/`b` are endpoints; openings use `offset` from point A.

## Critical rules

- Read ids from `get_scene`, `get_entity` or the CLI command `find`.
- `add_opening` cannot reference a wall created earlier unless that `add_wall` had an explicit `id`.
- `enter_building` switches the document to interior levels. Call `exit_building` before city/building-wide operations; `generate_city`/`place_building` fail inside a session.
- `update_entity` validates geometry. If it errors, adjust coordinates instead of forcing via multiple edits.
- Catalog stairs/escalators require an opening. Match actual tread rise to the storey, then cut the defined clear opening and run the circulation audit.
- Destructive: `clear_level`, `new_project`, `open_project` require explicit confirmation; save before replacing the project.
- File tools need absolute paths and the desktop app; imported models are embedded into the project file.
- Ordinary calls time out after 120 s. Cycles calls have 1800 s. Split large batches.

## Failure playbook

| Error | Action |
| --- | --- |
| `Cannot reach` | Start desktop app + MCP; check `status` for the actual port. |
| 401 | Set `CIVITAS_TOKEN` from the MCP panel. |
| `未找到 wallId` | Same-plan wall lacked an explicit `id`. |
| `请先退出建筑内部编辑` | `exit_building`, retry. |
| `附近没有足够的空地` | Move camera, pass `centerX/centerZ`, or free space. |
| `未知 modelId` | Use `list_models` ids or the `custom_...` id returned by `import_model`. |

## Resources

- `scripts/civitas.mjs` — zero-dependency CLI: `status`, `scene`, `find`, `tools`, `call`, `batch`, `views`, `cameras`, `shot`, `styles`, `render`, `undo`, `redo`, `focus-all`. Saves screenshots and never prints base64.
- `references/api.md` — all 67 tools, parameters, result shape, constants and limits.
- `references/workflows.md` — full recipes: custom house, villa/interior, city generation, visual QA, import, save/open, editing, relational snapping, road junction QA, direct MCP calls, troubleshooting.

## Precision and realtime viewport

During interactive edits, keep snapping enabled and use Shift for an intentional free placement. Placement combines grid, endpoints, midpoints, same-axis alignment, parallel/perpendicular directions, 45° directions, and equal or fractional lengths from nearby walls and roads. Component placement and transforms also use the visible corners, edge midpoints and rotated footprint bounds of walls, openings, slabs, roofs, buildings, paths and furniture. Common fractions include 1/2, 1/3, 2/3, 1/4 and 3/4, and the cursor hint reports the active relation. A near-vertical wall draft keeps its perpendicular direction even when no reference has the same length.

In the desktop viewport, hold **Ctrl** on Windows or **Cmd** on macOS and left-click to add or toggle components in the selection. The Inspector keeps the last clicked item as the primary selection while the plan and 3D view outline every selected item. Drag the shared transform gizmo to move or rotate the group as one rigid set. Hosted doors and windows follow their selected wall, worktop appliances follow their selected counter, slab holes retain their local geometry, and wall joint propagation still applies. Delete, duplicate, undo and redo operate on the whole selection. Press **1** for translation and **2** for group rotation. The Inspector reports the selected count and identifies the primary item used by property fields.

In **both 2D plan and 3D views**, drag the left mouse button across the viewport to box-select visible components. Drag left-to-right to select only components fully enclosed by the box. Drag right-to-left to select every component whose visible projected bounds cross the box. Hold **Ctrl** on Windows or **Cmd** on macOS while dragging to add the box results to the current selection. A short click keeps ordinary click selection, and Ctrl/Cmd-click still toggles one component.

Roads on one level form a network. Junctions trim the approach meshes and join them with one triangulated carriageway, rounded kerbs and continuous sidewalks. Crossings and incoming stop lines follow actual junction mouths. Endpoints snap to the sampled centreline, including curved roads. Placement previews and endpoint drags rebuild affected neighbours, with full street furniture restored on release. Test four-way, T, angled and unequal-width junctions, removal, undo and cancelled drags.

During motion, architectural and graphite views keep FXAA and MSAA active. Adaptive quality reduces distant building geometry, shadow refresh frequency and linework detail before it reduces anti-aliasing. Cached building silhouette proxies are used only for distant unselected buildings while moving. Captures, selected buildings and idle refinement restore full geometry.

For performance QA, inspect `get_scene` → `data.render` for the actual GPU renderer, FPS, draw calls, triangles, pixel ratio and MSAA samples. The Windows desktop requests the high-performance GPU at WebView2 startup. Confirm the returned GPU name. Distant repeated shells use instanced geometry during motion. Repeated opaque catalog components use complete-geometry GPU instances in uncut 3D views. Transparent parts retain individual sorting, and selected objects and captures use the original meshes. All nine viewport styles run MSAA and FXAA with bounded sharpening. Record viewport dimensions and scene composition with benchmarks.

For deeper API semantics read `references/api.md`; for step-by-step modeling sessions read `references/workflows.md`.
