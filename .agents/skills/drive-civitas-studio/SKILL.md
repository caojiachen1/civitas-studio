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
If a bearer token is configured, use `CIVITAS_TOKEN` privately. Never print or transmit it elsewhere. With multiple instances, pin `CIVITAS_URL=http://127.0.0.1:PORT` to the intended app before making changes. Run `node scripts/civitas.mjs tools` for the tool list. Older builds can have the same 58 tools but lack the extended screenshot schema. Check `cameras` first.

## Golden workflow

1. **Read first** — `get_scene`, `find`, `list_models`, `get_entity`. Never guess ids.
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
- Images arrive as MCP `image` content blocks; REST returns base64 in `data.images[]`. Never print base64 — save files:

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

Limits: 24 actions per plan, ~600 created entities, whole plan rolls back on any failure. `clear_level` requires `allowDestructive:true`.

## Stairs and floor openings

Stairs/escalators are models: placing one does **not** automatically cut the slab. Add a real opening with `cut_floor_opening`, or select the model in the Inspector and use **楼层洞口 → 在上一层开洞** (elevators also have **贯穿上方所有楼层**).

Use `stair-u-full` for a real 4.6 m storey: its top landing reaches the next floor. `stair-open-double` and `stair-u` are **half-storey** models (their height includes railings, not the step top); scaling them by model height leaves a missing flight. Stretch a genuinely short elevator/escalator only with `scaleY` when needed:

```bash
node scripts/civitas.mjs call place_model '{"modelId":"stair-u-full","x":52,"z":33}'
node scripts/civitas.mjs call cut_floor_opening '{"objectId":"obj_stair_id"}'
node scripts/civitas.mjs call cut_floor_opening '{"objectId":"obj_lift_id","allAbove":true}'
```

`objectId` derives the exact model footprint (no surrounding gap). Manual `x/z/width/depth` is also supported, but must match the footprint exactly for a tight opening. The hole must fit inside a single slab. Slabs also accept world-space `holes` directly in `add_slab`/`update_entity`, and the Inspector can add/delete/resize them.

## Coordinates and units

- Metres; X/Z ground plane, +Y up.
- `rot` is radians; `rotDeg` is degrees (accepted by `update_entity`, `add_slab`; `place_model` uses `rot` only).
- Directions are camera positions around a target: north = -Z, east = +X, south = +Z, west = -X.
- Walls: `a`/`b` are endpoints; openings use `offset` from point A.

## Critical rules

- Read ids from `get_scene`/`find`/`get_entity`; do not invent them.
- `add_opening` cannot reference a wall created earlier unless that `add_wall` had an explicit `id`.
- `enter_building` switches the document to interior levels. Call `exit_building` before city/building-wide operations; `generate_city`/`place_building` fail inside a session.
- `update_entity` validates geometry. If it errors, adjust coordinates instead of forcing via multiple edits.
- A stair/escalator model alone does not cut the floor: call `cut_floor_opening` or use the Inspector's stairwell buttons; use `scaleY` so the flight reaches the next floor.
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
- `references/api.md` — all 58 tools, parameters, result shape, constants and limits.
- `references/workflows.md` — full recipes: custom house, villa/interior, city generation, visual QA, import, save/open, editing, relational snapping, road junction QA, direct MCP calls, troubleshooting.

## Precision and realtime viewport

During interactive edits, keep snapping enabled and use Shift for an intentional free placement. Placement combines grid, endpoints, midpoints, same-axis alignment, parallel/perpendicular directions, and equal or fractional lengths from nearby walls and roads. Common fractions include 1/2, 1/3, 2/3, 1/4 and 3/4, and the cursor hint reports the active relation.

Roads on one level form a network. Junctions trim the approach meshes and join them with one triangulated carriageway, rounded kerbs and continuous sidewalks. Crossings and incoming stop lines follow actual junction mouths. Endpoints snap to the sampled centreline, including curved roads. Placement previews and endpoint drags rebuild affected neighbours, with full street furniture restored on release. Test four-way, T, angled and unequal-width junctions, removal, undo and cancelled drags.

During motion, architectural and graphite views keep FXAA and MSAA active. Adaptive quality reduces distant building geometry, shadow refresh frequency and linework detail before it reduces anti-aliasing. Cached building silhouette proxies are used only for distant unselected buildings while moving. Captures, selected buildings and idle refinement restore full geometry.

For performance QA, inspect `get_scene.render` for the actual GPU renderer, FPS, draw calls, triangles, pixel ratio and MSAA samples. The Windows desktop requests the high-performance GPU at WebView2 startup. Confirm the returned GPU name. Distant repeated shells use instanced geometry during motion, while selection, captures and idle refinement retain the complete model. All nine viewport styles run MSAA and FXAA with bounded sharpening. Record viewport dimensions and scene composition with benchmarks.

For deeper API semantics read `references/api.md`; for step-by-step modeling sessions read `references/workflows.md`.
