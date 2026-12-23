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

Les îlots 133, 120, 121 et l'angle Archers ensemble, le même jour, trois passages avec et trois sans (images par seconde) :

| Vue | Jour, avec et sans | Nuit, avec et sans | Mémoire en plus, au pire |
| --- | --- | --- | --- |
| Angle Archers, à l'arrêt | 75,9 contre 78,6 (- 3,4 %) | 91,7 contre 92,0 | 26 Mo |
| Devant les îlots 120 et 121, à l'arrêt | 77,0 contre 78,0 (- 1,3 %) | 96,2 contre 95,7 | 63 Mo |
| À pied devant l'îlot 133 | 67,0 contre 67,3 (- 0,4 %) | 81,4 contre 82,2 (- 1,0 %) | 65 Mo |

Le plafond de mémoire est tenu. Celui de 3 % est dépassé de peu à un seul endroit, l'angle Archers de jour, avec un écart
proche de la variation entre deux passages : il n'est donc pas déclaré tenu. Depuis, les atlas du 121 et de l'angle Archers
sont passés à 4096 × 2048 : toute la boucle pèse 41 Mo de textures au lieu de 47, rue des Archers comprise.

Pistes pour alléger cet angle, à mesurer une par une sur la même version du jeu :

1. **Les rayons.** Chaque îlot est un seul maillage, rangé pour le ray tracing dans une boîte. Celle des noms de boutiques
   couvre 94 × 130 m pour 82 triangles, celle de la rue des Archers couvre toute la rue : les rayons y entrent presque
   toujours pour rien, et [le guide d'Epic](https://dev.epicgames.com/documentation/unreal-engine/lumen-performance-guide-for-unreal-engine)
   donne ces chevauchements comme une vraie cause de lenteur. Les noms sortent des rayons d'office. Pour les façades :
   `-CityNoRays=photofronts` ; les reflets montrent alors le mur de la carte, à regarder de nuit sur sol mouillé.
2. **Les ombres.** Le mur caché derrière porte déjà la sienne : `-CityNoShadow=photofronts` n'enlève que celles des stores,
   des balcons et des corniches.
3. **Le mur caché** n'est pas découpé : l'essai `-CityCull=photofronts=0,photonames=0` donne le coût total des façades, et
   le mur est déjà écarté de l'image quand une façade le couvre. Il faudrait refaire la carte pour un gain probablement faible.

## État

| Îlot | Préparé | Vérifié hors du jeu | Vérifié dans le jeu |
| --- | --- | --- | --- |
| 133, première version | oui | oui, jour et nuit | oui, jour et nuit, sur une copie de la carte ; environ 0,4 ms par image de jour, aucune mémoire en plus visible |
| 133, photos à 360° | oui | oui, jour et nuit | oui, de jour et de nuit, sans plantage |
| 120 (Hermès, Petit Bateau, Montblanc, Max & Moi) | oui | oui, jour et nuit | oui, de jour et de nuit, sans plantage |
| 121, 44 m de murs sans façade (Rolex, Mauboussin, Pomellato, Devernois, Christofle, pharmacie) | oui | oui, jour et nuit | oui, de jour et de nuit, sans plantage |
| Angle Archers et République (Rituals, Vorwerk), qui n'était qu'un volume lisse | oui | oui, jour et nuit | oui, de jour et de nuit, sans plantage |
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

L'essai à pied, collisions actives, n'a trouvé aucun accroc le long du 120 et du 121. Il a montré quatre défauts :

- **trottoir presque noir à l'ombre** : sans rapport avec les façades, c'est l'exposition du jeu. Réglage et critère dans
  [le cycle jour et nuit](../rendering/day-night-weather.fr.md), branche `fix/ombre-de-jour` ;
- **vitrines floues de tout près** : c'est la photo. Au 120 côté Herriot et au 133 elle est prise à une dizaine de mètres du
  mur et donne environ 130 points par mètre ; la texture en garde 97 à 125. Critère : noms et objets reconnaissables à 3 m.
  Le 121 et le grand côté d'Hermès ont des photos plus proches (200 à 260) : doubler la finesse de leurs seules vitrines
  coûterait environ 2 Mo, à décider après la mesure du lot 6 ;
- **table et fauteuils sur un parasol** : les 16 terrasses de la carte ont ce défaut, `tools/city/unreal/fix_perched_props.py`
  les repose au sol ;
- **bande noire à droite du McDonald's** : elle est dans la carte d'origine, sur tous les étages, large de 28 cm. À couvrir
  par une chaîne de pierre dans un prochain lot.

La carte d'origine n'est pas dans Git. Les trois scripts qui la corrigent (`place_photo_fronts.py`, `fix_blade_signs.py`,
`fix_perched_props.py`) n'écrivent que sur une copie nommée par `GTP_PHOTO_FRONTS_MAP`, `GTP_BLADE_MAP` ou `GTP_PERCHED_MAP`, et
s'arrêtent si ce nom manque ou désigne l'originale. Les deux derniers comptent seulement ; `GTP_BLADE_FIX=1` et
`GTP_PERCHED_FIX=1` appliquent.

Limites connues : les façades de la place Bellecour situées à plus de 50 m du trajet, et quelques murs à une
trentaine de mètres, restent des volumes à façade dessinée.
