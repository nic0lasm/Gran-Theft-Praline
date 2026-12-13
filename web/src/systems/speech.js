// What people say when you bump into them, honk, miss them by a hair,
// greet them, or while they chat: captions at the bottom of the screen, the
// speaker's name first (ui/hud.js line()), as in the films' subtitles.

import { rand } from '../util.js';
import { SPEAKER_COLORS, COP_COLOR, CROWD_COLOR } from '../ui/speakers.js';

export const LINES = {
  cashSeen: ['Oh, des billets !', 'C’est mon jour de chance…', 'Personne ? Bon…', 'Ça, c’est pour moi !'],
  cashGot: ['Hop, dans la poche.', 'Merci bien !', 'Trop facile.'],
  copCall: ['Allô, la police ? Venez vite !', 'Il y a un fou, là, dans la rue !', 'Oui, je le vois encore… il est là !', 'Police ? Il y a eu des coups de feu !', 'Dépêchez-vous, il est dangereux !'],
  bodyFound: ['Oh mon Dieu !', 'Monsieur ? Vous m’entendez ?', 'Il y a quelqu’un par terre !', 'Appelez les secours !', 'Ne bougez pas, j’arrive !'],
  samu: ['Allô, le SAMU ? Il y a quelqu’un par terre…', 'Allô le 15 ? Venez vite, il ne bouge plus !', 'Je ne sais pas, il est tombé ! Venez vite !', 'Oui, il respire… je crois. Dépêchez-vous !'],
  bodyAid: ['Restez avec moi…', 'Les secours arrivent, tenez bon.', 'Vous m’entendez ? Serrez-moi la main.', 'Respirez… doucement.'],
  knifeOut: ['Tu vas voir ce que tu vas prendre !', 'Approche, si t’es un homme !', 'Allez, viens !', 'Je vais te planter !'],
  bumpDown: ['Aïe ! Mais t’es malade ?', 'Hé ! Espèce de brute !', 'Au secours, il m’a renversé !', 'Non mais ça va pas ?!'],
  beggarAsk: ['Une petite pièce, s’il vous plaît…', 'Bonjour, vous auriez un peu de monnaie ?', 'Un euro pour manger, monsieur, madame ?', 'S’il vous plaît… même un ticket resto.', 'Bonne journée… une petite pièce ?'],
  beggarThanks: ['Merci, que Dieu vous garde.', 'Merci beaucoup, bonne journée !', 'Merci… vraiment, merci.', 'C’est gentil, merci !'],
  chestnutCall: ['Chauds, les marrons, chauds !', 'Marrons chauds ! Trois euros le cornet !', 'Ils sont bien chauds, mes marrons !', 'Allez, un petit cornet pour se réchauffer !'],
  chestnutServe: ['Bonjour ! Un cornet ?', 'Et voilà, attention, ça brûle.', 'Un petit ou un grand ?', 'Merci, bonne soirée !'],
  chestnutSell: ['Attention, ils sont brûlants !', 'Voilà, trois euros. Bonne dégustation !', 'Merci ! Soufflez dessus, hein.', 'Tout juste sortis du feu !'],
  market_fruit: ['Allez, elles sont belles mes clémentines !', 'Deux euros le kilo, deux euros !', 'Goûtez, goûtez, c’est gratuit !', 'De la Drôme, les pommes, de la Drôme !', 'Le kilo de poires, deux cinquante !'],
  market_veg: ['Allez, les belles carottes, les beaux poireaux !', 'Du maraîcher, mesdames-messieurs, du maraîcher !', 'Trois salades pour deux euros !', 'Le cardon, pour Noël, profitez-en !'],
  market_cheese: ['Saint-marcellin bien coulant, approchez !', 'Goûtez-moi ce comté, dix-huit mois !', 'La cervelle de canut, faite ce matin !', 'Un petit fromage de chèvre, madame ?'],
  market_fish: ['Il est frais, mon poisson, il est frais !', 'Les huîtres pour les fêtes, réservez !', 'Truite du Bugey, pêchée ce matin !', 'Allez, la sole, la belle sole !'],
  market_flowers: ['Le bouquet à cinq euros !', 'Des fleurs pour la dame, monsieur ?', 'Les renoncules, toutes fraîches !'],
  market_bread: ['La couronne lyonnaise, toute chaude !', 'Pain au levain, sorti du four à quatre heures !', 'Les brioches aux pralines, approchez !'],
  market_spice: ['Les olives, goûtez les olives !', 'Épices du monde, venez sentir !', 'Tapenade maison, approchez !'],
  market_clothes: ['Tout à dix euros, tout à dix euros !', 'Les pulls, profitez, c’est l’hiver !', 'Allez, on déstocke !'],
  market_bags: ['Les sacs, tout cuir, regardez !', 'Un cabas pour le marché, madame ?'],
  market_kitchen: ['Les torchons brodés, trois pour dix euros !', 'Tout pour la cuisine, approchez !'],
  marketServe: ['Bonjour ! Qu’est-ce qu’il vous faut ?', 'Et avec ceci ?', 'Je vous en mets un kilo ?', 'Ça fera quatre euros cinquante.', 'Voilà, bonne journée !'],
  marketThanks: ['Merci, bonne journée !', 'Et voilà ! À la semaine prochaine !', 'Merci bien, régalez-vous !'],
  marketPack: ['Allez, on remballe !', 'Les derniers, les derniers, je brade !', 'Tout doit partir, un euro le kilo !'],
  marketRobbed: ['Prends la caisse, prends-la !', 'Ne tirez pas, voilà, tout est là !', 'C’est la recette de la semaine…'],
  marketWreck: ['Mon étal ! Mais t’es fou ?!', 'Au secours !', 'Il a tout cassé, ce malade !'],
  wardenWrite: ['Stationnement gênant… allez, hop.', 'Encore un sur la livraison.', 'Ticket expiré depuis une heure…', 'Bon, ça fera trente-cinq euros.'],
  wardenYou: ['C’est votre véhicule ? Stationnement gênant, trente-cinq euros.', 'Monsieur, c’est à vous ? Trop tard, c’est fait.', 'Vous êtes garé n’importe comment, monsieur.', 'Il fallait prendre un ticket, monsieur.'],
  waiterHello: ['Bonjour ! Qu’est-ce que je vous sers ?', 'Messieurs-dames, bonjour. Un café ?', 'Je vous écoute ?', 'Bonjour, ce sera quoi pour vous ?'],
  waiterServe: ['Et voilà, un café. Deux euros cinquante.', 'Votre café, monsieur. Bonne journée !', 'Attention, c’est chaud.', 'Voilà pour vous !'],
  waiterBroke: ['Vous n’avez pas de quoi payer ? Bon…', 'Désolé, on ne fait pas crédit.', 'Ah non, sans argent, pas de café.'],
  buskThanks: ['Merci, c’est gentil !', 'Merci beaucoup, bonne journée !', 'Oh, merci ! Une demande ?', 'Merci, ça fait plaisir !'],
  maskCop: ['Hé, vous ! Retirez cette cagoule !', 'Police ! Enlevez votre cagoule, tout de suite !', 'Monsieur, la cagoule. On l’enlève.', 'Visage découvert, s’il vous plaît !'],
  maskSeen: ['Il fait peur, lui…', 'Pourquoi il porte une cagoule ?', 'Euh… on change de trottoir.', 'Il va braquer quelqu’un ou quoi ?', 'Ne le regarde pas…', 'C’est pas carnaval, si ?'],
  stopHello: ['Bonjour, contrôle de police. Papiers du véhicule, s’il vous plaît.', 'Bonjour monsieur. Permis et carte grise, s’il vous plaît.', 'Police nationale, bonjour. Vos papiers, s’il vous plaît.'],
  stopDriver: ['Il y a un problème, monsieur l’agent ?', 'Je n’ai rien fait, pourtant…', 'Attendez, je les cherche… ils sont là quelque part.', 'J’étais pressé, excusez-moi.'],
  stopAsk: ['Vous savez à quelle vitesse vous rouliez ?', 'Le feu était rouge, vous l’avez vu ?', 'Vous avez bu quelque chose ce soir ?', 'Votre feu arrière ne marche pas.', 'Le téléphone au volant, c’est interdit.'],
  stopFine: ['Ce sera une amende. Bonne journée quand même.', 'Je vous verbalise. Soyez prudent.', 'Trois points en moins. Bonne route.'],
  stopBye: ['C’est bon pour cette fois. Bonne route.', 'Tout est en règle. Bonne journée.', 'Allez-y, et doucement.'],
  stopGiveUp: ['D’accord, d’accord ! Je me rends…', 'C’est bon, c’est bon… Lâchez-moi.', 'Aïe ! Doucement !'],
  stopGotYou: ['C’est fini, on ne bouge plus !', 'Les mains dans le dos !', 'Ne bougez plus ! Vous êtes en état d’arrestation.'],
  stopFlee: ['Hé ! Arrêtez-vous !', 'Police ! Arrêtez-vous !', 'Il se sauve ! Halte !'],
  medicDone: ['Voilà, c’est pansé. Doucement, maintenant.', 'Rien de cassé. Vous avez eu de la chance.', 'Ça va tenir. Et on évite de recommencer, d’accord ?'],
  binmenGo: ['C’est bon, on y va !', 'Allez, roule !', 'Suivant !'],
  binmenHey: ['Eh ! C’est notre camion !', 'Mais il est fou, lui ! Rends-nous la benne !', 'Arrête-toi ! Le camion !'],
  protestChant: ['Tous ensemble, tous ensemble, ouais !', 'Lyon, Lyon, solidarité !', 'On lâche rien, on lâche rien !', 'Ce n’est qu’un début, continuons le combat !', 'Des sous, il y en a, dans les poches du patronat !', 'Et on ira, jusqu’au retrait !'],
  protestScatter: ['Ils tirent ! Courez !', 'Dégagez, dégagez !', 'Au secours !'],
  chaseGo: ['Accroche-toi !', 'Pas question qu’ils me chopent !', 'Merde, les flics !'],
  pickCaught: ['Hé ! Au voleur !', 'Ma poche ! Il me fait les poches !', 'Lâchez ça, voleur !', 'Au voleur ! Arrêtez-le !', 'Mais qu’est-ce que vous faites ?!'],
  pickWitness: ['Attention, il vous fait les poches !', 'Hé, monsieur ! Votre portefeuille !', 'Au voleur ! Là, derrière vous !'],
  pickCop: ['Police ! Les mains hors de ses poches !', 'Pris la main dans le sac ! Ne bougez pas !'],
  pickLater: ['Mon portefeuille ?! On m’a volé !', 'Attends… où est mon portefeuille ?', 'Non, non, non… ma carte bleue !', 'On m’a fait les poches !'],
  bloodSeen: ['Oh mon Dieu, vous saignez !', 'C’est du sang, ça ?!', 'Il est couvert de sang…', 'Monsieur, ça va ? Vous êtes blessé ?', 'Qu’est-ce qu’il a fait, lui ?', 'Faut appeler quelqu’un, non ?'],
  bloodCop: ['Monsieur, vous êtes blessé ? Qu’est-ce qui s’est passé ?', 'Tout va bien ? C’est votre sang, ça ?', 'Hé, vous ! D’où vient ce sang ?', 'Allez vous faire soigner, monsieur.'],
  bump: ['Eh ! Faites attention !', 'Pardon !', 'Oh, ça va pas ?', 'Regardez devant vous !', 'Aïe !', 'Excusez-moi…'],
  nearMiss: ['Mais ça va pas ?!', 'Chauffard !', 'Hé ! Le trottoir !', 'Vous êtes fou ?!', 'J’ai failli y passer !', 'On n’est pas à Monaco !'],
  hostage: ['Non, non, pitié !', 'Lâchez-moi !', 'J’ai des enfants !', 'Faites pas ça…', 'Au secours !', 'Je ferai ce que vous voulez !'],
  copHostage: ['Relâchez l’otage !', 'Lâchez-le, tout de suite !', 'Posez votre arme !', 'Ne faites pas de bêtise !', 'Ne tirez pas, il a un otage !'],
  nearMiss: ['Mais t’es malade !', 'Regarde devant toi !', 'Chauffard !', 'Tu te crois où, là ?', 'Non mais oh !', 'Espèce de fou !', 'Le permis, tu l’as eu dans un paquet de bonbons ?'],
  splashed: ['Hé ! Je suis trempé !', 'Mais regarde où tu roules !', 'Merci, hein !', 'Mon manteau !', 'Espèce de chauffard !', 'Non mais je rêve !'],
  splashedAny: ['Ah non !', 'Super…', 'Trempé…', 'Il l’a fait exprès !', 'Beurk !'],
  disarmed: ['Ma main !', 'Aïe, mon bras !', 'Mon arme !', 'Il m’a touché au bras !', 'Argh !'],
  legShot: ['Ma jambe !', 'Aïe, je suis touché !', 'Je peux plus courir…', 'Argh, ma jambe !'],
  clerkGun: ['Dégage de ma boutique !', 'Pas chez moi !', 'Tu vas le regretter !', 'Lâche ça ou je tire !'],
  clerkGiveUp: ['D’accord, d’accord !', 'Ne tirez pas !', 'C’est bon, je le pose !'],
  guardGiveUp: ['OK, OK ! Je bouge plus !', 'Tirez pas ! J’ai des gosses !', 'C’est pas mon argent, je m’en fous !'],
  idCheck: ['Bonjour, police nationale. Contrôle d’identité.', 'Bonjour monsieur-dame, vos papiers, s’il vous plaît.', 'Police. Une pièce d’identité, s’il vous plaît.'],
  idPed: ['Voilà…', 'Il y a un problème ?', 'J’ai rien fait, moi.', 'Attendez, je cherche…', 'C’est pour quoi ?'],
  idCop: ['Vous habitez dans le coin ?', 'Vous allez où comme ça ?', 'Vous avez quelque chose sur vous ?', 'C’est bien vous, sur la photo ?'],
  idOk: ['C’est bon, bonne journée.', 'Merci, vous pouvez y aller.', 'C’est en règle. Bonne soirée.'],
  idRun: ['Lâchez-moi !', 'Pas aujourd’hui !', 'Ciao !'],
  towHook: ['Allez, direction la fourrière.', 'Garé en plein milieu, évidemment…', 'Et une de plus pour la fourrière.', 'Bon, on l’embarque.'],
  towWreck: ['Celle-là, elle roulera plus.', 'Direction la casse, ma belle.', 'Ils l’ont pas ratée…'],
  towStolen: ['Hé ! Ma dépanneuse !', 'Mais il est malade ! Rends-la !', 'Au voleur ! Ma dépanneuse !'],
  drunk: ['On est les champions !', 'Allez l’OL, allez !', '♪ Et un, et deux, et trois zéro ! ♪', 'T’es mon meilleur pote, toi…', 'Où j’ai garé ma… ah non, j’ai pas d’voiture.', 'Hic !', 'Encore une petite, allez !', '♪ Les Gones, les Gones ! ♪', 'Il est où, mon tram ?'],
  drunkFall: ['Oups…', 'Ça va, ça va !', 'Qui a bougé le trottoir ?', 'J’suis tombé…'],
  grabbed: ['Lâche ça !', 'Hé ! Lâche !', 'Touche pas !', 'T’es malade ?!'],
  grabFail: ['Bien essayé !', 'Recule !', 'Tu veux mourir ?', 'Pas touche !'],
  copGas: ['Lacrymo !', 'Grenade lacrymogène !', 'On l’enfume !', 'Gaz ! Gaz !', 'On va le faire sortir de là !'],
  gasCough: ['Ça pique !', 'J’y vois plus rien !', 'Mes yeux !', 'Du gaz, du gaz !', '*tousse*', 'Ça brûle !'],
  pigeonFeed: ['Petits, petits, petits…', 'Venez, mes mignons.', 'Allez, y en a pour tout le monde.', 'Doucement, pas de bagarre !', 'Tiens, le boiteux, pour toi.'],
  pigeonScared: ['Ah bah bravo !', 'Vous m’avez fait fuir mes pigeons !', 'Il pouvait pas faire le tour, lui ?', 'Mais quel malpoli !'],
  greetFriend: ['Salut !', 'Coucou !', 'Ah, t’es là !', 'Ça va ?', 'Bonjour, toi !', 'Ça fait longtemps !'],
  refuge: ['Vite, à l’intérieur !', 'Rentrez, rentrez !', 'Ouvrez-moi !', 'Ils tirent !', 'Cachez-vous !'],
  peekOut: ['C’est fini ?', 'Ils sont partis ?', 'Quelle horreur…', 'Tu as vu ça ?', 'J’appelle ma mère…', 'On peut sortir ?'],
  shoved: ['Hé ! Ne me touche pas !', 'Ça va pas, non ?', 'Mais t’es malade !', 'Lâche-moi !', 'Il est fou, lui !'],
  roofDriver: ['Descends de ma voiture !', 'Mais il est fou !', 'Dégage de là !', 'Ma carrosserie !', 'Tu vas voir, toi !'],
  pizzaHere: ['Pizza Gone ! Votre pizza, bien chaude.', 'Livraison Pizza Gone ! Bon appétit !', 'Voilà votre pizza, monsieur !', 'Pizza Gone, c’est pour vous !'],
  pizzaBye: ['Bonne soirée !', 'Bon appétit !', 'Merci, à la prochaine !'],
  bootSeen: ['Il met un corps dans le coffre !', 'Oh mon Dieu… il y a un mort !', 'Appelez la police ! Il cache un cadavre !', 'J’ai rien vu… j’ai rien vu…'],
  guardAlarm: ['Lâche ça ! Tout de suite !', 'Braquage ! Couvre-moi !', 'Pas un geste !', 'On est attaqués !'],
  raceDare: ['Alors, on fait la course ?', 'T’as quoi sous le capot, toi ?', 'Jusqu’au bout de la rue, si t’es cap !', 'Ça te dit, une petite course ?'],
  raceGo: ['C’est parti, accroche-toi !', 'Le premier au point, il empoche tout !', 'Prépare ton fric !'],
  raceNo: ['Bof, pas ici. Une autre fois.', 'Laisse tomber, y a trop de bouchons.'],
  raceWon: ['Trop lent, mon pote !', 'Merci pour le fric !', 'Reviens quand t’auras une vraie caisse !'],
  raceLost: ['Pfff… t’as eu de la chance.', 'Pas mal… pas mal du tout.', 'La prochaine fois, je t’éclate !'],
  petanqueMove: ['Vous pouvez vous pousser ? On joue, là !', 'Oh, pardon ! Vous êtes dans le jeu !', 'Hep ! Pas dans l’axe, s’il vous plaît !', 'On attend que monsieur passe…'],
  petanqueKick: ['Eh ! Mes boules !', 'Faites attention, on joue !', 'Il a tout dérangé, celui-là !', 'Oh ! Le bouchon ! Il a shooté dans le bouchon !', 'Mais regardez où vous marchez !'],
  petanqueJack: ['Joli, le bouchon.', 'Il est loin, ton bouchon !', 'Allez, à toi de pointer.', 'Bon, on joue là.'],
  petanqueGood: ['Elle est bonne !', 'Joli ! Elle tient le point.', 'Ça, c’est pointé !', 'Elle est au bouchon !', 'Magnifique !'],
  petanqueShort: ['Trop courte !', 'Il en manque !', 'Pousse, pousse… non.', 'T’as les bras fatigués ?'],
  petanqueLong: ['Elle est longue !', 'Trop forte, ta boule !', 'Elle a filé !', 'Doucement, c’est pas du bowling !'],
  petanqueOut: ['Elle est morte !', 'Dehors !', 'Celle-là, elle est partie en vacances.'],
  petanqueCarreau: ['Carreau ! Carreau !', 'Oh le carreau ! Au fer !', 'Quel tir ! Carreau sur place !', 'Ça, c’est du tir !'],
  petanqueJackOut: ['Le bouchon est mort ! On rejoue la mène.', 'Plus de bouchon… on recommence.', 'Il est parti, le bouchon !'],
  skateBail: ['Aïe… ça pique.', 'Oh la gamelle !', 'Raté… je la retente.', 'Ma cheville…', 'Bon. On recommence.'],
  caseThief: ['Au voleur ! Ma valise !', 'Hé ! Rendez-moi ça !', 'Ma valise ! Arrêtez-le !', 'Au secours, on m’a volé ma valise !'],
  pramCoo: ['Oh, qu’il est mignon !', 'Il a quel âge ?', 'Oh, le petit bout !', 'Qu’elle est belle !'],
  pramThanks: ['Merci !', 'Six mois.', 'Il dort enfin…', 'C’est gentil.'],
  pramBump: ['Attention au bébé !', 'Eh ! Vous voyez pas la poussette ?', 'Regardez où vous allez !'],
  pramHit: ['Mon bébé !', 'Non ! La poussette !', 'Au secours !'],
  pramOk: ['Il n’a rien… il n’a rien.', 'Ça va, mon cœur, ça va…', 'Il va bien. Il va bien.'],
  jerrySmell: ['Ça sent l’essence, là !', 'Mais il fait quoi avec son bidon ?', 'Oh, ça pue l’essence !', 'Attention, il verse de l’essence !'],
  jerrySoaked: ['Vous êtes malade ! De l’essence !', 'Arrêtez ! J’en ai partout !', 'Au secours, il m’arrose d’essence !'],
  skateLaugh: ['Ha ! La boîte !', 'Oh, la gamelle !', 'Ça va, champion ?', 'Belle chute !'],
  skateHit: ['Aïe ! Regarde devant toi !', 'Hé ! Le skate, c’est pas sur les gens !', 'Mais t’es malade !'],
  coupleNo: ['Non ! Non, non, non !', 'Mon amour ! Réponds-moi !', 'Oh mon Dieu, non ! Pas toi !', 'Non… Non, pas ça !'],
  coupleGrief: ['Réveille-toi, je t’en supplie…', 'Reste avec moi, d’accord ? Reste avec moi…', 'Pourquoi… pourquoi nous ?', 'Ne me laisse pas… s’il te plaît…', 'Ouvre les yeux… s’il te plaît…', 'Quelqu’un ! Aidez-nous !'],
  coupleCall: ['Allô ? Le SAMU ? Mon amour ne bouge plus ! Venez vite !', 'Allô, le 15 ? Il y a du sang partout, venez vite !', 'Venez vite, je vous en supplie ! Je ne sens plus son pouls !'],
  coupleWait: ['Ça va aller ? Dites-moi que ça va aller…', 'Faites quelque chose…', 'C’est pas possible… on allait juste dîner…'],
  coupleAccuse: ['C’est toi ! C’est toi qui as fait ça !', 'Assassin ! Assassin !', 'Espèce de malade ! Regarde ce que tu as fait !', 'Pourquoi ?! Qu’est-ce qu’on t’avait fait ?!'],
  coupleSplit: ['Eh ! On passe pas entre les amoureux !', 'Pardon ?! Vous pouvez faire le tour !', 'Non mais je rêve, il nous sépare !', 'Ça porte malheur, de passer entre nous !'],
  sceneArrive: ['Bon, on boucle le secteur.', 'Encore un… Pose le périmètre, je m’occupe des relevés.', 'Allez, rubalise, et personne ne passe.'],
  sceneBack: ['Reculez ! C’est une scène de crime !', 'Monsieur, sortez du périmètre, tout de suite !', 'On ne passe pas ! Derrière la bande !'],
  sceneArrest: ['Je vous avais prévenu ! Les mains bien en vue !', 'Bon, vous l’aurez voulu. Contrôle !'],
  sceneTorn: ['Hé ! Il a arraché la rubalise !', 'Mais il est malade, lui ! Notre périmètre !'],
  petanqueJoin: ['Allez, viens ! Tu joues avec moi.', 'Un nouveau ! On va voir ce que tu vaux.', 'Vas-y, prends ses boules. Partie en sept !'],
  petanqueGive: ['Tiens, prends ma place, j’ai un rendez-vous.', 'Je vous laisse, bonne partie !', 'Joue pour moi, je vais boire un café.'],
  petanqueQuit: ['Oh ! Il s’en va avec la partie ?', 'Il abandonne ! Bon, on garde la mise.', 'Eh ben, il a eu peur !'],
  petanqueHit: ['Touchée !', 'Bien tiré !', 'Il l’a dégagée !', 'Au fer ! Joli !'],
  petanqueMeasure: ['Attends, on mesure.', 'Ça se joue au millimètre…', 'Passe-moi le mètre.', 'Elle est à nous, je te dis !'],
  petanqueWin: ['Treize ! On a gagné !', 'Partie ! Vous nous devez l’apéro !', 'Et voilà, treize ! Une autre ?'],
  petanqueRun: ['Laisse les boules, cours !', 'Ça tire ! On se tire !', 'Planquez-vous !'],
  parkHoot: ['Vous pouvez vous pousser ? Je me gare !', 'Pardon, je me gare là !', 'Oh, je manœuvre, là !', 'Vous voyez pas que je me gare ?'],
  hootBack: ['Ça va, ça va !', 'Tu veux que je vole ?', 'Doucement, toi !', 'Et le respect ?', 'Klaxonne encore pour voir !', 'Il est pressé, lui…', 'Passe-moi dessus, tant que tu y es !'],
  honk: ['Oh là !', 'C’est bon, c’est bon…', 'Du calme !', 'Pas la peine de klaxonner !', 'Oui oui, je passe !'],
  greetDay: ['Bonjour !', 'Belle journée, hein ?', 'Salut !', 'Bonjour, ça va ?', 'Vous cherchez quelque chose ?'],
  greetNight: ['Bonsoir.', 'Bonne soirée !', 'Il se fait tard…', 'Salut, bonne nuit !'],
  playerGreetDay: ['Salut !', 'Bonjour !', 'Ça va ?', 'Bien le bonjour !', 'Salut, l’ami !', 'Belle journée, hein !'],
  playerGreetNight: ['Bonsoir !', 'Salut !', 'Bonne soirée !', 'Ça va, ce soir ?'],
  greetBack: ['Bonjour !', 'Salut, ça va ?', 'Bonne journée !', 'Oh, bonjour !', 'On se connaît ?', 'Salut !', 'Ça va, et vous ?'],
  greetCold: ['Vous encore ?', 'Laissez-moi tranquille.', 'C’est ça, oui…', 'Passez votre chemin.'],
  greetCop: ['Bonjour, monsieur.', 'Circulez, bonne journée.', 'Tout va bien ?'],
  playerTaunt: ['T’as un problème ?', 'Qu’est-ce que tu regardes ?', 'Elle est belle, ta veste…', 'Dégage de mon trottoir !', 'Tu veux ma photo ?', 'Bouge, pignouf !', 'Allez, viens, on s’explique !', 'Tu me cherches ?'],
  tauntBack: ['Pardon ?!', 'Mais quel malpoli !', 'Va voir ailleurs !', 'Je rêve…', 'N’importe quoi.', 'Pauvre type.', 'Il est pas bien, lui.'],
  tauntScared: ['Je… je ne veux pas d’histoires !', 'Laissez-moi !', 'Au secours !', 'Ne me touchez pas !'],
  tauntFight: ['Tu vas voir, toi !', 'Répète un peu ?!', 'Viens là !', 'Tu l’auras voulu !'],
  tauntCop: ['Circulez.', 'Vous cherchez des ennuis ?', 'Calmez-vous, monsieur.', 'Dernier avertissement !'],
  copOutrage: ['Outrage à agent ! Vous êtes en état d’arrestation !', 'Ça suffit, je vous embarque !'],
  rain: ['Il pleut des cordes !', 'Quel temps de chien…', 'Encore la pluie !', 'J’ai oublié mon parapluie…'],
  chat: [
    'T’as vu ? Encore un braquage chez Pralus.', 'On se fait un bouchon ce soir ?', 'La Croix-Rousse, c’est raide à pied !',
    'Une Praluline à moitié prix, sur le marché noir…', 'Le marché de la Croix-Rousse, dimanche ?', 'Tu montes à Fourvière ?',
    'Les quenelles d’hier, une merveille.', 'J’ai vu un type voler une voiture !', 'Le métro était bondé ce matin.',
    'Tu as vu la grande roue ?', 'Encore des travaux rue de la Ré…', 'Un pot aux Terreaux ?', 'C’est vrai, ça.', 'Ah bon ?!',
    'Non mais je te jure…', 'Bref, comme je te disais…', 'Tu rigoles !', 'Ma cousine habite Ainay.',
  ],
  aimed: ['Ne tirez pas !', 'Pitié !', 'Prenez tout !', 'Je n’ai rien vu !'],
  mugged: ['Tenez, prenez tout !', 'C’est tout ce que j’ai !', 'Mon portefeuille, tenez !', 'Voilà, voilà, ne tirez pas !'],
  carjacked: ['Prenez-la, prenez-la !', 'C’est bon, je sors !', 'Les clés sont dessus !', 'Ne tirez pas, je descends !'],
  argue: ['Vous pouviez pas freiner ?', 'C’est vous qui m’êtes rentré dedans !', 'Regardez-moi ce pare-chocs !', 'On fait un constat, oui ou non ?', 'Vous avez votre assurance ?', 'Mais vous regardiez où ?', 'J’avais la priorité !', 'Ça va vous coûter cher, ça !'],
  snatched: ['Au voleur ! Mon sac !', 'Arrêtez-le ! Il a pris mon sac !', 'Au secours, au voleur !'],
  carOwner: ['Hé ! Ma voiture ! Arrêtez-le !', 'Non non non, c’est ma bagnole !', 'Au voleur ! Il prend ma voiture !'],
  carBack: ['Ma voiture ! Merci, vraiment merci !', 'Vous êtes un ange. Tenez, pour vous.', 'Je n’y croyais plus. Merci !'],
  thanks: ['Oh merci ! Merci infiniment !', 'Vous êtes un ange, merci !', 'Mon sac ! Merci, monsieur !'],
  caught: ['Lâche-moi !', 'C’est bon, c’est bon, prends-le !', 'Aïe ! Ok, ok !'],
  cuffs: ['Les mains sur la tête ! Doucement…', 'Vous êtes en état d’arrestation.', 'À genoux. Voilà, comme ça.', 'C’est fini, mon gars.'],
  copHit: ['Je suis touché ! Je suis touché !', 'Argh ! Agent blessé !', 'Je suis à terre !', 'Il m’a eu… couvrez-moi !'],
  downedHit: ['Argh ! Il m’a eu !', 'Putain, je suis touché !', 'Aaah ! Ma jambe !', 'Je suis touché, je suis touché !'],
  copDown: ['Agent à terre ! Agent à terre !', 'Collègue touché !', 'Il a eu Martin ! Couvrez-le !', 'Un des nôtres est à terre !'],
  downedMoan: ['Je saigne…', 'Argh… j’ai mal…', 'Tiens bon… tiens bon…', 'Je vais crever ici…', 'Une ambulance, vite…', 'J’sens plus mes jambes…'],
  downedGive: ['C’est bon ! C’est bon, je lâche !', 'Tirez pas ! Tirez pas !', 'Je me rends… pitié…', 'J’ai plus d’arme ! Regardez !'],
  downedDefy: ['Crève !', 'Tu m’auras pas comme ça !', 'Approche, pour voir !', 'Jamais !'],
  downedDragged: ['Me lâche pas…', 'Sors-moi de là…', 'Doucement… doucement…'],
  copDrag: ['Je te tiens ! Je te sors de là !', 'Couvrez-moi, je le récupère !', 'Bouge pas, j’arrive !', 'Accroche-toi, on y va !'],
  copDragDone: ['C’est bon, t’es à l’abri !', 'Reste là, le SAMU arrive !', 'Appuie sur la plaie, appuie !', 'Tiens bon, ils arrivent !'],
  copShout: ['Police ! Lâchez votre arme !', 'À terre, tout de suite !', 'Il est là ! Encerclez-le !', 'Couvrez-moi !', 'Je le contourne par la droite !', 'Restez à couvert !', 'Lâche ça, c’est fini !'],
  viralSeen: ['Eh, c’est le type de la vidéo !', 'Attends… c’est lui sur Pralinegram ?', 'Je te jure, c’est le mec qui tourne partout', 'Regarde, c’est lui !'],
  copViral: ['Vous, là ! On vous a vu sur une vidéo.', 'C’est l’individu de la vidéo, je l’ai !', 'Ne bougez pas, on a votre tête en vidéo.'],
  copTaser: ['Police ! Ne bougez plus ou je tire au taser !', 'Stop ! Taser, taser !', 'À terre, tout de suite ! Taser !', 'Arrêtez-vous ou je vous tase !'],
  taserHit: ['Aaaargh !', 'Aïe aïe aïe !', 'Arrêtez, arrêtez !', 'Aaah ! Ça brûle !'],
  taserUp: ['Ça va pas la tête ?!', 'Vous êtes malade !', 'J’ai encore des fourmis partout…', 'Je porte plainte !'],
  // Jo, the partner (systems/partner.js).
  joHello: ['Me voilà. On fait quoi, chef ?', 'Salut, Nicolito. T’as besoin d’une paire de mains ?', 'Lulu m’a dit que t’avais du boulot. Je suis là.', 'Bon. Où est-ce qu’on va casser quelque chose ?'],
  joFollow: ['Je te suis.', 'Allez, on bouge.', 'Je colle.', 'Ok, derrière toi.'],
  joHold: ['Je bouge pas d’ici.', 'J’attends là. Fais pas le con sans moi.', 'Ok, je garde la position.', 'Je reste. Siffle si ça chauffe.'],
  joIn: ['Démarre, démarre !', 'Je monte.', 'Mets la radio, au moins.', 'Roule. Et pas comme un touriste.', 'C’est à qui, cette caisse ? Non, me dis pas.'],
  joPillion: ['Je monte derrière. Pas de wheelie, hein.', 'Accroche-toi, c’est moi qui m’accroche.', 'T’as un casque pour moi ? Non ? Super.'],
  joWait: ['Hé ! Attends-moi !', 'Tu m’oublies, là !', 'Nicolito ! Je suis pas montée !', 'Sympa. Je vais à pied, alors.'],
  joCombat: ['Je te couvre !', 'Baisse la tête !', 'Ça chauffe ! Je tire !', 'À couvert, à couvert !', 'Ils sont là !'],
  joKill: ['Un de moins.', 'Il bougera plus.', 'Touché.', 'Celui-là, c’est fait.'],
  joDown: ['Je suis touchée ! Nicolito !', 'Aïe… je saigne… aide-moi…', 'Ils m’ont eue… relève-moi…', 'Ma jambe ! Je peux plus marcher !'],
  joUp: ['Merci… je te dois une bière.', 'Ça pique. On continue.', 'Ok, ok, je tiens debout.', 'Pas un mot à Lulu.'],
  joHit: ['Aïe !', 'Je suis touchée, ça va !', 'Putain, ça fait mal !', 'Ils me visent !'],
  joFF: ['Eh ! C’est moi, abruti !', 'Tu vises qui, là ?!', 'Encore une fois et je me casse !', 'Range ça ! Je suis de ton côté !'],
  joQuit: ['Ciao. Débrouille-toi tout seul.', 'Tu me tires dessus ? Je rentre.', 'Trouve-toi une autre complice.'],
  joDriveBy: ['Je les arrose !', 'Tiens-la droite, je tire !', 'Roule, je m’en occupe !', 'Plus près ! Plus près !', 'Pneu crevé ! Enfin, j’espère.'],
  joCrash: ['Ma nuque !', 'Tu conduis comme un Parisien !', 'Doucement, j’ai mangé une quenelle.', 'Le permis, tu l’as eu dans une pochette-surprise ?', 'Aïe ! Regarde devant !'],
  joBurn: ['Ça crame ! Dehors !', 'Sors, sors, ça va péter !'],
  joDive: ['Joli plongeon !', 'Tu te crois au cinéma ?', 'Couché ! Bonne idée !', 'T’as vu un sniper ou quoi ?'],
  proneAsk: ['Ça va, monsieur ? Vous avez fait un malaise ?', 'Monsieur ? Vous voulez que j’appelle quelqu’un ?', 'Il a trop bu, celui-là…', 'Vous cherchez vos clés par terre ?'],
  joRiver: ['Elle est gelée ! Je nage vers le quai, on se retrouve en haut !', 'T’es complètement malade ! Je sors par l’échelle, attends-moi !', 'Mes chaussures… Je te rejoins sur le quai.'],
  plungeSeen: ['Oh non ! Une voiture dans l’eau !', 'Elle est passée par-dessus le parapet !', 'Il a plongé dans le fleuve, le fou !', 'Vous avez vu ça ?! Dans la flotte !'],
  plungeCall: ['Allô, les pompiers ? Une voiture vient de tomber dans le fleuve !', 'Appelez le 18, y a quelqu’un dedans !', 'Elle coule ! Faut faire quelque chose !'],
  plungeDriver: ['Au secours ! Elle coule !', 'Ma voiture ! Aidez-moi !', 'J’ai pas pied ! J’ai pas pied !'],
  joChat: ['Tu crois que Lulu nous paie assez ?', 'Les Pralulines, j’en mange une sur dix qu’on vole. Faut bien goûter la marchandise.', 'La Croix-Rousse à pied, plus jamais.', 'Le Baron, je l’ai connu quand il vendait des marrons place Bellecour.', 'Il fait un froid de canard sur les quais.', 'Un jour je m’achète un bouchon. Un vrai. Avec des nappes à carreaux.', 'Tu savais que les traboules, c’était pour les soyeux ? Maintenant c’est pour nous.', 'Si les flics te demandent, je suis ta cousine de Villeurbanne.'],
  joWanted: ['Les bleus ! On se tire !', 'Ça sent les gyrophares.', 'Bravo. On est repérés.', 'Les flics ! Bouge !'],
  joLost: ['On les a semés. Respire.', 'C’est bon, plus personne.', 'Ouf. On se fait oublier maintenant.'],
  joDrive: ['Pousse-toi, je prends le volant.', 'Donne. Je conduis, toi tu surveilles.', 'Allez, change de place. Je connais les rues mieux que toi.', 'À moi le volant. Accroche-toi.'],
  joWheel: ['Tiens, il est à toi.', 'Reprends-le, j’ai les bras en compote.', 'Vas-y, conduis. Mais doucement.'],
  joPull: ['Attends, je me range.', 'Ok, ok, je me gare.', 'Deux secondes, je trouve une place.'],
  joThere: ['On y est.', 'Terminus, tout le monde descend.', 'Voilà. Livré à domicile.', 'C’est ici. Je laisse tourner le moteur.'],
  joChase: ['Tiens-toi bien !', 'Ils nous lâchent pas, tire !', 'Je prends à gauche… non, à droite !', 'Accroche-toi, je grille le feu !', 'Vise les pneus !'],
  joDriving: ['Elle tient bien la route, ta caisse.', 'Mets un peu de musique, non ?', 'Lyon le soir, c’est quand même beau.', 'T’as vu ce bouchon ? Les gens savent pas conduire.', 'Si les flics nous arrêtent, c’est toi qui parles.'],
  joNoBike: ['Sur ce truc ? Conduis, toi.', 'Non. Je monte derrière, c’est tout.'],
  joStuck: ['On est coincés. Prends le volant, moi j’y arrive pas.', 'Ça passe pas. À toi de jouer.'],
  joStopFirst: ['Arrête-toi d’abord, on va pas changer de place en roulant !', 'Freine, et on échange.'],
  joBye: ['Ok, je rentre. Appelle si t’as besoin.', 'À plus. Fais pas de bêtises sans moi.', 'Je file. Tu me dois un café.'],
  joAimed: ['Baisse ton flingue, c’est moi.', 'Tu me vises, là ?', 'Pas dans ma direction, merci.'],
  joBump: ['Doucement, c’est moi.', 'Tu me marches dessus, là.', 'Oh ! Je suis pas un lampadaire.'],
  joShop: ['Je garde la porte.', 'Je reste là, à l’entrée.', 'Fais tes courses, je surveille.', 'Je bouge pas de la porte.'],
  joFloor: ['Tout le monde à terre ! Personne ne bouge !', 'À genoux ! Les mains sur la tête !', 'Les téléphones par terre ! On se calme !', 'Personne ne sort ! À terre !'],
  joGuard: ['Toi, le vigile ! Les mains en l’air !', 'Le vigile, à genoux ! Tout de suite !', 'Fais pas le héros, toi. À terre !'],
  joClerk: ['Pose ce fusil ! Doucement !', 'Lâche ça ou je t’allume !', 'Les mains sur le comptoir !'],
  joCopsComing: ['Les flics arrivent ! Faut sortir, maintenant !', 'J’entends les sirènes ! Magne-toi !', 'Ils sont devant ! On se tire !'],
  joOut: ['Dehors ! Cours !', 'On se casse, vite !', 'Allez, allez, allez !'],
  joWheelWait: ['Je reste au volant. Fais vite.', 'Je laisse tourner le moteur.', 'Je t’attends là. Pas d’héroïsme.', 'Moteur chaud. Je bouge pas.'],
  joPickup: ['Bouge pas, j’arrive avec la caisse !', 'Je viens te chercher !', 'J’arrive ! Prépare-toi à monter !'],
  joGetIn: ['Monte ! Monte !', 'Grimpe, vite !', 'Allez, monte, ils arrivent !', 'Dans la voiture, maintenant !'],
  joGetaway: ['Accroche-toi !', 'On décolle !', 'Ceinture ! Enfin, si t’as le temps.', 'C’est parti, je les sème !'],
  joWaiting: ['Tu fais quoi, là-dedans ?', 'Je vais finir par prendre une amende…', 'Le moteur tourne, Nicolito. L’essence aussi.'],
  // Nicolito at Jo's shoulder, she played (systems/partner.js, U).
  joFollowNico: ['Je te suis, Jo.', 'Vas-y, je colle.', 'Derrière toi.'],
  joHoldNico: ['Je bouge pas.', 'J’attends là. Fais pas de bêtise.', 'Ok, je garde la position.'],
  joInNico: ['Je monte.', 'Roule, Jo.', 'C’est toi qui conduis ? Bon.'],
  joPillionNico: ['Je monte derrière. Doucement.', 'Accroche-toi, enfin, je m’accroche.'],
  joWaitNico: ['Hé ! Attends-moi !', 'Jo ! Je suis pas monté !', 'Sympa. Je vais à pied.'],
  joCombatNico: ['Je te couvre !', 'Baisse la tête, Jo !', 'Ça chauffe ! Je tire !', 'À couvert !'],
  joKillNico: ['Un de moins.', 'Il bougera plus.', 'Touché.'],
  joDownNico: ['Je suis touché ! Jo !', 'Aïe… je saigne… aide-moi…', 'Ils m’ont eu… relève-moi…'],
  joUpNico: ['Merci, Jo. Je te dois une bière.', 'Ça pique. On continue.', 'Pas un mot à Lulu.'],
  joHitNico: ['Aïe !', 'Je suis touché, ça va !', 'Ils me visent !'],
  joFFNico: ['Eh ! C’est moi, Jo !', 'Tu vises qui, là ?!', 'Range ça ! Je suis de ton côté !'],
  joQuitNico: ['Tu me tires dessus ? Je rentre.', 'Débrouille-toi toute seule, Jo.'],
  joDriveByNico: ['Je les arrose !', 'Tiens-la droite, je tire !', 'Plus près !'],
  joCrashNico: ['Ma nuque !', 'Doucement, Jo !', 'Regarde devant !'],
  joBurnNico: ['Ça crame ! Dehors !', 'Sors, ça va péter !'],
  joDiveNico: ['Joli plongeon, Jo !', 'Couchée ! Bien vu.'],
  joRiverNico: ['Elle est gelée ! Je nage vers le quai, on se retrouve en haut.', 'T’es malade, Jo ! Je sors par l’échelle.'],
  joChatNico: ['Tu crois que Lulu nous paie assez ?', 'Corbas, plus jamais. Plutôt crever.', 'Le Baron, il va finir par nous trouver.', 'Une Praluline ? Non ? Tant pis.'],
  joWantedNico: ['Les flics ! On se tire !', 'Ça sent les gyrophares.', 'Bravo. On est repérés.'],
  joLostNico: ['On les a semés.', 'C’est bon, plus personne.', 'Ouf. On se fait oublier.'],
  // Night clubs (nightlife.js): the bouncer, the queue, the floor.
  clubOk: ['C’est bon, entre.', 'Vas-y. Bonne soirée.', 'Le poignet. Voilà, amuse-toi.', 'Entre. Et pas d’embrouille.'],
  clubBack: ['T’as le tampon, rentre.', 'Re. Vas-y.', 'Toi, je te connais. Entre.'],
  clubNoCops: ['Pas ce soir. T’as les flics au cul, ça se voit.', 'Non. J’entends les sirènes d’ici, tu vas voir ailleurs.', 'Les gyrophares, c’est pour toi ? Alors c’est non.'],
  clubNoMask: ['Enlève ta cagoule. Ici on voit les visages.', 'Avec ça sur la tête ? Tu rêves.', 'La cagoule, non. Personne rentre masqué.'],
  clubNoGun: ['Range ça tout de suite.', 'Avec un flingue à la main ? Dégage.', 'On rentre pas armé. Range ça et va-t’en.'],
  clubNoBlood: ['T’as vu ta tête ? T’es plein de sang. Rentre chez toi.', 'Pas dans cet état. Va te nettoyer.', 'Non. Tu saignes sur mes chaussures.'],
  clubNoDrunk: ['T’as assez bu pour ce soir.', 'Tu tiens plus debout. Non.', 'Rentre te coucher, va.'],
  clubNoMoney: ['L’entrée, c’est payant. Reviens avec des sous.', 'Pas d’argent, pas d’entrée.', 'Ici c’est pas la soupe populaire.'],
  clubRefuse: ['Pas ce soir.', 'Non. Suivant.', 'Toi, tu rentres pas.', 'Désolé, c’est complet pour toi.'],
  clubMoan: ['N’importe quoi…', 'Sérieux ? J’ai fait la queue une heure !', 'Il se prend pour qui, lui ?', 'De toute façon elle est nulle, cette boîte.'],
  clubOut: ['On va manger un kebab ?', 'Il est quelle heure ? Oh non…', 'Trop bien, ce soir !', 'Qui conduit ? Pas moi.', 'J’ai perdu ma veste…'],
  clubCheer: ['Ouaiiis !', 'Vas-y, vas-y !', 'Allez la piste !', 'Encore !'],
  joClub: ['Ça fait des années que j’ai pas dansé.', 'Paie-moi un verre, au moins.', 'La musique est trop forte, j’entends rien !', 'Si le Baron nous voyait…'],
  joDance: ['Allez, montre-moi ce que tu sais faire.', 'C’est parti !', 'Tu danses ? Toi ?', 'Suis le rythme, Nicolito.'],
  joDanceGood: ['Pas mal, Nicolito. Pas mal du tout.', 'T’as appris où, à danser comme ça ?', 'Ok, je retire ce que j’ai dit.'],
  joDanceBad: ['On dirait un frigo qui danse.', 'C’était… courageux.', 'Laisse, je danse pour deux.'],
  joClubNico: ['Paie-moi un verre, Jo.', 'La musique est trop forte !', 'Si le Baron nous voyait…'],
  joDanceNico: ['Vas-y, Jo, montre-leur.', 'C’est parti !'],
  joDanceGoodNico: ['T’as appris où, à danser comme ça ?', 'Pas mal, Jo.'],
  joDanceBadNico: ['On dirait un frigo qui danse, Jo.', 'C’était… courageux.'],
  tramCheck: ['Bonjour, contrôle des titres de transport.', 'Contrôle TCL, votre titre s’il vous plaît.', 'Titres de transport, s’il vous plaît.'],
  tramCheckOk: ['C’est bon, merci. Bonne journée.', 'Merci, monsieur.', 'Parfait, bon trajet.'],
  tramFine: ['Pas de ticket ? Ce sera une amende, monsieur.', 'Sans titre de transport, c’est l’amende.', 'Vous voyagez sans ticket. On va régler ça.'],
  tramFineBroke: ['Pas de quoi payer ? Vos papiers, on vous l’enverra chez vous.', 'On relève votre identité. Vous recevrez l’amende.'],
  tramGetOff: ['Pardon, je descends !', 'Excusez-moi…', 'Je descends ici.'],
  joTram: ['Le tram, avec toi ? C’est presque romantique.', 'T’as pris un ticket, au moins ?', 'Si les contrôleurs montent, je te connais pas.'],
  joTramNico: ['T’as pris un ticket, Jo ?', 'On fait le tour de la ville en tram ?'],
  joTramFine: ['Bravo. Le roi de la praline se fait choper sans ticket.', 'Soixante euros… T’aurais pu payer le ticket.'],
  joTramFineNico: ['Soixante euros… T’aurais pu payer le ticket, Jo.'],
  joDriveNico: ['Pousse-toi, je conduis.', 'Change de place, Jo.'],
  joWheelNico: ['Tiens, il est à toi.', 'Vas-y, conduis.'],
  joPullNico: ['Attends, je me range.', 'Deux secondes, je me gare.'],
  joThereNico: ['On y est.', 'Terminus.', 'C’est ici. Je laisse tourner.'],
  joChaseNico: ['Accroche-toi !', 'Ils nous lâchent pas, tire !', 'Je grille le feu !'],
  joDrivingNico: ['Lyon le soir, quand même…', 'Mets un peu de musique.'],
  joNoBikeNico: ['Sur ce truc ? Conduis, toi.'],
  joStuckNico: ['On est coincés. Prends le volant.'],
  joStopFirstNico: ['Arrête-toi d’abord !', 'Freine, et on échange.'],
  joAimedNico: ['Baisse ton flingue, Jo.', 'Pas dans ma direction.'],
  joBumpNico: ['Doucement, c’est moi.', 'Tu me marches dessus, Jo.'],
  joShopNico: ['Je garde la porte.', 'Je reste à l’entrée.'],
  joFloorNico: ['Tout le monde à terre !', 'À genoux ! Les mains sur la tête !', 'Personne ne bouge !'],
  joGuardNico: ['Toi, le vigile ! Les mains en l’air !', 'Fais pas le héros. À terre !'],
  joClerkNico: ['Pose ce fusil ! Doucement !', 'Les mains sur le comptoir !'],
  joCopsComingNico: ['Les flics arrivent ! Faut sortir !', 'J’entends les sirènes, Jo !'],
  joOutNico: ['Dehors ! Cours !', 'On se casse !'],
  joWheelWaitNico: ['Je reste au volant. Fais vite, Jo.', 'Moteur chaud. Je bouge pas.'],
  joPickupNico: ['Bouge pas, j’arrive !', 'Je viens te chercher !'],
  joGetInNico: ['Monte ! Monte !', 'Grimpe, vite !', 'Dans la voiture, Jo !'],
  joGetawayNico: ['Accroche-toi !', 'On décolle !', 'C’est parti, je les sème !'],
  joWaitingNico: ['Tu fais quoi, là-dedans ?', 'Le moteur tourne, Jo.'],
  quietHuh: ['C’était quoi, ça ?', 'Hein ? Vous avez entendu ?', 'Bizarre, ce bruit…', 'Qu’est-ce qui se passe là-bas ?'],
  panic: ['Au secours !', 'Appelez la police !', 'Il est fou !', 'Courez !'],
  fightCheer: ['Vas-y, frappe !', 'Baston !', 'Oh là là, il l’a allumé !', 'Arrêtez, arrêtez !', 'Quelqu’un appelle les flics !', 'Encore, encore !', 'Séparez-les !'],
  film: ['Oh la vache !', 'Je filme, je filme !', 'Ça va finir sur les réseaux…', 'T’as vu ça ?!', 'Mais il est malade !'],
  gunSeen: ['Il est armé !', 'Attention, il a une arme !', 'Oh non… il a un flingue.', 'On s’en va, vite !', 'Range ça, t’es fou ?'],
  hurt: ['Aidez-moi…', 'J’ai mal…', 'Appelez une ambulance !', 'Je saigne…', 'Pitié… aidez-moi…'],
  jacked: ['Hé ! Ma voiture !', 'Au voleur !', 'Lâchez-moi !', 'Rendez-moi ma voiture !', 'Non, non, prenez-la !'],
  rage: ['T’as vu ce que t’as fait à ma voiture ?!', 'Descends de là !', 'Espèce de chauffard !', 'Viens là, toi !', 'Tu vas me la payer !', 'Elle avait trois mois, cette voiture !'],
  phone: ['Allô ? Oui, j’arrive…', 'Allô maman ?', 'Je te rappelle !', 'Non, je suis rue de la Ré.'],
};

// Who is speaking, named by what they say ([man, woman]); anyone else is a
// passer-by, a driver when the line is a driver's.
const ROLES = [
  [/^beggar/, ['Mendiant', 'Mendiante']], [/^chestnut/, ['Marchand de marrons', 'Marchande de marrons']],
  [/^warden/, ['Agent de stationnement', 'Agente de stationnement']], [/^waiter/, ['Serveur', 'Serveuse']],
  [/^busk/, ['Musicien', 'Musicienne']], [/^medic/, ['Secouriste', 'Secouriste']], [/^binmen/, ['Éboueur', 'Éboueuse']],
  [/^protest/, ['Manifestant', 'Manifestante']], [/^pizza/, ['Livreur', 'Livreuse']], [/^tow/, ['Dépanneur', 'Dépanneuse']],
  [/^drunk/, ['Fêtard', 'Fêtarde']], [/^race/, ['Pilote', 'Pilote']], [/^skate(Bail)$/, ['Skateur', 'Skateuse']],
  [/^petanque/, ['Joueur de pétanque', 'Joueuse de pétanque']], [/^clerk/, ['Commerçant', 'Commerçante']],
  [/^guard/, ['Vigile', 'Vigile']], [/^pigeonFeed|^pigeonScared/, ['Ami des pigeons', 'Amie des pigeons']],
  [/^pram(Thanks|Bump|Hit|Ok)$/, ['Papa', 'Maman']], [/^couple/, ['Amoureux', 'Amoureuse']],
  [/^(stopDriver|stopGiveUp|rage|jacked|carOwner|carBack|roofDriver|argue|parkHoot|hootBack|honk|carjacked)$/, ['Conducteur', 'Conductrice']],
  [/^hostage$/, ['Otage', 'Otage']], [/^market/, ['Marchand', 'Marchande']],
];
const MAX = 3;

// What kind of voice a line is said in (the rest: plain talk).
const MOODS = [
  [/^(copHit|downedHit|downedMoan|downedDragged|bumpDown|legShot|shoved|grabbed|drunkFall|skateBail|hurt|disarmed|petanqueKick|grabFail|joDown|joHit|joDownNico|joHitNico)$/, 'hurt'],
  [/^(gasCough)$/, 'cough'],
  [/^(hostage|bodyFound|bloodSeen|nearMiss|protestScatter|pigeonScared|splashed|splashedAny|bootSeen|mugged|carjacked|panic|clerkGun|marketRobbed)$/, 'oh'],
  [/^(copDown|copDrag|downedDefy|knifeOut|bump|rage|jacked|carOwner|raceDare|binmenHey|wardenYou|argue|honk|hootBack|stopGotYou|pickCaught|chaseGo|stopFlee|idRun|maskCop|pickCop|bloodCop|copHostage|joChase|joChaseNico)$/, 'hey'],
  [/^(drunk|raceWon|greetFriend|pramCoo|petanqueGood|petanqueCarreau|joLost|joLostNico)$/, 'laugh'],
];
const moodCache = new Map();
function moodOf(kind) {
  let m = moodCache.get(kind);
  if (!m) { m = 'talk'; for (const [re, k] of MOODS) if (re.test(kind)) { m = k; break; } moodCache.set(kind, m); }
  return m;
}

export function speakerOf(game, who, kind) {
  if (who === game.player) return game.partner && game.partner.as ? ['Jo', SPEAKER_COLORS.Jo] : ['Nicolito', SPEAKER_COLORS.Nicolito];
  const f = !!(who.outfit && who.outfit.female);
  if (who.cop || who.swat) return [who.swat ? 'GIGN' : f ? 'Policière' : 'Policier', COP_COLOR];
  if (who.speaker) return [who.speaker, SPEAKER_COLORS[who.speaker] || CROWD_COLOR];
  if (typeof kind === 'string') for (const [re, names] of ROLES) if (re.test(kind)) return [names[f ? 1 : 0], CROWD_COLOR];
  return [f ? 'Passante' : 'Passant', CROWD_COLOR];
}

export class SpeechSystem {
  constructor(game) {
    this.game = game;
    this.items = [];
    this.globalCd = 0;
  }

  // who: a ped (has x, z). kind: a key of LINES, or text.
  say(who, kind, opts = {}) {
    if (!who || who.dead || who.removed) return false;
    const g = this.game, now = g.time, pl = g.player;
    const d = Math.hypot(who.x - pl.x, who.z - pl.z);
    // (indoors: only those in the room with him, not the street outside)
    if (d > 40 || (g.interior && Math.abs(who.x - g.interior.B.ox) > 80)) return false;
    if (!opts.force && ((who.sayAt || -99) > now - (opts.cd ?? 7) || this.globalCd > 0)) return false;
    const pool = LINES[kind];
    const text = pool ? rand.pick(pool) : kind;
    who.sayAt = now;
    this.globalCd = opts.gap ?? 0.6;
    const life = opts.dur ?? Math.min(5, 2.2 + text.length * 0.055);
    // (heard from afar: only what is shouted at him or near him gets a
    // caption; the chatter of the crowd further off is a murmur)
    const shown = d < 22 || (opts.force && d < 34);
    if (shown && g.hud) {
      const [name, color] = speakerOf(g, who, pool ? kind : null);
      g.hud.line(name, text, color, life, d > 14);
    }
    this.items.push({ who, life });
    if (this.items.length > MAX * 4) this.items.shift();
    // The voice: a cry, a laugh, a cough by what is said, else a murmur of
    // French under the caption (the player's own lines stay silent).
    if (who !== pl) {
      const fem = who.outfit && who.outfit.female, mood = pool ? moodOf(kind) : 'talk';
      if (!g.audio.vocal(mood, fem, who.x, who.z, 1, who) && mood === 'talk') g.audio.babble(fem, 1 - d / 30);
    }
    if (d < 7 && who !== pl) pl.glanceAt(who.x, who.z, 1.8);
    return true;
  }

  update(dt) {
    this.globalCd -= dt;
    for (let i = this.items.length - 1; i >= 0; i--) if ((this.items[i].life -= dt) <= 0) this.items.splice(i, 1);
  }
}
