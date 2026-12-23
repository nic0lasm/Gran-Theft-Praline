# Generating the Presqu'île in 3D: LiDAR, Grand Lyon data and procedural façades

*French version: [generation.fr.md](generation.fr.md)*
*Written: 2026-11-09. Step 2 of the [city plan](plan.md). Code: [`tools/city/`](../../tools/city/).*
*Budgets and naming: [art bible](../art/art-bible.md). Everything generated stays out of Git and is regenerated.*

## Result in one paragraph

From open data only, with no key and no editor, the pipeline now rebuilds every
building along the rue de la République (Terreaux → Bellecour, 45 m on each side)
as a greybox that already has its real volume, its real roof, its courtyards,
storeys, bays, entrances, balconies and **real shop signs in the right bays**.
175 BD TOPO buildings become 281 volumes (courtyards split out), 13.2 k façade
modules, 215 signs including 106 brands, 288 k triangles, in 16 s. The roofs
match the 2021+ IGN LiDAR to **0.39 m median** (90 % of 0.5 m cells within
2.2 m). The same module list feeds the engine's façade kit later.

Previews are rendered by the pipeline itself (`render.py`, no engine) into
`assets/geo/processed/presqu-ile/gen/rue-de-la-republique/preview_*.png`.

## Sources added (all tested on 2026-11-09)

| Source | Access | Licence | Used for |
|---|---|---|---|
| IGN **LiDAR HD** MNT / MNS / MNH, 0.5 m | Geoplateforme WMS-Raster `data.geopf.fr/wms-r`, float32 grids, 40 s for 1.4 × 1.4 km | Licence Ouverte Etalab 2.0 | Terrain, ground height of each building, eaves, roof surface, courtyards, check of every roof |
| Grand Lyon **3D ridge lines** (2012) | WFS `download.data.grandlyon.com/wfs/grandlyon`, layer `fpc_fond_plan_communaut.fpclignefaitage` | Licence Ouverte | Ridge and hip lines of the roofs (kept only where the LiDAR still agrees) |
| Grand Lyon **street trees** | `abr_arbres_alignement.abrarbre` | Licence Ouverte | Species, height, trunk height, crown radius (2 153 trees, better than OSM) |
| Grand Lyon **kerbs, traffic islands, surveyed ground points** | `fpcbordchaussee`, `fpcilot`, `fpcpointcotesol` | Licence Ouverte | Pavement edges and ground checks (next step: roads and pavements) |
| Grand Lyon **bins, bike racks, shelters** | `gincorbeille`, `pvostationnementvelo`, `pvomobilierurbain` | Licence Ouverte | Furniture positions *with their model* (e.g. "Arceaux Wilmotte") |
| Grand Lyon **benches, ornamental fountains** | `adrbanc_latest`, `adrfontaineornem_latest` | ODbL (taken from OSM) | Furniture positions; stays out of Git like every OSM-derived table |
| Grand Lyon textured **CityGML model** | per-arrondissement zips, **2012** | Licence Ouverte | Not used: 14 years old; our façades come from the kit, roofs from the LiDAR |

Licences were read on the portal (dataset "Licence" field). Credits to add in
game: "IGN, LiDAR HD", "Métropole de Lyon".

## Pipeline

```
fetch.py     -> raw/<zone>/       + lidar_<mnt|mns|mnh>.f32, lidar.json, grandlyon_<layer>.geojson
build.py     -> processed/<zone>/ (unchanged: buildings, shops, trees, furniture, roads...)
generate.py  -> processed/<zone>/gen/<street>/  buildings_gen.csv, facade_modules.csv, greybox.glb, report.json
terrain.py   -> processed/<zone>/terrain/       heightmap.png (Landscape), terrain.glb (tiles), terrain.json
render.py    -> processed/<zone>/gen/<street>/preview_<view>.png
unreal/import_city.py (editor, headless) -> /Game/Maps/L_City_<Street>
unreal/run_city_import.sh (Mac) -> import_city.py, place_facades.py, then a -game run: shots + frame times
```

Commands (Python 3 + `pip install -r tools/city/requirements.txt`):

```
python3 tools/city/fetch.py --name presqu-ile --bbox 45.7570,4.8250,45.7690,4.8420
python3 tools/city/build.py --name presqu-ile
python3 tools/city/generate.py --name presqu-ile --focus "Rue de la République" --buffer 45
python3 tools/city/terrain.py --name presqu-ile
python3 tools/city/render.py --name presqu-ile --view street:176,-60,1.8,179,150,9
```

`--focus all` generates the whole zone (2 601 buildings).

## How a building is built

1. **Footprint** (BD TOPO), split by the LiDAR: connected areas of at least 6 m²
   that sit at ground level are **open courtyards** (cut out); areas at least
   4 m below the main roof are **covered courtyards** (the shops' roofs over the
   ground floor, very common here) and come back as low flat "podium" parts.
   On the rue de la République: 3 118 m² of covered courtyards found.
2. **Ground height**: lowest LiDAR terrain point along the outline.
3. **Eaves**: low quantile of the LiDAR surface in a 0.4–1.6 m band inside the
   outline, capped so no roof is steeper than about 45° across the short side.
4. **Roof**: ridge lines clipped to the footprint and checked against the LiDAR
   (dropped if they disagree by more than 2.5 m: demolished or rebuilt roofs),
   then a constrained triangulation of outline + ridges: gables and hips come
   out of it. Flat roofs where the LiDAR is flat; otherwise a 3 m LiDAR grid.
5. **Edges**: each wall is a *street* façade (a road within its half-width +
   7 m in front), a *courtyard* façade, or a *party wall* (another building
   0.6 m behind it: no openings, as in reality).
6. **Typology** (rules, to be checked against photos):
   * `haussmann`: wall ≥ 14 m on a Second Empire street (République,
     Édouard-Herriot, Bourse, Jacobins, Cordeliers, Carnot...): ground floor
     4.2 m + entresol 2.6 m, storeys 3.3 m, 3.3 m bays, balconies on the 2nd
     and 5th floors (art bible), cream limestone, zinc roofs;
   * `ancien`: 3.8 m ground floor, 3 m storeys, 2.8 m bays, Lyon render
     colours (ochre, salmon, straw yellow, red ochre), tile roofs;
   * `moderne`: BD TOPO concrete walls; `monument`: churches (hand-made later).
7. **Bays and modules**: storeys are stretched to end exactly at the eaves;
   each street/courtyard wall is cut into whole bays. Kinds: `shop`,
   `shopfront_closed`, `entrance` (one per building, mid-façade), `gf_window`,
   `entresol_window`, `window`, `window_balcony`, `window_small` (attic storey),
   `court_window`, `monument_bay`, `blank` (walls under 1.8 m).
8. **Shop signs**: each OSM shop of the building goes to the nearest street
   bay (two bays when the façade has six or more). Its `name`, `brand` and
   `brand:wikidata` are copied onto the module: that is the key the sign actor
   uses to pick the real logo in `Plugins/CityBrands/` (kept out of Git).

## Outputs

* `facade_modules.csv`: one row per module: building, typology, side, street,
  kind, storey, bay, position (local metres and Unreal cm), Unreal yaw (facing
  out), width, height, colour, sign name/brand/Wikidata. This is the input of
  the façade kit (`Content/Environment/Facades/<Kit>/`, 50 cm grid) and of the
  PCG graph that will instance it.
* `greybox.glb`: one node per volume (`SM_Building_<id>`), pivot at the
  footprint centroid on the ground, vertex colours, glTF axes X east, Y up,
  Z south (same convention as the reference scene, already validated in UE).
* `buildings_gen.csv`: typology, levels, roof kind, heights, LiDAR checks,
  Unreal position and expected bounds of each mesh.
* `terrain/heightmap.png` 2017 × 2017, 0.70 m spacing, Landscape settings in
  `terrain.json` (scale 69.64 / 69.64 / 17.22, 1.3 mm height step).

## Measurements (rue de la République, 2026-11-09, cloud machine)

| Measure | Value |
|---|---|
| BD TOPO buildings / generated volumes | 175 / 281 (106 covered-courtyard podiums) |
| Roofs | 142 with LiDAR-checked ridges, 118 flat, 21 LiDAR grid |
| Roof vs LiDAR, 169 742 cells of 0.5 m | median 0.39 m, p90 2.23 m (dormers, chimneys, glass roofs not modelled) |
| BD TOPO height vs LiDAR (whole zone) | median 0.85 m, p90 3.8 m |
| Typologies | 70 haussmann, 211 ancien (podiums included) |
| Façade modules | 13 182, of which 215 signed shops (106 brands) |
| Greybox | 288 k triangles, 28 MB GLB (flat shaded, not indexed) |
| Run time | 16 s generation, 30 s terrain, about 1 min per preview |
| Whole zone (`--focus all`, 1.4 × 1.4 km) | 2 601 buildings → 3 617 volumes, 205 k modules, 2 486 signs (499 brands), 3.8 M triangles, roof vs LiDAR median 0.52 m / p90 3.2 m, 3 min 44 s |

The greybox is a layout check, not an asset: final façades are kit modules
(≤ 50 k triangles each, ADR-0002), instanced; the module list is what carries over.

## Facade kit v0 and placement (added 2026-11-09)

Code: [`tools/city/facade_kit/`](../../tools/city/facade_kit/) (Blender 4.2+, app or the `bpy`
module) and [`tools/city/unreal/place_facades.py`](../../tools/city/unreal/place_facades.py).

* **18 modules**, one bay × one storey, built procedurally in Blender from the
  art bible (section 3.1): *Haussmann* (ashlar, grey plinth, entresol with
  rustication, French windows with stone surrounds, entablatures and
  balconettes, continuous balconies on consoles, carriage doors with
  fanlights, moulded cornice with modillions, aluminium shopfronts with a
  fascia) and *Lyonnais* (coloured render, pierre dorée surrounds and sills,
  louvred shutters, barred ground-floor windows, wooden shopfronts, genoise).
  6.5 k triangles for the whole kit (largest module 1 k): far below the
  50 k M1 budget per module; the detail will come from the trim sheets and
  Megascans/photo textures (`MI_*` slot names already follow the bible).
* `assemble.py` exports `facade_kit.glb` + `kit_manifest.json` and assembles
  the street from `facade_modules.csv` with the same placement rule as
  Unreal: module at its position, front turned outward, width and height
  stretched to the bay, cornice/genoise on top of every street bay, **raised
  letters with the shop's real name** on every shop fascia. Cycles renders of
  the rue de la République: 3 895 module instances and 62 signs within
  160 m, about 2 min per 1600 × 900 still on 4 cloud cores.
* `place_facades.py` (editor, after `import_city.py`): imports the kit into
  `Content/Environment/Facades/LyonKit/`, checks every module's size and which
  side is the outside (from the balcony bounds) before placing, then one
  actor per module type with a hierarchical instanced static mesh component
  (13 k instances for the street), the building's render colour in
  per-instance custom data, and the signs: the real logo when
  `/CityBrands/Logos/T_Brand_<Wikidata QID>` exists (kept out of Git),
  otherwise a text actor with the real name. `import_city.py` now places the
  **shells** (roofs, party walls) so the kit is not doubled.
* Not done yet: a PCG graph is not needed for this placement (the module
  list is already computed); it will be worth it for streaming (PCG
  partitioning) and for runtime variation, after the first editor test.
  Next: trim sheets and textures from Megascans/photos, `M_Master_Facade`
  reading the per-instance colour, corner modules, dormers and the Haussmann
  mansard.

## What the player sees first: shopfronts and real signs (added 2026-11-09)

Priority set by measuring what faces the street on the rue de la République:
2 801 street modules; at eye level, 672 ground-floor bays without a known shop
and 185 bays of real shops, then the Haussmann windows (2 698) and balconies
(1 846). So this pass works on those, not on the kit as a whole.

* **Shopfronts** (`kit.py`): the Haussmann shop bay now has three designs
  (aluminium frame, painted-wood heritage shopfront in front of the piers,
  frameless glass with a steel rim) and a lowered metal shutter; every
  shopfront has a lit room behind see-through glass (back wall, floor,
  ceiling, two display tables), so windows read as shops and not as black
  mirrors. The fascia is 60 cm high (was 35). Ground-floor bays with no known
  shop use the same designs with a plain fascia; one building in eight has its
  shutters down. Lyon render shops got the lit room too.
* **Window surrounds**: three Haussmann designs (entablature, triangular
  pediment, lintel cornice on consoles with a keystone), for plain and
  balcony storeys. Lyon render windows (the second most frequent street
  module): shutters folded back, a wrought-iron guard without shutters, or one
  shutter closed.
* **Variants are per building** (`kit_layout.module_for`, stable hash of the
  building id): a frontage reads as one design, neighbours differ, and
  Blender and Unreal pick the same one.
* **Signs** (`brands.py`, `signs.py`): for every distinct brand, Wikidata gives
  the label, official colour and logo file; the logo is fetched from Commons
  (960 px thumbnails, spaced requests: Commons throttles scripts). `signs.py`
  draws one 2048 × 464 texture per shop with its real name (brand name when
  the brand has a Wikidata id, else the shop's own name), background from the
  brand's colour, else the logo's dominant colour, else a palette by trade;
  lettering white or near-black, whichever contrasts more (WCAG ratio checked,
  4.3 minimum). When a logo exists, a second texture shows it on the fascia.
  ATMs, parcel lockers, artworks and car parks get no fascia (13 of 215).
* **Placement**: a sign panel (`SM_Sign_Panel`) on the fascia of every bay of
  the shop, at the height and depth of the variant placed there. In Unreal,
  `place_facades.py` builds `M_Sign_Fascia` and one material instance per sign;
  lettering textures go under `/Game/Environment/City/Signs/`, logo textures
  only under `/CityBrands/Signs/` when the out-of-Git plugin is mounted
  (trademark artwork never enters Git).

Commands: `python3 tools/city/brands.py --name presqu-ile --focus rue-de-la-republique`,
then `python3 tools/city/signs.py --name presqu-ile`, then `assemble.py` (add
`--logos` for local renders with the logos).

## Morning test map and street furniture (added 2026-11-09)

* `import_city.py` now gives the city map the **art-bible lighting** of the
  reference scene (`GTP_CITY_LIGHT` = Noon by default, GoldenHour, Rain or
  Night: the reference map is copied and everything but its lights, sky, fog
  and post-process is removed), **complex collision** on buildings and terrain
  (the pawn walks on the LiDAR ground and is stopped by the walls), a kill-Z,
  and the **PlayerStart at the Bellecour end** of the rue de la République,
  8 m into the street, looking up it.
* `props.py` places the wave-1 street furniture at **surveyed positions only**:
  Grand Lyon litter bins (transparent-bag hoops where the register says so),
  bike-rack hoops (one per arceau, built racks only), bus shelters and tree
  grates; OSM benches, street lamps, hydrants, post boxes, drinking fountains,
  bike-share terminals and glass bells; and café/restaurant terraces in front
  of the 16 places on the street (tables, chairs, parasol, chalkboard). 732
  props for the street, plus 362 wave-14 details on the same real anchors
  (plane-tree trunks on the Grand Lyon plane trees, pharmacy crosses,
  mannequins in clothes shops, bay laurels at café doors, terrace heaters and
  planter dividers, intercoms and doorstep stones at entrances, parcel
  lockers), found in the editor by their CatalogId tag once imported: 1 094
  rows in all. `unreal/place_props.py` instances them (one
  hierarchical instanced component per asset, collision on), drops each one on
  the ground by a trace, and lists the assets not imported yet.
* `unreal/run_city_import.sh` chains import, facades, props, then walks the
  street in `-game` with the m1 rendering profile at 5 m/s from Bellecour to the
  far end, recording every frame time (p50, p95, p99, hitches over 100 ms) and
  five screenshots.

## Ground and shells: art bible materials (added 2026-11-10)

`tools/city/ground_mask.py` draws a ground mask from the BD TOPO road centre lines
(2048 × 8192, ~15 cm per texel, not committed): asphalt carriageway (real width), granite
kerbs, granite setts on streets closed to cars (zero speed: rue de la République, paths,
steps), dashed centre lines on two-way roads, limestone slabs everywhere else.
`tools/city/unreal/apply_city_materials.py` creates `M_City_Ground` (mask read at world
coordinates, procedural slab and sett joints and tone variation, a single texture) and
`M_City_Shell` (building colour written by the generator in the vertex colours, stone courses
on walls, smoother roofs), assigns them to the terrain tiles and shells, and checks the facade
instances of the map. It replaces `M_CityGreybox` without rebuilding the map.

Weathering, all in shader arithmetic (no texture, cheap on the M1 profile): the facade kit
(`M_City_Kit`) and the shell walls get a slow tint drift across the block, a darker plinth
over the first 1-4 m above the building's street level (`place_facades.py` writes it in
per-instance custom data 3) and rain streaks under each cornice and sill, scaled per slot by
`Weathering` (stone 1, wood 0.5, glass 0.1-0.15, shop interiors 0). The asphalt gets patches
(repairs, wheel paths). The mask is drawn on square texels and resampled, so streets keep their
width whatever the texture aspect.

### Lyon stone tone of the facades (added 2026-11-23)

The generator gives each building a colour of its typology (`procgen.PALETTE`): straw yellows,
salmon pinks and brick oranges at full saturation, some lighter than any wall is. Side by side
on a quay they read as a row of painted toys (gate 69 video), and the reference photographs of
the slice show cream limestone on the rue de la République and the quays, pale renders on the
side streets. `tools/city/facade_tone.py` tones the colour in the materials, so the generated
tables and the map stay as they are: the hue is pulled most of the way to the cream of the limestone (0.3 of the generator's hue is kept; 0.5 until gate 77, whose video still showed painted yellows on the quay)
(the buildings still differ, as the renders of one town do), and the luminance above 0.38 is
halved, so no wall is lighter than light limestone (art bible 4.2: 150 to 210 in sRGB 8 bits,
110 to 200 for renders) and the lightest stay the lightest. `apply_city_materials.py` builds
the same sums as material nodes (`lyon_tone`) on the walls of `M_City_Shell` and
`M_City_Backdrop` (not the roofs) and on the building colour of `M_City_Kit`;
`tools/city/tests/test_facade_tone.py` holds every palette colour to the bible's ranges.
`materials_report.json` gives `facade_tone`. `GTP_FACADE_TONE=0` leaves the generator's
colours. Not yet seen in game: the first gate after it shows it.

### Windows set back in the backdrop walls, and the facade preview (added 2026-11-23)

The buildings away from the route are `M_City_Backdrop`: one flat polygon per wall, the facade
drawn by a block of HLSL (`BACKDROP_HLSL` in `apply_city_materials.py`). Windows painted flush
with the wall made the flight streets read as boxes (gate 69 video). Each opening is now set
back by parallax: the eye ray is followed behind the wall plane to the depth of the joinery
(18 cm for a window, 4 cm for closed shutters, 12 cm for a shop's glazing, 25 cm for a carriage
door), and the pixel shows what it meets there, the glass or the reveal (soffit in shade, sill
in the light, jambs in between). Behind a shop's glazing the back wall stands 3 m in, with
shelves, side walls, floor and a lit ceiling, and slides with the eye. The slide fades with the
same distance factor as the pattern, so nothing shimmers far away. A dozen sums more per pixel,
no texture.

`tools/city/facade_preview.py` renders that same HLSL text without Unreal: compiled as C++ with
a small shim (`tools/city/facade_preview/hlsl_shim.h`), a street seen from the pavement under a
plain sun and sky. A typo or an undeclared name in the shader fails in CI
(`tools/city/tests/test_facade_preview.py`) and not in the editor of the reference PC, and a
change of the facade can be looked at before a gate:

```
python tools/city/facade_preview.py --out facade.ppm [--source <another apply_city_materials.py>]
```

The preview shows the shader's colour only: no scanned detail, no engine lighting, no
weathering. Not seen in game yet.

### Render detail on the coloured buildings (added 2026-11-23)

Every wall took the detail of the limestone ashlar, so a peach rendered building showed stone
blocks. The catalogue entry `render_ochre` now has a CC0 fallback (Poly Haven `yellow_plaster`,
a trowelled render; only its detail is used, each building keeps its colour), and
`gtp_surfaces.shell` chooses between stone and render from the saturation of the building
colour (`facade_tone.render_share`: stone under 0.24, render above 0.46, a blend between; the
Haussmann, monument and modern colours of the palette stay stone, the strong colours of the old
streets turn to render). On the kit the rendered facade slot takes it as before. Without the
plaster in the project nothing changes. `materials_report.json` lists `kit.render` and
`shell.render` under `surfaces.used` when it is in.

### The far view: horizon, far bank and distant facades (added 2026-11-24)

Gate 76's video, at 60 s on the quay: across the river the ground was a bare white plain, the
far volumes smooth beige blocks, and the view ended on a dark blue band under the sky, like a
sea. Four causes, four changes.

1. **Nothing beyond the map.** Past the BD TOPO volumes (600 m from the street axis) the world
   was empty, so the sky showed under the horizon. `tools/city/horizon.py` lays out a far view
   without any geo data: a ground to the real horizon (it takes the haze like any ground), four
   rows of plain blocks 720 m to 1.5 km from the axis (five to eight storeys, a street gap
   between them), the towers of the Part-Dieu east, and two flattened domes for Fourvière
   (west, wooded) and the Croix-Rousse (north, built), with the blocks that fall on them
   standing on their slopes. `tools/city/unreal/place_horizon.py` places it in the folder
   City/Horizon with engine basic shapes only (about 240 actors of 12 triangles, batched by
   material; no collision, no shadow, not in the ray tracing scene), 1 m under the lowest
   terrain. It is the `horizon` step of `route_dressing.py`, after `materials`; it saves the
   map; `GTP_HORIZON=0` takes it out. Report: `horizon_report.json`.
2. **Far facades went blank.** The backdrop shader faded its whole pattern to an average as soon
   as the thin lines (frames, bars) neared a pixel: from 350 m in front, from 60 m along a
   street. The thin lines still go first, but the openings stay as plain dark rectangles until
   they are about a pixel themselves. The far blocks use the same facade
   (`M_City_Horizon_<n>`, one per wall colour, toned like the rest).
3. **White ground beyond the ground mask.** The mask texture is clamped, so past its edge the
   last texels were drawn out and the ground was pale sidewalk slabs to the end of the terrain.
   `far_ground` fades the ground, over 30 m outside the mask, to the one dark tone of the far
   view. `GTP_FAR_GROUND=0` turns it off. `materials_report.json` gives `far_ground` and
   `horizon_materials`.
4. **Rubble on the walls.** The scan behind `limestone_ashlar` is a rough Roman wall: on a
   sunlit wall of the flight it read as a fortress (43 s). A new catalogue entry
   `dressed_stone` (Poly Haven `sandstone_blocks_08`, CC0: smooth blocks, fine joints) comes
   first for the wall detail; without it in the project the old scan stays.

5. **Fronts in roof colours.** The LiDAR-fitted roofs of the backdrop volumes have vertical
   faces, painted like the roof: whole fronts of the quay stood brick red (tiles) or blue-grey
   (zinc) at 9 s, and the steep slopes (mansards) took the facade's windows in the roof colour.
   `M_City_Backdrop` now knows a roof colour by its value (`facade_tone.ROOF_ON_WALLS`): on a
   vertical face it becomes stone, on a slope it stays a roof and leaves the wall mask.
   `GTP_ROOF_WALLS=0` turns it off; `materials_report.json` gives `roof_walls`.

Since gate 86 (long take, 120 s: at the end of the quay the far blocks were flat grey boxes
under one straight line) each far block has a roof: a tiled roof whose slab overhangs the wall
or a zinc mansard set back, stepped on the wide blocks, and chimney stacks (`horizon.roofs`,
placed by `place_horizon.block_roofs` as instances of one cube, one actor a material;
`GTP_HORIZON_ROOFS=0` turns them off; `horizon_report.json` gives `roofs`).

Gate 88 (long take, 13 s) showed them placed, and the far view still read as grey blocks: the
roofs were as light as the walls. Two causes, both corrected in the materials. The roof colours
of the generator reach the engine as written and read as pastels (salmon tiles, pale grey
zinc), and on the PC every roof flatter than 55 degrees takes the one roof scan of its library,
a painted metal roof tinted as zinc: no roof was red. Sloped faces in a roof colour now take
the roof's real tone and roughness (`facade_tone.ROOF_TRUE`: weathered Roman tiles
0.30 / 0.14 / 0.09, dull zinc 0.20 / 0.215 / 0.235), and the scan keeps only its light and
dark patches, laid on the zinc tone or, where the generator says tiles and the library has no
scan of tiles, on the tile tone (`gtp_surfaces.shell`). `GTP_ROOF_TONES=0` turns both off;
`materials_report.json` gives `roof_tones` and, under `surfaces.used`, `shell.roof_tone`,
`shell.tile` and `shell.tile_tone`. The haze of the Clear and Cloudy weather is lighter too
(fog density 0.005 and 0.008, from 0.008 and 0.012): at 700 m the end of the quay was one
pale tone. Not seen in game yet.

From place Bellecour (gate 99, 76 s) Fourvière carried slabs of seven storeys a hundred metres
long, grey against the sky. On a wooded hill a block is now a large house (18 to 34 m, three or
four storeys) and none stands above four fifths of the hill's height: the crest is left to the
trees, the basilica and the metal tower (`horizon.WOODED_WIDTH_M`, `WOODED_CREST`).
Seen in game at gate 104: the houses stand at the foot of the hill with their tiled roofs, and
the hill above them is a smooth dome of one tone, its skyline an arc drawn with a compass. Two
things now. The wood material goes between two tones, dark crowns and crowns in the sun, by
the noise of the sand at the size of stands, groups and single crowns (`wood_material`;
`GTP_HORIZON_WOOD_GRAIN=0` gives the one tone back, `horizon_wood` in `materials_report.json`).
And 260 clumps of crowns, flattened engine spheres of 18 to 38 m in that material, stand on the
side that looks at the town and on the crest, clear of the houses, the basilica and the tower
(`horizon.crowns`, one instanced actor `Horizon_Crowns`; `GTP_HILL_CROWNS=0` leaves them out,
`crowns` in `horizon_report.json`): from the east side of place Bellecour a crown stands above
the arc on seven degrees of ten. Not seen in game yet.

The same take showed place Bellecour without its horseman. The statue of Louis XIV is in the
table of `landmarks.py`, but a map generated round one street only keeps the landmarks within
60 m of the street's buildings, and the statue stands 126 m from the flight's line. The
`horizon` step now draws it with the square's setting, as plain shapes at the level of the
square (`horizon.SQUARE_STATUES`, `STATUE_PARTS`): a pedestal of pale stone on two steps, the
two river figures against its long sides, the horse and its rider in dark bronze
(`M_City_HorizonBronze`, the iron tone if the materials step is older), 11.5 m in all. The
horse stands across the square and looks south, which is how photographs remembered show it:
`STATUE_FACES` turns it. The stone is solid, every part casts its shadow. Nothing is placed if
the map already holds a statue among its landmarks. `GTP_SQUARE_STATUE=0` leaves it out;
`horizon_report.json` gives `statue` under `square_settings` (17 parts expected). Not seen in
game yet.

Positions of the hills and towers are approximate on purpose (a far view, never a place to go).
Not seen in game yet.

### Place Bellecour: the red ground and Fourvière on the skyline (added 2026-11-24)

Bellecour is the shop window of the town, and nothing in the map said so: its ground was the
pale slabs of any sidewalk (past the edge of the ground mask, the dark tone of the far view),
and the hill behind it carried no monument.

1. **The red ground.** `landmarks.py` already records the square as data (`place-bellecour`,
   surface `red_gravel`, outline from OpenStreetMap). `tools/city/squares.py` reads it, cuts
   the outline down to at most 12 corners (each one is paid for on every pixel of the ground)
   and writes the text of a signed distance for a Custom node of `M_City_Ground`
   (`square_ground` in `apply_city_materials.py`): red stabilised sand, matt, mottled over 3 to
   20 m, no slab joints, behind a 60 cm pale stone border. It is laid in world space, after the
   far ground, so the extent of the mask does not matter; a carriageway the mask knows inside
   the outline stays a carriageway. The shader text is compiled as C++ in the tests and
   compared with the Python reference. Seen in game at gate 99 (the flight reaches the place):
   the red ground is there, but its mottle, two products of sines, read as a woven cloth under
   the car, and the tone stood salmon in the sun. The mottle is now a value noise
   (`squares.grain_hlsl`: patches of 9 m, of 1.4 m, a grain of 30 cm; `GTP_SQUARE_GRAIN=0` gives
   the sines back, `squares.grain` in `materials_report.json` says which) and the sand an
   eighth darker. Gate 104 showed that noise as one flat orange: its weights moved the sand by
   4 %. They are four times stronger now (patches of 15 m, 4 m, 90 cm, a grain of 30 cm) and
   the noise goes between two tones, trodden damp sand and dry dusty sand, instead of making
   one tone lighter and darker (`SAND_DAMP`, `SAND_DRY`; `tones` in the report). Not seen in
   game yet. `GTP_SQUARES=0` turns it off, `GTP_SQUARE_INSET_M=<m>`
   takes the outline in (if the OpenStreetMap outline turns out to run to the fronts);
   `materials_report.json` gives `squares` (area, corners, bounds, `laid`). A failure in this
   part is reported there (`error`) and leaves the ground as it was.
2. **Fourvière.** `horizon.py` now places the basilica (nave, apse, four towers of 48 m, the
   tower of the old chapel) and the metal tower beside it, from their true coordinates, as eight
   engine shapes in two flat materials (`M_City_HorizonStone`, `M_City_HorizonIron`). The dome
   of the hill is raised to 150 m so that the terrace of the basilica, on its east edge, stands
   at its true 115 m over the town: from the east side of the square it clears a 25 m roof
   250 m away. `horizon_report.json` gives `monuments` (8 expected) and `monuments_skipped`.

3. **The square past the end of the map.** The ground of the map is a rectangle that stops
   150 m short of the south side of the square: from the street along its north side (where the
   flight circuit runs) one saw 30 to 65 m of ground, then the edge of the world. Where a square
   of `landmarks.json` runs past the ground, `horizon.square_setting` lays out, and the
   `horizon` step places in City/Horizon: the ground carried on at the level of the square
   (median of traces on the part the map holds; cubes 1 m thick with `M_City_Ground`, which
   draws the red in world space, 2 m under the edge of the map's ground, 140 m round the
   square); the fronts round the square, a street back from its outline, as plain blocks of 21
   to 24.5 m with the procedural Lyon facade, only where they stand wholly past the ground and
   clear of every real volume (folders City/Backdrop, City/Buildings, City/Landmarks); two rows
   of the route's leafy tree along the far long side, none within 5 m of the line the flight
   drives (read from the circuit file). Ground, fronts and trees block the player; the fronts
   cast shadows. These are stand-ins until the zone itself is extended south.
   `GTP_SQUARE_SETTING=0` leaves them out; `horizon_report.json` gives `square_settings`
   (`level_cm`, `level_from`, `aprons`, `fronts`, `trees`) and `ground_box_m`. The level of the
   square is the median height of the street furniture standing in or within 60 m of its
   outline (`level_from` then starts with `furniture`): in the headless editor a trace goes
   through the terrain tiles and would stop on the far ground, several metres too low.

Not seen in game yet. The red is a flat colour for now: a scanned surface can follow once the
outline is proven on a picture.

### The quays: ground past the focus mask, the rivers, and the pits (added 2026-11-24)

Gate 81, long take. The flight starts on quai Jules Courmont, 60 m east of the ground mask (it
stops 60 m past the generated buildings): no carriageway, no kerb, a striped grey plain to the
far bank, the Rhône paved like a sidewalk. At 50 s the stolen car rolled into a car park ramp.

1. **Far mask** (`tools/city/ground_mask.py --far`): the same channels over the whole terrain,
   4096 texels a side (34 cm), drawn twice as fine and averaged, written with its json in
   `assets/geo/processed/presqu-ile/ground_far/` (not committed, like the focus mask:
   `route_dressing.py` makes it from the data of the machine before its `materials` step, and
   without it the ground stays as it was). `M_City_Ground` reads the
   focus mask inside its extent and the far mask past it; the dark tone of the far view then
   starts 150 m out instead of at the edge. `GTP_FAR_MASK=0` goes back to the focus mask alone.
2. **Rivers**: the LiDAR terrain is flat on the water, 5.8 m under the quays. `ground_far.json`
   carries a coarse outline of the Rhône and of the Saône (10 and 22 corners) and their level;
   the material paints water (colour and gloss of `M_City_Water`, flat) within 15 m of an
   outline wherever the terrain lies below that level plus 40 cm: the bank is where the terrain
   drops. `GTP_RIVERS=0` leaves the ground as it was. Since gate 93 the water is rougher
   (0.4, was 0.06) and green-grey rather than black: seen from the quay at two degrees, the
   near-mirror showed only the haze of the horizon and the Rhône was a pale slab under the
   far bank. `GTP_WATER_ROUGHNESS=0.06` and `GTP_WATER_TONE=0` give the old water back;
   `materials_report.json` gives `water`. Not seen in game yet.
3. **Pits** (`cover_pits.py`, step `pits`): from gate 78 to gate 81 the step traced the terrain,
   got no answer in the headless editor and reported "no pit". It now reads the corners of the
   terrain tiles (`tools/city/terrain_file.py`: from `terrain/terrain.glb`, kept only if its
   tiles have the boxes of the map's, else from the tile meshes), covers every closed pit with
   lids that reach the dry corners round it, and fails when no height is read. On the cached
   terrain: 68 pits, 258 lids, under a second. At gate 83 the tiles of the map carried corners
   off the 4 m lattice (256 heights more than it holds): the smallest gap gave a 2 m grid three quarters empty, where every cell
   drains, and the step read 123 104 heights and found no pit. The step is now that of the
   lattice 95 % of the corners sit on (`terrain_file.grid`), the others are counted (`off_grid`),
   and a grid more than a fifth empty is an error.

4. **The driven line** (`clear_lane_instances.py`, step `lanes`): the step cleared 1.5 m around
   the lane centres, but the flight drives the line of the circuit file (`line_ue_cm`, approach
   and lap), up to 3.9 m off them: at gate 83 the car hit a tree of the quay at 96 km/h. The
   same sets are now also cleared 2.5 m either side of every line of that file
   (`GTP_CIRCUIT_CLEAR_M`); the report gives `circuit_lines`, `circuit_clear_cm`,
   `circuit_removed`, and such an instance has `"lane": "circuit"`.

   Plain actors count as well as instances since gate 86 (the octagonal kiosk of rue de la
   République, one static mesh actor 0.1 m off the line, stopped the car at gates 85 and 86):
   one of those sets, at most 30 m wide, is destroyed (`removed_actors`); a landmark is only
   reported (the carrousel of place de la République stands on the lap: the line goes round it),
   and buildings, facades and ground are not looked at this way, a box being no plan of them. And the `collision` step (`backdrop_collision.py`) now ends on an audit:
   what stands 2.5 m or more and stops nothing, by outliner folder, and by name within 60 m of
   the driven line (`walls_without_collision`): at 171 s of that take the player walked through
   a blind stone wall and the picture stayed black for 18 s.
   Gate 101 named the wall: the cinema at the south end of the street, a landmark that stands
   for its whole building as a LiDAR hull (kind `building` in `landmarks.json`). Its walls let
   a walker in although the audit sees a collision on it (why is not known: quads wound either
   way, or the gaps left where the roof edge reads at street level), and the player stood a
   metre inside it for 47 s. The step now fills the outline of every such hull with boxes that
   are not drawn (`footprint_fill.strips`, strips of 50 cm, 6 m high, folder `City/Blockers`;
   `landmark_blockers` in the report, 47 boxes expected for the cinema;
   `GTP_LANDMARK_BLOCKERS=0` leaves them out). On 2026-12-23 the same cinema let the player in
   again, by its slanted east front, and kept him 22 s in a black picture: the strips make a
   stair, up to 50 cm behind the wall that is seen, and he stopped against it 10 to 14 cm past
   that wall. Its quads are wound inwards: they stop what comes from inside only (deduced from
   his positions, not read in the engine). Slanted boxes now line every edge of the outline
   (`footprint_fill.skin`, 1 cm out of the wall, `skin` in the report: 13 for the cinema, so 60
   boxes in all). And the `materials` step gives that hull the
   drawn front of the backdrop volumes instead of the bare shell material (`landmark_fronts`
   in `materials_report.json`; `GTP_LANDMARK_FRONTS=` leaves it bare). Not seen in game yet.

5. **The route mask** (`ground_mask.py --route <Map>.circuit.csv`, made by the `materials`
   step after the far mask): at 34 cm a texel the far mask cannot hold a kerb or a lane line,
   and in the long take of gate 83 the quay is a plain of asphalt. The route mask is as fine as
   the focus mask (4096 texels on its long side: 11 to 16 cm) over the box of the driven line
   the focus mask does not hold, 40 m wider (today 161 m by 460 m of quai Jules Courmont and quai
   Jean Moulin); the ground material reads it there, the far mask past it (`GTP_ROUTE_MASK=0`
   turns it off). One-way roads of two lanes or more get a dashed line between their lanes
   (three on the four lanes of the quay), two texels wide at least
   in this mask (31 cm: one texel did not show at gate 86). Not versioned, like the far mask;
   `materials_report.json` gives `route_mask` (`texture`, `read_on_the_route`).

6. **The focus mask made again** (step `materials`, `route_dressing.ground_masks`): on the PC
   the focus mask reaches the quay (4096 x 8192: the route mask is not needed there and is not
   written) and dated from the making of the city: no lane line, and at gate 86 the carriageway
   the flight drives was pale and smooth. The step now makes the focus mask again from the data
   of the machine, then the far and route masks, and its note says what each mask held under
   the driven line before and after (`ground_mask.py --probe`: asphalt, marking, paving, kerb,
   sidewalk).

`materials_report.json` gives `far_mask` (`texture`, `read_past_the_mask`, `rivers`, `laid`);
`pit_cover_report.json` gives `heights_from`, `cells_read`, `covered`. Not seen in game yet.

### Street trees: Norway maple for the alder (added 2026-11-24)

The route was planted with the black alder's "Field" form, which branches from the ground: in
the long take of gate 81 (85-100 s) its branches filled the camera. The Norway maple pack of
Fab (Megaplants, 15 SimpleWind meshes, all Nanite, 0.3 to 25 m; in the game's Content on the
PC, outside Git) has "Forest" forms with the clear trunk of a street tree, the nearest free
stand-in for Lyon's plane trees. The base map is frozen and keeps its alders: at each
candidate the `horizon` step (`place_horizon.py`, `route_maples`) gives the tree components of
folder City/Route the maple of their kind (`tools/city/route_trees.py`: mature `Forest_04`,
15.9 m; young `Forest_07`, 6 m), same places and turns, the mean height kept inside 13-17 m
and 5-7 m. The rows across place Bellecour take the open-grown `Field_02`, brought to 16.5 m,
8 m clear of the driven line. A machine without the pack keeps the alders; `GTP_ROUTE_MAPLES=0`
too. `horizon_report.json` gives `route_maples` (`swapped`, `missing`, `trees`) and, under
`square_settings`, `tree_mesh`. The lanes step knows a maple for a tree (its trunk counts, not
its crown). The street trees swapped at run time (`GTPStreetTrees`) are still alders.

Seen in the packaged game at gate 83 (long take, 10-30 s): the swap ran (1 870 trees) and the
leaves are drawn, but "Forest" means forest-grown, a thin pole with a few leaves at its top, and
a quay lined with poles reads as bare stems. The swap is therefore **off by default**
(`GTP_ROUTE_MAPLES=1` turns it on) and the route keeps the alders of the base map, Bellecour's
rows too, until a maple has been looked at in a picture before being planted.

The alders of the route are field trees: their stems lean a metre and more over what stands
beside them, at the height of a car, and the mesh carries the collision of its own shape. At
gate 91 the stolen car, 0.3 to 0.9 m off its line, was held up six times by trees whose trunks
stood clear of that line (quay, 22 s; rue du Président Carnot, 140 to 182 s). Since then a tree
of the route is its trunk, as the street trees swapped in at launch already were: at the end of
the `lanes` step the leafy trees of the sets stop nothing any more and one hidden post a tree
stands for its trunk (`route_trees.trunk_post`, actor `Route_TreeTrunks`). `GTP_TREE_TRUNKS=0`
leaves the trees as they are; `lane_clear_report.json` gives `tree_trunks` (trees, posts, the
actors that carried them). Not seen in game yet.

### Carriageways fitted to the kerbs and one-command regeneration

The BD TOPO centre lines sit 0.8 m off the middle of the carriageway (2.2 m at the 90th
percentile) and cars on lanes drawn from them rode on the kerbs of the LiDAR terrain.
`tools/city/carriageway.py` fits each car road to the Grand Lyon kerb lines (rays every 2 m,
smoothed; 79 % of samples find a real kerb) and writes `processed/<zone>/carriageway.geojson`:
one polygon, a corrected centre line and half widths per road. `ground_mask.py` draws the
asphalt and kerbs from it; `traffic.py` can place its lanes on it.

`tools/city/regen_city.sh` regenerates everything in one command (geo data, generation with
the Rhone box, signs, carriageways, props, details, riverside, Unreal import, facades, props,
details, materials, parked car, traffic lanes): `caffeinate -dimsu tools/city/regen_city.sh`.

## Rhone quay and pont Lafayette (added 2026-11-10, for 0.3)

The generated footprint grows east for the 0.3 driving loop:
`generate.py --extra-bbox 250,-60,700,220` adds the buildings of quai Jules-Courmont, the bridge
head and a bit of the left bank (233 BD TOPO buildings, 378 parts, instead of 175 / 281).
`tools/city/riverside.py` builds, as greybox with vertex colours, the Rhone water (a plane at the
LiDAR water surface, no collision), the pont Lafayette deck (Grand Lyon footprint, gid 41,
~20 m × 190 m, parapets; the footprint stops over the lower quays, so each end is stretched
along the bridge axis until it meets the street within 12 cm and settles on the median street
height, measured step at most 7 cm, collision on) and a quay parapet along the water
(519 m in the box, cut under the bridge). `import_city.py` places them when present (folder
City/Riverside); `apply_city_materials.py` gives them `M_City_Shell` and `M_City_Water`.
The river surface is our own mesh with `M_City_Water` (small moving waves, opaque), not the
engine Water plugin: it needs a landscape and extra passes the M1 budget cannot afford.
Falling in: a river bed with collision 2.5 m under the surface (nothing falls through the
world), 25 m trigger boxes tagged `GTP_RiverRecovery` over the water and quay exits at street
level every 25 m, tagged `GTP_RiverExit` (target points facing the land, never on the lower
quays): the game swims or fishes out the player and the cars from them.
`build.py` now keeps the street names of the current BD TOPO, `nom_collaboratif_*` and
`nom_voie_ban_*` (the old `nom_1_*` fields are gone).

## Facade and street details: second dressing pass (added 2026-11-10)

The in-game audit of 0.2 and 0.3 showed a street that reads as a scale model: of about 344
imported props, only 24 types were placed. `tools/city/details.py` adds the small details, always
anchored on something real:

* **Facades** (`facade_modules.csv`): one full-height downpipe per building on the party-wall side;
  cellar grilles under Haussmann ground-floor windows; meter cabinet, house-number plaque and a
  keystone mascaron over carriage doors (positions computed from the kit); extended awnings over
  cafés, restaurants and food shops, retracted on every other shop elsewhere, stretched to the bay
  width; ATMs on banks; ashtrays at bar and tobacconist doors; doormats; window boxes on Lyonnais
  sills, the odd satellite dish and air conditioner on older buildings; a display shelf against the back
  of every open shop window of the street (nothing to see behind the glass otherwise).
* **Corners**: street-name plates on every corner building, on the corner side.
* **OpenStreetMap**: bollards (not those standing on a carriageway: an access bollard in the middle
  of a street the game's cars drive is left out, and listed in `details_report.json`;
  `tools/city/drop_carriageway_bollards.py` takes them out of an existing table on a machine without
  the raw geo data), pedestrian lights on both kerbs of signalled crossings (real BD TOPO
  carriageway width), vehicle lights on the right-hand kerb, signs by French code (B1 no entry, AB3a
  give way, B54 pedestrian zone...) moved onto the Grand Lyon kerb line, street cabinets,
  advertising columns.
* **Trees, benches and bins**: fallen plane leaves around every other tree (autumn, the bible's
  season), litter and newspapers by some bins, pigeons near benches.
* **Roofs**: chimney stacks on party walls, at ridge height.

**Driving lanes kept clear** (`tools/city/clear_lanes.py`). On the streets closed to cars in real
life, the surveyed benches, bike racks, parked scooters and signs stand in the middle of the street,
where the game's traffic lanes run. `props.py` and `details.py` leave out every object a car can hit
(collision on) within 1.5 m of a lane centre line or of the link from a lane to the next one, and
count them in `left_out_on_lanes` of their report (rue de la République: 17 props and 24 details).
An object in the way is taken out, not moved. On a machine without the raw geo data,
`python3 tools/city/clear_lanes.py --name presqu-ile --focus rue-de-la-republique [--lanes <the
map's lanes.csv>] [--dry-run]` filters the existing tables (it keeps `<table>.before-lanes.csv` and
prints one line, `decor off the lanes: {...}`); `place_props.py` then puts each set back.

Buildings follow the same rule in `generate.py`: a generated footprint closer than 1.5 m to a lane
centre line is cut back along the lane, and a building that would lose more than 40 % of its area
(or keep under 25 m²) stands on the road and is left out; `backdrop.py` does not bring it back.
`report.json` lists both under `off_lanes`. Rue de la République: three footprints cut back (rue
Claudia, a real 2 m passage widened to 3 m, 8.1 and 1.5 m²; a corner of rue Thomassin, 0.9 m²) and
one 53 m² BD TOPO building left out, rue Champier, which the 2018 model places 1.2 m further east.
Its neighbour's wall on that side becomes a street front; every other building comes out identical. `GTP_CITY_CLEAR_LANES=0` keeps the surveyed footprints.
`regen_city.sh` now runs `carriageway.py` before the generation, since the lanes follow the
measured carriageways.

Which bay gets a detail is a stable hash of building and bay: every run gives the same street. The
table has the columns of `props_placement.csv` plus `snap` (`keep` keeps the height of wall and
roof items), `scale_x/y/z` and `collision` (none on small items). It is capped at 3,000 instances
(budget of the optimisation pass, 1 ms GPU on m1), by visibility priority; about 2,100 for rue de la
République. `run_city_import.sh` replays `details.py` and places it with `GTP_PROPS_SET=details`
in the City/Details folder.

Real shop logos did not show: the out-of-Git plugin `Plugins/CityBrands` did not exist on the Mac
(`citybrands_mounted: false`). `tools/city/unreal/mount_citybrands.sh`, run by
`run_city_import.sh`, creates the empty content plugin when missing and checks Git ignores it.

**Blade signs** (`place_facades.py`): every other shop gets, on its first bay, a sign
perpendicular to the facade above the fascia (1.1 m, same texture as the fascia, two
back-to-back panels, no shadow).

**Before/after evidence**: `tools/city/evidence/before_after.sh <before builds> <after builds> <version>`
runs the after build on the demo route (m1 profile, the game films itself), then writes
side-by-side stills at the same times (`compare-stills.swift`, AVFoundation, no ffmpeg) and
both frame-time summaries.

## Landmarks and cell weights (added 2026-11-10)

`tools/city/landmarks.py` replaces the generic facade kit with a measured volume for the
monuments people recognise: the Opera (glass vault) and the Hotel de Ville (pavilions, belfry,
courtyards). OpenStreetMap footprint (Wikidata id), courtyards removed where the LiDAR sees the
ground, walls on the true outline, roof = LiDAR MNS heightfield joined to the wall tops.
Opera: 2,072 m², 45 m, 4,261 triangles; Hotel de Ville: 3,764 m² with 1,604 m² of courtyards
removed, 52 m, 7,856 triangles. The 6 BD TOPO buildings covered leave `generate.py`
(`left_to_landmarks` in the report) and `import_city.py` places `gen/<focus>/landmarks.glb`
with collision. `GTP_CITY_LANDMARKS=0` goes back to the generic shells.

Place Bellecour and place des Jacobins: data only (outline, surface, monuments). The Louis XIV
statue and the Jacobins and Bartholdi fountains have no volume: the LiDAR MNS equals the
terrain on those squares (above-ground filtered), they will need models. Known limit.

`tools/city/cell_budget.py` estimates each cell's weight (facade instances, signs, furniture)
calibrated on the measured street (21,299 + 3,400 instances = 14 ms). Worst cell
p0000-m0500: 8.4 ms; worst 2 × 2 block: 26.1 ms; 3 × 3: 50.4 ms. Upper bounds (no cull
distance, no occlusion): 2 × 2 exceeds the 14 ms of ADR-0010, hence kit variety at constant
cost and the 250 m cull to be measured.

Mac slot in one command: `caffeinate -dimsu tools/city/city_slot_mac.sh <before_builds> 0.3`
(regeneration, package, filmed 60 s M1 test, the realism thread's before/after).

**GPU cost of the dressing**: `tools/city/unreal/profile_details.sh` measures, in `-game` and
without rebuilding the map, the frame time at four fixed points of the street with everything
visible, then hiding the details, the furniture, or one detail group at a time (actor tags
`GTP_Set_*` and `GTP_Cat_*` set by `place_props.py`). Result: `Saved/CityImport/details_profile.json`.
Wall-flush details, shelves behind the glass and small items no longer cast shadows (`shadow`
column); only awnings and chimneys keep theirs.

**Trees in leaf**: `GTP_CITY_LEAFY=1` (or `props.py --leafy`) swaps the bare plane trunks for
the free Megascans beech (`SM_EuropeanBeech_Field_01`, `_Sapling_01` for young trees) on the same
Grand Lyon anchors. Off by default until its M1 cost is measured.

**Fake-depth shop windows** (default, `GTP_SHOP_GLASS=interior`): `M_City_ShopInterior` is opaque
glass that draws a lit shop by interior mapping (one ray-box test per pixel in the module frame:
shelved back wall in varied colours, floor, bright ceiling, side walls), with no translucency
and no overdraw; reflections and Fresnel on top, emissive scaled by `EmissiveScale` at night.
`translucent` (real glass with W14-32 shelves) and `opaque` stay available. Details draw within
20 to 40 m (`cull_m` column, 60 m for chimneys and lights).
Details without a shadow (small or flush on a wall) also stay out of the Lumen distance fields,
the ray-tracing scene and decals: nothing visible changes, and software Lumen has fewer mesh
distance fields to trace (`GTP_DETAILS_LEAN=0` turns it off for a comparison).

**Per-group switches** (perf passes, all empty by default = the full dressing), read by
`tools/city/details.py` and keyed by catalogue id or family:
`GTP_DETAILS_ONLY=W14-42,Shopfront` keeps these groups only, `GTP_DETAILS_DROP=W14-03` removes
groups, `GTP_DETAILS_THIN=W14-42:0.5` keeps a stable share of a group (the same instances on
every run), `GTP_DETAILS_CULL=W14-42:25,*:0.8` sets a draw distance in metres, or scales them all.
`details_report.json` lists what was applied. **Material fusion**: with `GTP_DETAILS_MERGED=1`,
`run_city_import.sh` first runs `tools/city/unreal/merge_detail_materials.py`, which bakes every
multi-slot detail mesh into `SM_<Asset>_Merged` (one atlas material, 512 px by default,
`GTP_MERGE_TEXTURE`; source LOD chain rebuilt), and `place_props.py` uses those meshes: without
Nanite, every material slot is one more draw per pass. It writes new assets in Content, so it
stays off until a slot approved for it.

### Facade kit LODs (performance, 2026-11-10)

The 21,242 modules of the street map were 10.2 M triangles at LOD0 out to 250 m, drawn again by
the virtual shadow maps, with no Nanite on M1: the first cause of the 44.5 ms packaged p95.
`place_facades.py` now builds four LODs per module (100 %, 50 % under 0.3 screen size, 15 % under
0.1, 5 % under 0.035, about 10, 30 and 85 m); nothing visible is cut. `GTP_KIT_LODS=0` for the
before, `GTP_FACADE_CULL="court=120"` to try a distance on the bench. One-command bench:
`caffeinate -dimsu tools/city/facade_lods_mac.sh` (replays only the facades and materials,
`FACADES_ONLY=1`, then packages into Builds/facade-lods/).

### Shop sign atlas (performance, 2026-11-10)

Each sign was its own actor with its own material and texture: about 600 draw calls for 341
fascia panels and the blade signs. `tools/city/sign_atlas.py` packs the textures into 4096 × 4096
pages (64 signs per page, 1008 × 228 px each, edges repeated against mip bleeding): 5 lettering
pages and 1 logo page (out of Git, CityBrands plugin). `place_facades.py` places one instanced
component per page (plus a shadowless one for the blade signs) with `M_Sign_Atlas`, each sign's
cell in its instance data. `GTP_SIGN_ATLAS=0` goes back to separate actors (the bench's before).

### Shells merged per cell (performance, 2026-11-10)

`generate.py` also writes `shell_cells.glb`: the shells merged per 250 m cell (ADR-0010 grid),
376 shells → 8 meshes on the street map. `GTP_SHELL_MERGE=1` makes `import_city.py` place them
instead of the separate shells (complex collision kept). Off by default.

## Streamed quarter: far proxies, cell levels, streaming (added 2026-11-11, ADR-0010)

First implementation of ADR-0010 option B, prepared and tested off the Mac; not measured yet.

- `tools/city/cell_proxies.py` merges, for each cell, every building shell and landmark
  volume of `gen/<cell>/` into one far proxy (`gen/quarter/cell_proxies.glb` and `.json`:
  level, cell box in Unreal cm, triangles). Quarter of 30 cells: 29 proxies (one cell is
  empty), 29 draws, 242 k triangles; `--check` fails above 100 draws or 400 k triangles.
  `--near-street rue-de-la-republique --within 60` lists the cells a drive along the street
  streams in: p0000-m0250, p0000-p0000, p0000-p0250, p0000-p0500, p0000-m0500.
- `import_city.py` takes `GTP_CITY_LEVEL`: `quarter` builds the persistent `L_City_Quarter`
  (bible lighting, the terrain reused, the proxies without collision, shadow or distance
  field, tagged `GTP_CellProxy`, level and `bounds:`), `cell` builds a blank streaming level
  `L_City_Cell<X><Y>` with only the cell's buildings and landmarks. `place_facades.py` reuses
  the street kit (`GTP_KIT_FOCUS`, `GTP_KIT_REUSE=1`) so the kit and its materials are not
  re-imported per cell; `apply_city_materials.py` only gives the cell's shells the existing
  shell material.
- `UGTPCityStreaming` (C++) reads the tagged proxies at begin play, plans with
  `GTPCityStreamingCore.h` (load within 60 m of a cell, keep until 90 m, at most 4 cells,
  one request per update, nearest first), loads with `ULevelStreamingDynamic`, hides a proxy
  once its level is visible and shows it before release. `-CityCells=0`, `-CityCellLoad=`,
  `-CityCellUnload=`, `-CityCellMax=`. Inert on maps without proxies. The rules are checked
  by `tools/city/tests/city_streaming_test.cpp` (CI).
- Mac slot: `tools/city/evidence/quarter_slot_mac.sh` (compile, cells, proxies, quarter,
  5 cells, then the demo route with streaming on and proxies only; time guard per step,
  heartbeat, content restored by md5 unless `KEEP=1`). About 2 h 10.
- Whole quarter (2026-11-11, 0.9): `cells.py` now also places the surveyed street furniture per cell (`props.py --cell`, 20 460 objects) and, for a full run, writes the proxies, the lanes of the quarter (`traffic.py --focus quarter`: 1 043 lanes, 45.5 km) and the budget per cell with a memory estimate (`cell_budget.py`: worst 2 x 2 + shared about 446 MB for 1.5 GB). `tools/city/quarter_build.py` builds every level headless on the Mac or the Windows PC (plain Python, time limit per step, forced stop of a hung editor, `--dry-run`).
- Levers on a package, without regenerating (`UGTPCityRenderTuning`): `-CityCull=<family>=<m>,...`
  sets the end cull distance per tag family, on the cells' instanced components (`ground`, `upper`,
  `eave`, `court`, `sign`, `props_<size>`, `details_<size>`) and on the persistent level
  (`proxy`, `terrain`; a map built before those tags is recognised by mesh folder);
  `-CityProxies=0` never draws the far proxies; `-CityPropShadowBelow=<m>`;
  `-CityNoRays=` and `-CityNoShadow=<family>,...` take a family out of ray tracing or of the shadows
  (photographed fronts: `photofronts`, shop names: `photonames`); `-CityTuneReport=1` only logs. One line per level: `CityRenderTuning: <level> <n> components changed; <family>=<changed>/<found> ...`.
- Cells v2 (2026-11-11, 0.9): `cells.py` also writes the street details of each cell along the
  rue de la Republique (`details.py --focus <cell> --cell=x0,y0,x1,y1`: the street zone clipped to
  the cell box, so nothing twice at a seam; 1 909 in the five street cells, about the street
  map's 1 890). `quarter_slot_mac.sh` and `quarter_build.py` place the furniture and the details
  in each cell level (`place_props.py`, sets `props` and `details`). Budget compensation, on by
  default in the cell levels only (`UGTPCityRenderTuning`): courtyard facades and shop signs end
  at 60 m and 45 m, furniture and detail distances at 60 % (`-CityCellDetailPct=`, 10 to 100), no shadow under 1 m;
  `-CityCellDefaults=0` turns it off, `-CityCull` wins over it, a distance of 0 hides a family.
- Not yet: furniture and details in the cells away from the rue de la Republique, a quarter-wide ground mask, the cell
  levels in the cook list for a package.

## Mansard roofs and the République slice (added 2026-11-12)

The Second Empire blocks of rue de la République end with a zinc mansard, not with more stone
storeys. The LiDAR sees the brisis as near-vertical, so the generator used to stack 7 or 8 stone
storeys up to the eave. `procgen.levels_for()` now ends a Haussmann wall of 19 m or more with a
mansard level of 3.2 m: the stone storeys stop under it and carry the cornice, then one roof
module per bay:

- `dormer` (street side, bays of 2.2 m or more): `SM_Roof_Haussmann_Dormer`, zinc brisis with a
  stone lucarne (window with casement, sill, jambs, lintel, segmental pediment, zinc cheeks).
- `mansard_blank` (court side, narrow bays): `SM_Roof_Haussmann_MansardBlank`, brisis only.

The modules are built by `tools/city/facade_kit/roof_kit.py` (hooked at the end of `kit.py`'s
definitions; it adds the `MI_Roof_Zinc` slot). The brisis leans back by 0.8 m at the eave so the
terrasson of the generated roof meets it. `place_facades.py` puts the cornice on the last stone
storey, under the mansard. The mansard height floats from 2.8 to 3.8 m so that the stone storeys
stay near the nominal 3.3 m: on the slice, upper storeys p10 / median / p90 = 3.07 / 3.30 / 3.53 m.

A shorter slice for the two-week visual target (Bellecour to the Jacobins):

```
python3 tools/city/generate.py --name presqu-ile --focus "Rue de la République" \
  --clip=-80,-570,300,-180 --out republique-tranche
```

`--clip X0,Y0,X1,Y1` keeps the buildings whose centroid is in the box and clips the street axis;
`--out` names the output folder. Result (2026-11-12, cloud machine): 58 buildings, 85 volumes,
3 964 modules of which 270 dormers and 78 blank mansard bays, 86 k triangles, 5.7 s. On the street
side 26 buildings out of 45 get 7 levels (ground floor, entresol, 4 storeys, mansard).

Enterable interiors: `place_facades.py` leaves out the ground bays on the glass front of an interior
of `tools/interiors/*.json` (pivot within 1 m of the frame line y = 0, over the frame width plus
0.5 m; the other sides are blind walls and keep the city facade), so the interior's own glass front
and door show (`tools/city/interior_cutouts.py`; `GTP_INTERIOR_CUTOUTS=0` keeps
them). The shell has no wall behind the facade modules, so nothing else is opened. Fast-food
Bellecour: 9 modules on the place Bellecour front (4 bays and 5 slivers); that front is generated
as a court side today, because the square is not a named road.

Squares and quays: a facade with no road in front used to be a courtyard. Now three rays (normal
and +-35 deg) that run 24 m without meeting a footprint make it a street front named after the
nearest road (`procgen.faces_open_space`). On the République focus, 353 modules (7 buildings)
change to street fronts, on place des Cordeliers, place de la Bourse and place Le Viste; the
fast-food front on place Bellecour gets shopfronts.

## Backdrop and the whole street axis (added 2026-11-12, République slice)

The wide views of the slice (place Bellecour, Pathé, place de la République) ended on the horizon
behind the 45 m street zone. `tools/city/backdrop.py` gives every other BD TOPO building within
600 m of the street axis a closed low-definition volume (walls to the LiDAR eave in the typology
colour, LiDAR-fitted roof, no facade modules), merged per 250 m cell. `regen_city.sh` runs it
after the generation and `import_city.py` places it in the street map (folder City/Backdrop, shell
material, no collision, no distance field, cull tag `proxy`; `GTP_CITY_BACKDROP=0` skips it).
République (2026-11-12, cloud machine): 1 589 buildings, 102 k triangles, 30 meshes, 16 s.

The street axis was the longest merged piece of the street only. Rue de la République is cut by
place de la République, so the axis stopped there: the player start ("Bellecour end") was on the
square and the Bellecour stretch (Unreal Y 24 000 to 53 000) was never on the axis.
`generate.chain_axis` now chains the pieces across gaps of up to 150 m: the axis runs from
Y -50 050 to +52 361 cm. The ground mask is paving (G) along the whole street; asphalt (R) shows
only where car streets cross it.

Two landmarks for the slice (`landmarks.py`): the Pathé Bellecour building (OSM way 82377010) gets
its LiDAR volume, corner tower included (35 m; the generic roof clipped it), and the basin of place
de la République (way 129172257) a new `basin` kind: stone coping 0.45 m from the OSM outline and a
water surface, since the LiDAR sees no volume there. The carousel has no OSM footprint: a `carousel` stand-in (12 m, 6.5 m high) stands on the north
edge of the basin, position estimated from photo V4 (+-10 m, to be set on the top view V0).
Since gate 91 it stands further north, wholly on the square (12 m at gate 91, local 172,-239;
15 m since, local 172,-236: the corner of its box came 1.46 m from a traffic lane): where it was
first put it covered the carriageway of rue Jean de Tournes, the stolen car stood against it at
gates 85 and 86 and the traffic drove into it. The frozen base map still has it at the old place:
the `lanes` step of the prep moves its actor (`lane_clear.LANDMARK_MOVES`, `landmarks_moved` in
the report) and takes out the furniture that stood where it now stands.

## Limits and next steps

1. **Editor test**: `tools/city/unreal/import_city.py` imports the greybox and
   terrain, checks every mesh against its expected bounds before placing
   anything, and builds `/Game/Maps/L_City_RueDeLaRepublique`. Not run yet:
   the editor is busy (rendering, then Tripo import); it needs one slot.
2. Typology rules are heuristics; the Opéra, Hôtel de Ville, Palais de la
   Bourse and churches need hand-made landmarks (0.14+).
3. Façade kit: build the modules of the two main families (haussmann limestone,
   Lyon render) in Blender, then a PCG graph reading `facade_modules.csv`.
4. Roads, pavements and kerbs from Grand Lyon kerb lines; furniture from the
   Grand Lyon tables (with real models) instead of OSM where both exist.
5. Some 2012 ridge lines that the LiDAR still accepts produce steep gables on
   a few narrow buildings; to check against street photos.

## Scanned surfaces (street realism)

`tools/city/surfaces.json` lists the scanned surfaces of the street: Megascans, free on Fab, 2K, kept out of Git. It covers light granite slabs, limestone ashlar, render, kerb, zinc, slate and asphalt, then setts, sidewalks, tiles, grates and decals.

`python tools/city/surfaces_build.py [--ab]` (Windows PC or Mac, no bash; `--ab` also shoots the street without then with the surfaces into `Saved/CityImport/surfaces_ab/`) or `tools/city/unreal/surfaces_mac.sh` runs two headless launches:
1. `import_surfaces.py` finds each surface in the project, either by a folder named after its id or by its Megascans name. It caps the surface at 2K and writes `Saved/CityImport/surfaces.json`.
2. `apply_city_materials.py` then rebuilds the city materials. Its hooks in `gtp_surfaces.py` layer the textures into:
   - the ground, one layer per mask channel, with markings staying procedural;
   - the facade stone and render, as a detail that keeps each building's hue;
   - the roofs.

Without the manifest, or with `GTP_SURFACES=0`, the materials stay procedural.

M1 budget: the ground uses at most 15 texture fetches (grime included, as a texture rather than decal actors), the kit 4 and the shells 6, all through shared samplers. `GTP_SURFACES_LITE=1` keeps only the colour maps.

## The whole of place de la République (added 2026-11-12, République slice)

The 45 m street zone took only the facades of place de la République that stand near the axis of
rue de la République: the east side of the square, the far side of its north edge and the corner
blocks on rue Childebert stayed backdrop volumes, grey in the wide view V4.
`generate.py --also-street NAME[:BUFFER_M]` adds every building whose footprint lies within
BUFFER_M (default 8 m) of the BD TOPO road lines named NAME, after `--clip`, so the far side of
the square is generated even when its centroids fall outside the slice box. 8 m takes the
facades on the square only; from 12 m the back buildings of the blocks and the Grand Hôtel-Dieu
come in. `faces_open_space` then makes the square sides street fronts, so they get shopfronts,
balconies and the mansard.

`regen_city.sh` passes `--also-street "Place de la République"` by default
(`GTP_CITY_ALSO_STREET`, empty to skip). République focus (2026-11-12, cloud machine): 4 more
buildings, 235 in all, 19 341 modules (+337), 417 k triangles (+8 k); the backdrop drops to 1 585
volumes. Slice (`--clip=-80,-570,300,-180`): 6 more buildings, 63 in all, 4 267 modules.

## Street fronts by footprint and a clear start (added 2026-11-13)

The 18d package showed a blind wall at the start: a deep building whose only front is on rue de
la République (BD TOPO 240874130, 12 m east of the start) had its centroid beyond the 45 m zone,
so it stood on the street as a backdrop volume, with no windows and no collision; the demo walk
and the camera went into it. `generate.py --front` (default 14 m) now also takes every building
whose footprint is within 14 m of the focus street lines: 3 on the République focus. The corner
of place Le Viste seen when turning back (240874625) comes in through `--also-street
"Place Le Viste:15"`, which `regen_city.sh` passes by default with place de la République
(`GTP_CITY_ALSO_STREET`, items separated by ";"). Ray check from the start (cloud machine): no
backdrop volume within 150 m all around. République focus: 239 buildings, 20 669 modules,
446 k triangles; backdrop 1 581 volumes.

The player start moves from 8 m to 30 m along the axis (`SPAWN_ALONG_AXIS_CM`, measured along the
polyline): the look-around pan of the demo (±60°) sees kit facades on both sides and the street
is clear for 150 m ahead.
## ZoneGraph for Mass (added 2026-11-12, ADR-0015)

`tools/city/zonegraph.py` turns the driving lanes (`traffic.py`) and the walkways (`pedestrians.py`) into `gen/<focus>/zonegraph/zonegraph.json`: one-way "Car" splines from junction to junction (the pieces of a street chained, junctions linked by a lane under 22 m merged, as City Sample's roads), cut 6 m before each junction, one polygon per junction (tags Car and Intersection) whose points are those cut ends, and two-way "Pedestrian" splines for the walkways (tag Crossing on crossings). `--lanes` and `--walkways` take the clipped tables of `npc_data.py` instead. `run_city_import.sh` then calls `tools/city/unreal/place_zonegraph.py`, which hands the table to the C++ importer `UGTPZoneGraphImport` (module GTPMass) and saves the map: the ZoneGraph is never drawn by hand. `GTP_ZONEGRAPH=0` skips the step; its failures are reported in `Saved/CityImport/zonegraph_report.json`, not fatal, until the first editor runs are clean. To check on the map: `ZoneGraph debug draw` in the editor viewport (Show > ZoneGraph).
