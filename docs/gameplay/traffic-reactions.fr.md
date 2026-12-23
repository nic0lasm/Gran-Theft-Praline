# Réactions du trafic

Les conducteurs du trafic réagissent à la rue, en plus de la conduite de base (voies, feux, carrefours, distances, arrêt devant une personne). Règles : `GTPTrafficReactLogic.h`, sans type moteur, vérifiées par `tools/vehicles/react_test` dans la CI. Branchement : `UGTPAIDriverComponent::UpdateReactions` (`GTPTraffic.cpp`).

| État | Quand | Ce que fait le conducteur |
|---|---|---|
| Attente | arrêté derrière quelque chose qui ne bouge pas : le joueur, sa voiture, une épave, une voiture abandonnée, une personne plantée sur la chaussée, une voiture elle-même en attente | premier coup de klaxon au bout de 2,5 s (1 s pour le joueur), puis un toutes les 3 s |
| Contournement | bloqué 5 s, côté gauche libre sur une largeur de voie, de 5 m derrière à 25 m après l'obstacle | se décale de 2,9 m à gauche, à moins de la moitié de la vitesse, revient dans sa voie quand la route devant est libre depuis 2 s (9 s au plus) |
| Panique | un coup de feu à moins de 35 m, ou une arme pointée sur le conducteur en mouvement (20 m, 10°) | klaxon, 1,6 fois la vitesse de la voie pendant 8 s, feux rouges et priorités ignorés |
| Fuite | une arme pointée 1 s sur le conducteur arrêté ou lent | s'arrête, sort (saute au-dessus de 40 km/h) et s'enfuit à l'opposé de l'arme ; la voiture reste, libre à prendre |
| Choc | la voiture du joueur la percute | un long coup de klaxon, reste immobile 2,5 s, repart |

Une file au feu rouge n'est pas « immobile » : le conducteur attend sans rien dire. Le klaxon est synthétisé (`GTPHornSynth.h`, deux tons vers 410 et 512 Hz, une hauteur propre à chaque voiture) et ne sonne qu'à moins de 80 m de la caméra. Les voitures fantômes (lointaines) ne réagissent pas.

## Faire place à une sirène

Une voiture de police qui poursuit le joueur, sirène en marche, à moins de 60 m (`GTPSirenRoom.h`, vérifié par `tools/vehicles/wanted_sim/siren_room_test.cpp`). Ni les voitures d'un barrage, ni celle qui attend dans une rue de côté.

| Où est la voiture | Ce qu'elle fait |
|---|---|
| à moins de 15 m d'un virage (fin ou début de sa voie), la sirène derrière elle dans sa rue ou dans le virage qu'elle vient de prendre | ne s'y arrête jamais : 1,6 fois la vitesse de la voie, et passe au rouge si la sirène est à moins de 30 m |
| en ligne droite, la sirène derrière elle, de la place au bord | se range 1 m à droite et s'arrête jusqu'à son passage, 8 s au plus |
| en ligne droite, sans place | continue à 1,6 fois la vitesse de la voie |
| avant un carrefour où une sirène arrive par une autre rue, si près de la ligne soit-elle | attend à la ligne, 8 s au plus, sauf si une sirène arrive derrière elle dans sa propre voie |

Au bout de 8 s, elle roule normalement pendant 10 s, mais dégage toujours un virage. Une voiture fantôme accélère ou attend, et ne quitte jamais son trajet.

## Interrupteurs et réglages

- `-SirenRoom=0` : personne ne fait place à une sirène. Chaque changement est journalisé : `traffic siren: <voiture> <ce qu'elle fait>`.
- `-LooseThings=0` : un conducteur s'arrête devant le mobilier renversé sur la route, comme jusqu'au 23/12 ([wanted.fr.md](wanted.fr.md)).

- `-TrafficReact=0` : aucune réaction (A/B pour les mesures).
- `-TrafficReactDemo=S` : toutes les S secondes, la voiture conduite la plus proche, entre 10 et 50 m et dans le champ, est tour à tour visée, percutée et prise sous le feu. Le journal écrit `traffic react demo: <événement> on <voiture>`.
- Section `[/Script/GranTheftPraline.GTPTrafficNetwork]` de `DefaultGame.ini` : `ReactHonkAfter`, `ReactBypassAfter`, `ReactPanicSeconds`, `ReactAimRange`, `ReactAimHalfAngle`, `ReactShotRange`, `ReactHornDistance`.
- Chaque changement d'état est journalisé : `traffic react: <voiture> <avant> -> <après> (ahead <acteur> <m>, <km/h>)`.

## Scènes de démo pour le PC

1. Réactions à tour de rôle : `-TrafficReactDemo=12`, debout dans une rue passante, 120 s. Attendu : `panic` ou `flee` après `aim`, `shaken` après `ram`, `panic` après `shot`, et des klaxons audibles.
2. Voie bloquée : `-TestDrive=hold-gentil -TestDriveMode=rail` immobilise la voiture du joueur 90 s au départ du trajet Gentil vers Bourse. Attendu, si du trafic arrive derrière : `cruise -> waiting`, des klaxons, puis `waiting -> bypass` quand la gauche est libre.
3. Coût : le même street-demo avec et sans `-TrafficReact=0`. Attendu : aucun écart GPU mesurable, moins de 0,1 ms de plus sur le thread de jeu (un balayage latéral seulement quand un contournement se décide).

## Ce qui manque encore face à la cible

Plusieurs modèles de voitures (une seule Clio aujourd'hui : ce sont des assets, pas du code), les changements de voie sur les axes à plusieurs voies, la priorité aux piétons sur les passages sans feux, et un conducteur qui reprend une voiture laissée par le joueur.
