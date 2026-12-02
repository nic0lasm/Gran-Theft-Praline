# Lyon as it is: real city data for the game

Every position in these files is surveyed, not drawn: the street space,
the buildings, the trees, the street furniture, the shops and the traffic
lights of Lyon, taken from open data and converted into the game frame. The
engine (rendering, physics, AI) reads them; nothing here is hand-placed.

Regenerate a zone:

```bash
python3 tools/city/fetch.py --name lyon --bbox 45.7440,4.8150,45.7720,4.8500 --skip-lidar
python3 tools/city/web_export.py --name lyon --zone -500,200,300,1000 \
    --out assets/geo/lyon-reel/bellecour
```

and the whole Presqu'île with the Saône and Rhône banks (from the Croix-Rousse
slopes to Perrache):

```bash
python3 tools/city/web_export.py --name lyon --zone=-760,-900,900,1750 \
    --out assets/geo/lyon-reel/presqu-ile
```

(`pip install -r tools/city/requirements.txt` first.) `index.json` in each
zone folder lists its files, their counts, sources, licences and date.

## Frame

- **x** = Lambert-93 E − 842 498 (metres, east), **z** = −(N − 6 519 809)
  (metres, south), **y** = altitude NGF − 167.8 (metres, up).
- Same origin as `tools/city` (`assets/geo/processed/presqu-ile/manifest.json`).
  The Louis XIV statue on place Bellecour stands at about x −102, z 578.
- Grids (`sol.png`, `mnt.f32`) share their extent and step, given in their
  `.json`: row 0 is the north edge (z0), column 0 the west edge (x0).

## Files of a zone

| File | Content | Licence |
|------|---------|---------|
| `batiments.json` | Collision prisms `{id, ring: [[x, z]…], y0, y1, yMax}`: one per roof facet of the Métropole's latest roof survey (`fpctoit`; so height steps and courtyards stay separate), y0 ground, y1 eaves, yMax ridge | Licence Ouverte |
| `toits.json` | The same facets as 3D roofs: `toit` = vertices `[x, z, y]`, `murs[i]` = where the wall under edge i → i+1 comes down to (`"sol"`, a height when it stands on a lower roof, `null` when shared with a roof as high); `sol`, `egout`, `faite`, `parcelle`, `plat` | Licence Ouverte |
| `mnt.f32` + `mnt.json` | Ground height grid (float32 little-endian, y of each cell centre) | see `mnt.json` |
| `sol.png` + `sol.json` | Ground map, one code per 1 m cell (codes in `sol.json`): carriageway, sidewalk, pedestrian street, Bellecour gravel, lawn, park, quay, traffic island, building, courtyard, water, bridge carriageway and sidewalks, footbridge, railway | Licence Ouverte |
| `voirie.json` | Streets: `surfaces` (polygons `{ext, trous}` of carriageway, sidewalk, traffic island, pedestrian paving, gravel, lawn, park, courtyard, water, made from `sol.png`); `troncons` (carriageway sections: name, direction, lanes, width, bus lane, bus lines, speed limit, surface, sidewalk widths, `pts`); `axes` (named street centre lines, kind of traffic); `bordures` (surveyed kerbs); `couloirs_bus`, `amenagements_cyclables`, `murs`, `marches`, `rails_tram` | Licence Ouverte |
| `fleuves.json` | Rivers: water `surfaces`, `berges`, `parapets` (banks minus the bridges), `ponts` (footprint and deck over the water), `piles`, `axes` (centre lines, last point downstream) | Licence Ouverte |
| `arbres.json` | Every tree of the Métropole's register (species, genus, French name, height, crown diameter, trunk height, girth, year planted, pruning form, foot), then every other trunk of the PCRS survey in parks, squares and courtyards (`source: "pcrs"`, only `feuillage`: broadleaf or conifer) | Licence Ouverte |
| `facades.json` | PCRS survey: `facades` (wall lines at street level, under the roof edges), `saillies` (balconies, porches, canopies), `superstructures` (footprints of the structures on the roofs) | Licence Ouverte |
| `mobilier.json` | Street furniture by category (bins, bike racks, Vélo'v, shelters and Mupi, glass and compost containers, toilets, drinking fountains, taxi ranks, EV chargers, disabled parking, car parks, defibrillators, metro entrances, TCL stops, Ville de Lyon delivery, motorbike and disabled bays…), each `{x, z, y, ry}`, `ry` facing the nearest carriageway (0 = +z, π/2 = +x) | Licence Ouverte |
| `transports_et_marches.json` | Open-air markets with their days, metro and tram lines | Licence Ouverte |
| `adresses.json` | House numbers on the facades: number, street, angle of the plate, BAN id | Licence Ouverte |
| `osm.json` | From OpenStreetMap: `commerces` (shops, cafés, restaurants, services: name, brand, type, hours, address, `entree` = the point on the facade with its outward normal), `feux` (traffic lights; `feux[]` = one pole per kerb with `ry` facing the traffic it serves), `passages_pietons` (crossings with their two kerb ends `a`, `b`), `objets` (street lamps, benches, bollards, hydrants, cameras, Morris columns, artworks, clocks… by kind), `ponts_noms` | ODbL |
| `index.json` | Frame, zone, files, counts, sources | — |
| `osm_terrasses.json` | Café and restaurant terraces (`tools/city/terraces.py`): `emprises` = outlines mapped in OpenStreetMap; `declarees` = establishments with outdoor seating, the terrace laid in front of the entrance (6 m wide, as deep as the sidewalk allows leaving 1.40 m free), `estimee: true`. The Ville de Lyon's terrace permits are not open data | ODbL |
| `ecarts.json` | Cross-check of the sources (`tools/city/cross_check.py`): OSM trees and furniture the Métropole lacks and the reverse, buildings built or demolished since 2018, IGN establishments missing from OSM, street names missing from OSM | ODbL |

`osm_lieux.json` (beside the zone folders) places the game: the spawn on rue
de la République between the Fnac and the McDonald's, and each interior of the
game at its real address (real shops at their OpenStreetMap position, fictional
places in real buildings of the address register, generic interiors by shop
type). ODbL.

## How the ground map is made

1. The Métropole's urban blocks (`fpcilot`) are bounded by the facades: what
   lies between them is street space.
2. The surveyed kerbs (`fpcbordchaussee`) split the street space; a piece is
   carriageway when a carriageway section of the Métropole's road register
   (`pvochausseetrottoir`, with its width) runs through it, and only within
   that width plus 1.75 m on each side, so a gap in the kerbs cannot turn a
   sidewalk into road. Within 2.5 m of a facade and outside the recorded
   width, it is sidewalk (narrow streets whose kerbs are not surveyed). The
   rest is sidewalk.
3. Street space along a street axis open to pedestrians only (`adraxevoie`,
   `typecirculation`) is pedestrian paving; street space more than 22 m from
   any street axis is quay or esplanade.
4. Place Bellecour (Métropole parks) is gravel, the other parks are park
   ground, BD TOPO vegetation is lawn; rivers (`fpcplandeau`) are water,
   bridges (`fpcpont`) over them are decks, split into carriageway and 3 m
   sidewalks (footbridges under 9 m wide stay pedestrian).
5. Buildings are the latest roof facets; sidewalk enclosed by buildings is
   courtyard.

## Licences and credits

- Métropole de Lyon and SYTRAL Mobilités open data (data.grandlyon.com):
  Licence Ouverte 2.0. Credit "Métropole de Lyon", "SYTRAL Mobilités".
- IGN BD TOPO and LiDAR HD: Licence Ouverte Etalab 2.0. Credit "IGN".
- The Métropole's benches and ornamental fountains are copied from
  OpenStreetMap, so they are only in `osm.json`.
- OpenStreetMap: ODbL 1.0, only in the files named `osm*.json`, which are
  themselves a database under ODbL. Credit "© OpenStreetMap contributors".
