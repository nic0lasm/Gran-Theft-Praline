# Mobilier de rue cassable (0.4) : liste et comportements

Proposition du 2026-11-10, à valider avec le fil ragdoll et réactions physiques avant le
code. Elle couvre les objets déjà posés dans la rue de la République par
`tools/city/props.py` et `tools/city/details.py`, plus ceux du catalogue (vagues 1, 8 et 14)
qui le seront. Pour chaque objet du catalogue, on choisit un des trois comportements
ci-dessous, sur le modèle des jeux en monde ouvert : la ville réagit à une voiture lancée,
mais les immeubles et les ouvrages lourds tiennent.

## Trois comportements

| Classe | Ce qui se passe au choc | Technique proposée |
| ---- | ---- | ---- |
| **R : renversable** | L'objet part en corps rigide, roule, se renverse, peut être poussé à pied | L'instance HISM est remplacée au contact par un acteur physique (même maillage, collision simple, masse ci-dessous), qui se rendort après l'arrêt |
| **C : cassable** | Au-delà d'un seuil d'impulsion, il plie ou s'arrache à la base et tombe ; sous le seuil, il arrête ou dévie la voiture | Remplacement par un acteur physique avec une articulation à la base qui cède (seuil réglable), ou une Geometry Collection Chaos pour les seuls vitrages |
| **F : fixe** | Il arrête la voiture et l'abîme, il ne bouge pas | Rien à faire : collision bloquante actuelle |

Budget M1 proposé (à confirmer avec le fil optimisation) : 24 corps physiques réveillés au
maximum en même temps ; un objet tombé reste au sol 60 s puis disparaît hors champ, et
l'instance d'origine réapparaît quand le joueur est à plus de 80 m. Aucun objet cassable ne
projette d'ombre une fois au sol s'il fait moins de 0,5 m.

## Liste par objet

| ID | Objet | Classe | Masse (kg) | Remarque |
| ---- | ---- | ---- | ---- | ---- |
| W1-07, W1-08 | Corbeilles | R | 15 | Le sac transparent W1-07 peut lâcher des déchets W14-65 |
| W1-32, W1-33 | Conteneurs à roulettes | R | 25 / 45 | Roulent |
| W1-34 | Table de café | R | 12 | |
| W1-35, W1-36 | Chaises de terrasse | R | 4 | Volent loin : bon effet, peu coûteux |
| W1-38 | Parasol ouvert | R | 20 | Bascule avec son pied |
| W1-40, W1-41 | Ardoise, porte-menu | R | 6 | |
| W1-50, W8-29, W8-30 | Cônes, balises | R | 3 / 5 / 10 | |
| W1-51, W8-24 | Barrières de foule, en plastique | R | 15 / 8 | |
| W1-14, W1-55, W1-54 | Vélo, trottinette, deux-roues garé | R | 15 / 20 / 110 | Le deux-roues tombe sur le côté |
| W14-05, W14-79 | Laurier en pot, jardinière de terrasse | R | 40 / 60 | Lourds : glissent plus qu'ils ne volent |
| W14-78 | Chauffage de terrasse | R | 25 | |
| W14-73, W14-75, W1-60 | Cagettes, fûts, sacs-poubelle | R | 5 / 30 / 3 | |
| W1-04 | Lampadaire de style | C | 250 | Casse à la base au-delà d'environ 35 km/h ; sa lumière s'éteint (fil jour/nuit) |
| W8-01, W8-02 | Feux tricolores et piétons | C | 120 / 80 | Idem ; le feu tombé reste éteint |
| W8-05 à W8-17, W1-57 | Panneaux sur mât | C | 25 | Plient dès 15 km/h |
| W1-12 | Arceau vélo | C | 30 | Plie, ne s'arrache pas |
| W1-01 | Banc bois et fonte | C | 90 | S'arrache au-delà d'environ 40 km/h |
| W1-13 | Borne Vélo'v | C | 150 | |
| W1-24, W1-25 | Boîte aux lettres, horodateur | C | 60 / 80 | |
| W1-27 | Borne incendie | C | 80 | Arrachée : jet d'eau (effet de particules à prévoir) |
| W1-21, W1-39 | Abribus, pare-vent vitré | C (vitrage seul) | | Le verre éclate (Geometry Collection), la structure reste |
| W1-09 | Potelet anti-stationnement | F | | Les potelets de Lyon arrêtent vraiment les voitures |
| W1-17, W14-63, W14-64 | Grille d'arbre, troncs de platane | F | | Jeune arbre protégé W14-64 : C à discuter |
| W1-19, W1-22, W1-23 | Colonne d'affichage, kiosque, cabine | F | | |
| W1-30, W8-34 | Armoires techniques | F | | |
| W1-18, W1-31 | Fontaine à boire, colonne à verre | F | | |
| W13-xx, W6-xx monumentaux | Statues, fontaines, socles | F | | |
| Détails muraux et de toit | Descentes d'eau, plaques, bannes, cheminées | F | | Ils sont sur les murs, hors d'atteinte |

## Comment l'intégrer sans toucher à la carte

`tools/city/unreal/place_props.py` reprend cette liste dans sa table `BREAKABLE` (catalogue →
classe, masse) et tague chaque composant HISM concerné : `GTP_Breakable_R` ou
`GTP_Breakable_C`, plus `GTP_MassKg=<n>`. Les objets fixes n'ont pas de tag. À l'exécution,
`UGTPBreakableSubsystem` remplace l'instance touchée par un acteur physique (seuils : renversable
dès 3 km/h ; cassable au-delà de 400 J + 20 J/kg). Une version cassée du maillage pourra être
désignée par le tag `GTP_BrokenMesh=<chemin>`. La carte reste rejouable par script.

**Voitures, depuis le 25/12/2026** (`GTPCarFurniture.h`, `-CarFurniture=0` revient en arrière). Place Bellecour, une
voiture s'est arrêtée net contre un banc resté debout, et s'est dressée presque à la verticale sur un autre. Trois
causes, trois changements :
- les bancs, lampadaires, poubelles et arceaux ajoutés par `place_square_set.py` n'ont pas de tag : un composant sans tag
  dont le maillage est tagué ailleurs suit maintenant la même règle (journal `breakables: ... has no tag`) ;
- l'objet était cherché par le milieu de son pied, jusqu'à 90 cm à côté d'une voiture qui prend un banc par le bout :
  maintenant le contour de la carrosserie, avancé de 0,1 s, rencontre le contour de l'objet. Au-delà de 2 m de haut, il
  compte comme un poteau ;
- une fois à terre, il faisait une cale pleine sous les roues : il ne touche plus aucune voiture, ni caisse ni roues, et la
  voiture le pousse devant elle et sur le côté, par règle, tant qu'il la gêne. De même pour le moignon ou le mât plié.

La voiture perd la vitesse qu'elle donne, tremble et s'entend. Hors du jeu (`tools/vehicles/furniture_test`, de 15 à
130 km/h, tous les angles et décalages) : 67 % des contacts avec un banc arrêtaient la voiture net, plus aucun
maintenant ; elle garde au moins 72 % de sa vitesse. Les potelets (F) et les bancs de pierre arrêtent toujours une
voiture, un lampadaire aussi sous 35 km/h environ : le journal nomme maintenant ce qui a arrêté le joueur
(`hit SM_... , N km/h lost`). Pas encore vu dans le jeu.

Un objet renversé reste 25 s sur la route. Les unités de police et le trafic le traversent jusqu'à 60 kg, et le poussent
à 25 km/h au plus jusqu'à 260 kg (`GTPLooseThings.h`) ; jusqu'au 23/12 ils s'arrêtaient devant comme devant un mur.

## Versions cassées des maillages

`tools/assets/make_broken.py` (géométrie dans `tools/assets/gtp_assets/broken.py`) écrit les
variantes cassées dans le dossier de préparation, après `prepare_props.py`. Elles gardent les UV
et les emplacements de matériau, donc les mêmes instances de matériau :

| Objets | Variante | Ce que c'est |
| ---- | ---- | ---- |
| W1-04, W8-01, W8-02, W1-13, W1-27 | `Stump` + `Top` | Arraché à la base (coupe à 0,12-0,35 m, dessus déchiqueté) : le moignon reste, le haut tombe |
| W8-05 à W8-17, W1-57, W1-12 | `Bent` | Mât plié à 48° à partir de 0,4 m (arceau : 32° à partir de 0,1 m), genou progressif sur 25 cm |

`import_props.py` les importe en `SM_<Asset>_Stump`, `_Top` ou `_Bent` à côté de `SM_<Asset>_A`,
avec le tag `BrokenOf` (jamais `CatalogId`). `place_props.py` ajoute aux composants concernés
`GTP_BrokenMesh=<chemin>` (moignon ou mât plié, qui reste en place) et `GTP_BrokenTopMesh=<chemin>`
(la partie qui tombe). Les potelets W1-09 restent fixes et les poubelles se renversent entières :
ni les uns ni les autres n'ont de version cassée.
