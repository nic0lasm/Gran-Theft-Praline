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
| `batiments.json` | Collision prisms `{id, ring: [[x, z]…], y0, y1, yMax}`: one per 2018 roof facet (so height steps and courtyards stay separate), y0 ground, y1 eaves, yMax ridge | Licence Ouverte |
| `toits.json` | The same facets as 3D roofs: `toit` = vertices `[x, z, y]`, `murs[i]` = where the wall under edge i → i+1 comes down to (`"sol"`, a height when it stands on a lower roof, `null` when shared with a roof as high); `sol`, `egout`, `faite`, `parcelle`, `plat` | Licence Ouverte |
| `mnt.f32` + `mnt.json` | Ground height grid (float32 little-endian, y of each cell centre) | see `mnt.json` |
| `sol.png` + `sol.json` | Ground map, one code per 1 m cell (codes in `sol.json`): carriageway, sidewalk, pedestrian street, Bellecour gravel, lawn, park, quay, traffic island, building, courtyard, water, bridge carriageway and sidewalks, footbridge, railway | Licence Ouverte |
| `index.json` | Frame, zone, files, counts, sources | — |

More layers (street axes and carriageways, rivers and bridges, trees, street
furniture, transport, addresses, then shops and traffic lights from
OpenStreetMap in a separate ODbL file) are added zone by zone.

## How the ground map is made

1. The Métropole's urban blocks (`fpcilot`) are bounded by the facades: what
   lies between them is street space.
2. The surveyed kerbs (`fpcbordchaussee`) split the street space; a piece is
   carriageway when a carriageway section of the Métropole's road register
   (`pvochausseetrottoir`, with its width) runs through it, and only within
   that width plus 1.75 m on each side, so a gap in the kerbs cannot turn a
   sidewalk into road. The rest is sidewalk.
3. Street space along a street axis open to pedestrians only (`adraxevoie`,
   `typecirculation`) is pedestrian paving; street space more than 22 m from
   any street axis is quay or esplanade.
4. Place Bellecour (Métropole parks) is gravel, the other parks are park
   ground, BD TOPO vegetation is lawn; rivers (`fpcplandeau`) are water,
   bridges (`fpcpont`) over them are decks, split into carriageway and 3 m
   sidewalks (footbridges under 9 m wide stay pedestrian).
5. Buildings are the 2018 roof facets; sidewalk enclosed by buildings is
   courtyard.

## Licences and credits

- Métropole de Lyon and SYTRAL Mobilités open data (data.grandlyon.com):
  Licence Ouverte 2.0. Credit "Métropole de Lyon", "SYTRAL Mobilités".
- IGN BD TOPO and LiDAR HD: Licence Ouverte Etalab 2.0. Credit "IGN".
- OpenStreetMap: ODbL 1.0, only in the files named `osm*.json`, which are
  themselves a database under ODbL. Credit "© OpenStreetMap contributors".
