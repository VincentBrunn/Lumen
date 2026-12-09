# Launch film: credits and licences

Everything in the film is either made in this repo or listed here. Check this list before publishing.

| What | Source | Licence | Notes |
|---|---|---|---|
| **Music (first, dark cut):** "Inspiration" | FreePD.com catalogue (upbeat). FreePD.com shut down in 2025, so the file was taken from an archive.org mirror that carries the CC0 mark: `https://archive.org/download/abook-music-freepd-cc0/fpd-878d4dee797d92ef.mp3` (item `abook-music-freepd-cc0`; its `ATTRIBUTION.txt` lists the track as "from FreePD.com (public domain, CC0)", copied from `archive.org/details/freepd#upbeat/Inspiration.mp3`) | CC0 1.0 / public domain | 138 s, 320 kbit/s MP3. Composer is not named in the mirror's metadata. Saved as `blender/out/audio/src/inspiration.mp3` with the mirror's `ATTRIBUTION.txt` beside it (git-ignored). The film uses the first 106 s, faded in and out, normalised to −16 LUFS. |
| **Music (deck-theme cut, 12/7):** "Emotional Blockbuster 2" | FreePD catalogue (epic), same archive.org mirror: `https://archive.org/download/abook-music-freepd-cc0/fpd-82f6dbce0d3617c6.mp3` (listed in its `ATTRIBUTION.txt` as "from FreePD.com (public domain, CC0)") | CC0 1.0 / public domain | 132 s. Chosen by measurement, not by ear: about 0.4 note onsets per second against 3.9 for "Inspiration", no strong beat. Alternates cut the same way: "Romantic Inspiration" (`fpd-53b85f238b19606c.mp3`) and "Night Vigil" (`fpd-7226cd5313f15ffe.mp3`, from 0:30). Two more were downloaded for comparison and not used: "Parhelion", "River Meditation". All in `blender/out/audio/src/candidates/` (git-ignored). |
| **Logo** | Vincent's Lumen logo, taken from the final presentation deck (`ppt/media/image1.png`) | Vincent's own | `blender/assets/lumen_logo.png`. The opening uses a light version (ink parts recoloured to the deck's paper colour) on the deck's ink. |
| **Palette** | The deck's "Lumen" theme: paper `#F3EEE7`, ink `#1D1A17`, grey-brown `#5F574F`, terracotta `#B5582F` / `#9C4A27`, teal `#4F7C78`, rules `#DDD4C8` | Vincent's own | `LOOKS["paper"]` in `blender/scripts/look.py`, `THEMES["paper"]` in `assemble.py`. |
| **Font:** Mona Sans and Mona Sans Display 2.0.27 | `https://github.com/github/mona-sans/releases/tag/v2.0.27` (`mona-sans-static-v2.0.27.zip`) | SIL Open Font License 1.1 | Static TTFs in `blender/out/fonts/mona-sans/` with `OFL.txt` (git-ignored). Used for all titles, labels and wordmarks. |
| **Studio reflections:** `studio.exr` | Bundled with Blender 5.3 (`datafiles/studiolights/world/`) | CC0 (see Blender's `studiolights/world/license.txt`) | Reflections only; never visible to the camera. |
| **Colour maps:** Crameri berlin (film, dark look) and vik | Vendored in `ui/core/src/crameri.ts` from the `cmcrameri` package | MIT; colour maps © 2020 Fabio Crameri | Same LUTs as the app. |
| **CAD** | Vincent's Fusion design "ME571 Palpation Mapper - V2 cover (V1 rev H + cover)" | Vincent's own | Exported read-only on 2026-11-24 00:01–00:04. |
| **Scan data** | `ui/core` simulator and adaptive planner (this repo), seed 571 | Vincent's own | `blender/data/scan_demo.json`. |
| **App footage** | `ui/app` recorded with Playwright | Vincent's own | `blender/scripts/record_app.mjs`. |
| **Software** | Blender 5.3 (GPL; output is unencumbered), ffmpeg 7.1.1, Pillow 11.1, Playwright | – | Tools only. |

Not used: SF Pro (Apple's licence doesn't cover this), anything needing an account, anything not plainly CC0, public domain or OFL.
