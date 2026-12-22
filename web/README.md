# Gran Theft Praline — version web (three.js)

*English summary below.*

> **Version gelée depuis le 22 décembre 2026.** Le travail continue sur le jeu
> Unreal ([feuille de route](../production/roadmap.fr.md)). Seules les
> corrections de plantage et de joueur bloqué sont encore reçues ici.

Une version jouable dans le navigateur, faite avec
[three.js](https://threejs.org). Elle part de la tranche de la rue de la
République du jeu Unreal (bâtiments et voies IGN BD TOPO) et couvre
aujourd'hui une grande partie du centre de Lyon : la Presqu'île, le Vieux
Lyon, Fourvière, les pentes de la Croix-Rousse et une partie de la rive
gauche. La ville vient de données ouvertes (IGN, Métropole de Lyon,
OpenStreetMap) et de photos de rue, les personnages de la bibliothèque
Microsoft Rocketbox, la musique de Kevin MacLeod ; le reste est généré par le
code. Chaque source et sa licence : [mentions des tiers](../THIRD_PARTY_NOTICES.fr.md).
Les commerces portent leur vraie enseigne, logo simplifié compris pour
certains, par décision du propriétaire du projet (voir
[la règle des marques](../docs/qa/brands-rule.fr.md)).

## Lancer le jeu

Il faut [Git LFS](https://git-lfs.com/), Node.js 20 ou plus récent, et Chrome
ou Edge avec une carte graphique.

```bash
git lfs pull       # environ 200 Mo, sans les façades photographiées
cd web
npm install
npm run dev        # http://localhost:5173
npm run build      # version statique dans web/dist/
```

Façades photographiées, facultatives (2,7 Go) : `sh tools/facades/fetch.sh`
depuis la racine du dépôt. Sans elles, le jeu dessine ses propres façades.

## Ce qu'on peut faire

- **À pied** : marcher, sprinter (endurance), sauter, viser, frapper, tirer.
- **Voitures** : voler une voiture garée, sortir un conducteur (F), conduite
  arcade (frein à main, dérapages), dégâts, fumée, incendie, explosion.
  Citadine, berline, sportive, utilitaire, taxi, scooter, police, fourgon blindé.
- **Ville vivante** : circulation qui roule à droite et choisit ses
  carrefours, piétons qui fuient, lèvent les mains quand on les braque, et
  appellent la police quand ils voient un crime.
- **Police** : 1 à 5 étoiles, témoins, voitures de patrouille qui calculent
  leur itinéraire (A*), policiers à pied qui arrêtent puis tirent,
  hélicoptère à 4 étoiles, arrestation et hôpital.
- **Traboules** : des portes « Traboule » traversent les immeubles (E) et
  font perdre votre trace à la police.
- **Histoire** : 10 missions. Sorti de prison, Nicolito vole des pralines
  Pralus (la vraie boutique du 32 rue de Brest) et les revend par Lulu, un
  vieux receleur, puis prend le marché noir lyonnais au « Baron » (vol,
  braquage, tournée de revente chronométrée, poursuite, casse du fourgon,
  guerre des gangs). Les boîtes volées se revendent au Comptoir du Palais,
  à un prix qui change chaque jour et monte avant Noël.
- **Boutiques** : armurerie, boulangerie (soins), planque (sauvegarde),
  Peinture Express (efface la recherche), garage (revente de voitures).
- **Place Bellecour** (point de départ) : statue équestre de Louis XIV et
  son piédestal, pavillon de l'Office du Tourisme, colonne du Petit Prince,
  grande roue de 55 m et ses 28 cabines fermées, montée du 28 novembre au
  7 mars, ouverte de 11 h à 22 h (23 h le vendredi et le samedi, 1 h pendant
  la Fête des Lumières), tour à 9 €, vue à la souris, du 5 au 8 décembre la
  Fête des Lumières (les prismes lumineux de Twist & Shine à déplacer, le
  système solaire gonflable de Mission Lumignons et ses milliers de
  lumignons, un Lumignon du Cœur à allumer pour 2 €, la foule des soirs de
  fête, La Pause Bellecour et ses stands, le point info, et le périmètre de
  sécurité de la Presqu'île : plots anti-bélier, barrières et fouille des
  sacs à chaque entrée, plus de voitures ni de bus le soir), tilleuls, platanes,
  candélabres, bancs, rues Victor-Hugo, de la Barre, de la Charité et
  Émile-Zola, et en fond la colline de Fourvière avec la basilique, la tour
  métallique, la cathédrale Saint-Jean, le Vieux Lyon et les ponts.
- **Métro** : stations Bellecour, Cordeliers et Hôtel de Ville – Louis
  Pradel (ticket 2 €, fait perdre la police).
- **Intérieurs** (E devant la porte) :
  - *McDonald's* : bornes de commande, comptoir, boisson, manger en salle,
    braquage des caisses (viser la caissière), cuisine en uniforme
    (cuisson du steak et sauce en mini-jeu de timing, frites, service payé),
    toilettes à code, lavabos et sèche-mains.
  - *Starbucks* : commande avec prénom mal écrit, pourboire, Wi-Fi, fauteuil,
    toilettes à code.
  - *Fnac* : livres, consoles de démo, écoute de disques, achat ou vol
    (portiques et vigile), guide de Lyon qui révèle des pralines.
  - *H&M* : portants, cabine d'essayage qui change votre tenue (et fait
    perdre une étoile), miroir, vol à l'étalage.
  - *Monoprix* : panier, caisse automatique (on peut « oublier » de scanner),
    caisse, vigile.
  - *Office du Tourisme* : plan gratuit, Lyon City Card (grande roue et
    métro gratuits), renseignements.
  - Partout : clients et employés qui réagissent, alarme, vigiles, police qui
    entre quand on est recherché.
- **Graphismes** : ombres douces, éclairage par le ciel (IBL), bloom et
  étalonnage, nuages, eau animée, façades avec relief ; réglage
  « Qualité graphique » dans le menu pause (haute / basse).
- **Extras** : 20 sachets cachés du casse de 2009, cycle jour/nuit à la latitude de Lyon,
  minicarte avec GPS, carte complète (M), manette, sauvegarde locale.

## Commandes

Le menu pause les donne toutes, par situation, avec les lettres de votre
clavier. L'essentiel :

| Touche (AZERTY) | Action |
| ---- | ---- |
| Z Q S D | Marcher, conduire |
| Souris | Regarder |
| Maj | Courir |
| Espace | Sauter ; en voiture : frein à main |
| F | Monter dans un véhicule, en descendre |
| E | Agir : entrer, parler, ramasser |
| Clic droit, clic gauche | Viser, tirer ou frapper |
| Tab (maintenu) | Roue des armes |
| R | Recharger |
| M, T | Carte, téléphone |
| Échap | Pause |

En bas à droite de l'écran, le jeu affiche la touche utile là où vous êtes.

## Organisation du code

| Dossier | Contenu |
| ---- | ---- |
| `src/world/` | Chargement du .glb IGN, grille de collision 1 m, extension procédurale, façades et sol peints au canvas, ciel et soleil, place Bellecour (`bellecour.js`) avec ses vrais arbres (essence, hauteur, couronne), pelouses, statue équestre de Louis XIV (Lemot, 1825) sculptée d'un seul tenant, cheval et cavalier en bronze ciré de 5,40 m de long, sur son piédestal en marbre de Carrare à moulures et cadres, le nom doré, sans les bronzes du Rhône et de la Saône partis au musée des Beaux-Arts en 2021 tournée vers Fourvière (`louisXIV.js`, `sculpt.js`), monument à Saint-Exupéry (Christiane Guillaubey, 2000) : colonne de marbre blanc de plus de 5 m, l'aviateur et le Petit Prince assis au sommet en cuivre patiné, trois de ses phrases et la dernière page du livre gravées sur le socle (`saintExupery.js`), grande roue d'hiver de 55 m, l'axe est-ouest et la face à l'ouest, deux jantes en treillis, 28 cabines fermées de six places gardées à l'horizontale, panneaux solaires sur le toit, bancs à l'intérieur, rubans de LED aux couleurs changeantes le soir, quai d'embarquement, escalier et guichet, montée du 28 novembre 2026 au 7 mars 2027 et tournant à ses vrais horaires selon le calendrier du jeu, absente le reste de l'année (`bellecourWheel.js`), la Fête des Lumières du 5 au 8 décembre 2026 aux heures du programme (19 h-23 h, 18 h-22 h le dimanche) : Twist & Shine (Kaleider, AADN), cent prismes lumineux reliés dont la couleur passe de l'un à l'autre, disposés autrement chaque soir, les petits à porter et poser ailleurs, les grands qui demandent plusieurs personnes, et Mission Lumignons, destination NGC2392 (Ville de Lyon), système solaire gonflable autour d'une nébuleuse de 10 m, plus de 5 000 lumignons en orbites et constellations allumés au fil de la soirée et le stand des Lumignons du Cœur, La Pause Bellecour ouverte une heure avant chaque soirée (stands de spécialités lyonnaises sous des tentes blanches, mange-debout, guirlandes), le point info qui donne le programme papier jusqu'à 20 h et le point Handi-Accueil (`feteLumieres.js`), et ces soirs-là une foule plus nombreuse que de jour, dont une bonne part va s'arrêter devant les œuvres (`peds.js`), avec le périmètre de sécurité de la Presqu'île des quais jusqu'au sud de la place, fermé au public dès 18 h (17 h le dimanche) : à chaque rue qui y entre depuis les quais ou le sud de la place, deux rangées décalées de blocs de béton anti-bélier où l'on passe à pied en chicane mais ni voiture ni scooter, puis des barrières Vauban avec une à trois ouvertures et leur table de fouille, les contrôles dessinés seulement près de la caméra (`fetePerimeter.js`), pavillons jumeaux de 1852 en pierre de taille, sept arcades vitrées sur la place, entablement et corniche (`arcadePavilion.js`) : celui de l'office de tourisme (depuis l'incendie du 17 octobre 2026, selon le calendrier du jeu, derrière une palissade de tôles de plus de 3 m, le haut noirci, l'accueil provisoire au Rectangle, `hoarding.js`) et l'exposition Le Rectangle, kiosques et salles vitrées des cafés (Nafas), fleuriste, réparateur de vélos dans l'annexe du pavillon, toilettes et mât du drapeau sur leurs vraies emprises (`bellecourKiosks.js`), aire de jeux avec ses deux enclos clôturés par leurs vrais portillons, ses panneaux et chaque jeu à sa place (structure de grimpe, pyramide de cordes, parcours d'équilibre, jeux à ressort, `bellecourPlayground.js`), vrais feux tricolores des rues autour de la place (tête à visières rondes, répétiteur à hauteur des yeux, feux piétons rouge et vert qui suivent le cycle, comme tous les feux de la ville), chacun à sa place le long de sa rue, à droite des voitures qu'il arrête (et à gauche aussi dans les rues à sens unique), avec le passage piéton de son vrai carrefour, que respectent conducteurs et passants (`bellecourSignals.js`), vrais sens de circulation et vraies voies des rues autour de la place (voirie de la Métropole de Lyon, sens uniques d'OpenStreetMap) : côté nord vers l'ouest, couloir de bus séparé par un bourrelet de béton et piste cyclable de chaque côté, côté sud vers l'est, deux voies, bande cyclable et couloir de bus le long du trottoir où se garent les deux-roues, côté est les voitures vers le nord entre deux couloirs de bus ouverts aux vélos, dont un à contresens le long de la place, côté ouest les voitures vers le nord et la chaussée des bus vers le sud côté place, rues Paul Lintier et Boissac à sens unique avec double sens cyclable, et leur marquage (BUS, vélos, flèches, zébras, lignes de stop sur toute la largeur des sens uniques, `bellecourLanes.js`), vrai mobilier des trottoirs autour de la place, chaque objet à sa vraie distance de la bordure : abribus et poteaux d'arrêt TCL où les bus s'arrêtent, corbeilles, arceaux, bancs, mobiliers publicitaires, colonne Morris, panneau d'information voyageurs TCL à l'heure du jeu avec l'attente des lignes, armoires techniques, bornes incendie, silos à verre, stations de taxis, mâts de vidéoprotection et leurs dômes, horodateurs (écran, clavier, P bleu, panneau solaire), et la station Vélo'v Bellecour / St-Exupéry et ses 40 bornes (`bellecourStreet.js`, inventaire du mobilier de la Métropole de Lyon et OpenStreetMap), défibrillateurs en plein air dans leur armoire verte sur poteau, panneau patrimonial « La statue de Louis XIV » avec son texte près du pavillon et emplacement de trottinettes peint sur la chaussée de la rue sud, quelques trottinettes garées dedans (`publicKit.js`, OpenStreetMap), le large trottoir du côté est de la place à sa vraie largeur (environ 12 m), en asphalte comme dans les données de voirie de la Métropole, avec sa rangée de platanes de l'inventaire, les jeunes dans leur corset de fer, chacun dans sa fosse de terre nue bordée de pierre où s'amassent les feuilles en hiver (sans grille, comme le dit l'inventaire des arbres ; dans les autres rues, une grille de fonte pour un arbre sur huit, la part réelle des trottoirs de Lyon ; sur la place, la grille de fonte des tilleuls qui en ont une dans l'inventaire, les autres arbres dans le gravier nu), ses lampadaires, la bouche de métro au milieu et l'ascenseur vitré TCL, chacun à sa vraie distance de la bordure, les aires de livraison du côté sud à leur vraie place et longueur (lignes jaunes discontinues, « LIVRAISON », panneau de stationnement interdit « sauf livraisons » avec leurs horaires) où se garent des utilitaires aux heures de livraison, le conteneur de collecte des textiles du trottoir est et les potelets de l'emplacement motos (inventaire du mobilier de la Métropole de Lyon), lampadaires, bouches de métro, bancs (blocs de pierre au grain moucheté, arêtes adoucies, assise usée et pieds salis, `granite.js`, ou à dossier), corbeilles, fontaines à boire, toilettes, arceaux à vélos, boîte à livres, blocs de pierre anti-voitures, silo à verre, caméras de vidéoprotection (sur les murs du Rectangle, sur un candélabre ou sur leur mât), colonnes sèches du métro, station de mesure sur son candélabre et grenadiers, nus en hiver, placés par rapport aux bords de la vraie place, avec la rangée de chênes du bord nord, le bord des pelouses arrondi en courbes continues au lieu des marches de la grille de 1 m et lissé par le shader du sol (`groundDetail.js`), des brins d'herbe sur les pelouses près de la caméra (`grassTufts.js`), des feuilles mortes de platane sous les arbres de la mi-octobre au printemps, à cinq lobes, brunes, rousses ou fauves, un peu relevées sur leur ombre, plus rares sur les chemins piétinés (`groundDetail.js`), l'écorce de chaque arbre selon son essence, des troncs et des branches aussi minces que ceux des arbres de Lyon (une circonférence d'environ 0,078 fois la hauteur, médiane de l'inventaire des arbres de la Métropole) et, de décembre à début avril (calendrier du jeu), des arbres nus dont les ramilles montent en balais depuis le bout des branches, mates et sombres, lissées par l'anticrénelage (couverture alpha) en une dentelle continue au lieu de points épars, avec les boules des platanes, les persistants gardant leurs feuilles (`trees.js`) (données `bellecourPlace.json` de la Métropole de Lyon, Licence Ouverte 2.0, et `osmBellecourPlace.json` © les contributeurs OpenStreetMap, ODbL, placées par `tools/city/web_bellecour_place.py`), ses deux grandes façades est et ouest d'un seul tenant (une pierre, une corniche, un toit) et ses vrais commerces et numéros posés dans leur ordre réel sur les côtés de la place du jeu et le long de ses rues (rue de la Barre jusqu'au Rhône, premier tronçon des rues Victor-Hugo, de la Charité et Boissac) (`bellecourFronts.js`, données `osmBellecour.json` © les contributeurs OpenStreetMap, ODbL, et `bellecourNumbers.json` de la Base Adresse Nationale, placées par `tools/city/web_bellecour.py`), Fourvière et horizon (`backdrop.js`), enseignes (`brands.js`), vraies boutiques de la rue de la République (`realShops.js`, données `osmShops.json` © les contributeurs OpenStreetMap, ODbL, placées par `tools/city/web_shops.py`), le vrai sol des rues de la tranche de la rue de la République relevé par la Métropole de Lyon au lieu des axes IGN élargis (chaussées avec leurs couloirs de bus et pistes cyclables, trottoirs à leur vraie largeur, rue de la République piétonne avec ses massifs plantés, le parvis de la Fnac et du McDo gardé tel quel), ses vrais arbres (inventaire de la Métropole posé sur les troncs relevés par le PCRS, essence, hauteur, couronne, grille ou fosse de terre, sur une avancée de trottoir dans les places de stationnement, les troncs relevés hors inventaire et les fosses vides), ses vrais feux tricolores poteau par poteau, tournés vers les voitures qu'ils arrêtent, avec le passage piéton de leur carrefour, que respectent conducteurs et passants, ses passages piétons sans feux peints d'une bordure à l'autre à leur vraie place, ses lampadaires, les lanternes sur console de fonte fixées aux façades de la rue de la République, allumées le soir, ses bancs, corbeilles, arceaux à vélos, stations Vélo'v, mobiliers publicitaires et abribus, poteaux d'arrêt, potelets, bornes incendie, armoires techniques, colonnes Morris, horodateurs, silos à verre, fontaines, toilettes, colonnes sèches et caméras (sur leur mur, leur candélabre ou leur mât) chacun à sa vraie place, ses aires de livraison peintes le long de leur vraie bordure avec leur panneau et leurs horaires, où se garent des utilitaires, ses places motos et leurs potelets où se garent des deux-roues, ses emplacements de trottinettes, ses conteneurs textiles, ses défibrillateurs sur leur façade ou sur leur poteau et ses boîtes aux lettres de La Poste (`publicKit.js`), les bustes en pierre d'Édouard Aynard et d'Auguste Isaac, présidents de la chambre de commerce, sur leur piédestal gravé de leur nom et de leurs titres dans le jardin de la place de la Bourse, la dalle rouge du trottoir de la rue de la République où le président Sadi Carnot fut poignardé le 24 juin 1894, et les panneaux patrimoniaux du Palais de la Bourse, de Mémoire de Lyon et du sanctuaire Saint-Bonaventure (`sliceMonuments.js`, `sculpt.js`), le Palais de la Bourse, l'église Saint-Nizier et la basilique Saint-Bonaventure tirés du photomaillage 2023 de la Métropole de Lyon (Licence Ouverte 2.0) : leurs vrais murs, sculptures, toits et couleurs à la place des blocs IGN, la pierre éclairée en chaud le soir (`landmarks.js`, modèles cuits par `tools/landmarks`), les étages et les toits des immeubles ordinaires de la tranche tirés du même photomaillage, îlot par îlot, au-dessus de leur rez-de-chaussée qui reste celui du jeu (vraies boutiques, portes, numéros) : vraies façades, corniches, balcons, mansardes et toits des îlots à plus d'une cinquantaine de mètres de la caméra, les immeubles détaillés du jeu plus près (la photo prise d'avion est floue vue du trottoir), chaque îlot passant en entier de l'un à l'autre par un bref fondu tramé, les fenêtres trouvées sur les photos allumées le soir, les façades que l'avion a mal vues (rues étroites, arbres, verre) laissées au jeu (`sliceBlocks.js`, textures KTX2 décodées par le transcodeur Basis Universal de three.js, licence Apache 2.0, servi dans `public/basis/`, ses fonctions de liaison bâties sans `new Function()` pour tourner sous une politique de sécurité qui interdit `eval`, chaque îlot rejoignant la ville dès qu'il est chargé sans jamais retenir le démarrage), les panneaux d'information voyageurs TCL des arrêts Cordeliers, les six bouches du métro Cordeliers creusées dans le sol à leur vraie place et à leurs vraies dimensions (marches et murets du relevé de voirie de la Métropole de Lyon) : l'escalier qui descend à plus de 4 m vers un couloir éclairé, les escaliers mécaniques et leurs balustrades là où le relevé les dessine, les murets de pierre et leur garde-corps, les mains courantes, le mât au « M » rouge avec le nom de la station, et l'ascenseur TCL n° 251 (`metroWells.js`, `world.js`, données `sliceStreet.json` de la Métropole de Lyon, Licence Ouverte 2.0, et `osmSliceStreet.json` © les contributeurs OpenStreetMap, ODbL, placées par `tools/city/web_slice_street.py`), la fontaine des Jacobins (Gaspard André, 1885) en marbre blanc dans son bassin rond de 22,9 m relevé par la Métropole de Lyon, dans l'axe de la rue Gasparin, ses quatre sirènes qui serrent contre elles des poissons crachant l'eau dans le bassin, l'édicule à colonnes où se tiennent Philibert Delorme, Gérard Audran, Guillaume Coustou et Hippolyte Flandrin, et ses griffons (`jacobins.js`), vrais toits relevés en 3D par la Métropole de Lyon posés sur les immeubles, leurs murs coupés à la hauteur de l'égout (`roofs.js`, données `sliceRoofs.json`, Licence Ouverte 2.0, placées par `tools/city/web_roofs.py`, qui monte aussi depuis ce relevé les îlots que la tranche IGN n'a pas, au nord de la tranche et autour de la place des Jacobins, chacun avec ses façades, ses vraies boutiques et ses numéros), avec leurs pignons, les murs mitoyens aveugles qui dominent un voisin plus bas, des souches de cheminée à cheval sur les murs mitoyens là où le toit est le plus haut, et des lucarnes dans l'axe des fenêtres sur les pans assez raides qui donnent sur la rue, corniches, bandeaux et balcons des vrais immeubles (`glbDetail.js`), appuis, encadrements, frontons et volets des fenêtres en relief (`windowRelief.js`), portes d'immeuble, numéros et plaques de rue réels (`entrances.js`, données `streetPlates.json` de la Base Adresse Nationale et de la Métropole de Lyon, Licence Ouverte 2.0, placées par `tools/city/web_plates.py`), rideaux de fer et stores baissés ou roulés selon les vrais horaires d'ouverture OpenStreetMap de chaque boutique et le jour de la semaine du jeu (`shutters.js`, `openingHours.js`), terrasses des cafés et restaurants (celles déclarées dans OpenStreetMap, les autres estimées), sorties à leurs heures, où les passants s'assoient (`terraces.js`), enseignes drapeaux au nom des boutiques, descentes d'eau pluviale en zinc et fonte entre les fenêtres (`downpipes.js`), interphones et coffrets gaz et électricité près des portes, salissures en pied de mur (`footGrime.js`), mannequins, portants de vêtements, tables et chaises derrière les vitrines, rayonnages des parfumeries, épiceries et librairies, comptoirs des chocolatiers, fauteuils des coiffeurs (`shopFurniture.js`), chevalets sur le trottoir devant les boutiques ouvertes, ardoises des restaurants et « Soldes » pendant les soldes (`streetBoards.js`), guirlandes de Noël au-dessus des rues de fin novembre à l'Épiphanie et lumignons sur les appuis de fenêtre le soir du 8 décembre (`illuminations.js`), sapins devant les portes des boutiques et guirlandes sous les enseignes en décembre (`sapins.js`), neige dans les coins des vitrines, flocons et « Joyeuses fêtes » sur le verre (`windowDecor.js`), horaires d'ouverture réels et « Carte bancaire acceptée » collés sur les portes (`doorStickers.js`), sirènes d'alarme sur les piliers des boutiques (`alarms.js`), noms des chaînes dans les couleurs et la typographie de leurs devantures, sans logo (`chains.js`), lampes col de cygne au-dessus des enseignes traditionnelles, qui les éclairent le soir (`shopLamps.js`), croix vertes des pharmacies à LED (`ledSigns.js`) et carotte des tabacs en relief, plaques professionnelles en laiton près des portes d'immeuble (`entrances.js`, noms inventés), plaques commémoratives réelles autour de Bellecour avec leur inscription et leur matière d'OpenStreetMap (le capitaine Albert Chambonnet, les rescapés de Montluc, le Consistoire central rue Boissac sur son poteau) et dans la tranche de la rue de la République (la plaque de marbre de l'assassinat de Sadi Carnot sur le Palais du Commerce, le vieil hôtel de ville, l'hôtel de la Couronne), sur le pan de mur libre le plus proche de leur place (`entrances.js`), distributeurs de billets dans la vitrine des banques, devantures des boutiques de l'histoire (Pâtisserie Tatie Rose) encastrées dans les vraies façades comme leurs voisines, fenêtres à grilles dans le reste des rez-de-chaussée, sous chaque travée des étages (embrasures, appui, menuiseries, voilages, volets roulants, `groundWindows.js`), pierre de taille des rez-de-chaussée peinte de près (assise de pierre de Villebois au pied, calcaire à refends, teinte, grain et usure de chaque bloc, `plinth.js`), fenêtres éclairées le soir qui s'éteignent peu à peu au fil de la nuit, chaque pièce avec sa lampe (ampoule chaude, LED blanche, lampe d'appoint, télévision qui scintille, `windowRooms.js`) |
| `src/entities/` | Personnages, véhicules (modèles et conduite), joueur et caméra |
| `src/systems/` | Piétons, circulation, police, armes, missions, objets et boutiques, intérieurs (`interiors.js`, `interiorDefs.js` ; là où le rez-de-chaussée est réel, on entre dans les appartements par les vraies portes d'immeuble, à leur vrai numéro, et les commerces inventés vont dans d'autres rues), grande roue et métro (`attractions.js`), agents de sécurité qui fouillent les sacs aux entrées du périmètre de la Fête des Lumières et police municipale entre les plots, qui rejoint la poursuite si le joueur est recherché (`checkpoints.js`), voitures et bus qui quittent le périmètre ces soirs-là, scooters garés en bataille, dos au trottoir, sur la vraie place deux-roues au sud de Bellecour, conducteurs qui respectent les sens uniques autour de la place et gardent leur voie, bus dans leurs couloirs (`traffic.js`) et passants qui marchent alors au milieu de la chaussée des rues rendues aux piétons, sans plus chercher les trottoirs ni les passages (`peds.js`), effets |
| `src/render/` | Rendu : environnement, bloom, étalonnage, qualité |
| `src/ui/` | HUD, minicarte, carte, boutiques |

---

## English summary

**Frozen since 22 December 2026.** Work goes on with the Unreal game
([roadmap](../production/roadmap.md)); only fixes for crashes and blocked
players are still taken here.

A browser version of the game made with three.js. It covers a large part of
central Lyon (the Presqu'île, Vieux Lyon, Fourvière, the slopes of the
Croix-Rousse, part of the left bank), built from open data and street
photographs. Characters come from Microsoft Rocketbox and the music from
Kevin MacLeod; see the [third-party notices](../THIRD_PARTY_NOTICES.md).

What is in it: walking, shooting and driving, traffic and passers-by, a 1 to
5 star police with patrol cars and a helicopter, traboules to lose them, ten
story missions, shops, flats and a metro to walk into, boats, many side
activities, a day and night cycle, weather, a gamepad and local saves. Shops
show their real signs, some with simplified logos (owner's decision, see
[the brands rule](../docs/qa/brands-rule.md)).

To run it: `git lfs pull` (about 200 MB), then `npm install && npm run dev` in
`web/`. The photographed façades are optional (2.7 GB):
`sh tools/facades/fetch.sh` from the root of the repository. The pause menu
lists every key.
