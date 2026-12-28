# The street's trees, surfaces and objects

Every city shares these files in `src/race/real/`. They are made from scans that Poly Haven (polyhaven.com) and ambientCG (ambientcg.com) give
to the public domain (CC0): no credit is owed and they may be used commercially.

| File | What it is | Made from |
|---|---|---|
| `walls.jpg`, `walls-n.jpg` | Six wall surfaces one under another (plaster, brick, weathered stone, cast concrete, granite, water streaks), and their relief | `scans.mjs walls` |
| `road-cracks.jpg` | Cracked asphalt, laid over the road in stretches | `scans.mjs walls` |
| `tree-street.webp`, `tree-broad.webp`, and `-n` for each | Two trees seen from eight sides, and which way their leaves face | `trees.py`, then `scans.mjs trees` |
| `street.glb` | A lantern post, a hydrant, a bench, a planter and its shrub, cut down for a phone | `props.py`, then gltf-transform |

## The steps

They need Blender 4.2 LTS and a folder of your own to work in (about 430 MB of downloads).

```sh
node scripts/race/street/scans.mjs fetch work
node scripts/race/street/scans.mjs walls work

mkdir -p work/bake       # eight views of each tree, about six minutes in all
blender -b --python scripts/race/street/trees.py -- work/models/tree_small_02/tree_small_02.gltf work/bake/a 640 8 all 2 40
blender -b --python scripts/race/street/trees.py -- work/models/jacaranda_tree/jacaranda_tree.gltf work/bake/b 640 8 all 0 40
node scripts/race/street/scans.mjs trees work

blender -b --python scripts/race/street/props.py -- work/models "$PWD/work/props.glb"
npx @gltf-transform/cli webp work/props.glb a.glb --quality 72 && npx @gltf-transform/cli prune a.glb b.glb \
  && npx @gltf-transform/cli weld b.glb c.glb && npx @gltf-transform/cli quantize c.glb src/race/real/street.glb
```

- `trees.py` thickens the street tree: its leaves and twigs again twice, turned about the crown. The number before the last is how many times.
- If a tree is changed, `street.js` needs how much of the picture's height it fills (`KINDS`): `height / (size * 0.8)` from the `.json` that
  `trees.py` writes beside the views.
