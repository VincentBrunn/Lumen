# Decisions log

Newest at the top. One entry per decision: date, decision, why, alternatives considered.

## 2026-12-07 (Vincent): digital twin on Demo, standalone Lumen
- **Demo tab shows the 3D twin:** no blur on Demo; the scene follows the probe (same camera as Device) between the controls (left) and the sensors (right).
- **Contact threshold** (`kc`) is now saved on the board like the max extension.
- **Standalone app:** `~/Projects/ME571 Palpation Mapper/Lumen/` holds a built copy (`app/`) and `Open Lumen.command`, which serves it on http://localhost:5200 (python3, or node) and opens Chrome on the Demo tab. Works offline; Web Bluetooth works because localhost is a secure context. Rebuild after source changes with `software/scripts/build-lumen.sh`.

## 2026-12-07 (Vincent, after reviewing the app): Lumen, Demo tab, servo ceiling
- **Name:** the top bar and page title say **Lumen**. The footer ("Student prototype, not a medical device…") is removed from the app at Vincent's request (the CSV export header keeps its line). This overrides project rule 3 for the app footer.
- **Demo tab** (second tab): Connect (Bluetooth) or Simulator, Home advance, Home rotation, Extend, Retract, Stop, ±10 mm / ±45° jogs, and a click-to-go unrolled wall (x snaps to 1 mm, θ to 5°). Rotation goes the short way within the ±370° cable limit (`BleSource.moveToNearest`); scans still use 0→360 per ring. Right column: advance, rotation (with net turn), tip extension (mm and counts, with the max), load cell counts, encoder angle and magnet, servo µs, in large type for the room. 0° is where rotation homes (rack pointing down on the current build).
- **Servo ceiling (firmware):** forward drive stops at the max extension, counts above the floor, saved in flash (`km N`, default 870 ≈ 10 mm until set). It applies to bursts, `g`, presses (stop reason `m`) and `ke` (extend and hold, default to the max). Set it on `palp_ring.html` → Max extension: burst forward until the rack is a few mm short of the end, then Save max = tip now.

## 2026-12-07 (Vincent, night before the presentation): app on Bluetooth, test ring, servo floor
- **The app talks to `ble_full.ino` over Web Bluetooth.** `ui/core/src/datasource/ble.ts` (`BleSource`) implements the same `DataSource` as the simulator, so the Scan Controller, Live and Results are unchanged. "Device (USB)" is now "Device (Bluetooth)". `WebSerialSource` stays in the repo, unused.
- **Test ring preset** (Scan setup → Region → Test ring): full 360° rings, raster, default 2 rings 10 mm apart at x = 20, 30° steps (24 presses). The full-length scan takes too long for the demo. Per point the controller does rotate → tare → press (push, then retract to where the push started). A new ring advances once, unwinds back through 0° in 90° moves, tares, carries on. Speeds (rotate °/s, advance mm/s, servo µs) are sent to the board before each ring.
- **Servo floor (firmware):** the encoder reading at power-up is the floor (rack fully retracted). Back bursts, `g -x` and retracts stop 40 counts (~0.46 mm) above it, and back is refused until one forward move has shown which way the encoder counts. A guard in `service()` cuts any backward drive at the floor every 4 ms, whatever started it.
- **Press runs on the board** (`k F D`): push until |load| ≥ F counts or D encoder counts past contact (1500 counts), 1300-count / 6 s ceilings, then retract. Streams `P,` samples at the load-cell rate. A browser-side loop at 10 Hz status would be too slow.
- **Force stays in load-cell counts.** The app shows "nominal N" = counts / 10 000 (`COUNTS_PER_N`); the map only uses relative stiffness, so the scale does not matter. Default stop force 30 000 counts is a guess: set it from what `palp_ring.html` shows on a real press.
- **Stop keeps the drivers on** on the Bluetooth source (position kept, no re-home); the servo goes to neutral. The simulator's Stop still clears homing.
- **`arduino/ble_full/palp_ring.html`:** simple page for speeds, one press, and the ring, with a points table (peak, slope, relative). Checked against a fake board in Playwright; `ui/core/test/ble.test.ts` runs a whole two-ring scan through `BleSource` against a fake board.

## 2026-12-07 (Video 01 recut in the deck's theme, Claude; Vincent's request on presentation day)
Vincent: keep the flow and shots, use the final presentation's palette and aesthetics, calmer music, logo at the start and end.
- **Look "paper"** from the deck's Lumen theme: ground `#F3EEE7`, ink `#1D1A17`, grey-brown `#5F574F`, terracotta `#B5582F` / `#9C4A27`, teal `#4F7C78`, rules `#DDD4C8`. Printed parts: off-white body, ink structure, terracotta rack + dome tip and pinions (the dome is the dot in the logo), teal servo and boards. The CAD's rainbow wire colours are mapped onto the palette.
- **The ground is flat paper with real shadows.** A lit floor on a light sweep either clips to white or greys out with distance, so the floor is a shadow-only shader (EEVEE's Shader to RGB): full light maps to exactly `#F3EEE7`, shadow to a darker paper, and beyond 2 m it is plain paper. View transform is Standard for this look, so palette colours are exact on screen.
- **The cold open stays dark** (near-black, terracotta dome under one rim light) and the film opens on the logo over the deck's ink, so it runs ink → paper. The logo also sits on the hero shot and replaces the typed wordmark on the end card. The opening logo is a light version (ink parts recoloured to paper).
- **Map colours: Crameri vik**, the app's light-theme map, on a light liner, so the 3D map, the 2D inset and the app shot agree: softer blue, normal beige, stiffer dark red, with the same solid/dashed outlines and +/− glyphs.
- **App shot re-recorded** from the current app (titled Lumen) in its light theme.
- **Music: "Emotional Blockbuster 2"** (FreePD, CC0, same archive.org mirror). Picked by measurement because I can't listen: 0.4 note onsets per second against 3.9 for the old track, no strong beat. Two alternates are cut alongside it ("Romantic Inspiration", "Night Vigil").
- **Titles are still Mona Sans.** The deck's font is Instrument Sans, which is not on this Mac; downloading it needs Vincent's OK. `assemble.py` picks it up automatically from `blender/out/fonts/instrument-sans/` (re-cut only, no re-render).
- **Name variants and the eight end cards were not redone:** the name is Lumen now.
- **Claim text unchanged** ("About 3× fewer presses"). The deck says 3.3× (simulation, 452 vs 1,512) and 3.2× (bench); one line in `assemble.py` if the film should say 3.3×.
- **Run:** started 12/7 morning, paused at Vincent's request with 1,127 of 2,041 frames rendered, resumed and finished 12/8 (after the talk). 24 samples, about 75 min of rendering in total.
- The first cut is kept: `blender/out/film_1080p_dark.mp4`, `scenes/film.blend`, `assemble.py --look dark`.

## 2026-11-24 (Video 01 launch film, Claude; overnight, unattended)
Result and file list: `blender/REPORT.md`.
- **Power.** The Mac was on battery at the start (77 %, 23:55). Logged and carried on as the plan says; work was front-loaded (animatic first, final render in odd-then-even frame order). AC power appeared at about 00:35, before the final render started.
- **Fusion export: raw triangle meshes, not OBJ/STL.** One read-only script (`readOnly: true`, enforced by the connector) reads each body's display mesh from the mesh calculator and writes it in world coordinates with its name, appearance and colour. The export manager would have needed one file per occurrence in component coordinates and loses per-body appearances. 55 components, 21.9 M triangles (20 M of them the swept cables), exported once 00:01–00:04; Fusion was not touched again. Nothing was activated, saved, edited or closed.
- **Bodies hidden in the CAD.** Kept: the phantom pipe and the cover's top and +Z side panels (hidden in the design only to show the insides; the film needs "cover on"). Skipped: "Cables (est.)" (duplicates rev F), the two "@+150 (ref)" alternate cable poses, and the keep-out volumes. The "ESP32 Breakout … PARAMETRIC placeholder" is kept; it reads as a plain board under the DevKit.
- **Cables decimated** to about 3 % of their triangles in Blender (20 M → 0.6 M); they are background.
- **Look: dark** (`#0E1020` ground, Crameri berlin map). The product is off-white, so it separates from a dark sweep and vanishes into a light one; the dark look also matches the app footage in shot 7 and lets the map cells glow. A light-look hero still is in `blender/out/stills/` for comparison.
- **Palette is mine, not the real filament.** The CAD appearances are mostly the default "Steel - Satin", so printed parts use a restrained palette: off-white (base, head, cover), graphite (structure), indigo `#3A43B0` accent (rack + dome tip and the two pinions; the app's light-theme accent).
- **Music.** freepd.com has closed ("permanently closed", 2008–2025). The track is "Inspiration" from the FreePD catalogue, taken from an archive.org mirror that carries the CC0 mark and names FreePD as the source. Details in `blender/CREDITS.md`.
- **Titles are drawn in post** (Pillow + Mona Sans, ffmpeg), not as Blender text, so names and copy change without re-rendering. Label anchors are projected from the 3D scene per frame.
- **Claim copy kept as planned: "Same findings. About 3× fewer presses."** The whole-tube simulated run behind it is 572 vs 2,232 presses (3.9×, three findings each) on seed 571; the demo sector shown in shot 6 is 117 vs 247 (2.1×). "About 3×" is the conservative reading of the 3.3–3.9× range already logged.
- **Build beats differ slightly from the module list:** the mouth bushing stand and its bearings arrive with the rotation stage (they carry the shaft), and the HX711 arrives with the load cell and AS5600 in the "Sense" beat. The exploded view uses the module list as written.
- **Shot 6 has a 2D map inset** (same colours and +/− glyphs as the app) because the probe head hides much of the wall while it scans. The probe also backs out between the coarse and fine passes so the coarse map can be seen.
- **The head's shell fades out in shot 6** (added after reviewing the first final render). The head is 58 mm across and 68 mm long, the demo sector is 60 mm long, so a solid head hides almost every cell while it scans. With the shell gone the rack, pinion and dome are seen driving into the wall.
- **Cycles stills are exposed down** (hero −0.6 EV, macro −0.2 EV) because path-traced bounce light clips the white cover; the EEVEE film needs no change.
- **A title moment was added to the hero shot** (product name, lower left), so each name variant differs in shot 2 and shot 9.
- **Faked or simplified in the film** (also in the report): the foam does not dent under the tip; cables do not flex (the carriage end is behind the cover in shot 6); time is compressed (117 presses in 15 s, the real run is 3.5 min); the between-pass back-out is not something the planner does; the head shell fade is a cutaway; the T8 lead is taken as 8 mm/turn for the coupler spin; the force–depth overlay (optional) was not built.
- **`base.blend` is git-ignored** (regenerable in 95 s); `film.blend` (47 MB) is committed once at the end.

## 2026-11-23 (Task 02, Claude; started a day early)
- **`ui/app` is the app** (port 5200, `npm run app`), copied from concept 05. The six concepts and gallery stay runnable as a backup (Vincent, 11/23).
- **Light / Dark / System via `next-themes`** (~6M weekly downloads), the provider Chakra UI v3's own colour-mode docs use. The class is set by an inline script in `index.html` before first paint, so there's no flash. Theme changes cross-fade through the browser's View Transitions API; they cut under reduced motion and in Playwright. next-themes' own inline script is marked as a JSON data block, because React 19 warns about script tags in a client-only app. Our `index.html` script does its job.
- **Semantic tokens, one palette family** (`docs/app/design.md`). Each token has a light and a dark value. Canvas-drawn parts (uPlot, the 2D map, the 3D scene) read the same values through `usePalette()`. Red, yellow and cyan status fills are identical in both themes.
- **Colour map per theme:** Crameri *berlin* on dark (dark centre), *vik* on light (light centre). Both run blue = softer to red = stiffer. The official 256-step LUTs are now vendored in `ui/core/src/crameri.ts`, from the MIT-licensed `cmcrameri` data; this replaces the 7–9-stop approximations. The choice is an app preference (`Automatic` by default), stored apart from the concepts' `settings.colormap`.
- **Layout:** a collapsible right rail (480 px, 560 on Results) holds cards. The scene gets the rest (75 % of the width at 1920 with the rail open). Live: key numbers sit on a scrim over the scene, the controls are one floating pill, and the map and force curve are in the rail. **Presenter mode** (`P`) drops the rail, enlarges the numbers, insets the map and forces the outside camera view. Trials and Settings use a centred column over a blurred scene.
- **Counting numbers:** `@number-flow/react` (NumberFlow), not a hand-rolled tween. It respects reduced motion.
- **Start takes two clicks, Stop takes one** (app-feel rule 10). Start opens a summary dialog (presses, minutes, limits). Stop and Esc act at once with no confirm. The plan had said "Esc stops (with confirm)"; I dropped the confirm because an emergency stop shouldn't ask.
- **Toasts** are used for background events (connected, homed, coarse pass done, complete, stopped, fault) and for save, export and delete. They're suppressed during Playwright runs so screenshots stay stable.
- **03 graft:** core `fitCurve()` exposes the stiffness fit's window, k, R² and residual noise. The force chart draws the shaded fit window and the fitted line; Live shows k once a press passes 3 mm.
- **Pocket labels** now hide when their spot on the wall faces away from the camera. drei's `occlude` can't do this here, because the tube is a BackSide mesh, so a ray from outside never hits the near wall.
- **app-feel.md vs design.md:** the research proposed radii 8/12 and durations 100–300 ms. I kept design.md's 10/16 radii and 120/180/240 ms (written first, and Task 01 QA was done at those sizes).

## 2026-11-23 (Vincent, after the concept gallery)
- **Base: 05 Bore,** reworked. Vincent's favourite for the 3D tube hero and its app-like components. Its floating panels are distracting and get reworked into a rail (Task 02). This replaces my recommendation of 01 Reading room, which Vincent found too bare ("an Ender 3 next to a Bambu X1").
- **Light/dark toggle is required** on the final app.
- **Polish now, not after hardware.** The look must be near final before the 12/1–12/4 demo video. Only details that depend on real data wait for Task 04. Plan: Task 02 (11/24–11/27) app and polish, Task 03 (11/28–12/1) hardware, Task 04 (12/2–12/5) polish with real data.

## 2026-11-23 (Task 01, Claude)

### Skills (Phase 0.2)
Installed into `.claude/skills/` with `npx skills add … --agent claude-code`; pinned in `skills-lock.json`. Each SKILL.md and bundled script was read before use. None asks for credentials or runs opaque binaries.
| Skill | Source | Why | Vetting notes |
|---|---|---|---|
| frontend-design | anthropics/skills (official) | Required by the task; steers away from templated looks | Markdown only |
| webapp-testing | anthropics/skills (official) | Playwright screenshot/QA patterns | `with_server.py` only starts local processes and probes localhost. We use Node Playwright instead of its Python flavour, to stay in one language |
| accessibility-review | anthropics/knowledge-work-plugins (official) | WCAG 2.1 AA checklist | Markdown only |
| vercel-react-best-practices | vercel-labs/agent-skills (~149k installs, top of skills.sh) | React performance rules | Markdown only; server/Next.js rules don't apply here |
| web-design-guidelines | vercel-labs/agent-skills | UI review checklist (focus, motion, numerals, copy) | Rules are vendored and pinned by SHA; the skill says not to fetch |
| shadcn | shadcn/ui (maintainer) | Concept 06 uses shadcn/ui | Its SKILL.md runs `npx shadcn@latest info --json` when loaded (local CLI). `scripts/showcase-coverage.mjs` reads local files only |
| tailwind-design-system | wshobson/agents (~9k installs) | Tailwind v4 token patterns for concept 06 | Markdown only |
| threejs-react-three-fiber, threejs-performance | CloudAI-X/threejs-skills | 3D tube (concepts 05, 06); targets r186/fiber 9.8, matching our versions | Markdown only |
Also used: the session's built-in `dataviz` skill (colour formula, chart marks). Nothing needed a `/plugin` install (see `docs/ui-concepts/SETUP.md`).
Skipped: community d3/echarts skills (Tessl validation failures, low adoption), contrast-checker skills (duplicated by axe-core + core `contrastRatio`).

### Stack (Phase 0.3)
Versions checked on npm on 2026-11-23.
- **npm workspaces**, not pnpm: pnpm isn't installed and corepack is missing; the task allows npm. `.npmrc` sets `legacy-peer-deps=true` because Blueprint 6 still depends on `react-popper@2`, whose peer range stops at React 18. Root `overrides` pin `react`/`react-dom` 19.3.1 so every concept shares one copy.
- **Vite 8 + React 19.3 + TypeScript 6.0.** TS 7.0 (the Go port) shipped today; 6.0 is the safer pick for tooling this week.
- **State:** zustand 5 (vanilla stores for DeviceStatus and ScanController, a React store per concept; `persist` for settings). **Saved runs:** idb-keyval (IndexedDB), because a full raster run with samples is ~5 MB, over the localStorage limit. **Routing:** wouter's hash location.
- **Colour maps:** d3-scale-chromatic (ColorBrewer PuOr, BrBG, RdBu). Crameri *vik* and *berlin* aren't on npm in a maintained package (the only wrapper has ~200 weekly downloads), so the core approximates them with 7–9 published stops through d3-interpolate. To do: vendor the official 256-step LUTs if a concept with vik or berlin is picked.
- **Colour scale:** log, centred on 1.0×, clamped to 1/3×…3×. The design research proposed 0.4×…2.5×. I kept the wider range so a PLA puck (≈3×) still sits at the end of the bar.
- **3D:** three r187 + @react-three/fiber 9.8 + drei 10.7. **Tests:** vitest 5. **Screenshots and QA:** Playwright 1.65 (Chromium) + @axe-core/playwright 4.14, plus Chrome's CDP vision-deficiency emulation for deuteranopia, protanopia and greyscale.
- **Component systems:** one per concept, for visual range: Radix Themes (01), Mantine 9 (02), Blueprint 6 (03), React Aria Components (04), Chakra UI 3 (05), shadcn/ui + Tailwind 4 (06). **Charts:** visx (01, 06), ECharts 6 (02), uPlot (03, 05), Observable Plot (04).
- **Fonts:** @fontsource packages, bundled, so nothing loads from a network at demo time.
- **Web Serial:** native `navigator.serial` with `@types/w3c-web-serial`. The draft protocol lives in `ui/core/src/datasource/protocol.ts`.

### Core behaviour (Phase 1)
- **The adaptive planner refines once.** It runs the coarse pass, then refines fine cells around each flagged coarse cell with a one-fine-cell margin. A fine point that coincides with a coarse press isn't pressed again.
- **relStiffness is normalised iteratively.** It starts from the median of all presses, then re-takes the median of presses classed normal, four times.
- **Detection:** a finding of the right class within 15 mm (surface distance) of a pocket counts as a hit. An "empty" pocket is expected to read softer.
- **Simulator numbers (est.).** Normal-wall spread is σ 4% (≈ ±8% at 2σ) as a smooth field on the 5 mm × 5° lattice. Press noise is σ 2%. Hard = 3.0×, soft = 0.5×, empty = 0.4×, normal plug = 1.0 ± 2.5%. The effect falls off from the pocket edge over 5 mm.
- **Timing model (est.):** advance 15 mm/s, rotation 120°/s on the output, approach 6 mm/s, press 5 mm/s, retract 0.35 s, tare 0.2 s, settle 0.15 s. That comes to ≈ 1.9 s per fine press.
- **Default phantom results:**
  - Full tube: adaptive 572 presses / 18 min vs raster 2,232 / 67 min (3.9×), same three findings.
  - 100 mm validation section: 452 / 14 min vs 1,512 / 45 min (3.3×).
- **Demo sector is x 25–85 mm, θ 210–300°.** It contains pocket 1 (hard), 2 (soft) and 3 (normal control). I moved it off x 30–90 because pocket 4's edge bled in at x = 90.
- **Clustering fix (found in QA of concept 04).** Flagged coarse cells (10 mm × 15°) bridged neighbouring inclusions, so an adaptive run reported two adjacent hard pockets as one finding between them. Now a coarse cell that was refined is represented only by its fine presses. Since the fix, all 12 completed simulated trials hit every hard and soft pocket with no false alarms, and adaptive finds the same inclusions as raster in every trial. Regression tests cover both.
- **Adaptive advantage across the 100 mm full-turn trials is 2.7–3.4×**, depending on how many pockets are non-normal: four or five lumps refine more. The default phantom gives 3.3×; the full tube gives 3.9×.
- **The "Stop" command also clears the homed flags,** because the drivers are disabled and position is lost. The UI asks to rehome.

## 2026-11-23 (set up from the claude.ai Project)
- UI is a laptop browser app over Web Serial in Chrome; no on-device display (Vincent, 11/22).
- Claude writes all software (Vincent, 11/22).
- Work in Claude Code for software; CAD and planning stay in the claude.ai Project (Vincent, 11/23).
- First task is UI concepts only; no firmware until parts are in hand (Vincent, 11/23).
- Use existing skills and libraries instead of hand-building (Vincent, 11/23).

## Open questions for Vincent
(Claude adds questions here instead of stopping a loop.)
0. ~~THE decision: which direction to finish.~~ **Answered 11/23:** 05 Bore with a light/dark toggle (see top).
1. **Demo sector size.** The brief says ≈ 90 presses / 3 min. With the planner as specified (one-cell margin) and both a hard and a soft pocket in the sector, it's **117 presses / 3.5 min** on the simulator. Options:
   - accept that;
   - drop the soft pocket from the demo sector (≈ 111 / 3.3 min with one lump);
   - use a zero-margin refine (fewer presses, slightly worse edges).
2. **Lecture hall.** *Less critical now that the app has a light/dark toggle: pick the mode on the day.* Screen width and room lighting are unknown; the design research assumed a 3–5 m screen and ~100 lux on it. If the room can be darkened, dark themes gain; if the lights stay on, light themes win. Worth checking the room (and whether the Mac mirrors at 1920×1080) before picking.
3. **Ratio claim.** On the simulator the adaptive advantage is 3.3–3.9× (planning-stage figure: ≈ 4×). The real number depends on foam spread. Fine for the headline?
4. **IEC 60601-1-8 alarm flash rates** used in the intents come from secondary summaries, not the purchased standard.
5. ~~Start confirmation~~ **Answered 11/23 (Vincent):** keep the two-click start (Start, then the confirm dialog), including in the demo.
6. **Wall dent animation** (optional in Task 02) was not built; the tip travels in and a contact ring grows with depth. *Vincent 11/23: decide later* (before the video, 12/1–12/4).
7. **Film music provenance.** freepd.com is gone, so the CC0 track comes from an archive.org mirror (`abook-music-freepd-cc0`) that labels it CC0 and names FreePD, not from the original site. Good enough for class; before a public Kickstarter-style page, either confirm it or swap the track (one line in `blender/scripts/assemble.py`). I could not listen to it, only measure it (it fades in and sits at a steady level); check that it suits the film.
8. **Film claim.** The film says "About 3× fewer presses" (plan copy). The simulated whole-tube run gives 3.9× (572 vs 2,232); the demo sector on screen is 2.1× (117 vs 247). Keep 3×, say 4×, or wait for the n ≥ 10 trials? `CLAIM` in `assemble.py`, no re-render.
9. **Product name.** The main film uses Lumen; full variants exist for Lumen, Digit and Pegasus, end cards for all eight. My pick and reason are in `blender/REPORT.md`.
10. **Printed-part colours in the film** are a palette I chose (off-white, graphite, indigo), not your filament. Tell me the real colours and I'll match them (`MATS` in `blender/scripts/look.py`, then re-render).
11. **Cover panels.** The top and +Z side panels are hidden in the Fusion design; the film shows them as part of the cover. Right?
12. **Film font.** The deck-theme cut uses Mona Sans for titles because Instrument Sans (the deck's font, SIL OFL) is not on this Mac. OK to download it from its GitHub repo or Google Fonts? Then it is a 2-minute re-cut.
13. **Film music, deck-theme cut.** "Emotional Blockbuster 2" was picked by measurement. Two alternates are in `blender/out/alternates/`; say which you prefer.
