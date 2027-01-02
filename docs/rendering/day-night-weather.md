# Day-night cycle and weather

*French version: [day-night-weather.fr.md](day-night-weather.fr.md)*

Decision: [ADR-0008](../adr/adr-0008-day-night-weather.md). Art values:
[art bible](../art/art-bible.md), sections 3 and 9. Budget:
[ADR-0002](../adr/adr-0002-performance-budget.md).

## 1. Principle

The C++ world subsystem `UGTPEnvironmentSubsystem`
(`Source/GranTheftPraline/*/GTPEnvironmentSubsystem.*`) drives the lighting
**at run time**. No map is edited: it reuses the map's sun, sky, fog and
clouds, and adds its own components on a transient `GTP_Environment` actor
(moon, post-process, rain layer, night lights, Saone mist). A map without a
directional light is left alone; `-NoEnvironment` gives back the authored
lighting (the map's EV100 14 lock is the fallback).

All settings live in `Config/DefaultGame.ini`, section
`[/Script/GranTheftPraline.GTPEnvironmentSubsystem]`.

## 2. Time, sun and moon

- Sun position: NOAA equations (about 0.1 degree); moon: truncated series
  (about 1 degree) with its phase. Observer: 45.7597 N, 4.8320 E (place
  Bellecour).
- Lyon local time with European daylight saving (last Sunday of March and
  October at 01:00 UTC).
- Start: 15 October 2026, 2 pm (autumn, bible 3.3). Default speed 30: a day
  lasts 48 minutes.
- The sun only turns in 0.1 degree steps to keep the virtual shadow map
  cache; it stops casting shadows below the horizon and switches off below
  −10 degrees. The moon (no shadows, atmosphere light 1) takes over below −4,
  at 0.4 lux × phase × (1 − 0.85 × clouds).

## 3. Exposure

Histogram, EV100 bounds computed continuously: a target from the sun
elevation (`ExposureCurve`) plus the weather offset, ± 0.5 EV (more in the shade by day, below). Unbound
post-process component, priority 1000, above the map's volume. Adaptation 2
EV/s towards bright, 1 EV/s towards dark.

| Bible state | Sun | Target | Bible range |
| ---- | ---- | ---- | ---- |
| Noon (21 June, 1:30 pm) | 67.6° | 14.5 | 13.5 – 15 |
| Golden hour (15 Oct, 6:15 pm) | about 6° | 11.5 | 10 – 12.5 |
| Rain (9 Nov, 11 am) | 24.7° | 13.45 − 2.4 = 11.05 | 10.5 – 12.5 |
| Night (15 Jan, 10 pm) | −48° | 3.5 | 2 – 6 |

White balance 6500 K by day, 5400 K at night (warm without turning sepia).
Saturation follows the weather (0.8 in the rain). `tools/environment/environment_model.py`
redoes these computations outside Unreal and the tests check every state against the bible.

### A shaded street by day

By day the eye may open further below the target, `ExposureShadeRange` (2.5 EV), and local exposure keeps less of
the contrast between large sunlit and shaded areas: `DayShadowContrast` 0.65, `DayHighlightContrast` 0.7, against
0.8 at night. No GPU cost: both passes already ran.

Why (23 December): on the shaded pavement of rue Édouard-Herriot at 2 pm, in clear weather, the ground was at about
30 of 255 and the player a silhouette, with or without the photographed fronts. The average of the picture was 2.4 EV
under middle grey, and the eye was held at 1 EV. The light itself is right: about ten to one from sun to shade.

Criterion, 1080p, 15 October 2 pm, clear, mean grey level (0 to 255):

1. shaded pavement along block 120, lower third of the picture: 50 or more on the paving (26 to 32 before), 40 or more
   where dark asphalt fills it (19 to 20 before), and the player's clothes stand apart from the ground;
2. sunlit side of the same pictures: less than 1 % of the pixels above 245, letters of the signs still legible;
3. open, sunlit views (place Bellecour, Rolex): less than 20 levels from the picture before;
4. night: less than 3 levels from the picture before; frame rate unchanged;
5. from sun to shade and back on foot: no visible pumping.

Worked out from the captures of the game, not yet seen in it: 52 to 60 on the paving, 42 on the asphalt, 0.1 % of
burnt pixels; with 2.5 EV, 62 to 71 and 51. To try other values on one build (not Shipping):
`-ini:Game:[/Script/GranTheftPraline.GTPEnvironmentSubsystem]:ExposureShadeRange=2.5`.

### A street in the rain by day

`DaySunGain` and `DaySkyGain` of a weather multiply the sun and the sky light by day only (faded out with the sun between
6 degrees over the horizon and 6 under): Rain 5 and 2.3, Storm 3.2 and 2.3, the others 1. `-RainSun=X -RainSky=X` try other values
for both on any build, Shipping included; 1 and 1 give the picture from before.
`-RainWet=X` (0 to 1, default 1) tries less of the darkening and shine of wet surfaces: soaked, their colour is multiplied by 0.55
(`WET_DARKEN` in `tools/environment/unreal/gtp_weather.py`), at 0.5 by 0.78. The puddles stay.

Why (27 December): at 2 pm in the rain the streets round rue Émile-Zola were darker than at 10 pm, median grey 28 to 30 of 255
against 46 to 86, walls and passers-by nearly black, the shop windows alone at 210. The sun at 0.1 also dims the sky, and the sky
light took 0.7 of that: 7 % of a clear day's light. The eye could not make up for it, Rain's target being held 1.3 EV above
Overcast's by the bible's range. The soft sun that was left had been cut by six on 25 December with the clouds' shadow. The light is
raised rather than the eye opened, which would burn the windows: they keep their level.

The sun's gain also whitens the sky seen in the street and its reflection on wet paving; the sky's does not touch the sky seen, but
its reflections. Criterion, 2 pm, rain: median grey of the picture 70 or more and above the same view at 10 pm in the rain, shop
windows no brighter than before, clear weather and night unchanged.

Seen in the game on 2 January 2027, mean brightness of the picture at 2 pm in the rain, of 255:

| View | 2.5 and 1.4 | 4 and 1.9 | 5 and 2.3 | 10 pm |
|---|---|---|---|---|
| rue Émile-Zola, whole | 68 | 86 | 97 | 66 |
| rue Émile-Zola, paving | 63 | 76 | 84 | 63 |
| way into the square | 88 | 112 | 118 | 98 |
| shop windows and ground | 61 | 70 | 80 | 87 |

2.5 and 1.4, worked out from older captures, were not enough. 5 and 2.3 are the values since: 0.17 % of white pixels at most, as
before. Storm was raised by as much.

Side by side the same day, heavy weather was the brighter one: the eye makes up for what light is missing. `DayDim` of a weather
takes its share off the picture itself, by day only, after the eye has settled: Rain 0.5 EV, Storm 0.9, the others 0. Inside a
building there is none. `-RainDim=X` tries another value for both, 0 gives the picture from before. Mean brightness at 2 pm, the last
two columns reckoned on the pictures through the film curve, not seen in the game when written:

| View | Overcast | Rain, before | Storm, before | Rain, 0.5 EV | Storm, 0.9 EV |
|---|---|---|---|---|---|
| rue Émile-Zola, whole | 81 | 97 | 98 | 79 | 68 |
| rue Émile-Zola, paving | 82 | 84 | 92 | 67 | 63 |
| way into the square | 105 | 115 | 119 | 97 | 88 |
| shop windows and ground | 80 | 83 | 88 | 66 | 58 |

Two views of Storm then go under their night (98 and 87), which warm lamps and windows light: no more than 1 EV.

### Lens of the picture

The same post-process component carries the lens of the art bible (section 9, a sober photo
lens): bloom 0.3 by day and 0.45 with the city lights on, vignette 0.2, motion blur 0.3 capped
at 2 % of the screen width, no lens flare, no chromatic aberration, and a little sharpening in
the tonemapper (`r.Tonemapper.Sharpen` 0.4) for what the temporal upscaling softens. Before it
the map's volume gave bloom 0.2 and vignette 0.25, and the motion blur was the engine's own
(0.5, 5 %): the gate 69 video smeared the trees and the passers-by as soon as the camera turned.

The motion blur follows the camera's own speed, whoever carries it: the walking values up to
50 km/h, then up to 0.45 and 3 % at 110 km/h ("more marked when driving fast"). A camera moved
by more than 400 km/h in one frame (respawn, cut) is not counted. The rules are in
`GTPPictureLens.h`, without engine types, and `tools/environment/picture_lens_test.cpp` holds
them to the bible's values in CI. Settings: `bLens` and `Lens*` in the
`GTPEnvironmentSubsystem` section of `DefaultGame.ini`. At start a `picture lens: on | ...`
line gives the values in use. No colour grading: the bible keeps the engine's filmic tonemapper
and lets only the white balance move.

## 4. Night

- **Lights**: `Content/Environment/Data/NightLights.csv`, written by
  `tools/environment/build_night_lights.py` (not in Git, OpenStreetMap
  positions): one point light per W1-04 street lamp (lantern at 4.10 m,
  3500 lm, 3000 K, 18 m radius), one rect light per shop front (2.60 m high,
  60 cm in front of the facade, tilted 25 degrees down, 1200 lm, 4000 K, 9 m
  radius), one W14-43 wall sconce when the street dressing adds them. Map
  actors tagged `GTP_StreetLight` or `GTP_ShopLight` are added.
- **Budget**: every 0.2 s only the N lights nearest to the camera are on
  (lights behind count 2.5 times farther), the nearest shadow-capable ones
  cast shadows, with a fade over the last fifth of the range.

  | Profile | Lights | Shadowed | Range | Volumetric fog |
  | ---- | ---- | ---- | ---- | ---- |
  | m1 | 64 | 4 | 90 m | no |
  | fidelity | 96 | 6 | 120 m | yes |
  | ultra | 160 | 12 | 150 m | yes |

- **Cars**: every vehicle (traffic, police, the player's) gets two headlights
  (5000 K, 32 degree cone, 35 m range) and a red tail light, never shadowed. The
  headlights are soft (`GTPHeadlightLogic.h`): 30 lux a lamp, flat near the car,
  out at 35 m, instead of 12,000 cd and the inverse square, which gave 2,700 lux at
  3 m and burnt the ground and the legs. `-SoftHeadlights=0` gives those back,
  `-HeadlightLux=N` tries another strength. So is the tail light: 3 lux, 15 when
  braking, instead of 40 and 200 cd, which painted a back one metre away bright red
  (`-SoftTailLights=0`, `-TailLightLux=N`); at night only the `MaxLitCars` nearest cars are lit (m1: 4,
  fidelity: 6, ultra: 10).
- **Clouds**: quality per profile (`bVolumetricClouds`, `CloudSampleScale`,
  `bCloudShadows`, `bDriveCloudCoverage`). Volumetric clouds cost about 12 ms
  GPU in m1 (measured 2026-11-10, much less since the light function shadow).
  Since 2026-11-12 the weather drives their coverage in m1 too (overcast showed a
  blue sky); `-DriveClouds=0` for A/B, and the status file lists which coverage
  parameter the map's cloud material has (`cloud_coverage_params`). Per weather, `CloudSampleScale` multiplies the profile's,
  and `bCloudDomeWhenOvercast` shows the 2D dome instead of the volumetric
  clouds in overcast, rain, storm and fog (`bPreferCloudDome`). Cheap fallback: `bCloudDome` turns the volumetric clouds
  off and shows an unlit 2D cloud dome around the camera (`M_CloudDome`,
  coverage `Cloudiness`, luminance matched to the exposure through
  `CloudLuminance`).
- **Cheap cloud shadows**: `bCloudShadowLightFunction` (off by default) puts the
  `M_CloudShadowLF` light function on the sun: two octaves of drifting noise on
  the ground plane, coverage from `Cloudiness`, a shadowed spot keeps 25 % of the
  sun. It replaces the volumetric cloud shadow map (8.6 ms of the 12 ms of the
  clouds on the M1): expected cost 0.3 to 0.5 ms, to be confirmed on the bench.
  A/B in one command: `tools/environment/sky-ab-test-mac.sh <build_dir>`
  (bench frame times and stills per mode, `index.html` side by side).
  The light function follows the weather: `CloudShadowCoverage`, `CloudShadowStrength`
  and `CloudShadowMean` of each preset (cvar overrides `gtp.CloudShadowLF.Mean`,
  `.Strength`, `.Coverage`, `.Contrast`). They are calibrated by image luminance against
  the volumetric shadow, exposure untouched: `tools/environment/calibrate-cloud-shadow-mac.sh
  <build_dir>` (target ±3 of the reference at noon and in the rain).
- **Night clouds**: below `NightCloudSunElevation` (−4°, the moon lights the clouds) a
  budget can show the 2D dome (`bCloudDomeAtNight`) or scale the cloud samples
  (`NightCloudSampleScale`); A/B: `-NightClouds=volumetric|dome|half`. Night light budget
  overrides: `-NightLights=N`, `-NightShadows=N`, `-NightDistance=cm`, `-LitCars=N`.
  The light of a shop window is an unseen panel 60 cm before it: the window across the street showed it as a sharp white
  rectangle (Gerard Darel, rue Émile-Zola, 26/12). Only 5 % of its light goes into what shines; the pavement and the walls
  keep all of it. `-ShopGloss=1`: as before.
  Mac measurement in one command: `tools/environment/slot-night-mac.sh` (`MODE=clouds`).
  Measured on the M1 (2026-11-11): at night the volumetric clouds are close to invisible
  (0.9/255 mean image difference without them) but cost 4 ms at p50 and 24 ms at p95.
  Without the dome assets, `bCloudDomeAtNight` hides the clouds instead of keeping them.
  At night the dome is dimmed and tinted by `CityLights`. `-Sky=` and `-NightClouds=` keep
  their last occurrence on the command line. The status file gives `cloud_mode_applied`.
  m1 default since 2026-11-11: half the cloud samples at night (`NightCloudSampleScale` 0.5),
  ramped from +5° to −1° of sun (`NightCloudRampStart`, `NightCloudSunElevation`): same
  mean luminance, −10 ms p95 fixed and −12.6 ms on the night route. `-NightClouds=full` gives
  the 0.3 behaviour; `MODE=compare` of slot-night-mac.sh takes the before/after images.
- **Car signals**: on the lit cars (`MaxLitCars`), brake lights (tail light × `BrakeLightBoost`),
  reverse light and turn indicators (amber, 1.5 Hz) share one extra small light per car. The
  drivers have no indicator stalk: a turn is read from the steering at town speed and held
  1.2 s (`GTPCarSignalLogic.h`, tested outside Unreal by `tools/environment/car_signals_test.cpp`).
  Inputs come from the Chaos movement component by reflection. `-CarSignals=0` switches off.
- **Status file**: at start (and on `gtp.EnvStatus`) the system writes
  `Saved/Environment/status.txt` (or `-EnvReport=<path>`): profile, sky switches, light
  function `loaded`/`missing`/`off`, its values and `Describe()`. Shipping writes no log.
- **Switch-on**: between +2 and −4 degrees of sun (earlier under cloud).
- **Emissives**: `EmissiveScale` in `MPC_Environment` goes from 1 to 20 at
  night; shop window and sign materials multiply by it.
- **Sky**: the fog takes an orange city tint at night.

## 5. Weather

Six states blended over 60 s; the automatic weather draws one every 3 game
hours, weighted for a Lyon autumn.

| State | Clouds | Sun | Fog | Rain | EV | Weight |
| ---- | ---- | ---- | ---- | ---- | ---- | ---- |
| Clear | 0.15 | 1 | 0.005 | 0 | 0 | 3 |
| Cloudy | 0.55 | 0.7 | 0.008 | 0 | −0.7 | 3 |
| Overcast | 0.95 | 0.15 | 0.02 | 0 | −2.2 | 2 |
| Rain | 1 | 0.1 | 0.035 | 0.7 | −2.4 | 2 |
| Storm | 1 | 0.06 | 0.05 | 1 | −3 | 0.5 |
| Fog | 0.7 | 0.35 | 0.12 | 0 | −1.5 | 1 |

- **Wet ground**: `Wetness` rises with the rain (about 40 s at rain 1) and
  dries in about 7 min; `Puddles` follows above 0.55. The material
  generators (city, prop import, street dressing) call
  `tools/environment/unreal/gtp_weather.py` `add_weather(mat, roles)` at the
  end of their graph: albedo darker (× 0.55) and roughness 0.12 with
  `Wetness` (less on walls), puddles on flat ground (roughness 0.03, 6 m
  noise), emissive × `EmissiveScale`. The wet look thus survives every
  regeneration; the collection and the puddle texture are created on first
  use. Until then, `GTP_ENV_WET=on` adds the same nodes to the
  existing materials (`M_City_Ground`, `M_City_Shell`, `M_City_Kit`,
  `M_Master_Surface`, `M_Sign_Fascia`), once per material.
- **Rain**: 22,000 falling lines (`GTPRainDrops.h`, material `M_RainDrops`), one
  thin quad a drop, placed by the graphics card in a box of 24 × 24 × 16 m that
  follows the camera. A drop falls in the world, leans when the player drives,
  is one to three pixels wide wherever it is, and fades before it changes side
  of the box; none within 1 m of the camera (1.8 m inside a car). Its light is
  added to the picture (sky, plus the street lamps), so that it never darkens
  what is behind. The number of lines follows the rain of the state.
  The first rain was a lit translucent cylinder with a texture whose texel was
  about 10 cm wide: streaks 10 to 30 cm wide, grey, soft as flakes. It comes back
  with `-RainLines=0`, or by itself when `M_RainDrops` is missing (run
  `setup-environment-win.ps1` or `-mac.sh`; `GTP_ENV_ONLY=rain` makes these two
  materials again and saves nothing else). `-RainDrops=N`, `-RainStrength=X`
  (0.6); `-RainLate=1` draws the lines after the upscaler, if it trails them.
  Log: "rain: ...". Rules and shader bodies are run by
  `tools/environment/rain_drops_test.cpp`, which also draws a picture.
  Written on 26/12/2026, neither compiled nor seen in the game at that date.
  Known limit: it also rains under a porch or an awning, as before.
- **Saone mist**: six local fog volumes along the Presqu'ile quays
  (`RiverFogCentres`, about 50 m accuracy, to be refitted on the extended
  map), weighted by the state plus the morning mist (5 to 10 am, peak at
  7:30, October to March).

## 6. Commands

Command line: `-TimeOfDay=22 -Date=2027-01-15 -Weather=Rain -TimeScale=0`
(0 freezes time for measurements), `-Ambience=<noon|golden|dusk|night|rain|night-rain|fog>`
(frozen test ambience, defined in `Ambiences`), `-CloudShadows=0` (no cloud shadows, exposure compensated by
`NoCloudShadowExposureOffset` EV), `-CloudDome=1` (2D cloud dome instead of the volumetric clouds, 0 = never),
`-Sky=volumetric|lightfunction|cheap` (sets the three sky switches for A/B), `-CloudShadowLF=0/1` (light function cloud shadow),
`-Lens=0` (the lens as the map's volume and the engine set it, for an A/B picture),
`-DayNight=0` or `-NoEnvironment` (switches the system off). At start a `daynight: on | ...` or `daynight: off` line goes to stdout, Shipping included.

Unattended chain: `tools/environment/setup-environment-mac.sh` (non-zero
exit on error, JSON report), then packaging, then
`GAME_ARGS="-Ambience=night" tools/build/test-build-mac.sh` or
`tools/environment/measure-ambiences-mac.sh`.

Console (not in Shipping): `gtp.Time 18.25`, `gtp.Date 2026-06-21`,
`gtp.TimeScale 600`, `gtp.Weather Rain 30`, `gtp.EnvStatus`.

## 7. Setup on the Mac and measurement

1. `tools/environment/setup-environment-mac.sh` (after the city import): the
   lights file, `MPC_Environment`, procedural textures, rain, wet materials only with `GTP_ENV_WET=on`.
   Report `Saved/Environment/setup_report.json`, with the cloud material
   parameters to copy into `CloudCoverageParameters`.
2. Build and package (`tools/build/package-mac.sh`).
3. `tools/environment/measure-ambiences-mac.sh <version>`: seven frozen
   ambiences (noon, golden hour, dusk, night, rain, rainy night, fog), 120 s
   of frame times and a 20 s film each, table
   `Builds/<version>/evidence/ambiences-<date>.md`.

Criteria (m1 profile): p95 ≤ 42 ms in every ambience; night ≤ 3 ms GPU over
day; rain ≤ 1 ms; daytime clouds, sky and fog ≤ 1.5 ms (budgets from the
optimisation work, to be confirmed).

## 8. Known limits

- No splashes or run-off yet, no rain sound, no dynamic water reflections;
  rain falls through awnings.
- The coverage parameter names of the native cloud material must be checked
  on the Mac (report of step 1).
- No glowing lamp heads (emissive) until the W1-04 model has a separate glass
  material.
