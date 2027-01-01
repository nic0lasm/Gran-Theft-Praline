# La rue de Brest et la vraie boutique Pralus

L'histoire commence au 32, rue de Brest, à l'angle de la rue Tupin. La carte n'avait là que des volumes unis, sans voiture ni
passant. Le tronçon est court, mais fini : 84 m, des deux côtés, de la rue Tupin à la rue Ferrandière.

## Ce qui doit être vrai

Écrit avant la pose dans le jeu. Le tronçon est accepté quand chaque ligne est tenue.

| Quoi | Critère | Où le lire |
| ---- | ---- | ---- |
| la boutique | on reconnaît Pralus depuis la rue : devanture bordeaux, nom en lettres, jamais le logo | vue `pralus`, 14 h et 22 h |
| la rue | aucun volume uni visible d'un passant entre les deux carrefours, angles compris | vues `brest-nord`, `brest-sud` |
| le sol | chaussée, bordures et trottoirs à leur place, aucun morceau de voiture ni de passant dessiné à plat | les mêmes, de près |
| la nuit | 15 à 22 lux sur la chaussée, 2 lux au moins dans le dos du héros sur les trottoirs, 0,35 lumière par mètre au plus | calcul, puis vue à 22 h |
| la circulation | une voie de 3,5 m dans le vrai sens, qui continue des deux côtés ; une place de 7 m contre le trottoir à moins de 15 m de la porte | `street_ways.py make` sans `PROBLEM` |
| les passants | un trottoir de chaque côté, aucun passant dans un mur | le même, puis un tour à pied |
| la fluidité | 60 images par seconde au pire endroit de la rue, jour et nuit | grille de points, PC au repos |
| la mémoire vidéo | 6,8 Go au plus sur le parcours entier | journal du jeu |

Si la mémoire dépasse, on allège dans cet ordre : `GTP_PHOTO_BLOCKS_MAX=1024` pour les immeubles de la rue de Brest (22 Mo deviennent 6), puis
`GTP_PHOTO_FRONTS_MAX=2048` pour ses façades.

## Ce qui est posé

| Quoi | Combien | Mémoire vidéo |
| ---- | ---- | ---- |
| façades en relief (`photo_fronts/blocks/rue-de-brest-ouest.json`, `-est.json`) | 19, 25 660 triangles | 21,4 Mo |
| immeubles autour (`photo_blocks/rue-de-brest.json`) | 8 | 22,4 Mo |
| sol (`street_ground/rue-de-brest.json`) | 93 m sur 12 m | 5,3 Mo |
| voies, trottoirs, voitures garées (`street_ways/rue-de-brest.json`) | 15, 84 et 7 | |
| lumières sans ombre (`square_night.py`) | 7 lanternes, 26 vitrines avec les angles, 31 lueurs sur la boucle | |

Les photos sont de la Métropole de Lyon (Licence Ouverte 2.0), de novembre 2022 et d'avril 2023. L'ordre de la pose et les
rapports attendus sont dans `carte-jouee.fr.md`.
