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
