# App QA log (Task 02)

## Tools
- `node ui/qa/shoot.mjs --slug app --url http://localhost:5200/ --theme both --out docs/app/shots` shoots:
  - all 25 demo states plus two Presenter-mode states, in both themes;
  - 4 states at 1440×900;
  - deuteranopia, protanopia and greyscale variants of live-refining and results-adaptive;
  - axe rules: color-contrast, button-name, label, image-alt, aria-allowed-attr.

  Shots go to `docs/app/shots/{dark,light}/`.
- `node ui/qa/textfloor.mjs` lists visible text under 18 px in every state at 1920×1080. It includes aria-hidden labels such as map ticks.
- `node ui/qa/theme-switch.mjs` starts a real-time scan, presses T twice, and checks the scan keeps running with no console errors.
- `--fps` (real Chrome, headed) measures requestAnimationFrame rate on Live states.

## Final results (2026-11-23)
- **27 states × 2 themes:**
  - 0 console errors, 0 page overflow, 0 axe violations;
  - at 1440×900, every screen keeps a usable scene and the rails scroll.
- **Text floor:** all 25 states have no text under 18 px at 1920.
- **Mid-scan theme switch:** dark → light → dark; the scan kept pressing (22 → 23 presses in 3 s at 1×), with no errors.
- **Frame rate, real Chrome on the M4, 120 Hz display:**
  - live-coarse: 112 fps dark, 119 light;
  - live-refining: 119 both;
  - Presenter mode: 119 both.
- **Greyscale:** in both themes, stiffer and softer are told apart by + / − glyphs and solid / dashed outlines.
  - Dark (berlin): both ends of the map are light, so the glyphs do the work.
  - Light (vik): both ends are dark, so again the glyphs do the work.
  - Normal wall is the opposite lightness in each theme.
- **Deuteranopia and protanopia:** softer reads blue and stiffer reads olive-brown in both themes.

## Fixed during QA
- next-themes' inline script triggered a React 19 console error. It's now marked as a JSON data block; `index.html` sets the class before first paint.
- NumberFlow's mask padding pushed counted numbers below their neighbours; set the mask to 0.
- Live rail map was short and its axis titles wrapped. It now uses compact axis titles at 18 px, the glyph key on one row, and a taller card.
- **Light theme:**
  - the probe shaft rendered near-black (metal under dim light), so it now uses a lighter base colour;
  - unscanned wall darkened to `#BCC1D4` so it separates from beige normal wall.
- **Fit-window label:**
  - it collided with the "4 N limit" label in narrow charts;
  - it now sits at the bottom of the window, else just under the force-limit line, and is skipped if neither fits.
- `FitReadout` needed 2 × 2 in narrow cards; it gained a `columns` prop, replacing two CSS overrides.
- Results: the selected-cell card covered the tube at 1440; the camera now shifts right while a cell is selected.
- Full-tube Results runs showed the tube small, so the camera is closer.
- **Shared fields:**
  - `SwitchField` and `NumField` still used the old dark-only tokens; help text was light grey on white and failed axe in light;
  - they now use tokens.
- The top-bar Stop label was 16 px, below the floor; it's now 19 px.
- The toast description was 17 px, raised to 18 px. Toast durations now 4 s, or 8 s with an action (rule 11).
- Live now shows the probe position in words ("probe at x 45 mm, θ 235°") for rule 9.

## App-feel rules (`app-feel.md`) — status
| # | Rule | Status |
|---|---|---|
| 1 | Type floor 18 px; key readouts ≥ 32 px | Met (textfloor). **Exception:** proportional lining figures rather than tabular, because Mona Sans' tabular zero is dotted (Task 01). |
| 2 | One radius scale | Met with design.md values (controls 10, cards 16, pills full), not the research's 8 and 12. |
| 3 | Elevation differs by theme | Met. Light: white cards, two-layer soft shadow. Dark: lighter surfaces, hairline borders, no shadow. |
| 4 | Five control states | Met: Chakra variants, a 0.98 press scale and a hover fill on segments. Selected segment is a solid ink block. Focus ring is 2 px `accent`. |
| 5 | Motion: one curve, fixed durations | UI: one curve, 120 / 180 / 240 ms. **Exception:** the three 05 camera moments run 0.7–2.5 s; that is the designed hero. User orbit takes over until the next shot. |
| 6 | Reduced motion | Met. Camera moments become cuts; NumberFlow and the theme cross-fade are off; CSS transitions go to 0. |
| 7 | Red, yellow and cyan only in chips | Met. Plus Stop, the one red-filled control. |
| 8 | One accent | Light: indigo `#3A43B0`. Dark: probe-light cream `#FFF4D6`, kept from 05 because it doubles as the probe glow. Neither is green or a status hue. |
| 9 | First paint answers "what is it doing" | Met. Live shows phase, presses done/planned, elapsed, left, saved vs raster, probe position and the live map, with the 3D tube as hero. |
| 10 | Stop one click, start two | Met. Start opens a dialog with presses, minutes and limits. Stop and Esc act at once. Delete run and Clear data confirm. |
| 11 | Toasts for background events | Met. Bottom-right, max 3, 4 s / 8 s. Faults are banners with named actions. |
| 12 | Empty, loading and done states | Empty: icon, sentence, action on every panel. Loading: step text ("Starting simulator…", "Homing…"). Done: complete state with See results / New scan. No skeletons, because nothing loads long enough to need one. |
| 13 | One icon set | Met: lucide only. Icon-only buttons have `aria-label` and `title`. |
| 14 | Themes are designed pairs | Met. Each token has an explicit pair; the scene's background, lights, bloom, probe and colour map switch with the theme. |
| 15 | Chart rules | Mostly met: titles, axis units, faint grid, one highlighted series, hover readout on Device and Results, one-line summaries on Device and Calibration. The Live chart has no hover; nobody hovers during a scan. |

## Left for later
- **Wall dent** while pressing (optional in the plan): not done. The contact ring and tip travel stay.
- **Follow-probe camera** is close up for a lecture hall. Presenter mode forces Outside view.
- **Setup's region diagram** scales its labels to about 15 px at 1440 (the rail is narrower). It's 18 px at 1920.
