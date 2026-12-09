# Video 01: launch film — report

## Recut in the deck's theme (2026-12-07 / 12-08)
Vincent asked for the same film in the final presentation's palette and aesthetics, with calmer music and the logo at the start and end. **`blender/out/film_1080p.mp4` is now that version** (108 s; the logo opening adds 2 s). Flow, shots, timing and copy are unchanged.

| File (under `blender/out/`) | What |
|---|---|
| `film_1080p.mp4` (29 MB), `film_1080p_prores.mov` (1.7 GB) | The deck-theme film, music "Emotional Blockbuster 2" |
| `alternates/film_1080p_music-romantic-inspiration.mp4`, `…-night-vigil.mp4` | Same picture, two other CC0 tracks, to choose by ear |
| `film_1080p_dark.mp4`, `film_1080p_dark_prores.mov` | The first (dark) cut, unchanged |
| `sheets/paper_0..2.png` | Contact sheets of the new cut |

What changed:
- **Palette:** ground exactly `#F3EEE7`, ink `#1D1A17` structure, terracotta `#B5582F` rack, dome tip and pinions, teal `#4F7C78` servo and boards, wires mapped onto the palette, light foam liner.
- **Ground:** flat paper with real soft shadows (a shadow-only floor shader), like the device renders in the deck.
- **Logo:** opens the film on the deck's ink (a light version of the logo), sits lower left on the hero shot, and replaces the typed wordmark on the end card.
- **Titles:** ink text, terracotta caption heads, paper label chips and map card.
- **Map colours:** the app's light-theme map (Crameri vik) in the 3D scene, the inset and the app shot.
- **App shot:** re-recorded from the current app (titled Lumen) in its light theme.
- **Music:** chosen by measurement, not by ear (about a tenth of the note attacks of the first track, no strong beat).

Not done, and why:
- **Font:** titles are still Mona Sans. The deck uses Instrument Sans, which is not on this Mac; downloading it needs Vincent's OK. It is a 2-minute re-cut once the TTFs are in `blender/out/fonts/instrument-sans/`.
- **Name variants and the eight end cards** were not redone: the name is Lumen.
- **4K stills** were not re-rendered in the new look.
- **Claim text** is unchanged ("About 3× fewer presses"); the deck says 3.3× (simulation) and 3.2× (bench).

Render: 2,041 frames at 1920×1080, EEVEE, 24 samples, about 75 minutes in two sittings (paused at Vincent's request on 12/7 with 1,127 frames done, resumed 12/8). Cut: 1.5 minutes. Checked by contact sheet and full-resolution spot frames; as before, I can't judge motion at speed or hear the music.

---
The rest of this report describes the first (dark) cut of 2026-11-24.

Run unattended overnight, 2026-11-23 23:55 to 2026-11-24 03:25.

**The film is done:** `blender/out/film_1080p.mp4`, 106 s, 1920×1080, 24 fps, with music, titles and the Lumen end card. Every frame is a final render; nothing fell back to the animatic.

**How it was checked, and what was not.** I reviewed it as contact sheets (one frame per second), as full-resolution spot frames of every shot, and as a strip of consecutive frames for the scan motion. I can't play video or hear audio, so two things are yours to judge: how the motion and cuts feel at speed, and whether the music suits it.

## What to look at first
| File (under `blender/out/`) | What |
|---|---|
| `film_1080p.mp4` (33 MB) | The film. H.264 CRF 16, yuv420p, faststart, AAC, −15.6 LUFS |
| `film_1080p_prores.mov` (2.1 GB) | ProRes 422 HQ master with PCM audio |
| `variants/film_Lumen_1080p.mp4`, `film_Digit_1080p.mp4`, `film_Pegasus_1080p.mp4` | Three complete films; the name differs in the hero title (shot 2) and the end card |
| `endcards/<Name>.mp4` and `.png` | Title moment + end card for all eight names: Lumen, Digit, Pegasus, PROB’d, Palpa, Tactis, Sonde, Contour (no music) |
| `stills/hero_cover_on.png`, `exploded.png`, `probe_head_macro.png`, `phantom_map.png` | Four hero stills, Cycles, 3840×2160, no titles |
| `stills/hero_light_look.png` | The light look, for comparison only |
| `animatic.mp4` | First cut (960×540, 12 fps renders). It predates the review fixes below, so it differs from the film in shots 1, 2, 5 and 6 |
| `sheets/film_0..2.png`, `sheets/endcards.png` | Contact sheets of the final film and the end cards |
| `frames/0001…2041.png` | The final render (3.4 GB), one flat sequence; shot ranges are in `blender/data/shots.json` |

## The cut
| # | Shot | Length | What is on screen |
|---|---|---|---|
| 1 | Cold open | 6 s | Macro on the dome tip rising from the opened head, one rim light sliding past, shallow focus. "What if a robot could feel?" Dissolves into shot 2 |
| 2 | Hero | 10 s | Cover on, 36° orbit from the acrylic side, a strip light moving along the window. Product name, lower left |
| 3 | Exploded | 14 s | Cover lifts, six modules separate along Z (phantom along X), staggered. Seven labels with leader lines |
| 4 | Build | 25 s | Base, advance, rotation, shaft, head and press train, sensors, phantom, electronics, cover. Four captions from the plan |
| 5 | Whole | 8 s | Orbit round the phantom end to the far side; the pipe wall opens. "Look inside. A foam-lined tube with hidden inclusions." |
| 6 | In operation | 22 s | The head's shell fades, the probe advances, turns and presses; cells paint on the wall press by press from the simulator run (49 coarse, then 68 fine). A 2D map inset runs alongside. Ends on the two outlined findings: "Stiffer than normal", "Softer than normal" |
| 7 | The app | 10 s | Recording of the Live screen (Presenter, dark, adaptive scan), played at 2× so the coarse → refining hand-over is mid-shot |
| 8 | The claim | 6 s | "Same findings. About 3× fewer presses." / "Adaptive vs full raster, simulated phantom." |
| 9 | End card | 6 s | Wordmark, "Palpation mapper", "ME 571 Medical Robotics, Boston University, 2026", **"Student prototype, not a medical device."** |

Copy follows project rule 3: stiffer / softer than normal, suspected inclusions, no clinical claims.

## Times
| Step | Time |
|---|---|
| Fusion export (read-only script, once) | 3 min, 55 components, 21.9 M triangles |
| `build_scene.py` (incl. cable decimation 20 M → 0.6 M) | 95 s, 85 objects, 2.0 M triangles |
| Animatic: 1,021 frames, 960×540, 8 samples | 13 min |
| **Final: 2,041 frames, 1920×1080, EEVEE ray tracing, 32 samples** | **69 min** (2.0 s/frame), no crashes or restarts |
| Re-render after review: shot 1 (144 frames) and shot 6 (528 frames) | 3 min + 20 min |
| Stills: Cycles 4K, 192 samples, denoised | 1.5–2.4 min each, after a one-off 8 min Metal kernel compile |
| Edit: film 3.7 min; each variant about 1 min; each end card about 25 s | |
| Benchmark numbers | `blender/out/benchmark.txt` |

The plan's budget was 5 hours of rendering; it used about 1 h 50 min. Wall-clock time includes a 45-minute gap (01:46–02:31) when the session was paused.

## Look: dark, and why
The product is almost all off-white. On the dark ground (`#0E1020`, the app's dark theme) it separates cleanly, the map cells read as light, and shot 7's app footage sits in the same world. On the light sweep it loses its edges (`stills/hero_light_look.png` shows this). Map colours are Crameri berlin, the same LUT as the app.

## What was skipped, changed or faked
- **Not real filament colours.** The CAD appearances are mostly the default grey, so I chose a palette: off-white, graphite, indigo accent on the rack + dome tip and the two pinions.
- **The foam does not dent.** The dome sinks into the wall surface.
- **The head's shell fades out in shot 6.** Otherwise the 58 mm head hides nearly all of the 60 mm scan sector. It is a cutaway, not something the device does.
- **The probe backs out between passes** so the coarse map can be seen. The planner does not do this.
- **Time is compressed.** 117 presses take 15 s on screen; the simulated run is 3.5 min. Only the first four presses are shown at a readable pace.
- **Cables do not flex.** In shot 6 the carriage moves up to 85 mm with rigid cables; that end is behind the cover.
- **Coupler spin** assumes a T8 lead of 8 mm per turn.
- **Hidden CAD bodies:** shown — the phantom pipe and the cover's top and +Z panels. Left out — "Cables (est.)", two alternate cable poses, keep-out volumes.
- **Bevels** are in the Cycles stills only (EEVEE has no bevel shader).
- **Not built:** the optional force–depth curve overlay.
- **Claim.** The film uses the plan's "about 3×". The run behind it: whole tube 572 vs 2,232 presses (3.9×, same three findings); the demo sector on screen 117 vs 247 (2.1×, same two findings).
- **Music source.** freepd.com has shut down, so the CC0 track came from an archive.org mirror (see credits).
- **Power.** The Mac was on battery until about 00:35, then on AC.

Fusion: one read-only export of the hero design between 00:01 and 00:04, nothing activated, edited, saved or closed, and not touched afterwards.

## Credits
Full table with URLs in `blender/CREDITS.md`.
- Music: "Inspiration", FreePD catalogue, CC0 1.0, via the archive.org mirror `abook-music-freepd-cc0`.
- Font: Mona Sans and Mona Sans Display 2.0.27, SIL OFL 1.1.
- Colour maps: Crameri berlin / vik (MIT, © Fabio Crameri). Studio reflections: Blender's bundled `studio.exr` (CC0).
- CAD, simulator data and app: Vincent's own. Tools: Blender 5.3, ffmpeg 7.1.1, Pillow, Playwright.

## Recommended name: Lumen
It is the anatomical word for the inside of a tube, which is exactly what the device maps, and it sets the calm, instrument-like tone the film has. Caveat: it is also the unit of light and a common company name, so check handles and trademarks before using it beyond the class.

Runner-up: **Digit** (digital exam + finger; short and clever, but reads as "number" first). I would not pitch with Pegasus (NSO spyware) or PROB’d (reads as a joke about the exam).

## Questions waiting for you
Logged in `docs/decisions.md` (items 7–11): music provenance and fit, the 3× vs 3.9× claim, the name, real printed-part colours, and whether the cover's hidden panels belong in the film.

## Re-running
`blender/README.md` has the commands. Titles, the claim text and names change in `blender/scripts/assemble.py` without re-rendering (about 4 min per cut). Shot timing and cameras are tables in `blender/scripts/animate.py`.
