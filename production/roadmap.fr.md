# Roadmap : Gran Theft Praline

*Version anglaise : [roadmap.md](roadmap.md)*
*Version 7, 2026-12-22 : les deux versions du jeu ont été comparées, et
c'est le jeu Unreal qui continue. La version web est gelée. Les jalons
deviennent des étapes courtes, chacune terminée par quelqu'un qui joue.
Remplace la version 6 (24 novembre) ; les versions précédentes restent dans
l'historique Git. État des étapes mis à jour le 25 décembre.*
*Où en est chaque point : [roadmap-status.fr.md](roadmap-status.fr.md).
Concept : [game-concept.fr.md](../design/gdd/game-concept.fr.md).
Envie d'aider ? [CONTRIBUTING.fr.md](../CONTRIBUTING.fr.md).*

---

## 1. L'objectif

**Un petit GTA-like réaliste dans le centre de Lyon, agréable à jouer avant
d'être grand.** Marcher, voler une voiture, rouler dans la circulation, fuir
la police, dans des rues qui tiennent à côté d'une photo des vraies.

Atteignable, et à prouver étape par étape :

- une boucle de fuite de 1,8 km, du Rhône à la place Bellecour et aux
  Jacobins ;
- une marche, une conduite et une fuite qui donnent envie de recommencer ;
- une rue qui tient à côté d'une vraie photo, de jour et de nuit ;
- une mission complète.

Hors de portée de ce plan : tout Lyon détaillé de près, et l'ampleur d'un
jeu de grand studio.

## 2. Ce qui s'est passé depuis la version 6

| Quand | Quoi |
| ---- | ---- |
| 24 au 28 novembre | Le circuit de fuite est choisi et tient à l'image (candidat 103, le dernier à avoir passé la porte). La police ne rejoint toujours pas le joueur de façon fiable. Le travail s'est arrêté au candidat 115, avec une dernière modification le 2 décembre (116, jamais testée en version packagée) |
| 28 novembre au 22 décembre | Le travail passe à la version web en three.js : d'une rue à une grande partie du centre de Lyon, dix missions, beaucoup d'activités annexes |
| 22 décembre | La version web est gelée après une dernière mise à jour des commandes. Le candidat 115 est **joué à la main pour la première fois** : une image convaincante et un jeu jouable, mais des saccades et du flou visibles |
| 23 au 25 décembre | Les saccades venaient de la mémoire vidéo, pleine. Rejoué le 24 décembre : **fluide et net**. La marche, la conduite, la police, la circulation, les passants et les façades autour de Bellecour sont repris ; de tout cela, seuls les passants ont été jugés par un joueur : mieux, pas encore au niveau |

Deux leçons guident cette version :

1. **La largeur est passée avant les sensations.** La version web a gagné
   des dizaines de systèmes alors que la marche, la conduite et les
   commandes restaient maladroites.
2. **Les contrôles automatiques ne remplacent pas un joueur.** Le même
   jour, un parcours automatique de deux minutes du candidat 115 mesurait
   une médiane de 14,9 ms par image (67 images/s) en 1080p, et la personne
   qui y jouait voyait des saccades.

## 3. La décision : un seul jeu, sur Unreal

| | Jeu Unreal | Version web (three.js) |
| ---- | ---- | ---- |
| Rôle | **Le jeu.** Tout le nouveau travail va ici | Une démo jouable, et le plan de repli |
| État | Pré-alpha, versions du 23 au 25 décembre | En ligne, très large, de qualité inégale |
| Ce qu'elle reçoit | Les étapes ci-dessous | Seulement les corrections de plantage et de joueur bloqué |

Pourquoi Unreal : le photoréalisme, la physique et les déplacements sont les
points où le moteur fournit déjà une base solide, et où la version web part
de zéro.

**Jouer depuis un navigateur reste un but**, à distance : le jeu tourne sur
un PC et [Pixel Streaming](https://dev.epicgames.com/documentation/en-us/unreal-engine/pixel-streaming-in-unreal-engine)
l'affiche dans Chrome. Cela marche sur le PC de référence lui-même, et n'a
pas encore été essayé depuis un autre ordinateur. C'est fait pour une partie
personnelle, pas pour un serveur public.

Unreal 5.9 sait aussi exporter un jeu vers le web, mais Epic le dit
[expérimental](https://dev.epicgames.com/documentation/unreal-engine/unreal-engine-5-9-release-notes) :
ni Nanite, ni ombres virtuelles, 4 Go de mémoire au plus. À réexaminer au
printemps 2027.

## 4. Les étapes

Acceptées dans l'ordre, et seulement par quelqu'un qui y a joué. Le travail
sur les étapes 1b, 1c, 2 et 3 a commencé entre le 23 et le 25 décembre sans
attendre chaque accord ; les parcours automatiques le préparent, ils ne le
remplacent pas. **Aucune date n'est promise.**

| Étape | Ce qu'on fait | Acceptée quand | État |
| ---- | ---- | ---- | ---- |
| **0. Comparer** | Jouer aux deux versions, en choisir une | Une version est choisie | ✅ 22 décembre 2026 |
| **1a. Fluide et net** | Trouver et corriger les causes des saccades et du flou ; d'abord sauvegarder les contenus gardés hors de Git | Une vraie partie en 1080p, à pied et en voiture, sans saccade visible ni flou gênant. Les images les plus lentes sont mesurées, pas seulement la moyenne | ✅ joué le 24 décembre 2026 |
| **1b. Bouger** | La marche, la caméra, une voiture, dix commandes au plus | Le joueur note la marche et la conduite au moins 7 sur 10, à 60 images/s ou plus en 1080p sur le PC de référence | 🟡 objectifs mesurés tenus, attend la note du joueur |
| **1c. Dans le navigateur** | La même version affichée dans Chrome sur un autre ordinateur | Le joueur termine un trajet depuis Chrome sans être gêné par le délai, qui est mesuré | 🟡 sur le PC lui-même : 60 images/s, 102 à 126 ms pour 100 voulus |
| **2. Fuir** | Circulation, vol, police, arrestation ou fuite réussie | Les 10 points de la grille ci-dessous tiennent, et le joueur rejoue la fuite trois fois sans aide | 🟡 en cours ; dernière lecture complète : 3 sur 10 (24 novembre) |
| **3. Embellir** | Façades, lumière, passants et mobilier, sur la boucle seulement | Cinq vues tiennent à côté d'une vraie photo, de jour et de nuit, toujours fluides | 🟡 en cours ; seule lecture : 1 sur 5 (12 novembre) |
| **4. Raconter** | Une mission : le casse des pralines, la fuite, la revente | Le joueur la finit d'une traite, sans rester bloqué | ⬜ |

Une étape manquée a droit à une série de corrections. Si elle est encore
manquée, le plan est rouvert, et le repli est une **version web plus
petite** : Bellecour et la rue de la République, dix commandes, une mission.

### La grille de 10 points (étape 2)

Lue sur un film de la fuite de trois minutes sans montage, puis confirmée
manette en main.

| # | Ce qu'on doit voir |
| ---- | ---- |
| 1 | **Le vol** : une voiture en circulation prise en moins de 10 s |
| 2 | **Ça roule** : 50 km/h de moyenne au moins sur la première minute, 90 km/h en pointe |
| 3 | **Sans aide** : jamais remis sur une voie, jamais arrêté plus de 3 s contre le décor |
| 4 | **La police est là** : une voiture de police reconnaissable à l'image, des unités à 25 km/h de moyenne au moins |
| 5 | **Du monde** : 8 voitures en mouvement au moins à moins de 150 m |
| 6 | **Une fin lisible** : arrestation ou police semée, annoncée à l'écran, avant 120 s |
| 7 | **La caméra tient** : jamais dans un mur ni dans une voiture, aucune image noire, rien qui couvre un quart de l'écran |
| 8 | **Pas de vide** : ni sol nu, ni horizon vide, ni bloc sans façade |
| 9 | **Des personnages entiers** : ni cheveux manquants, ni pose figée, ni corps sous la voiture |
| 10 | **Fluide et propre** : 95 % des images sous 33 ms, aucun texte du moteur à l'écran |

### Pas avant que l'étape 4 soit acceptée

Une ville plus grande, de nouvelles activités, d'autres intérieurs, le
portage Mac du jeu Unreal. Les systèmes existants sont gardés et ne
reçoivent que des corrections de plantage.

### Prochaine version publique

Le dernier téléchargement reste la [0.3.0 pour macOS](../docs/releases/0.3.fr.md),
du 10 novembre. La prochaine sera pour Windows, pas avant l'étape 2.

## 5. Comment on travaille

| Règle | Ce que ça veut dire |
| ---- | ---- |
| **Rien n'est fait tant que personne n'y a joué** | Un film et des mesures préparent la partie ; c'est le joueur qui tranche |
| **Deux chantiers au plus** | Le jeu et le décor |
| **Un critère avant le travail** | Un changement sans effet visible en jouant ne démarre pas |
| **Pas de passes sans fin** | Si le même défaut revient deux fois, on change de méthode |
| **La fluidité se mesure sur le PC de référence** | Windows 11, Ryzen 9 3900, RTX 3070 Ti, 1080p ; images les plus lentes comprises |
| **La porte reste** | Compilation, package, parcours automatique et film avant `next` ; la porte complète avant `main` ([QA](../docs/qa/README.fr.md)) |
| **La carte se rejoue** | Une base figée plus des étapes gardées dans Git, jamais l'état laissé par le passage précédent |
| **Assets gratuits seulement** | Échantillons d'Epic, Megascans, CC0, CC BY avec crédit, fait maison. Chaque asset a sa ligne dans [assets/SOURCES.md](../assets/SOURCES.md) |

## 6. Risques

| Risque | Parade |
| ---- | ---- |
| Les saccades viennent des limites de la carte graphique (8 Go de mémoire vidéo, presque pleins) | Des textures plus légères et une zone plus petite avant tout nouveau contenu |
| Une partie des contenus Unreal vit hors de Git | Une copie vérifiée précède toute modification |
| Le délai de l'affichage à distance gâche la conduite | Mesuré à l'étape 1c, avant de travailler la police et le décor |
| Le projet s'éparpille de nouveau | La liste de ce qui attend l'étape 4, et deux chantiers au plus |

## 7. Ce qui est livré

| Version | Contenu | Sortie |
| ---- | ---- | ---- |
| 0.1 Jouer en un clic | Lancer le jeu et marcher rue de la République | 9 nov. 2026 |
| 0.2 La rue habillée | Une rue habillée, jouable sur un portable M1 | 10 nov. 2026 |
| 0.3 Au volant | Voler une voiture, traverser la circulation jusqu'au quai du Rhône | 10 nov. 2026 |
| Version web | Le jeu dans le navigateur, dans [`web/`](../web/README.md), gelé le 22 décembre | Depuis le 28 nov. 2026, accès protégé |
