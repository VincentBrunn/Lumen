# Blender launch film

A 106 s Apple-style product film of the V2 device (V1 rev H + cover): cold open, hero reveal, exploded view, module-by-module build, the device scanning with the stiffness map painting onto the tube wall, the app, the headline claim and an end card. Rendered on Vincent's M4 MacBook Pro from the Fusion CAD.

- What was made, times, fakes and the name recommendation: `blender/REPORT.md`. Licences: `blender/CREDITS.md`.
- Renders, audio, fonts and app footage live in `blender/out/` (git-ignored). CAD meshes live outside the repo in `../assembly/export-2026-11-23/`.

## Layout
| Path | Holds |
|---|---|
| `scripts/fusion_export.py` | Fusion API script (read-only): every top-level occurrence to raw triangle meshes in world coordinates + `components.json` |
| `scripts/pm_common.py` | Paths, module tables, kinematic groups, material-key rules |
| `scripts/build_scene.py` | Export → `scenes/base.blend`: one collection per module, one object per component, fasteners joined to their host, rig empties |
| `scripts/look.py` | Materials, studio sweep, lights, world, EEVEE/Cycles settings; looks `dark` and `light` |
| `scripts/animate.py` | **All shots as data** (`SHOTS`, `BEATS`, `EXPLODE`, camera keys) → `scenes/film.blend` and `data/shots.json` |
| `scripts/render.py`, `render_final.sh`, `render_stills.sh` | Resumable renderer (frames that exist are skipped); final film pass; 4K stills |
| `scripts/record_app.mjs` | Playwright recording of the app's Live screen (Presenter, dark, 5×) |
| `scripts/assemble.py` | Edit, titles (Pillow + Mona Sans), music, name variants, end cards (ffmpeg) |
| `data/dump.test.ts` → `data/scan_demo.json` | The adaptive demo-sector run dumped from `ui/core` (press order, cells, colours, summary) |
| `data/shots.json` | Frame ranges, cameras, still frames, labels with per-frame screen anchors |
| `scenes/film.blend` | The film scene, dark look (`base.blend` is regenerable and git-ignored) |

## Re-run everything (from the repo root)
```bash
B=/Applications/Blender.app/Contents/MacOS/Blender
# 0. CAD export: only if the design changed. Paste scripts/fusion_export.py into the Fusion MCP `script` tool
#    with readOnly: true and call it until it prints DONE (it is resumable; never saves or edits the document).
npx vitest run --root blender/data                                   # 1. scan data from ui/core
$B -b --python blender/scripts/build_scene.py                         # 2. base.blend (~95 s)
$B -b blender/scenes/base.blend --python blender/scripts/animate.py -- dark   # 3. film.blend + shots.json (~10 s)
blender/scripts/render_final.sh 32                                    # 4. 2,041 frames, 1080p (~95 min); resumable
npm run app &  node blender/scripts/record_app.mjs                    # 5. app footage (needs the app on :5200)
python3 blender/scripts/assemble.py film --name Lumen --prores        # 6. film_1080p.mp4 (+ ProRes)
python3 blender/scripts/assemble.py variants --names Lumen,Digit,Pegasus
python3 blender/scripts/assemble.py endcards                          # one clip + PNG per candidate name
```
Stills (Cycles, 4K; frames and cameras are in `data/shots.json` → `stills`):
```bash
blender/scripts/render_stills.sh 192
```
The first Cycles GPU render compiles Metal kernels for about 8 minutes with no output; later runs take about 2 minutes per still.

## Two looks
| Look | Scene | Frames | Cut |
|---|---|---|---|
| **paper** (default; the deck's Lumen theme, logo at both ends) | `animate.py -- paper` → `scenes/film_paper.blend`, `data/shots_paper.json` | `render_final.sh 24 paper` → `out/frames_paper/` | `assemble.py film --prores` → `out/film_1080p.mp4` |
| dark (first cut, 11/24) | `animate.py -- dark` → `scenes/film.blend`, `data/shots.json` | `render_final.sh 32 dark` → `out/frames/` | `assemble.py film --look dark --out blender/out/film_1080p_dark.mp4` |

Paper-look extras: app footage `node blender/scripts/record_app.mjs --theme light`; music `--music candidates/<track>.mp3 [--music-start s]`; logo `blender/assets/lumen_logo.png`.

## Changing things
- **Shot lengths, camera moves, build order, explode offsets:** edit the tables at the top of `scripts/animate.py`, re-run steps 3–4 for the shots that changed (`render.py --frames a-b --overwrite`), then step 6.
- **Titles, captions, claim text, product name:** `scripts/assemble.py` only (no re-render). `CLAIM` and `CLAIM_SMALL` are at the top; names in `NAMES`.
- **Materials and light:** `MATS` and `LOOKS` in `scripts/look.py`.
- The light look: `animate.py -- light blender/out/film_light.blend` (writes `data/shots_light.json`).

## Coordinates
Fusion world (X along the shaft, Y up, Z lateral, cm) → Blender (X, −Z, Y, m). Map angle θ is measured from Fusion +Y toward +Z, as in `ui/core/src/geometry.ts`; the CAD pose is scan x = 0, θ = 0.
