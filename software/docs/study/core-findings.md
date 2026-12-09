# Core findings from test hardening (task 02b, node B1)

Written 2026-11-24 by the overnight study run. Review round 1 (11/24) corrected F10's extent, added F12 and fixed two untraceable numbers in F6 and F8. Review round 2 (11/24) corrected F10's suggested fix and F6's percentages, split F1 into the case each fix addresses, and added observation O8. **Nothing under `ui/core/src` was changed.** Each bug below has at least one minimal test marked `it.fails`. An `it.fails` starts failing (and so flags itself) once the behaviour it names is fixed; then the `.fails` can be removed. F1 and F10 have several, and which of them flip depends on which fix is chosen: each section says so. The main session decides what to fix after the merge.

All evidence is from the simulator.

| # | Severity | Where | One line |
|---|---|---|---|
| F1 | **Medium** | `metrics.ts` `normalReference` | The normal reference is a median, so it locks onto the abnormal cells once they are the majority. Adaptive can get there by refinement alone, with a normal majority in its coarse pass |
| F4 | **Medium** | `scan.ts` `reset` / `start` loop | `reset()` mid-run doesn't cancel the move in flight; the abandoned run tares and presses once more |
| F2 | Low | `metrics.ts` `findClusters` + `planner.ts` `refinePoints` | After refinement, the coarse press at the centre of a flagged cell is dropped and never re-pressed |
| F3 | Low | `planner.ts` `gridPoints` (coarse pass) | If a span isn't a multiple of the coarse step, an edge strip is never covered by the coarse pass |
| F5 | Low | `metrics.ts` `withRelative` | `cls` is decided before rounding, `relStiffness` is stored after, so they can disagree at a threshold |
| F6 | Low | `physics.ts` `analyzeSamples` | Contact is the first sample over 0.05 N, so one glitch during the approach moves contact |
| F7 | Low | `scan.ts` `stop` (from paused) | A run stopped from pause is saved without its phantom |
| F8 | Low | `physics.ts` `analyzeSamples` / `fitCurve` | The fit-window fallback drops the estimate ~5–7 %, so very stiff spots aren't monotone |
| F9 | Low | `metrics.ts` `findClusters` | A finding centred in (359.95°, 360°) is reported at θ = 360.0, outside [0, 360) |
| F10 | Low | `physics.ts` `fitCurve` vs `analyzeSamples` | A sample on a fit-window edge is in one fit and not the other (a float tie, and contact rounded to 1 µm in one of them). On the simulator this is about a quarter of ordinary presses: the curve readout's k differs from the map's by 0.5–1.1 %, and by about 9 % in one stiff-spot case |
| F11 | Low (high if that grid is used) | `metrics.ts` `findClusters` (same root as F2) | With a coarse step equal to the fine step in x (5 mm × 10° coarse), every lump is split into one-column findings: one hit plus several false alarms per pocket |
| F12 | Low | `metrics.ts` `detectionSummary` | Mean presses and minutes per mode include scans stopped early, so one stopped scan skews the Trials screen's "N× fewer" ratio |

---

## F1. The normal reference collapses when abnormal cells are the majority (medium)

**What.** `normalReference` starts from the median of all presses and re-takes the median of the cells classed normal, up to four times. If more than half the presses are stiffer (or softer), the first median is already an abnormal value. The "normal" set is then the abnormal cells, and the real wall is classed the other way.

**Evidence.**
- Synthetic: 45 cells at k = 1, 55 at k = 3. All 45 normal cells are classed softer (`normalise.test.ts`, `it.fails` "with 55 % of cells stiffer…").
- Simulator, lump fills the region: a tight 20 mm × 30° sector around hard pocket 1 (x 30–50, θ 275–305°). The reference becomes 2.44, against ≈ 0.95 normally. **Both raster and adaptive miss the hard pocket,** and raster reports four "softer than normal" corners (two `it.fails`, one per mode: "F1: a tight sector over one hard pocket still finds it (raster)" and "… (adaptive)"). Here 5 of the 9 coarse presses are on the lump too.
- Simulator, adaptive only (added in review round 2): a 30 mm × 60° sector with hard pocket 1 in it (x 25–55, θ 240–300°), default phantom, core's own margin of one cell. Raster finds the lump with no false alarm. In the adaptive scan 4 of the 20 coarse presses are on the lump, so the coarse pass has a clear normal majority and flags the right cells; refinement then adds fine presses on and around the lump until more than half of the scan's 54 presses are on it. The final classification flips: **adaptive misses the lump and reports five "softer than normal" findings, where raster is correct.** `it.fails` "F1: a 30 mm × 60° sector over one hard pocket: adaptive still finds it, as raster does", with a plain test "F1 preconditions (30 mm × 60° sector…)" for the shares. Synthetic version: `it.fails` "F1: with a normal majority in the coarse pass, fine presses on the lump do not flip the reference". A probe over sectors containing pocket 1 (x spans of 20–60 mm, θ spans of 30–90°, default phantom) found 29 in which raster found the lump, adaptive missed it, and fewer than half of the coarse presses were on the lump. So this is not one unlucky sector: it is what a small demo sector does.
- In the study, the same thing appears as the demo sector with two hard pockets at margin 0: 0/30 adaptive runs correct (`docs/study/REPORT.md` Q5).
- Share of presses classed abnormal on the default phantom (seed 571). **Adaptive concentrates presses around abnormal cells, so its share is higher than raster's.**

  | Run | Presses | Share abnormal |
  |---|---|---|
  | Demo sector, adaptive | 117 | 0.44 |
  | Demo sector, adaptive, pockets 1–3 all hard | 157 | 0.49 |
  | 100 mm section, adaptive | 452 | 0.21 |
  | Full tube, adaptive | 572 | 0.16 |
  | 25–55 mm × 270–315°, adaptive | 64 | 0.48 |

**How it affects results.** For the full tube and the 100 mm section there is a wide margin. **The demo sector is close to the edge.** A sector chosen to show two or three lumps on stage, or a smaller sector, can cross 50 %. Every reading in the run then flips at once. The study (B2) should report the abnormal share per run and flag any run above about 0.45.

**Suggested fix (pick one; none has been implemented or run in the study).**
- Take the reference from the coarse pass only in adaptive mode. It is an unbiased sample of the wall and is the same set as the planner already uses. Raster keeps all presses. **This addresses the adaptive-only case** (a normal majority in the coarse pass, tipped over by refinement), which is the one that bites the demo sector. **It does not address the case where the lump fills the region:** in the tight sector the coarse pass is 56 % on the lump, and with this fix the hard pocket is still missed (and adaptive gains a "softer than normal" false alarm).
- Or use the calibration run's mean stiffness as the reference when one exists. This addresses both cases.
- Or a robust mode (densest cluster) rather than the median.

The first is the smallest change.

**Which `it.fails` flip with the first fix** (checked in a scratch copy with `withRelative` taking the reference from the coarse presses when a run has any; the rest of the suite stayed green, 173 passed): the adaptive-only pair ("with a normal majority in the coarse pass…" and "a 30 mm × 60° sector…") flip to passing and can lose their `.fails`. The three others stay expected failures: "with 55 % of cells stiffer…" (raster presses), and the two tight-sector tests.

## F4. `reset()` during a run lets the abandoned run press once more (medium)

**What.** `reset()` (also called first thing by `start()` and `replay()`) bumps the controller token and releases the pause gate. It does not stop the source. The loop checks the token only before `planner.next` and after `press`. It doesn't check between `moveTo`, `tare` and `press`. So if the reset lands while the probe is moving, the old loop finishes the move, tares, and **presses the wall again**, interleaved with whatever the new run or replay is doing. Its `finally` also calls `this.unsubSamples?.()`, which by then holds the new run's subscription. By code reading, that cuts the new run's live sample stream. The test doesn't cover the stream.

**Evidence.** `scan-controller.test.ts`, `it.fails` "after reset() while the probe is moving…". Reset at press 6, while moving: press calls go 6 → 7.

**Reachability.** `store.replayRun` → `controller.replay` → `reset()`. The Results and Trials screens have Replay buttons. If they can be reached during a live scan, the machine keeps moving and pressing in the background while the UI shows a replay. `disconnect()` is safe, because it disconnects the source right after resetting.

**Suggested fix.** In `reset()`, if a run loop is active, call `this.source.stop()` (or refuse to reset and require Stop first). Add `if (token !== this.token) return;` after `moveTo` and after `tare`. In `start()`, keep the unsubscribe function in a local and call that in `finally`.

## F2. The coarse press at a flagged cell's centre is lost after refinement (low)

**What.** The planner doesn't re-press the coarse point when it refines, which is correct: that point is already on the fine lattice. `findClusters` then drops every coarse press that was refined, which is the 11/23 fix against bridging. So **the strongest reading in the flagged cell, at its centre, is in neither the coarse nor the fine evidence.**

**Evidence.**
- `clustering.test.ts`, `it.fails` "after refinement, a coarse press at a fine lattice point still counts…". A stiffer coarse press surrounded by 24 normal fine presses gives no finding. A raster press at the same point would.
- The 11/23 regression test passes, but its cluster centres land 0.6 mm off the blob centres because of the hole.
- Exploratory: shrinking all pockets to Ø15, Ø10 and Ø8 (20 seeds each, 100 mm section) changed no detections. With the 5 mm falloff the simulated lumps are too wide for this to bite, but a real small, sharp lump could.

**Suggested fix.** In `findClusters`, keep a refined coarse press as a fine-size cell at its own point instead of dropping it. That fills the hole and still doesn't bridge, because the cell is only 5 mm × 5°.

## F3. The coarse pass leaves an edge strip uncovered when a span isn't a multiple of the coarse step (low)

**What.** The coarse lattice runs from `x0`/`th0` in whole steps and stops at the last point ≤ `x1`/`th1`. The fine lattice can extend further. With 15° coarse and 5° fine, a sector of 210–310° has its last coarse row at 300°. Fine rows at 305° and 310°: 310° is 10° from the last coarse row, beyond its 7.5° half-cell. **Adaptive can't look there; raster does.**

**Evidence.** `planner.test.ts`, `it.fails` "a 100° sector…". Thirteen fine points at θ = 310° aren't covered. A property test shows coverage always holds when the spans are whole multiples of the coarse step. That includes the full tube, the 100 mm section and the demo sector.

**Effect.** None for the documented regions. It matters for custom sectors in Setup. For B2's "one coarser" grid, every region span must stay a multiple of the coarse step, or the comparison is unfair to adaptive.

**Suggested fix.** Append a final coarse row or column at `x1`/`th1` when the span isn't a whole multiple, or snap custom regions to the coarse step in Setup.

## F5. Stored `relStiffness` and `cls` can disagree at a threshold (low)

**What.** `withRelative` classes the unrounded ratio but stores `relStiffness` rounded to 4 decimals. A ratio of 1.49996 is stored as 1.5 and classed normal, while `classify(1.5)` is stiffer.

**Evidence.** `normalise.test.ts`, `it.fails` "re-classifying a stored press from its relStiffness…".

**Effect.** Anything that re-classifies from stored values disagrees with the run in rare boundary cases: a re-threshold sweep in the study, an export reader, or the UI's tooltip next to the class. B2 should re-threshold from `stiffness / reference`, not from `relStiffness`.

**Suggested fix.** Classify the rounded value: compute `rel`, round it, then `classify(rounded)`.

## F6. One force glitch during the approach sets contact early (low)

**What.** Contact is the first sample above 0.05 N (`CONTACT_THRESHOLD_N`). One spike during the approach moves contact back by up to the whole gap. That shifts the 1–3 mm fit window toward the shallow part of the curve and over-reports depth.

**Evidence.** `physics.test.ts`, `it.fails` "a single 0.06 N spike…": contact moves by 1.2 mm. At the documented force noise of 0.01 N the threshold is 5 σ, so the simulator almost never does this. At 0.02 N it does in about 10 % of presses. Measured on 4,000 normal-wall presses (plain wall at x 0, θ 90°, rng 1–4,000), each compared with the same press at zero force noise (re-measured in review round 2; the earlier "21.1 %" was "one or more approach steps early" and so included the 9.8 %):

| Contact set early by | 0.02 N force noise | 0.01 N |
|---|---|---|
| two or more approach steps (≥ 0.15 mm): a glitch | 392 (9.8 %) | 1 (0.03 %) |
| one approach step and one press step (0.1375 mm) | 6 (0.15 %) | 0 |
| exactly one approach step (0.075 mm) | 444 (11.1 %) | 187 (4.7 %) |
| one press step (0.0625 mm) | 330 (8.3 %) | 279 (7.0 %) |

One step early is ordinary jitter at the true contact point, not a glitch. HX711 boards are known to glitch now and then.

**Suggested fix.** Require 2–3 consecutive samples over the threshold, or find contact by fitting the loaded part of the curve back to zero force.

## F7. A run stopped from pause loses its phantom (low)

**What.** `stop()` from paused calls `finish("stopped", …)` without the phantom. Stopping during a press passes `opts.phantom`.

**Evidence.** `scan-controller.test.ts`, `it.fails` "stopped from paused, the run keeps its phantom…". Such a run can't be replayed against the phantom it was taken on ("so replays stay honest", `types.ts`).

**Suggested fix.** Keep the start options' phantom on the controller (for example `this.phantom`) and use it in `finish`.

## F8. The fit-window fallback makes the estimate drop at very stiff spots (low)

**What.** When a force-limited press leaves fewer than 4 samples in the 1–3 mm window, the fit falls back to p ≥ 25 % of max depth. That window takes in the shallower, lower-slope part of the curve. At 4 N this happens at k ≈ 3.0–3.15 N/mm, about 5× the documented normal wall. Raising k by 5 % there lowers the estimate by about 4 % (3.96 → 3.80 at one contact gap, the test's case). Other contact gaps were not tabulated.

**Evidence.**
- `physics.test.ts`, `it.fails` "…across the fit-window fallback (k 3.00 → 3.15 N/mm)". fast-check found it with `FC_SEED=1`.
- The passing property shows monotonicity for k ≤ 2.8 N/mm in steps of ≥ 5 %.

**Effect.** None at the documented values: hard pockets are 3 × 0.6 = 1.8 N/mm. If the real foam is stiffer than estimated, or the force limit is lowered, PLA pockets move into this band.

**Suggested fix.** Accept the 1–3 mm window with ≥ 3 samples. Better, fit the force model F = k d (1 + 0.15 d), or fit over a fixed force band rather than a fixed depth band.

## F9. A finding just below 360° is reported at 360.0 (low)

**What.** `findClusters` sets `theta: +wrapDeg(theta).toFixed(1)`: it wraps first and rounds second. A circular mean in (359.95°, 360°) wraps to itself and then rounds to 360.0, which is outside [0, 360).

**Evidence.**
- Found by the rotation property in `clustering.test.ts` once it was given dense scenes across the seam (B1 review fix, 11/24): `FC_SEED=5` and others drew a blob whose weighted centre landed at about 359.96°.
- Minimal case, `clustering.test.ts`, `it.fails` "a finding centred just below 360° is reported in [0, 360)": fine cells at x 50, θ 355° (rel 2.5), 0° (rel 2.5) and 5° (rel 2.44) give one finding at θ = 360.
- The rotation property allows exactly 360 for this reason and still rejects anything else outside [0, 360).

**Effect.** Small. Distances use `angleDiff`, so detection and `compareRuns` treat 360 as 0. An exported finding or a readout can show "360.0°", and any code that buckets θ by `Math.floor(theta / step)` gets an index one past the end.

**Suggested fix.** Round, then wrap: `theta: wrapDeg(+theta.toFixed(1))`.

## F10. The force-curve readout and the map fit different windows on about a quarter of presses (low)

**What.** `analyzeSamples` (the k the map uses) works on raw float differences `d − contact`. `fitCurve` (the k the force-curve panel shows) works on `curvePoints`, where contact and every p are rounded to 1 µm. The simulator steps 0.0625 mm while pressing, so 1 mm and 3 mm are whole numbers of steps (16 and 48) and on most presses a sample lands exactly on a window edge. Float rounding then decides whether `analyzeSamples` keeps it: a raw p of 0.9999999999999998 is dropped, while `fitCurve`'s rounded 1.000 is kept. So the two fit windows differ by one sample, and **the map's own k depends on float rounding at the window edges**. The same tie happens at the 25 % mark of short presses (0.1875 against a bound of 0.18750000000000006).

**There is a second cause, and it is the larger one** (review round 2). The approach step is 0.075 mm, so the raw contact depth often ends in a half micrometre (x.xxx5: 534 of 2,000 plain-wall presses). `curvePoints` rounds contact to 1 µm before it subtracts, which moves every p by 0.5 µm. That is 500 times a float-tie tolerance, so it puts an edge sample on the other side of 1 mm or 3 mm whatever tolerance is used for the float tie.

**Extent** (corrected in review round 1; the first write-up said "under 1 %, only on very stiff spots", which was wrong).
- **Ordinary presses.** Default full-tube raster (2,232 presses, documented wall and noise, seed 571): the two windows differ in size on 711 presses; k differs by more than 0.5 % on 553 (25 %) and by 0.005 N/mm or more on 362; the largest difference is 1.10 %. On plain normal wall alone (k 0.6 N/mm, 2,000 presses): windows differ on 602, k by more than 0.5 % on 523, largest 0.88 %.
- **Stiff spots, where the window holds 3 against 4 samples.** k 2.9 N/mm, rng 10: `analyzeSamples` sees 3 raw samples in 1–3 mm, falls back to p ≥ 25 % of max depth and reports 3.65 N/mm; `fitCurve` sees 4 after rounding, keeps the 1–3 mm window and reports 3.99 N/mm. **9.2 % apart.**
- **Short presses.** k 5.2 N/mm, rng 353 (0.75 mm, force-limited): 9 against 10 samples, 0.83 %.
- The first probe (400 presses, rng i = 1–400, k = 2 + 0.1 × ((i − 1) mod 40)): 289 were short (< 1.15 mm), of which 2 differed by more than 0.5 % (0.61 %, 0.83 %). Three of the 111 that were not short also did: 1.05 % (k 2.3, rng 44), 1.31 % (k 2.8, rng 249) and 9.18 % (k 2.9, rng 10). The first write-up counted only the short ones.

**Evidence.** `physics.test.ts`:
- `it.fails` "F10: on the documented normal wall (k 0.6 N/mm, default noise) the readout's k is within 0.5 % of the map's on every press": 47 of 200 presses differ by more.
- `it.fails` "F10: fitCurve's k matches analyzeSamples' when a sample sits exactly on the 25 % edge (k 5.2 N/mm, rng 353)": 0.83 %.
- `it.fails` "F10: fitCurve and analyzeSamples choose the same window when 1–3 mm holds 3 raw samples (k 2.9 N/mm, rng 10)": 9.2 %.
- A plain test, "F10 preconditions…", pins what each case relies on (full-depth presses; a 0.75 mm press; 3 raw and 4 rounded samples), so the `it.fails` tests cannot keep "failing as expected" for another reason.
- The older passing test that compares the two is now named "…on straight-line synthetic walls (not the simulator path: see F10)". On a straight line an edge sample does not change the slope, so it never showed agreement on real presses.

**Effect.**
- The force-curve panel shows a k that differs from the cell it describes by 0.5–1 % on about one press in four. That is small next to the 2 % press noise, but it is visible in a readout that prints three decimals.
- The map's k itself moves by up to about 1 % depending on which side of a float tie an edge sample falls. This is part of the contact-quantization jitter in O2, and the study's results include it.
- At stiff spots near the fit-window fallback (F8) the two can disagree by about 9 %.

**Suggested fix.** Compute both from the same numbers: have `analyzeSamples` call `fitCurve(curvePoints(samples, contactDepth))` with the rounded contact depth. Checked in a scratch copy (review round 2):

| Variant | Default full-tube raster: presses with k more than 0.5 % apart (of 2,232) | The 200 documented-wall presses of the `it.fails` | Suite |
|---|---|---|---|
| As committed | 553 (largest 1.10 %) | 47 | green |
| A tolerance on the bounds (`p >= bound − 1e-6`, `p <= 3 + 1e-6`) in both functions | 420 (largest 0.98 %) | 28 | the documented-wall `it.fails` stays an expected failure; the two single-press F10 `it.fails` flip; `core.test.ts` "matches analyzeSamples' stiffness…" fails (0.57 % against its 0.5 % limit) |
| `analyzeSamples` fits `fitCurve` on the rounded curve points | 0 | 0 | all three F10 `it.fails` flip |

**The tolerance alone does not fix F10** (an earlier version of this section offered it as an equal alternative): it removes the float tie and leaves the contact rounding. A tolerance would have to exceed 0.5 µm and be applied to the same rounded numbers in both functions, which is the first option by another route. With the first option one B1 test needs its tolerance relaxed: `physics.test.ts` "falls back to p ≥ 25 % of max depth…" compares `analyzeSamples` with a slope fitted on raw p to 1e-9, and differs by 5e-4 once k is fitted on rounded p.

## F12. Scans stopped early enter the mean presses behind the "N× fewer" ratio (low; found in review round 1)

**What.** `detectionSummary` scores detection on completed scans only, with the comment "a run stopped early never reached some pockets". Its per-mode `meanPresses` and `meanMinutes` use a different filter: every scan of that mode except those with outcome `error`. A scan stopped after a few presses therefore counts as a full scan in the mean.

**Where it shows.** `ui/app/src/screens/Trials.tsx` line 232: the tile "Adaptive vs raster: N× fewer" is `raster.meanPresses ÷ adaptive.meanPresses`, and the label under it prints both means and run counts.

**Evidence.**
- `detection.test.ts`, `it.fails` "F12: a scan stopped early does not enter the mean presses behind the adaptive-vs-raster ratio": one complete adaptive scan of 100 presses, one stopped after 10, one raster of 400. The adaptive mean is 55, not 100, so the ratio reads 7.3× instead of 4×.
- With the demo sector's documented counts (adaptive 117, raster 247, ratio 2.11×): adding one adaptive scan stopped after 10 presses gives a mean of 63.5 and a ratio of 3.89×; adding one raster scan stopped after 10 presses instead gives a mean of 128.5 and a ratio of 1.10×.
- The B1 test of `detectionSummary` had asserted the stopped scan in the mean (`adaptive.runs` 2, `meanPresses` 75) as expected behaviour. Those two assertions are gone; a new passing test covers the mean over completed scans.

**Effect.** None on this study, which does not use `detectionSummary`. On the Trials screen, any scan stopped early (a normal thing to do during validation) silently moves the headline ratio, in either direction.

**Suggested fix.** Take `byMode` over completed scans only, the same set that is scored. Better still, compute the ratio only over adaptive and raster scans of the same region, since a mean over mixed regions is not a ratio of like with like.

## F11. A 5 mm × 10° coarse grid splits every lump into strips of findings (low; found in B3)

**What.** The study's "finer" coarse grid is 5 mm × 10° over the 5 mm × 5° fine grid. The planner refines only the odd 5° columns, because the even ones are coarse points already (correct, as in F2). `findClusters` then drops every coarse press that has a fine press within half a coarse cell (|Δx| ≤ 2.5 mm, |Δθ| ≤ 5°), which here is every flagged coarse press. What is left are fine columns 10° apart. Fine cells are 5° tall, so neighbouring columns are not adjacent and each becomes its own finding.

**Evidence.**
- Study (B2 data, analysed in B3): with the finer grid, adaptive scored **0/30 runs all correct in every region, margin and noise level**, with 8 false alarms per run on the full tube and section at noise 1× (6 stiffer, 2 softer; 3 in the demo sector), while every pocket was still hit. Median location error rose to 3.4 mm (0.2 mm on the default grid). Numbers: `docs/study/data/analysis/conditions.csv`, experiment `planner`, coarse `finer`. See `docs/study/REPORT.md` (Q1, Q2, appendix A3) and Fig. 2.
- Probe (default phantom, seed 1, section): the default grid gives 3 findings; the finer grid gives 11, e.g. pocket 1 as findings at θ 275, 285, 295 and 305°, each 5° wide.
- Minimal case, `test/study-findings.test.ts`, `it.fails` "one stiffer 3 × 3-coarse-cell lump on the 5 mm × 10° coarse grid gives one finding": 9 coarse and 12 fine stiffer presses give 4 findings. Checked with `.fails` removed: `expected [ …(4) ] to have a length of 1 but got 4`.

**Effect.** None at the documented grid (10 mm × 15°), whose refined coarse presses always have a fine press between them and their neighbours. It decides every "finer" result in the study, which the report labels as an artefact. It would bite anyone who tries a coarse step equal to the fine step in either axis.

**Suggested fix.** The F2 fix covers this too: keep a refined coarse press as a fine-size cell at its own point instead of dropping it. The even columns then fill the gaps, and a 5 mm × 5° cell still can't bridge two lumps.

---

## Observations (not bugs; no `it.fails`)

- **O1. The simulated press reading compresses contrast.**
  - With F = k d (1 + 0.15 d) and the 4 N limit, a normal press reports about 1.6 k, the secant slope over 1–3 mm. A hard (3.0×) press is force-limited near 1.8 mm and reports about 1.41 k.
  - So hard pockets read about 2.5× relative (finding `meanRel` 2.49 on the default phantom), not 3.0×. Soft (0.5×) reads about 0.51×.
  - B2's "inclusion strength" levels are true contents ratios; report the measured ratio next to them. A 1.5× lump will read lower than 1.5 and may sit under the 1.5 threshold.
- **O2. Contact is found to the nearest sample.** That shifts the fit window by up to one sample and moves the estimate by about 1–3 %, deterministically per contact gap. fast-check found a 2 % stiffer wall that reads 0.35 % lower. This is the same order as the documented 2 % press noise, and it is on top of it.
- **O3. A press that never loads the tip is classed normal.** It never crosses 0.05 N, so stiffness is NaN, the press is excluded from the reference (correct) and classed normal. A void that the tip sinks into without load would show as normal wall, not "softer than normal". This is a design question, not a defect, for real hardware.
- **O4. Non-deterministic fields outside the readings.** `newRunId()` uses `Date.now()`. `startedAt` defaults to the wall clock. `ScanController.finish` draws `stepLoss` from `Math.random()` (`simulateRun` uses the seeded rng). For B2's byte-identical gate, pass `startedAt` and leave `id` out of the written data.
- **O5. Scoring conventions to state in the report.**
  - A lump split into two findings counts as one hit plus one false alarm.
  - A pocket whose centre lies outside the region isn't scored, but a finding on its edge inside the region counts as a false alarm.
  - Hits use the 15 mm surface distance, ≤ 15 inclusive.
- **O6. `ScanController` + `SimulatorSource` produce exactly the presses of `simulateRun`** for the same seed: same points, same stiffness, same classes, findings and duration, in raster and adaptive. So a study built on `simulateRun` represents what the app's simulator shows.
- **O7. The iterative median is a fixed point** for the study's threshold ranges (stiffer 1.3–1.8, softer 0.6–0.8) with a normal majority. With thresholds very close to 1 (for example 0.94 / 1.16) the 4-iteration cap can stop about 1e-9 short of the fixed point, which is negligible.

- **O8. Adaptive is a subset of raster only when each coarse step is a whole multiple of the fine step** (added in review round 2).
  - The planner properties in `planner.test.ts`, including "adaptive is a subset of raster on the fine lattice" and "with every coarse cell flagged, adaptive presses exactly the raster set", draw only grids whose coarse step is a whole multiple of the fine step in both axes. For other grids both are false by construction: the coarse lattice is not on the fine lattice. The other six properties hold for any grid.
  - `ui/app/src/screens/Settings.tsx` (Scan defaults → Grid) lets the four steps be set independently and does not enforce a multiple.
  - Probe, 100 mm section, default phantom: coarse 10 mm × 15° over fine 4 mm × 4° gives 518 adaptive presses, 228 of them at points the raster never presses. Detection was unchanged there and for fine 5 mm × 10° and coarse 12 mm × 20° (2 hard and 1 soft hit in both modes, same inclusions).
  - Consequence: with such a grid an adaptive map and a raster map of the same wall are not cell-for-cell comparable, and "N× fewer presses" compares two different lattices. The study uses whole multiples only.
  - For the main session to decide: snap the coarse step to a multiple of the fine step in Settings (and Setup), or accept and state it.

## Reproducing

```
npm test                         # suite, fast-check seed 20261124
FC_SEED=1 npm test               # explore another seed
```

A fast-check failure prints its seed and path, which replay it exactly.
