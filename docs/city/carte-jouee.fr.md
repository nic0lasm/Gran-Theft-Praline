# La carte que le jeu charge

Le jeu s'ouvre sur `L_City_RueDeLaRepublique_Facades`. C'est une copie de `L_City_RueDeLaRepublique`, la carte générée,
avec en plus les vraies façades de la boucle, les noms, les terrasses remises au sol et les murs qui tiennent. L'originale
n'est jamais modifiée : aucune des deux n'est dans Git, et une originale abîmée ne se refait pas en une commande.

## Ce qui dépend du nom de la carte

Les données de la ville portent le nom de la carte générée. Une copie, reconnue à ce qui suit le nom de la rue
(`L_City_<Rue>_<copie>`), lit celles de l'originale : la règle est dans `GTPCityMap.h`, testée hors d'Unreal par
`tools/city/tests/city_map_test.cpp`. Il n'y a donc **aucun fichier à recopier**, et les deux cartes ne peuvent pas
diverger. Des fichiers au nom de la copie, posés pour les essais, ne sont plus lus et peuvent rester.

| Quoi | Fichier lu, sous `Content/` | Où |
| ---- | ---- | ---- |
| circulation, feux, police | `City/Traffic/<Carte>.lanes.csv` | `GTPTraffic`, `GTPGameMode`, `GTPVehicle` |
| voitures garées | `City/Traffic/<Carte>.parking.csv` | `GTPParkedCars` |
| passants, proches et lointains | `City/Pedestrians/<Carte>.walkways.csv` | `GTPCrowd`, `GTPPedestrians` |
| mini-carte et GPS | `City/Minimap/<Carte>.minimap.csv` | `GTPMinimap` |
| lampadaires et vitrines la nuit | `Environment/Data/NightLights.csv`, dernière colonne | `GTPEnvironmentSubsystem` |
| circuit de la fuite | `Test/Circuits/<Carte>.circuit.csv` | `GTPTraffic` |
| sons des pas et des lieux | `Sound/SurfaceMap/<rue>.gtpsurf` et `zones-<rue>.gtpsurf` | `GTPAudioMix` |

Le reste est dans la carte elle-même, donc dans la copie : point d'apparition, volumes, décor. Les missions et le héros ne
nomment aucune carte.

L'empaquetage cuit la carte de départ (`GameDefaultMap`, `Config/DefaultEngine.ini`) sans liste à tenir :
`package-win.ps1` s'arrête tout de suite si son fichier manque. L'originale n'est plus dans le paquet. Pour l'y ajouter le
temps d'une comparaison : `COOK_MAPS=/Game/Maps/L_City_RueDeLaRepublique`. Les intérieurs sont coupés sauf avec
`-Interiors=1`, et leur étape de construction pose l'entrée du restaurant dans l'originale seulement : sur la copie, ils
n'ont donc pas d'entrée. `-NoInteriors` évite de les reconstruire pour rien.

## Refaire la copie

Dans l'éditeur sans fenêtre, sur une copie fraîche de l'originale. Chaque script refuse l'originale.

1. `place_photo_fronts.py`, avec `GTP_PHOTO_FRONTS_MAP` : les façades en relief, dont les six de l'ouest de la place
   (`bellecour-ouest`), les deux côtés de la rue Gasparin (`rue-gasparin`) et leur
   suite au nord de la rue des Archers, 74 m à l'ouest et 60 m à l'est (`rue-gasparin-nord`), ceux de la rue
   Émile-Zola au départ de la place, 79 m à l'ouest et 51 m à l'est (`rue-emile-zola`), et leur
   suite jusqu'à la rue des Archers, 37 m à l'ouest et 66 m à l'est (`rue-emile-zola-nord`), les deux côtés de la rue des
   Archers, de la rue Émile-Zola à la rue Édouard-Herriot, 99 m (`rue-archers-ouest`), et le nord de la place, sur 200 m à
   l'ouest de Pizza Pino (`bellecour-nord`, `bellecour-nord-ouest`). Sauf `rue-gasparin-nord`, `rue-emile-zola-nord` et
   `rue-archers-ouest`, posés devant les murs de la carte, ceux de ces rues et du nord de la place vont avec les immeubles réels du même lot
   (étape 6) : les façades relevées d'avion y sont retirées. Les deux côtés de la rue de Brest, 84 m entre la rue Tupin et la rue
   Ferrandière, avec leurs retours d'angle (`rue-de-brest-ouest`, où se trouve la vraie boutique Pralus, et `rue-de-brest-est`), vont aussi avec leurs
   immeubles (étape 6). Attendu au rapport : 19 entrées dans `blocks` avec les
   enseignes, `errors` vide. `ilot-145` et `ilot-147` ne sont que des rez-de-chaussée, au sud-est de la place et rue de la Barre :
   les immeubles relevés d'avion s'arrêtent à 3,4 ou 3,9 m du sol, et le mur dessiné dessous cachait les vraies boutiques.
   Le reflet du jeu sur les vitrines photographiées est faible (`GTP_PHOTO_FRONTS_GLASS`, 0,2) : la photo contient déjà le sien ;
2. `fix_blade_signs.py`, avec `GTP_BLADE_MAP` et `GTP_BLADE_FIX=1` ;
3. `fix_perched_props.py`, avec `GTP_PERCHED_MAP` et `GTP_PERCHED_FIX=1` : redescend ce qui était posé sur un parasol, et
   les bancs suspendus à 2 m au nord de la place. Attendu au rapport : `W1-01` dans `by_asset`, `errors` vide ;
4. `backdrop_collision.py`, avec `GTP_BACKDROP_MAP`. Attendu au rapport : 13 boîtes le long des murs du cinéma, `errors` vide,
   et `far_ground` avec `now` à `BlockAllDynamic` et `z_cm` vers -669 : le sol du paysage lointain, 6 m sous la ville, où tombaient des
   passants, n'est plus un sol pour eux (`GTP_FAR_GROUND=0` le rend comme avant) ;
5. `place_square_set.py`, avec `GTP_SQUARE_MAP` : les monuments, les pavillons, les kiosques, les jeux et la grande roue de
   la place Bellecour (`tools/city/square_set/README.md`). Attendu au rapport : 12 entrées dans `meshes`, `stand_ins` 18,
   `cleared` 8, `lights` 25, `solid` vide (la roue et les couronnes d'arbres n'arrêtent personne), `errors` vide. Il ajoute ses 25 lampes à `NightLights.csv`, dont il garde l'état d'avant ;
6. `place_photo_blocks.py`, avec `GTP_PHOTO_BLOCKS_MAP` : les immeubles réels autour de la place, façades et toits
   photographiés, à la place des volumes unis (`tools/city/photo_blocks/README.md`). Attendu au rapport : 25 entrées dans
   `blocks`, 6 dans `cells`, `placed` 26, `solid` et `hulls` vides (relus dans la carte rouverte : aucun mur invisible autour des
   immeubles), `errors` vide. Il retire aussi les sept volumes gris qui se trouvaient à la place
   des pavillons et des kiosques, même avec `GTP_PHOTO_BLOCKS=0`. La nuit, une fenêtre sur trois est allumée, d'une teinte
   chaude qui change de l'une à l'autre, avec ses rideaux et ses montants, à la place de la vraie fenêtre sur la photo, découpée dans le mur et arrêtée sous les stores : 1 214 fenêtres
   (`windows` des 25 immeubles, aucune à `ilot-125`) (`GTP_PHOTO_BLOCKS_LAMPS`, 0,30 : leur lumière).
   Puis une deuxième fois, pour la rue de Brest, avec `GTP_PHOTO_BLOCKS_PLACE=rue-de-brest` et son propre dossier dans
   `GTP_PHOTO_BLOCKS_DIR`. Attendu dans `photo_blocks_rue_de_brest_report.json` : 8 entrées dans `blocks`, 4 dans `cells`, `placed` 9,
   `solid` et `hulls` vides, `errors` vide. Les deux lieux sont indépendants : chacun se refait ou se retire seul
   (`GTP_PHOTO_BLOCKS=0` avec le même `GTP_PHOTO_BLOCKS_PLACE`). Les murs unis du côté est, 1,2 m trop avancés dans la rue, y reculent derrière les façades : sans
   cette étape, ils cachent celles de l'étape 1 ;
7. `place_square_ground.py`, avec `GTP_SQUARE_GROUND_MAP` : le vrai sol de la place, tiré des photos aériennes, et ses
   haies. Attendu au rapport : `laid` avec `colour`, `roughness` et `normal`, `surfaces` au moins 1, `basins` 2 (les margelles des
   bassins, dont la pierre vient de l'étape 5 : à refaire après elle), `errors` vide ; `GTP_SQUARE_GROUND=0` rend le sol d'avant.
   Avec `GTP_STREET_GROUND_DIR` (dossier de `T_StreetGround.png` et `streets.json`, faits par `street_ground/build.py`), les vrais
   pavés de la rue Émile-Zola et son carrefour avec la rue des Archers. Attendu : `streets` avec `laid` à `colour`, `roughness` et
   `normal`, `SM_Terrain_m0184_m0446` parmi `worn_by` ; `GTP_STREET_GROUND=0` les retire. Plusieurs rues : leurs dossiers à la suite dans
   `GTP_STREET_GROUND_DIR`, séparés par un point-virgule sous Windows. Avec la rue de Brest (93 m : chaussée, couloir de bus, bordures, trottoirs),
   attendu : `streets` avec `rue-emile-zola` et `rue-de-brest`, chacune avec `colour`, `roughness` et `normal` ;
8. `winter_trees.py`, avec `GTP_WINTER_TREES_MAP`, après `place_square_set.py` : des arbres à tronc dégagé, sans feuilles.
   Les 63 troncs de platane coupés à 3,5 m deviennent de grands arbres. Attendu au rapport : `undone` 0 la première fois,
   au moins un matériau `_Winter`, `SM_PlaneTree_Trunk_A` avec 63 `instances`, `still` égal à `components`, `errors` vide.
   Les jeunes arbres, des buissons dont les branches partaient du sol et cachaient le héros à la caméra, deviennent des arbres de 6,5 m sur
   un seul tronc (`SM_BlackAlder_Sapling_06`, avec ou sans `_M1`, au rapport). Les arbres dont les premières branches pendent à moins de 3 m grandissent jusqu'à les dégager, de 60 % au
   plus : elles passaient entre la caméra et le héros. Attendu : `first_branches_cm` (la hauteur lue sur le modèle) et `raised`, le nombre
   d'arbres relevés de chaque sorte ; `GTP_WINTER_TREES_CLEAR=0` les laisse à leur taille.
   Le vent de ces arbres est arrêté : vu de près, il dessinait des troncs en morceaux (`GTP_WINTER_TREES_WIND=1` le rend) ;
   `GTP_WINTER_TREES=0` rend les arbres d'avant ;
9. `shop_windows.py`, avec `GTP_SHOPS_MAP` : seize intérieurs de boutique, choisis selon le commerce, à la place des mêmes
   étagères partout (`tools/city/shop_rooms/README.md`). Attendu au rapport : `components` et `instances` au moins 1,
   `errors` vide ; `GTP_SHOPS=0` rend les étagères. La nuit, les pièces sont deux fois plus claires et plus
   chaudes que le jour (`GTP_SHOPS_NIGHT=0` : comme le jour) ;
10. `tidy_republique.py`, avec `GTP_TIDY_MAP` : un montant de pierre sur la fente noire des coins coupés, des gouttières à
   leur vraie épaisseur, plus de store chiffonné sur les enseignes, ni dalle de gravats, paillasson debout ou tas de feuilles orange devant les portes (`tools/city/street_tidy.py`). Attendu au rapport :
   6 entrées dans `corners`, `blocks` 150, `pipes` 532, `sheets_hidden` 69, `awnings_off` 5, `litter` (132, 94 et 50), `errors` vide ; `GTP_TIDY=0`
   rend tout ;
11. `slim_furniture.py`, avec `GTP_SLIM_MAP`, après l'étape 5 : les lampadaires, les abribus, les parasols ouverts et les
   jeunes arbres à corset n'arrêtent plus que ce qui les touche. Chacun avait une seule enveloppe, pleine de vide : 3 m sous un
   parasol. La carte porte des doubles des quatre maillages (`Environment/City/PresquIle/Furniture`), avec des boîtes le long de
   leur vraie forme (`tools/city/slim.py`) ; ce qui se renverse ou se casse le fait toujours. Attendu au rapport, relu dans la
   carte enregistrée : `instances` égal au nombre de pièces, `left` vide, `shapes` avec des boîtes et rien d'autre,
   `errors` vide. `GTP_SLIM_READ=1` lit les quatre maillages et donne les boîtes sans rien écrire. Par maillage, `at_the_waist_cm` dit la largeur pour un passant et `room` la part du sol, sous l'ancienne
   enveloppe, où l'on tient debout. `GTP_SLIM=0` rend les maillages d'avant ;
12. `check_landmark_walls.py`, qui ne change rien : `ok` doit valoir `true`, et `solid` rester vide. `hulls` nomme les objets
   de plus de 4 m de large qui arrêtent quelqu'un par une forme grossière, à lire : elle peut dépasser sur une rue.

Une fois pour toutes, hors de l'éditeur : `python tools/city/walkways_off_lanes.py --map L_City_RueDeLaRepublique
--within=-5400,33400,31300,63000` remet sur les trottoirs les passants qui marchaient sur les voies au nord de la place. Il
change le fichier des passants, garde le premier à côté (`.before-lanes.csv`), et `--undo` le rend.

Ensuite, dans cet ordre : `python tools/city/walkways_off_walls.py --map L_City_RueDeLaRepublique
--within=-5400,29000,31300,63000` sort des immeubles les chemins de passants qui les traversaient (37 m d'une salle grise au
sud de la rue des Archers). Un chemin qui frôle un mur devient plus étroit, un chemin dans un mur est déplacé, jamais sur une
voie ni de l'autre côté d'une chaussée. Il garde le fichier trouvé (`.before-walls.csv`), `--undo` le rend, et il faut le
rendre avant de relancer `walkways_off_lanes.py`. Attendu : 118 chemins, 45 plus étroits, 27 déplacés de 6,25 m au plus, et 12
laissés tels quels et nommés dans `left` : des chemins sans place libre à moins de 7 m, sous un îlot entier, hors de la boucle.
Rue des Archers à l'ouest de la rue Édouard-Herriot, le trottoir sud n'a que 50 cm par endroits entre le mur et la voie :
les passants du chemin 390 y vont l'un derrière l'autre, au bord de la chaussée.

Enfin, `python tools/city/walkways_on_square.py --map L_City_RueDeLaRepublique` donne ses chemins de passants à la place
Bellecour, qui n'en avait aucun à l'ouest de x = -13000 : les traversées, les bords, les promenades des jardins, le tour de la
statue et de la grande roue, les trottoirs des quatre côtés et le début des rues de l'ouest et du sud (tracés dans
`tools/city/square_walks.json`). Il garde le fichier trouvé (`.before-square.csv`), `--undo` le rend, et il faut le rendre avant de
relancer l'un des deux autres. Attendu : 94 chemins dont 12 passages, 3 351 m, `not_joined` vide, autant de réseaux avant qu'après,
et de la place pour plus de 290 passants entre 25 et 120 m du joueur où qu'il soit sur la place. `--check --square <place-bellecour>
--ground <sol-bellecour-2>` mesure chaque chemin contre les arbres, bancs, lampadaires, haies, bassins, monuments, murs et voies :
`bad` doit rester vide. Les hauteurs ne sont pas dans ce fichier : le jeu cherche le sol sous chaque passant.

Si le fichier des passants vient de `pedestrians.py --join 140` (les rues coupées continuent jusqu'à la suivante), on garde ses
sept premières colonnes, on lance les deux premières corrections **sans `--within`**, donc sur toute la carte, puis
`walkways_on_square.py`, qui ouvre au bon endroit un trottoir devenu continu, puis une dernière passe :
`python tools/city/walkways_trim.py --map L_City_RueDeLaRepublique`. Elle enlève les trottoirs qui restent dans un immeuble sur
plus de 2 m, les passages qui coupent un angle de mur quand un autre chemin joint leurs deux bouts, puis ce qui ne mène plus à
rien : liaisons, bouts de moins de 15 m, morceaux isolés de moins de 100 m. Elle garde le fichier trouvé (`.before-trim.csv`),
`--undo` le rend, et il faut le rendre avant de relancer une des trois autres. Attendu : 81 trottoirs et 82 passages enlevés,
3 090 lignes gardées, `still_in_a_building` à 0 et sept réseaux, autant qu'avant.

En tout dernier, `python tools/city/street_ways.py apply ways.json --map L_City_RueDeLaRepublique` ouvre la rue de Brest et la boucle
qui y mène (rues Édouard-Herriot, Grenette, Thomassin, Ferrandière et Tupin) aux voitures et aux passants, et gare 7 voitures le
long du trottoir est. `ways.json` est fait hors du dépôt par la commande `make` du même outil, avec les routes de l'IGN. Attendu :
« 15 lanes, 84 walks and 7 parked cars added ». Il garde les trois fichiers trouvés (`.before-rue-de-brest.csv`), repart toujours
d'eux, `--undo` les rend, et il faut les rendre avant de relancer un des outils ci-dessus.

Hors de l'éditeur aussi, après l'étape 5 : `python tools/city/square_night.py <projet>/Content/Environment/Data/NightLights.csv`
éclaire la place la nuit (lampadaires comptés pour leurs cinq lanternes, projecteurs autour de Louis XIV, lueur au centre) et
le milieu des rues de la République et Édouard-Herriot, jusque-là noir entre deux rangées de vitrines : 25 lueurs sans mât, à
9 m, tous les 20 m, là où pendent les vraies lanternes, et 12 autres dans les rues qui partent de la rue des Archers vers le nord
et vers l'ouest, 5 rue de la Barre, et 13 rue Grolée et dans les deux rues qui y mènent, où passe la première mission : rien n'y était allumé, et aux carrefours, le héros vu de dos était une ombre noire. Les projecteurs sont 1,5 m au-dessus du haut du socle (6,95 m) et tournés
vers le cavalier : il garde sa lumière, la pierre blanche en reçoit douze fois moins (1,6 lux en moyenne au lieu de 20).
Rue Gasparin, rue Émile-Zola et rue des Archers, elles aussi noires, il ajoute les 15 lanternes accrochées aux façades, chacune à la place et à
la hauteur relevées sur les photos de rue (OpenStreetMap n'en a aucune), les 5 petites de l'hôtel Globe et Cecil, et 76 vitrines allumées devant les façades
photographiées : 0,3 lumière par mètre de rue au plus, contre 0,35 rue des Archers entre la rue Édouard-Herriot et la rue de la République. Le jeu n'allume toujours que les plus proches.
Rue de Brest, les 7 lanternes des façades et 22 vitrines (0,34 lumière par mètre), et sur la boucle de rues qui l'entoure, noire jusque-là, 31 lueurs sans
mât. Attendu : 103 lampes, 128 lueurs, 4 projecteurs, 102 vitrines, environ 3,5 lux au milieu de la place, 5 au milieu de la rue de la
République, 4 rue Gasparin et 3 rue Émile-Zola. Aucune ombre portée de plus. À relancer si l'étape 5 est refaite ; `--undo` rend le fichier.

## Le contrôle des murs

`check_landmark_walls.py` pousse un corps de la taille du héros contre chaque mur des monuments qui remplacent un immeuble,
tous les 25 cm, et liste les endroits où rien ne l'arrête (`through`), où il s'arrête plus de 3 cm dans le mur qu'on voit
(`in_wall`) et où il ne peut pas reculer (`held`). La règle est dans `tools/city/wall_walk.py`. Sur le contour du cinéma, le
test hors d'Unreal retrouve le défaut du 23 décembre avec les anciennes boîtes en escalier, et rien avec les nouvelles.

Cause confirmée sur le maillage livré : 112 des 116 faces de mur du cinéma sont tournées vers l'intérieur, comme 262 sur 288 à
l'Opéra et 778 sur 789 à l'Hôtel de Ville. Une telle face n'arrête que ce qui vient du dedans.

Les volumes simples (`SM_Backdrop_*`) ont été vérifiés le 24 décembre sur tout le plan, sur les maillages livrés : en partant de
la place, face par face et dans le sens où chacune arrête, aucun n'a d'ouverture vers la rue. Une face n'arrête pourtant que ce
qui vient du dehors : quelqu'un posé DEDANS en sort, et la garde des murs, qui le voit traverser, l'y remet. C'est ce qui se
passait vers (1795, 48757) et (-207, 47557) : les deux essais partaient du chemin 390, qui courait dans l'immeuble.

## Contrôle après empaquetage

Une minute de jeu, puis dans le journal, les mêmes nombres qu'avec l'originale :
`lanes from …L_City_RueDeLaRepublique.lanes.csv`, `minimap: on`, `gps: on`, `crowd:` sans `off`, `Night lights for
L_City_RueDeLaRepublique`, et aucune ligne `not found`.
