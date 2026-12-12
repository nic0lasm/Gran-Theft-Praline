# Web game sound

- `sfx/` short one-shots and loops (mono Opus 64 kb/s), grouped by name: `gun-pistol-1.ogg`, `gun-pistol-2.ogg`… are variants of the group `gun-pistol`. Decoded at 32 kHz once the game is idle (`web/src/audio/bank.js`).
- `beds/` stereo ambience beds (Opus 64 kb/s), streamed and crossfaded by `web/src/audio/soundscape.js`.
- `music/<station>/` radio stations and `music/score/` title, chase and mission music, streamed (`web/src/systems/radio.js`, `web/src/audio/score.js`).
- `credits.json` author, title, licence and link of every file.

Everything here is rebuilt by `python3 tools/audio/web/prep.py --cache <folder>` from `tools/audio/web/sources.json` (Freesound ids, cut points, loudness) and `tools/audio/web/music.json` (stations and tracks). Only CC0 and CC BY sources are accepted; the script refuses anything else. CC BY credits are in `THIRD_PARTY_NOTICES.md`.
