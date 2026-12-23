# Étape 3 : une boucle de rues finie autour de Bellecour

## La boucle

Environ 450 m à pied, dans la carte `L_City_RueDeLaRepublique` :
angle nord-est de la place Bellecour, rue du Président-Édouard-Herriot vers le nord, rue des
Archers, rue de la République vers le sud, retour place Le Viste et Bellecour.

Elle partage la rue Édouard-Herriot avec le circuit de fuite en voiture. La rue de la République a
déjà ses façades détaillées ; les manques sont surtout le côté ouest de la rue Édouard-Herriot et
une partie de la rue des Archers, encore en volumes à façade dessinée.

Ordre : îlot 133 (pilote), puis 120, puis les murs sans boutique réelle des îlots 107, 121 et 134.
La place de la République vient ensuite, si la boucle est acceptée.

## Critère de réussite

1. **Aucune enseigne vide** : sur toute la boucle, chaque devanture visible porte le nom d'un vrai
   commerce, ou est une porte, un mur ou un rideau fermé.
2. **Vraie façade** : les huit vues de la boucle (V1 à V5 et trois vues rue Édouard-Herriot)
   tiennent à côté d'une vraie photo, de jour et de nuit.
3. **Aucun défaut visible à pied** : pas de mur qui dépasse d'une vitrine, pas de trou aux angles,
   pas de surface traversée par le joueur ou la caméra.
4. **Fluidité inchangée** : sur le même parcours, à 1080p, moyenne et 1 % des images les plus lentes
   à moins de 3 % de la version sans les façades, et pas un blocage de plus.
5. **Essai de Nico** : c'est son tour de la boucle, à pied puis en voiture, qui valide l'étape.

## Budget de la carte graphique

La version fluide laisse 0,3 à 0,5 Go de marge sur 8 Go, avant l'affichage dans Chrome.

| Poste | Plafond |
| --- | --- |
| Textures d'un îlot | une image 4096 × 4096 compressée au plus, 10,7 Mo |
| Textures de toute la boucle | 60 Mo, chargées selon la distance |
| Maillage d'un îlot | 10 000 triangles, sans kit détaillé derrière |
| Mémoire totale en plus, mesurée | 100 Mo ; au-delà, textures réduites de moitié |

Le ray tracing reste actif. L'îlot pilote a été mesuré le 23 décembre : 71,9 images par seconde avec, 75,2 sans, de jour, face
aux façades ; 83,1 contre 83,8 de nuit.

Premières mesures des quatre îlots ensemble, le même jour (deux passages de jour, un de nuit, images par seconde avec et
sans les façades) :

| Vue | Jour | Nuit | Mémoire en plus |
| --- | --- | --- | --- |
| Angle Archers, à l'arrêt | 75,2 contre 76,1 | 93,1 contre 93,0 | 23 Mo |
| Devant les îlots 120 et 121, à l'arrêt | 74,8 contre 76,8 | 96,4 contre 95,4 | 97 Mo |
| À pied devant l'îlot 133 | 62,6 contre 61,8 | 78,9 contre 78,2 | 96 Mo |

C'est sous le plafond, mais de peu de jour devant les îlots 120 et 121, et deux passages identiques diffèrent déjà de
5 à 6 % : trois passages complets trancheront. En attendant, les atlas du 121 et de l'angle Archers sont passés à
4096 × 2048 : toute la boucle pèse 41 Mo de textures au lieu de 47, rue des Archers comprise.

## État

| Îlot | Préparé | Vérifié hors du jeu | Vérifié dans le jeu |
| --- | --- | --- | --- |
| 133, première version | oui | oui, jour et nuit | oui, jour et nuit, sur une copie de la carte ; environ 0,4 ms par image de jour, aucune mémoire en plus visible |
| 133, photos à 360° | oui | oui, jour et nuit | oui, de jour et de nuit, sans plantage ; mesure de fluidité en cours |
| 120 (Hermès, Petit Bateau, Montblanc, Max & Moi) | oui | oui, jour et nuit | oui, de jour et de nuit, sans plantage ; mesure de fluidité en cours |
| 121, 44 m de murs sans façade (Rolex, Mauboussin, Pomellato, Devernois, Christofle, pharmacie) | oui | oui, jour et nuit | oui, de jour et de nuit, sans plantage ; mesure de fluidité en cours |
| Angle Archers et République (Rituals, Vorwerk), qui n'était qu'un volume lisse | oui | oui, jour et nuit | oui, de jour et de nuit, sans plantage ; mesure de fluidité en cours |
| 133, angle de la place Bellecour (Pizza Pino) | oui | oui, jour et nuit | non |
| Rue des Archers entre Herriot et Gasparin, les deux côtés (Beaumont & Finet, Tellor, Le Comptoir Cecil, Seiko, Benetton, Zaga, cordonnerie, J.M. Weston) | oui | oui, jour et nuit | non |
| Rez-de-chaussée place Bellecour (Havas Voyages, McDonald's) | oui | oui, de jour | non |
| 107 | non | non | non |

Depuis le 23 décembre, les façades viennent directement des photos à 360° de la Métropole de Lyon
(novembre 2022), calées à quelques centimètres : noms de boutiques lisibles de près, fenêtres
droites, balcons entiers. Les stores et les grands balcons sortent vraiment du mur.

Dans les rues piétonnes, les façades viennent de photos prises à pied (ecartip, mars 2026). Sept
photos du même mur sont superposées : les arbres et les voitures, jamais au même endroit,
disparaissent.

Le côté est de la rue (îlot 134 et sud du 121) garde ses façades détaillées : vues dans le jeu, elles
ont déjà un vrai relief et de vrais noms. Leurs devantures vides ont reçu le nom lu sur les photos,
41 en tout sur la boucle ; celles qui sont en réalité une porte ou un mur restent sans nom.

Côté place Bellecour, la carte laisse ouvert le rez-de-chaussée du McDonald's, dont l'intérieur
visitable est éteint par défaut (`-Interiors=1`). Sa vraie devanture photographiée ferme ce trou ; ne
pas poser le bloc `rez-bellecour` le jour où les intérieurs seront allumés.

Le premier essai dans le jeu a montré trois défauts, corrigés depuis et à revoir dans le jeu : la
caméra entrait dans les stores (ils n'arrêtent plus rien), des bandes étirées bordaient les vitrines
du 121, et les noms Hermès et Olympique Lyonnais étaient illisibles (réécrits).

Le deuxième essai a confirmé la devanture de Bellecour et les noms. Il a montré des bandes étirées derrière les stores
(le mur s'y prolonge maintenant comme dans un miroir) et des vitrines Hermès floues de près : ce rez-de-chaussée vient
désormais de photos de mars 2026, nettes et sans camionnettes, stores repliés. La bande noire à droite du McDonald's
monte sur tous les étages, au-dessus de la devanture ajoutée : elle vient de la carte. Reste à voir, à pied, si la
caméra traverse les stores.

Limites connues : les façades de la place Bellecour situées à plus de 50 m du trajet, et quelques murs à une
trentaine de mètres, restent des volumes à façade dessinée.
