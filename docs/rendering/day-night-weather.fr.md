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

De jour, l'œil peut s'ouvrir plus loin sous la cible, `ExposureShadeRange` (2 EV), et l'exposition locale garde moins de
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

Vu dans le jeu (23 décembre, 2 EV, une image par vue, version d'avant contre version d'après) :

| Vue | Avant | Après | Limite |
| ---- | ---- | ---- | ---- |
| dalles du 120, trois points | 33 / 29 / 26 | 64 / 58 / 54 | 50 au moins, tenue |
| asphalte à l'ombre | 37 | 64 | 40 au moins, tenue |
| pixels au-dessus de 245 | | 0,00 % | 1 % au plus, tenue |
| place Bellecour | 153 | 149 | 20 d'écart au plus, tenue |
| Rolex | 63 | 94 | 20 d'écart au plus, **manquée** (31) |
| nuit | | | pas concluant : les phares changent de place |

Devant Rolex, tout le sol au soleil monte de 35 niveaux environ : l'image était elle aussi trop sombre pour l'œil
(moyenne 0,8 EV sous le gris moyen), et il s'ouvre dès qu'on le laisse faire. Les façades photographiées n'y ajoutent que
4 niveaux environ. L'écart de 69 relevé avec elles vient d'une voiture bleue foncée arrêtée devant la vitrine dans
l'image d'avant et absente de l'image d'après : là où elle était, l'image gagne 123 niveaux. Une image par vue avec la
circulation ne suffit donc pas pour juger.

Autre réglage à essayer : `ExposureShadeRange` 1,4 et `DayShadowContrast` 0,5. L'œil s'ouvre moins, donc le soleil bouge
moins, et l'exposition locale relève l'ombre à sa place. Calculé sur les captures d'avant, avec le même calcul qui
retrouve à 11 niveaux près au pire les images à 2 EV : Rolex +20 au lieu de +35 au sol, dalles 59 / 50 / 54, asphalte 3 niveaux sous les 2 EV,
Bellecour inchangé, 0,1 % de pixels brûlés. À regarder de près : pas de halo clair autour du héros ni des toits.

Essai, une seule version (pas en Shipping), tout ce qui bouge arrêté, deux passages par réglage :

- commun, jour et nuit : `-Traffic=0 -ParkedCars=0 -StreetParked=0 -Pedestrians=0 -LitCars=0 -Date=2026-10-15
  -Weather=Clear -TimeScale=0`, avec `-TimeOfDay=14` ou `-TimeOfDay=22` ;
- réglage :
  `-ini:Game:[/Script/GranTheftPraline.GTPEnvironmentSubsystem]:ExposureShadeRange=1.4,[/Script/GranTheftPraline.GTPEnvironmentSubsystem]:DayShadowContrast=0.5` ;
  l'image d'avant se retrouve avec `ExposureShadeRange=1.0`, `DayShadowContrast=0.8` et `DayHighlightContrast=0.8` ;
- bruit : écart entre les deux passages d'un même réglage. S'il dépasse 1 niveau, l'essai ne juge pas une limite de 3 ;
- nuit tenue si l'écart entre réglages reste sous 3 niveaux et ne dépasse pas le bruit de plus de 1.

La nuit, rien ne doit bouger : sous −6° de soleil, le code ne lit plus aucun de ces trois réglages (`Daylight` vaut 0 ; à
22 h, le soleil est à −32°). L'essai ne sert qu'à le confirmer.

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
  (projecteurs 12 000 cd, 5000 K, cône 32°, portée 35 m) et un feu arrière
  rouge, sans ombre ; la nuit, seules les `MaxLitCars` voitures les plus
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
  `-LitCars=N`. Mesure Mac en une commande : `tools/environment/slot-night-mac.sh` (`MODE=clouds`).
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
- **Pluie** : cylindre translucide éclairé de 24 m autour de la caméra, deux
  couches de traînées qui défilent, opacité × `RainIntensity`, fondu de
  profondeur.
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
