# Combat et armes (version 0.7 « Armé »)

*Version anglaise : [combat.md](combat.md)* · ADR-0011 · interrupteur : `-Combat=0` (coupé)

État au 2026-11-11 : règles écrites et vérifiées hors Unreal (`tools/combat/combat_logic_test.cpp`,
150 vérifications, tâche CI `Combat rules`). Composants Unreal pas encore écrits : ils attendent que les
réactions aux coups et la réponse à la menace du fil Ragdoll arrivent sur `next`.

## Nombres (par défaut, tous dans `DefaultGame.ini` quand les composants existeront)

| Quoi | Valeur |
| --- | --- |
| Santé, armure, endurance | 100, 0 à 100, 100 |
| Armure | prend 70 % d'un coup tant qu'elle dure ; corps à corps et chutes passent à travers |
| Régénération | après 6 s sans dégât, 4 points/s, jusqu'à 50 (le reste : trousse, nourriture, hôpital) |
| Réapparition | 6 s après la mort, hôpital fictif le plus proche, 3 s sans dégât, armure perdue |
| Pistolet (9 mm fictif) | 12 balles, réserve jusqu'à 96, 330 coups/min semi-automatique, rechargement 1,5 s (automatique à vide) |
| Dégâts du pistolet | 20 au torse jusqu'à 15 m, jusqu'à 10 à 45 m ; tête × 2,5, bras × 0,6, jambe × 0,7 |
| Dispersion (demi-angle) | hanche 3°, visée 0,5°, +0,7° par tir jusqu'à +4°, revient à 6°/s, +2° en courant, tir à l'aveugle × 4 |
| Recul | 1,4° vers le haut par tir (± 0,35° de côté), revient à 10°/s |
| Joueur pris pour cible | prend 30 % des dégâts des PNJ, jamais plus de × 1,5 à la tête |
| Poings | 8, 10 puis 18 (lourd, fait tomber) ; 8 d'endurance par coup ; enchaînement de 3 |
| Esquive | 0,45 s, invulnérable de 0,05 à 0,30 s, 18 d'endurance |
| Garde | arrête 80 % d'un coup de face (± 70°) pour 14 d'endurance ; coup lourd ou plus d'endurance = garde brisée, étourdi 1,2 s |
| Neutralisation | à 1,5 m, de dos (± 60°) sur quelqu'un qui ne se méfie pas, ou sur quiconque est étourdi ; jamais sur quelqu'un qui braque une arme |
| Aide à la visée (manette) | accroche à 9° et 40 m au début de la visée (hostiles d'abord), friction × 0,45 à moins de 3,5° |
| Couverture | prise à moins de 1,2 m d'un mur face au joueur (± 50°) ; basse (voiture, muret) ou haute ; saut vers un abri jusqu'à 12 m dans un cône de 40° |

Équilibre vérifié par le test : un policier tombe en 5 balles au torse ou 2 à la tête à 10 m ; le joueur
encaisse 17 balles au torse sans armure, 34 avec une armure pleine ; un enchaînement complet de poings (36)
ne tue jamais un corps en pleine santé.

## Contrat avec les autres fils

**Sorties (délégués de `UGTPCombatSubsystem`) :**

| Délégué | Arguments | Qui écoute |
| --- | --- | --- |
| `OnShotFired` | tireur, origine, direction, arme, le `FHitResult` de la balle et s'il a touché | Police (`ShotsFired`), Audio (détonation, queue, écho par rue), Piétons s'il leur faut plus que la peur |
| `OnDamageDealt` | auteur, victime, dégâts, zone, corps à corps ou non, santé restante | Police (`Assault`, `HitPolice`), HUD (marqueur de touche), Audio (impact) |
| `OnPawnKilled` | tueur, victime, corps à corps ou non | Police (`Killing`, `KillPolice`), missions, statistiques |
| `OnPlayerDied` / `OnPlayerRespawned` | lieu, hôpital | Police (efface le niveau), économie (facture d'hôpital si voulue), sauvegarde, HUD |
| `OnArmedThreat` | source, cible, en visée ou non | Script de braquage (fast-food), Police (`ArmedThreat`) |

**Appels faits par ce fil :** `UGTPHitReactionComponent::ReactToHit(FGTPHitInfo)` après chaque coup ;
`UGTPThreatSubsystem::SetThreat(Source, bArmed, Origin, Aim)` à chaque image où un corps armé vise,
`ClearThreat()` à la fin de la visée, `NotifyShot(From, Target)` à chaque tir. Cela remplace `-ThreatDemo`.

**Proposé au fil Police :** nouveaux `EGTPCrimeKind` : `Assault` (poings, 15 de chaleur), `ShotsFired` (20),
`ArmedThreat` (25), `Killing` (60), `KillPolice` (90). À deux étoiles, les policiers tirent avec
`UGTPWeaponComponent` (facteur de précision de l'IA 2,5 × la dispersion du joueur, un seul tireur à la fois
par unité en 0.7).

**Proposé au fil Ragdoll :** quand le corps a un `UGTPHealthComponent`, `UGTPPlayerReactionComponent` y envoie
ses dégâts de voiture et de chute au lieu de son propre `Health`.

**HUD (fil Interface) :** petit point de visée qui s'ouvre avec la dispersion (rayon = angle de dispersion à
l'écran) ; marqueur de touche (une croix, 0,15 s, rouge si mort) ; santé et armure en deux arcs fins autour de
la mini-carte, montrés seulement quand ils changent ou sous 50 % ; munitions `12 / 36` en bas à droite
seulement arme en main ; vignette rouge sous 25 % de santé ; invites de couverture et de neutralisation dans
le coin d'aide existant ; aide à la visée et sensibilité dans le menu des commandes.

**Sons (fil Audio) :** détonation du pistolet proche (sèche, courte) et lointaine (claquement et queue,
retardée par la distance), écho selon la largeur de la rue (la carte des zones existe), clic à vide,
chargeur sorti et remis, culasse ; impacts de balle par type (poussière, étincelles, carrosserie, verre,
bois, terre, eau, chair) ; sifflement d'une balle qui frôle ; coups de poing léger et lourd, parade, souffle
d'esquive ; chutes de corps déjà faites (ragdoll). Les détonations baissent l'ambiance et le trafic 0,5 s.

**Commandes (créées ici, remappées par le fil Interface) :**

| Action | Clavier et souris | Manette |
| --- | --- | --- |
| Viser (garde sans arme) | bouton droit | gâchette gauche |
| Tirer (coup de poing sans arme ou sans viser) | bouton gauche | gâchette droite |
| Recharger | R | B / Rond, arme sortie |
| Esquiver | Espace en visant ou en garde | X / Carré en visant ou en garde |
| Couverture (prendre, quitter) | Q | bouton droit (RB) |
| Changer d'épaule | X | croix gauche |
| Ranger, dégainer | 1 | croix bas (croix haut = grande carte) |

À vérifier par le fil Interface contre les actions existantes (`F` monte en voiture, `E` interagit, `Espace`
saute).

## Budget des effets (proposé au fil Optimisation)

Ligne dans l'enveloppe « nuit et effets » (2 ms GPU), pour le pire cas d'une fusillade dans la rue au
palier C, profil M1, plafonné à 40 i/s :

| Élément | Plafond sur M1 | Coût visé |
| --- | --- | --- |
| Effets d'impact (Niagara, simulation CPU, sans lumière, sans collision) | 12 vivants à la fois, 0,6 s de vie, particules par type 8 à 48 (`GTPDamage::MaxParticles`) | ≤ 0,25 ms GPU p95 |
| Décalques d'impact (réserve, sans mélange de normales) | 32 dans le monde, le plus ancien recyclé, fondu 20 s | ≤ 0,05 ms GPU |
| Sang (« façon GTA », choisi par Nico le 2026-11-11) | un décalque de flaque sous chaque corps mort (8 au plus, 90 s, fondu 10 s) ; taches sur les vêtements par le paramètre de matériau `GTPBlood` (0 à 1, +0,25 par balle), aucun dessin en plus | ≤ 0,05 ms GPU |
| Flamme de bouche | sprite + lumière de 0,05 s **sans ombres**, joueur seulement ; tirs des PNJ : sprite seul | ≤ 0,05 ms GPU |
| Fumée | une petite bouffée par tir (≤ 6 particules, peu de surdessin), aucune sous la pluie | compris ci-dessus |
| Traçantes | coupées sur M1, actives en « fidelity » | 0 sur M1 |
| Vitrines qui cassent | cassables existants (budget du fil Ragdoll) | non compté ici |
| Fil de jeu (traces, santé à 10 Hz, aide à la visée) | 3 tireurs, 1 trace par tir, traces de couverture seulement à l'appui | ≤ 0,4 ms CPU |

Total proposé (sang compris) : **≤ 0,35 ms GPU p95 et ≤ 0,4 ms CPU du fil de jeu** dans la scène de fusillade, en A/B
contre `-Combat=0`. Plafond atteint : l'effet le plus ancien disparaît, rien n'attend. Un profil
« fidelity » peut doubler les plafonds et activer les traçantes.

Accepté par le fil Optimisation le 2026-11-11 avec trois amendements, intégrés au budget :

- D'où vient la marge : sur next 8b16340, le GPU p95 de la porte vaut 20,05 / 22,31 / 22,27 / 22,54 ms (fixe /
  parcours / nuit / pluie) pour 24 ms, soit 1,5 ms de marge dans la pire scène ; cette ligne en prend un quart.
- Vérifié **de nuit et sous la pluie**, pas seulement à midi (étincelles, fumée et verre translucides y coûtent
  plus). Plafonds durs sur les particules et décalques vivants, en réserve recyclée ; aucune lumière dynamique ne
  projette d'ombre ; les flammes de bouche jamais.
- **Aucune image > 100 ms au premier tir** : systèmes Niagara et leurs PSO préchargés au lancement du niveau
  (apparition cachée de préchauffage), premier tir mesuré à froid.

## Plan

1. Règles hors Unreal (fait, cette branche).
2. Quand feat/hit-reactions et feat/threat-response sont sur next : `UGTPHealthComponent`,
   `UGTPCombatSubsystem` (`ApplyHit`, délégués, `-Combat=0`), `UGTPWeaponComponent` avec le pistolet et les
   effets d'impact, réapparition à l'hôpital. Compilation de contrôle sur le PC, puis créneau Mac (porte +
   scène de fusillade).
3. Poings, esquive, garde, neutralisation (`UGTPCombatMeleeComponent`).
4. Couverture (`UGTPCoverComponent`), tir à l'aveugle.
5. Police qui tire à deux étoiles (avec le fil Police), vidéo d'un combat de 2 min.

## Tir façon GTA (lot du 13/11)

Ce que le lot ajoute, au-dessus de ce qui précède :

- **Deux armes** (règles dans `GTPWeaponLogic.h`, namespace `GTPArsenal`, testées hors Unreal) :

  | | Pistolet 9 mm (fictif) | Carabine (fictive) |
  |---|---|---|
  | Tir | semi-automatique, 330 coups/min | automatique, 600 coups/min (gâchette tenue) |
  | Chargeur / réserve de départ | 12 / 36 | 30 / 90 |
  | Recharge | 1,5 s | 2,2 s |
  | Portée | 60 m | 90 m |
  | Dispersion hanche / visée | 3° / 0,5° | 4,5° / 0,6° |
  | Recul par coup | 1,4°, revient à 10°/s | 0,75°, revient à 4°/s (la rafale monte) |
  | Dégâts torse à 10 m | 20 (policier : 5 coups) | 26 (policier : 4 coups) |
  | Depuis une voiture | oui (une main) | non (deux mains) |

  Le joueur a les deux ; la police et le personnel n'ont que le pistolet. Changer d'arme prend 0,45 s.
- **Visée à l'épaule** : en visant, la caméra à pied (`UGTPFollowCameraComponent`) passe à 175 cm derrière
  l'épaule, décalée de 52 cm, 4 cm plus haut, champ 60°, sans recentrage automatique : le personnage dans le tiers
  bas gauche, de la tête à la taille, bras et arme visibles (135 cm et 14 cm plus haut ne montraient que la tête). Le changement d'épaule glisse d'un côté à
  l'autre. Réglages `Aim*` dans `DefaultGame.ini`.
- **Visée assistée à la manette** : la gâchette gauche accroche le corps le plus proche du réticule (9°, 40 m,
  les policiers d'abord, jamais un mort ni quelqu'un derrière un mur). La souris n'est jamais assistée.
- **Tir depuis la voiture** : au volant, viser (clic droit, ou bumper gauche à la manette) sort le pistolet ;
  clic gauche, ou bumper droit pendant la visée (le frein à main reprend ensuite), tire par les vitres latérales
  ou le pare-brise, jamais droit derrière (`GTPDriveBy` : 150° de chaque côté, de -30° à +35°). La dispersion est
  ×1,6 et grandit avec la vitesse (+2,5° à 108 km/h). La voiture du joueur n'est jamais touchée par ses tirs.
- **Police et panique** : chaque tir du joueur va au système de menace (les piétons fuient, y compris la foule
  Mass, et le trafic freine ou fuit). Les délits passent par une seule table, celle du fil Police
  (`UGTPWantedComponent::BindCombat`, docs/gameplay/wanted.md), branchée sur les délégués du combat : coups de feu,
  menace armée, agression, policier touché, meurtre, meurtre de policier ; les témoins décident si ça compte.
  Le combat garantit deux choses à cette table : `OnArmedThreat` ne part que si quelqu'un est dans le viseur
  (12°, 25 m), pas en visant une rue vide ; au volant, le tireur annoncé est la voiture du joueur
  (`UGTPWeaponComponent::GetShooter`), donc un tir par la vitre compte comme un tir à pied.
  `UGTPCombatSubsystem::IsBenchRunning()` dit aux écouteurs que le banc `-CombatBench=1` tourne.
- **Lyra** (contenu Epic, hors Git, migré sur le PC avec ses chemins d'origine) : flamme de bouche
  `NS_WeaponFire_MuzzleFlash_Rifle` (préchauffée au chargement), impacts `NS_ImpactConcrete` et `NS_ImpactGlass`
  (`ImpactSystems`). Meshes d'armes et animations : chemins à renseigner dans `Looks` et `Clips`
  (`UGTPWeaponComponent`) d'après le rapport du PC. Chaque asset absent est signalé une fois dans le journal ;
  le jeu tourne sans.

### Roue des armes (23/12/2026)

À pied, une seule touche pour les armes : **Tab**, ou le **bumper gauche**.

- **Appui bref** (moins de 0,15 s) : l'arme sort ou se range.
- **Appui maintenu** : la roue s'ouvre, le jeu tourne au quart de sa vitesse et la vue ne bouge plus. La souris, le
  stick droit ou la molette choisit ; relâcher prend l'arme. Les poings sont en haut, puis les armes portées, dans le
  sens des aiguilles d'une montre.
- **1, 2, 3** prennent une case tout de suite : poings, pistolet, carabine (sur un clavier français, les mêmes touches
  `&`, `é`, `"`, sans Maj ; dans Chrome la rangée arrive toujours en 1, 2, 3). La molette seule passe toujours d'une
  arme à feu à l'autre.

Un menu, la carte, la mort, une voiture ou une fenêtre qui perd la main ferment la roue, ne prennent rien et rendent au
jeu sa vitesse. Avant, 1 sortait l'arme, 2 ou le bumper gauche prenait la suivante, et rien ne montrait ce qu'on portait.

**Ce qu'elle doit faire**, vérifié par `-FeelTest` dans le jeu ([feel.fr.md](feel.fr.md)) : s'ouvrir 0,2 s au plus après
l'appui, jamais sur un appui bref, le jeu à 25 % puis de nouveau à 100 %, l'arme choisie en main 0,5 s après avoir
relâché. Puis un joueur : il change d'arme sans qu'on lui explique, et ne l'ouvre jamais par accident.

Logique et dessins dans `GTPWeaponWheel.h`, testés par `tools/combat/weapon_wheel_test.cpp` ; touches dans
`UGTPCombatInput`, dessin dans `GTPHudCombat::DrawWheel`. Ni compilée ni jouée au moment d'écrire. Au volant, rien ne
change : seul le pistolet y sort.

### Portage Lyra (13/11 au soir)

D'après le relevé du PC (`/mnt/project-files/combat/lyra-armes-valeurs.md`). Contenu Epic, hors Git ; aucun code
Lyra n'est repris : Lyra repose sur GAS et ShooterCore, que l'ADR-0011 écarte. On prend ses assets.

- **Armes en main** : `SK_Pistol` et `SK_Rifle` (chemins Lyra), tirs et flamme depuis leur socket `Muzzle`,
  visibles seulement dégainées. Placement : socket `weapon_r` du joueur s'il existe, sinon `hand_r` avec
  `AttachOffset` (à régler d'après le rapport du script).
- **Animations** : les montages Lyra (Fire, Reload, Equip, DryFire des deux armes) et les poses de visée
  `MM_*_Idle_ADS` sont sur le squelette UE5 Mannequin ; le joueur est en UEFN Mannequin. Le script
  `tools/combat/unreal/lyra_weapons_setup.py` (éditeur, Python) les retargete dans `/Game/Combat/Weapons/Anim/`
  (suffixe `_UEFN`), liste les slots présents dans les animation blueprints du joueur, dit si `weapon_r` existe,
  et écrit les lignes de `DefaultGame.ini` qui correspondent à ce qui existe vraiment
  (`Saved/GTPCombat/lyra-weapons-setup.txt`).
- **Slots** : Lyra joue Fire en `FullBodyAdditivePreAim` et le reste en `UpperBody`. Si l'animation blueprint du
  joueur n'a pas ces slots, un clip peut forcer son slot (`Clips=(…,Slot="DefaultSlot")`) ; une animation additive
  n'est jamais jouée dans un slot non additif. La pose de visée (`_AimLoop`) se tient pendant toute la visée, dans
  le slot donné. Sans slot haut du corps, elle reste coupée : c'est le blocage principal, à lever par une
  modification de l'animation blueprint (slot `UpperBody` + AimOffset), qui est un asset de Content.
- **Impacts** : `NS_ImpactConcrete` et `NS_ImpactGlass` (s'ils ne dépendent pas des data channels de Lyra),
  impacts de balles en décalque : le nôtre (`M_GTP_BulletHole`, fait par `make_blood_material.py`) et celui de
  Lyra sur le verre. 24 au plus, 30 s, accrochés à ce qui est touché, préchauffés au chargement.
- **Sons** : les MetaSounds de tir Lyra (`MSS_Weapons_Pistol_Fire`, `MSS_Weapons_Rifle_Fire`) et le clic à vide
  sont proposés au fil Audio, qui possède la lecture des sons de combat.
- **Valeurs** : les multiplicateurs lisibles de Lyra (visée 0,65 ; accroupi 0,6 à 0,65 ; saut 1,25 à 1,6) sont
  proches des nôtres ; la cadence, le chargeur, la recharge et les dégâts de Lyra ne se lisent pas en Python,
  les nôtres restent ceux du tableau ci-dessus.

### Désarmement et ramassage (nuit du 13/11)

- **Qui lâche son arme** : un corps non joueur qui a encore des munitions lâche son arme quand il meurt, ou
  quand il prend un coup lourd ou une neutralisation l'arme dégainée (`GTPPickup::Disarms`). Un policier désarmé
  garde le composant d'arme mais n'a plus rien (`HasAmmo()` faux) : le fil Police le fait passer au corps à corps
  ou à l'arrestation. Une arme déjà lâchée ne tombe jamais deux fois.
- **Ce qui reste au sol** : `AGTPWeaponPickup`, le mesh de l'arme (ou une petite boîte sombre si le mesh manque)
  qui tourne lentement, avec son chargeur plus la moitié de sa réserve, au moins 6 balles et au plus deux
  chargeurs (`GTPPickup::DropRounds`). Six armes au sol au plus (`MaxPickups`, la plus ancienne part), 60 s
  chacune (`PickupLifeSeconds`).
- **Ramasser** : en marchant dessus, ou en roulant dessus (l'arme du conducteur, `FindHeld`). Une arme que le
  joueur n'a pas est ajoutée avec ces balles en réserve (la carabine prise à un policier) ; sinon les balles vont
  dans sa réserve jusqu'au maximum. Réserve pleine : l'arme reste au sol.
- **Foule et tirs** : chaque tir entendu (`UGTPCombatAudio::PlayShot` → `UGTPAudioWorld::OnLoudSound`) fait fuir
  la foule dans `ShotScareRadius`, et le système de menace fait fuir piétons et trafic. Avec `-Audio=0`, seul le
  système de menace reste : aucun bruit fort n'est diffusé.
- **Sons Lyra** : `lyra_weapons_setup.py` liste aussi les chemins complets des sons de tir et de tir à vide
  trouvés après la migration, pour les réglages audio.

### Haut du corps et retarget (13/11, après la migration)

- **Premier passage sur le PC** : les assets Lyra sont là, le retarget était bloqué : pas de rig IK UEFN au chemin
  du sample et pas de mesh du mannequin Lyra. Le script construit maintenant son propre retargeter
  (`RTG_GTP_UE5_to_UEFN`) à partir des premiers rigs IK trouvés (cible : `IK_SKM_UEFN_Mannequin` des piétons quand
  celui du sample manque), associe les chaînes par nom (la méthode éprouvée en 5.8 par
  `create_pedestrian_retargeter.py`), ne reprend jamais le retargeter d'un autre fil, prend `SKM_Manny` de Lyra
  comme mesh source (ou tout mesh sur le squelette des animations) et appelle le retarget par lot de 5.8 avec des
  mots-clés (`target_path`).
- **Haut du corps seulement** : le blueprint du joueur (`SandboxCharacter_CMC_ABP`) n'a que `DefaultSlot`. Les
  clips joués dans un slot passent par un profil de mélange créé au chargement à partir du squelette du joueur, en
  mode WeightFactor (`UpperBodyRoot`, `spine_01` et ses enfants pèsent 1, tous les autres os 0 ; un profil BlendMask
  déclenche une assertion dans un slot de montage en 5.8). Mesuré sur le candidat 32 : ce profil ne règle que
  l'entrée et la sortie du mélange ; à plein poids, le clip joue sur tout le corps (avec `UpperBodyRoot` à
  `spine_03` au lieu de `spine_01`, la pose est identique au centimètre près). Un vrai calque du haut du corps exige
  un mélange par couches dans le blueprint d'animation du joueur. Sans l'os, ou si le masque ne peut pas être
  créé, les clips jouent sur tout le corps comme avant (signalé une fois dans le journal).
- **Calque du haut du corps dans le blueprint du joueur (14/11, à lancer sur le PC)** :
  `tools/combat/unreal/player_upper_body_layer.py` (éditeur, Python) appelle `UGTPAnimGraphTools::AddUpperBodyLayer`
  (C++ du module de jeu, éditeur seulement) sur le blueprint d'animation du mesh de `PlayerPawnClass` : à la fin de
  son AnimGraph, la pose finale est mise en cache, puis un Layered blend per bone depuis `spine_01` (rotations
  mélangées dans l'espace du mesh) prend la base dans le cache et le haut du corps dans un nouveau slot `UpperBody`
  alimenté par le même cache. Sans montage dans ce slot, la pose ne change pas. Le nom du slot est enregistré sur le
  squelette ; le script copie d'abord les deux `.uasset` dans `Saved/GTPCombat/backup/` (la première copie est
  gardée : c'est l'original), n'enregistre que si le blueprint compile, et ne fait rien la deuxième fois. Ce sont des
  assets du sample d'Epic, hors Git : la copie du projet de chaque machine doit passer le script. L'arme joue alors
  les clips prévus pour `DefaultSlot` dans `UpperBody` (`UpperBodySlot`) dès que le blueprint fait tourner ce slot
  (poids de son nœud au-dessus de 0), sans le profil de mélange : les jambes et le bassin gardent la locomotion. Le
  journal dit une fois `weapon: full-pose clips play in slot …` et la sonde des mains ajoute le poids du nœud du
  calque. Un montage additif dans un slot non additif n'est jamais joué (le Fire de Lyra reste dans
  `FullBodyAdditivePreAim`).
- **Le clip retargeté est-il bas lui-même ?** `tools/combat/unreal/check_weapon_clip_pelvis.py` (éditeur, lecture
  seule) compare, pour chaque séquence `_UEFN` et sa source Lyra, la hauteur de la racine, du bassin et de la tête
  dans l'espace du composant à l'image 0 et au milieu du clip avec la pose de référence de chaque squelette, et
  liste chaque op de `RTG_GTP_UE5_to_UEFN` avec ses réglages. `lyra_weapons_setup.py` ne règle aucun mode de
  translation du bassin : il ajoute les ops par défaut et aligne les os automatiquement, donc les valeurs par défaut
  de l'op bassin de la 5.8 s'appliquent (valeurs pas encore lues : le rapport les donne).
- **Mesuré sur le PC (candidat 32, 14/11)** : le calque est dans le blueprint (`ok …, status 3`, sauvegardes
  faites), l'arme joue dans `UpperBody` (poids du slot 1,00, poids du nœud 1,00) et, en visée, le bassin du pion
  reste à +3 cm (il était à -62), la tête à 61 cm, le pied gauche à 7 cm du sol ; capture du corps entier : debout,
  droit, les deux mains devant le visage, l'arme vers l'avant. Le contrôle du bassin a trouvé la cause de la
  chute : chaque clip `_UEFN` a son os root monté à 93,6 cm et son bassin replacé dessous (bassin juste dans
  l'espace du composant, 97 à 98 % de la hauteur debout), alors que les sources Lyra ont leur root à 0. L'op Root
  Motion du retargeteur avait `SourceRoot=pelvis` avec `RootHeightSource=CopyHeightFromSource` ; un montage qui
  bloque le root fait tomber un tel corps d'environ 90 cm. `lyra_weapons_setup.py` règle maintenant le
  `SourceRoot` de cette op sur l'os `root` de la source (retargeteur existant compris), retargete à nouveau tous
  les clips par-dessus les anciens quand il a changé quelque chose (`GTP_RETARGET_AGAIN=1` le force), et donne
  `root check …` pour les deux poses de visée (root attendu à 0). Premier essai sur le PC : le `set_settings` du
  contrôleur d'op n'a pas gardé l'os (`pelvis -> pelvis`, clips inchangés). L'os est maintenant réglé dans l'asset
  lui-même par `UGTPAnimGraphTools::SetRetargetSourceRoot` (C++ éditeur seulement, réflexion sur les ops du
  retargeteur, comme le fait le panneau de détails), relu par le contrôleur d'op, et un os inchangé est signalé
  `BLOCKED`.
- **Clips** : actions Lyra en pose complète (`MM_*_Equip`, `_Reload`, `_DryFire`, `_Idle_ADS`) dans
  `DefaultSlot`. Le Fire de Lyra n'existe qu'en additif : il attend un slot additif dans le blueprint du joueur ;
  d'ici là, le recul de la caméra et la flamme portent le tir.
- **Nicolito, le joueur (visuel MetaHuman)** : l'arme va dans la main qu'on voit. Quand le mesh du pion est caché et que le
  corps du visuel y est accroché, l'arme est attachée au `hand_r` du corps, placée à chaque image sur la prise du
  `weapon_r` du pion, décalée de l'écart entre les deux mains (bonne orientation quels que soient les axes des os
  du corps) ; sinon sur le `weapon_r` du pion. Avec `-PlayerVisualBaked`, dégainer remet le corps en retarget à
  l'exécution (il suit le pion, clips d'arme compris) et ranger le ramène aux clips cuits. Le visuel par
  défaut est un MetaHuman (`PlayerVisualClass` dans `DefaultGame.ini`, retarget à l'exécution avec
  `RTG_UEFNped_to_Metahuman_Fixed`, fait par `tools/character/fix_player_retargeter.py` ; Nicolito depuis le
  16/11/2026, `BP_Nicolito_Full` fait par `tools/character/create_nicolito_visual.py` avec la foule de City Sample,
  tête m_004, peau claire, coiffure PulledBack, vêtements de la foule ; `-PlayerVisual=/Game/MetaHumans/Kellan/BP_Kellan.BP_Kellan_C`
  remet Kellan, du Game Animation Sample, qui tenait le rôle jusque-là ;
  `bPlayerVisualBaked=True` au même endroit ou `-PlayerVisualBaked` passe aux clips cuits) ; `-PlayerVisual=`
  (vide) montre le mannequin pour les tests d'armes.
- **Bancs de test** : `-CombatBench=1` tire toutes les 0,45 s debout, visée à l'épaule tenue (pose et caméra de
  visée) ; `-CombatBench=2` marche en cercle lent (demi-vitesse, 15 degrés par seconde) et tire à la hanche : la
  caméra large montre les jambes qui marchent pendant que la recharge joue sur le haut du corps.
- **Munitions dans une arme vide (19/11/2026)** : des cartouches données à une arme vide (`AddAmmo` : un ramassage,
  le réarmement de `-GTARun` après une arrestation) la chargent maintenant, tout de suite si l'arme est sortie, sinon
  quand on la sort. Les portes 46 à 49 affichaient `0 / 36` en rouge : l'étape de marche armée de `-GTARun` donnait
  36 cartouches à la réserve sans recharger, et le chargeur restait vide jusqu'à ce qu'un tir lance le rechargement
  automatique.
- **Pose de visée tenue (correctif de la nuit du 13/11)** : la capture du candidat 27 ne montrait pas de pose de
  visée. Chaque clip joué en montage arrêtait la pose : le montage Fire de Lyra (même groupe de montages) à chaque
  tir, la recharge et le dégainage dans `DefaultSlot`, et rien ne la relançait. Fire joue maintenant sans arrêter
  les autres montages, et tant que la visée dure, la pose revient dès que son slot est libre (vérifié au plus
  toutes les 0,3 s). Le journal du joueur écrit `weapon: aim pose … playing` au départ, puis toutes les 2 s arme
  sortie `weapon: hand probe (aim|hip)` : slot actif, poids du montage, et position des mains par rapport à la tête
  (`hand_r` : hauteur, avancée, côté ; `hand_l` : hauteur) sur le pion et sur le corps visible, puis
  `weapon: frame probe` : hauteur des deux têtes au-dessus du centre de la capsule et place de la caméra (hauteur,
  recul, côté, tangage, champ de vision) : une main levée bien
  devant la tête, c'est une visée ; une main très basse et à l'aplomb du corps, non. Mesuré sur le candidat 28b : la
  pose joue sur le pion (main 12 cm sous la tête, 43 cm devant) mais pas sur le corps MetaHuman (53 cm sous la tête,
  3 cm en arrière) : le retarget à l'exécution ne la transmet pas, cause en cours de recherche :
  `tools/combat/unreal/player_visual_retarget.py` vide les retargeters utilisés (ops, correspondance des chaînes,
  réglages des bras, buts IK du rig MetaHuman) sans les modifier, et construit notre `RTG_GTP_UEFN_to_MetaHuman` à
  essayer avec `-PlayerVisualRetargeter=`.
- **Le corps MetaHuman reste dans sa pose de référence (candidat 30, 14/11)** : ses deux mains sont 53 cm sous la
  tête, la droite à 55 cm sur le côté, en marche comme en visée : la pose A du MetaHuman. Avec notre retargeter à
  une seule série d'ops, les mesures sont identiques au centimètre près à celles du retargeter des piétons (dont les
  ops sont empilées trois fois par des passages répétés de son script) : ce n'est donc pas le retargeter que le
  corps évalue. Le mode de jeu réinitialise maintenant le blueprint du corps une fois, puis pointe ses nœuds de
  retarget, les variables liées à leurs broches et toute variable retargeter de l'acteur du visuel sur le mesh du
  pion et le retargeter, sans réinitialisation ensuite (l'initialisation propre du blueprint pouvait remettre les
  valeurs du sample). Son journal dit combien de réglages l'initialisation a défaits, et toutes les 2 s
  `body retarget probe` écrit ce que tient le blueprint et remet ce que son graphe aurait changé. Résultat sur le
  candidat 31 : le corps suit enfin (en visée, sa main droite est 12 cm sous la tête et 43 cm devant, comme sur le
  pion), sans avertissement de rig IK. Le blueprint a quand même remis deux fois en 349 s le
  `RTG_UEFN_to_Metahuman_nrw` d'Epic (sans rig source) : le retarget est maintenant vérifié quatre fois par seconde,
  sans rien écrire sauf s'il avait changé (`body retarget: N setting(s) put back`).
- **La visée baisse la tête (candidat 31)** : la tête passe de 62 cm au-dessus du centre de la capsule à -4 en
  visée ; la caméra de visée, cadrée pour une tête debout, n'en montre que l'arrière en bas de l'image, alors que la
  pose du pistolet à deux mains est juste. `weapon: frame probe` donne maintenant la hauteur du bassin et
  l'inclinaison du dos (avant, droite), pour distinguer un dos penché d'un accroupi avant de toucher à la caméra ou
  au masque du haut du corps. Candidat 32 : le bassin du pion passe de 3 à -62 cm, le dos presque droit (7 degrés) :
  la pose de visée au pistolet de Lyra, jouée sur tout le corps, abaisse les hanches de 65 cm. La caméra de visée
  suit maintenant la hauteur de la tête (`bAimFollowsHead`, au plus 90 cm vers le bas et 30 cm vers le haut) : la
  tête et l'arme restent dans l'image quelle que soit la pose ; la sonde de cadrage ajoute la hauteur du pied gauche
  au-dessus du sol, et `-NoAimFraming` garde le cadrage large en visée, pour voir tout le corps et distinguer un
  accroupi d'une pose enfoncée dans le sol.
- **Qui est mis en joue (correctif de la nuit du 13/11)** : le joueur à pied signale la menace depuis ses yeux vers
  ce que couvre le réticule (la ligne de la vue jusqu'au premier obstacle), comme il tire depuis la vue, et non plus
  depuis la bouche du canon. Celle-ci est dans la main du corps visible : main basse à la hanche, un piéton à 2 m
  sortait du cône de 12 degrés et personne ne réagissait (étape braquage de `-GTARun` en échec à 226 cm, réussie à
  498 cm). Le tir en voiture garde la bouche du canon. L'étape braquage de `-GTARun` place la vue sur le point que
  teste la peur du piéton, comme un joueur met le réticule sur quelqu'un.
- **Le réticule sur une personne (14/11)** : `-GTARun` sur le candidat 32 visait un piéton à 126 cm et tous les
  piétons étaient à 17,7 degrés ou plus de la visée. Les piétons n'ont pas de collision pour les traces : la ligne de
  la vue traversait la personne sous le réticule et touchait ce qui se trouvait derrière ; vu des yeux, avec la
  caméra par-dessus l'épaule à 52 cm à droite, ce point est à côté de la personne (17 à 24 degrés à 1,3 m). Le
  réticule cherche maintenant la personne qu'il couvre (`FindReticleTarget` : le corps vivant le plus proche dont
  l'axe, la capsule d'un personnage ou un piéton des pieds jusqu'à `BodyHeightCm`, passe à moins de
  `ReticleBodyRadiusCm` de la ligne de la vue, avant le premier obstacle) et la visée va des yeux au milieu de ce
  corps. Le journal dit `weapon: reticle on …` quand cette personne change. `FindAimTarget` (menace armée pour la
  police, aide à la visée) mesure son cône jusqu'au point de l'axe du corps le plus proche de la ligne de visée, et
  non plus jusqu'à la poitrine : de près, la poitrine est loin en degrés d'une arme tenue sur la personne. Le côté
  Piétons a élargi son cône de près la même nuit ; les deux tiennent ensemble.

## Le joueur mort tombe (24/12/2026)

Images de l'essai des activités : « Vous êtes mort », et le héros debout à côté de sa voiture, la vie à zéro. Le corps était jeté à terre par ce qui le frappe (une balle, une voiture, une chute dure) ; une mort par la santé seule (le coup de poing d'un conducteur ou d'un passant, une petite chute, le coup mortel des essais) le laissait debout pendant les 6 s avant le retour. `UGTPCombatSubsystem::DropDeadPlayer` le fait maintenant tomber à l'image suivante quand rien d'autre ne l'a fait, quel que soit le nombre de corps déjà en train de tomber. Et un personnage mort dont la physique s'arrête garde sa pose : l'animation le reprenait, et il se relevait. Dans le journal : `combat: the dead player falls where he stood` (ou `falls with what killed him`). `-MissionTest` le mesure : `death FAILED: dead on his feet` si son bassin est à plus de 75 cm de la rue deux secondes après.

L'écran le dit depuis le 24/12 : « Vous êtes mort » de 1,8 s après la chute jusqu'au retour, puis pendant 5 s « Vous
repartez de : <rue> » (la rue nommée la plus proche sur la carte, à moins de 60 m ; le point de départ sinon). Une
activité perdue par cette mort garde sa propre carte, seule. Pas joué à l'écriture.

## Les coups de poing se voient (24/12/2026)

Trois séquences sur le squelette du joueur, jouées dans la couche du haut du corps, dans l'ordre de l'enchaînement. Leurs chemins, l'instant où le poing arrive (`HitSeconds`), leur vitesse et le temps entre le clic et le coup sont dans `[/Script/GranTheftPraline.GTPCombatMeleeComponent]` de `DefaultGame.ini` ; le clip démarre de sorte que le poing arrive quand le coup porte. Un conducteur qui se défend fait le même geste. Un clip absent n'empêche jamais le coup. L'aide ne parle de frapper que si un clip est là et de se protéger que si la pose est là. La garde (clic droit) est un instant d'un clip, tenu (`GuardClip`, `GuardSeconds` : les poings levés à la fin du premier coup) ; un coup prend la main sur les bras, la garde revient après. Journal : « melee: guard up ». Pas joué à l'écriture. Journal : « melee: 3 of 3 punches loaded », « melee: punch N played », « melee: punch N seen » (l'écart entre le poing et le coup).

## Le canon pointe là où il regarde (24/12/2026)

La carabine était tenue en travers de la vue, canon vers la gauche ; le pistolet était juste. Les deux maillages sont faits pareil (poignée à l'origine, canon le long de +Y) : la cause est la main. Sur le squelette du joueur, l'os de l'arme (`weapon_r`) a au repos le canon en travers des doigts (90 degrés, mesurés sur `SKM_UEFN_Mannequin`) ; les clips du pistolet bougent cet os, ceux du fusil le laissent au repos. La carabine reçoit maintenant son quart de tour de `GunTurns` dans `[/Script/GranTheftPraline.GTPWeaponComponent]` de `DefaultGame.ini`, avec un décalage par arme dans `GunShifts` (le pistolet, puis la carabine). En ligne de commande : `-PistolTurn=P,Y,R -CarbineTurn=P,Y,R -PistolShift=X,Y,Z -CarbineShift=X,Y,Z`. Pendant que le joueur vise à pied, et pendant la demi-seconde après un tir de carabine à la hanche, le canon est amené sur la vue elle-même, haut et bas compris ; le quart de tour ne se voit alors qu'arme baissée. `-GunStraight=0` la laisse comme les clips et le quart de tour la tiennent. Journal, toutes les 2 s en visée : « weapon: barrel N degrees off the view », avec la distance du poignet gauche à la ligne de l'arme. Pas vu en jeu à l'écriture.

## Les balles touchent les gens (24/12/2026)

Aucune balle n'avait jamais touché quelqu'un debout : 1 907 tirs d'agents dans les journaux gardés, dont 1 190 à moins de 5 m, et pas une seule touche sur le joueur ; l'arme du joueur ne faisait pas mieux. La trace d'une balle emprunte le canal de la caméra et de la vue, la capsule d'un personnage l'ignore, et un passant n'a aucune collision. Ce canal reste tel quel, pour la caméra, le réticule et la vue des agents. La balle cherche maintenant les gens elle-même, d'après leur forme (`GTPBulletBody.h` : jambes, tronc, tête sur l'axe du corps ; `UGTPCombatSubsystem::FindBulletBody`), entre le canon et la première chose que la trace rencontre : un couvert l'arrête.

- Les balles du joueur touchent les agents, le personnel et les passants, à la jambe, au tronc ou à la tête. Un passant abattu tombe comme sous une voiture (`AGTPPedestrian::StartRagdoll` : la foule connaît cette chute), et son corps revient à la réserve soigné et propre (`ForgetBody`). Les silhouettes lointaines de la foule n'ont pas de corps : rien ne les touche.
- Les balles des agents ne touchent que le joueur. Dans sa voiture, la tôle les arrête ; celle qui continue à travers son corps lui laisse un tiers de ses dégâts, et ne prend jamais ses 10 derniers points.
- **Dosage** : le joueur prend 30 % d'une balle (45 avant) ; les agents tirent moins juste sur quelqu'un qui court (deux fois) et de près (`GTPPoliceTactics::TargetSpread`), à 0,7 s d'intervalle au moins, 0,8 s au plus tôt après leur sortie. Aucun tir à une étoile. Calculé par `tools/combat/bullet_body_test.cpp`, pas joué : immobile à découvert à 15 m de deux agents, 36 s dans le pire combat sur vingt ; s'ils accourent à 2 m, 16 s ; quatre étoiles et trois agents, 8 s ; cinq étoiles, 5 s. En courant, environ deux fois plus.
- **À l'écran** : du sang, un arc rouge au milieu de l'image du côté d'où vient le tir, l'anneau de vie, au volant aussi.
- **Journal**, toutes les 10 s de tir : `police: 14 shots at the player, 5 on him (0 through his car), 29 damage, health 71 %`. `-PoliceBullets=0` : les balles des agents le traversent, comme avant. `-BulletsHitPeople=0` : celles de tout le monde.

## Les poings touchent les gens (25/12/2026)

Aucun coup de poing n'avait jamais touché un passant : 292 coups dans les journaux d'une soirée d'essais, tous dans le vide. La recherche demandait les corps à la collision, et un passant n'en a pas (il n'en avait pas non plus pour les balles, plus haut). `FindStrikeTarget` regarde maintenant aussi les passants d'après leur place : 140 cm de milieu à milieu, 55 degrés de chaque côté de la direction du héros, des pieds à moins de 90 cm des siens en hauteur, rien de solide de la ville entre les deux poitrines ; le plus proche prend le coup. Ceux qui sont cachés, tombés ou morts sont laissés de côté. La foule savait déjà quoi faire d'un coup (`OnBlow`) : personne ne le lui avait jamais dit.

- Une mise à terre par derrière n'a pas de clip à elle : la personne tombait avant que quiconque ait bougé. Le coup lourd est joué et la chute vient quand le poing arrive.
- La poussée d'un coup est horizontale ; elle visait le sol pour un passant.
- **Journal**, une ligne par coup : « melee: X hits Y from 96 cm, 12 degrees off: light blow, 8 damage, health left 92 », ou « melee: blow of X meets nobody; nearest passer-by 210 cm away, 80 degrees off ».
- `-FistsHitPeople=0` : les personnages seulement, comme avant. Ni compilé ni joué à l'écriture.

## Un coup donné en courant (25/12/2026)

Filmé : en courant, un seul coup enlevait 99 points sur 100 et couchait la personne, deux fois sur trois. C'était la mise à terre par derrière : un passant marche, le dos à celui qui arrive en courant, et n'a rien remarqué. Maintenant, qui arrive à plus de 300 cm/s ne surprend personne (`GTPMelee::CanTakedown`) : s'approcher par derrière en marchant assomme toujours, arriver en courant donne un coup avec son poids derrière, jusqu'à 9 points de plus à 450 cm/s (`DamageAtSpeed`) : 17 au lieu de 8, assez pour faire chanceler et plier comme un coup lourd, pas pour coucher. Le troisième d'une suite couche comme avant. Aucune voiture n'était en cause : le journal écrivait « car at 17 km/h » pour la poussée du coup lui-même ; il dit maintenant « no car, pushed at ». `-RunningBlows=0` : comme avant. Ni compilé ni vu en jeu à l'écriture.

## Le coup va vers quelqu'un (25/12/2026)

Lu dans les journaux de quatre films, presque tout en course : 219 coups dans le vide, 5 qui touchent. Pour 189 des coups manqués, personne n'était à moins de 2,5 m ; pour les 30 autres, la personne était un pas trop loin, sur le côté ou déjà derrière : à 500 cm/s, il parcourt un mètre entre le clic et le coup. Du clic au coup, le joueur se tourne maintenant vers la personne la plus proche que son pas peut atteindre, et fait ce pas (`GTPMelee::FAid`, `ChooseAid`, `StepAid`) : jusqu'à 100 degrés de la direction où il regarde (150 pour celle qu'il vient de frapper), à 205 cm s'il est arrêté, 245 en course, devant plutôt que sur le côté, rien de solide entre les deux. Il s'arrête à 80 cm de la personne. Le coup est jugé comme avant, donc qui s'écarte est manqué ; et ce pas n'ajoute aucun poids au coup. Seulement le joueur, à pied, au sol. Dans le modèle (des gens tout autour, marchant dans tous les sens, à portée du pas) : 94 à 96 coups sur 100 touchent, au lieu de 31 à l'arrêt, 28 en marchant, 14 en course.

- **Journal** : « melee: blow aided to X, 182 cm away, 40 degrees off, at 500 cm/s », puis la ligne du coup.
- `-FistsAid=0` : comme avant. Ni compilé ni joué à l'écriture.

## Un coup garde ses distances avec les murs (25/12/2026)

Filmé : le long d'une devanture, le bras du joueur la traversait à chaque coup. La main va 76 cm devant lui, et sa capsule le laisse à 35 cm d'un mur. Du clic jusqu'au retour du bras, il cherche maintenant un mur dans cinq directions, devant et des deux côtés (`GTPMelee::FWallRoom`, `StepOffWalls`), et il en est écarté, par le composant de déplacement, de la longueur de son bras : 90 cm devant, 58 sur les côtés, à 420 cm/s au plus. Rien ne change le long du mur : il continue sa course. Seulement le joueur, à pied, au sol. Dans le modèle (toutes les orientations, de 35 à 120 cm du mur, arrêté, en marchant, en courant le long du mur ou droit dessus, de 30 à 144 images par seconde), le bras entre de 2 cm au plus, au lieu de 52.

- **Journal** : « melee: a wall was 40 cm too near for the blow, he was taken off it ».
- `-FistsWallRoom=0` : comme avant. Ni compilé ni joué à l'écriture.

## Les poings essayés tout seuls (25/12/2026)

`-Pedestrians=mass -PunchTest` essaie les poings du héros sur les passants sans personne au clavier (`GTPPunchTest.h`), 12 s après le début (`-PunchTestAfter=<secondes>`), vus de profil. Chaque cas fabrique sa scène : l'endroit de trottoir le plus proche, à 55 m au plus, avec de la place pour deux et pour la caméra sur un sol plat ; quelqu'un de proche y est amené, quoi qu'il fasse, le héros est mis à 90 cm, et les autres à moins de 3,5 m sont mis ailleurs hors de vue. Cette personne reste debout, tournée d'un côté, jusqu'à ce que les coups soient donnés (la première version attendait quelqu'un de seul sur un trottoir et n'a trouvé personne en 90 s : la rue de la République est piétonne, et elle les écartait) :

1. face à face, une suite de trois coups : elle tombe au troisième, pas avant ;
2. par derrière, un coup : elle tombe ;
3. quelqu'un à qui l'on donne une nature hardie (`GTPNature::OwnWith`), un coup léger : son poing touche le héros dans les 14 s.

La personne du premier cas est tenue en place pendant les trois coups : dans le jeu, une timide court dès le premier. Celle du troisième est laissée libre dès qu'elle est frappée. Pendant ce temps le clavier et la souris ne font rien, l'arrestation est coupée et le niveau remis à zéro. Journal : « PunchTest case N (quoi): ok: ... » ou « FAILED: ... » avec les coups, leurs dégâts, la distance et ce que la personne fait, puis « PunchTest: PASS (3 of 3) » ou « FAIL ». `-PunchTestQuit` quitte le jeu ensuite. Avec `-FistsHitPeople=0` les trois doivent échouer, avec `-CrowdHitBack=0` le troisième. Ni compilé ni lancé à l'écriture.

## Frapper en courant (25/12/2026)

Films du 25 décembre : en course, le héros plongeait sur sa gauche, tête vers le sol, entre deux coups. C'est l'élan du deuxième coup, fait pour un homme à l'arrêt qui descend sur ses jambes. D'un coup, seuls le dos et les bras sont joués, sur des jambes qui continuent de courir.

- En course, chaque vertèbre, le cou et la tête restent à 15 degrés au plus de la verticale (`PunchLeanMostDeg`) et gardent la rotation que le coup leur donne. Les bras suivent la poitrine, sauf les 20 premiers degrés : au contrôle, le poing arrive à moins de 5 cm de l'endroit d'avant (`GTPPunchPose.h`, `tools/combat/punch_pose_test.cpp`). Les jambes ne sont pas touchées, la vitesse non plus.
- Rien ne change sous 120 cm/s, tout compte à partir de 280. La garde tenue en courant reste droite aussi. Le joueur seulement.
- **Journal**, après chaque coup ou enchaînement en course : « melee: arms of a punch on the run, 500 cm/s: back 70 degrees off upright at most in the clip, 15 shown ».
- `-PunchUpright=0` : les clips tels quels, comme avant ; la ligne ci-dessus est quand même écrite. Ni compilé ni joué à l'écriture.
