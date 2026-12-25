<p align="center">
  <a href="README.md">English</a> · <b>Français</b>
</p>

<h1 align="center">Gran Theft Praline</h1>

<p align="center">
  <b>Un jeu en monde ouvert original, dans un Lyon fidèle, rue par rue.</b><br>
  Voler une voiture au bord du Rhône, puis tenter de semer la police jusqu'à la place Bellecour.
</p>

<p align="center">
  <img src="docs/media/readme/pc-getaway-bellecour.jpg" alt="En jeu : une voiture bleue arrive sur la place Bellecour pendant que des passants s'enfuient, trois étoiles de recherche à l'écran" width="100%">
  <br><sub><i>En jeu, place Bellecour, trois étoiles de recherche. Une image de la vidéo de fuite que le jeu a enregistrée de lui-même sur le PC de référence (candidat 104, 26 novembre 2026), recadrée à gauche pour masquer un compteur de débogage, sans autre retouche.</i></sub>
</p>

<p align="center">
  <a href="https://github.com/nic0lasm/Gran-Theft-Praline/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/nic0lasm/Gran-Theft-Praline/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <img alt="État : pré-alpha" src="https://img.shields.io/badge/%C3%A9tat-pr%C3%A9--alpha-orange">
  <img alt="Unreal Engine 5.8" src="https://img.shields.io/badge/Unreal%20Engine-5.8-0e1128?logo=unrealengine">
  <img alt="C++" src="https://img.shields.io/badge/C%2B%2B-syst%C3%A8mes%20de%20jeu-00599C?logo=cplusplus">
  <a href="https://github.com/nic0lasm/Gran-Theft-Praline/releases/tag/v0.3.0"><img alt="Dernière version 0.3.0 pour macOS" src="https://img.shields.io/badge/derni%C3%A8re%20version-0.3.0%20(macOS)-success?logo=apple"></a>
  <a href="LICENSE"><img alt="Licence : MIT" src="https://img.shields.io/badge/licence-MIT-blue.svg"></a>
</p>

<p align="center">
  <a href="#en-bref">En bref</a> ·
  <a href="#où-on-en-est">Où on en est</a> ·
  <a href="#lyon-pour-de-vrai">Lyon, pour de vrai</a> ·
  <a href="#en-images">En images</a> ·
  <a href="#comment-il-est-fait">Comment il est fait</a> ·
  <a href="#feuille-de-route">Feuille de route</a> ·
  <a href="#jouer-ou-compiler">Jouer ou compiler</a> ·
  <a href="#contribuer">Contribuer</a> ·
  <a href="#la-version-web">Version web</a> ·
  <a href="#crédits-et-licence">Crédits</a>
</p>

---

## En bref

Gran Theft Praline est un projet personnel, libre et non commercial : un
GTA-like sur **la vraie carte de Lyon**, reconstruite à partir de données
géographiques publiques, fait avec Unreal Engine 5.8 et les contenus
gratuits d'Epic. L'objectif, ce sont les sensations des meilleurs mondes
ouverts actuels : une voiture qu'on vole, une circulation et des passants
qui réagissent, une police qui vous traque, et une image qui tient la
comparaison avec une photo de la vraie rue.

Le travail porte sur **un circuit de fuite de 1,8 km** dans le centre de
Lyon : le vol sur le quai Jean-Moulin, au bord du Rhône, puis la rue
Childebert, la place de la République, la rue de la Barre, **la place
Bellecour** et la rue du Président-Édouard-Herriot jusqu'aux Jacobins. Il
traverse la première tranche du projet, 300 à 400 m de rue entre Bellecour
et les Jacobins, et va au-delà. Le tout est jugé sur un PC Windows
(RTX 3070 Ti). Pas encore d'histoire, c'est voulu : le terrain de jeu
d'abord.

Ce dépôt contient deux versions du jeu. **Depuis le 22 décembre 2026, tout le
nouveau travail va au jeu Unreal** ; la version web est gelée.

| Version | Code | État |
| ---- | ---- | ---- |
| **Unreal Engine 5.8** (le jeu) | `GranTheftPraline/`, `tools/`, `docs/` | Pré-alpha, fluide et net depuis le 24 décembre, [le reste est en cours](#où-on-en-est) |
| three.js, dans le navigateur (démo gelée) | [`web/`](web/README.md) | En ligne, large mais inégale, [voir plus bas](#la-version-web) |

**Quelle branche lire :**

| Vous cherchez | Branche |
| ---- | ---- |
| La version web telle qu'elle est en ligne, et cette documentation | [`main`](https://github.com/nic0lasm/Gran-Theft-Praline/tree/main) |
| Le dernier code Unreal : passants, combat, petits boulots | [`feat/assis-vivants`](https://github.com/nic0lasm/Gran-Theft-Praline/tree/feat/assis-vivants) |
| Le dernier code Unreal : conduite, circulation, voitures de police | [`fix/habitacle-et-contournements`](https://github.com/nic0lasm/Gran-Theft-Praline/tree/fix/habitacle-et-contournements) |
| Les outils des rues autour de la place Bellecour | [`feat/carte-facades`](https://github.com/nic0lasm/Gran-Theft-Praline/tree/feat/carte-facades) |
| Le dernier code Unreal à avoir passé le contrôle complet sur film, la *porte* (candidat 103) | [`next`](https://github.com/nic0lasm/Gran-Theft-Praline/tree/next) |

Les trois branches de travail partent du même code. La
version que nous jouons les réunit sur le PC de référence ; cette réunion
n'est pas encore publiée, donc **aucune branche n'est à elle seule le jeu
décrit ci-dessous**. Le code Unreal de `main` est bien plus ancien (candidat
87, 25 novembre) et sera mis à jour quand une version passera la porte
complète.

## Où on en est

*Vérifié le 25 décembre 2026, sur les versions du soir même, sur le PC de
référence en 1080p. « Automatique » veut dire que le jeu s'est joué lui-même
et qu'on a lu son journal.*

**Joué à la main le 24 décembre : le jeu est fluide et l'image est nette.**
Deux jours plus tôt, il saccadait et devenait flou. Le principal reproche du
joueur portait sur les passants ; repris le soir même, ils ont été jugés
meilleurs, mais pas encore au niveau voulu. La marche, la conduite et la
police **n'ont pas encore été notées par un joueur** : pour elles, le tableau
ne donne que des mesures.

| | Ce que fait le joueur | État |
| :--: | ---- | ---- |
| ✅ | Jouer sans saccade ni flou | Jugé à la main le 24 décembre. Automatique : sur 76 points mesurés autour de la place Bellecour, un seul passe sous 60 images par seconde (57) ; 30 minutes à pied sans plantage |
| ✅ | S'approcher d'une voiture et la voler, braquer un passant, être dénoncé par un témoin | Automatique |
| ✅ | Faire l'un des trois petits boulots : une course de coursier, une voiture volée sur commande, un contre-la-montre | Automatique : chacun joué jusqu'au bout trois fois sur trois |
| 🟡 | Marcher et conduire | Refaits : la voiture ne se retourne plus toute seule, le demi-tour à pied est plus rapide, il y a une roue des armes et une vue intérieure avec un vrai habitacle. Les objectifs mesurés sont tenus ; aucun joueur ne les a notés |
| 🟡 | Fuir la police | Automatique, dix fuites : une voiture de police reste à moins de 80 m au moins 66 % du temps, et 89 % dans la moitié des cas (c'était 9 % en novembre). Des agents viennent aussi à pied. À juger manette en main |
| 🟡 | Semer la police | Automatique : en se cachant, les étoiles tombent en 13 à 27 secondes. À juger manette en main |
| 🟡 | Rouler dans une circulation vivante | Automatique : 46 % des voitures roulent quand le joueur est à pied, environ 60 % quand il conduit. Les 30 minutes de conduite n'ont pas été refaites sur cette version |
| 🟡 | Croiser des passants crédibles | Ils regardent les vitrines, téléphonent, discutent, s'assoient sur les bancs, portent des sacs ; devant une arme ou un coup, chacun réagit à sa façon : il court, se fige, filme, proteste ou rend le coup. C'est mieux, pas encore au niveau : c'est le principal travail en cours, et une foule qui fuit coûte encore des images par seconde |
| 🟡 | Marcher dans des rues qui ressemblent aux vraies | Les façades autour de la place Bellecour sont remplacées par les vraies, d'après des photos de rue. De très près (moins de 2 m) elles sont floues, et loin de la boucle les immeubles restent de simples volumes. La comparaison avec des photos n'a pas été refaite depuis le 12 novembre (1 vue sur 5) |
| 🟡 | Jouer depuis un navigateur | Premiers essais dans Chrome, sur le PC de référence lui-même : 60 images par seconde, 102 à 126 ms de délai (100 voulus). Pas encore essayé depuis un autre ordinateur |
| ⬜ | Suivre une histoire | Le casse des pralines est la dernière étape de la feuille de route |

La fuite est jugée sur une grille de 10 points, sur un film sans montage puis
manette en main. La dernière lecture complète (candidat 76, 24 novembre) en
tenait 3 sur 10 ; elle n'a pas été refaite depuis que la police et la
circulation ont été reprises
([tableau de bord](production/roadmap-status.fr.md)).

## Lyon, pour de vrai

La ville n'est pas dessinée à la main : elle est **reconstruite à partir de
données publiques**. Emprises et hauteurs des immeubles viennent du LiDAR et
de la BD TOPO de l'IGN, arbres, bordures et mobilier urbain de la Métropole
de Lyon, noms des boutiques d'OpenStreetMap. Chaque platane, chaque banc,
chaque devanture est à sa place dans la vraie rue.

<table>
  <tr>
    <th width="50%">La vraie rue de la République</th>
    <th width="50%">La même rue dans le jeu (version 0.3)</th>
  </tr>
  <tr>
    <td><img src="docs/media/readme/real-rue-republique.jpg" alt="Photo de la rue de la République piétonne à Lyon, façades en pierre et platanes" width="100%"></td>
    <td><img src="docs/media/readme/0.3-rue-republique-wide.jpg" alt="En jeu : course dans la rue de la République entre façades en pierre, vitrines et platanes" width="100%"></td>
  </tr>
  <tr>
    <td><sub>Photo : Corentin Eustacchi, <a href="https://commons.wikimedia.org/wiki/File:Rue_de_la_R%C3%A9publique_Nord_pi%C3%A9tonne_(Lyon,_2025).jpg">Wikimedia Commons</a>, CC BY-SA 4.0, recadrée.</sub></td>
    <td><sub>Hauteurs réelles issues du LiDAR de l'IGN (erreur médiane des toits 0,39 m), 175 immeubles, 13 000 modules de façade, 112 platanes.</sub></td>
  </tr>
</table>

Les rues autour de la place Bellecour vont maintenant plus loin : leurs
façades sont faites à partir de photos de rue des vrais immeubles, publiées
en données ouvertes, avec fenêtres, balcons et corniches en relief. Ce qui
manque encore, honnêtement : des vitrines nettes à bout de bras, et le même
soin au-delà de cette petite boucle. Les images de cette page sont toutes
antérieures à ce travail.

## En images

Ce sont des images extraites des vidéos que le jeu a enregistrées de
lui-même pendant ses tests automatiques. La première vient du PC de
référence (candidat 104, circuit de fuite) ; les autres d'un MacBook Pro M1
Pro (versions 0.2 et 0.3, avant le passage au PC) et montrent la rue, pas
les personnages ni la circulation d'aujourd'hui. Rien n'est retouché ;
l'image du PC est seulement recadrée à gauche pour masquer un compteur de
débogage.

<table>
  <tr>
    <td width="50%"><img src="docs/media/readme/pc-getaway-quay.jpg" alt="En jeu : une voiture bleue à 99 km/h le long du quai, des arbres à gauche, un immeuble en pierre à droite, deux étoiles de recherche" width="100%"><br><sub>Fuite le long du quai à 99 km/h, deux étoiles de recherche (candidat 104, PC)</sub></td>
    <td width="50%"><img src="docs/media/readme/hero-cafe-terrace.jpg" alt="En jeu : une terrasse de café et une voiture qui roule rue de la République, version 0.2" width="100%"><br><sub>Une terrasse de café et une voiture rue de la République (0.2)</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/readme/0.3-driving-rue-republique.jpg" alt="En jeu : au volant dans la rue de la République, vue à la troisième personne" width="100%"><br><sub>Au volant dans la rue de la République (0.3)</sub></td>
    <td><img src="docs/media/readme/0.2-carjack-approach.jpg" alt="En jeu : le personnage s'approche d'une voiture garée pour la voler" width="100%"><br><sub>S'approcher d'une voiture garée pour la prendre (0.2)</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/readme/0.3-square-benches.jpg" alt="En jeu : une petite place avec des bancs en fonte, des platanes et un lampadaire lyonnais" width="100%"><br><sub>Bancs en fonte et lampadaire lyonnais, là où sont les vrais (0.3)</sub></td>
    <td><img src="docs/media/readme/0.3-plane-trees-lamppost.jpg" alt="En jeu : à pied entre les platanes et les bancs, une voiture garée à droite" width="100%"><br><sub>À pied entre les platanes (0.3)</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/readme/0.3-on-foot-crossroads.jpg" alt="En jeu : un carrefour avec un immeuble d'angle, des bancs et une voiture au loin" width="100%"><br><sub>Un carrefour, la circulation au loin (0.3)</sub></td>
    <td><img src="docs/media/readme/real-quai-jean-moulin.jpg" alt="Photo du quai Jean-Moulin le long du Rhône, platanes, circulation et promenade" width="100%"><br><sub>Le vrai quai Jean-Moulin au bord du Rhône, au bout du trajet de la 0.3. Photo : Corentin Eustacchi, <a href="https://commons.wikimedia.org/wiki/File:Quai_Jean-Moulin_(Lyon,_2025).jpg">Wikimedia Commons</a>, CC BY-SA 4.0, recadrée.</sub></td>
  </tr>
</table>

## Comment il est fait

Au-delà du jeu lui-même, l'intérêt du projet est dans la façon dont il est
fabriqué et vérifié.

**Réutiliser avant de coder.** Le gameplay repose sur les briques gratuites
d'Epic plutôt que sur des systèmes maison : le Game Animation Sample pour
les déplacements, City Sample pour la foule, les voitures et la ville
procédurale, le framework Mass pour des centaines de piétons et de
voitures, Lyra pour le combat, Chaos Vehicles, StateTree, Perception et EQS
pour la police. Le C++ maison (environ 95 000 lignes en deux modules) les
relie à la ville de Lyon et aux règles du jeu.

**La ville à partir de données ouvertes.** Des outils Python transforment
les données de l'IGN, de la Métropole de Lyon et d'OpenStreetMap en niveau
Unreal : immeubles à leur hauteur LiDAR, façades, trottoirs, arbres et
mobilier urbain à leurs vraies coordonnées, voies de circulation pour le
trafic Mass. Des photos de rue partagées sur
[Panoramax](https://panoramax.fr) donnent aux façades autour de la place
Bellecour leurs vraies boutiques et leurs vraies fenêtres.
Voir [tools/city](tools/city/) et
[tools/geo-pipeline](tools/geo-pipeline/).

**Chaque changement est joué avant d'entrer.** Un changement n'arrive sur
la branche `next`, puis sur `main`, qu'après une *porte* sur le PC de
référence. Chaque candidat passe une porte courte : le jeu est compilé et
packagé, il se joue lui-même pendant plusieurs minutes, et la fuite est
filmée ; `next` avance sur elle. Une fois par jour, une porte complète, une
douzaine de configurations, décide de ce que reçoit `main`. Une porte
échoue sur tout plantage, sur une régression du temps d'image (médiane de
la logique de jeu au plus 1,3 fois celle de la porte précédente,
actuellement environ 14 ms), sur trop peu de voitures en mouvement ou une
voiture couchée sur le flanc, ou quand le parcours automatique `-GTARun`
rate plus d'une de ses sept étapes : voler une voiture, être vu par un
témoin, attirer la police, être poursuivi, braquer quelqu'un, etc. **Et une
personne regarde la vidéo** : un candidat qui tient tous les chiffres peut
encore être refusé sur ce que montrent les images. Plus d'une centaine de
candidats sont passés par là depuis le 9 novembre 2026 (113 au moment
d'écrire) ; les résultats sont dans le
[tableau de bord](production/roadmap-status.fr.md). Les versions du 23 au
25 décembre ont eu leurs propres essais automatiques, et l'une a été jouée à
la main ; elles n'ont pas passé la porte, c'est pourquoi `next` et `main`
n'ont pas bougé.

**Un circuit de fuite, une grille.** Depuis le 24 novembre, la fuite n'est
plus libre sur toute la carte : elle suit un tour fixe de 1,8 km, choisi
une fois sur les données de voies et gardé dans Git
([circuit de fuite](docs/gameplay/flight-circuit.fr.md)). Le film est jugé
sur une grille de 10 points lue sur ses images : le vol en moins de 10 s,
50 km/h de moyenne, sans aide, la police à l'image, 8 voitures en
mouvement autour, une fin lisible, une caméra qui tient, pas de vide, des
personnages entiers, fluide et propre. La carte sur laquelle le jeu tourne
est une base figée plus des étapes rejouées dans l'ordre, le tout dans Git,
jamais l'état laissé par la passe précédente.

**Des mesures honnêtes.** Un test qui passe n'est pas pris pour une preuve
tant qu'on n'a pas vérifié ce qu'il mesure. Deux exemples tirés des
journaux : le comptage de la circulation incluait des voitures couchées
sur le flanc, et un test de témoin passait avec un modèle de voiture que
le correctif ne concernait pas. Les deux ont été repérés et les tests
réécrits. Un exemple plus récent : un candidat qui peignait la circulation
en treize couleurs n'a peint aucune voiture et coûtait 36 % d'appels de
dessin de plus ; la porte l'a dit, et il a été abandonné.

**Un dépôt propre.** L'intégration continue lance les tests des outils et
un contrôle de provenance à chaque push (identités des commits, fichiers
suivis, noms de branches). Les contenus d'Epic et les tables brutes de la
ville restent hors de Git pour des raisons de licence.

| Domaine | Choix |
| ---- | ---- |
| Moteur | Unreal Engine 5.8 : Lumen, Nanite, Virtual Shadow Maps, TSR |
| Code | C++ pour les systèmes de jeu, Python pour les outils de ville et de build, Blueprint pour les prototypes |
| Machine de référence | Windows 11, Ryzen 9 3900, RTX 3070 Ti, DirectX 12 |
| Versions précédentes | macOS sur Apple Silicon (Metal), versions 0.1 à 0.3 |
| Décisions d'architecture | [docs/adr](docs/adr/), 14 fiches de décision |

Toute la documentation, en français et en anglais :
**[docs/README.fr.md](docs/README.fr.md)**.

## Feuille de route

Des étapes courtes, dans l'ordre. Chacune se termine par **quelqu'un qui
joue**, pas par une date : seul un joueur peut accepter une étape, quoi que
disent les mesures.

| Étape | Quoi | État |
| ---- | ---- | ---- |
| **0. Comparer** | Jouer aux deux versions, en choisir une | ✅ Unreal, 22 décembre 2026 |
| **1a. Fluide et net** | Une vraie partie en 1080p, à pied et en voiture, sans saccade visible ni flou gênant | ✅ Joué, 24 décembre 2026 |
| **1b. Bouger** | Une marche et une conduite agréables, dix commandes au plus, 60 images/s sur le PC de référence | 🟡 Fait et mesuré, attend la note d'un joueur |
| **1c. Dans le navigateur** | Le jeu tourne sur un PC et se joue depuis Chrome (Pixel Streaming) | 🟡 Premiers essais sur le PC lui-même |
| **2. Fuir** | Circulation, vol, police, arrestation ou fuite réussie : la grille de 10 points, rejouée trois fois sans aide | 🟡 Police et circulation bien mesurées, grille à relire |
| **3. Embellir** | Cinq vues qui tiennent à côté d'une vraie photo, de jour et de nuit | 🟡 Passants et façades autour de Bellecour en cours |
| **4. Raconter** | Une mission complète : le casse des pralines | ⬜ |

Une ville plus grande, de nouvelles activités et le portage Mac attendent que
l'étape 4 soit acceptée. Les assets restent **uniquement gratuits**
(Megascans, City Sample, contenus Fab gratuits, CC0, fait maison). Les
raisons, les critères et le plan de repli :
[feuille de route](production/roadmap.fr.md). Point par point :
[tableau de bord](production/roadmap-status.fr.md). L'idée du jeu :
[concept](design/gdd/game-concept.fr.md).

## Jouer ou compiler

**La dernière version publique est la [0.3.0 pour macOS](https://github.com/nic0lasm/Gran-Theft-Praline/releases/tag/v0.3.0)**
(Apple Silicon, 10 novembre 2026) : voler une voiture et rouler dans la
circulation de la rue de la République jusqu'au Rhône. Elle est antérieure
au travail sur PC décrit plus haut. La prochaine sera pour Windows, pas
avant l'étape 2 de la feuille de route. [Notes de version](docs/releases/0.3.fr.md), avec la marche à
suivre pour ouvrir une app non signée.

<details>
<summary><b>Le compiler soi-même</b></summary>

Prérequis : Unreal Engine 5.8, Visual Studio avec les outils C++ (Windows)
ou Xcode (Mac), [Git LFS](https://git-lfs.com/) et Python 3.

Certains contenus **ne sont pas dans Git**, pour des raisons de licence ou
de taille :

| Contenu | Comment l'obtenir |
| ---- | ---- |
| Game Animation Sample et City Sample d'Epic | Gratuits sur Fab, puis [`tools/character/install_gasp_content.sh`](tools/character/README.md) |
| Le niveau rue de la République | Généré à partir des données publiques par [`tools/city`](docs/city/plan.fr.md) et [`tools/level`](tools/level/README.md) |
| Données de la ville (tables OpenStreetMap) | Régénérées par [`tools/city`](docs/city/plan.fr.md) (ODbL, sans clé) |
| Vrais logos et textures de marques (Unreal) | Gardés hors de Git |

```zsh
git lfs install
git clone https://github.com/nic0lasm/Gran-Theft-Praline.git
cd Gran-Theft-Praline
git switch feat/assis-vivants   # ou une autre branche du tableau plus haut
```

**À savoir :** la carte habillée et une partie des contenus de nos propres
versions ne sont pas encore dans Git ; une copie du dépôt donne donc le code
et les outils, pas le jeu exact des images. Les règles du jeu (police,
circulation, conduite, combat) ont des tests qui tournent **sans Unreal**,
avec un simple compilateur C++ : voir [CONTRIBUTING.fr.md](CONTRIBUTING.fr.md).

Package Windows : `powershell -ExecutionPolicy Bypass -File tools\build\package-win.ps1`.
Package et test macOS : `tools/build/package-mac.sh` puis
`tools/build/test-build-mac.sh`. Guide :
[compilation en un clic](docs/build/one-click-build.fr.md).

</details>

<details>
<summary><b>Commandes</b> (clavier et manette)</summary>

Celles de la version Unreal actuelle. Le clavier est en AZERTY par défaut, le
QWERTY se choisit dans les options.

| Action | Clavier (AZERTY) | Clavier (QWERTY) | Manette |
| ---- | ---- | ---- | ---- |
| Se déplacer | Z Q S D | W A S D | Stick gauche |
| Regarder | Souris | Souris | Stick droit |
| Sprint (maintenir) | Maj gauche | Maj gauche | A / Croix |
| Sauter, enjamber | Espace | Espace | X / Carré |
| S'accroupir | C | C | B / Rond |
| Arme : appui bref pour dégainer, maintenir pour la roue | Tab | Tab | LB / L1 |
| Viser, tirer ou frapper | Clic droit, clic gauche | Clic droit, clic gauche | LT, RT / L2, R2 |
| Recharger | R | R | B / Rond |
| Interagir, commencer un boulot | E | E | Croix droite |
| Monter / descendre d'une voiture | F | F | Y / Triangle |
| Accélérer / freiner, reculer | Z / S | W / S | Gâchette droite / gauche |
| Tourner | Q / D | A / D | Stick gauche |
| Frein à main | Espace | Espace | RB / R1 |
| Regarder derrière, klaxon (en voiture) | C, H | C, H | Clic du stick droit, gauche |
| Changer de vue | V | V | View / Share |
| Carte, pause | M, Échap | M, Échap | Croix haut, Menu |

La manette n'a pas été essayée à la main sur cette version. Détails :
[personnage](https://github.com/nic0lasm/Gran-Theft-Praline/blob/feat/assis-vivants/docs/gameplay/player-character.fr.md),
[sensations de marche et de conduite](https://github.com/nic0lasm/Gran-Theft-Praline/blob/feat/assis-vivants/docs/gameplay/feel.fr.md),
[combat](https://github.com/nic0lasm/Gran-Theft-Praline/blob/feat/assis-vivants/docs/gameplay/combat.fr.md).

</details>

## Contribuer

L'aide est la bienvenue, sans savoir coder ni avoir Unreal : signaler une
boutique manquante ou un immeuble faux, ou dire comment une version tourne
sur votre machine.

- **[CONTRIBUTING.fr.md](CONTRIBUTING.fr.md)** : par où commencer, comment
  lancer la version web et les tests, ce qu'on peut ajouter ou non.
- **[Ouvrir une issue](https://github.com/nic0lasm/Gran-Theft-Praline/issues/new/choose)**
  pour signaler quelque chose ou lancer une discussion, surtout avant un gros
  chantier.

## La version web

Une version faite avec [three.js](https://threejs.org) vit dans
[`web/`](web/README.md). Elle couvre une grande partie du centre de Lyon (la
Presqu'île, le Vieux Lyon, Fourvière, les pentes de la Croix-Rousse, une
partie de la rive gauche), avec une circulation et des passants, une police à
5 étoiles, une histoire en dix missions, des boutiques où entrer, le métro,
des bateaux et beaucoup d'activités annexes.

**Elle est gelée depuis le 22 décembre 2026.** Elle reçoit encore les
corrections de plantage et de joueur bloqué, rien d'autre. Elle est large
plutôt que soignée : la plupart des façades sont des photos des vraies,
certaines floues de près. Elle reste une démo jouable, et le plan de repli si
le jeu Unreal manque ses étapes.

- **En ligne :** [nclsmgr.com/praline](https://nclsmgr.com/praline), protégé
  par un mot de passe.
- **Chez vous**, sans mot de passe ni compte (environ 200 Mo de fichiers,
  Node.js 20 ou plus récent) :

```sh
git clone https://github.com/nic0lasm/Gran-Theft-Praline.git
cd Gran-Theft-Praline/web
npm install
npm run dev        # http://localhost:5173
```

Les façades photographiées (2,7 Go) ne viennent pas avec une copie normale ;
sans elles, le jeu dessine les siennes. Pour les récupérer :
`sh tools/facades/fetch.sh`.

## Crédits et licence

- Données géographiques : contient des données de l'**IGN** (BD TOPO,
  LiDAR HD, RGE ALTI) et de la **Métropole de Lyon** (Licence Ouverte /
  Etalab), et **© les contributeurs d'OpenStreetMap**
  ([ODbL](https://opendatacommons.org/licenses/odbl/)).
- Photos de rue utilisées pour les façades : publiées sur
  [Panoramax](https://panoramax.fr) par la **Métropole de Lyon**, l'**IGN** et
  **ecartip** (Licence Ouverte), et par **olimago**, **nuxper_np** et
  **benoitdd** ([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.fr)).
- Photos de la vraie ville dans ce README : **Corentin Eustacchi**,
  Wikimedia Commons, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.fr),
  recadrées et redimensionnées ; les deux fichiers gardent cette licence.
- **Epic Games** : Unreal Engine, le Game Animation Sample, City Sample et
  Lyra sont utilisés selon le CLUF d'Unreal Engine ; ils ne sont pas dans
  ce dépôt et ne sont pas couverts par sa licence.
- Les enseignes et marques appartiennent à leurs propriétaires. Le projet
  Unreal ne distribue aucun logo ; la version web (`web/`) dessine des
  enseignes réelles simplifiées par décision du propriétaire, voir
  [docs/qa/brands-rule.fr.md](docs/qa/brands-rule.fr.md). Aucune personne réelle n'est représentée dans le
  jeu, et aucun asset ne vient d'un autre jeu. Détails :
  [THIRD_PARTY_NOTICES.fr.md](THIRD_PARTY_NOTICES.fr.md),
  [assets/SOURCES.md](assets/SOURCES.md).

Le code et la documentation de ce dépôt sont publiés sous
[licence MIT](LICENSE). **La licence MIT ne couvre ni les données ni les
assets**, qui gardent la leur : tables OpenStreetMap (ODbL), une partie des
façades photographiées de la version web (CC BY-SA 4.0), sa musique
(CC BY 4.0). Lisez [THIRD_PARTY_NOTICES.fr.md](THIRD_PARTY_NOTICES.fr.md)
avant de réutiliser autre chose que du code.

<p align="center"><i>Fait à Lyon, avec amour pour ses rues.</i></p>
