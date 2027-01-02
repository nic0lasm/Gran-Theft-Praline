# Piétons sur Mass (module GTPMass)

## Premier module : la foule (GTPMass, `-Pedestrians=mass`)

`GTPCrowd.h/.cpp` : `UGTPCrowdSubsystem` charge le graphe des trottoirs, crée `CrowdCount` (300, `-PedMass=N`) entités Mass
(`FGTPCrowdWalkerFragment` = le `GTPWalk::FWalker` sans moteur de l'ancien système, `FGTPCrowdLookFragment`,
`FGTPCrowdTag`) et les maillages lointains instanciés (un homme et une femme, sinon le mannequin `CrowdMesh`).
`UGTPCrowdMoveProcessor` les fait marcher (même `GTPWalk::Step`) et replace autour du joueur ceux qui sont restés derrière ;
`UGTPCrowdRepresentationProcessor` écrit les transformations des instances. `-Pedestrians=legacy` ou un nombre garde l'ancien système.
Ensuite : les proches remplacés par les `AGTPPedestrian` du pool (panique, mains en l'air, pont ragdoll), les traversées aux feux, les voies ZoneGraph à la place du graphe des trottoirs.

**Par défaut (feat/mass-default) :** sans argument, la foule Mass est le système de piétons ; `-Pedestrians=legacy` (densité du profil)
ou `-Pedestrians=N` ramène l'ancien système. La foule Mass fait ce que fait l'ancienne : propagation de la panique, badauds devant
un accident, fuite au coup de feu, mains en l'air sous la menace et ragdoll sous le véhicule du joueur ; sa densité est de 300 personnes
dont 24 personnages complets près du joueur (`CrowdCount`, `NearCount` dans `[/Script/GTPMass.GTPCrowdSubsystem]`).

## Passages piétons et voitures MassTraffic (`-CrowdCrossingWait=0` pour couper)

Jusqu'au candidat 57 la foule traversait une personne après l'autre quoi que fassent les voitures (`GTPWalk::Step` avec
`bCrossingUnsafe` toujours faux), et chaque personne sur un passage est un obstacle pour lequel les voitures MassTraffic freinent :
avec un flux continu de piétons, la voiture en tête de file ne repartait jamais (files bloquées jusqu'à 250 s à la porte 57).
Depuis le candidat 58 :

- **Ce qu'une voiture est pour un passage** (`GTPWalk::LookAtCar`, sans moteur) : seule compte une voiture dont la trajectoire coupe
  le passage, pas celle qui le longe ni celle de la rue voisine. Elle est *proche* quand son avant est à moins de 12 m du passage,
  arrêtée ou non, et *dangereuse* quand elle y sera dans moins de 3 s à sa vitesse, ou qu'elle roule dessus. Le sous-système regarde
  quatre fois par seconde les voitures MassTraffic qui roulent autour du joueur (`GTPMassTrafficCars::Find`) et la voiture que conduit
  le joueur.
- **Par vagues, comme à un feu piéton.** Avec une voiture proche, les gens ne quittent le bord que pendant les `CrossingWalkSeconds` (8)
  premières secondes de chaque `CrossingCycleSeconds` (30) ; chaque passage a sa propre horloge. La voiture passe entre deux vagues.
  Avec une voiture dangereuse ils attendent quelle que soit l'horloge. Sans voiture en vue ils traversent aussitôt, comme avant.
- **Personne ne reste bloqué, d'aucun côté.** Qui attend au bord n'est pas un obstacle pour les voitures (pas de
  `FMassTrafficObstacleTag` avant de s'engager) : une voiture n'attend jamais quelqu'un qui l'attend. Personne n'attend plus de
  `CrossingWaitMaxSeconds` (45) : ensuite il traverse et les voitures freinent. Ceux qui attendent se tiennent à part, voir
  ci-dessous.
- **Chacun sa place sur le trottoir** (24/12/2026, `-CrowdWaitRoom=0` pour couper). Au carrefour des rues Édouard-Herriot et des
  Archers, une dizaine de passants se touchaient au milieu de la chaussée : une rue piétonne s'arrête dans les données sur l'axe de la
  rue suivante, et tous attendaient sur ce seul point (l'écart de côté est nul au bout d'un trottoir). Le bord est maintenant là où le
  trottoir de la rue suivante est croisé (`GTPWalk::FindKerbs`), le passage est choisi avant d'y arriver (`LookAhead`), et chacun prend
  une place (`FWaitRoom`) : trois rangs, d'une à quatre personnes de front selon la largeur. Quand tout est pris, on prend un autre
  chemin. Sur les trottoirs réels, voitures toujours proches : 72 % de ceux qui attendent en avaient un autre à moins de 45 cm, 5 %
  maintenant. Journal : `crowd: waiting at crossings: N now, N at once at most, N sent another way for want of a place`.
- **La ligne de journal, toutes les 10 s :** `crowd: crossings: N waiting at the kerb (longest wait now N s), N on a crossing; since
  the start: most waiting at once N, longest wait N s, N stepped off after the longest wait allowed (45 s); cars: N seen, N of the N
  crossings around have one near (N dangerous)`. Une bonne passe montre des gens en attente dès qu'un passage a une voiture proche,
  une plus longue attente sous 25 s environ, et personne (ou presque) qui s'engage après l'attente maximale. `cars: 0 seen (no
  MassTraffic cars to ask for)` : la carte n'a pas de voitures MassTraffic, personne n'attend.
- **Vérifié hors moteur** (`python3 tools/pedestrians/check_walk_logic.py`) : une personne toutes les 2 s pendant 300 s à un passage
  où une voiture attend. Une par une, le passage n'est jamais libre. Par vagues il est libre 62 % du temps, jamais occupé plus de
  11 s de suite, la plus longue attente est de 21 s et autant de gens traversent. Douze voitures sont lues (arrêtée avant, arrivant
  vite, déjà passée, dans la rue voisine, le long du passage). **Pas prouvé en jeu** : que les files de la porte 57 se vident.

## Cheveux des personnages assemblés (`-CrowdHair=0` pour aucun, `-CrowdGrooms=0` pour aucun groom)

Jusqu'au candidat 63 tous les passants étaient chauves (vidéo de la porte 59). Ce n'est pas un problème de cook : les têtes
de la foule de City Sample n'ont pas de cheveux à elles, c'est son code de personnage qui les ajoute (un groom lié au
visage, et une texture précalculée peinte sur le crâne), et notre assemblage (`UGTPCrowdSubsystem::DressFromCitySample`)
n'en donnait aucun.

Depuis le candidat 64 la foule porte les cheveux de City Sample, montés comme City Sample les monte (`FindHair`,
`GiveHair`, `AGTPPedestrian::SetGroom`, `SetHair`, `SetHairNear`) :

- **Ce que le projet contient est demandé au registre d'assets** sous `CrowdCharacterRoot` : les grooms
  (`Hair_<taille>_<coiffure>`), leurs cartes de cheveux (`…_CardsMesh_Group0_LOD0` à `LOD4`), les liaisons qu'Epic a faites
  de chaque groom pour chaque visage (`<sexe>/GroomBindings/GB_<maillage du visage>_<groom>`), les maillages de cheveux
  montrés de loin (`…_Helmet_LOD5`, `…_Mesh_LOD5`), les textures précalculées du crâne (`…_baked`) et les sourcils
  précalculés (`Eyebrows_*_baked`). La coiffure nommée dans `CrowdHairKeptForPlayer` (`PulledBack`) est laissée au joueur.
  Les cheveux sont dessinés là où est la tête dans la même image (`r.HairStrands.SwapType=3` dans `DefaultEngine.ini`) :
  le réglage d'origine du moteur (2) lit la place de la tête quand la coiffure est mise à jour, avant que la foule bouge,
  et ceux qui marchent avaient leurs cheveux une image derrière eux (passante au crâne à moitié nu, visite du
  23 décembre ; lu dans le moteur, à juger sur images).
- **Près du joueur, le groom** : un composant groom sur le visage, avec la liaison de ce groom pour ce visage et le groom
  que la liaison nomme (deux têtes du pack peuvent avoir un groom du même nom ; une liaison ne tient que sur le sien). En
  cartes de cheveux (`bCrowdGroomCards`, le `bUseCards` du composant), et seulement les grooms qui ont des cartes : les
  brins coûtent plusieurs fois plus. La classe et les propriétés du composant sont atteintes par leur nom, comme pour les
  grooms du joueur : le plugin HairStrands n'est pas une dépendance des modules. Il ne s'affiche et ne tourne qu'à moins
  de `CrowdGroomDistance` (20 m) du joueur : le tick d'un groom est son coût sur le fil du jeu (mesuré sur ceux du
  joueur), cette distance est donc le levier si le temps d'image monte.
  Il pend de l'os `head` du visage, remis en place par l'inverse de la pose de référence de cet os. Les grooms de City
  Sample ne suivent la peau du visage qu'aux niveaux 0 à 3 (`Skinning`) ; aux niveaux 4 à 7 (`Rigid`, à partir d'une
  dizaine de mètres) le moteur dessine les cheveux là où est leur composant. Jusqu'au 23/12/2026 ce composant pendait du
  visage lui-même : passé dix mètres, les cheveux restaient là où est la tête en pose de référence, derrière une tête
  penchée en avant. L'`AttachmentName` du composant reste vide : il réduirait l'encombrement aux seuls cheveux et
  rapprocherait les niveaux grossiers.
- **Plus loin, le maillage de cheveux lointain** de la coiffure sur la tête : un maillage statique est fixé à l'os `head`,
  remis en place par l'inverse de la pose de référence de cet os ; un maillage squelettique suit la pose du corps comme un
  vêtement.
  **L'inverse seul n'est juste que sur un corps aussi large que haut** (`GTPBoneHang.h`, `-CrowdHairOnHead=0`). Le moteur
  multiplie les échelles axe par axe, chacune dans son repère, et le premier axe de l'os de la tête pointe vers le haut :
  le chemin de la tête aux pieds prenait la largeur du corps, la tête sa hauteur. Quelqu'un de 8 % plus étroit portait
  ses cheveux 13 cm au-dessus du crâne, comme un chignon ; quelqu'un de 4 % plus large 6 cm trop bas, un bandeau sur les
  yeux, dès dix mètres (film du 26/12/2026). La place est maintenant calculée pour la taille du corps, à nouveau chaque
  fois qu'elle change (`SetSize`), pour le groom aussi. Journal : `crowd: hair on the head: for the width of the bodies
  it was up to N cm off`. Ni compilé ni vu au moment d'écrire.
- **Sous les deux, peint sur le visage** : sur chaque matériau du visage qui a le `HairAttributeMap` du matériau de tête,
  une instance dynamique prend la texture précalculée de la coiffure, des sourcils précalculés (`EyebrowsAttributeMap`)
  et `ShowBakedGroomTextures` (seulement une texture du même genre que celle qu'elle remplace, virtuelle ou non).
  Une coiffure sans texture précalculée prend des cheveux courts qui couvrent presque tout le crâne (`Coil` pour les
  femmes, `AfroFade` pour les hommes) : un groom dessiné rigide garde la forme de la tête pour laquelle il a été fait, et
  une autre tête passait au travers, à moitié nue (23/12/2026).
- **Couleurs** : une mélanine et une rousseur par personne, foncé plus souvent que clair, sur le matériau de tête et sur
  les scalaires des matériaux de cheveux dont le nom contient `Melanin` ou `Redness`. `CrowdBaldShare` (0,03) des hommes
  gardent le crâne nu.
- **Journal** : à la première personne habillée, `crowd hair: men: N styles in the project under …: AfroFade (groom yes,
  cards yes, bindings 3, far mesh yes, painted yes), …`, de même pour les femmes (`NONE, they stay bald` quand le projet
  n'a rien) et `crowd hair: N groom bindings and N baked eyebrows in the project; …` ; une fois par visage et coiffure,
  `crowd hair: face m_001_nrw_FaceMesh, style AfroFade: groom …, binding …, cards asked for (bUseCards)` ou `…: NO GROOM
  on this head` ; une fois par matériau, `crowd hair: face slot N <matériau>: HairAttributeMap was …, set to …; eyebrows
  …` et `crowd hair: groom … slot N material …, its scalars: …` ; `crowd hair: NO material of the face … has a
  HairAttributeMap texture: …` ; toutes les 10 s, `crowd: dressed N times: groom on the head N (not made N), far hair mesh
  N, hair painted on the scalp N, eyebrows painted N, left bald N, no head material that takes hair N; grooms shown now N
  (most at once N); without a top N, without trousers or a skirt N, without shoes N (women N), without a face N`.
- **À copier** (assets hors Git, éditeur fermé, City Sample en lecture seule), comme pour les cheveux de Nicolito :
  d'après l'inventaire du 14 novembre le projet a un seul groom (celui du joueur) et deux textures de crâne, donc sans la copie la foule n'a
  qu'un crâne peint. `GTP_CROWD_HAIR=1` avec `tools/character/crowd_hair_deps.py` liste ce qui manque : les 27 liaisons
  des neuf grooms à cartes pour les visages 001 à 003 de chaque sexe (les grooms et leurs cartes suivent au tour suivant,
  comme dépendances des liaisons), les neuf maillages lointains, cinq textures précalculées et tous les maillages de
  vêtements que le code demande ; `tools/vehicles/copy_citysample_content.py --list Saved/CitySampleCopy/missing.txt` les
  copie (`--dry-run` d'abord, pour le poids) ; relancer les deux jusqu'à ce qu'il ne reste que des vêtements que City
  Sample n'a pas (« nothing matches »).
- **Pas prouvé** : rien en jeu. Pas connu d'ici : si un groom se lie sur un visage tenu à son niveau 4 et qui suit la pose
  du corps, ce que coûtent 24 grooms en cartes, si les maillages lointains sont statiques ou squelettiques et comment ils
  tombent sur chaque tête, si le visage au niveau 4 a un matériau avec `HairAttributeMap`. Les lignes ci-dessus
  répondent à chacune.

**Un groom créé en jeu demande ses états de pipeline avant de s'enregistrer (candidat 67).** Une fois les coiffures
copiées sur le PC (porte 65 : 6 styles pour les hommes, 5 pour les femmes, 31 liaisons trouvées), chaque passe qui
posait un groom sur un personnage proche levait un « handled ensure », environ 36 lignes `Error`, et faisait échouer la
règle « 0 erreur » de la porte : `PSOPrecache.cpp`, `!IsComponentPSOPrecachingEnabled() || bPSOPrecacheCalled`, sous
`AGTPPedestrian::SetGroom`. Le composant groom du moteur ne demande ses états de pipeline qu'au chargement depuis le
disque (son `PostLoad`) ; créé par `NewObject`, il arrivait à `CreateSceneProxy` sans l'avoir fait. `SetGroom` appelle
maintenant `PrecachePSOs` sur le composant une fois le groom, la liaison et les cartes posés et avant
`RegisterComponent`, comme le moteur le fait lui-même pour un maillage squelettique. La ligne `crowd hair: face …` se
termine par « pipeline states asked for before it registered ». **Non prouvé** : rien n'est compilé ; attendu à la
prochaine porte, aucun ensure `PSOPrecache` dans aucune passe.

**Chaussures.** Un haut, un pantalon ou une jupe et des chaussures sont chargés pour tout le monde (`LoadAny`, le premier
maillage de la liste que le projet possède). À la porte 55, l'homme braqué à 3 m porte des chaussures de cuir fauve
(`gtarun-aim.jpg`) ; à 10 m dans la vidéo de la porte 59 les mêmes chaussures se lisent comme des pieds nus. Pour les
femmes rien ne le montre : les matériaux listés à la porte 36 n'en avaient aucun pour ses chaussures. Le journal le dit
maintenant : `crowd: garments of the first man|woman: top …, bottom …, shoes …` (`NONE: … barefoot` quand le projet n'a
aucun des maillages), et le script ci-dessus liste les maillages de chaussures présents et rapporte les manquants.

La foule lointaine (silhouettes beiges au-delà des personnages proches) était un autre sujet : voir la section suivante.

## Les passants au loin sont habillés et marchent (`-CrowdFar=still` pour le mannequin d'avant)

Au-delà des 36 personnages proches, tout le monde était un même maillage figé, `CrowdMesh`, tiré du mannequin : nu,
beige le jour, blanc dans les phares la nuit, glissant sur le trottoir sans faire un pas. Chacun est maintenant un homme
ou une femme de la foule lointaine de City Sample (`FarManMesh`, `FarWomanMesh` :
`Crowd/VAT/Meshes/SM_{m,f}_tal_nrw_combined`, 2 044 triangles, un matériau).

- **Rien à calculer dans l'éditeur.** Leur matériau bouge le corps d'après deux textures, une ligne par image. Celles de
  City Sample contiennent déjà deux boucles, lues dans les fichiers : images 0 à 319 debout, 320 à 429 en marche (trois
  foulées, la boucle se referme). Mesurée sur les pieds, cette marche avance à 112 cm/s (`FarWalkSpeed`).
- **Cinq nombres par personne** (`GTPFarPeople.h`, sans moteur), dans l'ordre où le matériau les lit : première image,
  nombre d'images, rythme, boucle, instant de départ. Ils sont écrits quand quelqu'un part, s'arrête ou change d'allure
  de plus de 8 %, jamais à chaque image. Le rythme suit sa vitesse et sa taille, pour que ses pieds restent où ils se
  posent ; un changement d'allure garde la pose ; deux voisins ne marchent jamais au pas. Vêtements, peau et cheveux
  changent d'une personne à l'autre dans le matériau lui-même.
- **À copier d'abord** (contenu d'Epic, hors Git, environ 0,6 Mo, éditeur fermé) :
  `python tools/vehicles/copy_citysample_content.py --src <CitySample>/Content --dst GranTheftPraline/Content --list tools/pedestrians/far_people_files.txt`.
  Sans les deux maillages le jeu revient au mannequin et dit lequel manque.
- **Journal** : au départ `crowd: distant people: dressed, standing or walking (…)` ou `crowd: distant people: one still
  stand-in for everybody (…)` ; toutes les 10 s `crowd: distant people: N walking, N standing; since the start: N
  changes of loop or of pace`.
- **`CrowdRedraw=0`**, par défaut depuis le 26 décembre : les maillages lointains ne sont plus redonnés entiers au rendu à
  chaque image, seulement ce qui a changé (voir « Ce que les gens au loin coûtent au fil de rendu »). 1 : comme avant.
- **Vérifié hors moteur** (`tools/pedestrians/far_people_test.cpp`) : 300 personnes pendant dix minutes, aucune pose qui
  saute, des pieds à moins de 10 % de la vitesse, 1,3 personne écrite par image.
- **Critère, écrit avant les passes** : sur les mêmes images de rue de jour et de nuit, personne de nu, de blanc ou de
  figé en avançant au-delà de 25 m, personne tourné ailleurs que vers sa marche, les pieds au sol ; les images par
  seconde à moins de 2 % de la passe avec `-CrowdFar=still`.
- **Pas prouvé en jeu** : tout ce qui précède sauf l'essai hors moteur. **Limite connue** : il n'y a pas de course dans
  les textures, quelqu'un qui fuit au loin marche très vite (2,2 fois au plus) et glisse un peu.

## Le sol sous une personne, et aucun maillage lointain près du joueur (candidat 66)

Vidéo de la porte 62, de 96 à 140 s : des gens courent en l'air à la hauteur des boules des poteaux de feux, l'un se
tient sur un parasol, d'autres flottent à côté des arbres ; et dans la foule qui fuit certains sont encore des mannequins
blancs, dont un à 3 m de la caméra.

- **En l'air.** Le sol sous une personne était la première surface rencontrée depuis 4 m au-dessus du sol du joueur : le
  dessus d'un arbre, d'un parasol ou d'un poteau quand elle passait dessous, gardé jusqu'au regard suivant (toutes les
  2 s environ). Maintenant (`UGTPCrowdSubsystem::GroundUnder`, `GTPWalk::PickGround`, sans moteur) les surfaces de la
  ville sont rencontrées un composant après l'autre, depuis la hauteur de la tête (1,5 m) au-dessus de son propre sol,
  et son sol est la plus haute sur laquelle elle peut monter d'un pas (`GroundStepUp`, 35 cm) : ce qui la surplombe
  n'est jamais rencontré, un banc ou une poubelle laisse la place au sol qui est dessous. Quand toutes les surfaces sont
  plus hautes qu'un pas (une rampe montée en courant), la moins haute. Quelqu'un qui vient d'être placé prend la surface
  la plus proche du sol du joueur, cherchée depuis 4 m au-dessus. Vérifié hors moteur (`check_walk_logic.py`) : 12 cas
  sur 12 (arbre, poteau de feu, banc, bordure, rampe, cave, parasol au-dessus d'une table).
- **Dans le sol** (`CrowdFirmGround`, 1 ; film du quai Jean Moulin du 27/12 : une femme marche dans le trottoir jusqu'à mi-mollet). Une
  deuxième surface se trouve sous les trottoirs, une quarantaine de centimètres plus bas. Un seul regard à la verticale, par un joint
  entre deux maillages ou dans la fosse d'un arbre, la posait dessus ; le trottoir était alors plus haut qu'un pas, donc laissé de
  côté comme un objet, à chaque regard suivant. Maintenant (`GTPFirmGround.h`, huit regards à 2 m autour, seulement en cas de doute) une
  descente de plus d'un pas est un trou quand le sol continue autour, et elle reste à sa hauteur ; et une surface au-dessus d'elle,
  jusqu'à 1,5 m, est le sol quand elle continue autour, et elle y est remontée. Un banc, une jardinière ou une voiture s'arrêtent avant
  2 m ; au bord d'un quai le sol ne continue pas ; un escalier descend de moins d'un pas à la fois. Essai :
  `tools/pedestrians/firm_ground_test.cpp`. `CrowdFirmGround=0` : comme avant. Journal toutes les 10 s : `crowd: firm ground: ...`, combien de
  gens sont plus bas que ceux qui les entourent (0 attendu, sauf dans un escalier) et où, les trous non suivis, les gens remontés et où.
- **Mannequins blancs.** Ce ne sont pas des passants restés sans habits : c'est le maillage de la foule lointaine
  (`CrowdMesh`, un seul maillage figé tiré du mannequin). Les personnages complets vont aux gens les plus proches, 24
  jusqu'au candidat 65 ; quand plus de gens fuient autour du joueur, les autres étaient dessinés avec ce maillage, si
  près soient-ils. Maintenant `NearCount` vaut 36 (`-CrowdNear=N` pour mesurer un autre nombre sans build) et aucun
  maillage lointain n'est dessiné à moins de `StandInMinDistance` (25 m) du joueur : quelqu'un qui y reste sans
  personnage complet n'est pas dessiné tant qu'aucun n'est libre. Au-delà le mannequin ne changeait pas
  alors ; c'est maintenant une personne habillée qui marche (section ci-dessus).
- **Journal**, toutes les 10 s : `crowd: ground: N people standing more than 1.5 m above the player's ground within 60 m
  of him now (highest N m); since the start: most at once N, highest N m, a surface above the ground left aside N times`
  (une bonne passe garde les deux premiers à 0 sur sol plat) et `crowd: bodies: N full characters; people within 40 m of
  the player without one N now (most N), of whom not drawn because nearer than 25 m N now (most N)` (le dernier « most »
  dit si 36 suffisent).
- **Pas prouvé en jeu.** Pas connu : ce que coûtent 12 personnages complets de plus (13,4 ms de p50 de jeu mesurés avec
  24, pour une limite de 17,38), et si les gens vus noirs dans cette vidéo ne sont qu'à contre-jour (ceux à moins de
  20 m, soleil derrière la caméra, sont éclairés comme d'habitude).

- **La hauteur de chaque trottoir** (`CrowdWalkGround`, 1 ; film du quai Jean Moulin du 27/12 : un homme avance enfoncé jusqu'au torse,
  un autre jusqu'au cou). Les trottoirs n'ont pas de hauteur à eux : chacun cherchait le sol à partir de la hauteur qu'il avait, et une
  erreur menait à la suivante. Qui était placé à partir du sol du joueur là où la rue est plus haute d'un pas prenait la surface du
  dessous : la pente qui continue sous la rue, ou le sol plat du paysage lointain, posé 7 m plus bas sous toute la carte. Maintenant (`GTPWalkGround.h`) la hauteur est calculée une fois
  tout le long du trottoir, comme pour les voies des voitures : un regard tous les 1,5 m, toutes les surfaces rencontrées, et le chemin qui
  monte et descend le moins sans passer sous le sol ni sur un objet. Personne n'est mis plus de 1,2 m sous cette hauteur ni plus de 1,5 m au-dessus. Le
  calcul prend au plus environ 0,3 ms par image, trottoir le plus proche d'abord ; tant qu'il manque, comme avant ; il est refait quand la
  ville n'était pas toute là. Essai : `tools/pedestrians/walk_ground_test.cpp`. `CrowdWalkGround=0` : comme avant. Journal toutes les
  10 s : `crowd: ground along the walkways: ...`. Dans `crowd: firm ground`, les gens remontés au moment où ils sont placés sont
  comptés à part.

## Un corps à terre sort du chemin des voitures (candidat 66)

Porte du candidat 62, passe `-GTARun` : les lignes du trafic montrent cinq voitures passer `cruise -> waiting (ahead
GTPPedestrian_2147479682 …)` de 22:23:05 à 22:24:10, et la ligne de la foule compte `fallen 1` de 22:23:12 à 22:24:02,
puis 0. Ce n'est pas quelqu'un debout sur la voie : une personne de la foule qui marche n'a aucune collision, donc le
seul piéton que la sonde avant du trafic (un balayage sur les pions, les véhicules et les corps physiques) peut
rencontrer est un corps renversé, qui a le profil `Ragdoll`. La personne renversée reste où gît son corps jusqu'à ce que
le corps soit donné à quelqu'un d'autre, et chaque voiture de cette voie attendait derrière tout ce temps.

Depuis le candidat 66 un corps à terre depuis 3 s sort du chemin des voitures (`AGTPPedestrian::SettleRagdoll`, une
minuterie posée par `StartRagdoll`) : sa collision devient physique seulement (aucune requête ne le voit : la sonde, une
balle) et ignore véhicules et pions ; il reste donc étendu au sol et les voitures passent dessus sans le toucher.
Journal : `pedestrian <nom>: down for 3 s, the body leaves the cars' way …`. À la porte : aucune voiture n'attend
derrière le même `GTPPedestrian` plus de quelques secondes. **Pas prouvé en jeu.** Pas fait : la personne qui se relève
et s'enfuit (pas d'animation pour cela), et les voitures du trafic qui s'arrêtent pour les gens debout ou en marche
(elles ne les voient pas).

## Un corps projeté par la voiture du joueur reste borné et glisse de la voiture

Vidéo longue de la porte 74 (`-GTARun`, candidat 74) : à 75 s la voiture volée, vers 30 km/h, heurte un homme qui monte
à 4 ou 5 m, retombe sur le toit et glisse sur le côté gauche ; à 143 s et 148 s, à 38 à 40 km/h dans une foule, des
corps volent aussi haut et 15 m en avant ; à 160 s l'un retombe sur le toit de la camionnette. (À 80 s le corps est au
sol contre le flanc gauche de la voiture ; la tache claire sur le toit est son vitrage qui reflète le ciel.) Deux
causes dans le code :

- **La chute commençait dans la voiture.** La règle était « à moins de 170 cm du centre de la voiture » : une voiture
  mesure 4 m, le pare-chocs était donc déjà entré de 30 cm dans la personne quand son corps recevait sa collision, et la
  physique l'éjectait du volume de la voiture. La boîte de la voiture est maintenant lue une fois par image
  (`UGTPCrowdSubsystem::ReadPlayerCar`) et `GTPImpact::CarReaches` dit quand son extrémité qui avance va toucher la
  personne (son rayon, plus ce que la voiture parcourt en 0,05 s) ou quand un flanc la frôle. Quelqu'un à 20 cm du
  flanc n'est plus renversé.
- **Rien ne bornait ce que la collision de la voiture faisait ensuite au corps.** `AGTPPedestrian` tique maintenant
  tant que son corps tombe et tient chaque partie dans `GTPImpact::FBodyBounds` : jamais plus vite au sol que la
  voiture qui a heurté (fois 1,05), jamais plus de 3 m/s vers le haut, plus rien ne monte une fois le bassin à 1,4 m
  au-dessus du sol où la personne se tenait (sous le toit d'une voiture), rotation de 10 rad/s au plus, et une partie
  qui commence dans la voiture en est repoussée à 3 m/s au plus. Le lancer lui-même est la règle qu'a déjà le joueur
  renversé (`GTPImpact::ClassifyCarHit` : 5,7 m/s vers l'avant et 2 m/s vers le haut à 40 km/h), donné à tout le corps
  d'un coup : sur le bassin seul il faisait faire un saut périlleux.

**Un corps couché sur une voiture.** Bassin à plus de 60 cm du sol, ni en chute ni lancé (`GTPImpact::StepOnCar`) :
après 0,4 s le corps est poussé en travers de la voiture, vers son côté le plus proche, à 2,8 m/s ; encore là-haut
après 1,5 s (une autre voiture, ou la poussée n'a pas suffi), les voitures ne le retiennent plus et il tombe au sol. Le
compte ne commence que 0,8 s après le choc, le temps qu'une personne met à tomber.

Vérifié hors moteur (`python3 tools/ragdoll/check_impact_logic.py`) : un bassin frappé vers le haut à 20 m/s à chaque
image ne dépasse jamais 1,4 m de plus que le trajet d'une image, et culmine à 143 cm après un seul coup ; de 18 à
130 km/h, à 30 et 60 images par seconde, la personne tombe avant que le pare-chocs soit en elle ; un lancer libre n'est
jamais pris pour un corps couché sur une voiture. Journal, toutes les 10 s : `crowd: run over: N people hit by the
player's car, N bodies fell; highest a pelvis went above its ground … cm (bound 140), fastest part found … cm/s, …
frames brought back within bounds, … bodies slid off a car, … dropped through one` ; par choc `crowd: <nom> hit by the
player's car at … km/h …` et `pedestrian <nom>: falls, leaves at …` ; la ligne `down for 3 s …` se termine maintenant
par la hauteur maximale du bassin. **Non prouvé** : rien n'est compilé, rien n'est vu en jeu. Attendu dans la prochaine
vidéo longue : personne au-dessus du toit d'une voiture, aucun corps resté sur une voiture plus de 2 à 3 s, « highest »
à 140 cm ou juste au-dessus.

## Un corps tombé reste à sa personne jusqu'à ce qu'il soit immobile

La foule a 36 corps pour les personnes à moins de 40 m du joueur : un corps passe de celle qui a quitté le groupe le
plus proche à une personne plus proche. Une personne renversée à 73 km/h est 40 m derrière la voiture deux secondes
plus tard. Son corps, encore en train de tomber, lui était repris : sa physique et sa collision coupées en une image,
au milieu de ses contacts, et il était debout ailleurs à la suivante. Prise longue de la porte 92 : une personne tombe
à 150,2 s, la ligne `down for 3 s` de son corps ne vient jamais, et à 153,9 s le moteur physique signale un corps
désactivé dans un groupe qui s'endort (`Ensure condition failed: !PBDRigid->Disabled()`), 5,3 s pour écrire sa pile :
l'image a gelé 6 s. Le lien entre les deux est lu dans le code et dans l'ordre des lignes, pas prouvé.

Un corps tombé reste désormais jusqu'à ce qu'il soit à terre depuis ses 3 s et qu'aucune de ses parties ne bouge,
8 s au plus (`AGTPPedestrian::CanBeTaken`, `GTPImpact::BodyCanBeTaken`, vérifié par
`tools/ragdoll/check_impact_logic.py`). La foule le demande avant de reprendre un corps, et l'ancien sous-système des
piétons aussi avant de déplacer une personne lointaine. Un corps renversé reste donc dans la rue 3 s et plus au lieu
de 2. Journal : la ligne `crowd: run over` finit par `N kept with their person while they fell, N taken still moving`,
et les dix premiers corps repris en mouvement sont nommés (`pedestrian <name>: its body is taken … s after it
fell`). À la porte : chaque `falls` a son `down for 3 s`, aucun `Handled ensure`. Ni compilé ni joué à l'écriture.

## Voitures arrêtées sur un trottoir ou une rue piétonne (`-CrowdAvoidCars=0` pour les traverser comme avant)

Vidéo de la porte 59, de 130 à 180 s : la voiture du joueur est arrêtée dans une rue piétonne et les gens la traversent,
l'un d'eux monte sur le capot. Deux causes, deux réponses :

- **Le sol sous une personne** était un tracé de visibilité, qui s'arrête sur une voiture : la personne se tenait dessus.
  C'est maintenant un tracé sur les seuls objets statiques (`ECC_WorldStatic`, comme les tracés de sol des voitures), et
  ce qui dépasse de plus de 40 cm le sol 60 cm derrière la personne n'est pas pris pour du sol (un banc, une jardinière). Depuis
  le candidat 66 le sol se distingue de ce qui est posé dessus ou le surplombe par la section ci-dessus.
- **Une voiture sur le chemin se contourne** (`GTPWalk::AvoidBox`, sans moteur) : quatre fois par seconde le sous-système
  liste les véhicules du jeu arrêtés ou roulant à moins de 5 km/h à moins de `CarAvoidDistance` (70 m) du joueur, par la
  boîte de leur carrosserie vue de dessus, et les voitures MassTraffic lentes qui n'ont pas d'acteur. Une personne dont
  les 3,5 m suivants passent dans une boîte (45 cm de marge) prend une ligne à côté sur son trottoir ; juste devant elle
  s'arrête et se décale ; sans place d'aucun côté elle attend 4 s et fait demi-tour. Une voiture rapide ne se contourne
  pas : on la fuit ou elle renverse.
- **Journal**, toutes les 10 s : `crowd: cars: N standing or slow within 70 m of the player; people going round one N,
  standing in front of one N, within the body of one N; since the start: most within a body at once N, turned back at one
  N, something high not taken for the ground N times`. Une bonne passe garde « within the body of one » à 0 ou 1 (une
  voiture qui s'arrête sur quelqu'un).
- **Vérifié hors moteur** (`python3 tools/pedestrians/check_walk_logic.py`) : une voiture sur un trottoir, 20 personnes
  pendant 180 s. Sans contournement : 5 114 images dans sa carrosserie. Avec, sur 7 m de large : 0 image dedans et autant
  de passages (173 pour 174) ; sur 2 m de large : 0 image dedans, personne ne passe, tout le monde fait demi-tour après
  4 s. **Pas prouvé en jeu.**

### Personne dans une voiture arrêtée (`-CrowdCarBody=0` pour comme avant)

Image du 24/12 : le joueur descend de la voiture qu'il a volée, une femme se tient contre la portière, et sa tête sort
du toit. La voiture volée était bien dans la liste ci-dessus ; le journal ne comptait personne dedans, car il lit la
place sur le trottoir. Lu dans le code : le corps est dessiné à côté de cette place, poussé par le joueur, par les
autres et par les murs (`GTPBodySpace.h`), et cette poussée ignorait les voitures. Il l'a poussée dedans.

- **Le corps dessiné** est sorti de toute voiture arrêtée par le plus court (28 cm de marge). Entre la voiture et le
  joueur, il longe la voiture. Celle du joueur est relue à chaque image jusqu'à 11 km/h : on s'écarte sur ses côtés.
- **La place sur le trottoir** (`GTPWalk::HoldOutOfCar`) : ni l'écart de côté, ni le retour à la ligne en bout de
  trottoir, ni une place d'attente au bord ne font entrer quelqu'un dans une voiture ; après 4 s il repart dans l'autre
  sens.
- Même liste pour tout véhicule du jeu arrêté : celui du joueur, une voiture volée puis quittée, celle de la police
  après la descente des agents, une épave, sur un trottoir ou sur un passage.
- **Journal**, toutes les 10 s : `crowd: bodies and standing cars: N drawn within one now (most at once N), N held back
  from one now (most N)`. Attendu : 0 dessiné dedans, ou 1 un instant quand une voiture s'arrête sur quelqu'un.
- **Vérifié hors moteur** (`body_space_test.cpp`, `walk_sim.cpp`) : la scène de l'image, poussée dans la voiture sans la
  règle, jamais avec ; une voiture là où l'on attend, 3 entrées sans, 0 avec. **Pas prouvé en jeu.**

## Une voiture qui arrive vite : les gens s'écartent (`-CrowdDodgeCars=0` pour la foule de la porte 93)

Porte 93, la prise longue : la fuite filmée renverse 47 personnes, dont 16 en 10 s place Bellecour à 73 km/h, 12 à
26 km/h ou moins, souvent deux à cinq au même instant. Le journal ne dit pas où chacune se tenait. Lu dans le code :
personne ne regardait une voiture rapide, sauf au bord d'un passage piéton, et là seulement les voitures MassTraffic et
celle du joueur ; qui fuyait une sirène ou un moteur s'engageait sur un passage quoi qu'il arrive ; et une rue
piétonne a trois lignes de marcheurs, celle du milieu là où roule une voiture. Trois règles (`GTPWalkLogic.h`, sans
moteur) :

- **Sur son chemin** (`InTheWay`, `ComesAt`) : le chemin d'une voiture est pris tout droit, large comme sa carrosserie
  plus 70 cm de chaque côté, de son arrière jusqu'où sera son avant dans 1,5 s (35 m au plus). Une personne y est là où
  elle se tient, ou quand sa marche l'y amène dans les 1,5 s (au bout d'une arête tout le monde revient sur la ligne
  du trottoir).
- **En sortir** (`Dodge`) : elle met 0,1 à 0,45 s à réagir, une sur huit 0,7 à 1,2 s, puis prend le côté le plus vite
  dégagé. Un **bond de côté** à 3 m/s sur son trottoir, jusqu'à 60 cm au-delà du bord, et elle reste là jusqu'à ce que
  la voiture soit passée (une rue que la voiture longe) ; ou une **course le long** de son trottoir (un passage que la
  voiture traverse). Sans place, elle se serre aussi loin que le trottoir le permet. Pas une personne à terre, ni une
  personne tenue en joue.
- **Au bord** (`Step`) : une voiture sur le point de passer retient au bord même celui qui fuit quelque chose.

Les voitures rapides sont listées quatre fois par seconde avec celles à l'arrêt, et replacées là où elles sont à
chaque image : celle du joueur à partir de 14 km/h (elle ne renverse personne sous 18), tout autre véhicule du jeu à
partir de 40 km/h, donc la police en poursuite et le trafic legacy sont vus, par les passages piétons aussi. Seule la
voiture du joueur renverse ; on s'écarte des autres quand même. Qui bondit est tourné vers où il va et joue la course.

- **Journal**, une fois : `crowd: fast cars: people get out of the way of the player's car from 14 km/h and of any
  other from 40 km/h, …` ; toutes les 10 s : `crowd: fast cars: N coming fast within N m of the player now (his own:
  yes); people with one coming at them N now (most N); since the start: N leapt aside, N ran off along their walkway;
  people who run from something kept at a kerb by a car about to pass N now (most N)`. À lire avec `crowd: run over: N
  people hit by the player's car` : 47 à la porte 93.
- **Vérifié hors moteur** (`tools/pedestrians/dodge_test.cpp`, dans la CI) : une voiture menée tout droit le long d'une
  rue piétonne, 80 personnes dessus, à 26, 50, 73 et 99 km/h : 49 à 51 renversées quand personne ne bouge, aucune quand
  tout le monde est vif ; comme le jeu le joue, sur douze passes, 10 pour 475. Un passage piéton à 26, 60 et 99 km/h :
  2 à 4 sur 12 avant, aucune après. Un trottoir à 3 m de la ligne de la voiture : personne ne fait rien. Personne ne
  va plus vite que 6 m/s, et tout le monde repart une fois la voiture passée. La voiture de l'essai va tout droit et
  elle est vue à chaque image : une voiture qui tourne dans une rue prévient moins. **Pas compilé, pas joué.**
- **Ce que cela peut coûter** : des gens qui se rangent sur un trottoir que la voiture frôle à moins de 1,7 m de sa
  ligne ; une foule qui s'ouvre devant la fuite montre moins les corps qui tombent.

## La place que chacun garde (`-CrowdSpace=0` pour l'un dans l'autre, comme avant)

La foule marche sur les lignes d'un graphe où personne ne connaît personne. Images du 23 décembre : trois personnes braquées
debout l'une dans l'autre, des coureurs confondus, le joueur à l'intérieur de quelqu'un, un visage et une chaussure qui sortent
d'une vitrine.

- **La règle** (`GTPBodySpace.h`, sans moteur, `tools/pedestrians/body_space_test.cpp` en CI) : chacun garde sa place sur le
  graphe et son corps est dessiné à côté, par une poussée qui vient quand quelqu'un est trop près et s'en va avec lui. 58 cm entre
  deux personnes, 62 avec le joueur, jamais plus de 1,1 m de sa place. Qui marche s'écarte de qui il va croiser à moins de 1,6 m
  (depuis, à temps, deux secondes avant : « S'écarter à temps » plus bas).
  Pour les personnages complets, près du joueur, seulement.
- **Les murs** (`UGTPCrowdSubsystem::LookForWall`) : quatre fois par seconde pour chacun, deux tracés côte à côte de la rue vers les
  façades, objets fixes seulement. Les deux doivent s'arrêter à peu près au même endroit : un poteau n'est pas un mur. Qui est à
  moins de 34 cm de la façade en est écarté ; à plus de 60 cm dedans rien de lui ne se voit et il y reste.
- **La caméra** : celui dans lequel elle se trouve n'est pas dessiné.
- **Mèches blanches et roses** : la mélanine de chacun allait aussi aux réglages d'écart d'une mèche à l'autre
  (`MelaninVariationFine`, `MelaninVariationRough`, `WhiteMelaninVariation`), jusqu'à six fois leur valeur : des mèches
  blanches sur des cheveux bruns, éclatantes sous chaque lampe la nuit. Seuls `HairMelanin` et `HairRedness` sont changés ;
  `-CrowdHairStreaks=1` revient en arrière. À voir en jeu.
- **Cheveux allumés par derrière** : le modèle de cheveux laisse passer la lumière, bien plus qu'une surface mate n'en renvoie, et
  les phares et lampadaires n'ont pas d'ombre : ils traversaient les têtes et la chevelure entière brillait, blanche ou blonde
  au-dessus d'un visage noir. Les cheveux des passants passent sur le canal d'éclairage 1, que seul le soleil reçoit en plus du
  sien (`UGTPCrowdSubsystem::KeepLampsOffHair`) ; le ciel et la lumière indirecte les éclairent toujours. La nuit ils sont donc
  sombres, même sous une lampe. `CrowdHairLamps=1` revient en arrière. Des cheveux rose vif sont revenus le 26 décembre : cela
  se faisait quand le premier corps proche du joueur demandait ses cheveux, et les corpulences les avaient demandés avant ; et les
  cheveux de loin, plus récents, n'avaient jamais quitté les lampes. C'est maintenant fait avec la recherche elle-même, tous les
  cheveux créés passent par `TakeOffLamps`, de près ou de loin, et un soleil arrivé plus tard est cherché de nouveau. Journal :
  `crowd: hair and lamps: ...`, 0 éclairé par les lampes.
- **La peau à travers les vêtements** : la tête descend jusqu'aux épaules. `CrowdNeckTuckCm` (4, `-CrowdNeckTuck=2` comme à
  l'origine) rentre cette partie, comme pour le joueur ; pareil pour le policier, qui reçoit aussi les cheveux courts peints.
- **La ligne du journal, toutes les 10 s :** `crowd: room: on; pairs of people one in the other (under 40 cm) N now (most N), N where
  the graph has them; ...`. Un bon essai en montre 0 ou 1 pendant que le graphe en a plusieurs. **À juger sur images** : pas de peau
  aux épaules, personne dans une vitrine.

## Où les gens sont remis (`-CrowdRing=0` pour une place tirée dans toute la ville, comme avant)

Qui est à plus de 150 m du joueur est remis entre 25 et 120 m de lui. La place était tirée dans toute la ville, soixante fois par
personne et par image, et gardée quand elle tombait entre les deux. Les trottoirs de la carte s'arrêtent à la place Bellecour : quand
le joueur est dans sa moitié ouest, aucune place ne convient, et la recherche prenait 136 ms d'une image de 141 (trace du
24 décembre), soit 6 à 7 images par seconde.

- **La règle** (`GTPWalkRing.h`, sans moteur, `tools/pedestrians/walk_ring_test.cpp` en CI) : les trottoirs compris entre les deux
  distances sont découpés une fois, puis de nouveau quand le joueur a bougé de 2 m, et les places n'y sont tirées que là, avec les
  mêmes chances qu'avant. Aucun trottoir : rien n'est cherché. Au plus 12 personnes par image, et une demi-seconde sans chercher après
  quelqu'un qui n'a pas trouvé de place.
- **Pas d'entassement** : au plus une personne tous les 2,5 m de trottoir (`PlaceSpacing`), comptées par longueurs d'environ 20 m. Qui
  ne trouve pas de place continue de marcher où il est, à plus de 150 m. Sur les trottoirs de la carte d'origine : 300 personnes
  autour du joueur partout, sauf au bord ouest de la place (x = -9000), où 161 m de trottoir en reçoivent environ 170, et aucune plus à
  l'ouest, comme avant.
- **La ligne du journal, toutes les 10 s :** `crowd: put back: on the walkways around the player; N people in N frames, N tries a
  frame (most N), N ms a frame (most N); all the walking N ms a frame (most N); N m of walkway ...`. Attendu : moins de 2 ms partout.

## La rue que le joueur regarde (`-CrowdPassBy=0` pour la laisser telle quelle)

Les gens autour du joueur sont répartis sur tous les trottoirs à moins de 135 m, la plupart derrière des murs : sur les films du
24 décembre, la rue des Archers ne montrait personne la moitié du temps, avec treize personnes à moins de 30 m. Quand moins de 14
sont vues à l'image à moins de 50 m ou en route vers là, une de celles que personne n'a vues depuis 4 s, à 40 m ou plus, sans
occupation et sans corps complet, est prise toutes les 0,4 s et mise sur un chemin de 70 m au plus qui passe par l'endroit situé
35 m devant le joueur, plus loin quand il avance, avec un but au-delà (`GTPPassBy.h`). Si cet endroit est derrière un mur, le plus
proche que le joueur voit compte à sa place. Elle est mise là où le joueur ne la voit
pas (`IsSeen`), à 25 m ou plus : personne n'apparaît ni ne disparaît à l'image, et il y a autant de monde qu'avant, les rues que
personne ne regarde en ont moins. Pas au volant (plus de 7 m/s).

Quand il vient d'arriver (le départ, une mission, un hôpital : un saut de plus de 60 m), la rue elle-même est remplie dans la
première seconde, avant qu'il ne la voie, à partir de 8 m ; ensuite les gens vont et viennent comme ci-dessus.

**Devant un joueur qui court (`-CrowdRunAhead=1`, éteint par défaut depuis les premiers films).** Deux films du même trajet, aller et retour, une passe chacun : 11,7 personnes vues avec et 13,3 sans (12,6 et 11,1 à l'aller, 10,8 et 15,4 au retour), et moins de 57 images par seconde pendant 25 s au lieu de 10. Le modèle promettait 14,0 au lieu de 10,2 : il ne compte pas le retour. Une paire plus ancienne (frappe-2a) ne compare rien après 40 s, le joueur « avec » étant resté contre un mur (« crowd: put back » écrit où il est : deux lignes au même endroit, il est arrêté). Il traverse ces 50 m en dix secondes, et dépasse les gens envoyés
avant qu'ils y soient. Jusqu'à 4,5 m/s, en proportion : 1,5 personne de plus voulue par m/s, un envoi toutes les 0,25 s au lieu de 0,4,
sur un chemin de 50 m au plus au lieu de 70 (`GTPPassBy::AtSpeed`). Dans le modèle, sur la course mesurée en jeu rue de la République
(5,2 m/s, où il donne 10,2 personnes vues comme le journal du jeu) : 14,0, et 15,4 au lieu de 11,6 dans l'autre sens ; en marchant, 15,2
au lieu de 13,4 ; quatre ou moins 6 % du temps au lieu de 9. Le creux juste après le départ (environ 7 personnes) reste. Les moments les
plus chargés ont plus de corps près de lui : 55 à 58 images par seconde pendant 11 s en jeu, le joueur arrêté devant 25 à 29 d'entre
eux. D'où la suite.

**Pas plus de corps complets tout près que l'image ne peut en dessiner (`-CrowdCloseMost=0` : pas de limite).** À partir de 14
personnes vues à moins de 30 m, ou de 22 à moins de 50 m, personne n'est plus envoyé ; et au même rythme, la personne la plus proche
entre 25 et 60 m que personne n'a vue depuis 4 s, sans occupation, qui ne court pas et n'attend pas au bord d'un trottoir, part à 70 m ou
plus, hors de vue. Personne à l'image n'est touché : le nombre baisse à mesure que les gens s'en vont d'eux-mêmes
(`GTPPassBy::FWatch::IsFull`, `UGTPCrowdSubsystem::MakeRoom`). Dans le modèle, sur le trajet mesuré de l'essai du joueur (il court puis
s'arrête au croisement) : 41 personnes à moins de 30 m après 45 s d'arrêt sans ce réglage, comme le journal du jeu (42), 16 avec ; plus de
22 vues 0,4 % du temps au lieu de 4,7 ; toujours 16 vues à moins de 50 m. Le modèle n'a personne arrêté devant une vitrine ou en
conversation. Journal : la fin de « crowd: street », `within 30 m N at most, N put elsewhere to leave room`.

**Avec plus de 14 personnes autour, cheveux en mèches et poses complètes vont moins loin (`-CrowdCare=0` : les distances
habituelles).** Jusqu'à la quatorzième personne environ, jamais moins des trois quarts : cheveux en mèches de 20 m à 15, une pose à
chaque image de 15 m à 11, 20 par seconde de 25 m à 19. Cela bouge d'un dixième par seconde au plus (`GTPPassBy::CareShare`). Ombres et
niveaux de détail restent tels quels. Journal : la fin de « crowd: bodies ». Ni compilé ni vu en jeu à l'écriture.

**Seuls les plus proches dans l'image reçoivent une pose à chaque image (`-CrowdPoses=0` : selon la distance seule ; `-CrowdPoses=<combien>`).** Compté
par le moteur pendant que des gens couraient autour du joueur (etape-2r, 45 personnes à moins de 30 m) : le fil de jeu passait de 12 à
18 ms et l'image à 52 par seconde. Les décisions de la foule n'avaient pas bougé (1,2 ms, puis 1,0) : 17 poses par image étaient devenues
46, à environ 0,2 ms chacune avec leurs attentes, un tiers étant celles des voitures. Tous les gens autour recevaient une pose comme
s'ils étaient vus, ceux derrière la caméra aussi, car le moteur compte comme vu celui qui projette une ombre. Maintenant les 8 plus
proches dans l'image ont une pose à chaque image, les 8 suivants une image sur deux, les autres 12 à 20 fois par seconde, et ceux derrière
lui 12 fois (20 à moins de 5 m, leur ombre peut se voir) ; selon la distance comme avant quand cela fait moins (`GTPPoseShare.h`,
`tools/pedestrians/pose_share_test.cpp`). Dans le modèle : 21 poses par image, puis 11, quand 45 personnes courent autour de lui ; 45, puis 17,
dans une foule à moins de 15 m. Les mesures des pieds ne lisent que les corps qui ont une pose à chaque image. Journal : « crowd: poses:
N bodies posed a frame », avec la part des images sous 58 par seconde. Ni compilé ni vu en jeu à l'écriture.

**La même fuite, rejouée à l'identique (`-Pedestrians=mass -FleeTest`, `GTPFleeTest.h`, `GTPFleeScene.h`).** Deux parties n'ont jamais les mêmes gens au même endroit : un gain de quelques corps par image ne se distinguait pas du hasard. 12 s après le début (`-FleeTestAfter=<secondes>`), le héros est amené sur un tronçon droit et piéton de la rue de la République, toujours le même (`-FleeTestAt=<x>,<y>`, en cm, cherche ailleurs), après avoir vérifié que rien ne lui barre la route. 28 passants, toujours les mêmes, sont placés de 4 m derrière lui à 30 m devant, sur les trottoirs côte à côte. Deux secondes plus tard ils courent tous, dans le même sens que lui, pour fuir quelque chose à 14 m derrière lui, et lui court huit secondes, 45 m au plus, sans personne au clavier. Puis chacun est remis à sa place et tout recommence : une fois pour rien, puis cinq fois comptées, 40 s en tout. Les deux secondes de remise en place ne sont pas comptées. Les autres gens sont à des places tirées une fois d'un nombre fixe, à 55 m au moins, personne n'est envoyé dans la rue, et les tirages de la foule repartent des mêmes nombres à chaque fuite. Les commandes ne font rien, l'arrestation est coupée, le niveau de recherche remis à zéro. Restent libres : les voitures, la météo (`-DemoDeterministic=1` fixe leurs tirages), et les tirages de la marche elle-même.

Journal : « FleeTest: he runs from ... to ... », une ligne par fuite, puis « FleeTest: done: -CrowdPoses=8: 5 flights, N images in 40 s; X bodies posed an image (most Y); ... » avec la médiane, le 99e centile, la part des images sous 58 par seconde, la médiane et le 99e centile du fil de jeu, le nombre de gens qui courent à moins de 30 m de lui et la distance qu'il a courue. Quand les images sont tenues à 60 par seconde, c'est le fil de jeu qu'il faut lire : il montre un gain que la durée d'une image cache. « VOID (pourquoi) » au lieu de « done » : moins de 20 personnes autour de lui en moyenne, quelque chose l'a retenu, ou il n'a pas couru aussi loin à chaque fois (4 m d'écart). `-FleeTestQuit` quitte le jeu ensuite, dix secondes plus tard : un relevé CSV du moteur encore en cours est d'abord terminé et écrit. Le modèle, sur les trottoirs de la ville, compte 28 personnes à moins de 30 m tout du long, 22 corps animés par image selon la distance seule et 14 avec le compte tenu. Ni compilé ni lancé à l'écriture.

**Ce qu'une personne coûte à la carte graphique.** Une fois les poses comptées, `-FleeTest` est tenu par la carte : 15,4 ms par image contre 11 pour le fil de jeu. Le jeu dit maintenant ce qu'il dessine : une fois par modèle de la foule, « crowd: mesh ...: level 0 from 1.00 of the screen: V vertices, T triangles, S sections; level 1 ... » ; toutes les 10 s, « crowd: on the card: N full characters drawn, N at level 0, ... thousand vertices posed, triangles, draws, in the shadows ..., grooms ». `-FleeTest` dit la même chose de ses passants, et le temps de la carte (médiane, 99e centile) dans ses lignes.

**Plus léger dès que ça ne se voit pas (`-CrowdLevels=<pixels>`, 0,7 ; 0 : comme avant ; `GTPPersonCost.h`).** À moins de 20 m, le corps et les vêtements suivaient les niveaux du moteur, selon leur taille à l'écran, et le visage restait à son niveau 3 à toute distance. Maintenant, à partir de 7 m de la caméra, on prend le niveau le plus léger dont le contour s'écarte de moins de 0,7 pixel, calculé avec les vrais triangles de ce que porte cette personne, la largeur de l'écran et l'angle de vue : viser ramène le détail. Jamais plus grossier que le niveau 2 des gens à plus de 20 m ; le visage descend au niveau 5 au plus. Le moteur peut encore en choisir un plus grossier. À vérifier sur film : personne ne change de forme en s'éloignant, aucun visage ne change de teinte. Ni compilé ni vu à l'écriture.

**Des mèches à moins de 10 m de la caméra seulement (`-CrowdHairWithin=<cm>`, 1000 ; 0 : 20 m du joueur, comme avant).** Plus loin, la calotte de cheveux que City Sample montre lui-même de loin, sur le crâne peint. Viser ramène les mèches, et personne ne change sans arrêt à la limite. En plus, ces cheveux ne sont plus parmi ce que rencontrent les rayons de lumière (`-CrowdHairRays=1` : comme avant) : les corps en avaient été retirés pour la mémoire, les cheveux seuls y étaient restés, sans tête dessous. À vérifier sur film : ni éclair ni changement de teinte quand quelqu'un passe les 10 m. Ni compilé ni vu à l'écriture.

**Une ombre par personne au-delà de 9 m, et non quatre (`-CrowdShadowsWithin=<cm>`, 900 ; 0 : comme avant).** Jusqu'à 20 m du joueur, chaque vêtement était redessiné dans les ombres en plus du corps qu'il couvre. Au-delà de 9 m de la caméra, seuls le corps, le visage et une jupe le sont : l'ombre est plus fine d'un centimètre ou deux. À vérifier d'abord sur film, car cela n'a pas été vu : que les corps de City Sample sont entiers sous les vêtements (une ombre trouée au torse ou aux jambes dirait que non, et il faudrait alors mettre ce réglage à 0). Ni compilé ni vu à l'écriture.

**L'ombre entière de chacun (`CrowdShadowMetres`, 45 ; 0 : comme avant), et le dernier niveau au-delà de 18 m (`CrowdLastLevel`, 3 ; 2 : comme avant).**
L'ombre unique ci-dessus était une erreur : sur le film du quai Jean Moulin, le 26 décembre, l'ombre de qui s'éloigne disparaît d'une image à
l'autre et laisse une petite tache loin des pieds, celle de la tête. Les corps du pack ne sont pas entiers sous les vêtements, ce sont à peu près
des mains : au-delà de 9 m le torse et les jambes ne portaient rien, et à plus de 20 m du joueur personne n'avait d'ombre, alors que les corps
lointains, après 40 m, en ont une. Tout ce qu'un personnage complet porte fait maintenant son ombre, jusqu'à 45 m de la caméra, donc aussi loin
qu'il en est un. C'est l'ombre de ce qui est dessiné : rien ne change à 9 m ni à 20 m et elle tient aux pieds. Ce que cela coûte : dans
`-FleeTest`, 184 dessins et 328 milliers de triangles dans les ombres au lieu de 94 et 150, davantage avec ceux qui sont entre 20 et 40 m. Une
partie est regagnée par le niveau de détail : au-delà de 18 m de la caméra, là où le pack passe lui-même à son dernier niveau (un dixième de
l'écran) et où les gens étaient tenus au précédent, ce dernier peut être pris, avec moitié moins de sommets et de triangles, son contour à un
cinquième de pixel près. Journal : « crowd: shadows: N full characters, N of them cast the shadow of all they wear », « crowd: on the card ».
Test : `person_cost_test.cpp`. Ni compilé ni vu à l'écriture.

**Ce que les gens au loin coûtent au fil de rendu (`CrowdRedraw`, 0 ; 1 : comme avant. `CrowdFarPlain`, 1 ; 0 : comme avant. `CrowdFarSend`, 1 ; 0 : comme avant).**
C'est le fil de rendu qui tient l'image maintenant. Trois choses étaient refaites à chaque image pour des gens au loin :

- *Les corps lointains étaient refaits en entier* (`CrowdRedraw=1`) : leurs deux maillages quittaient la scène du rendu et y revenaient à chaque
  image, 300 personnes à chaque fois, en marche ou non. Cela date de la première foule habillée, où l'on cherchait la traînée derrière eux ; elle n'en
  venait pas. Leurs cheveux ne sont jamais passés par là, on ne dit que qui a bougé, et ils tiennent sur les têtes : les corps font maintenant de même.
- *Corps et cheveux étaient dans les champs de distance* (`CrowdFarPlain=0`), qui les réécrivaient à chaque image : 0,1 ms mesuré pour les seuls
  cheveux le 26 décembre. Un champ de distance connaît la pose du maillage, bras écartés, et non la marche que donne la matière ; les personnages
  complets n'y sont pas non plus.
- *Tout le monde était envoyé à chaque image* (`CrowdFarSend=0`), y compris les personnages complets dont le corps lointain est rangé et les gens
  arrêtés. Quelqu'un l'est maintenant quand il est décalé d'un tiers de pixel, corps et cheveux ensemble. À plus de 40 m, et 25 degrés hors de
  l'image, d'un demi-mètre.

Vérifié hors moteur (`far_people_test.cpp` : 270 personnes, une minute, la caméra qui tourne vite) : 62 envoyées par image au lieu de 270, et personne dans l'image n'est
jamais décalé de plus d'un tiers de pixel. Journal : « crowd: far people for the renderer: N bodies and N heads of hair sent a frame, of N people ».
Ni compilé ni vu à l'écriture : à regarder sur film, les gens au loin qui marchent, s'arrêtent, deviennent des personnages complets et redeviennent
lointains, avec leurs cheveux, de jour et de nuit.

**D'abord une machine au calme.** Le 26 décembre, le fil de jeu de la fuite est passé de 11,0 à 13,7 ms entre deux versions, et la version
n'y était pour rien : la marche de toute la foule, le même code pour les mêmes gens, prenait 0,24 ms par image dans tous les journaux
jusque-là, 0,33 pendant cette heure, et de nouveau 0,24 une demi-heure plus tard avec la même version. Autre chose occupait le PC. L'essai le
dit maintenant lui-même, « FleeTest: the machine: quiet » ou « BUSY ELSEWHERE, measure again » : ce que les autres programmes ont pris du
processeur pendant les fuites (au-delà de 4 %, un processeur sur 24, c'est trop), et ce qu'un calcul toujours identique a pris avant chaque
fuite. Deux lancements ne se comparent que si ce calcul a duré autant dans les deux. Pour les journaux plus anciens, lire « all the walking
... ms a frame ».

**Toutes les têtes du pack.** Chaque corps gardé prêt près du joueur recevait au hasard une des trois premières têtes de son
sexe : deux fois le même visage dans la plupart des vues. City Sample en a six par sexe. `GTPBodyKinds.h` les distribue comme
des cartes : toutes passent avant qu'une revienne, jamais deux fois de suite la même (`tools/pedestrians/body_kinds_test.cpp`).
Les têtes sont cherchées dans le projet ; celle du joueur est laissée de côté (`CrowdHeadKeptForPlayer`, `m_004`), tout comme une
tête à laquelle Epic n'a lié aucune coiffure de la foule, car une coiffure ne tient que sur la tête à laquelle elle est liée.
`tools/pedestrians/more_heads_files.txt` donne ce qu'il faut copier pour celles qui manquent (environ 90 Mo, hors Git) : cinq
têtes pour les hommes, six pour les femmes. Journal : `crowd: heads: ...`, avec les têtes distribuées et celles laissées de côté.
`-CrowdHeads=0` : les trois premières, tirées au hasard, comme avant.

**La même taille de près que de loin.** Les corps gardés prêts près du joueur avaient leur hauteur et leur largeur à eux, tirées
une fois : quelqu'un qui s'approchait pouvait grandir d'un dixième en une image. Il garde maintenant les siennes
(`GTPBodyKinds::SizeOf`) : sa hauteur, et jusqu'à 4 % de plus ou de moins en largeur d'épaules seulement, car un corps étiré
d'avant en arrière fait des pas plus longs que le chemin parcouru. `-CrowdSameSize=0` : la taille du corps, comme avant.

**Des gens forts et des gens minces.** Tout le monde avait le même corps du pack. Un quart des gens sont maintenant forts et un
cinquième minces (`GTPBodyKinds::BuildOf`, d'après le numéro de la personne, toujours pareil). Près du joueur, les 46 corps
gardés prêts sont habillés dans les trois corpulences, chacune avec les vêtements que City Sample a faits pour elle, et
quelqu'un qui s'approche en prend un de sa corpulence, le sien d'abord s'il est libre. De loin, le mesh lointain, qui n'a qu'une
corpulence, est dessiné 12 % plus large ou 7 % plus étroit ; quand aucun corps de sa corpulence n'est libre, il en reçoit un
autre, dessiné aussi large qu'il l'était. Les corps sont du contenu d'Epic, hors Git :
`tools/pedestrians/more_builds_files.txt` en donne la liste (environ 320 Mo). Une corpulence absente du projet n'est pas
utilisée. Journal : `crowd: builds: ...`. `-CrowdBuilds=0` : un seul corps pour tous. `tools/pedestrians/probe_bodies.py`
(lecture seule, dans l'éditeur) dit à l'avance si les marches vont aux trois corps.

**À chacun sa démarche.** Deux boucles, enregistrées sur un homme, faisaient marcher tout le monde, femmes comprises. City
Sample a enregistré des marches pour chaque sexe et chaque corpulence : `GTPBodyKinds::Walks` en liste 19, au moins trois par
sorte de corps, et un corps garde celle qu'il a reçue. C'est du contenu d'Epic, hors Git
(`tools/pedestrians/more_walks_files.txt`, 18 Mo) ; une sorte de corps qui n'en a aucune dans le projet marche comme avant.
`probe_bodies.py` a lu la vitesse de chacune (137 à 147 cm/s, contre 206 et 170 pour les deux boucles), nécessaire pour que
les pas restent où ils se posent ; sur leur propre corps, un pied glisse de 0,4 à 2,5 cm par pas. Journal :
`crowd: own walks: ...`. `-CrowdOwnWalks=0` : les deux boucles.

**Des visages qui vivent.** Un visage ne faisait rien : les yeux grands ouverts et fixes, la bouche fermée de quelqu'un qui
parle. Les six plus proches de la caméra, à moins de 6 m et dans l'image, clignent maintenant des yeux toutes les 2 à 6 s,
regardent là où la tête va se tourner, ouvrent la bouche par syllabes quand ils parlent, et montrent la peur ou la colère
(`GTPFaceLife.h`, vérifié par `tools/pedestrians/face_life_test.cpp`). Les visages de City Sample portent un rig
(`Face_PostProcess_AnimBP`) qui traduit des commandes de 0 à 1 en os des paupières et de la bouche, et ses animations de visage
ne sont que de telles courbes : `UGTPFaceAnim` les écrit lui-même, avec le cou et la tête pris sur le corps, donc aucune
animation n'est nécessaire. Les autres visages suivent le corps comme avant et ne coûtent rien. Journal : `crowd: faces: ...`,
avec ce dont le premier est fait, le temps pour en réveiller un, et de combien une paupière descend quand elle se ferme.
`-CrowdFacesMost=N` ; `-CrowdFaces=0` : aucun. Ces deux-là, `CrowdHeads`, `CrowdSameSize`, `CrowdBuilds` et `CrowdOwnWalks` se
règlent aussi dans `DefaultGame.ini`, section `[GTPCrowdSwitches]` ; la ligne de lancement garde la priorité.

**Pas d'homme dégarni pour l'instant.** La coiffure HairLoss de City Sample ne tient pas à trois mètres de la caméra : ses cartes
laissent voir le crâne en points, son maillage lointain en plaque carrée (film du 26/12). Ces hommes portent une des
autres coiffures ; les chauves restent. `CrowdHairLoss=1` : comme avant.

**Un visage s'éveille sans qu'on le remarque.** Chaque premier réveil coûtait 11 à 22 ms du fil du jeu dans une seule image (films
du 26/12, 59 images de plus sous 58 par seconde dans une fuite d'une minute) : l'instance et le rig de City Sample étaient
fabriqués à ce moment-là, une deuxième fois, et la première pose calculée tout de suite sur le fil du jeu. Tout est
maintenant fabriqué avec le corps, au démarrage ; chaque visage y calcule une pose, un corps par image, donc le rig est
prêt ; et un visage qui s'éveille calcule sa première pose dans son propre tour, sur les fils d'animation
(`UGTPFaceMesh`). Un seul à la fois, un par demi-seconde au plus, le plus proche d'abord (`GTPFaceLife::FTurns`).
Journal : `crowd: faces waking: ...`, avec le temps d'une première pose et le nombre d'images lentes parmi celles qui en ont
fait une. `CrowdFacesReady=0` : comme avant.

**Une tête reste sur son cou** (`CrowdHeadsKept`, 1). Vu une fois sur les images d'un tour de la place : un homme debout, la
tête à côté de l'épaule. Un visage qui vit était réglé pour s'épargner sa pose quand personne ne le voit, et le moteur
demande au tour de la pièce elle-même si elle a été vue. Endormi, il n'a plus de tour : la réponse reste celle d'avant, et
un visage endormi hors de vue (tous au démarrage, sauf ceux qui sont dans l'image) était dessiné dans la pose de ce
moment-là, quoi que fasse le corps ; quelques centimètres sur quelqu'un qui marche, une tête à côté du cou sur quelqu'un qui
se tient autrement. Un visage envoie maintenant toujours sa pose, comme les habits. Journal : `crowd: heads kept: ...`, avec
le nombre de visages endormis dessinés dans une vieille pose : 0. `CrowdHeadsKept=0` : comme avant.

**Personne ne s'arrête sur la chaussée** (`CrowdOffRoad`, 1). Un homme a lu son téléphone 20 s au milieu d'un carrefour, des
voitures tout autour (film du 27/12). On ne s'arrêtait déjà pas sur un passage piéton, mais les liaisons entre deux trottoirs
traversent aussi un carrefour, parfois sur 15 m, et certains trottoirs finissent dans l'axe de la rue suivante : un arrêt sur
treize, sur la vraie carte, était sur une voie. La foule lit maintenant les voies de la circulation (`<Carte>.lanes.csv`,
`GTPRoadway.h`), et personne ne s'arrête pour un téléphone, une vitrine ou une discussion sur l'une d'elles, ni à moins de 40 cm.
`CrowdOffRoad=0` : comme avant.

**Ni juste à côté du joueur** (`CrowdPlayerRoom`, 350). Sur le film du sud de la place du 1er janvier, un homme s'est arrêté pour parler à
1,5 m de la caméra et a caché un tiers de l'image pendant 45 s. Plus personne ne commence une occupation à moins de 3,5 m du joueur, de la
caméra ou de la ligne entre les deux ; les gens passent comme avant, et ceux dont le joueur s'approche restent. `CrowdPlayerRoom=0` : comme avant.

**Autour d'une voiture arrêtée sur le passage** (`CrowdRoundCars`, 1). Un passage fait 2 m de large et une voiture 4,4 m de long :
devant celle qui le barrait il n'y avait pas de place, donc les gens attendaient 4 s, faisaient demi-tour, attendaient 4 s devant
la voiture suivante, et ainsi de suite (une femme entre deux voitures et le joueur pendant 14 s, même film). Après 0,7 s ils
cherchent maintenant un chemin sur la chaussée, de coin en coin des voitures et autour du joueur à pied, jamais à travers une
voiture, et reprennent leur ligne derrière (`GTPRoundCar.h`) ; sans aucun chemin ils font demi-tour après 2 s, et plus tard à
chaque nouvelle fois. Dans le modèle, une voiture en travers de 36 façons : 726 personnes sur 864 n'avaient pas traversé après
25 s, maintenant toutes y sont. `CrowdRoundCars=0` : comme avant. Journal pour les deux : `crowd: the road: ...` au démarrage et
`crowd: off the road: ...`. Essai : `tools/pedestrians/roadway_test.cpp`, qui accepte les trottoirs et les voies d'une carte.

**Les gens suivent les feux (`CrowdGreenMan`, 1 ; `CrowdRoadSides`, 1).** La foule connaissait les voitures, pas leurs feux : on
traversait au bonhomme rouge dès qu'aucune voiture n'était à moins de 12 m, et on attendait au vert devant des voitures arrêtées à
leur feu.

- *Quel feu.* Celui des voies vraiment traversées d'un bord à l'autre (`GTPCrossingLight.h`, construit par
  `AGTPTrafficNetwork::BuildLights`), et non celui que désigne la direction de marche : elle donnait le feu de l'autre rue à 45 des 162
  passages qui en ont un. Les feux piétons sur leurs poteaux demandent de la même façon : le passant et le bonhomme allumé devant
  lui sont d'accord.
- *Au bord.* On part au bonhomme vert (`UGTPWalkSignalSubsystem::SecondsToCross`, 6 s avant que les voitures partent), chacun après 0,2
  à 1,6 s, et pas du tout quand le temps qui reste ne suffit pas au trajet (jusqu'à 14 s). Une personne sur cinq n'attend pas quand la
  rue est vide : aucune voiture dessus avant 7 s, aucune à moins de 15 m, celles que leur feu retient comprises. Jamais devant une
  voiture qui arrive. Un passage sans feu suit les voitures seules, comme avant.
- *Hors des passages.* Les trottoirs de la carte continuent par-dessus les rues de côté et à travers certains carrefours, où aucun
  bord n'était connu : la moitié des gens vus sur une voie étaient là. Les 503 endroits sont trouvés au démarrage d'après les voies
  (`GTPRoadSide.h`) et on s'y arrête comme à un bord de trottoir, en rangs, avec la même règle.
- *Mesuré dans le modèle* (`tools/pedestrians/crossing_light_test.cpp`, qui accepte les trottoirs et les voies d'une carte). Une rue
  avec voitures et passants : 32 à 61 % traversaient au rouge, 4 à 16 % maintenant, sur une rue vide ; pas de file de voitures plus
  longue, attente la plus longue 26 s. La vraie carte, 4000 personnes, 10 minutes : sur une voie hors des passages avec les
  voitures lancées, 2634 sur 5698 avant, 1 sur 5426 maintenant.
- *Pas au milieu (`CrowdMidRoad`, 500 cm).* Beaucoup de trottoirs de la carte finissent entre deux chaussées, dans un vide d'un ou deux
  mètres avec de la peinture ou une rangée d'arbres, et on attendait là, des voitures devant et derrière (vu quai Jean Moulin). Deux
  voies séparées de moins que cela sont maintenant une seule rue : le bord est avant la première (`GTPRoadSide::MoveKerbs`), qui arrive à
  un tel bout par un passage continue, et quand un même feu tient les deux rues, le bonhomme vert doit suffire pour les deux. Un
  trottoir pris entre deux voies d'un bout à l'autre n'a pas de bord : personne n'y attend pour un passage sans feu. Sur la vraie
  carte, 141 bords bougent et le temps passé à attendre au milieu d'une rue baisse de 92 %, sans plus de départs devant des
  voitures lancées ni d'attente plus longue. 0 : comme avant. Journal : `crowd: middle of the road: ...`.
- *Pas le long des voies (`CrowdOffLanes`, 1).* La carte pose le quai bas du Rhône au niveau de la rue : une de ses trois lignes courait sur
  194 m au milieu des voies du quai Jean Moulin, une autre au-dessus de la berge, où l'on voyait des gens 2,5 m plus bas que leurs
  voisins. Un trottoir posé sur les voies, ou entre deux voies d'une seule rue (`CrowdMidRoad`), pour les neuf dixièmes de sa longueur est retiré au démarrage, avec les lignes du même chemin à
  côté (`GTPRoadway::TakeOffLanes`) : 12 sur la carte, 1,2 km sur 37, et rien n'est coupé du reste. 0 : comme avant. Journal :
  `crowd: walkways on the lanes: ...`. Essai : `tools/pedestrians/roadway_test.cpp`.
- *Pas à côté d'une voiture qui attend (`CrowdPassHeld`, 1).* Qui s'écartait devant une voiture qui avance restait à côté d'elle jusqu'à
  son départ, 40 s au plus. Quand elle attendait ensuite son tour au carrefour, il restait avec elle entre deux voies, et d'autres avec
  lui. Il la contourne maintenant après une seconde, sauf si une voiture avance le long de lui (`FSettings::CarOutStill`, puis
  `GTPRoundCar.h`). Dans un modèle du carrefour du quai Jean Moulin et de la rue Gentil (trottoirs et voies de la carte, 150 personnes,
  plus de voitures qu'il n'en laisse passer), avec les deux points ci-dessus : 16,7 personnes debout sur la chaussée en moyenne, 4,5
  maintenant ; 25 par minute pendant plus de 8 s, 3,6 maintenant ; 5,9 voitures par minute, 8,6 maintenant. 0 : comme avant.
  Journal : `crowd: beside a car that waits for something else: ...`.
- L'un ou l'autre à 0 : comme avant. Journal : `crowd: the green man: ...` et `crowd: road sides: ...` au démarrage, `crowd: the lights:
  ...` toutes les 10 s ; « as it changed » doit rester près de 0.

**Le pied posé reste où il s'est posé (`GTPFootHold.h`, vérifié par `tools/pedestrians/foot_hold_test.cpp`).** Un pied glissait de 4 à
5 cm par pas en moyenne dans les films du 26/12, dont les trois quarts en travers de sa marche, et à peine moins avec les
marches propres à chacun : la plupart des pas étaient nets et un sur huit glissait de plus de 10 cm. Ce sont ceux de
quelqu'un qu'on déplace pendant que sa boucle marche tout droit : il laisse passer, revient sur sa ligne, prend un virage.
Deux choses maintenant. Le corps se tourne vers là où il va vraiment, de 35 degrés au plus, et la tête continue à regarder
le long du trottoir (`CrowdWayLean=0` : comme avant). Et pour les 8 personnes les plus proches dans l'image, la jambe se
plie pour que la plante du pied reste où elle s'est posée, jusqu'à 16 cm de là où la boucle la met ; elle y revient en
l'air (`CrowdFeetHeld=N`, 0 : personne). Ce qu'il faut à la pose n'est connu qu'une image plus tard, donc sa vitesse est
reportée ; dans l'essai, un pied qui glisse de 15 cm est tenu à 2 près. Journal : `crowd: feet held: ...`, avec le glissement
des pieds tenus et celui qu'ils auraient eu.

**La même coiffure au bout de la rue et sous le nez (`GTPCrowdHair.h`, `-CrowdSameHair=0` : comme avant).** Passé
vingt-cinq mètres, tout le monde avait la même peinture courte sur le crâne, et de près les cheveux du corps libre : un
chignon venait à l'un, une queue de cheval à l'autre. Chacun a maintenant sa coiffure, tirée de son numéro, et les
cheveux lointains de City Sample sur son maillage lointain jusqu'à 90 m (`CrowdFarHairMetres`) : un maillage instancié par
coiffure et par teinte, trois teintes, animé par les cinq nombres du corps lointain. On lui donne un corps libre qui a sa
coiffure, sinon la même silhouette (court, long, attaché, chignon, nu), sinon la plus proche ; une mauvaise silhouette
compte plus qu'une autre corpulence. Si ce n'est pas la sienne, il garde ensuite la nouvelle. Dans le modèle, avec deux
douzaines de personnes à moins de 25 m : sa propre coiffure 92 fois sur cent (21 avant), la même silhouette 96 ; tous les
corps pris, 69 et 84 ; la corpulence reste juste 79 fois sur cent. Les fichiers d'abord :
`tools/pedestrians/far_hair_files.txt` (0,5 Mo). Non couvert : de loin les chauves ont encore des cheveux peints, ils sont
dans le matériau lointain. Journal : `crowd: same hair of the start` (maillages manquants) et `crowd: same hair` toutes
les 10 s. Ni compilé ni vu au moment d'écrire.

**Les trottoirs doivent mener quelque part.** Ils s'arrêtaient à 60 m des maisons générées, au milieu de la plupart des rues de
côté : au bout de la rue Simon Maupin (la « rue des Archers » des films), personne ne pouvait tourner le coin, et tout ce qui
restait caché était plus loin que le chemin permis : 0 personne envoyée en 74 s. `pedestrians.py --join 140` suit une telle rue
jusqu'à la suivante (ici la rue Gasparin) et la laisse coupée comme avant quand elle ne mène à rien : 755 trottoirs au lieu de 565.

- **Modèle** (`tools/pedestrians/pass_by_test.cpp`, avec les trottoirs de la carte et le contour des maisons en arguments ; six
  fois 150 s) : avec les anciens trottoirs il n'envoie personne au bout de la rue Simon Maupin, comme le jeu. Avec les nouveaux, 2
  personnes y sont vues sans ce réglage et 12 avec, 13 au bout d'une seconde et demie ; devant les boutiques du départ, à 10 m du
  mur, où l'image montre 12 m de trottoir, 0 puis 4. En marchant ou en courant dans des rues animées, cela change peu. Le premier
  modèle devinait les maisons d'après les trottoirs, cachait une partie de la rue elle-même et promettait 13 personnes là où le jeu
  n'en envoyait aucune.
- **Coût :** huit personnes regardées par image (vingt pendant la première seconde) et, de temps en temps, seize places essayées au plus, deux rayons chacune quand elles
  sont dans l'image. Plus de corps complets sont à l'image : la fluidité est à mesurer de nouveau.
- **Ligne de journal, toutes les 10 s :** `crowd: street: N people seen in the picture within 50 m (least N, 14 wanted), N on their
  way; N put there as he came, N sent through it, N times nobody to send, N times no place out of sight; N ms a frame (most N)`. « appeared before the
  player's eyes » (plus haut) reste à 0.

## Des passants qui vont quelque part, et cela se voit (quatre interrupteurs)

Essai du 24 décembre, version `etape-1d` : les passants « font n'importe quoi ». Lu dans le journal et le film de cette
partie : des gens replacés dès 25 m, sous les yeux du joueur (148 en dix secondes de course) ; jusqu'à cinq personnes à
moins de 25 m pas dessinées du tout et jusqu'à 24 sans corps ; une direction tirée au sort à chaque coin, donc des
demi-tours et des rues traversées pour en revenir aussitôt ; personne n'attendait une voiture, car seules celles à plus de
40 km/h étaient vues, et aucune voiture ne freinait pour un passant, qui n'a pas de collision ; d'une boucle à l'autre en
une image, avec les mêmes grandes enjambées à toutes les vitesses.

| Interrupteur (0 = comme avant) | Ce qu'il fait |
| --- | --- |
| `-CrowdPurpose=` | Chacun marche vers un des 48 lieux de la carte (`GTPWalk::FindGoals`, plus court chemin, une traversée coûte un détour), garde son côté du trottoir dans les coins, va au bord avant de s'y arrêter et repart en 0,6 s. Le fichier a plusieurs bouts de trottoir pour un même coin, des traversées écrites deux fois et des voies qui finissent à côté d'une autre sans la rejoindre : `MergeNear`, `SplitNear` et `JoinNear` y remédient au démarrage de la carte. |
| `-CrowdUnseen=` | Personne n'est replacé dans l'image à moins de 110 m, sauf caché par un mur (`IsSeen` : deux rayons, seulement pour les places dans l'image). Qui n'a pas de corps complet est dessiné par le maillage lointain à toute distance. Qui en a un le garde tant qu'un autre n'est pas 4 m plus près, et en reçoit un de son sexe : dix corps de plus sont gardés prêts, cachés. |
| `-CrowdGait=` | Les boucles sont mélangées en 0,3 s (`UGTPPersonAnim`, sans blueprint d'animation). La marche est mêlée à l'attente pour raccourcir les pas, et jouée au rythme de la vitesse à laquelle on le voit avancer, poussées comprises (`GTPGait::StrideFor`). La vitesse pour laquelle une boucle est faite est lue sur les pieds de ceux qui la jouent. Qui regarde un accident reste debout et regarde : il ne se recroqueville plus. |
| `-CrowdTraffic=` | Les traversées voient le trafic à toute vitesse, sauf une voiture retenue par un feu rouge. Les conducteurs savent qui est sur une traversée (`GTPStreetPeople.h`) et s'arrêtent pour qui est sur leur chemin ou y sera avant qu'ils soient passés (`GTPPersonAhead.h`). |

Le film du même trajet en a montré une de plus : tous ceux qui sont près du joueur marchaient le corps tourné d'un quart
de tour, en crabe. Les corps du pack regardent vers +Y comme le mannequin, et étaient posés comme s'ils regardaient vers
+X (`-CrowdBodyYaw=0` pour revenir ; -90 sinon). Et qui marche est tourné vers où il va vraiment, pas le long de son
trottoir (`GTPWalk::WayGone`, avec `-CrowdPurpose`) : 8,0 puis 0,6 % de la marche à plus de 30 degrés, hors du jeu.

**Une voiture et des gens ne s'attendent plus l'un l'autre** (`-CrowdLeaveCar=0` comme avant) : celui contre qui une voiture
s'était arrêtée restait debout quatre secondes, faisait demi-tour, était toujours contre elle et s'arrêtait de nouveau ; le
conducteur l'attendait tout ce temps. Il marche maintenant dès que son chemin ne le rapproche pas de la voiture. Hors du jeu, 186
voitures arrêtées à un feu avec des gens qui traversent devant leur nez : 64 étaient encore là 25 s après le vert, puis aucune
(`tools/pedestrians/car_and_people_test.cpp`).

**Celui qui est devant une voiture qui l'attend s'écarte** (`-CrowdStepOut=0` comme avant) : en trente minutes de conduite, le
26 décembre, quatre files de 33 à 52 s se sont formées derrière un conducteur qui attendait « une personne ». Entre deux
traversées, les deux chemins de cette personne passaient devant le nez de la voiture : elle faisait demi-tour toutes les quatre
secondes et aucune des deux ne partait. Au bout de 2,5 s, elle marche maintenant devant le capot jusqu'au flanc le plus proche,
à 65 cm, y reste jusqu'au départ de la voiture (deux secondes sans voiture derrière elle, 40 s au plus) et revient à son chemin
(`GTPWalk::StepOutOfWay`). Avec une autre voiture des deux côtés, elle reste. Sur les trottoirs et les voies de la carte,
10 000 passages d'une voiture parmi 300 personnes : 64 attendaient plus de 10 s, 39 plus de 40 s, la plus longue 149 ; puis
aucune plus de 10, la plus longue 9. Journal : « stepped out of the way of one that waited N » dans la ligne « crowd: cars: ».

**Écarté pour de bon, et un conducteur qui avance** (26/12, quai Jean Moulin). En dix minutes à pied, une voiture au milieu du
carrefour est restée plus de six minutes « pour une personne » et a fermé quatre voies. La règle ci-dessus en était la cause :
celui qui marche à côté de sa ligne, pour contourner un banc ou quelqu'un (jusqu'à un mètre environ), s'écartait d'après sa ligne
seulement. Il se croyait à côté de la voiture, il était devant elle sur la route, jusqu'à 40 s, puis de nouveau. Là où les
trottoirs de la carte se rejoignent au milieu de la chaussée, d'autres prenaient le relais entre-temps. Son écart compte
maintenant. Et un conducteur n'attend plus sans fin des gens qui traversent l'un après l'autre (`GTPPersonAhead::Wait`) : après 5 s
d'arrêt il avance au pas, jusqu'à 1,2 m d'eux ; plus personne n'entre dans les 2,5 m devant son capot et celui qui y est s'écarte
aussitôt ; après 15 s (25 au début) il passe à 0,7 m/s, quel que soit le passant. Un feu rouge, un carrefour occupé ou une voiture devant ne
comptent pas : les gens traversent en paix devant lui. Le joueur à pied l'arrête toujours. `-TrafficPatience=0` : il
attend comme avant.

Sur les trottoirs et les voies de la carte, une voiture qui passe là parmi 450 personnes, 6 fois 10 minutes : plus longue attente
226 s, 25 attentes de plus de 40 s pour 82 passages ; puis 6 s, aucune de plus de 10 pour 274. Le modèle tire au sort l'écart des
gens à leur ligne, et n'a pas d'autre voiture qui roule. Ni compilé ni vu en jeu à l'écriture. Journal : « traffic people: ...
comes on at a walk after 5 s: person N of the crowd, who ... » ; la ligne « traffic heads » nomme la personne, dit ce qu'elle
fait et combien il y en a eu.

**Encore jusqu'à 218 s pour une personne** (26/12, au même endroit, dix minutes avec les règles ci-dessus). Quatre causes,
toutes corrigées :
- Celui qui s'écarte se tenait à 65 cm du flanc de la voiture. La caisse de notre Clio fait 85 cm de chaque côté : il était à
  1,50 m de son milieu, juste là où le conducteur l'attend encore, 25 s à chaque fois. Il se met maintenant à 1,70 m du milieu
  au moins, à 40 cm du flanc là où une autre voiture ne laisse pas plus, et le conducteur ne le compte que là où la voiture le
  toucherait (1,15 m). Celui qui arrive s'arrête aussi loin, et ne retient plus un conducteur qui avance.
- Un conducteur oubliait ce qu'il avait attendu chaque fois qu'autre chose l'arrêtait, par exemple un carrefour pris à tour de
  rôle : 219 s sans jamais avancer. Il s'en souvient maintenant, et ne pousse toujours personne à un feu rouge ni devant un
  carrefour occupé.
- Arrêté 2 s derrière des gens, il rendait son carrefour, et le trouvait pris une fois qu'ils étaient passés. Plus maintenant
  quand il avance.
- Le dernier recours vient après 15 s au lieu de 25.

Et les conducteurs ne voyaient que ceux qui sont sur un passage. Sur la carte, 38 % des endroits où un trottoir passe sur une
voie ne sont pas des passages (un trottoir qui finit au milieu de la chaussée, une rue que les gens traversent en chemin) : les
voitures roulaient à travers ces gens. Ils comptent maintenant aussi, après la bordure comme sur un passage, ailleurs seulement
là où la voiture les toucherait. `-CrowdTellAll=0` : comme avant.

Le même modèle avec une caisse de 85 cm de chaque côté et les trottoirs tels qu'ils sont installés, 5 fois 10 minutes : plus
longue attente 25 s, 100 s avec un carrefour pris à tour de rôle ; puis 8 s et 6 s, aucun dernier recours. Gens vus dans une
voiture qui roule : 8,5 images par passage, puis une environ (celui qui marche dans le flanc d'une voiture qui passe). Un passage
prend 17 à 20 s, car les conducteurs s'arrêtent maintenant pour tout le monde ; 11 à 14 s avec les seuls passages piétons. Ni
compilé ni vu en jeu à l'écriture. Les lignes « traffic people: » et « traffic heads » du journal disent à quelle distance du
milieu de la voie se trouve la personne et depuis combien de temps le conducteur attend des gens.

**Son tour, qui que ce soit qui arrive** (27/12, au même endroit : encore 139 s pour une personne). Le journal disait « 0 s of it
for people » de presque tous les conducteurs arrêtés depuis une minute : leur patience ne repartait pas de zéro, elle ne courait
pas, parce que le carrefour devant était occupé ou qu'une voiture était proche. Quand leur tour venait, des gens étaient devant
eux et ils le rendaient. Maintenant :
- tout ce qu'il attend compte, les gens, son tour au carrefour, la voiture devant les gens ; pas un feu rouge, où les gens ont le
  bonhomme vert. Après 3 s, son tour le trouve prêt, et il dure 25 m, le temps de passer le carrefour (`GTPPersonAhead::FWaitRules`).
- Celui qui arrive reste au bord tant qu'une telle voiture est à moins de 6 m du passage, devant son capot
  (`GTPWalk::LookAtCarThatComes`), 45 s au plus comme devant toute voiture ; celui qui est sur la chaussée continue. Le conducteur
  roule jusqu'à 2,5 m/s parmi eux, et ils voient sa voiture comme une voiture arrêtée : ils la contournent, et celui qui s'est
  écarté recule encore quand elle tourne vers lui.
- Une voiture dont le capot a passé sa ligne garde le carrefour (`FGTPJunctionClaims::KeepWithin`) : elle le rendait après 2 s, la
  suivante entrait et les deux se retrouvaient nez à nez. C'est ce qui fermait le carrefour pour de bon.

`-TrafficTurns=0` : tout cela comme avant. Dans un modèle du lieu (quatre voies qui passent à tour de rôle, 300 personnes sur les
trottoirs installés, 4 fois 5 minutes) : 53 voitures passées, puis 142 ; plus long arrêt pour une personne 130 s, puis 39 s, 10 sur
260 au-dessus de 20 s, la plupart à la ligne avec des gens qui passent entre-temps ; voitures en mouvement 9 %, puis 18 % ; gens
vus dans une voiture qui roule 13 vingtièmes de seconde par passage, puis 3. Ni compilé ni vu en jeu à l'écriture.

**La rue vit** (`-CrowdLife=0` comme avant) : sur dix personnes, trois environ sont occupées, les autres marchent
(`GTPErrand.h` ; modèle `tools/pedestrians/errand_test.cpp`, cinq minutes d'une rue de 70 personnes : 30 à 33 % occupées,
personne ne saute, personne ne se tient dans un autre). Certains s'arrêtent devant une vitrine (cherchée par trois lancers vers
les façades : les modules du kit qui ne sont pas des boutiques, ou fermées, sont écartés), certains au bord du trottoir avec
leur téléphone, certains à deux ou trois pour parler, chacun à son tour. Celui qui s'arrête quitte sa ligne, marche jusqu'à sa
place, y reste 6 à 90 s et revient ; les autres le contournent comme un banc. Un tir, une voiture ou un accident passe avant.

Une façade photographiée (`/PhotoFronts/`) est un seul modèle, dont le nom ne distingue pas une vitrine d'un porche : on s'y
arrêtait n'importe où. `tools/pedestrians/shop_windows.py` lit les vitrages dans les fichiers `<îlot>.glb` importés et écrit
`Content/City/Pedestrians/<carte>.windows.csv` (111 vitrines pour les sept îlots autour de Bellecour) ; les gens se tiennent
alors à 85 cm de l'une d'elles, ou passent (`GTPShopWindows.h`, `tools/pedestrians/shop_windows_test.cpp`). Sans le fichier, ou
avec `-CrowdWindows=0`, ils s'arrêtent n'importe où devant ces façades. La ligne « crowd: windows of the photographed fronts »
donne le nombre.

Ce que font les mains est calculé par-dessus les boucles (`GTPArms.h`, `tools/pedestrians/arms_test.cpp`), sans animation :
téléphone lu ou à l'oreille, une main ou les deux dans les poches, mains qui accompagnent la parole, sac de courses dans la
main gauche, téléphone levé par quatre badauds sur dix. Le bras plie autour de l'axe propre du coude, lu sur la boucle, et
l'avant-bras partage la rotation du poignet. Le téléphone et le sac sont des boîtes accrochées à la main. Une
main à l'oreille est placée d'après la tête et tourne avec elle (elle l'était d'après les épaules : sur un film du 24 décembre,
une femme qui regardait le joueur en téléphonant avait la main sur l'œil), et la tête ne tourne pas à plus de 20 degrés de ce
côté. Le téléphone va de l'oreille à la bouche et dépasse devant les doigts. Attendu sur un
film : à moins de 30 m, un tiers des gens occupés et un autre tiers avec quelque chose dans les mains, pas deux voisins qui
font la même chose en cadence, pas de main dans un corps. La ligne « crowd: life » donne les nombres. Les gens
qu'on vient de placer reçoivent une occupation 24 à la fois, à 0,05 s d'écart, au lieu des trois cents dans une même image (le journal lisait jusqu'à 2,9 ms dans la version `d52fb774`).

**Qui est debout et parle est vivant** (`GTPTalkLife.h`, `CrowdTalkLife=0` : comme avant). Sur les films du 27 décembre, ceux qui parlent
bougent les avant-bras et rien d'autre pendant une minute entière. Chez tous ceux qui sont debout pour quelque chose près du joueur, le poids
passe maintenant d'une jambe à l'autre toutes les 3 à 7 s : les hanches vont 3 cm au-dessus de la jambe qui porte et ce côté est le plus haut,
l'autre genou plie tout seul puisque les pieds restent où ils sont, et les épaules penchent de l'autre côté. Qui a la parole fait l'une de sept
choses avec ses mains pendant deux secondes, puis une autre (`GTPArms::SpeakKey` : mains ouvertes, main en avant à chaque accent, compter sur l'autre main, main
sur la poitrine, haussement, moulinet, repos), et son dos penche et tourne avec. Les tours de parole durent 2 à 7 s au lieu de 4,3 chacun. Les autres
regardent celui qui parle, ailleurs un instant de temps en temps, et hochent la tête ; qui parle regarde l'un puis l'autre. La tête et les yeux
suivent d'abord le joueur. Rien n'est chargé pour cela. Test : `talk_life_test.cpp` (540 personnes vues vingt secondes chacune : deux changements de jambe au moins,
trois choses différentes avec les mains pour qui parle sept secondes, celui qui parle regardé 79 % du temps) ; journal : « crowd: who stands lives ».
Pas vu en jeu au moment d'écrire.

**Certains s'assoient sur les bancs** (`-CrowdBenches=0` : personne). Un modèle dont le nom contient « Bench » est tâté en
travers, en 13 points, avec une boule descendue sur ses triangles : on en tire la hauteur de l'assise, et l'avant et l'arrière
(`GTPSeat.h`, `tools/pedestrians/seat_test.cpp`). Quelqu'un sans sac marche jusqu'à une place libre, lui tourne le dos et
s'assoit 25 à 100 s : le bassin recule et descend sur l'assise en 1,5 s, les pieds ne bougent pas et les jambes se plient pour
les rejoindre, si bien qu'aucune animation n'a à tomber juste sur le banc. Il lit son téléphone, appelle, ou a les mains sur les
genoux. Il est debout en 0,45 s quand il se passe quelque chose. De loin (remplaçants), il se tient debout devant le banc. L'assise
est la plus large partie plane entre 31 et 63 cm (59 pour le banc en bois de la ville), le dossier ce qui dépasse de 14 cm à côté ;
sur une assise haute il se met plus près du bord, pour que ses pieds restent au sol. Quatre bancs de la ville sont aussi connus par
leurs hauteurs (`GTPSeat::KnownBenches`), pour une version où seule une enveloppe répond ; le journal dit une fois par modèle ce qui
a été lu (« crowd: bench SM_... »).
Attendu sur un film : pieds immobiles, bassin sur le bois, personne dans le dossier ni dans son voisin. La ligne « crowd:
benches » compte les bancs, leurs places et les gens assis.

**Qui est assis ne reste pas figé** (`GTPSeat::FSettling`, `-CrowdSitLife=0` : il le reste) : toutes les 9 à 16 s il se met
autrement, en 1,6 s : droit, penché sur ses genoux les mains jointes, contre le dossier, une jambe allongée, ou les pieds sous
l'assise. Un pied qui bouge quitte le sol, et ne va pas plus loin que sa jambe. Entre-temps il regarde ailleurs toutes les 3 à 8 s,
sauf s'il regarde le joueur ou son téléphone, et il se balance un peu. Tout est tiré de son propre nombre : deux voisins de banc
ne bougent pas ensemble. Il quitte sa pose avant de se lever. C'est calculé par-dessus la boucle, comme l'assise : aucune
animation, corps proches seulement.

**Ils s'arrêtent sur un pas et tournent sur leurs pieds** (`-CrowdEase=0` : en une image, comme avant) : celui qui doit
s'arrêter finit le pas commencé (0,6 s, 45 cm environ, jamais au-delà d'une bordure ; sur-le-champ sous la menace d'une arme),
ralentit sur les 70 derniers centimètres avant sa place à un passage, et tourne à 170 degrés par seconde au plus sur place, 330
dans un coin de rue, 720 quand il fuit. Quand il tourne sur place, ses pieds se lèvent : une part de la marche est mélangée,
d'autant plus qu'il tourne vite (`GTPGait::TurnTo`, `TurningSteps`).

**D'autres façons de marcher et d'attendre** (`-CrowdMoves=0` : aucune) : une deuxième marche, une marche et une course
droites et huit façons d'attendre, prises quand `tools/pedestrians/make_crowd_animations.py` les a fabriquées (`CS_*`) ; la
ligne « crowd: moves » dit lesquelles.

**Chacun a son caractère** (`-CrowdNature=0` comme avant : tout le monde fuit un bruit, ou s'arrête et regarde, à la même
image) : sur cent personnes, 34 sont craintives, 26 discrètes, 10 se figent, 13 sont hardies et 17 curieuses, les mêmes toute la
journée, de près comme de loin (`GTPNature.h`, `tools/pedestrians/nature_test.cpp`). Il dit ce que chacun fait, avec 0,1 à 1 s
pour s'y mettre :

| | Craintif | Discret | Se fige | Hardi | Curieux |
|---|---|---|---|---|---|
| Coup de feu, mort | fuit | fuit, ou regarde d'abord à plus de 12 m | s'accroupit, puis fuit | fuit, ou regarde d'abord | fuit, ou regarde d'abord |
| Accident | s'écarte de quelques pas | regarde, ou passe | regarde, ou passe | regarde, ou passe | filme |
| Quelqu'un de renversé | fuit à moins de 12 m | appelle les secours ou regarde | regarde | proteste à moins de 15 m | filme |
| Conducteur sorti de sa voiture | fuit à moins de 8 m | appelle les secours ou regarde | regarde | proteste à moins de 13 m | filme |
| Bagarre | fuit | fuit à moins de 4 m, sinon regarde | regarde | proteste | filme |
| Le joueur le percute | s'écarte | proteste, regarde, s'écarte la deuxième fois | regarde | proteste, tourné vers lui | proteste |
| Le joueur le frappe à mains nues | fuit | fuit, ou montre ses mains, puis fuit | s'accroupit, puis fuit | rend les coups | proteste, puis fuit |
| Arme pointée sur lui | fuit ou lève les mains | lève les mains | lève les mains | fait face, mains devant lui, puis les lève | lève les mains |

Celui qui fuit un coup de feu court 9 à 16 s (4 avant) ; il entraîne les craintifs et la plupart des discrets, les autres se
tournent pour voir. Personne ne s'arrête sur la chaussée pour cela. La foule crie maintenant, comme les anciens passants. Les
délits du joueur arrivent à la foule par `UGTPWantedComponent::OnCrime`. Attendu sur un film : un coup de feu dans une rue animée
ne la vide pas en une image, on voit au moins trois comportements différents, et personne ne garde les mains en l'air ou le
téléphone levé indéfiniment. La ligne « crowd: natures » donne les nombres.

**Le hardi rend les coups** (`-CrowdHitBack=0` : la personne frappée continue son chemin, comme avant) : les poings levés, il se
tourne vers le joueur, vient à 1 m de lui sans quitter son trottoir, et frappe d'une main puis de l'autre, toutes les 1 à 2 s, pour
6 points de vie ; la garde et l'esquive du joueur comptent (`UGTPCombatMeleeComponent::Strike`). Il s'arrête au bout de 8 à 14 s, ou
quand le joueur est à 6 m, en voiture ou à terre, et fuit au cinquième coup reçu. Un coup lourd le met toujours au sol. Frappé sur
un passage piéton, tout le monde fuit. Lignes de journal : « is hit by the player », « hits back from ».
Le 25 décembre sur le PC, une passante a rendu neuf coups sans toucher personne. Frappée au milieu d'un pas, elle le finissait, dans
le joueur ; elle était dessinée repoussée à côté de lui, et se tournait vers lui depuis sa place sur le graphe, jusqu'à un quart de
tour à côté. Un coup coupe maintenant le pas, qui regarde quelque chose se tourne depuis l'endroit où on le voit, et qui se bat garde
80 cm avec le joueur au lieu de 62. La ligne de journal dit de combien de degrés le coup était à côté. `nature_test.cpp` joue la
scène des deux façons.

**Un coup se voit sur le corps** (`GTPFlinch.h`, `-CrowdFlinch=0` : rien à voir, comme avant) : les réactions enregistrées n'ont pas
d'effet sur ces corps, donc quelqu'un frappé au visage continuait comme si de rien n'était jusqu'à sa chute. Le dos plie maintenant dans
le sens du coup, les épaules tournent du côté d'où il vient, la tête part plus loin et un peu plus tard, et le tout revient en une
seconde environ, par-dessus ce qu'il fait (assis, au téléphone). Un coup léger le plie de 21 degrés, un coup lourd qui le laisse debout de
30, une balle de 20 (11, 19 et 13 au début, finis en un quart de seconde : le sens était bon sur les films du 25 décembre, mais il fallait les chercher image par image) ; une bousculade lui tourne les épaules, de 9 degrés ou, si le héros court, de 17. Les pieds ne bougent pas. Test :
`flinch_test.cpp` ; journal : « crowd: bodies that give way ». Pas vu en jeu à l'écriture.

**Qui prend un coup recule de quelques pas** (`GTPStagger.h`, `CrowdStagger=0` : le buste cède et les pieds ne bougent pas). Sur les films
du 27 décembre, la tête de quelqu'un frappé au visage part en arrière et ses deux pieds restent comme cloués. Il recule maintenant de 36 à
48 cm pour un coup léger, de 56 à 70 pour un coup lourd, en 0,8 s au plus, un pied après l'autre : celui qui est posé reste où il est dans la rue
pendant que l'autre se lève de 7 cm et se pose plus loin. Les hanches descendent de ce qu'il faut à la jambe la plus étirée. Il garde
l'orientation qu'il avait, porte la main droite à sa joue, la gauche devant lui, et reste là 1,6 s avant de revenir à sa place. Celui qui rend
les coups attend d'avoir les deux pieds au sol, et un poing déjà parti est arrêté. Percuté à plus de 3,3 m/s, il fait un pas hors du chemin
du coureur, les deux bras écartés. Deux regards derrière lui (à 45 et 110 cm) raccourcissent le chemin devant un mur ; sans place il reste et
plie seulement. Qui est assis, couché, accroupi ou saute devant une voiture n'est pas concerné. Test : `stagger_test.cpp` (30, 60 et 120 images par
seconde, dans toutes les directions : 2,4 cm de glissement au plus, tous pas compris) ; journal : « crowd: steps back ». Pas vu en jeu au moment d'écrire.

**Une personne sur quatre marche avec quelqu'un** (`GTPPairs.h`, `CrowdPairs=0` : tout le monde seul). Sur les films du 27 décembre
personne ne marche avec personne. Sur huit passants, deux vont maintenant ensemble : le premier va où il va, comme avant, l'autre marche à
76 cm à côté de lui, à son allure, du côté où il y a de la place, et passe un moment derrière lui là où un arbre, une poubelle, une voiture
garée ou un trottoir étroit ne laisse passer qu'une personne. Ils tournent et attendent aux feux ensemble, et ce qui ralentit l'un ralentit les
deux. Deux fois sur trois ils se parlent : qui a la parole bouge une main, l'autre bras suit les pas, et chacun regarde l'autre de temps en
temps. Aucun des deux ne lit son téléphone ni ne s'arrête devant une vitrine. Une frayeur, un coup ou une voiture qui arrive les sépare, chacun
pour soi comme avant ; ils se rejoignent quand ils sont à moins de 3 m dans le même sens, ou hors de vue. Test : `pairs_test.cpp` ; journal :
« crowd: pairs ». Pas vu en jeu au moment d'écrire.

**Devant une arme** (`CrowdHandsUp`, `CrowdArmedRoom`, `CrowdStepBack`, 0 : comme avant). Sur les images du 26 décembre, une passante aux
mains levées avait des dents noires aux aisselles. Ce n'est pas un trou : la boucle préparée monte le bras à 35 degrés de la verticale,
une bonne centaine de degrés au-dessus de la pose dans laquelle les vêtements sont faits, les petits os du pack qui modèlent l'épaule ne
suivent aucune de nos boucles, et la manche traverse le côté du pull, à l'ombre. Refait par le calcul sur le maillage lui-même, avec ses
os et ses poids, les mêmes dents sortent au même endroit. Les mains sont maintenant levées par les bras seuls
(`GTPArms::EGesture::HandsUp`) : coudes à hauteur d'épaule et un peu en avant, avant-bras droits, mains ouvertes à côté de la tête, jamais
deux personnes pareilles, un léger tremblement. Dessous, les jambes sont libres. Tout le monde, sauf qui se bat, est accroupi ou à terre,
laisse 120 cm au joueur pendant qu'il vise et 1,5 s après (62 avant : quelqu'un était collé à lui), en reculant à 1,2 m/s au plus, ni dans
un mur ni dans une voiture ; qui est tenu en joue tourne avec lui. Qui va en arrière joue sa marche à l'envers. Tests : `arms_test.cpp`, `body_space_test.cpp` ;
journal : « crowd: before the gun ». Pas vu en jeu à l'écriture.

**Il lâche ce qu'il tient** (`GTPLetGo.h`, `AGTPDroppedThing`, `-CrowdLetGo=0` : le sac reste dans sa main) : quelqu'un tenu en joue
levait une seule main, l'autre gardait son sac de courses. Les mains en l'air, les mains devant lui, les poings levés ou jeté à terre, il
lâche le sac et le téléphone qu'il tient ; parmi ceux qui courent, six sur dix environ lâchent le sac et la moitié le téléphone. Le sac
tombe droit puis bascule, le téléphone arrive à plat ; pas de collision. Ils restent là 45 s au moins et partent quand personne ne
regarde, 16 au plus dans la rue. Il n'a plus ni l'un ni l'autre jusqu'à ce qu'il devienne quelqu'un d'autre. Test : `let_go_test.cpp` ;
journal : « crowd: what they hold falls ». Pas vu en jeu à l'écriture.

**Qui fuit s'éloigne** (`GTPWalk::FleeHow`, `-CrowdFleeWise=0` comme avant) : sur le film, certains couraient vers le héros et passaient
juste à côté de lui. Le sens était choisi une seule fois, sur le premier pas du trottoir, et qui attrapait la panique fuyait la personne
qui l'avait, donc vers le héros quand il était derrière elle. Ils regardent maintenant 18 m plus loin le long des rues, des deux côtés,
prennent le chemin qui les garde le plus loin de lui, regardent de nouveau deux fois par seconde, ne font demi-tour que pour un chemin
nettement meilleur, et la panique dit ce qu'elle fuit. Ce qu'ils fuient suit le joueur quand c'était là où il était. Au fond d'une impasse
dont il tient l'entrée, ils restent debout et le regardent. Calculé par `tools/pedestrians/flee_test.cpp` sur les trottoirs de la ville :
1,0 % de ceux qui courent arrivaient sur un héros immobile, plus aucun ; 3,4 puis 1,2 % quand il court après l'un d'eux. Journal :
« crowd: running away ». Pas vu en jeu à l'écriture.

**L'arme dans la main du joueur se voit** (`-CrowdGunSeen=0` : seulement une arme tenue sur quelqu'un, ou un tir), à 9 m, par qui a
le joueur devant lui sans mur entre eux, plus tôt de près : le craintif fuit, le calme presse le pas, le figé regarde puis fuit, le
hardi tend les mains, le curieux filme. Sur un film du 24 décembre, des gens passaient à 1 m de l'arme sans rien faire. Journal :
« saw a gun in his hand ».

**On passe à côté des bancs, des poubelles et des poteaux** (`-CrowdThings=0` comme avant) : les cheminements ne disent rien de ce
qui est posé dessus, et des gens traversaient un banc. Les objets fixes qui arrêtent le joueur (35 cm de haut au moins, 7 m de
long au plus, posés au sol) sont cherchés autour de lui, un carré de 15 m à la fois (`GTPStreetScan`) ; un passant garde sa place
sur le graphe et on le voit à côté, assez tôt pour passer (`GTPStreetThings.h`, `tools/pedestrians/street_things_test.cpp`). Ce
qui n'a pas de collision se traverse encore, comme pour le joueur. Là où un objet remplit le passage, il continue tel quel. Ligne
de journal « crowd: street things » ; attendu : 0 dessiné dans un objet.

**La même personne de loin et de près** (`GTPPersonColours.h`, `-CrowdColours=0` pour les couleurs du corps) : la matière des gens
au loin tire peau, cheveux, haut et bas d'un seul nombre, que le moteur tire pour chaque instance. Qui s'approchait recevait un
des 34 corps habillés, avec ses couleurs à lui : cheveux et habits changeaient en une image, et les mêmes tenues revenaient. La
graine est maintenant la nôtre : le nombre de chacun est connu, et son corps de près prend les mêmes couleurs, soit le ton de la
peau (3 cases de l'atlas), les cheveux, le tissu du haut et du bas (`A_CrowdColor_main` ; jeans et chaussures restent comme ils
sont). Les habits au loin, presque noirs dans le pack, montent à 0,42 pour les hommes et 0,46 pour les femmes,
du noir au beige sur bleu marine en passant par le gris bleu et la brique (`-CrowdLightClothes=0` : 0,28 et 0,34, plus sombre,
et du vert sur du mauve pour les hommes). La teinte fait un tour complet avec ce nombre : un quart des gens était en lilas ou
en rose sur vert bouteille, et les plus clairs en vert acide. La teinte part maintenant un peu plus tôt et la plupart des roses sont sautés
(`FKeeper`, `-CrowdFewPinks=0` : ni l'un ni l'autre) : il en reste 11 % environ, et les plus clairs portent du beige sur bleu marine. Le
moteur tire les nombres dans l'ordre des instances : un nombre sauté reste à une instance de taille nulle, sept pour dix personnes
environ. La peau vient du même nombre, donc on en garde autant de chaque : 45 % claires, 30 % intermédiaires, 25 % foncées, comme avant
(`far_people_test.cpp` tolère deux points). Qui revient
retrouve son corps si personne ne l'a pris. La coupe des habits et des cheveux peut encore changer. Deux hommes sur cinq
paraissaient chauves : la calvitie et la coupe rase, simple peinture, sortent cinq fois moins souvent (`CrowdScantHairShare`), et
la coupe rase prend les cheveux courts peints pour le joueur. Journal : « crowd: colours ».

**Quatre façons de s'habiller** (`GTPPersonColours::EWardrobe`, `-CrowdWardrobes=0` : une seule pour tous). Peau, teinte et clarté viennent
d'un seul nombre : sur les films du 25 décembre, toute la rue portait une seule ligne du nuancier, kaki, gris et mauve. Il y a maintenant un
corps lointain d'homme et un de femme pour chacune de quatre garde-robes, avec ses propres nombres dans la matière : l'habituelle (deux sur
cinq), une pâle (blanc, bleu clair, crème), une profonde (ardoise, marine, bordeaux, brique) et une sombre (noir). Le corps proche reçoit la
même : personne ne change d'habits en chemin. Dans le modèle, les hauts de 14 personnes qui passent se ressemblent deux fois moins (11 % des
paires au lieu de 20), avec autant de chaque peau. Huit corps lointains au lieu de deux : quelques appels de dessin de plus, pas plus de gens,
à mesurer. Journal : « crowd: clothes », avec tout ce que la matière lointaine accepterait d'autre. Ni compilé ni vu en jeu à l'écriture.

**Habits d'hiver** (`GTPWinterClothes.h`, `-CrowdWinter=0` : les quatre garde-robes). Même avec quatre garde-robes, une couleur ne dépasse
jamais 0,4 dans la matière lointaine, et le pantalon a toujours la teinte opposée du haut. Une copie de cette matière lit à la place deux
couleurs de l'instance, un manteau et un pantalon, après les cinq nombres qui disent ce que la personne fait. Elles viennent d'une liste
pour décembre : plus de la moitié des manteaux sont sombres (noir, anthracite, marine), quatre sur dix neutres (gris, camel, kaki, brun,
blanc cassé ; plus de gris clair, de camel et de beige depuis le film du 26/12/2026, où l'ensemble tirait vers le sombre), un sur vingt est rouge, bleu ou moutarde ; les pantalons sont des jeans, noirs ou gris, rarement beiges. La même personne porte
toujours la même chose, de près comme de loin ; la peau et les cheveux sont tirés comme avant et ne dépendent plus des habits : plus
personne n'est écarté. Deux corps lointains suffisent de nouveau, au lieu de huit. Les jeans proches restent ceux de City Sample. La copie
est un contenu d'Epic, hors de Git : `tools/pedestrians/make_far_clothes.py`, un script d'éditeur, la fabrique dans
`/Game/MetaHumans/GTP/FarClothes` sans jamais changer l'original. Sans elle, le jeu dit « crowd: winter clothes: OFF » et habille les gens
comme avant. Journal : « crowd: winter clothes: on, coats dark N, neutral N, vivid N ». Vérifié par `winter_clothes_test.cpp` ; ni compilé ni
vu en jeu à l'écriture.

**Moins de noir, et des plis dedans (`CrowdLessBlack`, 1 ; 0 : la première liste).** Sur les films du 26 décembre, presque tout le monde est sombre sur
sombre, et ce sombre est vide : 0 à 5 sur 255 en plein jour, ni pli ni couture, une silhouette la nuit. La liste avait un noir à 1,2 % de la lumière là
où le coton en rend 3 ou 4. Le tissu sombre est maintenant relevé à 3,4 % au moins, sa teinte gardée, de près comme de loin, et les pantalons du pack qui
ne luisent presque pas prennent le reflet de ses jeans. Trois hauts sombres sur dix sont retirés parmi les autres, et un haut sombre va moins souvent
sur un pantalon sombre : 15 % des gens sont sombres de la tête aux pieds au lieu de 40. Qui est posé dans la rue est habillé d'après ceux qui sont à moins
de 25 m de lui (`UGTPCrowdSubsystem::DressApart`), et un corps qui porte le même haut que quelqu'un tout près, dans les mêmes couleurs, n'est pas le premier
donné : dans le modèle, 1,2 % des paires se ressemblent au lieu de 6,5. Journal : « crowd: outfits: N full characters, N dark from head to foot, N pairs
dressed alike within 8 m ». Critère sur film : un tissu noir entre 15 et 45 sur 255 au soleil, aucune paire semblable à moins de 8 m sur trois films de
60 s. Vérifié par `winter_clothes_test.cpp`. Ni compilé ni vu à l'écriture.

**Chacun se tient à sa façon (`CrowdOwnStands`, 1 ; 0 : comme avant).** Sur les films, ceux qui attendent sont en rangs, les jambes écartées de la même
façon, les bras le long du corps, et la moitié joue la même boucle. City Sample a des façons de se tenir enregistrées pour chaque sexe et chaque
corpulence, longues de sept à quarante secondes, où l'on change d'appui et regarde autour de soi : quatre pour chacun des six corps
(`GTPBodyKinds::Stands`, fichiers dans `tools/pedestrians/more_stands_files.txt` ; sans eux, les boucles d'avant). Celle qu'il prendra est choisie
pendant qu'il marche à son allure, autre que celle de la personne la plus proche du même sexe et de la même corpulence, et sa marche ralentit avec elle :
il s'arrête dans la pose qu'il garde. Trois gestes de plus (`GTPArms.h`) : bras croisés, mains jointes devant soi, mains dans le dos. Qui attend à un
passage prend une de sept façons selon sa place dans le groupe, jamais celle de son voisin de côté ou de derrière ; devant une vitrine et parmi ceux qui
écoutent, la moitié de ceux qui ne faisaient rien en prend une ; qui porte un sac se sert de sa main libre. Et qui téléphone a le coude 15 cm sous
l'épaule : il était à sa hauteur, le bras tendu devant lui. Journal : `crowd: own ways to stand: ...` au démarrage, `crowd: ways to stand: N people stand
within 30 m, in N ways (N with the hands), N pairs alike within 3 m` (au moins cinq façons pour dix personnes). Essais : `arms_test.cpp`,
`body_kinds_test.cpp`, `errand_test.cpp`.

**Ce que les gens portent (`CrowdBags`, 1 ; 0 : les boîtes d'avant).** Les sacs étaient des boîtes du moteur d'une seule couleur, qui traversaient la
jambe, et personne n'avait rien sur le dos. City Sample a des sacs à dos faits pour chacun des six corps, deux sacs à main et une mallette (143 Mo de
fichiers, dans `tools/pedestrians/bags_files.txt`). Sur cent personnes, 24 ont quelque chose à la main (les femmes un sac à main de deux sortes ou un sac
en papier, les hommes une mallette ou un sac en papier) et 13 un sac à dos (`GTPCarry.h`) ; les sacs à dos existent en huit toiles, les sacs à main et
mallettes en sept cuirs, le papier en cinq couleurs. Le sac à dos pend de `spine_05`, là où ses bretelles reposent sur les épaules : lu en posant chaque
maillage sur les corps et un pull du pack, pas à l'œil dans le jeu. Le sac en papier est fait au démarrage par `GTPCarry::PaperBag` : soufflets pliés,
ouvert en haut, deux cordelettes, 290 triangles. Le bras est tenu un peu écarté du corps, pour que le sac pende à côté de la cuisse, et les doigts se
ferment sur la poignée (`GTPArms::FArm::Curl`). Avec un sac à dos, personne ne met les mains dans le dos, deux marcheurs sur cinq tiennent une bretelle,
et personne ne s'assoit sur un banc. Le téléphone aussi est celui de City Sample. Ce qui est lâché tombe tel quel.

La matière du pack pose sur un sac des images de tissu en 4K et 8K : 350 Mo de plus sur le disque pour un objet vu quelques secondes. Après la copie,
`tools/pedestrians/make_bag_materials.py` (script d'éditeur, une fois) donne aux maillages une matière légère à nous et fait préparer leurs images en
1024, 512 pour le téléphone : 15 Mo de mémoire vidéo pour les 13 images toutes vues à la fois, environ 25 avec les maillages (calculé, pas mesuré). Un
maillage qui n'y est pas passé n'est pas porté : un sac en papier à la place, pas de sac à dos, la plaque pour le téléphone. Les rayons n'en rencontrent
aucun, comme les corps. Journal : `crowd: bags: on; N of 10 meshes of the pack in the project`, `crowd: carried: of N people within 30 m, N have a bag in
the hand and N a backpack`. Essais : `carry_test.cpp`, `python3 tools/pedestrians/make_bag_materials.py`.

**Ils remarquent le joueur** (`GTPGaze.h`, `-CrowdNotice=0` comme avant) : sur le film il courait à moins d'un mètre des gens et
personne ne regardait ni ne bougeait. Qui le voit arriver en courant s'écarte de sa ligne environ une seconde avant
(`GTPBodySpace::FromRunner`, 95 cm) et revient ensuite ; pas qui lui tourne le dos. Les têtes se tournent vers le joueur qui
court à moins de 7 m ou s'arrête à moins de 2,2 m, de 65 degrés au plus, cinq secondes au plus s'il reste là ; sinon les gens
regardent un peu autour d'eux, davantage quand ils sont arrêtés. La tête et le cou tournent par-dessus les boucles
(`UGTPPersonAnim::TurnHead`). Tests : `gaze_test.cpp`, `body_space_test.cpp` ; journal : « crowd: notice ».

**Se laisser passer** (`GTPWalkFlow.h`, `-CrowdFlow=0` pour chacun de son côté) : personne ne connaissait personne sur les
trottoirs, et là où plusieurs se rejoignent cinq ou six personnes marchaient l'une dans l'autre. Dix fois par seconde, chacun
regarde deux secondes devant lui : qui arrivera second là où deux chemins se croisent ralentit, qui rattrape quelqu'un de plus
lent le double quand le trottoir est assez large et reste derrière sinon, trois secondes au plus. Hors du jeu, 300 personnes
autour de la rue de la République : quelqu'un à moins de 45 cm d'un autre 3,95 puis 1,33 % du temps, trois autres à moins de
1,5 m 1,01 puis 0,68 %, allure gardée à 99 %. Ce qui reste : surtout des gens qui traversent ensemble. Test :
`tools/pedestrians/walk_flow_test.cpp` ; journal : « crowd: letting others pass ».

**S'écarter à temps** (`GTPSidestep.h`, `CrowdAvoid=0` : comme avant). Sur le film du 26 décembre, un homme croise deux personnes de
front sur un passage piéton et passe à travers les deux, bras et torse compris. La poussée qui sépare les corps venait quand quelqu'un
était à 1,6 m, une demi-seconde avant la rencontre, celles de deux personnes s'annulaient, et les lignes du graphe ne changent pas sur
un passage. Qui a un corps près du joueur regarde maintenant deux secondes devant lui : chaque personne qu'il rencontrerait écarte les
façons de continuer qui finissent dans elle, chacun des deux fait sa moitié du détour (évitement réciproque optimal), et il prend parmi celles qui
restent la plus proche de la sienne, entre deux personnes comme à côté d'une seule. Il revient à sa ligne sans hâte. Retenu, sa place sur le
graphe l'attend ; retenu une seconde, il se fait plus étroit et prend sur sa droite. En dernier recours deux corps se séparent à 42 cm. Le joueur,
son arme, les voitures et les murs gardent leurs règles. Qui passe à moins de 85 cm de quelqu'un recule l'épaule de ce côté, jusqu'à
26 degrés, et regarde toujours devant lui (`CrowdShoulders=0` : non) ; pas deux personnes qui marchent ensemble. Hors du jeu, sur les
trottoirs de la carte où le film a été fait, 36 corps, deux minutes et demie : 8 fois quelqu'un à travers un autre à moins de 25 m, puis
aucune ; d'un côté à l'autre 54 fois par minute de marche, puis 5 ; personne retenu plus d'une seconde ; environ 0,02 ms par image. Test :
`tools/pedestrians/sidestep_test.cpp` ; journal : « crowd: stepping aside ». Pas vu en jeu à l'écriture.

Hors du jeu, sur les trottoirs de la ville (`tools/pedestrians/walk_purpose_test.cpp <Carte>.walkways.csv`), par personne
et par minute : demi-tours 1,00 puis 0,24, traversées commencées 2,27 puis 0,35, et 47 puis 65 m de l'endroit où il était
une minute avant. Les autres essais : `gait_test.cpp`, `person_ahead_test.cpp`.

Dans le journal toutes les dix secondes : « crowd: appeared before the player's eyes within 110 m » (0 attendu), « crowd:
bodies: ... not drawn » (0 attendu), « crowd: steps: the ball of a foot slips ... cm » (de là où le pied se pose à là où il part, dans la rue ; moins de 5 attendu ; la ligne plus ancienne « crowd: feet » lit la cheville, qui roule au-dessus d'un pied immobile, et ne le mesure pas ; chaque corps règle son allure sur ses propres pieds, `GTPGait::FTrim`), « crowd: bodies look ...
degrees off the way they go » (moins de 15 attendu), « crowd: crossings: ... waiting at the kerb » et, pour les voitures, « a person » parmi ce qui les retient.

## Personnages City Sample (par défaut ; `-CrowdCitySample=0` pour les mannequins)

Les 24 personnages proches sont assemblés à partir du sous-ensemble City Sample Crowds sous `/Game/Crowd` (hors Git) :
un corps, trois vêtements et un visage qui suivent le corps par pose maîtresse. Allumé par défaut depuis le candidat 43 :
à la porte du candidat 42, le jeu packagé tenait un game p50 de 11,49 ms avec eux (budget 13) sans erreur de matériau.
`-CrowdCitySample=0` ramène les mannequins d'avant (le maillage du corps du joueur) ; un projet sans le pack y revient de
lui-même et le dit (« crowd: assembled City Sample characters off, mannequins »). Avec les mannequins, le journal nomme
leur corps et leurs matériaux (« crowd: mannequin material slot … »).

### Matériau de tête

`M_Crowd_Head_v2` (`/Game/Crowd/Character/Shared/Materials/MetaHuman`) échoue sur une permutation à la cuisson SM6 : le base
pass Nanite (`TBasePassCSFNoLightMapPolicy`, `FNaniteVertexFactory`) demande 65 SRV et D3D en permet 64. Une permutation en
échec laisse toute la hiérarchie sans shader map, et le jeu packagé écrit « Loading a material resource None with an invalid
ShaderMap » et « Tried to access an uncooked shader map ID » dès qu'une tête se charge (celles de la foule et celle de
Nicolito, qui utilisent la même hiérarchie). L'éditeur ne demande jamais cette permutation, il ne montre donc rien.

City Sample rencontre le même échec et y répond dans son propre `DefaultEngine.ini` : `r.Nanite.AllowSkinnedMeshes=0`, avec
un commentaire qui nomme `M_Crowd_Head_v2` et ses plus de 64 SRV. Notre `[SystemSettings]` a la même ligne depuis le
candidat 41 : la permutation Nanite des maillages à squelette n'est plus compilée, le matériau d'Epic reste intact, et le
jeu packagé n'a plus de `LogMaterial: Error`, ni avec la foule ni avec Nicolito (porte du candidat 41). Conséquence : aucun
maillage à squelette du jeu ne peut être dessiné par Nanite.

### Coût des personnages proches

Chaque personnage proche suit l'économie des anciens piétons et des voitures de l'IA : au-delà de `NearDetailDistance` (20 m),
pas d'ombre et le niveau de détail `NearFarLOD` (2) pour le corps, les vêtements au niveau du corps (`bSyncAttachParentLOD`) ;
la pose est rafraîchie 20 fois par seconde au-delà de 15 m et 12 fois au-delà de 25 m (`bNearReduceAnimRate`), à chaque image
pour un corps qui tombe. Réglages dans `[/Script/GTPMass.GTPCrowdSubsystem]`.

### Animations des personnages assemblés

Les corps de City Sample ont le squelette MetaHuman, pas celui du mannequin : la marche, l'attente, la course et la boucle
mains en l'air sont cuites pour lui sous `/Game/MetaHumans/GTP/Anims` (`tools/character/retarget_player_animations.py`,
préfixe `MH_`). La boucle mains en l'air est `MH_A_HandsUp` (`CrowdHandsUpAnimation`) ; tant qu'elle n'est pas cuite, celle
du mannequin est jouée et le journal dit « ANOTHER SKELETON ». `-GTARun` enregistre ce que voit le joueur quand le braquage
réussit (`Saved/Screenshots/gtarun-aim.png`, `gtarun-aimclose.png`) : les états qu'il compte ne disent rien de la pose affichée.
