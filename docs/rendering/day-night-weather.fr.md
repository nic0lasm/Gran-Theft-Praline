# Cycle jour/nuit et météo

*Version anglaise : [day-night-weather.md](day-night-weather.md)*

Décision : [ADR-0008](../adr/adr-0008-day-night-weather.fr.md). Valeurs
artistiques : [bible artistique](../art/art-bible.fr.md), sections 3 et 9.
Budget : [ADR-0002](../adr/adr-0002-performance-budget.fr.md).

## 1. Principe

Le sous-système de monde C++ `UGTPEnvironmentSubsystem`
(`Source/GranTheftPraline/*/GTPEnvironmentSubsystem.*`) pilote l'éclairage
**à l'exécution**. Aucune map n'est modifiée : il reprend le soleil, le ciel,
le brouillard et les nuages de la map, et ajoute ses propres composants sur un
acteur transitoire `GTP_Environment` (lune, post-traitement, couche de pluie,
lumières de nuit, brumes de Saône). Une map sans lumière directionnelle n'est
pas touchée ; `-NoEnvironment` rend l'éclairage d'origine (la fixation EV100 14
de la map sert de repli).

Tous les réglages sont dans `Config/DefaultGame.ini`, section
`[/Script/GranTheftPraline.GTPEnvironmentSubsystem]`.

## 2. Temps, soleil et lune

- Position du soleil : équations NOAA (≈ 0,1°) ; lune : série tronquée
  (≈ 1°) avec sa phase. Observateur : 45,7597 N, 4,8320 E (place Bellecour).
- Heure locale de Lyon avec heure d'été européenne (dernier dimanche de mars
  et d'octobre à 1 h UTC).
- Départ : 15 octobre 2026, 14 h (automne, bible 3.3). Vitesse par défaut
  30 : une journée dure 48 minutes.
- Le soleil ne tourne que par pas de 0,1° pour garder le cache des ombres
  virtuelles ; il cesse de projeter des ombres sous l'horizon et s'éteint
  sous −10°. La lune (sans ombre, lumière d'atmosphère 1) prend le relais
  sous −4°, à 0,4 lux × phase × (1 − 0,85 × nuages).

## 3. Exposition

Histogramme, bornes EV100 calculées en continu : cible selon la hauteur du
soleil (courbe `ExposureCurve`) plus le décalage de la météo, ± 0,5 EV (davantage à l'ombre le jour, plus bas).
Composant de post-traitement non borné, priorité 1000, au-dessus du volume de
la map. Adaptation 2 EV/s vers le clair, 1 EV/s vers le sombre.

| État de la bible | Soleil | Cible obtenue | Plage de la bible |
| ---- | ---- | ---- | ---- |
| Midi (21 juin, 13 h 30) | 67,6° | 14,5 | 13,5 – 15 |
| Heure dorée (15 oct., 18 h 15) | ≈ 6° | 11,5 | 10 – 12,5 |
| Pluie (9 nov., 11 h) | 24,7° | 13,45 − 2,4 = 11,05 | 10,5 – 12,5 |
| Nuit (15 janv., 22 h) | −48° | 3,5 | 2 – 6 |

Balance des blancs 6500 K le jour, 5400 K la nuit (chaude sans virer au
sépia). Saturation selon la météo (0,8 sous la pluie). `tools/environment/environment_model.py`
refait ces calculs hors Unreal et les tests vérifient chaque état contre la bible.

### Une rue à l'ombre en plein jour

De jour, l'œil peut s'ouvrir plus loin sous la cible, `ExposureShadeRange` (2,5 EV), et l'exposition locale garde moins de
contraste entre les grandes zones au soleil et à l'ombre : `DayShadowContrast` 0,65 et `DayHighlightContrast` 0,7, contre
0,8 la nuit. Aucun coût pour la carte graphique : les deux passes tournaient déjà.

Pourquoi (23 décembre) : sur le trottoir à l'ombre de la rue Édouard-Herriot, à 14 h par temps clair, le sol était à
environ 30 sur 255 et le héros en silhouette, avec ou sans les façades photographiées. La moyenne de l'image était 2,4 EV
sous le gris moyen, et l'œil était bloqué à 1 EV. La lumière elle-même est juste : environ dix pour un du soleil à l'ombre.

Critère, 1080p, 15 octobre 14 h, temps clair, niveau de gris moyen (0 à 255) :

1. trottoir à l'ombre le long de l'îlot 120, tiers bas de l'image : au moins 50 sur les dalles (26 à 32 avant), au moins 40
   là où l'asphalte sombre le remplit (19 à 20 avant), et les vêtements du héros se détachent du sol ;
2. côté au soleil des mêmes images : moins de 1 % de pixels au-dessus de 245, lettres des enseignes toujours lisibles ;
3. vues dégagées au soleil (place Bellecour, Rolex) : moins de 20 niveaux d'écart avec l'image d'avant ;
4. nuit : moins de 3 niveaux d'écart avec l'image d'avant ; images par seconde inchangées ;
5. du soleil à l'ombre et retour, à pied : pas de variation de lumière qui se remarque.

Calculé à partir des captures du jeu, pas encore vu dedans : 52 à 60 sur les dalles, 42 sur l'asphalte, 0,1 % de pixels
brûlés ; avec 2,5 EV, 62 à 71 et 51. Pour essayer d'autres valeurs sur une même version (pas en Shipping) :
`-ini:Game:[/Script/GranTheftPraline.GTPEnvironmentSubsystem]:ExposureShadeRange=2.5`.

### Une rue sous la pluie en plein jour

`DaySunGain` et `DaySkyGain` d'une météo multiplient le soleil et la lumière du ciel, de jour seulement (fondu entre 6 degrés
au-dessus et 6 au-dessous de l'horizon) : Rain 5 et 2,3, Storm 3,2 et 2,3, les autres 1. `-RainSun=X -RainSky=X` essaient d'autres
valeurs pour les deux sur n'importe quelle version, Shipping comprise ; 1 et 1 rendent l'image d'avant.
`-RainWet=X` (0 à 1, 1 par défaut) essaie moins d'assombrissement et de brillance des surfaces mouillées : trempées, leur couleur est
multipliée par 0,55 (`WET_DARKEN` dans `tools/environment/unreal/gtp_weather.py`), à 0,5 par 0,78. Les flaques restent.

Pourquoi (27 décembre) : à 14 h sous la pluie, les rues autour de la rue Émile-Zola étaient plus sombres qu'à 22 h, gris médian de
28 à 30 sur 255 contre 46 à 86, murs et passants presque noirs, seules les vitrines à 210. Le soleil à 0,1 assombrit aussi le ciel, et
la lumière du ciel en prenait 0,7 : 7 % de la lumière du beau temps. L'œil ne pouvait pas compenser, la cible de Rain étant tenue
1,3 EV au-dessus de celle d'Overcast par la fourchette de la bible. Le peu de soleil diffus restant avait été divisé par six le 25
décembre avec l'ombre des nuages. La lumière est remontée plutôt que l'œil ouvert, ce qui brûlerait les vitrines : elles gardent leur
niveau.

Le gain du soleil blanchit aussi le ciel vu dans la rue et son reflet sur les pavés mouillés ; celui du ciel ne touche pas le ciel vu,
mais ses reflets. Critère, 14 h, pluie : gris médian de l'image à 70 ou plus et au-dessus de la même vue à 22 h sous la pluie, vitrines
pas plus claires qu'avant, beau temps et nuit inchangés.

Vu en jeu le 2 janvier 2027, clarté moyenne de l'image à 14 h sous la pluie, sur 255 :

| Vue | 2,5 et 1,4 | 4 et 1,9 | 5 et 2,3 | 22 h |
|---|---|---|---|---|
| rue Émile-Zola, entière | 68 | 86 | 97 | 66 |
| rue Émile-Zola, pavés | 63 | 76 | 84 | 63 |
| entrée de la place | 88 | 112 | 118 | 98 |
| vitrines et sol | 61 | 70 | 80 | 87 |

2,5 et 1,4, calculés sur d'anciennes captures, ne suffisaient pas. 5 et 2,3 sont les valeurs depuis : 0,17 % de pixels blancs au
plus, comme avant. Storm a été remonté d'autant.

Côte à côte le même jour, le gros temps était le plus clair : l'œil compense la lumière qui manque. `DayDim` d'une météo retire sa
part sur l'image elle-même, de jour seulement, une fois l'œil réglé : Rain 0,5 EV, Storm 0,9, les autres 0. Rien à l'intérieur d'un
bâtiment. `-RainDim=X` essaie une autre valeur pour les deux, 0 rend l'image d'avant. Clarté moyenne à 14 h, les deux dernières
colonnes calculées sur les images à travers la courbe du film, pas vues en jeu à l'écriture :

| Vue | Overcast | Rain, avant | Storm, avant | Rain, 0,5 EV | Storm, 0,9 EV |
|---|---|---|---|---|---|
| rue Émile-Zola, entière | 81 | 97 | 98 | 79 | 68 |
| rue Émile-Zola, pavés | 82 | 84 | 92 | 67 | 63 |
| entrée de la place | 105 | 115 | 119 | 97 | 88 |
| vitrines et sol | 80 | 83 | 88 | 66 | 58 |

Deux vues de Storm passent alors sous leur nuit (98 et 87), éclairée par des lampes chaudes et les vitrines : pas plus de 1 EV.

### Objectif de l'image

Le même composant de post-traitement porte l'objectif de la bible artistique (section 9, un
objectif photo sobre) : bloom 0,3 le jour et 0,45 quand la ville est éclairée, vignettage 0,2,
flou de mouvement 0,3 plafonné à 2 % de la largeur de l'écran, pas de reflets d'objectif, pas
d'aberration chromatique, et un peu de netteté dans le tonemapper (`r.Tonemapper.Sharpen` 0,4)
pour ce que l'agrandissement temporel adoucit. Avant, le volume de la map donnait bloom 0,2 et
vignettage 0,25, et le flou de mouvement était celui du moteur (0,5 et 5 %) : la vidéo de la
porte 69 étalait les arbres et les passants dès que la caméra tournait.

Le flou de mouvement suit la vitesse de la caméra elle-même, quel que soit ce qui la porte :
les valeurs de la marche jusqu'à 50 km/h, puis jusqu'à 0,45 et 3 % à 110 km/h (« plus marqué
en conduite rapide »). Une caméra déplacée de plus de 400 km/h en une image (réapparition,
coupe) ne compte pas. Les règles sont dans `GTPPictureLens.h`, sans types du moteur, et
`tools/environment/picture_lens_test.cpp` les tient aux valeurs de la bible dans la CI.
Réglages : `bLens` et `Lens*` dans la section `GTPEnvironmentSubsystem` de `DefaultGame.ini`.
Au démarrage, une ligne `picture lens: on | …` donne les valeurs utilisées. Pas d'étalonnage :
la bible garde le tonemapper filmique du moteur et ne laisse bouger que la balance des blancs.

## 4. Nuit

- **Lumières** : fichier `Content/Environment/Data/NightLights.csv` généré
  par `tools/environment/build_night_lights.py` (hors Git, positions
  OpenStreetMap) : un point lumineux par lampadaire W1-04 (lanterne à
  4,10 m, 3500 lm, 3000 K, rayon 18 m), une lumière rectangulaire par
  vitrine (2,60 m, 60 cm devant la façade, inclinée de 25°, 1200 lm,
  4000 K, rayon 9 m), une applique W14-43 quand l'habillage en pose.
  S'y ajoutent les acteurs de la map tagués `GTP_StreetLight` ou
  `GTP_ShopLight`.
- **Budget** : toutes les 0,2 s, seules les N lumières les plus proches de la
  caméra sont allumées (celles de derrière comptent 2,5 fois plus loin), les
  plus proches capables d'ombre en projettent, fondu sur le dernier
  cinquième de la distance.

  | Profil | Lumières | Avec ombres | Distance | Brouillard volumétrique |
  | ---- | ---- | ---- | ---- | ---- |
  | m1 | 64 | 4 | 90 m | non |
  | fidelity | 96 | 6 | 120 m | oui |
  | ultra | 160 | 12 | 150 m | oui |

- **Voitures** : chaque véhicule (trafic, police, joueur) reçoit deux phares
  (5000 K, cône 32°, portée 35 m) et un feu arrière rouge, sans ombre. Les
  phares sont doux (`GTPHeadlightLogic.h`) : 30 lux par phare, à peu près constants
  près de la voiture, éteints à 35 m, au lieu de 12 000 cd en carré inverse, qui
  donnaient 2 700 lux à 3 m et brûlaient le sol et les jambes. `-SoftHeadlights=0`
  les rend, `-HeadlightLux=N` essaie une autre force. Le feu arrière
  aussi : 3 lux, 15 au frein, au lieu de 40 et 200 cd, qui peignaient en rouge vif un dos à un mètre
  (`-SoftTailLights=0`, `-TailLightLux=N`) ; la nuit, seules les `MaxLitCars` voitures les plus
  proches sont allumées (m1 : 4, fidelity : 6, ultra : 10).
- **Nuages** : qualité par profil (`bVolumetricClouds`, `CloudSampleScale`,
  `bCloudShadows`, `bDriveCloudCoverage`). Les nuages volumétriques coûtent
  ≈ 12 ms GPU en m1 (mesure du 2026-11-10, bien moins depuis l'ombre en light
  function). Depuis le 2026-11-12, la météo pilote aussi leur couverture en m1
  (le temps couvert montrait un ciel bleu) ; `-DriveClouds=0` pour l'A/B, et le
  fichier d'état liste le paramètre de couverture trouvé dans le matériau des
  nuages de la carte (`cloud_coverage_params`). Par météo, `CloudSampleScale`
  multiplie celui du profil, et `bCloudDomeWhenOvercast` affiche le dôme 2D à
  la place des nuages volumétriques par temps couvert, pluie, orage et
  brouillard (`bPreferCloudDome`). Repli bon marché : `bCloudDome`
  coupe les nuages volumétriques et affiche un dôme de nuages 2D non éclairé
  autour de la caméra (`M_CloudDome`, couverture `Cloudiness`, luminance
  calée sur l'exposition par `CloudLuminance`).
- **Ombres de nuages bon marché** : `bCloudShadowLightFunction` (coupé par défaut)
  pose la light function `M_CloudShadowLF` sur le soleil : deux octaves de bruit
  qui défilent sur le sol, couverture par `Cloudiness`, une zone à l'ombre garde
  25 % du soleil. Elle remplace la shadow map volumétrique des nuages (8,6 ms des
  12 ms des nuages sur le M1) : coût attendu 0,3 à 0,5 ms, à confirmer au banc.
  A/B en une commande : `tools/environment/sky-ab-test-mac.sh <dossier_build>`
  (temps d'image du banc et images fixes par mode, `index.html` côte à côte).
  La light function suit la météo : `CloudShadowCoverage`, `CloudShadowStrength` et
  `CloudShadowMean` de chaque préréglage (cvars de forçage `gtp.CloudShadowLF.Mean`,
  `.Strength`, `.Coverage`, `.Contrast`). Ils se calent par luminance d'image sur l'ombre
  volumétrique, sans toucher à l'exposition : `tools/environment/calibrate-cloud-shadow-mac.sh
  <dossier_build>` (cible ±3 de la référence à midi et sous la pluie).
- **Nuages de nuit** : sous `NightCloudSunElevation` (−4°, la lune éclaire les nuages), un
  budget peut afficher le dôme 2D (`bCloudDomeAtNight`) ou réduire les échantillons des
  nuages (`NightCloudSampleScale`) ; A/B : `-NightClouds=volumetric|dome|half`. Budget des
  lumières de nuit forçable : `-NightLights=N`, `-NightShadows=N`, `-NightDistance=cm`,
  `-LitCars=N`. La lumière d'une vitrine est un panneau invisible à 60 cm devant elle : la vitrine d'en face le montrait,
  un rectangle blanc aux bords nets (Gerard Darel, rue Émile-Zola, 26/12). Seuls 5 % de sa lumière vont maintenant dans ce
  qui brille ; le trottoir et les murs la gardent toute. `-ShopGloss=1` : comme avant. Mesure Mac en une commande : `tools/environment/slot-night-mac.sh` (`MODE=clouds`).
  Mesuré sur le M1 (2026-11-11) : la nuit, les nuages volumétriques sont presque invisibles
  (0,9/255 d'écart moyen d'image sans eux) mais coûtent 4 ms au p50 et 24 ms au p95. Sans
  les assets du dôme, `bCloudDomeAtNight` masque les nuages au lieu de les garder. La nuit,
  le dôme est assombri et teinté par `CityLights`. `-Sky=` et `-NightClouds=` gardent leur
  dernière occurrence. Le fichier d'état donne `cloud_mode_applied`.
  Défaut m1 depuis le 2026-11-11 : moitié des échantillons des nuages la nuit
  (`NightCloudSampleScale` 0,5), en rampe de +5° à −1° de soleil (`NightCloudRampStart`,
  `NightCloudSunElevation`) : même luminance moyenne, −10 ms au p95 en fixe et −12,6 ms sur le
  parcours de nuit. `-NightClouds=full` redonne le comportement de la 0.3 ; `MODE=compare` de
  slot-night-mac.sh prend les images avant/après.
- **Feux des voitures** : sur les voitures allumées (`MaxLitCars`), feux stop (feu arrière ×
  `BrakeLightBoost`), feu de recul et clignotants (orange, 1,5 Hz) se partagent une petite lumière
  de plus par voiture. Les conducteurs n'ont pas de commodo : le virage se déduit du volant à
  vitesse de ville et tient 1,2 s (`GTPCarSignalLogic.h`, testé hors Unreal par
  `tools/environment/car_signals_test.cpp`). Entrées lues par réflexion sur le composant de
  mouvement Chaos. `-CarSignals=0` coupe.
- **Fichier d'état** : au démarrage (et sur `gtp.EnvStatus`), le système écrit
  `Saved/Environment/status.txt` (ou `-EnvReport=<chemin>`) : profil, interrupteurs du
  ciel, light function `loaded`/`missing`/`off`, ses valeurs et `Describe()`. Shipping
  n'écrit aucun log.
- **Allumage** : entre +2° et −4° de soleil (plus tôt sous les nuages).
- **Émissifs** : `EmissiveScale` de `MPC_Environment` passe de 1 à 20 la
  nuit ; les matériaux de vitrines et d'enseignes le multiplient.
- **Ciel** : le brouillard prend une teinte orangée de ville la nuit.

## 5. Météo

Six états qui se fondent en 60 s ; la météo automatique en tire un toutes les
3 h de jeu, pondéré pour l'automne lyonnais.

| État | Nuages | Soleil | Brouillard | Pluie | EV | Poids |
| ---- | ---- | ---- | ---- | ---- | ---- | ---- |
| Clear | 0,15 | 1 | 0,005 | 0 | 0 | 3 |
| Cloudy | 0,55 | 0,7 | 0,008 | 0 | −0,7 | 3 |
| Overcast | 0,95 | 0,15 | 0,02 | 0 | −2,2 | 2 |
| Rain | 1 | 0,1 | 0,035 | 0,7 | −2,4 | 2 |
| Storm | 1 | 0,06 | 0,05 | 1 | −3 | 0,5 |
| Fog | 0,7 | 0,35 | 0,12 | 0 | −1,5 | 1 |

- **Sol mouillé** : `Wetness` monte avec la pluie (≈ 40 s à pluie 1) et
  sèche en ≈ 7 min ; `Puddles` suit au-delà de 0,55. Les générateurs de
  matériaux (ville, import des props, habillage) appellent
  `tools/environment/unreal/gtp_weather.py` `add_weather(mat, rôles)` en fin
  de graphe : albédo assombri (× 0,55) et rugosité 0,12 avec `Wetness`
  (moins sur les murs), flaques sur le sol plat (rugosité 0,03, bruit de
  6 m), émissif × `EmissiveScale`. Le mouillé survit ainsi aux régénérations ;
  la collection et la texture de flaques sont créées au premier appel.
  En attendant, `GTP_ENV_WET=on` applique les mêmes nœuds aux matériaux
  existants (`M_City_Ground`, `M_City_Shell`, `M_City_Kit`,
  `M_Master_Surface`, `M_Sign_Fascia`), une seule fois par matériau.
- **Pluie** : 22 000 traits qui tombent (`GTPRainDrops.h`, matériau
  `M_RainDrops`), un rectangle fin par goutte, placé par la carte graphique dans
  une boîte de 24 × 24 × 16 m qui suit la caméra. Une goutte tombe dans le monde,
  s'incline quand le joueur roule, fait un à trois pixels de large où qu'elle
  soit, et s'efface avant de changer de côté de la boîte ; aucune à moins de 1 m
  de la caméra (1,8 m dans une voiture). Sa lumière s'ajoute à l'image (ciel, plus
  les réverbères) : elle n'assombrit jamais ce qui est derrière. Le nombre de
  traits suit la pluie de l'état.
  La première pluie était un cylindre translucide éclairé, avec une texture dont
  un texel faisait environ 10 cm de large : des traînées de 10 à 30 cm de large,
  grises, floues comme des flocons. Elle revient avec `-RainLines=0`, ou toute
  seule si `M_RainDrops` manque (lancer `setup-environment-win.ps1` ou
  `-mac.sh` ; `GTP_ENV_ONLY=rain` refait ces deux matériaux et n'enregistre rien
  d'autre). `-RainDrops=N`, `-RainStrength=X` (0,6) ; `-RainLate=1` dessine les
  traits après la mise à l'échelle, si elle les fait traîner. Journal :
  « rain: ... ». Règles et corps des shaders passent dans
  `tools/environment/rain_drops_test.cpp`, qui dessine aussi une image.
  Écrit le 26/12/2026, ni compilé ni vu en jeu à cette date. Limite connue : il
  pleut aussi sous un porche ou un store, comme avant.
- **Brume de Saône** : six volumes de brouillard locaux le long des quais
  de la Presqu'île (`RiverFogCentres`, précision ≈ 50 m, à recaler sur la
  map étendue), au poids de l'état plus la brume du matin (5 h – 10 h,
  pic à 7 h 30, d'octobre à mars).

## 6. Commandes

Ligne de commande : `-TimeOfDay=22 -Date=2027-01-15 -Weather=Rain
-TimeScale=0` (0 fige le temps pour mesurer), `-Ambience=<noon|golden|dusk|night|rain|night-rain|fog>`
(ambiance de test figée, définie dans `Ambiences`), `-CloudShadows=0` (sans ombres de nuages, exposition compensée de
`NoCloudShadowExposureOffset` EV), `-CloudDome=1` (dôme de nuages 2D à la place des nuages volumétriques, 0 = jamais),
`-Sky=volumetric|lightfunction|cheap` (règle les trois interrupteurs du ciel pour l'A/B), `-CloudShadowLF=0/1` (ombre de nuages en light function),
`-Lens=0` (l'objectif tel que le volume de la map et le moteur le règlent, pour une image A/B),
`-DayNight=0` ou `-NoEnvironment` (coupe le système). Au démarrage, une ligne `daynight: on | …` ou `daynight: off` sort sur stdout, Shipping compris.

Enchaînement sans intervention : `tools/environment/setup-environment-mac.sh`
(sortie non nulle en cas d'erreur, rapport JSON), puis le packaging, puis
`GAME_ARGS="-Ambience=night" tools/build/test-build-mac.sh` ou
`tools/environment/measure-ambiences-mac.sh`.

Console (hors Shipping) : `gtp.Time 18.25`, `gtp.Date 2026-06-21`,
`gtp.TimeScale 600`, `gtp.Weather Rain 30`, `gtp.EnvStatus`.

## 7. Mise en place sur le Mac et mesure

1. `tools/environment/setup-environment-mac.sh` (après l'import de la ville) :
   fichier des lumières, `MPC_Environment`, textures procédurales, pluie,
   matériaux mouillés seulement avec `GTP_ENV_WET=on`. Rapport `Saved/Environment/setup_report.json`, avec
   les paramètres du matériau de nuages à reporter dans
   `CloudCoverageParameters`.
2. Compiler et packager (`tools/build/package-mac.sh`).
3. `tools/environment/measure-ambiences-mac.sh <version>` : sept ambiances
   figées (midi, heure dorée, crépuscule, nuit, pluie, nuit de pluie,
   brouillard), 120 s de mesure et 20 s de film chacune, tableau
   `Builds/<version>/evidence/ambiences-<date>.md`.

Critères (profil m1) : p95 ≤ 42 ms dans chaque ambiance ; nuit ≤ 3 ms GPU
de plus que le jour ; pluie ≤ 1 ms ; nuages, ciel et brouillard de jour
≤ 1,5 ms (budgets donnés par le fil optimisation, à confirmer).

## 8. Limites connues

- Pas encore d'éclaboussures ni de ruissellement, pas de son de pluie, pas de
  reflets d'eau dynamiques ; la pluie traverse les auvents.
- Les noms des paramètres de couverture du matériau de nuages natif sont à
  vérifier sur le Mac (rapport de l'étape 1).
- Pas de lampes allumées dans les têtes de lampadaires (émissif) tant que le
  modèle W1-04 n'a pas de matériau de vitre séparé.
