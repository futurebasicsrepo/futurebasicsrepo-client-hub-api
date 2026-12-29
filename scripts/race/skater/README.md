# The skater's model

`src/race/real/skater.glb` is the person on the board in the skate run: a body with a skeleton, skin, a tee, trousers, trainers and a
beanie. It is built, not drawn by hand, from MakeHuman's free body and its CC0 system assets, so it can be rebuilt or changed.

## What it is made from

- **Blender 4.2 LTS** (download.blender.org), run without a window.
- **MPFB 2**, MakeHuman's add-on for Blender (extensions.blender.org/add-ons/mpfb).
- **MakeHuman system assets, CC0** (`makehuman_system_assets_cc0.zip` from files.makehumancommunity.org): the skin
  `young_caucasian_male`, the clothes `male_casualsuit06` and `shoes05`, the low-poly eyes and `eyebrow001`.

Models made with MakeHuman and these assets are CC0: no credit is owed and they may be used commercially.

## The steps

```sh
blender -b --command extension install-file -r user_default -e add-on-mpfb.zip        # once
blender -b --python figure.py -- <assets> stage1.blend                                 # body, skeleton ("game_engine" rig), skin, clothes
node textures.mjs <assets> <textures>                                                  # our pictures for the outfit
blender -b stage1.blend --python dress.py -- <textures> skater-raw.glb stage2.blend    # dress, beanie, stand on the ground, export
npx @gltf-transform/cli dedup skater-raw.glb a.glb && npx @gltf-transform/cli prune a.glb b.glb --keep-attributes false \
  && npx @gltf-transform/cli weld b.glb c.glb && npx @gltf-transform/cli quantize c.glb skater.glb --quantize-weight 8
```

- `figure.py` fixes the body's shape first and keeps the joint helpers, so the skeleton is fitted to this body where it stands.
- `textures.mjs` turns the stock tee black with our wordmark, the denim into olive trousers, and takes the maker's pattern off the
  trainers; it also draws the beanie's knit. Everything is sized for a phone.
- `dress.py` cuts away the body the clothes cover, grows the beanie from the scalp, and exports with the skeleton.
- The last step packs positions and weights tightly (`KHR_mesh_quantization`, which three.js reads with no extra decoder).

The game needs the bones named in `FBSkate.BONES` (`src/race/skate.js`); a different figure with those names can be dropped in.

## The crew

The eight people of the story (`src/race/story.js`) are made the same way, each with a body, face, skin and hair of their own. They wear the
skater's clothes, so the game dyes them and lends them the same pictures; what is packed in each file is the shape, the skin, the brows and
the hair. `HIP` is how high the skater's hips are, which everybody is scaled to, as the moves are worked out for that.

```sh
for who in nia sal tasha dre mari june wes theo; do blender -b --python crew.py -- <assets> <out> $who x.glb; done        # which skin is seen
node crew-textures.mjs <assets> <out>                                                                                     # the pictures
for who in …; do HIP=0.978 blender -b --python crew.py -- <assets> <out> $who <out>/$who-raw.glb; done                    # the people
# then the same dedup, prune (--keep-attributes true), weld and quantize, to src/race/real/crew-$who.glb
```

Only what the clothes leave bare is kept of each skin; the rest of the picture is plain colour.

## The people on the street

Ten lighter people (`crowd.json` says who, and which of their clothes take a colour), for `src/race/crowd.js`:

```sh
blender -b --python crowd.py -- <assets> <out> <who>          # the body, dressed, about 3,150 triangles
MODULES=<node modules with gltf-transform> node crowd-atlas.mjs <assets> <out> <who...>     # one picture each, to src/race/real/walk-<who>.glb
```
