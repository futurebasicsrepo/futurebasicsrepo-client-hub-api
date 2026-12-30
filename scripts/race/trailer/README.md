# The City Circuit film

A 43-second trailer, shot in the game itself: widescreen (1920 × 1080, 2.39:1 inside black bars) and upright (1080 × 1920), 24 frames a second.

| File | What it does |
|---|---|
| `shots.mjs` | Every shot: the city, the weather, the car, and where the camera goes. `fov` is for widescreen, `tall` for upright |
| `rig.mjs` | Shoots one set. Holds the game's clock and draws a frame at a time, with its own lens: focus, handheld shake, slow motion |
| `edit.mjs` | The cut: which shot, for how long |
| `cards.mjs` | The words and the title |
| `vo.py`, `score.py`, `sfx.mjs`, `mix.py` | The narrator, the music, the engines (the game's own `sound.js`), and the mix |
| `cut.mjs` | Grades the shots and puts the film together |
| `tile.cjs` | The picture a shared link shows |

Run it from an empty folder, with a hub running. Needs Playwright, ffmpeg, FluidSynth with the FluidR3 GM soundfont (MIT licence), and Python with
`numpy scipy mido soundfile kokoro-onnx`.

1. `node …/rig.mjs phl --base http://127.0.0.1:3000 [--wide]` for each set in `shots.mjs` (`--s 0.25 --every 13` for a quick look)
2. `python vo.py <kokoro.onnx> <voices.bin>`, `python score.py`, `node sfx.mjs`, `python mix.py`
3. `node cards.mjs [--wide]`, then `node cut.mjs [--wide]`

A full render is about 900 frames for each shape: 15 to 30 minutes on four cores. Look at a few frames of every shot before cutting. Rival cars are ours
and invented, but the orange one is kept out of close shots, as it could be taken for a real team's.
