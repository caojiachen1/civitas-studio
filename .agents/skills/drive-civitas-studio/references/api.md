# Civitas Studio API reference (67 tools)

All calls are REST: `POST http://127.0.0.1:8971/api/tools/<name>` with a JSON object body.
MCP clients use `POST /mcp` JSON-RPC (`tools/list`, `tools/call`).

Send a UTF-8 JSON object, using `{}` for a tool without arguments. Use `node scripts/civitas.mjs tools <name>` to inspect a tool's current input schema. The editor checks required fields, types, enum values, declared ranges and array sizes before dispatch. Malformed HTTP bodies may return 4xx without a scene. Check `ok` even on HTTP 200. In MCP check `result.isError` and read `result.structuredContent` or the JSON-RPC error.

Typical editor result, with optional `summary`, `data` and `error` fields. Plan-based tools such as `build_villa` and `apply_actions` return `created`, `focusIds` and `warnings` at the top level. Counts omit kinds with no entities.

```jsonc
{
  "ok": true,
  "summary": "human-readable Chinese summary",
  "data": { /* tool-specific payload */ },
  "scene": {
    "projectName": "...",
    "counts": { "wall": 0, "opening": 0, "object": 0, "path": 0, "slab": 0, "roof": 0, "building": 0 },
    "activeLevelId": "level-0",
    "levels": [{ "id": "level-0", "name": "一层", "elevation": 0 }],
    "selectedId": null,
    "selectedIds": [],
    "tool": "select",
    "dirty": false,
    "settings": { "gridSnap": true, "angleSnap": true, "showGrid": true, "showRoofs": true,
                  "isolateLevel": false, "planMode": false, "shadows": true,
                  "quality": "auto", "visualStyle": "mono" },
    "buildingSession": null,
    "history": { "canUndo": true, "canRedo": false, "undo": ["AI · ..."], "redo": [] }
  },
  "error": "only when ok=false"
}
```

Units are metres. Ground plane is X/Z, +Y is up. Object and orbit rotations use radians unless the field ends in `Deg`. Opening angles, roof pitch, field of view and solar angles use degrees.
Coordinate range is roughly -280..280 for props and -400..400 for buildings.

---

## Read

### `get_scene`
`{ includeEntities?: boolean, includeCirculation?: boolean, entityLimit?: 1..1000, entityOffset?: integer >= 0, levelId?, kind?, modelId? }`
Returns scene context (levels, counts, detected rooms, camera target), `perf`, `render`, live `view`, `cameraEye`, selection and optional entity list. `scene.selectedId` is the primary selection and `scene.selectedIds` contains the complete desktop multi-selection. `levelId`/`kind`/`modelId` filter the entity list (openings follow their wall's level).
Read `data.interiorViews[]` for `{id,label,modelId}` camera presets on the active level. Each id is a placed entity. This list is independent of entity filters. `data.entityTotal` counts matches before truncation.
Use `includeEntities:true` and start with `entityOffset:0`. Add the length of `data.entities` to `data.entityOffset` for the next page until you reach `data.entityTotal`. Filters apply before pagination. Keep the document unchanged between requests. The CLI shortcut `find` scans these pages and displays up to `--limit` matches (default 200). For spatial arguments the CLI uses the dedicated `find` endpoint below.

Wall summaries include `a` and `b`. Openings include `type`, `wallId`, the host's `levelId`, `offset` from wall point A and `sill`. Query `get_entity` on the wall for all its openings. Paths include `style` and `points`. Slabs include `holeCount`.

`includeCirculation:true` adds an opt-in `data.circulation` geometry audit for catalog stairs and building interiors. Reports include actual rise and target rise, riser, going, clear width, sampled support, wall and model collision, overhead clearance, issues, warnings and failure positions. A null `minimumHeadroom` means the upward probe found no nearby obstruction. This is sampled geometric QA with a 2 m target, without building-code certification. `render.instancedObjects` and `objectBatches` report complete-geometry catalog batches in the last viewport frame.

### `find`

`{ kind?, modelId?, levelId?, rect?, contained?, near?, nearId?, radius?, limit?, offset? }`

Returns `data.ids`, `entities`, `total`, `offset` and `limit`. Each summary includes plan `bounds:[minX,minZ,maxX,maxZ]` in metres. The default page size is 300, maximum 1000. By default the query spans all levels. Openings inherit the wall's level.

- `rect` uses the same coordinate order as bounds. Touching counts as intersection. Use `contained:true` to require full containment.
- Choose either `near:[x,z]` or `nearId` to sort by increasing minimum gap between bounds, breaking ties in document order. A reference entity excludes itself. Optional `radius` is inclusive, with zero matching touching or overlapping bounds.
- These axis-aligned bounds estimate plan proximity. Paths use control points padded by half the width. Slab voids, height, occlusion and exact mesh contours are ignored. Check placement with an edit preview.

### `measure`

`{ from:[u,v], to?:[u,v] }`

Use live viewport coordinates from 0 to 1, with the origin at top left. Returns `from` and optionally `to`, each with `id` (nullable), world `point:[x,y,z]` and `surface` (`mesh` or `level`). Two picks include signed `delta` and Euclidean `distance` in metres. Plan mode measures on the active floor. In 3D a miss falls back to the floor. Use the current camera and viewport aspect ratio, without a temporary screenshot pose.

### `get_entity`
`{ id }`
Returns the full entity plus `bounds` (world-space center/size). For a wall, includes its `openings`.

### `list_ui_controls`
`{ includeHidden?, query?, limit? }`
Returns Windows UIA automation ids/roles/names/rects for every control. Useful for GUI automation; not required for modeling.

### `list_models`
`{ category?, query?, placement?: "indoor"|"outdoor"|"on-road"|"on-water"|"any" }`
Returns built-in catalog models (id, Chinese name, footprint, height, placement, wallAlign) plus imported custom assets (category `custom`).

### `get_selection`
`{}`
Returns the primary entity in `data.selection`, all `data.ids` and the editor `clipboardCount`.

---

## View and vision

### `select_entity`
`{ id?, modelId?, x?, z?, clear? }`
Select by id, by nearest model id around `x/z`, or clear with `clear:true`. Returns `data.selection`.

### `select_entities`

Supply exactly one selector. Use `ids:[...]` (up to 1000, empty clears), `all:true` (active level excluding hosted openings), `query:{...}` (one page of `find`), or `viewport:[left,top,right,bottom]` (normalized as for `measure`). Viewport selection tests projected bounds of visible entities. Set `crossing:true` to include partial intersections. Viewport selection requires a standalone call.

Optional `mode` is `replace` (default), `add`, `remove` or `toggle`. Check `data.ids` and `scene.selectedId` after each operation. Property edits use the primary selection.

### `set_camera`
`{ target?:[x,y,z], distance?, azimuth?, polar?, parallel?:boolean, eye?:[x,y,z], top?:boolean, focusId?:string }`
Alternatively pass `preset:"isometric"`, `preset:"interior"` with `interiorId` from `get_scene.data.interiorViews`, or `preset:"restore"` to return from an interior view. Moves the live orbit camera. `eye` is converted to orbit coordinates. `top:true` uses an orthographic top view. Use `parallel:true` for orthographic or `false` for perspective. Orbit azimuth and polar are radians. `focusId` frames one entity.

### `focus_selection`
`{}` — frame the visible selection.

### `set_transform_mode`
`{ mode: "translate"|"rotate" }` — gizmo mode for the selected object.

### `focus_all`
`{}` — frame the whole scene.

### `get_screenshot`

Returns `data.renderer` and `data.images[]` with `{label,mime,width,height,data,eye,target}`. For REST, decode `data.images[i].data` as base64 and check `data.images[i].mime`. For MCP, read native `image` blocks from `result.content`. The corresponding metadata in `result.structuredContent.data.images[i]` contains `bytes` in place of the image data. The CLI commands `shot`, `views`, `styles` and `render` save files and report actual sizes.

Choose one temporary pose or omit for the current camera. The editor restores the camera immediately after taking the snapshot.

- `interiorId` from `get_scene.data.interiorViews` in 3D. The preset follows object position, rotation, scale and elevation.
- `eye:[x,y,z]` in metres with optional `target:[x,y,z]` (defaults to current target). Use distinct points.
- `view:{target?,distance?,azimuth?,polar?,parallel?}` for an orbit, in radians. Use `parallel:true,polar:0,azimuth:0` for north-up. Optional top-level `fov` is vertical degrees, 24–90.

Viewport (default `renderer:"viewport"`) accepts `format:"jpeg"|"png"`, `maxSize` (160–2560, default 1280), `clean:true` to hide grid, selection and gizmos, and a temporary 3D `visualStyle` from the nine modes under `set_settings`. Viewport images can be smaller than the requested limit. Capture the current plan without a style override.

Cycles (`renderer:"cycles"`) uses a desktop Blender installation and the original model materials. Omit `visualStyle`. Output is PNG. Requires `planMode:false`, `sectionHeight:null`. The response includes `data.options` and `data.elapsedMs`. One render can run at a time.

| Cycles field | Values |
| --- | --- |
| `lighting` | `day` (default), `interior` (default for a preset interior), `sunset`, `overcast` |
| `maxSize`, `samples` | Integer long edge 160–3840 (1920), sample limit 1–512 (64) |
| `sunAzimuth`, `sunElevation` | Clockwise degrees from north −Z, 0–360, and degrees above horizon 1–90. Defaults 156/40, sunset 240/13 |
| `device`, `exposure` | `auto` (GPU preferred) or `cpu`, −3 to +3 EV (0) |
| `transparent` | Boolean, default false. RGBA hides sky and default ground, retaining modeled site geometry, lighting and reflections |

### `capture_views`
Multi-angle visual inspection.
```jsonc
{
  "id": "optional entity id",
  "x": 0, "y": 1.6, "z": 0,            // optional point target
  "views": ["current","overview","top","north","east","south","west","northeast","southeast","southwest","northwest"],
  "ring": 8,                            // optional evenly spaced orbit views (2..16)
  "elevation": 30,                      // ring elevation degrees
  "distance": 30,                       // default fits the target
  "maxSize": 1024,
  "clean": true,
  "includeCurrent": false
}
```
Returns `data.focus { center, radius, source }` and `data.images[]` (same shape as get_screenshot, each labelled).
If no camera options are given, defaults to `current` + `overview`. The `current` image always reports the live camera pose. The other views frame the specified target.
Directions are camera positions around the target: north = -Z side, east = +X side, south = +Z, west = -X.

---

## Build

### `build_villa`
`{ width?:10..30, depth?:6..18, centerX?, centerZ?, withPool?, withCarport?, withGarden? }`
Complete furnished single-storey villa. Omit coordinates to auto-find free land near the camera.

### `build_room`
`{ roomType?: "living|bedroom|kitchen|dining|bathroom|office|generic", width?:2.4..22, depth?:2.4..22, centerX?, centerZ?, roof?, furnish? }`
One enclosed room with door/window/slab/optional roof and matching furniture.

### `add_wall`
`{ id?, a:[x,z], b:[x,z], height?:0.6..8, thickness?:0.06..0.6, color?, levelId? }`
Draw one validated wall segment. Validate overlaps/water. For multi-wall work prefer `apply_actions` for one undo step. Supply stable `id`s when later `add_opening` actions in the same plan reference these walls.

### `add_opening`
`{ wallId, openingType:"door"|"window", style?, offset?, width?, height?, sill?, openAngle?, hinge? }`
Cut a door/window into an existing wall. `offset` metres from wall point A; default centres it.
Door styles: `single`, `double`, `sliding`, `glass`, `garage`. Hinged leaves use `openAngle` in degrees (−135 to 135). Sliding and garage leaves use its absolute value divided by 135 as travel. The sign selects sliding direction. A garage shutter rises vertically.
Window styles: `standard`, `wide`, `picture`, `slim`, `small`.
Open angle -135..135 (0 closed); hinge `left`/`right`.

### `add_slab`
`{ x, z, width?, depth?, rot?, rotDeg?, thickness?, style?, levelId?, holes?:[{x,z,w,d,rot?}] }`
Rectangular slab/deck. Slab styles: `wood`, `oak`, `concrete`, `tile`, `stone`, `slate`, `deck`.
`holes` are **world-space** rectangular voids cut through the slab (real geometry, not a decal); each hole must fit inside the slab.

### `cut_floor_opening`
`{ objectId?, x?, z?, width?, depth?, rot?, levelId?, fromLevelId?, allAbove? }`
Cut a real rectangular opening in the slab above the active level (or `fromLevelId`), or in every level above when `allAbove:true` (elevator shafts). Prefer `objectId` for a stair/escalator/elevator: it derives the exact model footprint, position, rotation and source level, so the opening hugs the model with no extra gap. Manual `x/z/width/depth` must match the footprint exactly. `levelId` targets one exact level. Returns affected slab and level ids. If a matching opening already covers the requested area, the call can succeed with `holes:0` and no history change. Each hole must fit inside a single slab.

### `furnish_room`
`{ roomType?, centerX?, centerZ? }`
Furnish an existing closed room (selected room or nearest to camera).

### `place_model`
`{ modelId, x?, z?, rot?, scale?, scaleY?, offsetY? }`
Place a catalog or imported custom model. `offsetY` is in metres relative to the level. Supply both coordinates for an elevated object. `scaleY` stretches height only (e.g. stair/elevator models to the storey height) without changing footprint. Omit x/z to let the app find a legal spot (indoor items go to a room, vehicles to roads, boats to water).

### `draw_path`
`{ pathType:"road"|"river"|"bridge"|"footpath"|"fence", points?:[[x,z],...], style?, width?, closed?, sidewalk?, lanes?:2|4, bridgeHeight?, railings?, length?, curve?, centerX?, centerZ? }`
Catmull-Rom curved path. Supply 2–24 finite coordinate pairs, at least three for a closed path. Omit points to auto-generate; a bridge without points crosses the nearest river. A closed river becomes a pond. Use `"style":"hedge"` for a hedge fence. Other fence styles are `wood`, `metal` and `stone`. Footpaths support `stone` and `gravel`, roads support `urban` and `stone`. Bridges use `urban` and rivers use `river`.

### `add_pond`
`{ centerX?, centerZ?, radius?:3..32 }`

### `add_roof`
`{ x?, z?, style?:"gable"|"hip"|"flat"|"shed", finish?:"terracotta"|"slate"|"charcoal"|"copper"|"shingle", pitch? }`
Generates a roof from the closed room at x/z (or near the camera).

### `add_vegetation`
`{ centerX?, centerZ?, radius?:4..45, count?:1..20 }`
Trees/bushes/flower beds, avoiding buildings and roads.

---

## Edit

### `transform_selection`

`{ dx?, dz?, rotateByDeg?, origin?:[x,z] }`. Rotates around the plan bounds centre or supplied origin, then translates in metres. Positive Y rotation moves +X toward −Z. Openings follow their wall, countertop objects move with the counter, and joined walls follow the editor setting. Geometry rejection restores the entire group. The result lists affected `changed` IDs.

### `clipboard`

`{ operation:"copy"|"cut"|"paste", offset?:[dx,dz] }`. Uses the editor's internal clipboard. Copy and cut include each selected opening's wall and all its openings. Paste regenerates IDs and host references on the active level. Omit the offset to use the editor's incremental diagonal shift. Returns `sourceIds`, `selectedIds` and `pastedIds`. New and opened projects reset this clipboard.

### `edit_dimension`

`{ id, field, metres, fixed? }`. A positive length edits wall `length` (keep endpoint `a` by default or specify `b`), opening `startGap`, `width` or `endGap`, or slab/object `sizeX` or `sizeZ`.

### `modify_selected`
`{ rotateByDeg?, color?, x?, z?, scale?, height?, width?, depth?, pitch?, finish?, openAngle?, hinge? }`
Convenience edits for the selection. For full Inspector-level control use `update_entity`.

### `update_entity`
`{ id, ...fields }` — full kind-aware editing with validation:
- wall: `a`, `b`, `height`, `thickness`, `color`, `levelId`
- opening: `style`, `offset`, `width`, `height`, `sill`, `openAngle`, `hinge`
- object: `x`, `z`, `offsetY`, `rot`/`rotDeg`, `scale`, `scaleX`, `scaleY`, `scaleZ`, `levelId`
- slab: `x`, `z`, `width`/`w`, `depth`/`d`, `rot`/`rotDeg`, `thickness`, `style`, `holes`, `levelId`
- roof: `x`, `z`, `width`/`w`, `depth`/`d`, `rot`/`rotDeg`, `style`, `finish`, `pitch`, `eaveY`, `overhang`, `levelId`
- path: `points`, `width`, `style`, `sidewalk`, `lanes`, `bridgeHeight`, `railings`, `closed`, `levelId`
- building: `x`, `z`, `rot`/`rotDeg`, `name`, `levelId`

### `duplicate_selected`
`{}` — duplicate the selection and select the copy. As in the editor, duplicating an opening copies its host wall with all its openings.

### `delete_selected`
`{}` — delete the selection, undoable.

### `delete_entities`
`{ ids: [string] }` — batch delete; deleting a wall also deletes its openings.

### `clear_level`
`{ confirm: true }` — delete every entity on the active level. Destructive.

### `undo`
`{}` reverts the last document edit. Check `scene.history.canUndo` first.

### `redo`
`{}` reapplies a reverted document edit. Check `scene.history.canRedo` first. Either tool returns an error when the corresponding history is empty.

---

## Levels and plan

### `plan_room`

`{ x, z, width, depth }` draws at the specified centre on the active level. Width and depth are 2–200 m. Uses current plan options and reuses existing walls covering full sides. Returns new IDs and `sharedWalls`.

### `fill_floor`

`{ source:"rooms"|"below" }` fills uncovered floor areas from enclosed rooms or the floor below. Check `data.ids` and `data.warning`.

### `align_stair_stack`

`{ anchorId, apply?:boolean }` previews adjacent storey pairs in `data.plan.rows`. Review candidates, actions and skip reasons. With `apply:true` the editor adds or aligns safe flights, synchronizes openings, and returns `data.result` with added/aligned counts and skipped floors.

### `add_level`
`{}` — new storey above the top level, made active.
`{ inheritSlabs?: boolean }` — inherits non-deck slab footprints by default. Set `false` for a blank floor. Compatible stairs link a fitted opening on the first upper slab when the rise matches the floor.

### `set_active_level`
Use `{ index }` with a zero-based level index or `{ levelId }`.

### `update_level`
`{ levelId?|index?, name?, elevation? }` — rename/re-elevate a level.

### `duplicate_level`
`{ levelId?|index?, withFurniture? }`
Copy walls/openings/slabs to a new level above the top (same as Plan → copy to new floor). Returns the new level id and entity count.

### `delete_level`
`{ levelId?|index? }` — only empty levels; fails if it has entities or is the last level.

### `complete_rooms`
`{ levelId? }`
Detect closed wall loops and add missing slabs/doors/windows/top-storey roof according to plan options.

### `set_plan_options`
`{ autoSlab?, autoDoor?, autoWindow?, autoRoof? }`

---

## Buildings and city

### `list_building_templates`
`{}` — villa, townhouse, office, tower with size/floors.

### `place_building`
`{ templateId:"villa"|"townhouse"|"office"|"tower", x?, z?, rot?, floors?:1..24, wallColor?, roofFinish?, windowStyle?:"standard"|"wide"|"picture"|"slim"|"small", furnished?, garden? }`
Places a whole building as one entity. Omit x/z to use the camera target.

### `place_skyline`
`{ count?:3..8, centerX?, centerZ? }` — row of varied towers/buildings.

### `generate_city`
`{ preset?:"lakeside"|"downtown"|"garden"|"riverside", size?:"small"|"medium"|"large", centerX?, centerZ?, furnished?, streetTrees?, streetLights?, vehicles? }`
Whole district in one undo step: road grid, buildings, park/pond/plaza, trees, lamps, cars. Fails inside a building session.

### `furnish_building`
`{ id?, maxFloors? }` — with id: furnish every floor of that building; without: furnish the active level.

### `landscape_building`
`{ id }` — front path, trees, flower beds, lamps, benches, office plaza.

### `enter_building`
`{ id }` — enter a building instance; the editor switches to its interior levels.

### `exit_building`
`{}` — save interior changes and return to the city.

### `set_building_mode`
`{ mode:"shell"|"interior" }`

---

## Batch

### `apply_actions`
`{ actions:[...], dryRun?, ifRevision?, focus?, allowDestructive? }`

Use the fields of the corresponding standalone tool plus `type` and an optional unique `as`. The current allowlist is published in `tools apply_actions` under `actions.items.properties.type.enum`.

- Give a creation step an alias, for example `{"type":"add_wall","a":[0,0],"b":[5,0],"as":"front"}`. A later step can use `"wallId":{"$ref":"front"}`. References default to a newly created level ID if present, otherwise the first new entity. Add zero-based `index` to select a specific new entity. Explicit wall IDs still work.
- Use 1–24 actions and at most 600 new entities in the current document, including later removals. A whole building counts as one entity plus any separate landscaping. Building interiors have their own document. Import assets separately, then use their model IDs with `place_model`. File I/O, entering/exiting buildings, renders, viewport picking and nested batches are excluded.
- `dryRun:true` validates in a private draft and discards it. Preview IDs are provisional. Always check support on older apps before submitting. Use `ifRevision` from `scene.revision` to reject intervening document edits in the same running instance. Selection, clipboard, settings, camera and random choices can change independently. Supply explicit IDs and positions where that matters.
- Document edits commit in one undo step. Selection, clipboard and plan preferences follow the desktop's normal undo semantics. Any rejected step discards the entire draft including selection, clipboard, preferences and history. Inspect `error` for the failing field or step. `undo` and `redo` must stand alone and do not support preview. `clear_level` needs user confirmation and `allowDestructive:true` even in a preview.
- Success includes `created`, surviving `focusIds`, `warnings` and `data.steps` with new `ids`, optional `levelId`, and changed/removed counts. The preview's `created` is a prediction. Set `focus:false` to preserve framing. An explicit `focus_all` runs after commit.

---

## Files and project

### `save_project`
`{ path }` writes `.civitas` JSON to an absolute path on desktop. If `data.current` is false, the scene changed during the write. The saved snapshot remains on disk and the editor keeps its current file path and dirty state.

### `open_project`
`{ path, confirm:true }` — load `.civitas`/JSON, replacing the document. Destructive.

### `new_project`
`{ confirm:true, sample? }` — blank or bundled sample scene. Destructive.

### `set_project_name`
`{ name }`

### `import_model`
`{ path, name?, x?, z?, rot?, scale? }`
Imports GLB/glTF/OBJ/STL from an absolute path, registers a custom asset, optionally places it. Returns `modelId` for later `place_model` calls. Desktop only.

### `export_scene`
`{ format:"glb"|"gltf"|"obj"|"stl", path }` — absolute path export.

---

## Settings

### `set_settings`
`{ gridSnap?, gridStepMm?, lengthUnit?, showDimensions?, joinWallEnds?, angleSnap?, showGrid?, showRoofs?, isolateLevel?, planMode?, planSite?, sectionHeight?, shadows?, quality?, visualStyle?, lineWeight? }`

- `visualStyle` accepts `architectural`, `studio`, `daylight`, `sunset`, `clay`, `graphite`, `hiddenLine`, `blueprint`, `mono`.
- `quality` accepts `auto`, `high`, `balanced`, `low`. `lineWeight` accepts 0.7, 1, 1.65.
- Display `lengthUnit` is `mm` or `m`. Geometry arguments remain in metres. `gridStepMm` accepts 1, 5, 10, 25, 50, 100, 250, 500, 1000. `joinWallEnds` also affects `update_entity`.
- `planMode` locks the plan workspace. `planSite` includes outdoor objects. A positive `sectionHeight` cuts above the active level in metres. Send null to remove the cut.

### `set_quality`
`{ quality }` — shorthand.

### `set_visual_style`
`{ style }` — shorthand.

---

## Practical limits

- MCP HTTP timeout: 120 s per call, 1800 s for Cycles.
- `apply_actions`: 24 actions and 600 new top-level entities per plan.
- `get_scene` returns up to 1000 entities per page (default 300). Use `entityOffset` for subsequent pages.
- Viewport `maxSize` is capped at 2560 (`capture_views` defaults to 1024). Cycles supports 3840, with a 384 MiB scene snapshot limit.
- Imported models are stored inside the project document, so large GLBs inflate `.civitas` files.
- The server binds 127.0.0.1 only. If the port is busy, startup tries 8971..8994; the MCP panel shows the actual port.
