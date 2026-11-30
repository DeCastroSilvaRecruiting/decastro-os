# Blender bridge for De Castro OS

Make the app world's imagery in Blender and publish it to the live app in one click.

- **Models** in the `DCOS Models` collection export as `.glb` into `assets/models/`, with their position and turn in `assets/models/manifest.json`. The Nature Farm loads them into the 3D world.
- **Art** cameras in the `DCOS Art` collection, named after an art slot (`title.png`, `ws-learn.png`, `matthew.png` …), render at that slot's size into `assets/art/`. Art Studio then marks them as your art.
- **Publish** goes through git in your project folder, or straight to GitHub with a token.

## 1. Install the add-on (once)

1. Download `decastro_bridge.zip` from this folder: <https://github.com/DeCastroSilvaRecruiting/decastro-os/raw/main/blender/decastro_bridge.zip>
2. In Blender: **Edit › Preferences › Get Extensions**, open the **⌄** menu at the top right, **Install from Disk…**, pick the zip.
3. **Preferences › System › Network**: tick **Allow Online Access** (it reads the world layout from the live app and uploads with your token).

## 2. Connect it to the app (pick one)

**A. Project folder (recommended).** Clone `decastro-os` with GitHub Desktop (File › Clone repository). In **Preferences › Add-ons › De Castro OS Bridge**, set **Project folder** to that clone. Files are written there and published with git.

**B. Token only.** Create a fine-grained token on GitHub (Settings › Developer settings › Fine-grained tokens): repository access **only `decastro-os`**, permission **Contents: read and write**. Paste it into the add-on's **GitHub token**. Never give it access to `decastro-vault`.

## 3. Build the world

1. Press **N** in the 3D view, open the **De Castro OS** tab, click **Set up world layout**. You get markers for every stage bed, building and module (`@module-treasury`, `@stage-Idea` …) and a 48 m ground guide.
2. Scale: **1 Blender metre = 1 app unit**. The farmhouse sits at the origin and is about 2.5 m across; module buildings sit on a 7.5 m ring.
3. Model inside **DCOS Models**. Each top-level object is one model; parent the pieces of a building to an Empty to keep them together. Its name becomes the file name (`Olive Press` → `olive-press.glb`).
4. Place and turn it where it belongs: position and the turn around Z go to the manifest, so you can move it later and only re-export.
5. Keep it light, because it runs in a phone browser: aim for under 20,000 triangles per model.
6. Colour with the Principled BSDF **Base Color**, **Roughness**, **Metallic** and **Emission**, or with a Color Attribute. Image textures are sampled at each vertex, which suits the painted, low-poly look; add more geometry where you want more detail.
7. **Export + publish**. The live app updates in a few minutes.

To take a model out, set `"hide": true` for it in `assets/models/manifest.json` (or delete its entry and file).

## 3b. One click: the Franschhoek estate

**Build Franschhoek estate** (De Castro OS tab) rebuilds the whole farm as a Cape Dutch wine estate in the Franschhoek valley, laid out on the app's real positions:

| Model | What it is | In the app |
|---|---|---|
| `valley-terrain` | Flat valley floor, vineyard foothills, the mountain wall (highest to the south-east, open to the north-west) | replaces the ground and the hills |
| `vineyards` | About 1,000 trellised rows on the valley slopes, clear of the islands and bridges | replaces the built-in planting |
| `oak-trees` | Oaks round the werf and stone pines between the islands, kept off the walking routes | replaces the built-in planting |
| `manor` | Cape Dutch T-plan homestead: whitewash, thatch, holbol gables, green shutters, stoep | replaces the farmhouse |
| `wine-cellar` | Gabled cellar at the seed store | joins the farmhouse |
| `module-<workshop>` | A gabled cottage per workshop, a larger cellar for Procurement and Commerce | replaces each workshop building |
| `farm-dam` | The pond as a farm dam with reeds | replaces the pond |

In the app the replaced pieces are hidden and the new buildings take over their highlights, so the game still works. About 44,000 triangles in all.

For renders only (not sent to the app): extra subdivision and displacement, fynbos bushes scattered over the slopes, gravel farm roads, Cycles with a physical sky and late-afternoon sun from the north-west, and cameras named for the art slots (`title.png`, `ws-hq.png`, `ws-<workshop>.png`). Press **Render + publish** for the art, **Export + publish** for the world.

It is an artistic recreation: 1 Blender unit is about 10 real metres and the mountains are pulled in closer than in life. Run it again at any time; it removes its own previous build first. Your own objects are left alone.

## 3c. The real-world build queue (Art Studio)

Art Studio's **Real-world build** section walks every part of the world (the valley, the manor, each workshop building, each venture island) through concept art, a first 3D build and endless refinement passes. Each step gives you a prompt to paste into a Claude chat that is linked to your laptop with Blender open; Claude builds in your Blender and publishes.

Island models use the custom property `dcos_island = "<theme>"` (farm, atelier, course, port, generic). Build them on any `@island-N` marker; the exporter stores their place relative to that island, and the app stands a copy on every island of that theme, wherever the venture's island ends up.

## 4. Render art

1. **Add art camera** and pick the slot. The camera is sized to the slot (banners 1536×640, portraits 1024×1024).
2. Look through it (**Numpad 0**), frame the shot, light it.
3. **Render + publish**. Every camera in `DCOS Art` named after a slot renders; Art Studio shows them as **Your art**.

## 5. Batch runs without opening Blender

```
blender -b world.blend -P blender/render_cli.py -- --export --render --publish
blender -b world.blend -P blender/render_cli.py -- --render --slot title.png
blender -b -P blender/render_cli.py -- --franschhoek --export --render --publish
```

## 6. Let Claude build in your Blender (optional)

The third-party **Blender MCP** add-on lets Claude, in the Claude desktop app on the same computer, create and change objects in your open Blender scene. Set it up from <https://github.com/ahujasid/blender-mcp>, then ask Claude to model inside the `DCOS Models` collection and use this bridge to publish.

## Files

| File | What it is |
|---|---|
| `decastro_bridge/` | The add-on source (`__init__.py`, `blender_manifest.toml`) |
| `decastro_bridge.zip` | The same, ready to install |
| `render_cli.py` | Headless export, render and publish |
| `make_layout.mjs` | Regenerates `assets/models/world-layout.json` when the world layout changes: `node blender/make_layout.mjs` |
| `../assets/js/models.js` | The app's `.glb` loader |
