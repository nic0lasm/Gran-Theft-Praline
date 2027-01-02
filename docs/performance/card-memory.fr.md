# La mémoire de la carte graphique

*Version anglaise : [card-memory.md](card-memory.md)*

Objectif : aucune rue où le jeu tombe sous 30 images par seconde parce que la
carte est pleine, avec un navigateur ouvert à côté, sur une carte de 8 Go en
1920 x 1080.

## Ce qui a été mesuré

Version 88af908e, 2 janvier 2027. Les autres programmes prennent 1,1 à 1,3 Go de
la carte ; Windows accorde au jeu environ 6960 Mo.

| Libre sur ce que Windows accorde (marche de dix minutes) | images | carte graphique, médiane | une image sur vingt dépasse |
|---|---|---|---|
| 500 à 600 Mo | 4450 | 9,1 ms | 10,7 ms |
| 400 à 500 Mo | 3672 | 10,4 ms | 14,9 ms |
| 300 à 400 Mo | 2157 | 11,5 ms | 32,8 ms |
| 200 à 300 Mo | 37 | 36,8 ms | 136 ms |

- Coincé entre des voitures pendant une mission, 13 à 15 images par seconde :
  7,86 Go pris sur la carte, qui consomme alors 139 W au lieu de 215 tout en étant
  occupée sans arrêt. Elle attend ce que Windows en a sorti.
- Les voitures seules ne l'expliquent pas : autant de sommets à dessiner tournaient
  à 78 images par seconde moins de deux minutes avant.
- À ces moments-là, les textures utilisées prenaient 700 à 900 Mo, et celles gardées
  au cas où, 920 à 1020 Mo : les textures remplissent toujours les 1800 Mo qui leur
  sont accordés.

## Ce qui change

Deux fois par seconde, le jeu compare ce que Windows lui accorde et ce qu'il
utilise.

| État | Ce qu'il fait |
|---|---|
| moins de 600 Mo libres | les textures ont droit à moins, 300 Mo au plus à la fois, toutes les quatre secondes au plus. Jamais moins que ce que les images demandent et 100 Mo de plus, ni que 900 Mo |
| moins de 400 Mo libres | pareil, toutes les secondes, et jusqu'à 85 % de ce que les images demandent : une texture plus douce plutôt qu'une saccade |
| plus de 900 Mo libres pendant une minute | 100 Mo de plus, jusqu'au réglage du projet |
| plus de 750 Mo libres pendant 20 s, les images demandant plus que ce qu'elles ont | 100 Mo de plus |

Pendant cinq minutes après une baisse, les textures restent sous ce qu'elles avaient
quand la place a manqué. Pendant trois séries de missions de vingt minutes le 2
janvier 2027 (version 5a456d01, avec 2 s, 20 s, 6 s et sans cette attente), le
réglage a baissé et monté 19 à 30 fois : une rue passe de beaucoup à trop peu de
place en une minute. Les mêmes courbes de mémoire, rejouées hors du jeu : 24 à 33
changements avant, 6 à 9 maintenant, et jamais moins de 470 Mo libres.

Ce que Windows accorde baisse quand un autre programme prend davantage. Aucun
autre programme n'est touché. `-CardRoom=0` : comme avant. `-CardRoom=Mo` : une
autre marge.

## Comment vérifier

1. Le journal : `card memory: textures 1800 -> 1650 MB (short of room); ...` à chaque
   changement, et une ligne toutes les 30 s avec la plus petite marge vue.
2. `-CardAllowed=6300` : le jeu fait comme si Windows lui accordait 6300 Mo au plus.
   Attendu en vingt secondes : des baisses, puis la mémoire utilisée qui descend avec
   elles, et rien qui monte et descend tour à tour.
3. La mission où cela s'est vu et la marche de dix minutes, avec et sans
   `-CardRoom=0` : marge (`GPUMem/LocalBudgetMB` moins `GPUMem/LocalUsedMB` dans le
   relevé CSV du moteur), images au-dessus de 33 ms.
4. À l'œil, près d'une vitrine et d'un passant, après une baisse : aussi net
   qu'avant.

Premiers chiffres en jeu (2 janvier 2027, missions de jour), images au-dessus de 20 ms
côté carte pour 1000 : 33,4 dans 88af908e, 6,4 avec la même version tenue à 1300 Mo,
1,7 à 1,9 dans 5a456d01 avec ceci. Les parties ne sont pas identiques. L'attente de
cinq minutes n'a été essayée que hors du moteur (`tools/performance/card_room_test`).
