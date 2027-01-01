# La fluidité au volant

*Version anglaise : [driving-pace.md](driving-pace.md)*

Objectif : au moins 75 images par seconde en médiane au volant (1920 x 1080, PC
à processeur 12 cœurs), et aucune image au-dessus de 50 ms une fois la ville en
place, même quand un autre programme prend un quart du processeur.

## Ce qui a été mesuré

Trente minutes sur le parcours en voiture, et les neuf missions, conduites pour
la plupart. Temps en ms, médianes.

| Passage | image | jeu | rendu | carte graphique |
|---|---|---|---|---|
| parcours, 38c9957a | 11,55 | 10,12 | 11,30 | 9,95 |
| parcours, 9cb5edef | 14,00 | 13,49 | 13,31 | 10,16 |
| missions, 38c9957a | 12,13 | 11,12 | 11,60 | 10,38 |
| missions, 9cb5edef | 11,78 | 10,91 | 11,27 | 10,37 |

- La version récente n'est pas plus lente : une demi-heure avant son passage lent sur
  le parcours, elle faisait les missions aussi vite que l'ancienne, avec le même
  relevé en marche.
- Pendant le passage lent, la carte graphique a mis le même temps et le
  processeur davantage. Quelques minutes après, sur la même machine, un autre
  programme en prenait 23 à 28 % ; pendant les missions, les autres programmes en
  prenaient 7 %.
- Ce qui aggrave : au-dessus de 16,7 ms, la physique d'une image était calculée
  deux fois. En poursuite, l'attente de la physique passe de 1,75 à 2,6 ms entre
  les images juste sous cette durée et celles juste au-dessus.

Où va le temps du jeu au volant (poursuite, 83fe8509, 12,3 ms) : acteurs 3,0,
animation 1,6, physique 1,5, attente de celle-ci 1,3, textes et carte à l'écran
1,0. Parmi les acteurs, les voitures lointaines étaient la part connue la plus
chère : 0,55 ms, jusqu'à 0,9, pour des voitures à 90 à 150 m, chacune déplacée
entière à chaque image, vue ou non.

## Ce qui change

| Changement | Revenir en arrière |
|---|---|
| Une voiture lointaine est déplacée quand cela se voit : dès un tiers de pixel d'écart ; hors de l'image, à partir de 5 m. Arrêtée au feu, elle n'est pas déplacée. Dans l'essai, 11 sur 30 le sont à chaque image | `-FarMoving=0` |
| Une voiture lointaine n'a plus de travail à elle à chaque image | `-FarStill=0` |
| Un seul calcul de physique pour une image de 22 ms au plus | `-PhysicsStep=16.667` |
| Tant que le jeu est la fenêtre au premier plan, Windows le sert avant les programmes derrière lui (un cran au-dessus de la normale). Ces programmes ne sont pas touchés | `-GamePriority=0` |

Colonnes `GTP/...` dans le relevé CSV du moteur (`csvprofile start`) : ce que
coûtent les voitures, les conducteurs, les voitures lointaines, le son des
moteurs, la foule, la carte et les lumières, en ms (`GTPCost.h`).

## Comment vérifier

1. Le parcours en voiture, cinq minutes, rien d'autre en marche : avec et sans
   les quatre interrupteurs. Attendu : 0,4 à 0,8 ms de moins pour le jeu.
2. Le même avec l'autre programme au travail. Objectif : 75 images par seconde.
3. Le journal : `far traffic: ... moved a frame` et `pace: ...`.
4. À l'œil : les voitures à 90 à 150 m roulent sans saccade ; en tournant vite la
   caméra, aucune ne saute à sa place. La voiture se conduit comme avant.

Écrit et essayé hors du moteur ; rien n'avait été mesuré en jeu quand cette page
a été écrite.
