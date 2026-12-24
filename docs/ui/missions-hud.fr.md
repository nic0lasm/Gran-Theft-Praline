# Missions sur l'interface

*English version: [missions-hud.md](missions-hud.md)*

Les règles et données des missions sont celles du fil Missions (ADR-0014, `GTPMissionSubsystem.h`).
L'interface dessine ce que le sous-système expose et ne contient aucune logique de mission
(`GTPHudMissions.cpp`). Le fichier ne compile rien si `GTPMissionSubsystem.h` est absent et ne fait
rien avec `-Missions=0`.

- **Cartes** : marqueurs de départ en losanges sur la mini-carte et la grande carte (jaune disponible,
  gris sinon), rafraîchis deux fois par seconde (`GetStartMarkers` alloue) ; le point de passage courant
  en bleu clair (sur l'anneau de la mini-carte hors de portée) et le **GPS vers lui**, posé quand il
  change et effacé avec lui (une destination choisie par le joueur est laissée jusqu'à ce qu'un point de
  passage la remplace).
- **Dans la rue** : un losange et les mètres restants au-dessus du lieu où aller (bleu) et des départs à moins de 90 m
  (jaune, avec leur titre).
- **Objectif** en haut au centre pendant la mission (clé des tables de mission, texte dans `GTPStringTable.h`), avec le
  temps restant quand il compte. Retour arrière ou croix gauche, deux fois en trois secondes, abandonne.
- **Invite de départ** sur un marqueur disponible : « Commencer : <titre> », de quoi il s'agit, et « E / croix droite :
  commencer », en haut au centre, là où vient ensuite l'objectif : en bas, elle cachait les jambes du héros.
- **Carte de résultat**, sous le bord haut, qui part seule (6 s pour un succès, 15 s pour un échec, alors abandonné) : succès avec la récompense (« Mission accomplie : +150 € »), Entrée ou A
  continue ; échec avec la raison (`mission.fail.<raison>`), Entrée ou A réessaie, Retour arrière ou B
  abandonne.
- Textes : les lignes de `Content/Data/Missions/strings.tsv` sont dans la table de chaînes (un test
  vérifie les deux langues) ; les nouveaux textes de mission passent par le fil interface en une passe.

« Vous êtes mort » attend 1,8 s, le temps de voir le héros tomber ; les touches de la carte ne répondent qu'avec elle.

Taille des textes (1080p, hauteur de ligne) : 30 px pour un titre, 25 pour ce dont il s'agit, 22 pour les touches, 40
pour un résultat ; ils ne rétrécissent plus sous 810 lignes. Un texte trop long passe à la ligne, et le panneau grandit
avec ses lignes : aucune n'en recouvre une autre. Les tailles d'avant étaient des échelles de la police du moteur, 11 à
16 px : illisibles dans une fenêtre de navigateur (images du 24/12).

Argent (HUD) : voir `GTPHudMoney.cpp`, le solde en haut à droite sous les étoiles de la police avec un flash +/-, lu dans `UGTPWalletSubsystem::GetMoney`.
