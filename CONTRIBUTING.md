# Contributing

*French version: [CONTRIBUTING.fr.md](CONTRIBUTING.fr.md).*

Thank you for looking. This is a personal, non-commercial project, run by one
person, so answers may take a while. The direction is set in the
[roadmap](production/roadmap.md): **one game, on Unreal, made good on a small
loop before it grows.** The web version is frozen.

## Where help is most useful

| You have | You can |
| ---- | ---- |
| Five minutes and you know Lyon | Report a wrong shop, building, street or sign: [city error](https://github.com/nic0lasm/Gran-Theft-Praline/issues/new?template=city-error.yml) |
| A computer and a browser | Run the web version (below) and report a crash or a place where the player stays stuck: [bug](https://github.com/nic0lasm/Gran-Theft-Praline/issues/new?template=bug.yml) |
| A Mac with Apple Silicon | Try [version 0.3.0](docs/releases/0.3.md) and say how it runs |
| A C++ compiler, no Unreal | Work on the rules of the police, the traffic or the driving: they are tested outside the engine (below) |
| Unreal Engine 5.8 on Windows | Passers-by, traffic and police behaviour, and what they cost the graphics card: see [where it stands](README.md#where-it-stands). Open an issue first |
| An eye for licences | Check the credits in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [assets/SOURCES.md](assets/SOURCES.md). A missing credit is a defect |

Not now: new activities, a bigger city, more interiors, new web features. They
wait until the [last step](production/roadmap.md#4-the-steps) is accepted.

## Run the web version

Needs [Git LFS](https://git-lfs.com/), Node.js 20 or later, and Chrome or Edge
on a computer with a graphics card.

```sh
git lfs install
git clone https://github.com/nic0lasm/Gran-Theft-Praline.git
cd Gran-Theft-Praline/web
npm install
npm run dev        # http://localhost:5173
```

About 200 MB of models and sounds come with the clone. The photographed
façades (2.7 GB) do not: the game draws its own without them. Fetch them only
if you work on them, with `sh tools/facades/fetch.sh` from the root of the
repository.

## Test the rules without Unreal

The decisions of the police, the traffic, the driving and the combat are plain
C++ headers. Each has a small test, for example the wanted stars:

```sh
g++ -O2 -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public \
  tools/vehicles/wanted_sim/wanted_test.cpp -o wanted_test && ./wanted_test
```

The full list, with the exact commands, is in
[`.github/workflows/ci.yml`](.github/workflows/ci.yml). The tools that build
the city are in Python:

```sh
pip install -r tools/city/requirements.txt
python -I -m unittest discover -s tools/city/tests
```

The latest Unreal code is ahead of `main`, on
[`feat/assis-vivants`](https://github.com/nic0lasm/Gran-Theft-Praline/tree/feat/assis-vivants) (passers-by, combat,
activities) and
[`fix/habitacle-et-contournements`](https://github.com/nic0lasm/Gran-Theft-Praline/tree/fix/habitacle-et-contournements)
(driving, traffic, police cars). The dressed map and Epic's content are not in
Git, so a clone does not rebuild the exact game.

## Proposing a change

1. **Open an issue first.** It avoids work that does not fit the current step.
2. One subject per pull request, on a branch named `feat/<topic>` or
   `fix/<topic>`.
3. Say what the player will see that is different, and how you checked it.
4. Code and identifiers in English. Documentation in both languages when you
   can (`file.md` and `file.fr.md`); one is enough to start.

**A known obstacle:** the *Provenance check* of the continuous integration
only accepts commits made under the project's own identity. It will be red on
a pull request from anybody else, whatever its quality. This is not your
fault; the other checks are the ones to look at.

## What may be added

- **Never:** content from another game, logos or trademark artwork, real
  people, Epic's content or Megascans (their licence forbids publishing them
  here), passwords or keys.
- **Assets:** CC0, CC BY with its credit, or your own work. Add the row in
  [assets/SOURCES.md](assets/SOURCES.md) in the same change: origin, link,
  licence.
- **City data:** IGN, Métropole de Lyon and OpenStreetMap. Do not copy from
  Google Maps, Google Earth or Street View.
- **Binary files** go through Git LFS ([rules](docs/project/git-lfs.md)).

By proposing a change you agree that your code and text are published under the
[MIT licence](LICENSE) of the project.

## Reusing this project

The MIT licence covers the code and the documentation. **It does not cover the
data and the assets.** The main ones to watch:

| What | Licence | What it asks |
| ---- | ---- | ---- |
| `web/src/world/osm*.json` and any table drawn from OpenStreetMap | ODbL 1.0 | Credit OpenStreetMap contributors, share the adapted database alike |
| Data from IGN and Métropole de Lyon | Licence Ouverte 2.0 | Credit the source and its date |
| Some photographed façades (`assets/geo/processed/photos/`) | CC BY-SA 4.0 | Credit the photographers, share alike |
| Music of the web version | CC BY 4.0 | Credit Kevin MacLeod |
| Shop names and simplified signs | Belong to their owners | Not licensed by this project |

The complete list is in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
