# Sensation de marche et de conduite : le critère de l'étape 1b

*Version anglaise : [feel.md](feel.md).*

L'étape 1b de la feuille de route est acceptée quand le joueur note la marche et la conduite au moins 7 sur 10, à
60 images/s ou plus en 1080p sur le PC de référence. Les nombres ci-dessous passent avant : une version qui en manque un
ne lui est pas donnée.

## 1. Ce qui n'allait pas (candidat 115, première partie jouée à la main, 22/12/2026)

- La Clio s'est retournée à 99 km/h sur une rue plate, 7 s après le départ, et est restée sur le toit. Une touche tenue
  braquait les roues avant de 20 degrés à 80 km/h, où les pneus en utilisent 6 ; les pneus tenaient 2,1 g sous un centre
  de gravité à 71 cm, qui fait basculer la voiture à 1,07 g.
- La vue était lissée deux fois (lissage de la souris à pied ; recentrage, retard de position et de rotation au volant).
- Alt marchait et esquivait, B s'accroupissait et esquivait, X sautait et rechargeait. L'écran des commandes ne montrait
  aucun mouvement à pied.
- Le joueur commençait les bras écartés : la vérification qui corrige sa pose suit le temps du jeu, que le titre arrêtait.

## 2. Critère

| À pied | Visé |
| --- | --- |
| De l'arrêt à 90 % de la course | 0,3 s au plus |
| De l'arrêt à 90 % du sprint | 0,55 s au plus |
| De la course à l'arrêt | 0,35 s au plus |
| Demi-tour en course (90 % de la même vitesse dans l'autre sens, le corps tourné par là) | 0,5 s au plus |

| Voiture (Clio, rue plate et sèche) | Visé |
| --- | --- |
| 0 à 50 km/h | 2,5 à 4 s |
| 50 à 0 km/h | 15 m au plus |
| Touche tenue 1,2 s à 50 (gaz tenus aussi), 80 et 100 km/h | jamais hors de ses roues (up.Z au-dessus de 0,9), glisse sous 15 degrés |
| 90 % du virage | 0,5 s au plus |
| De nouveau droite, touche lâchée | 0,6 s au plus |
| Droite et gauche trois fois depuis 80 km/h | up.Z au-dessus de 0,9 |
| Virage au frein à main depuis 50 km/h | 60 degrés ou plus, glisse sous 10 degrés pour de bon en 1,5 s, toujours en marche avant |

| La touche de saut devant un obstacle (`-VaultTest`) | Visé |
| --- | --- |
| Barrière de 1 m et banc en courant ; barrière à l'arrêt | passe par-dessus, debout derrière, libre de ses pieds 1 s au plus après la touche en courant, 1,1 s à l'arrêt |
| Caisse de 0,95 m, en courant et à l'arrêt | monte dessus |
| Barrière avec un mur derrière, poteau | un simple saut |
| Les sept, et tout obstacle de la rue | jamais laissé dans quelque chose, jamais coincé |

Une touche fait une seule chose ; dix lignes au plus à pied dans l'écran des commandes (`tools/ui/tests`).

| Enfermé entre des voitures arrêtées | Visé |
| --- | --- |
| Une touche tenue, quatre voitures arrêtées autour de lui | sorti en 5 s au plus |
| De même, le nez d'une voiture du trafic et son conducteur devant lui | sorti en 5 s au plus, la voiture a reculé de 1 m ou plus, aucune ne l'a laissé passer au travers |

## 3. Comment c'est mesuré

- Sans le moteur : `tools/vehicles/feel_test` (dans la CI) vérifie `GTPDriveFeel.h` et `GTPFootFeel.h` sur une voiture
  réduite à deux essieux et une caisse qui penche. Le même modèle retourne le candidat 115 à 99 km/h. Un second, vu de
  dessus, passe les dérapages et les tours au frein à main avec la règle d'adhérence du moteur.
- Dans le jeu : `-SkipTitle -TestVehicle -FeelTest -FeelTestQuit` (`GTPFeelTest.h`) appuie sur les touches du joueur et
  écrit une ligne `feel: ...` par ligne des tableaux. Il crée un sol nu de 500 m, 200 m au-dessus de la ville, avec
  l'adhérence des rues : rien à heurter, avec ou sans trafic. À lancer trois fois : un seul bon passage ne prouve rien.
  Une ligne avec des points de santé perdus ne vaut rien. Entre les lignes à pied et celles de la voiture viennent quatre
  lignes sur la roue des armes ([combat.fr.md](combat.fr.md)).
- Puis le joueur.

## 4. Comment cela marche

- **Direction** (`AGTPVehicle::SteerByHand`) : le braquage qu'une touche peut demander baisse avec la vitesse (un virage
  de 1,1 g plus la glisse dont les pneus ont besoin) ; la touche y arrive en 0,32 à 0,42 s et revient en 0,18 s ; en
  dérapage, les roues se tournent vers où va la voiture.
- **Frein à main** (`GTPDriveFeel::YawHelp`) : la voiture est amenée à 110 degrés par seconde, de moins en moins au-delà
  de 30 degrés de glisse ; une fois lâché, la rotation est amortie jusqu'à ce que les pneus tiennent. Tout suit la
  vitesse réelle de la voiture, quel que soit le sens où elle pointe.
- **Équilibre** : centre de gravité à 46 cm (60 pour les fourgons) ; les pneus du joueur tiennent moins que ceux de l'IA,
  donc ils glissent avant que la voiture penche ; au-delà de 7 degrés, un ressort la ramène ; sur le côté, elle est
  remise sur ses roues après 1,2 s.
- **Départ et arrêt** : 45 % du couple à l'arrêt, tout à 25 km/h ; antiblocage des freins et antipatinage.
- **Caméra au volant** : pas de retard propre, hauteur lissée, plus loin à l'accélération, suit les pentes, se retourne
  après 0,8 s de marche arrière ; la vue intérieure tourne avec la voiture.
- **À pied** (`UGTPFootResponseComponent`) : accélération et adhérence minimales, posées après la mise à jour du Blueprint
  d'origine et avant le mouvement.
- **Retenu par un obstacle** (même composant, règles dans `GTPFootBlock.h`) : le 24/12/2026, le héros a couru sur place
  contre un banc pendant 16 s, en avançant à 10 cm/s : l'animation suit ce que la touche demande, pas ce que fait le corps.
  Maintenant, la demande est changée avant que le mouvement la lise. Sa forme est lancée devant lui sur la distance qu'il
  lui faut pour s'arrêter, en suivant le sol, pour qu'un escalier ou une pente ne soit pas un mur. Ce qui est plus bas que
  sa poitrine et finit à moins de 160 cm d'un côté (50 cm si c'est plus haut) est contourné ; devant le reste il ralentit,
  s'arrête s'il pousse à moins de 12 degrés de la perpendiculaire, et le longe sinon, à l'allure que le mur lui laisse.
  Dans un angle, ou retenu par quelque chose qu'aucun regard ne trouve, il s'arrête et réessaie toutes les 1,5 s. Les
  poubelles et panneaux qu'il renverse, ce qui roule et les voitures qui passent ne le retiennent pas. Quand il vise, se
  bat ou regarde en vue subjective, il n'est jamais dévié. Il ne pose pas les mains au mur : aucune animation n'existe pour
  cela. `-FootBlock=0` (ou `bAnswerObstacles=False`) revient en arrière. Lignes `foot block: ...` ; une fois par minute, le
  temps à pied, le temps de course sur place (allure demandée plus de quatre fois supérieure à la vraie), la plus longue et
  contre quoi : compté aussi quand c'est coupé. Modèle, avant puis après : banc 4,3 puis 0 s sur 5, mur 4,3 puis 0 s, angle
  de deux murs 5,2 puis 0,9 s sur 6 (`tools/vehicles/foot_block_test`). Pas encore vu dans le jeu.
- **Franchir et monter** (`UGTPVaultComponent`, règles dans `GTPVault.h`) : la liste des commandes dit « Sauter, grimper »,
  or il ne grimpait nulle part en ville. Le personnage a les animations, mais son Blueprint ne s'en sert que sur les blocs
  de son niveau de démonstration. Maintenant la touche de saut regarde d'abord devant lui (1,1 m à l'arrêt, 2,9 m en
  courant), tâte d'en haut le dessus de ce qui s'y trouve, et le fait passer par-dessus si cela fait 46 à 130 cm de haut et
  80 cm de profondeur au plus, ou monter dessus si c'est profond et plat. Les mêmes animations le portent, menées au bord
  puis au sol derrière par « motion warping ». Seulement s'il y a la place au-dessus et derrière, un sol derrière à 130 cm
  au plus sous le dessus (il peut toujours revenir ; pas par-dessus le parapet d'un quai), à moins de 50 degrés de la
  perpendiculaire, et sur quelque chose de large (pas un poteau). Ni les gens, ni les voitures, ni ce qui roule. Sinon la
  touche fait sauter comme avant. Coupé en route, il est posé là où il devait arriver ou là d'où il vient, deux endroits
  vus libres. Rien n'est regardé entre deux appuis. `-Vault=0` revient en arrière. Lignes `vault: ...` ; `-SkipTitle
  -VaultTest` (`-VaultTestQuit`) pose sept obstacles devant lui, `vault test: PASS 7/7`. Modèle dans
  `tools/vehicles/vault_test`. Pas encore compilé ni vu dans le jeu.
- **Touches** : `IMC_Combat_Fight` (en visant ou en garde : Espace ou X esquive) et `IMC_Combat_Gun` (arme sortie : B
  recharge) prennent la touche et la consomment.
- **Jamais enfermé** (`UGTPShutInGuard`, règles dans `GTPShutInLogic.h`) : le 23/12/2026, un fourgon et une voiture se
  sont arrêtés le nez contre le joueur, 0 voie libre sur 8, chacun attendant qu'il parte. Maintenant, quand il pousse
  depuis 0,6 s et qu'aucune des seize voies autour de lui n'est libre, les voitures du trafic qui ont la place reculent de
  1,5 m au plus et restent arrêtées 2 s. S'il est toujours là après 2,4 s de poussée, les voitures contre lui (trafic,
  garées, police, épaves) cessent de bloquer les gens jusqu'à ce qu'il en soit sorti. Lignes `shut in: ...` ;
  `-ShutInGuard=0` le coupe. `-FeelTest` le met entre quatre voitures sans conducteur (la seconde partie), puis
  emprunte la voiture du trafic la plus proche et met son nez contre lui (la première) ; sans trafic à côté, une ligne le
  dit et ce tour est laissé de côté. Grimper sur un capot n'est pas fait : le jeu n'a pas encore
  d'escalade. Des murs seuls : point suivant.
- **Jamais gardé dans un mur** (même classe, règles dans `GTPWallTrail.h`) : trois fois un bâtiment a laissé entrer le
  joueur et l'a gardé, l'image noire : 18 s à la porte 86, 47 s à la porte 101, 22 s le 23/12/2026, rue de la République à
  côté de SFR (la caméra est retenue à ses épaules, et ses épaules sont dans le mur). Ses douze derniers mètres sont
  retenus, une place tous les demi-mètres où il se tenait libre. Il est remis à la dernière : tout de suite quand son
  milieu traverse un mur, après 0,75 s quand un mur se tient dans son milieu, après 3 s de poussée quand des murs ne
  laissent aucune voie libre, après 3,5 s quand il a poussé sur trois quarts du tour sans avancer. Sans place retenue, il
  est posé à côté de la voie la plus proche. Les lignes `wall: ...` nomment le maillage qui l'a laissé entrer, pour
  réparer la carte : ce filet ne remplace pas la réparation. `-WallGuard=0` le coupe. `-FeelTest` l'enferme entre quatre
  murs, puis lui en fait traverser un. Et personne ne descend plus de voiture de l'autre côté d'un mur
  (`AGTPVehicle::FindExitLocation`) : derrière la façade d'un bâtiment la place était vide, donc prise pour libre.
- **Jamais tombé hors de la ville** (`UGTPFallGuard`, règles dans `GTPFallNet.h`) : sous les rues il n'y a rien, ou une
  surface que personne ne devait voir. Les 32 dernières places où il se tenait ou roulait sur un sol ferme sont retenues,
  une tous les 1,5 m. À 1,5 m sous la dernière et en l'air, il est tombé quand il n'y a pas de sol sous lui, quand la rue
  passe au-dessus du point où il est descendu, quand elle continue tout autour sans murs dessous (une trémie d'escalier a
  des murs), ou après 2,5 s loin sous les voies. Dans un fleuve : dans l'eau, ou posé sur son sol plat à 3 m ou plus sous le
  quai. L'image passe alors au noir et il est remis à la place la plus récente qui a un sol et de la place, à 2,5 m du bord
  au moins (7 m pour une voiture) : 1,4 s après le premier pas dans le vide, 2,6 s depuis un quai. Au volant, sa voiture
  revient avec lui, entière ; sa santé est celle d'avant, sa mission continue. Qui descend à pied ou en voiture sur une
  berge, dans un escalier ou un parking n'est jamais tombé, et y est laissé. Une voiture de police, un policier ou une
  voiture vide tombés sont retirés ; la dernière voiture qu'il a conduite est remise en place. Lignes `fall: ...`, avec la
  cause, d'où et vers où ; `-FallNet=0` le coupe. `-SkipTitle -FallTest -FallTestQuit` le fait tomber, puis lui dans une
  voiture, à travers la rue et dans le fleuve : `fall test: PASS 4/4` quand chaque retour prend 3 s au plus. Pas encore vu
  dans le jeu.

Les scripts (fuite filmée, conduites d'essai), le trafic et la police gardent la voiture avec laquelle ils ont été réglés.
Seul le centre de gravité abaissé de nos modèles est commun. `bHandsOn=False` dans
`DefaultGame.ini` (`GTPVehicle`) et `bEnabled=False` (`GTPFootResponseComponent`) rendent l'ancienne sensation.

**Ce que l'écran dit dans les premières minutes.** À pied, puis au volant, deux pages de touches de dix secondes
chacune (`UGTPInteractionComponent::AddFirstHints`) : se déplacer et monter en voiture, puis viser, les armes et la
carte ; les pédales, puis la vue, le klaxon et la carte. Les touches portent leur nom dans la langue du jeu seulement
(`GTPControls.h`). F sans la place de descendre le dit. La première étoile d'une partie dit comment une poursuite
finit. Un joueur tué en allant vers une voiture retrouve ses jambes en revenant.

## 5. Résultats

23/12/2026, trois passages sur le sol nu dans le jeu packagé, aucun point de santé perdu, la pire et la meilleure valeur
des trois :

| | But | Mesuré |
| --- | --- | --- |
| Course, sprint | 0,3 s, 0,55 s | 0,24 s, 0,37 s |
| Arrêt | 0,35 s | 0,25 s |
| Demi-tour | 0,5 s, à la même vitesse | 0,33 à 0,34 s, le corps à 0 degré de sa route (trois passages de plus ; avant, 300 cm/s au lieu de 500, voir plus bas) |
| 0 à 50 km/h | 2,5 à 4 s | 2,98 à 3,33 s |
| 50 à 0 km/h | 15 m au plus | 8,5 à 9,3 m |
| Virages à 50, 80 et 100 km/h | up.Z au-dessus de 0,9, glisse sous 15 degrés | 0,99, 2 degrés au plus |
| 90 % du virage | 0,5 s au plus | 0,38 à 0,44 s |
| De nouveau droite | 0,6 s au plus | 0,19 à 0,24 s |
| Droite et gauche trois fois depuis 80 km/h | up.Z au-dessus de 0,9 | 0,99 |
| Frein à main à 50 km/h | 60 degrés ou plus, moins de 10 degrés de glisse en 1,5 s, en marche avant | 66 à 70 degrés au lâcher, 80 à 85 en tout, 0,52 à 0,65 s, repart à 55 à 58 km/h |

- **Après le demi-tour, le joueur marchait à reculons.** Le personnage d'origine fait toujours face à la vue : la touche
  vers la caméra donnait 300 cm/s, de dos. Le but ne disait rien de la vitesse, donc la ligne passait ; il le dit
  maintenant. Le corps se tourne vers où il va, et fait face à la vue à la première personne, en visant, en se battant et
  pendant une seconde après un tir (`GTPFootFeel::FacesView` ; `bTurnToMove=False` dans `DefaultGame.ini` rend l'ancienne
  façon). Trois passages de plus : 90 % de 500 cm/s dans l'autre sens après 0,33 à 0,34 s,
  les autres lignes inchangées.
- **En visant sur place, il avait la taille tordue** : le buste suivait la vue, les pieds restaient. L'animation d'origine
  les tourne d'un pas à partir de 50 degrés, pour qui « veut viser » (`CharacterInputState.WantsToAim`), et personne ne le
  lui disait. `UGTPFootResponseComponent::TurnFeet` le fait ; `-AimTurn=0` : pieds laissés tranquilles, comme avant. Le
  journal dit après chaque visée : `on foot: aimed 6.0 s on the spot, hips 58 degrees off the view at most, 0.0 s beyond
  70`. Et les bras redescendent quand l'arme est rangée (`UGTPWeaponComponent::SetDrawn`) : ils restaient levés pendant
  une arrestation et après.
- **Ses bras suivent la vue vers le haut et vers le bas.** La pose de visée est une seule animation, à plat : en visant un
  toit, la balle y allait et l'arme restait horizontale. La pose du personnage est maintenant penchée avant que le corps
  visible la copie : le dos prend 45 % de l'angle, les bras le reste autour du milieu des épaules, pour que les deux mains
  restent sur l'arme (`UGTPWeaponComponent::LeanIntoAim`). Le journal compare l'angle de la vue et celui des bras toutes
  les 2 s : `weapon: aim lean: ...`. `-AimLean=0` : à plat, comme avant. Ni compilé ni vu quand c'est écrit.
- **La voiture glisse à peine** : 2 degrés au plus en virage. Si le joueur la trouve collée à la route, l'adhérence des
  pneus arrière est le premier réglage à revoir.
- Les premiers passages, dans une rue, avaient montré un tête-à-queue au frein à main (143 à 148 degrés, en marche
  arrière) : les aides suivaient la vitesse dans l'axe de la voiture, qui tombe à rien quand elle est de travers. Elles
  suivent la vitesse au sol.
