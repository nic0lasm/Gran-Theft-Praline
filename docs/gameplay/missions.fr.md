# Missions et activités

*Version anglaise : [missions.md](missions.md)*

Décision et alternatives : [ADR-0014](../adr/adr-0014-missions-framework.fr.md). Une activité est un petit
travail avec un but, un échec et un paiement, sans scénario ni personnage nommé. Une mission d'histoire a en plus des
gens et des répliques : la première est « La tournée Pralus », ci-dessous.

## Déroulement

- **Départ** : un marqueur (carte, dès la 0.9) ou un point dans la rue. Dans la zone de départ,
  l'invite « Commencer : <titre> » s'affiche. Le départ est refusé pendant une autre mission,
  pendant le délai de reprise, une fois fait (non répétable) ou s'il manque un prérequis.
- **Objectifs** : joués dans l'ordre. Le HUD montre l'indice, la carte le point de passage. Les
  événements qui arrivent avant leur objectif sont ignorés.
- **Échec** : arrêté, mort, limite de temps, ou règle de l'objectif (voiture détruite, voiture
  abandonnée). Une carte propose Réessayer ou Abandonner. Réessayer reprend au dernier point de
  reprise ou recommence (selon la mission) ; le chrono de l'essai repart ; rien n'a été payé.
- **Succès** : la récompense est versée une seule fois, le passage est compté, le jeu sauvegarde.
- **Sauvegarde** : compteurs de passages, délais, mission en cours et son point de reprise. Charger
  reprend la mission en cours à son point de reprise.

## Données

`GranTheftPraline/Content/Data/Missions/` : `missions.csv`, `objectives.csv`, `zones.csv`,
`strings.tsv`, et pour l'histoire `dialogues.csv` (les répliques) et `people.csv` (qui se tient où). Types d'objectif : `GoTo` (zone, `max_stars`), `EnterInterior` (id d'intérieur),
`WaitEvent` (événement, `min`), `EnterVehicle` (étiquette de véhicule, `search_zone`),
`DeliverVehicle` (zone, `min_health`, `abandon_m`, `abandon_s`), `LoseWanted` (`hold_s`), `Talk` (zone, `dialogue`,
`max_stars` : à pied, la mission attend la fin des répliques). Règles
vérifiées en CI (`tools/missions/mission_test`) : voir l'[ADR-0014](../adr/adr-0014-missions-framework.fr.md).

```
g++ -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/missions/mission_test/mission_test.cpp -o mission_test
./mission_test GranTheftPraline/Content/Data/Missions tools/missions/mission_test/fixtures
```

## Ce que le cadre lit et envoie

| Lu chez | Quoi | Sert à |
|---|---|---|
| Police (`UGTPWantedComponent`) | étoiles, arrestation, `player.arrested` | LoseWanted, GoTo `max_stars`, échec |
| Intérieur de référence | id de l'intérieur courant, `holdup.cash_taken` (valeur = euros) | EnterInterior, WaitEvent |
| Trafic et véhicules | étiquette du véhicule conduit, santé, distance à la voiture de mission, `vehicle.destroyed` | EnterVehicle, DeliverVehicle |
| Joueur | position, `player.died` | zones, échec |

| Envoyé à | Commande |
|---|---|
| Économie (fil Boutiques) | `GiveReward(montant, clé)`, versé une fois par clé |
| SaveGame (ADR-0013) | données de mission, écrites quand la sauvegarde est sale |
| Police | `EnsureStars` (activité de fuite), via `ReportCrime`, sans toucher au code police |
| Interface | clé d'indice, zone du point de passage, résultat, carte Réessayer ou Abandonner |
| Trafic / voitures garées | `SpawnVehicle` (étiquette près d'une zone) si aucune voiture ne convient |

## Histoire, mission 1 : la tournée Pralus (`story_pralus_van`)

- **Histoire** : Lulu, au pied de Louis XIV, propose un coup : la camionnette de livraison de Pralus, pleine de pralines,
  rue Édouard-Herriot. Le livreur est au téléphone sur le trottoir. Nono change les plaques rue Grolée. Lulu paie rue de
  la Barre et parle du Baron, qui vend de fausses pralines Pralus. La boutique de la rue de Brest n'est pas encore dans les
  rues finies : le vol se fait donc sur la camionnette.
- **Objectifs** : 1. parler à Lulu. 2. aller rue Édouard-Herriot (point de reprise). 3. voler la camionnette. 4. passer chez
  Nono, deux étoiles aux trousses. 5. livrer rue de la Barre, sans étoile. 6. descendre et parler à Lulu. 1 200 €, payés une fois par passage.
- **L'appel** : à qui ne l'a jamais jouée, Lulu téléphone au bout de 10 s de liberté (pas de mission en cours, pas
  d'étoile, à plus de 20 m de lui), une fois par partie, et « suivez le repère rose » reste 30 s en haut de l'écran. Dialogue
  `call_<mission>`, texte `mission.invite.<mission>`, obligatoires pour toute mission d'histoire. Journal : `story: called about ...`.
- **Descendu en route** : une seconde hors de la camionnette et l'écran dit d'y remonter, le repère au-dessus d'elle
  (`afoot_hint`) ; pas quand il l'a laissée à moins de 60 m de la livraison. Avant, le repère restait chez Nono, où rien ne se passe à pied.
- **Semer la police** : arrêter la camionnette chez Nono, à moins de 10 m du point et sous 12 km/h pendant 2 s. L'image
  devient noire 5 s (« Nono baisse son rideau de fer et change les plaques... », `hide_text`) ; dans
  le noir, les étoiles tombent et la police s'en va, qu'elle l'ait vu ou non, et la camionnette ressort rue Childebert
  (`hide_exit`), à 400 m de la livraison au lieu de 900 par les quais. Celui qui sème la police tout seul passe quand même chez
  Nono pour les plaques (`hide_always`, `alone_hint`). La règle est écrite à l'écran. Sans place libre rue Childebert, la
  camionnette reste où elle est. Journal : `mission: the car comes out at ...` ou `NO WAY OUT`.
  Une étoile gagnée pendant la livraison ramène chez Nono.
- **Bloqué avant chez Nono** : la camionnette arrêtée 4 s à moins de 70 m de lui avec la police aux trousses (16 s sans elle,
  un feu rouge n'y suffit pas), ou laissée à moins de 70 m et le joueur venu à pied, c'est caché aussi (`hide_near_m`,
  `hide_near_s`, `afoot_near_hint`, `done_hideout_near`) : les gars de Nono vont la chercher, et il ressort au volant rue
  Childebert. Les 4 s passent avant les 12 s de l'arrestation au volant. Journal : `mission: he came in on foot, the car is fetched at ...`.
- **La voie dégagée** : tant qu'il doit y passer, la circulation évite les voies qui mènent chez Nono sur les 150 derniers mètres
  (`clear_m`, `GTPClearWay.h`), et tout le chemin depuis la camionnette, dès qu'elle est à voler (`clear_to`) : aucune voiture n'y est mise ni n'y tourne si elle a un autre chemin, celles qui y sont
  s'en vont, et hors de vue elles sont retirées (à plus de 120 m, une voiture arrêtée l'est même vue). Les voitures de police viennent quand même. `-TrafficClearWay=0` : comme
  avant. Journal : `traffic: N lane(s) kept clear over 150 m ... on the way there: ...`. Arrêté à 58 m de Nono dans une file de la rue Grolée, au premier essai.
- **La camionnette** : garée rue Édouard-Herriot, juste après le carrefour de la rue des Archers, où une file bloquait le départ, puis poussée contre le
  trottoir (`GTPKerbSide.h`, d'après les chemins des passants) si rien ne gêne ; le livreur se tient sur ce trottoir. Journal :
  `mission: the car goes against the kerb` et `story: beside the car, on the pavement`.
- **Rien de garé devant elle** : dès la mission acceptée et jusqu'au vol, aucune voiture n'est garée à moins de 30 m de la camionnette
  (`KeepParkedOff`), et celles qui y sont partent hors de vue ou à plus de 80 m. Une voiture garée 8 m devant était heurtée une
  seconde après le départ, 4 fois sur 15. Vaut pour toute mission qui donne une voiture (`spawn_vehicle`). Journal : `traffic: no car parked within ...`.
- **La livraison dans une file** : arrêté 4 s à moins de 60 m de l'arrivée, ou venu à pied avec la camionnette laissée à moins
  de 60 m, c'est livré (`near_m`, `near_s`, `done_near`) : Lulu dit de la laisser là. Un essai de nuit n'en finissait pas, à 36 m.
- **Le sol sous les gens** : cherché à moins de 1,5 m de la rue du joueur, sinon la personne attend qu'il approche ; regardé
  à nouveau jusqu'à 25 m. Au volant, la rue était prise 90 cm trop bas : Lulu a été posée 6 m sous la rue de la Barre
  (premier essai en jeu). Journal : `story: ... waits`, `story: ... set down again`.
- **La nuit** : chez Lulu, au pied de la statue, un peu de lumière sans lampe visible (pas de mur à moins de 4,5 m). Chez Nono, une lampe au mur derrière lui et un peu de lumière devant lui (`lamp` de `people.csv`, en lumens),
  allumées avec les lampes de la rue. Journal : `story: a lamp of ...`.
- **Échec** : arrêté, mort, camionnette détruite, sous 20 % de santé ou laissée à plus de 150 m pendant 25 s. Réessayer
  reprend au vol, avec une camionnette à sa place. Pas de chronomètre. Une partie quittée en cours est reproposée depuis Lulu.
- **À l'écran** : losange rose vu de 400 m et sur le bord de la carte ; les noms
  de deux départs proches se rangent l'un sous l'autre, l'histoire puis le plus proche en premier (`GTPHudLabels.h`) ; répliques en bas au centre, Entrée (ou A sur la
  manette, pendant une conversation) passe à la suivante. Sans personne pour parler, la mission continue toute seule.
- **Les gens** (`GTPStory.h`) : habillés par la foule, toujours les mêmes pour un même numéro, présents à moins de 120 m
  seulement ; ni balles, ni coups, ni voitures ne les touchent. Aucun logo : le nom Pralus n'existe que dans les textes.
- **Interrupteur** : `Story` dans `DefaultGame.ini`, section `GTPStorySubsystem`, à 1 (proposée) depuis le 2 janvier. Un fichier
  `Saved/Config/GTPStory.ini` avec la ligne `Story=0` l'emporte, sans reconstruire le jeu, et `-Story=0` ou `-Story=1` l'emporte sur les
  deux. À 0, ses gens n'existent pas. Journal : `story: offered by ...` ou `story: NOT offered by ...`.
- **Critère** : jouée du début à la fin en moins de dix minutes, trois fois sur trois, sans blocage ; reprise après une mort
  et après une arrestation ; gagnée au moins une fois par un pilote lent (`-MissionTestKmh=25`). Premier essai en jeu, le 27/12 : une partie gagnée sur trois,
  en 639 s ; deux arrestations au volant dans des files. Corrigé depuis, ni compilé ni rejoué à l'écriture.

## Activité 1 : braquer la boutique (`act_holdup_shop`)

- **Pitch** : entrer dans le fast-food de la place Bellecour, faire vider la caisse sous la menace,
  échapper à la police.
- **Départ** : dans la rue devant le restaurant (zone `z_start_holdup`).
- **Objectifs** : 1. entrer dans `fastfood_bellecour`. 2. attendre `holdup.cash_taken` (tout montant
  > 0 ; le butin va à l'argent du joueur par la caisse, pas par cette mission). 3. semer la police :
  étoiles à 0 pendant 2 s, en 180 s.
- **Échec** : arrêté, mort, 180 s écoulées. Réessayer recommence à l'entrée. L'argent déjà pris
  reste au joueur ou se perd selon les règles de l'économie (la police peut le récupérer), non décidé ici.
- **Récompense** : 150 € pour une fuite réussie (en plus du butin). Répétable, délai de 60 s.
- **Faux danger** : l'alarme (`holdup.alarm_raised`) n'est pas un objectif : la réponse du fil Police
  au délit fait la pression.
- **Dépend de** : intérieur de référence (caisse, script de braquage, `ReportCrime`), combat (menace).

## Activité 2 : voler une voiture sur commande (`act_order_car`)

- **Départ** : rue de la Barre, au nord-est de la place (`z_start_order`). Une voiture est garée à moins de 30 m
  (`order_car@z_order_search`), ou un peu plus loin si la place manque ; le repère suit la voiture elle-même.
- **Objectifs** : 1. la conduire. 2. la livrer rue Jean-de-Tournes (`z_garage_fictif`) avec au moins 40 % de santé.
- **Échec** : voiture détruite, disparue ou trop abîmée ; laissée à plus de 150 m pendant 20 s ; 600 s ; arrêté ou mort.
- **Récompense** : 400 €. Répétable, délai de 60 s.

## Activité 3 : semer la police (`act_lose_cops`), pas encore proposée

- **Départ** : rue de la République (`z_start_flee`) ; deux étoiles au départ (`ensure_stars=2`).
- **Objectif** : étoiles revenues à 0 pendant 2 s, en 300 s. 250 €.
- Gardée de côté (`HeldBack` de `DefaultGame.ini`) tant qu'une fuite ne l'a pas perdue une fois seule : dans les
  essais, la police revenait toujours. `-MissionsAll` la propose.

## Activité 4 : contre la montre (`act_time_trial`)

- **Départ** : rue de la Barre (`z_start_trial`) ; une voiture attend tout près, n'importe quelle autre convient.
- **Objectifs** : monter dans une voiture (le chrono ne part qu'au volant, `clock=off`), trois points de contrôle par la
  rue Édouard-Herriot et la rue Jean-de-Tournes, arrivée rue Stella. 150 s. 300 €.

## Activité 5 : coursier (`act_courier`)

- **Départ** : rue de la République (`z_start_courier`), à pied, environ 580 m : rue des Archers, rue
  Édouard-Herriot, place Bellecour, statue de Louis XIV. 300 s. 120 €.

Le braquage demande le restaurant ouvert et sa caisse : il n'est proposé qu'avec `-Interiors=1 -HoldUp=1`.

## Essai automatique

`-SkipTitle -MissionTest [-MissionTestRuns=3] [-MissionTestOnly=<id>] [-MissionTestQuit]` (`GTPMissionTest.h`) joue
chaque activité proposée jusqu'au bout, trois fois : à pied par les trottoirs jusqu'au départ, la touche E, puis ce que
l'écran demande, à pied ou au volant. Il en abandonne ensuite une avec les touches, et meurt au milieu d'une autre. Une
ligne par partie, puis `mission test: <id> 3/3 done` et `mission test: over, 12/12 plays done, give up ok, death ok`.
Critère : trois sur trois, sinon l'activité va dans `HeldBack`.

La mission d'histoire est jouée comme les autres (donc 12 parties, 9 avec `-Story=0`), d'une façon différente à chaque tour : 1. tout droit ;
2. il meurt dans la fuite puis réessaie avec Entrée, et passe les répliques avec la touche ; 3. il s'arrête, se fait arrêter,
puis réessaie. `-MissionTestTrips=0` : tout droit à chaque fois. `-MissionTestKmh=<n>` : sa vitesse (45), 25 pour quelqu'un
de lent. Seule : `-Story=1 -MissionTestOnly=story_pralus_van`. À 60 m de chez Nono la police est
remise à ses trousses s'il l'avait semée, pour que la cachette soit vue avec elle. Poursuivi, il double une file par la voie
ou le trottoir libre au lieu d'y attendre (`-MissionTestPass=0` : il y reste ; journal `he passes it on the left`,
`past the queue`). Il attend la fin d'une arrestation avant la partie suivante. Le temps dit à la fin sépare celui de l'échec
voulu. Journal : `mission test: lost in the chase (...)`, `taken up again at objective 1`, `heard out in N s, N person(s) there`.

**La voiture d'une mission n'est plus laissée dans une impasse** (25/12). Le troisième contre-la-montre a été perdu contre
des murs : sa voiture était garée dans la rue qui finit au bord de la carte à l'ouest de la place Bellecour, le nez vers le bout,
et le pilote de l'essai est revenu à ce bout pendant les 150 s. La voiture d'une mission est maintenant au bord d'une voie
d'où un chemin continue, tant qu'une telle place est libre à moins de 120 m (`-MissionCarDeadEnd=1` : comme avant ; les voitures
garées de la rue ne changent pas). Le pilote de l'essai ne suit plus une voie qui finit là : il va vers la plus proche qui
continue, et recule en tournant du même côté. Journal : `traffic: parked ... N in a street that ends`. Ni compilé ni joué à
l'écriture.

**Le pilote de l'essai attend dans une file** (26/12). En trois passages (9 parties chacun), 27 à 37 voitures ont été retirées
de la rue devant lui. 70 de ses 110 arrêts étaient à un simple feu rouge : une voie est au rouge pendant 19 s, il perdait
patience après 4 et retirait la voiture de devant, puis la suivante. Deux sur trois de ces voitures partaient pendant
`act_order_car`, qui laisse 600 s et en prend environ 115. Il reste maintenant derrière le trafic jusqu'à 45 s
(`-MissionTestPatience=4` : comme avant), sauf quand il reste moins de 180 s au chronomètre d'une activité, comme dans le
contre-la-montre, où il continue à se faire de la place. Quand il retire une voiture, la ligne nomme la première de la file, ce
qui l'arrête et, à un carrefour occupé, qui le garde. À la fin : `mission test: N car(s) taken off the road before him, K of
them with the clock running, ...`, par cause. Critère : moins de 10 de son propre chef ; une partie dure plus longtemps
qu'avant. « traffic heads » nomme aussi qui garde un carrefour. Ni compilé ni joué à l'écriture.

## Scénarios scriptés

`-MissionStart=<id> [-MissionStartDelay=<s>]` lance une mission toute seule après ce délai de jeu : un
scénario du fil Méthodes peut l'associer à `-TestDrive=<nom> -TestVehicle -SkipTitle` et lire le journal :
`LogGTPMission: mission: <id> done in N s` ou `<id> failed after N s: <raison>`. Exemple, semer la police :
`-SkipTitle -MissionsAll -MissionStart=act_lose_cops` (le cadre monte à 2 étoiles, le parcours ou le testeur s'échappe).

## Activités 4 et 5 (données seules)

- **Contre-la-montre** (`act_time_trial`) : départ place Bellecour, trois points de contrôle de la rue de la
  République en voiture, une étoile au plus au dernier, 150 s. 300 €.
- **Course à pied** (`act_courier`) : départ rue Mercière, à pied jusqu'au garage, puis place des Terreaux,
  240 s. 120 €.

## Fait quand (0.9)

Les trois activités jouées de bout en bout, trois fois chacune, en build packagée sans bloquant ;
échec et reprise fonctionnels ; récompense versée et sauvegardée ; départ depuis la carte ou un
point de la rue ; porte de fusion tenue. Coût sans mission active : 0 ms.

## Adaptateur Unreal (`UGTPMissionSubsystem`)

Sous-système de monde, éteint par `-Missions=0` (rien n'est créé). Il lit le pion du joueur, le
composant de recherche (étoiles, bandeau d'arrestation) et l'`AGTPVehicle` conduit (étiquette
d'acteur, santé, épave), alimente l'exécuteur et exécute ses commandes. Tables lues dans
`Content/Data/Missions/` ; sauvegarde provisoire `Saved/SaveGames/GTPMissions.txt` (écrite à côté
puis déplacée) en attendant l'ADR-0013. Tests sans l'interface : `-MissionAutoStart=1` lance une
mission en entrant dans sa zone ; console `GTPMission.Start <id>`, `.Retry`, `.Abort`,
`.TagVehicle <étiquette>` (étiquette la voiture conduite). Délégués pour les autres fils :
`OnStartAvailable`, `OnObjective`, `OnFailed`, `OnSucceeded`, `OnReward(montant, clé, mission)` ;
accesseurs `GetWaypoint` et `GetStartMarkers` pour la carte. Branché sur les vraies API du candidat 9 : `OnArrested` et `EnsureMinStars` (police), `OnVehicleWrecked`
et `SpawnParkedVehicle` (trafic), `OnPlayerDied` (combat). Manque encore : l'accesseur d'intérieur
(intérieur de référence, étape 7), donc le braquage ne passe pas son premier objectif ; l'`AddMoney` de
l'économie (la récompense est diffusée sur `OnReward`). Les zones sont de vrais sommets de rues
nommées des données de la ville (rue de la République, rue Confort, rue Mercière, place des
Terreaux).
