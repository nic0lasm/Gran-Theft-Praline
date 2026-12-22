# Mentions des tiers

*Version anglaise : [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).*

Gran Theft Praline est un projet de fan non commercial, publié sous
[licence MIT](LICENSE) (code et documentation). Tout ce qui suit garde sa
propre licence. Le même texte s'affiche sur l'écran de crédits du jeu.
L'origine exacte de chaque asset est dans [assets/SOURCES.md](assets/SOURCES.md).

## Données géographiques

| Donnée | Source | Licence | Mention |
| ---- | ---- | ---- | ---- |
| BD TOPO (bâtiments, routes), LiDAR HD, RGE ALTI | IGN, via data.geopf.fr | Licence Ouverte Etalab 2.0 | Contient des données de l'IGN |
| Arbres d'alignement, bordures, mobilier, toits 3D, photomaillage 2023, données administratives | Métropole de Lyon (data.grandlyon.com) | Licence Ouverte / Etalab | Contient des données de la Métropole de Lyon |
| Commerces, bancs, fontaines, identifiants de marques | OpenStreetMap | ODbL 1.0 | © les contributeurs d'OpenStreetMap (https://www.openstreetmap.org/copyright) |
| Noms et couleurs de marques | Wikidata | CC0 | — |
| Photos de rue prises à pied autour du Grand Hôtel-Dieu, dans Ainay et dans les rues piétonnes de la Presqu'île (rue de la République, rue Victor-Hugo, rue Mercière…), peintes sur les façades et les rez-de-chaussée de ces îlots | Contributeurs Panoramax olimago (2023) et nuxper_np (2025), via api.panoramax.xyz | CC BY-SA 4.0 | Photos : olimago, nuxper_np (Panoramax), CC BY-SA 4.0 |
| Photos de rue prises à pied dans les ruelles du Vieux Lyon (rue Saint-Jean, rue du Bœuf, rue Juiverie, rue Saint-Georges…), peintes sur les façades des îlots vieux des versions de photos lyon-8 et lyon-9 | Contributeur Panoramax benoitdd (2025), via api.panoramax.xyz | CC BY-SA 4.0 | Photos : benoitdd (Panoramax), CC BY-SA 4.0 |
| Photos de rue 360° (voitures et à pied) peintes sur les autres façades | Métropole de Lyon, IGN et contributeurs Panoramax (séries sous Licence Ouverte) | Licence Ouverte Etalab 2.0 | Contient des données de la Métropole de Lyon et de l'IGN |

Les textures des îlots photographiés ilot-112, 132, 169, 171, 178, 182, 185 et 189
(`assets/geo/processed/photos/presquile-6/`) sont des adaptations des photos sous CC BY-SA 4.0
ci-dessus et sont partagées sous la même licence (https://creativecommons.org/licenses/by-sa/4.0/deed.fr).
Il en va de même des textures peintes d'après ces photographes dans toutes les versions suivantes
des photos (Vieux Lyon depuis lyon-8, rues piétonnes depuis lyon-33) ; les îlots sont listés
version par version dans `assets/SOURCES.md`.

Les tables dérivées (bâtiments, voies, commerces) sont produites à partir de
ces sources par `tools/city` et `tools/geo-pipeline`. Au sens de l'ODbL, la
base dérivée s'obtient en lançant ces outils (aucune clé nécessaire) ; le jeu
empaqueté ne contient que la géométrie générée.

La version web, elle, contient dans ce dépôt des tables adaptées
d'OpenStreetMap (`web/src/world/osmShops.json`, `osmBellecour.json`,
`osmBellecourPlace.json`, `osmSliceStreet.json`). Elles sont sous ODbL 1.0, pas
sous licence MIT.

## Moteur, animation et art

| Élément | Source | Licence |
| ---- | ---- | ---- |
| Unreal Engine 5.8 | Epic Games | EULA d'Unreal Engine (hors licence MIT) |
| Game Animation Sample (animation du personnage) | Epic Games | EULA d'Unreal Engine |
| Quixel Megascans (surfaces, végétation, accessoires) | Fab (Epic Games) | Licence standard Fab, assets gratuits uniquement ; les scans ne sont pas redistribuables hors du jeu |
| Poly Haven, ambientCG (textures, HDRI) | polyhaven.com, ambientcg.com | CC0 |
| Photos de la ville réelle (README seulement, pas dans le jeu) | Corentin Eustacchi, Wikimedia Commons | CC BY-SA 4.0 |

Chaque ligne utilisée par le build est détaillée dans `assets/SOURCES.md` ;
une ligne y est ajoutée **avant** qu'un asset entre dans le projet.

## Attributions obligatoires (CC BY 4.0)

Intérieur de référence du fast-food. Sous licence CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), sans modification hormis le niveau de détail et la taille des textures :

- "Air Duct Kit" by Gerulf Doesinger (https://www.fab.com/listings/bdd899c9-04ea-428f-847b-d1012854803c), CC BY 4.0
- "Cash register" by Wnoz (https://www.fab.com/listings/6ac6b752-88c5-42e9-88ce-2c0ee9e839e9), CC BY 4.0
- "Compostable Burger Box RAWscan" by Spogna (https://www.fab.com/listings/9d5f4c5a-1877-498b-a4d6-8491f41d94f5), CC BY 4.0
- "Double Metal Shelving" by Jimbogies (https://www.fab.com/listings/0ae68265-4aa1-4538-9213-051e260448da), CC BY 4.0
- "Fridge" by Gerardo Justel (https://www.fab.com/listings/52e9035e-2a20-45ce-8479-6b269fd91aaf), CC BY 4.0
- "Gourmet Cheeseburger and Crispy Fries" by Zarrar Abbas (https://www.fab.com/listings/b8b57837-b085-41b0-a7cd-e1c9b61514ce), CC BY 4.0
- "Heavy Duty Fridge" by Gerardo Justel (https://www.fab.com/listings/d8d2bbd8-56e1-4644-b9ea-aa4dce9737c0), CC BY 4.0
- "Lockers" by Normal Map Enjoyer (https://www.fab.com/listings/a4bb96b2-ff10-4d27-860c-71a1c60f377b), CC BY 4.0
- "Menu Board for Restaurant" by ZendeScan (https://www.fab.com/listings/7b098fbb-22e6-48bb-8945-06a8a7ae459c), CC BY 4.0
- "Metal Food Tray" by Kami Rapacz (https://www.fab.com/listings/fbebe61b-eb0a-4d69-8f5c-6f3394928f69), CC BY 4.0
- "Office Binder" by AshenCat (https://www.fab.com/listings/e6d48397-4207-4d7e-94e5-7acbfd9e1877), CC BY 4.0
- "Office Pack Vol.1" by MobWModels (https://www.fab.com/listings/ce136033-3265-46d3-ac4d-fdbd5c9d0462), CC BY 4.0
- "Paper Bag Scan MEDPOLY" by sixonetwo (https://www.fab.com/listings/5c16c3a9-3f06-454e-9009-1cd788824f2b), CC BY 4.0
- "Realistic Fire Extinguisher" by RED2000 (https://www.fab.com/listings/eb018466-9bb6-46d9-9e43-04f5c9d10b2c), CC BY 4.0
- "Set of 3 Self-Service Kiosks" by ahmed kanana (https://www.fab.com/listings/6f0ebc82-dbda-4c39-a244-c36dedb7f71c), CC BY 4.0

La liste complète est dans `assets/SOURCES.md`.

### Jeu web : bibliothèques de code et personnages

| Élément | Source | Licence |
| ---- | ---- | ---- |
| three.js | https://github.com/mrdoob/three.js, © three.js authors | MIT |
| Jolt Physics, compilé en WebAssembly (JoltPhysics.js) | https://github.com/jrouwe/JoltPhysics.js, © Jorrit Rouwe | MIT |
| meshoptimizer | https://github.com/zeux/meshoptimizer, © Arseny Kapoulkine | MIT |
| Transcodeur Basis Universal (`web/public/basis/`), tiré du paquet three.js | https://github.com/BinomialLLC/basis_universal, © Binomial LLC | Apache 2.0 ; `basis_transcoder.js` est modifié ici : ses fonctions de liaison sont bâties sans `new Function()` |
| Personnages et capture de mouvement (`assets/avatars/`, `assets/motions/`) | Microsoft Rocketbox, https://github.com/microsoft/Microsoft-Rocketbox, © Microsoft Corporation ; convertis et compressés | MIT (`LICENSE.md` dans les deux dossiers) |

### Son du jeu web (assets/audio)

Musique de Kevin MacLeod (incompetech.com), sous licence CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), seulement réencodée et égalisée en volume : "Apero Hour", "Basic Implosion", "Brain Dance", "Canon in D for Two Harps", "Chillin Hard", "Dance of the Sugar Plum Fairy", "Deadly Roulette", "Deuces", "Disco Medusae", "Disco con Tutti", "Divertimento K131", "Duet Musette", "Feelin Good", "Funkorama", "Funky Chunk", "George Street Shuffle", "Gymnopedie No. 1", "Gymnopedie No. 3", "Hot Pursuit", "I Can Feel it Coming", "Jet Fueled Vixen", "Laser Groove", "Late Night Radio", "Lewis and Dekalb", "Miami Nights - Extended Theme", "Modern Jazz Samba", "Mystery Sax", "Night in Venice", "Nouvelle Noel", "Outfoxing the Fox", "Overcast", "Parisian", "Prelude in C (BWV 846)", "Pyro Flow", "Realizer", "Sancho Panza gets a Latte", "Slow Jam", "Spy Glass", "Suave Standpipe", "Tango de Manzana", "Valse Gymnopedie", "Vicious", "Voltaic".

- « riviere-river.ogg » par Glaneur de sons (https://freesound.org/people/Glaneur%20de%20sons/sounds/24511/), CC BY 4.0, découpé et bouclé (ambiance de rivière)
- « Vespa Driveby Tunnel » par qubodup (https://freesound.org/people/qubodup/sounds/861358/), CC BY 4.0, découpé (passage de scooter)

Tous les autres sons enregistrés du jeu web viennent de Freesound sous CC0 1.0 ; la liste fichier par fichier (auteur, titre, lien) est `assets/audio/credits.json`.

## Son et polices

| Élément | Source | Licence |
| ---- | ---- | ---- |
| Effets, ambiances, voix de passants, radio | Générés par `tools/audio` (aucun enregistrement, aucune voix réelle) | MIT (original) |
| Enregistrement d'ambiance de rue (`SW_Amb_Street_Day`), s'il est gardé | Voir `assets/SOURCES.md` | Comme indiqué là |
| Musique, effets et ambiances du jeu web (`assets/audio`) | Musique de Kevin MacLeod et enregistrements Freesound, voir les attributions ci-dessus et `assets/audio/credits.json` | CC BY 4.0 (crédités ci-dessus) et CC0 1.0 |
| Polices | Polices par défaut du moteur (Roboto) | Apache 2.0 |
| Polices de l'interface de la version web (`web/src/ui/fonts/`) | Barlow Condensed (The Barlow Project Authors) et Inter (The Inter Project Authors), sous-ensembles latins en WOFF2 via Google Fonts | SIL Open Font License 1.1 (`web/src/ui/fonts/OFL.txt`) |

## Marques, personnes et autres jeux

- Les enseignes montrent le nom réel des commerces en lettrage. Les
  logos (œuvres de marque) ne sont **pas** distribués dans ce dépôt et ne
  figurent dans une build partagée en privé que si le propriétaire du projet
  l'a décidé ; voir [docs/qa/brands-rule.fr.md](docs/qa/brands-rule.fr.md).
  Exception : la version web (`web/src/world/brands.js`) dessine des logos
  simplifiés de six commerces de la place Bellecour, par décision du
  propriétaire du 30 novembre 2026. Toutes les marques appartiennent à leurs
  propriétaires ; le projet n'est ni affilié ni approuvé par aucune d'elles.
- Aucune personne réelle n'est représentée. Aucun asset ne vient d'un autre
  jeu, aucun fichier de jeu n'est utilisé.

## Signaler un crédit manquant

Ouvrir une issue sur le dépôt du projet. Un crédit manquant est un défaut,
corrigé avant la build de test suivante.
