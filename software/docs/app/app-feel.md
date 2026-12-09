# App feel: what makes instrument apps feel finished

Research for the Palpation Mapper app (React 19 + Chakra UI v3 + react-three-fiber, Chrome on a MacBook, projected at 1920×1080). Goal: the "Bambu X1" feel (polished, friendly, satisfying), not the "Ender 3" feel (works, bare). Written 2026-11-23.

**Limits of this research.** Vendors publish behaviour (what a screen shows, what a run does) far more than visual specs (radii, shadows, durations). Behaviour below comes from the cited vendor pages. Items marked *(seen, not verified)* come from general familiarity with the products and were not checked against a screenshot in this session. Numbers in the rules come from published specs (Material 3, Apple HIG, Chakra UI v3 source) rather than from the vendor apps.

## What we looked at

### Bambu Studio (Device tab) and Bambu Handy
- **One page answers "how is the print going".** The Device page is three columns: status tracking left, controls middle, monitoring (hotend, bed, speed, fan) right, with time remaining, layer count and percent ([Bambu wiki, print progress](https://wiki.bambulab.com/i/1107)).
- **Errors are coded, explained and linked.** HMS pops an error with a code on screen, pushes it to the phone app, and links each code to a wiki page via QR code ([HMS intro](https://wiki.bambulab.com/en/x1/troubleshooting/intro-hms), [error codes](https://wiki.bambulab.com/en/hms/error-code)). Warnings collected during a print are listed, not just flashed.
- **The latest Handy refresh moved the key facts and controls to first paint:** status, progress, nozzle temperature and filament on load; speed and light on the main screen instead of in menus; "modernized icons and motion graphics" ([Bambu forum announcement](https://forum.bambulab.com/t/bambu-handy-update-next-gen-ui-smarter-controls-and-filament-inventory/254777)). Users complained when layer count went missing: removing a number people rely on is noticed.
- **Dark mode is tuned, not inverted.** Studio added dark mode in 1.4 following the OS setting, then shipped follow-up fixes such as making dark models visible in the dark status panel ([release 1.7](https://wiki.bambulab.com/en/software/bambu-studio/release/release-note-1-7), [GitHub releases](https://github.com/bambulab/BambuStudio/releases?page=2)). Lesson: a 3D preview needs its own lighting/background check per theme.
- *(seen, not verified)* One brand green (#00AE42) is the only accent; white rounded cards on a light grey canvas; the camera feed is a large tile at the top of Handy's device page.

### Formlabs PreForm and Dashboard
- **Status = three numbers.** Dashboard shows current layer, resin level and expected completion time per printer, plus a Timeline of active jobs and idle printers ([Tracking print progress](https://formlabs.com/support/Tracking-Print-Progress-with-Dashboard/)).
- **A heat map of wear on a physical part.** The redesigned Dashboard shows tank heat maps of most and least used areas, next to a per-printer status overview ([The new Dashboard](https://formlabs.com/blog/the-new-formlabs-dashboard/)). Closest analogue to our stiffness map.
- **Physical action waits for a human.** On the printer, a job sent from PreForm is queued and waits for "Print Now"; the home screen shows the current print or the most likely next one; later firmware added "smoother transitions" ([Inside the new PreForm and firmware](https://formlabs.com/blog/formlabs-new-software-announcement/)).
- **Same account, two apps, one switch.** Signed into PreForm, you flip between the current job and live printer activity in Dashboard ([Dashboard overview](https://formlabs.com/support/Dashboard-Overview-and-Setup/), [Logging in via PreForm](https://formlabs.com/support/Logging-in-to-Dashboard-via-PreForm/)).
- **Notifications are for state changes only:** print started, finished, interrupted ([Dashboard support hub](https://formlabs.com/support/software/dashboard/)).

### Prusa Connect
- **Per-printer dashboard gathers "all the important data"** including the latest camera snapshot; header buttons give one-click temperature and filament actions ([Prusa blog](https://blog.prusa3d.com/prusa-connect-a-network-solution-for-remote-control-of-3d-printers_90364/)).
- **Queue as a timeline** showing when each job finishes (same source).
- **Notifications are user-chosen by status type**, sent to Slack, Discord, Telegram or desktop (same source).
- **Roles shape the UI:** view-only users (e.g. students) see status without controls (same source).
- Mobile app's main screen is a sortable list with status, temperatures, filament, active job ([Prusa mobile app](https://blog.prusa3d.com/prusa-mobile-app-for-android-and-ios_102881/)). Compared with Bambu, Prusa reads as functional: dense, fewer transitions, less hierarchy.

### Opentrons App and Flex touchscreen
- **Running screen shows one thing:** the current step, plus large stop and play/pause buttons. A swipe reveals a compact list with the current step pinned on top ([Flex: protocol run](https://docs.opentrons.com/flex/touchscreen/protocol-run/)).
- **End states take over the screen:** a large "Run completed" (green) or "Run failed" (red) message matching the robot's LED bar, readable from across the lab; tap for a summary with "Run again", "Return to dashboard", "View error details" (same source).
- **Errors offer named recoveries,** not just "OK": retry step, skip, retry with new tips, cancel, chosen per error type (same source, robot software ≥ 8.0).
- **Status has a fixed vocabulary of colour + motion pattern:** white solid idle, white pulsing busy, green solid running, green pulsing complete, blue pulsing paused, yellow solid software error, yellow pulsing recovery, red triple-blink physical error ([Flex: robot](https://docs.opentrons.com/flex/system-description/robot/)). Pattern carries meaning alongside colour.
- **The design system was unified slowly** through shared naming and a regular design/engineering component review ([Opentrons, unifying design systems](https://opentrons.com/archives/news/unifying-opentrons-design-systems-lessons-from-3-years-of-unification-work)). Consistency is the product.

### Apple Health / Fitness charts (via HIG and WWDC22)
- **A chart highlights a few key facts;** pick the mark for the message, combine marks only if it adds clarity ([HIG: Charts](https://developer.apple.com/design/human-interface-guidelines/charts)).
- **Never colour alone:** Health uses two marker shapes for blood pressure; add separation between adjacent colour areas (same source).
- **Small charts are previews** (no grid, no labels, no interaction); large charts get axes and labels so values can be estimated, and interaction for exact values ([WWDC22 110342 notes](https://wwdcnotes.com/documentation/wwdc22-110342-design-app-experiences-with-charts/)). Going small→large preserves values, context and state.
- **Grey out to highlight:** Health removes colour from the rest to point at min/max heart rate; axis range adapts when there is no natural max ([WWDC22 110340](https://developer.apple.com/videos/play/wwdc2022/110340/)).
- **Every chart has a text summary** stating the main message in actual values, not "high" or "low" (HIG: Charts).
- **Interaction never hides critical info;** hit target can be the whole plot area (HIG: Charts).

### Linear (interaction polish, theming)
- **Themes are generated, not hand-picked:** three inputs (base, accent, contrast) in LCH space generate every surface elevation for both light and dark; previously each theme needed 98 variables ([How we redesigned the Linear UI](https://linear.app/now/how-we-redesigned-the-linear-ui)).
- **Light and dark differ in direction, not by inversion:** text and neutral icons darker in light, lighter in dark; accent's influence on neutrals was reduced (same source).
- **Chrome recedes so content wins:** sidebar dimmed "a few notches"; unneeded dividers removed and the rest softened; fewer and smaller icons; warmer, less saturated greys ([Behind the latest design refresh](https://linear.app/now/behind-the-latest-design-refresh)).
- **Headings in a display cut** (Inter Display), body in Inter (first source).
- *(seen, not verified)* Hover states are instant-feeling (about 100 ms), every action has a keyboard shortcut shown in its tooltip, and toasts are small, bottom-anchored and auto-dismiss.

### Reference specs used for numbers
- **Material 3 motion:** standard `cubic-bezier(0.2,0,0,1)`, decelerate (enter) `(0,0,0,1)`, accelerate (exit) `(0.3,0,1,1)`; durations 50–1000 ms in 50 ms steps; "duration should increase as the area/traversal … increases" ([M3 Motion, material-components-android](https://github.com/material-components/material-components-android/blob/master/docs/theming/Motion.md)). State-layer opacity: hover 8 %, focus and pressed 10 %, dragged 16 % ([Flutter M3 token data](https://flutter.googlesource.com/mirrors/flutter/+/ab928834af66c8fc64c5295d2bc622f7a331e0d7/dev/tools/gen_defaults/data/state.json)).
- **Apple HIG Dark Mode:** base backgrounds dimmer (recede), elevated brighter (advance); minimum 4.5:1, aim for 7:1 for custom colours and small text; dark colours "aren't necessarily inversions" ([HIG: Dark Mode](https://developer.apple.com/design/human-interface-guidelines/dark-mode)).
- **Apple HIG Motion:** purposeful, brief, optional; never the only carrier of information; let people cancel it and don't make them wait for it ([HIG: Motion](https://developer.apple.com/design/human-interface-guidelines/motion)).
- **Chakra UI v3 tokens (our library):** durations fastest 50, faster 100, fast 150, moderate 200, slow 300, slower 400, slowest 500 ms ([source](https://github.com/chakra-ui/chakra-ui/blob/main/packages/react/src/theme/tokens/durations.ts)); easings incl. `ease-in-smooth` `(0.32,0.72,0,1)` ([source](https://github.com/chakra-ui/chakra-ui/blob/main/packages/react/src/theme/tokens/easings.ts)); shadows: light uses gray.900 at 10–20 % alpha, dark uses black 64 % plus a 1 px inset gray.300 highlight ([source](https://github.com/chakra-ui/chakra-ui/blob/main/packages/react/src/theme/semantic-tokens/shadows.ts)); radii l1/l2/l3 = xs/sm/md ([source](https://github.com/chakra-ui/chakra-ui/blob/main/packages/react/src/theme/semantic-tokens/radii.ts)).

## Patterns that recur

1. **First paint answers the main question.** Bambu, Formlabs and Prusa all put state, progress and time remaining on screen at load, as numbers, without a click. Opentrons strips the running screen to the one current step.
2. **A small, fixed status vocabulary.** Opentrons: eight colour + pattern states, mirrored on screen and on the robot. Formlabs and Prusa notify only on state changes. Status is a word, not a colour.
3. **Big, always-present stop.** Opentrons puts large stop and pause on the run screen. Physical motion starts only after an explicit human press (Formlabs "Print Now").
4. **Errors come with a next step.** Bambu links every code to a fix; Opentrons offers named recovery choices. No bare "Error" dialogs.
5. **End states are events.** Opentrons takes over the screen for done/failed and then shows a summary with the next action. Finishing feels like an outcome, not a progress bar silently reaching 100 %.
6. **Chrome recedes, content leads.** Linear dims navigation and removes dividers; Bambu uses one accent colour; Apple greys out everything except the point of interest.
7. **Dark is designed separately.** Apple: brighter means closer. Linear: neutrals move in opposite directions per theme. Bambu: the 3D panel needed its own dark-mode fix.
8. **Motion is short and tied to cause.** Apple and Material: brief, purposeful, cancellable, longer only for bigger travel. Nobody in this set uses decorative motion on frequent actions.
9. **Charts: few facts, text summary, shape + colour.** Apple's rules are the clearest; Formlabs' tank heat map shows a spatial map works as a status object when it sits next to plain numbers.
10. **Consistency beats novelty.** Opentrons spent three years unifying components; Linear generates both themes from three inputs. The "finished" feel comes mostly from every button, card and chip behaving the same way.

## Rules for this app

Constraints these rules respect: body text ≥ 4.5:1, key numbers ≥ 7:1, nothing under 17 px at 1920×1080; colour never carries meaning alone; `prefers-reduced-motion` honoured; red, yellow and cyan appear only in filled status chips (with icon and word).

1. **Type floor and numbers.** No rendered text below 18 px at a 1920×1080 viewport (labels, axis ticks, chips and tooltips included); body 18–20 px; key readouts (force, depth, presses done/total, time left) ≥ 32 px with `font-variant-numeric: tabular-nums`, so digits don't jitter while updating. *Check:* Playwright at 1920×1080 walks all text nodes and fails on any computed `font-size` < 18 px; record a live scan and confirm readouts don't shift width.

2. **One radius scale, nested correctly.** Controls (buttons, inputs, segmented controls, tabs) 8 px; cards and panels 12 px; dialogs and drawers 16 px; status chips and toggles full pill (9999 px). A rounded element inside a padded card uses outer radius − padding (min 4 px). *Check:* inspect each component type in the screenshot set; no other radius values appear (grep theme overrides for stray `borderRadius`).

3. **Elevation differs by theme.** Light: canvas `gray.50` (~#F7F8FA), cards pure white with `0 1px 2px rgba(16,24,40,.06), 0 1px 3px rgba(16,24,40,.10)`, floating layers (menus, dialogs, toasts) `0 12px 32px rgba(16,24,40,.16)`. Dark: canvas ~#111316 (not #000), cards one step lighter ~#1A1D21, floating ~#24282E, each with a 1 px `rgba(255,255,255,.08)` border; depth reads from lightness, not shadow. *Check:* sample pixels in light and dark screenshots: in dark, card L\* > canvas L\* and floating > card; in light, cards are #FFFFFF and shadow is visible but no darker than #E4E7EC at its edge.

4. **Every control has five visible states, in both themes.** Rest; hover = +8 % on-surface overlay; pressed = +12 % overlay and `scale(0.98)`; selected = filled accent tint plus a non-colour cue (check icon, bold weight or underline bar); disabled = 40 % opacity and `cursor: not-allowed`. Keyboard focus shows a 2 px accent ring at 2 px offset with ≥ 3:1 contrast against the surface. *Check:* Playwright hovers, presses (mouse down without release) and tabs to every button, tab, chip-filter and list row; screenshot each state in light and dark; reviewer confirms all five are distinguishable in greyscale.

5. **Motion uses three curves and four durations.** In-place change `cubic-bezier(0.2,0,0,1)`; entering `cubic-bezier(0,0,0,1)`; exiting `cubic-bezier(0.3,0,1,1)`. Durations from Chakra tokens only: 100 ms (`faster`: hover, press, colour), 150 ms (`fast`: chips, toggles, tooltips), 200 ms (`moderate`: popovers, toasts, tab content), 300 ms (`slow`: dialogs, drawers, panels). Exits use the next shorter step. Only the 3D camera may move longer, ≤ 600 ms, and any user input cancels it. *Check:* grep source and theme for `transition`/`animation`/`duration` values outside {100,150,200,300} ms and the three curves; time a dialog open in a DevTools performance trace.

6. **Reduced motion is a designed mode.** With `prefers-reduced-motion: reduce`: no slides, scales, camera flights or pulsing; state changes become ≤ 100 ms opacity crossfades or instant; the 3D view jumps to the target pose; live values and the map still update. *Check:* Playwright `reducedMotion: 'reduce'`, run a simulated scan, record video; nothing translates or scales, and every screen still shows the same information.

7. **Status chips are the only place for red, yellow and cyan.** Chips are filled pills, ≥ 32 px tall, 18 px text, with a leading icon and a word, from one fixed vocabulary (e.g. Disconnected, Connecting, Ready, Scanning, Paused, Done, Needs attention, Fault). Each state differs in icon and word, not only colour. *Check:* screenshot every chip state; convert to greyscale and run deuteranopia/protanopia simulation; each is still identifiable. Pixel-sample all other screens: no red/yellow/cyan outside chips.

8. **One accent, chosen away from status hues.** A single interactive accent (indigo/violet family, e.g. ~#4F46E5 light, ~#8B93FF dark) for primary buttons, selection, focus and links; not green either, since green reads as "ready/normal". Navigation and secondary chrome stay neutral grey and slightly dimmer than content (Linear's rule). *Check:* screenshot review: accent appears only on interactive or selected elements; hue differs from chip red/yellow/cyan by ≥ 30° in LCH.

9. **First paint answers "what is the robot doing".** On the scan screen at 1920×1080, without scrolling or clicking: status chip, presses done/total, time left, current position (axial mm, angle °) and the live map are all visible; the 3D map takes ≥ 50 % of the viewport; no more than 7 key numbers compete at once (the rest go behind tabs or a drawer). *Check:* one screenshot mid-scan; count numbers in large type; measure the canvas box.

10. **Stop is always one click; starting motion is two.** A Stop button (≥ 48 px tall, icon + "Stop") is visible on every screen while the robot can move and acts immediately with no confirmation. Starting a scan opens a confirm sheet that states what will happen: mode, number of presses, estimated time, max depth 4 mm / force 4 N. Deleting a saved run also confirms. *Check:* click through start → stop in the simulator; Stop has no dialog; Start and Delete do, and their text names the numbers.

11. **Toasts for background events, never for decisions.** Toasts (saved, exported, connected, scan finished) appear bottom-right, enter in 200 ms, auto-dismiss after 4 s (8 s if they carry an action such as "Undo" or "View"), stack at most 3, and carry an icon + word. Errors that need a choice are inline banners or dialogs with named recovery actions ("Retry press", "Skip cell", "Stop scan"), never a bare "OK". *Check:* trigger each event in the simulator, screenshot; time the dismissal; inject a simulated fault and confirm the recovery choices are named verbs.

12. **Every panel has a designed empty, loading and done state.** Empty: an icon, one sentence and the single next action (e.g. "No scans yet" + "Start a scan"), never a blank panel or empty axes. Loading or connecting: step text ("Opening port…", "Homing…") with a progress bar or a skeleton matching the final layout; no bare spinner longer than 1 s. Done: the map stays, a summary card shows presses used, time taken and findings ("2 areas stiffer than normal"), with "Run again" and "Save". *Check:* Playwright shoots each panel in empty, loading (simulator throttled), and done states in both themes.

13. **One icon set, one stroke, two sizes.** All icons from one library at one stroke weight, 20 px inline with text and 24 px in buttons; icon-only buttons have a tooltip and `aria-label`. *Check:* grep imports for a single icon package; screenshot review for mixed styles; Playwright asserts every icon-only button has an accessible name.

14. **Themes are designed pairs, not inversions.** Each colour token has an explicit light and dark value. Dark text is off-white (~#E6E8EB), never pure white on pure black; saturated colours are lightened and desaturated in dark; the 3D scene's background, lighting and tube material switch with the theme; the colour-map legend and its labels pass contrast in both. *Check:* side-by-side screenshots of every screen; contrast checker on body (≥ 4.5:1) and key numbers (≥ 7:1) in each theme; the tube's lit and shadowed sides both stay distinguishable from the background.

15. **Charts follow Apple's chart rules.** Each chart has a title, units on its axes, gridlines at ≤ 1 px and low contrast, one highlighted series with others greyed, distinct marker shapes where series could be confused, a hover crosshair/tooltip over the whole plot area, and a one-line text summary in actual values (e.g. "Peak 3.1 N at 2.4 mm"). Small previews drop grids and interaction. *Check:* screenshot each chart in both themes and in greyscale; hover anywhere in the plot area to confirm the tooltip; read the summary line against the data.
