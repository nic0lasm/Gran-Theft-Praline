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
| Demi-tour en course (90 % de la vitesse dans l'autre sens) | 0,5 s au plus |

| Voiture (Clio, rue plate et sèche) | Visé |
| --- | --- |
| 0 à 50 km/h | 2,5 à 4 s |
| 50 à 0 km/h | 15 m au plus |
| Touche tenue 1,2 s à 50 (gaz tenus aussi), 80 et 100 km/h | jamais hors de ses roues (up.Z au-dessus de 0,9), glisse sous 15 degrés |
| 90 % du virage | 0,5 s au plus |
| De nouveau droite, touche lâchée | 0,6 s au plus |
| Droite et gauche trois fois depuis 80 km/h | up.Z au-dessus de 0,9 |
| Virage au frein à main depuis 50 km/h | 60 degrés ou plus, glisse sous 10 degrés pour de bon en 1,5 s, toujours en marche avant |

Une touche fait une seule chose ; dix lignes au plus à pied dans l'écran des commandes (`tools/ui/tests`).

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
- **Touches** : `IMC_Combat_Fight` (en visant ou en garde : Espace ou X esquive) et `IMC_Combat_Gun` (arme sortie : B
  recharge) prennent la touche et la consomment.

Les scripts (fuite filmée, conduites d'essai), le trafic et la police gardent la voiture avec laquelle ils ont été réglés.
Seul le centre de gravité abaissé de nos modèles est commun. `bHandsOn=False` dans
`DefaultGame.ini` (`GTPVehicle`) et `bEnabled=False` (`GTPFootResponseComponent`) rendent l'ancienne sensation.

## 5. Résultats

Premiers passages, 23/12/2026, trois sans trafic, dans une rue (le joueur butait sur la voiture garée et la voiture sur un
mur : les lignes à pied et celles des virages sont laissées de côté) :

| | But | Mesuré |
| --- | --- | --- |
| 0 à 50 km/h | 2,5 à 4 s | 3,34 s |
| 50 à 0 km/h | 15 m au plus | 9,8 m |
| Sur ses roues (up.Z), tous les passages | au-dessus de 0,9 | 0,92 au pire, mur compris |
| 90 % du virage | 0,5 s au plus | 0,39 à 0,43 s |
| Frein à main à 50 km/h | 60 degrés ou plus, sans tête-à-queue | 66 à 69 degrés au lâcher, puis 143 à 148 et marche arrière : manqué |

Le tête-à-queue venait d'aides réglées sur la vitesse dans l'axe de la voiture, qui tombe à rien quand elle est de travers ;
elles suivent maintenant la vitesse au sol. Prochains passages : sur le sol nu.
