# Contribuer

*Version anglaise : [CONTRIBUTING.md](CONTRIBUTING.md).*

Merci de votre intérêt. C'est un projet personnel et non commercial, tenu par
une seule personne : les réponses peuvent prendre du temps. La direction est
fixée par la [feuille de route](production/roadmap.fr.md) : **un seul jeu, sur
Unreal, réussi sur une petite boucle avant de grandir.** La version web est
gelée.

## Où l'aide sert le plus

| Vous avez | Vous pouvez |
| ---- | ---- |
| Cinq minutes et vous connaissez Lyon | Signaler une boutique, un immeuble, une rue ou une enseigne fausse : [erreur dans la ville](https://github.com/nic0lasm/Gran-Theft-Praline/issues/new?template=city-error.yml) |
| Un ordinateur et un navigateur | Lancer la version web (plus bas) et signaler un plantage ou un endroit où le joueur reste coincé : [bug](https://github.com/nic0lasm/Gran-Theft-Praline/issues/new?template=bug.yml) |
| Un Mac Apple Silicon | Essayer la [version 0.3.0](docs/releases/0.3.fr.md) et dire comment elle tourne |
| Un compilateur C++, sans Unreal | Travailler les règles de la police, de la circulation ou de la conduite : elles sont testées hors du moteur (plus bas) |
| Unreal Engine 5.8 sous Windows | Le comportement des passants, de la circulation et de la police, et ce qu'ils coûtent à la carte graphique : voir [où on en est](README.fr.md#où-on-en-est). Ouvrez d'abord une issue |
| L'œil pour les licences | Vérifier les crédits dans [THIRD_PARTY_NOTICES.fr.md](THIRD_PARTY_NOTICES.fr.md) et [assets/SOURCES.md](assets/SOURCES.md). Un crédit manquant est un défaut |

Pas maintenant : nouvelles activités, ville plus grande, autres intérieurs,
nouvelles fonctions web. Cela attend que la
[dernière étape](production/roadmap.fr.md#4-les-étapes) soit acceptée.

## Lancer la version web

Il faut [Git LFS](https://git-lfs.com/), Node.js 20 ou plus récent, et Chrome
ou Edge sur un ordinateur avec une carte graphique.

```sh
git lfs install
git clone https://github.com/nic0lasm/Gran-Theft-Praline.git
cd Gran-Theft-Praline/web
npm install
npm run dev        # http://localhost:5173
```

Environ 200 Mo de modèles et de sons viennent avec la copie. Les façades
photographiées (2,7 Go) n'en font pas partie : sans elles, le jeu dessine les
siennes. Ne les récupérez que pour travailler dessus, avec
`sh tools/facades/fetch.sh` depuis la racine du dépôt.

## Tester les règles sans Unreal

Les décisions de la police, de la circulation, de la conduite et du combat
sont de simples en-têtes C++. Chacune a un petit test, par exemple les étoiles
de recherche :

```sh
g++ -O2 -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public \
  tools/vehicles/wanted_sim/wanted_test.cpp -o wanted_test && ./wanted_test
```

La liste complète, avec les commandes exactes, est dans
[`.github/workflows/ci.yml`](.github/workflows/ci.yml). Les outils qui
construisent la ville sont en Python :

```sh
pip install -r tools/city/requirements.txt
python -I -m unittest discover -s tools/city/tests
```

Le dernier code Unreal est en avance sur `main`, sur
[`feat/assis-vivants`](https://github.com/nic0lasm/Gran-Theft-Praline/tree/feat/assis-vivants) (passants, combat, petits
boulots) et
[`fix/habitacle-et-contournements`](https://github.com/nic0lasm/Gran-Theft-Praline/tree/fix/habitacle-et-contournements)
(conduite, circulation, voitures de police). La carte habillée et les contenus
d'Epic ne sont pas dans Git : une copie du dépôt ne reconstruit donc pas le
jeu exact.

## Proposer un changement

1. **Ouvrez d'abord une issue.** Cela évite un travail hors de l'étape en
   cours.
2. Un sujet par pull request, sur une branche `feat/<sujet>` ou
   `fix/<sujet>`.
3. Dites ce que le joueur verra de différent, et comment vous l'avez vérifié.
4. Code et identifiants en anglais. Documentation dans les deux langues si
   possible (`fichier.md` et `fichier.fr.md`) ; une seule suffit pour
   commencer.

**Un obstacle connu :** le contrôle *Provenance check* de l'intégration
continue n'accepte que les commits faits sous l'identité du projet. Il sera
rouge sur la pull request de toute autre personne, quelle que soit sa qualité.
Ce n'est pas votre faute ; ce sont les autres contrôles qu'il faut regarder.

## Ce qu'on peut ajouter

- **Jamais :** du contenu d'un autre jeu, des logos ou des dessins de marques,
  de vraies personnes, les contenus d'Epic ou Megascans (leur licence interdit
  de les publier ici), des mots de passe ou des clés.
- **Assets :** CC0, CC BY avec son crédit, ou votre propre travail. Ajoutez la
  ligne dans [assets/SOURCES.md](assets/SOURCES.md) dans le même changement :
  origine, lien, licence.
- **Données de la ville :** IGN, Métropole de Lyon et OpenStreetMap. Ne copiez
  rien de Google Maps, Google Earth ou Street View.
- **Les fichiers binaires** passent par Git LFS
  ([règles](docs/project/git-lfs.fr.md)).

En proposant un changement, vous acceptez que votre code et vos textes soient
publiés sous la [licence MIT](LICENSE) du projet.

## Réutiliser ce projet

La licence MIT couvre le code et la documentation. **Elle ne couvre ni les
données ni les assets.** Les principaux à surveiller :

| Quoi | Licence | Ce qu'elle demande |
| ---- | ---- | ---- |
| `web/src/world/osm*.json` et toute table tirée d'OpenStreetMap | ODbL 1.0 | Créditer les contributeurs d'OpenStreetMap, partager la base adaptée à l'identique |
| Données de l'IGN et de la Métropole de Lyon | Licence Ouverte 2.0 | Citer la source et sa date |
| Une partie des façades photographiées (`assets/geo/processed/photos/`) | CC BY-SA 4.0 | Créditer les photographes, partager à l'identique |
| Musique de la version web | CC BY 4.0 | Créditer Kevin MacLeod |
| Noms de boutiques et enseignes simplifiées | À leurs propriétaires | Pas de licence donnée par ce projet |

La liste complète est dans [THIRD_PARTY_NOTICES.fr.md](THIRD_PARTY_NOTICES.fr.md).
