<!-- Generated file. Do not edit docs/study/REPORT.md by hand: edit ui/core/study/report-template.txt and run
     `npm run study:report -w @pm/core`. Every number in curly-brace placeholders there is filled from
     docs/study/data/analysis/analysis.json. -->
# Simulated validation study: report (task 02b)

> **Everything in this report is simulation.** Every number comes from the simulated phantom in `ui/core`, with estimated parameters (wall spread σ 4 %, press noise σ 2 %, drift −1 % per 100 presses, hard 3.0×, soft 0.5×, empty 0.4×). None of it is hardware data, and it does not replace the n ≥ 10 hardware validation. Student prototype, not a medical device.

Written by the overnight study run, node B3; revised in review rounds 1 and 2 (round 2 added the alignment experiment and Fig. 7). Data: `docs/study/data/` (node B2). Analysis: `docs/study/data/analysis/analysis.json` and `conditions.csv`. Figures: `docs/study/figures/` (SVG and PNG); Figs 2, 3 and 4 have two panels and are taller than a 1920 × 1080 screen, so each panel is also saved on its own in `docs/study/figures/slides/` for projection; the other figures fit that screen as they are. Reproduce everything from the repo root with one command, `npm run study:all -w @pm/core`, which runs these three in order:

```
npm run study -w @pm/core          # the simulations (about 2 min on 8 threads)
npm run study:report -w @pm/core   # analysis, figures and this report
npm run study:trace -w @pm/core    # checks every number in this report against docs/study/data/
```

## Contents
- [How to read the numbers](#how-to-read-the-numbers)
- [Q1. How large is the adaptive advantage, and what drives it?](#q1-how-large-is-the-adaptive-advantage-and-what-drives-it)
- [Q2. Does adaptive find the same inclusions as raster?](#q2-does-adaptive-find-the-same-inclusions-as-raster)
- [Q3. Detection: hits, misses, false alarms, location error](#q3-detection-hits-misses-false-alarms-location-error)
- [Q4. Sensible defaults for thresholds and margin](#q4-sensible-defaults-for-thresholds-and-margin)
- [Q5. Open question 1: demo sector options](#q5-open-question-1-demo-sector-options)
- [Q6. Open question 3: a defensible headline ratio](#q6-open-question-3-a-defensible-headline-ratio)
- [Q7. Limits: what the simulator assumes](#q7-limits-what-the-simulator-assumes)
- [Appendix: full tables](#appendix-full-tables)
- [One-page summary for the course report](#one-page-summary-for-the-course-report)

## How to read the numbers

- **Design.** 19,691 tasks, each one condition and one phantom seed, simulated in both modes: 39,382 runs from 32,482 distinct simulations, 173,306 pocket scorings, 2,622 conditions. Raster and adaptive in a task share the seed, so they scan the same wall (the same spread field and plug values): the comparison is paired on the wall. The press noise is not matched position by position: each run draws it from one seeded stream in press order, so a given spot gets different noise in the two modes. Conditions use seeds 1 … 30 (common random numbers); the documented baseline uses 200. The design is in `docs/study/data/README.md`.
- **Pocket positions are fixed, except in one experiment.** Every pocket centre sits at its planned position: on the fine lattice and, for the three planned lumps, within 3.4 mm of a default coarse press. Only the `alignment` experiment (added in review round 2) moves the pockets against the scan lattice. Results from every other experiment hold for the planned layout.
- **"As built" means as planned.** No physical phantom has been measured yet. In this report "as built" is the planned phantom: contents HSNHN (pockets 1 and 4 hard, pocket 2 soft, pockets 3 and 5 normal plugs), every pocket Ø20 mm, with the estimated contrasts above.
- **Ratio** = raster presses ÷ adaptive presses on the same wall. **Time ratio** is the same for simulated minutes. The timing model is an estimate; in these runs it comes to about 1.8 s per raster press and 1.9 s per adaptive press, moves included.
- **Same outcomes**: every pocket has the same outcome in both modes (hit, miss, false alarm near a normal plug, correct normal). **Same findings**: the two finding lists match one to one (class, centres within 15 mm), so extra false alarms away from the pockets count against it.
- **Hit**: a finding of the right class within 15 mm (surface distance) of the pocket centre; hard → "stiffer than normal", soft and empty → "softer than normal". A lump split into two findings counts as one hit plus one false alarm (core observation O5).
- **Intervals.** Proportions: k/n with a 95 % Wilson score interval. Means: 95 % percentile bootstrap, 10,000 resamples, seeded from the data, so the same set of numbers always gets the same interval. With 30 counts in a cell a bootstrap limit still carries Monte Carlo error of about one step of the mean (1/30). "5th–95th pct" is the spread of the runs, not an interval for the median. Numbers are rounded once, when printed; interval limits are rounded outward (lower limit down, upper limit up), so a printed interval is never narrower than the computed one.
- **What gets an interval.** Only counts of independent walls (or pockets on distinct walls). Conditions other than the baseline reuse the same 30 walls, and some share simulations, so a count pooled over conditions is printed as k/n and a share with **no interval**: it describes this design and is not an estimate of a rate. The same holds inside one experiment wherever conditions on the same walls are added up: the demo sector's 64 contents on the same 30 walls, and the offsets of the alignment experiment. Where every run gives the same value, or a group holds one wall, no interval is shown either.
- **What the intervals do not cover.** They cover the simulator's randomness (walls, press noise). They say nothing about whether the simulator's model of foam is right; that is [Q7](#q7-limits-what-the-simulator-assumes). In this model the ratio barely varies between walls, so the wall-to-wall intervals on it are very tight. Most of the real uncertainty in the headline is model uncertainty, and where the pockets sit against the scan lattice moves the ratio more than the walls do ([Q1](#q1-how-large-is-the-adaptive-advantage-and-what-drives-it), item 5).
- **Core findings** F1–F12 are in `docs/study/core-findings.md`. Two matter here: **F1**, the normal reference is a median and flips when more than half the presses are abnormal; **F11** (new in this node), the 5 mm × 10° coarse grid fragments every lump into strips of findings.

## Q1. How large is the adaptive advantage, and what drives it?

**At the documented settings the advantage is 3.90× on the full tube, 3.35× on the 100 mm section and 2.11× in the demo sector, and it hardly varies between walls.** It varies more with where the pockets sit against the scan lattice, which the wall-to-wall spread does not include: with the pockets shifted, the section's median ratio ran from 3.27 to 3.71× and the full tube's from 3.84 to 4.23× (item 5 below). Over 200 simulated walls the section ratio's 5th–95th percentile is 3.35–3.38× (mean 3.348, 95 % CI 3.346–3.350); the full tube's is 3.90–3.94×. Seed 571 reproduces `docs/decisions.md` exactly: 3.90× and 3.35×.

*Table (simulation): documented settings and planned contents (HSNHN), 200 walls per region; where all walls give the same ratio no interval is shown. Source: `docs/study/data/analysis/analysis.json`.*

| Region | Walls | Adaptive presses (median, range) | Raster presses | Adaptive min | Raster min | Press ratio median (5th–95th pct) | Mean ratio, 95 % CI | Time ratio median | Same outcomes | Same findings |
|---|---|---|---|---|---|---|---|---|---|---|
| Full tube | 200 | 572 (567–572) | 2232 | 17.93 | 66.58 | 3.90× (3.90–3.94) | 3.905 (3.903–3.907) | 3.71× | 200/200 (98–100 %) | 200/200 (98–100 %) |
| 100 mm section | 200 | 452 (447–464) | 1512 | 14.00 | 44.97 | 3.35× (3.35–3.38) | 3.348 (3.346–3.350) | 3.21× | 200/200 (98–100 %) | 200/200 (98–100 %) |
| Demo sector | 200 | 117 (117–117) | 247 | 3.55 | 7.22 | 2.11× (2.11–2.11) | 2.111 (all 200 equal, no interval) | 2.03× | 200/200 (98–100 %) | 200/200 (98–100 %) |

Time saves a little less than presses: the section's time ratio is 3.21× against a press ratio of 3.35×, because the adaptive scan moves further per press (a coarse pass, then jumps back to each flagged cell).

**What drives it, largest first:**

1. **How many lumps the wall holds** (Fig. 1). Raster always presses the whole fine lattice. Adaptive presses the coarse lattice plus a refine patch around each flagged cell, so each non-normal pocket adds a cost that is roughly fixed and shrinks a little as lumps are added: on the full tube the first lump costs 62.5 presses and the fifth 59.6; on the section 60.0 down to 56.7; in the demo sector 38, then 36, then 34. These are the steps in mean adaptive presses from k to k + 1 non-normal pockets (appendix A1). The list of combinations is exhaustive, so they are not estimates and carry no interval. A hard, soft or empty pocket costs about the same: on the full tube a single lump takes the adaptive scan from 384 presses to 447 (hard), 446 (soft) or 447 (empty), means over 5 single-lump walls of each kind. Over all 1,024 pocket combinations the section ratio runs from 5.73× with no lumps to 2.72× with five; the full tube from 5.81× to 3.23×. The as-built phantom has three lumps in the section and on the full tube, which is why its ratio sits mid-range.
2. **The coarse grid and the refine margin** (Fig. 2). On the full tube, the coarser 20 mm × 30° grid raises the ratio to 7.91× with every pocket found at the planned positions (30/30 runs all correct). **That result depends on where the planned pockets happen to sit.** With the pockets shifted against the lattice, the coarser grid lost a lump in every run at 3 of 30 offsets, while raster found every lump at all of them (item 5, Fig. 7). Its largest ratios are fragile in a second way: at margin 0 on the section (8.69×), 29 of 30 runs had more than 45 % of presses abnormal, the F1 warning level. On the default grid, margin 0 gives 4.56×, margin 2 gives 3.37×. The finer 5 mm × 10° grid gives only 1.86× and, because of F11, no run is scored correct with it.
3. **Lump size and strength.** Smaller or weaker lumps flag fewer coarse cells, so the ratio rises: on the section, Ø10 lumps give 4.27× (Ø20: 3.35×), and hard 1.5× lumps 3.91×. This is not a free gain: those are the conditions where adaptive starts to miss lumps ([Q2](#q2-does-adaptive-find-the-same-inclusions-as-raster)).
4. **Noise, only when large.** Up to 2× the estimated wall spread the median ratio does not move. At 3× spread (press noise 1×, drift on) noise flags extra coarse cells and the median falls to 3.61× on the full tube (lowest run 3.32×) and 3.19× on the section.
5. **Where the pockets sit against the scan lattice** (Fig. 7 and the alignment table in [Q2](#q2-does-adaptive-find-the-same-inclusions-as-raster)). All five pocket centres were shifted together, 30 walls per offset. On the default grid, detection did not change: all 30 runs were correct at 30 of 30 offsets on the section and 30 of 30 on the full tube. The ratio did, because the number of coarse cells a lump flags depends on where it sits within a cell: the adaptive scan took between 408 and 462 presses on the section over the offsets (452 at the planned position). Section median 3.27–3.71× over the offsets (planned position 3.35×), full tube 3.84–4.23× (planned 3.90×). The planned position sits near the low end of both ranges.

![Ratio of raster to adaptive presses against the number of non-normal pockets, per region. (simulation)](figures/fig1-ratio-by-lumps.png)

*Fig. 1  The adaptive advantage shrinks as the wall holds more lumps (simulation). SVG: [fig1-ratio-by-lumps.svg](figures/fig1-ratio-by-lumps.svg). Source: docs/study/data/analysis/analysis.json, q1.by_lumps, q1.baseline (from runs.csv, pairs.csv).*

![Ratio and all-correct rate by refine margin and coarse grid, per region. (simulation)](figures/fig2-planner.png)

*Fig. 2  Planner settings: coarse grid sets the advantage, margin trims it (simulation). SVG: [fig2-planner.svg](figures/fig2-planner.svg). Source: docs/study/data/analysis/analysis.json, q1.planner (noise 1×); conditions.csv, experiment = planner.*

## Q2. Does adaptive find the same inclusions as raster?

**Yes, at the documented settings, with every pocket combination.** At baseline the two modes have the same outcome at every pocket in 200/200 full-tube walls, 200/200 section walls and 200/200 demo walls (each 95 % CI 98.1–100.0 %), with identical finding lists in all of them. Over all 1,024 pocket combinations: same outcomes in 1,024/1,024 (full) and 1,024/1,024 (section), identical findings in 1,023/1,024 and 1,023/1,024; the demo sector's 64 combinations × 30 walls: 1,920/1,920.

**When the modes disagree, it is mostly raster reporting more, not adaptive missing.** Tallied over every distinct pair of simulations in the study (18,068 pairs, all conditions, including the deliberately hard ones) the outcomes match in 92.3 % and the finding lists in 82.6 %. These are tallies of this design, not estimates of a rate, so they carry no interval: the pairs come from 14,408 distinct raster simulations on 1,224 distinct walls (most of those walls are the one-wall-per-combination sweep), and every condition outside the baseline and that sweep reuses the same 30 walls. Of the 3,145 pairs whose finding lists differ, 79.8 % differ only by raster's extra findings. Two things produce those extras in this simulator, and the design cannot fully separate them: raster presses every cell, so it meets every noisy spot, and its scan is three to four times longer, so the assumed drift pushes its later readings further toward "softer than normal" (see the drift table below). Of 79,740 pocket comparisons, adaptive missed a pocket that raster hit 407 times and the reverse happened 9 times; the other 1,198 differences are a false alarm near a normal plug in one mode only. Those counts repeat themselves: the strength experiment crosses hard and soft levels on the same walls, and a hard pocket's outcome is almost always the same under either soft level. With each of its lumps counted once, adaptive missed a pocket that raster hit 347 times and the reverse happened 4 times, of 76,620 comparisons. About half of those misses (180) are one condition: the coarser grid with the pockets shifted to three unlucky offsets (below).

**Where adaptive stops matching raster** (each a distinct mechanism):

*Table (simulation): where adaptive stops matching raster. Source: `docs/study/data/analysis/analysis.json`.*

| Condition | Adaptive | Raster | Why |
|---|---|---|---|
| Wall spread 2× the estimate (full tube, press noise 1×, drift on) | same outcomes 27/30; identical findings 8/30; pockets missed that raster hit: 0 | 1.4 extra raster findings per run, adaptive 0.0 | mostly the assumed drift acting over raster's longer scan, not the planner: with drift off the same 30 walls give identical findings in 27/30 and 0.1 extra raster findings per run (Fig. 3; drift table below) |
| Wall spread 3× (same) | same outcomes 9/30; identical findings 0/30; pockets missed that raster hit: 0 | 20.4 extra raster findings per run, adaptive 0.4 | the wall itself crosses the thresholds, and raster presses more of it: with drift off raster still has 12.5 false alarms per run against adaptive's 0.7 |
| Hard lump 1.5× (section, noise 1×, soft at 0.5×; 30 walls, two hard pockets each) | hit 50/60 pockets (71.9–90.7 %); a miss on 9 of 30 walls | hit 56/60 (84.0–97.4 %); a miss on 4 of 30 walls | reads 1.46× at its centre, at the 1.5 threshold. Adaptive's misses here: 10, of which 7 with no fine press inside the pocket (the coarse pass never flagged the lump) and 3 refined and still not found. Paired on the same pockets: only adaptive missed 8, only raster 2 (exact McNemar p = 0.11); by wall, adaptive worse on 7, raster on 2. This one cell does not fix the size of the gap; the experiment as a whole shows its direction (below) |
| Soft lump 0.7× (section, noise 1×, hard at 3×; 30 walls, one soft pocket each) | hit 27/30 pockets (74.3–96.6 %); a miss on 3 of 30 walls | hit 30/30 (88.6–100.0 %); a miss on 0 of 30 walls | reads 0.72× at its centre, at the 0.7 threshold. Adaptive's misses here: 3, of which 3 with no fine press inside the pocket. Paired on the same pockets: only adaptive missed 3, only raster 0 (exact McNemar p = 0.25). Same direction as every other weak-lump cell (below) |
| Ø20 lumps on the coarser 20 mm × 30° grid, pockets shifted against the lattice (section, noise 1×; 30 offsets × 30 walls) | all 30 runs correct at 27 of 30 offsets; no run correct at 3 | all 30 runs correct at 30 of 30 offsets | a lump centre can lie up to 14.2 mm from the nearest coarse press, where the lump no longer reads over the threshold: lumps up to 12.0 mm away were hit in every run, lumps 14.2 mm away in none (Fig. 7; appendix A10). On the default grid the same shifts cost nothing |
| Ø10 mm lumps on the coarser 20 mm × 30° grid (demo sector, planned positions, noise 1×) | hard pocket hit 0/30, soft pocket 30/30 | 30/30 hard | the same alignment effect, not a size limit: in the demo sector's lattice the hard pocket's centre is 8.4 mm from the nearest coarse press and the soft pocket's 6.0 mm. On the section, where a coarse press lands 6.7 mm from the same hard pocket, the Ø10 hard lumps are hit 60/60 |
| Two hard pockets in the demo sector, margin 0 | all correct 0/30 | 30/30 | abnormal share 0.505 > 0.5: the median reference flips (F1) |
| Finer 5 mm × 10° coarse grid (any region) | all correct 0/30 | | clustering artefact (F11), not a detection failure |

At the documented noise (spread and press noise 1×, any drift setting, finer grid excluded) the 329 pockets adaptive missed and raster hit come from exactly four places: the strength experiment (59, the subtle lumps above; 26 with each lump counted once), the alignment experiment (180, all on the coarser grid), the size experiment (30, Ø10 on the coarser grid in the demo sector) and the demo options (60, two hard at margin 0). With the as-built phantom at its planned positions (contents HSNHN, lumps Ø20, hard 3×, soft 0.5×) adaptive never missed a pocket that raster hit at documented noise: 0 of 8,070 pocket comparisons in 1,862 paired scans. Those scans are re-thresholded and re-planned variants of 201 distinct walls (600 of the scans are the baseline: 200 walls in each of three nested regions), so the independent evidence is the 200 baseline walls, not the scan count. The same lumps in other contents gave 60 such misses in 18,600 comparisons, 60 of them in the F1 case (30 demo-sector walls with two hard pockets at margin 0, two pockets each). The as-built phantom shifted against the lattice gave 0 such misses in 8,700 comparisons on the default grid and 180 in 8,700 on the coarser grid (the same 30 walls at each of 29 shifted offsets on two regions).

**Lumps at the threshold: adaptive misses them more often than raster.** This is the one detection weakness of the adaptive scan that the study shows at the documented grid, so it is stated plainly. Each cell of the strength experiment has 30 walls and most are inconclusive alone (section, noise 1×, hard 1.5×: 8 against 2 discordant pockets, p = 0.11). There are 12 such cells (three regions × two noise levels × the weakest hard lump, 1.5×, and the weakest soft lump, 0.7×), and adaptive is the worse mode in 12 of them. Summed over the cells, only adaptive missed 50 of those lumps and only raster 4; 2 cells are below p = 0.05 on their own (appendix A6). The cells share walls and the regions are nested, so the sum gets no p-value. The test with independent units is by wall: adding up each wall's misses of the weakest lumps over every region and noise level, adaptive was the worse mode on 21 of 30 walls and raster on 1, with 8 tied (exact sign test p < 0.001).

*Table (simulation): the weakest lumps of the strength experiment (hard 1.5× with soft at 0.5×, soft 0.7× with hard at 3×) scored by wall: per wall, the misses of those lumps are added up for each mode, and the wall counts as adaptive worse, raster worse or tied; exact two-sided sign test. The same 30 walls appear in every row, so the rows are not independent of each other; the last row adds every region and noise level up within each wall and is one test on 30 independent walls. Source: `docs/study/data/analysis/analysis.json`.*

| Region | Noise | Walls | Weakest lumps missed (A / R) | Walls where adaptive was worse | Walls where raster was worse | Tied | Exact sign test p |
|---|---|---|---|---|---|---|---|
| Full tube | 1× | 30 | 10 / 5 | 5 | 1 | 24 | 0.22 |
| Full tube | 2× | 30 | 10 / 0 | 10 | 0 | 20 | 0.002 |
| 100 mm section | 1× | 30 | 13 / 4 | 9 | 2 | 19 | 0.07 |
| 100 mm section | 2× | 30 | 8 / 0 | 8 | 0 | 22 | 0.008 |
| Demo sector | 1× | 30 | 8 / 0 | 8 | 0 | 22 | 0.008 |
| Demo sector | 2× | 30 | 6 / 0 | 6 | 0 | 24 | 0.03 |
| Full tube | 1× and 2× together | 30 | 20 / 5 | 11 | 1 | 18 | 0.006 |
| 100 mm section | 1× and 2× together | 30 | 21 / 4 | 12 | 2 | 16 | 0.01 |
| Demo sector | 1× and 2× together | 30 | 14 / 0 | 11 | 0 | 19 | < 0.001 |
| All three regions (nested scans of the same walls) | 1× and 2× together | 30 | 55 / 9 | 21 | 1 | 8 | < 0.001 |

What stays uncertain is the size of the gap at any one setting. On the section at noise 1× the hard 1.5× lump was hit at 50/60 pockets by adaptive (71.9–90.7 %) and 56/60 by raster (84.0–97.4 %). Two notes on mechanism:

- **Adaptive's misses, by mechanism.** Of adaptive's 55 misses of the weakest lumps, 47 are pockets with no fine-pass press inside them: no coarse press on the lump was flagged, so it was never refined. In the other 8 the lump was refined and the fine readings still did not make a finding.
- **Raster's own misses follow the drift.** All 9 of raster's misses are the hard lump in pocket 4 (x = 100 mm, pressed late in the raster): 9 of 120 scorings of that pocket, against 0 of 180 for pocket 1 (x = 40 mm, pressed early). The uncompensated drift lowers late readings against the run's reference and raises early ones, so it pushes one threshold-level lump under the threshold and lifts the other over it. The strength experiment ran with drift on only, so this comparison carries the drift confound described below. Whether a drift-free raster would miss fewer of these lumps overall, which would widen the gap, is not known: strength × drift off was not run.

**Where the pockets sit against the scan lattice.** Every experiment above keeps the five pockets at their planned positions, where each planned lump is within 3.4 mm of a default coarse press and 6.7 mm of a coarser one. A real phantom will not seat that exactly, and a homing offset of a few millimetres moves every pocket against the lattice. The alignment experiment shifts all five centres together: through every fine-lattice position inside one 20 mm × 30° cell (24 offsets) and six half-cell positions that put lump centres between fine presses, 30 walls per offset, at documented noise.

*Table (simulation): all five pocket centres shifted rigidly against the scan lattice (alignment experiment), planned contents, documented noise, thresholds 1.5 / 0.7, margin 1, 30 walls per offset. The same 30 walls are used at every offset, so counts over offsets carry no interval; per-offset intervals are in conditions.csv. Ø10 was run on the default grid only. Source: `docs/study/data/analysis/analysis.json`.*

| Region | Pocket Ø (mm) | Coarse grid | Offsets (on the fine lattice) | Offsets where all 30 adaptive runs were correct | Offsets where adaptive missed a lump | Offsets where no adaptive run was correct | Raster: offsets all correct | Lumps hit over all offsets, adaptive | Lumps hit over all offsets, raster | Ratio at the planned position | Ratio, range of per-offset medians | Lump centre to nearest coarse press: planned / largest (mm) | Hit in every run up to / missed from (mm) | Largest median loc. err.: on lattice / off lattice (mm) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Full tube | 20 | default | 30 (24) | 30/30 | 0/30 | 0/30 | 30/30 | 2,700/2,700 (100.0 %) | 2,700/2,700 (100.0 %) | 3.90× | 3.84–4.23× | 3.4 / 6.0 | 6.0 / never missed | 0.29 / 0.40 |
| Full tube | 20 | coarser | 30 (24) | 27/30 | 3/30 | 3/30 | 30/30 | 2,610/2,700 (96.7 %) | 2,700/2,700 (100.0 %) | 7.91× | 5.77–7.91× | 6.7 / 14.2 | 12.0 / 14.2 | 0.81 / 1.84 |
| Full tube | 10 | default | 12 (6) | 12/12 | 0/12 | 0/12 | 12/12 | 1,080/1,080 (100.0 %) | 1,080/1,080 (100.0 %) | 4.71× | 4.59–4.83× | 3.4 / 6.0 | 6.0 / never missed | 0.20 / 0.60 |
| 100 mm section | 20 | default | 30 (24) | 30/30 | 0/30 | 0/30 | 30/30 | 2,700/2,700 (100.0 %) | 2,700/2,700 (100.0 %) | 3.35× | 3.27–3.71× | 3.4 / 6.0 | 6.0 / never missed | 0.29 / 0.40 |
| 100 mm section | 20 | coarser | 30 (24) | 27/30 | 3/30 | 3/30 | 30/30 | 2,610/2,700 (96.7 %) | 2,700/2,700 (100.0 %) | 5.86× | 4.45–6.33× | 6.7 / 14.2 | 12.0 / 14.2 | 0.83 / 1.88 |
| 100 mm section | 10 | default | 12 (6) | 12/12 | 0/12 | 0/12 | 12/12 | 1,080/1,080 (100.0 %) | 1,080/1,080 (100.0 %) | 4.27× | 4.13–4.42× | 3.4 / 6.0 | 6.0 / never missed | 0.20 / 0.60 |

- **Default grid (10 mm × 15°): detection did not depend on the offset.** Every run was all correct at every offset, on both regions, for Ø20 lumps (900/900 section runs over 30 offsets) and for Ø10 lumps (360/360 over 12 offsets). No point of the wall is more than 7.1 mm from a default coarse press. With lump centres between fine presses the largest per-offset median location error rose from 0.29 to 0.40 mm. The ratio does move with the offset (Q1 item 5).
- **Coarser grid (20 mm × 30°): detection depends on the offset.** A lump centre can lie up to 14.2 mm from the nearest coarse press. Lumps up to 12.0 mm away were hit in every run; every lump 14.2 mm away was missed in every run. That happened at 3 of 30 offsets on the section and 3 of 30 on the full tube, while raster was all correct at every offset. The coarser grid's 30/30 at the planned positions is luck of position. In this model it is not safe for Ø20 lumps.
- **What this experiment does not cover.** Rigid shifts only (the pockets keep their spacing), full tube and section only, documented noise, margin 1, lumps at 3× and 0.5×. Ø10 lumps were shifted on the default grid only.

![Share of adaptive runs all correct by pocket offset against the scan lattice, default and coarser coarse grid. (simulation)](figures/fig7-alignment.png)

*Fig. 7  Where the pockets sit against the scan lattice, 100 mm section (simulation). SVG: [fig7-alignment.svg](figures/fig7-alignment.svg). Source: docs/study/data/analysis/analysis.json, q2.alignment.section; conditions.csv, experiment = alignment.*

**How much of the disagreement is the drift model.** The simulator's drift is −1 % per 100 presses, linear in the press index, never recovering and never compensated. By the end of the full tube's 2,232-press raster that is about 22 %; by the end of its 572-press adaptive scan, about 6 %. So scan length under drift is confounded with mode: raster's later readings sit closer to the "softer than normal" threshold (its normal reference at baseline averages 0.861 N/mm on the full tube against 0.946 for adaptive). The noise experiment ran every cell with drift on and off on the same walls:

*Table (simulation): the assumed drift term on against off, on the same 30 walls per row (noise experiment, press noise 1×, thresholds 1.5 / 0.7, margin 1); FA = false alarms of both classes, mean per run with 95 % bootstrap interval; where no run had one: runs with any (0/n) and the 95 % Wilson upper bound on that share; the last column pairs the two drift settings wall by wall. Source: `docs/study/data/analysis/analysis.json`.*

| Region | Wall spread | Drift | Same outcomes | Identical findings | Extra raster findings / run | Raster FA / run | Adaptive FA / run | Raster softer FA, drift on − off (paired, 95 % CI) |
|---|---|---|---|---|---|---|---|---|
| Full tube | 2× | on | 27/30 (74–97 %) | 8/30 (14–45 %) | 1.43 | 1.433 (1–1.934) | 0 (0/30 runs; ≤ 12 %) | 1.333 (0.866–1.867) |
| Full tube | 2× | off | 29/30 (83–100 %) | 27/30 (74–97 %) | 0.10 | 0.1 (0–0.234) | 0 (0/30 runs; ≤ 12 %) | (row above) |
| Full tube | 3× | on | 9/30 (16–48 %) | 0/30 (0–12 %) | 20.43 | 21.233 (19.665–22.867) | 0.9 (0.666–1.134) | 8.033 (6.7–9.434) |
| Full tube | 3× | off | 18/30 (42–76 %) | 0/30 (0–12 %) | 11.77 | 12.533 (11.333–13.734) | 0.667 (0.433–0.934) | (row above) |
| 100 mm section | 2× | on | 28/30 (78–99 %) | 18/30 (42–76 %) | 0.47 | 0.467 (0.266–0.7) | 0.033 (0–0.1) | 0.333 (0.133–0.567) |
| 100 mm section | 2× | off | 29/30 (83–100 %) | 26/30 (70–95 %) | 0.13 | 0.133 (0.033–0.267) | 0 (0/30 runs; ≤ 12 %) | (row above) |
| 100 mm section | 3× | on | 10/30 (19–52 %) | 0/30 (0–12 %) | 10.07 | 10.667 (9.833–11.534) | 0.8 (0.5–1.134) | 1.8 (0.866–2.7) |
| 100 mm section | 3× | off | 14/30 (30–64 %) | 0/30 (0–12 %) | 8.30 | 8.833 (7.7–10.034) | 0.6 (0.366–0.867) | (row above) |

At 2× wall spread the disagreement is almost all drift: identical findings in 8/30 full-tube walls with drift on and 27/30 with it off. At 3× the gap survives without drift, so there raster's extra cells do matter. A raster that re-references or compensates for drift, which the hardware will need anyway, would close much of the 2× gap; that comparison was not run. Fig. 3 shows drift on only.

![Heat maps of agreement between adaptive and raster across wall spread and press noise. (simulation)](figures/fig3-agreement-noise.png)

*Fig. 3  Agreement holds at documented noise and frays as wall spread grows (simulation). SVG: [fig3-agreement-noise.svg](figures/fig3-agreement-noise.svg). Source: docs/study/data/analysis/analysis.json, q1.noise (panels: drift on; caption: drift on and off); conditions.csv, experiment = noise.*

## Q3. Detection: hits, misses, false alarms, location error

**At the documented settings every pocket is found and nothing else is.** Baseline, adaptive: stiffer 400/400 and softer 200/200 hits on the section, 400/400 and 200/200 on the full tube; runs with any false alarm 0/200 on the section and 0/200 on the full tube (each 95 % CI 0.0–1.9 %). Normal plugs read as normal: false alarms near a plug 0/400. Over all 1,024 combinations of contents on the section, adaptive: hard 1,280/1,280, soft 1,280/1,280, empty 1,280/1,280, normal plugs flagged 0/1,280.

**Across noise and thresholds, hits hold and false alarms grow** (Fig. 4; full table in the appendix). On the section, hard and soft as built, every pocket was hit in both modes at 36 of the 36 settings (4 noise levels × 9 threshold pairs). The thresholds decide false alarms, and at the defaults (stiffer ≥ 1.5, softer ≤ 0.7) almost all of them are **softer than normal**. The drift term (−1 % per 100 presses, so readings fall over a scan) is the likely cause: on the full tube at 2× wall spread, raster's softer false alarms per run were 1.433 (1–1.934) with drift on and 0.1 (0–0.234) with drift off on the same walls (paired difference 1.333, 95 % CI 0.866–1.867; appendix A4). Mean false alarms per run, by class:

*Table (simulation): false alarms by class and all-correct runs at the default thresholds, 100 mm section, 30 walls per mode per row; mean per run with 95 % bootstrap interval; where no run had one: runs with any (0/n) and the 95 % Wilson upper bound on that share. A stiffer (softer) false alarm is a "stiffer than normal" ("softer than normal") finding left unmatched after each hard (soft or empty) pocket takes its nearest finding of that class within 15 mm. Source: `docs/study/data/analysis/analysis.json`.*

| Noise (spread and press noise) | Stiffer FA, adaptive | Stiffer FA, raster | Softer FA, adaptive | Softer FA, raster | Adaptive runs all correct | Raster runs all correct |
|---|---|---|---|---|---|---|
| 1× | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 30/30 (88–100 %) | 30/30 (88–100 %) |
| 2× | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0.033 (0–0.1) | 0.7 (0.4–1.034) | 29/30 (83–100 %) | 16/30 (36–70 %) |
| 3× | 0 (0/30 runs; ≤ 12 %) | 0.633 (0.366–0.9) | 1.367 (1.066–1.7) | 15.1 (13.666–16.567) | 5/30 (7–34 %) | 0/30 (0–12 %) |

Every threshold pair and noise level is in appendix A5 with the same split. Hit rates for stiffer and softer findings are reported separately there and in A4 (noise); misses are their complement.

Raster reports more false alarms for two reasons that this design cannot fully separate: it presses about 3.3× as many cells, and its longer scan drifts further ([Q2](#q2-does-adaptive-find-the-same-inclusions-as-raster): at 2× wall spread on the full tube nearly all of the gap goes with drift off; at 3× it does not). Adaptive's coarse pass also acts as a filter: a noisy fine cell only gets pressed if a coarse press nearby already looked abnormal. **That filter relies on the simulated wall having no spatial correlation.** At the positions the study presses, each cell's spread is independent of its neighbours ([Q7](#q7-limits-what-the-simulator-assumes)). On a real wall with patches of stiffer or softer foam several cells wide, the coarse pass would flag the patch too, and this advantage could shrink or vanish.

**Misses** come from three mechanisms in this design: lumps at the threshold (Fig. 5), lumps that fall between the presses of the coarser grid (Fig. 7; the Ø10 miss in the demo sector is the same thing), and the F1 failure in the demo sector (all in the [Q2](#q2-does-adaptive-find-the-same-inclusions-as-raster) table). That is a statement about what this design varied, not a general result: pocket positions were varied only as rigid shifts, at documented noise. Noise up to 3× and every threshold pair caused false alarms, not misses, with the as-built phantom (contents HSNHN) at its planned positions. Size alone does not hurt on the default grid: on the section, Ø10 lumps are hit in 60/60 (stiffer) and 30/30 (softer) of adaptive scorings at the planned positions, and at every one of the 12 offsets tried. A caveat: the simulated lump has its full contents ratio across the whole pocket diameter and fades over 5 mm beyond the edge, and a press reads the value at its own point with no averaging over the 10 mm tip. So a Ø10 pocket acts like a ~Ø20 target, and an off-centre press still reads the full contrast. That probably flatters small lumps and off-centre coarse presses alike.

**The simulated reading compresses contrast.** The press model reports a secant slope with a 4 N force limit, so a lump reads weaker than its true contents ratio (core observation O1). Raster presses at the pocket centre, section, noise 1×:

*Table (simulation): what the simulated press at a pocket centre reads against the true contents ratio (raster, 100 mm section, noise 1×, other kind at its baseline level). Source: `docs/study/data/analysis/analysis.json`.*

| Pocket | True contents ratio | Press at centre reads (median, 5th–95th pct) | Presses (pockets × 30 walls) |
|---|---|---|---|
| hard | 3× | 2.63× (2.44–2.85) | 60 |
| hard | 2× | 1.89× (1.76–2.05) | 60 |
| hard | 1.5× | 1.46× (1.32–1.64) | 60 |
| soft | 0.5× | 0.52× (0.48–0.56) | 30 |
| soft | 0.7× | 0.72× (0.68–0.79) | 30 |

This is why a hard 1.5× lump sits on the 1.5 threshold and is missed by both modes some of the time. Each row is one lump kind and strength with the other kind at its baseline, so no press is counted twice.

**Location error** of hits at baseline (surface distance from finding centre to pocket centre):

*Table (simulation): location error of hits at baseline. Source: `docs/study/data/analysis/analysis.json`.*

| Region | Mode | Hits | Median (mm) | 95th pct (mm) | Max (mm) |
|---|---|---|---|---|---|
| Full tube | adaptive | 600 | 0.20 | 0.34 | 0.48 |
| Full tube | raster | 600 | 0.10 | 0.41 | 0.70 |
| 100 mm section | adaptive | 600 | 0.20 | 0.35 | 0.48 |
| 100 mm section | raster | 600 | 0.10 | 0.36 | 0.60 |
| Demo sector | adaptive | 400 | 2.12 | 2.89 | 2.97 |
| Demo sector | raster | 400 | 1.76 | 2.62 | 2.76 |

Sub-millimetre errors on the tube are a property of the simulator, which positions perfectly; the real error will be dominated by the mechanics ([Q7](#q7-limits-what-the-simulator-assumes)). In the demo sector errors are about 2 mm, probably because both lumps sit within a pocket radius of the sector's θ edges (pocket 1 at 290°, pocket 2 at 215°; edges 210° and 300°), so part of each finding is cut off and its centre pulled inward. That explanation was not tested separately, and one row sits awkwardly with it: with the soft pocket dropped and margin 0, the same clipped hard pocket has a median error of 0.35 mm ([Q5](#q5-open-question-1-demo-sector-options)).

![False alarms per run against noise for three softer and three stiffer thresholds, adaptive and raster. (simulation)](figures/fig4-false-alarms.png)

*Fig. 4  False alarms per run against noise and thresholds, 100 mm section (simulation). SVG: [fig4-false-alarms.svg](figures/fig4-false-alarms.svg). Source: docs/study/data/analysis/analysis.json, q3.thresholds.section; conditions.csv, experiment = thresholds.*

![Hit rate against true contents ratio for hard and soft lumps, adaptive and raster, at noise 1× and 2×. (simulation)](figures/fig5-subtle-lumps.png)

*Fig. 5  How subtle can a lump be? Hits by inclusion strength, 100 mm section (simulation). SVG: [fig5-subtle-lumps.svg](figures/fig5-subtle-lumps.svg). Source: docs/study/data/analysis/analysis.json, q3.subtle.section; pockets.csv, experiment = strength.*

## Q4. Sensible defaults for thresholds and margin

**Keep stiffer ≥ 1.5, softer ≤ 0.7 and margin 1** for the validation runs. In short:

- **Stiffer threshold 1.5** is the knee. 1.3 adds *stiffer* false alarms from 2× noise on (adaptive 0.1 per run at 2×, 2.433 at 3×, raster 2.567 and 26.833; at 1.5: adaptive 0 and 0, raster 0 and 0.633). 1.8 removes raster's last few (stiffer false alarms at 3×: adaptive 0, raster 0), but it would sit just under what a 2× lump reads (1.89×), so moderate lumps would start to slip under it with noise. The study did not cross thresholds with lump strength, so that last point is inferred from what the simulated press reads at a pocket centre, not observed.
- **Softer threshold 0.7.** The softer threshold drives most false alarms. 0.8 sits inside the wall's own spread from 2× noise on: adaptive 1.667 *softer* false alarms per run at 2×, raster 21.467 (at 0.7: 0.033 and 0.7). 0.6 is quieter at 3× noise (softer false alarms, adaptive 0.133 against 1.367 at 0.7; raster 1.4 against 15.1), but a 0.7× soft lump reads 0.72×, so 0.6 would lose it (again inferred, not crossed). If the real foam turns out noisier than estimated, 0.6 is the first setting to change.
- **Margin 1.** Margin 0 saves presses (section 370 against 452), but location error rises from 0.20 to 1.01 mm (median), and with two hard pockets in the demo sector it fails every run (F1, [Q5](#q5-open-question-1-demo-sector-options)). Margin 2 costs 525 presses for no gain in hits.
- **Coarse grid: keep 10 mm × 15°.** 20 mm × 30° nearly doubles the advantage at the planned pocket positions (section 5.86×, all correct 30/30), but that result depends on where the pockets sit. Shifted against the lattice, it lost a Ø20 lump in every run at 3 of 30 offsets ([Q2](#q2-does-adaptive-find-the-same-inclusions-as-raster), Fig. 7), and at the planned positions it already misses the Ø10 hard lump in the demo sector (0/30 hits; the Ø10 soft lump there is hit 30/30). The condition is geometric, not a minimum lump size: a coarse grid is safe when no point of the wall is further from a coarse press than the distance at which the weakest lump of interest still reads over the threshold. In this model Ø20 lumps at 3× and 0.5× were found up to 12.0 mm from a coarse press and lost at 14.2 mm; the coarser grid's cells reach 14.2 mm and the default grid's 7.1 mm. So the coarser grid is not a safe "fast mode" for Ø20 lumps, and the lump model here is generous to off-centre presses ([Q7](#q7-limits-what-the-simulator-assumes)), so the real reach is probably shorter.

**Sensitivity.** At documented noise (1×) no threshold pair changes a hit: on the section, 9 of 9 pairs hit every pocket in both modes; adaptive runs were all correct at 9 of 9 pairs and raster at 6 (raster's misses there are false alarms at softer ≤ 0.8). The settings matter once noise is 2× or more, which is what the hardware calibration run has to measure.

## Q5. Open question 1: demo sector options

The brief asks for about 90 presses / 3 min. The sector (x 25–85 mm, θ 210–300°) holds pocket 1 (hard), pocket 2 and pocket 3 (normal plug). Every option was run on 30 walls; press counts were identical on every wall.

*Table (simulation): demo sector options, 30 walls each. Source: `docs/study/data/analysis/analysis.json`.*

| Sector contents | Margin | Adaptive presses | Adaptive min | Raster presses / min | Ratio | Adaptive all correct | Same outcomes | Abnormal share (max) | Loc. err. median (mm) |
|---|---|---|---|---|---|---|---|---|---|
| hard + soft + normal (default) | 0 | 91 | 2.77 | 247 / 7.22 | 2.71× | 30/30 (88–100 %) | 30/30 (88–100 %) | 0.527 | 1.50 |
| hard + soft + normal (default) | 1 | 117 | 3.55 | 247 / 7.22 | 2.11× | 30/30 (88–100 %) | 30/30 (88–100 %) | 0.436 | 2.08 |
| hard + soft + normal (default) | 2 | 144 | 4.37 | 247 / 7.22 | 1.72× | 30/30 (88–100 %) | 30/30 (88–100 %) | 0.354 | 2.06 |
| drop the soft pocket | 0 | 70 | 2.12 | 247 / 7.22 | 3.53× | 30/30 (88–100 %) | 30/30 (88–100 %) | 0.357 | 0.35 |
| drop the soft pocket | 1 | 83 | 2.50 | 247 / 7.22 | 2.98× | 30/30 (88–100 %) | 30/30 (88–100 %) | 0.337 | 1.54 |
| drop the soft pocket | 2 | 93 | 2.80 | 247 / 7.22 | 2.66× | 30/30 (88–100 %) | 30/30 (88–100 %) | 0.301 | 1.54 |
| two hard | 0 | 91 | 2.62 | 247 / 7.05 | 2.71× | 0/30 (0–12 %) | 0/30 (0–12 %) | 0.505 | – |
| two hard | 1 | 117 | 3.38 | 247 / 7.05 | 2.11× | 30/30 (88–100 %) | 30/30 (88–100 %) | 0.436 | 2.15 |
| two hard | 2 | 144 | 4.20 | 247 / 7.05 | 1.72× | 30/30 (88–100 %) | 30/30 (88–100 %) | 0.354 | 2.12 |

![Adaptive presses and minutes for nine demo sector options. (simulation)](figures/fig6-demo-options.png)

*Fig. 6  Demo sector options for open question 1 (simulation). SVG: [fig6-demo-options.svg](figures/fig6-demo-options.svg). Source: docs/study/data/analysis/analysis.json, q5.demo; conditions.csv, experiment = demo.*

**Options, with what each costs:**

- **Accept 117 presses / 3.55 min** (as built, margin 1). Shows a stiffer and a softer finding, the better demo. All correct 30/30. About 30 s over the brief. The 3.55 min is simulated, from an estimated timing model that cannot tell 3.5 from 3.6 min: it agrees with the "3.5 min" quoted in `docs/decisions.md` as far as that model goes.
- **Drop the soft pocket** (margin 1): 83 presses / 2.50 min, all correct 30/30. Inside the brief, but the demo shows only "stiffer than normal". (decisions.md estimated ≈ 111 / 3.3 min for this; the simulator gives 83.)
- **Zero-margin refine, as built**: 91 presses / 2.77 min, all correct 30/30. Meets the brief with both lumps, but the run's abnormal share is 0.527, past half: it works only because a hard and a soft lump pull the median in opposite directions. With two hard lumps the same setting fails every run (0/30, F1). Too fragile for a live demo unless F1 is fixed first.

**Suggestion:** accept 117 presses / about 3.5 min (simulated) with both lumps and margin 1; if the 3-minute slot is tight, drop the soft pocket. Avoid margin 0 until F1 is fixed. Candidate fixes, none tested in this study: take the normal reference from the coarse pass, or from a calibration run.

## Q6. Open question 3: a defensible headline ratio

**Suggested headline:** *"On the simulator, an adaptive scan of the 100 mm validation section used 3.3× fewer presses than a full fine raster (3.2× less time) and found the same inclusions in 200/200 simulated walls."* With its conditions: the planned pockets (two hard, one soft in the section) at their planned positions and estimated contrasts, estimated foam noise, thresholds 1.5 / 0.7, refine margin 1, coarse grid 10 mm × 15°. The 95 % CI for the agreement rate is 98.1–100.0 %; it reflects simulator randomness only (200 walls that share one pocket layout and barely differ), not model error.

Why this wording and not "≈ 4×":

- **The ratio depends on the region and on how many lumps it holds, not on chance.** Full tube 3.90×, section 3.35×, demo sector 2.11×. Over all 1,024 pocket combinations the section ranges 2.72–5.73× (median 3.06×). "3.3–3.9×" is fair only with "section to full tube, as-built phantom" attached; "≈ 4×" is the full-tube end and overstates the validation section.
- **Quote the section.** It is the region the hardware validation (n ≥ 10) will scan, so the hardware number can be set beside it.
- **Say "on the simulator", and expect the real number to move with contents and, less, with noise.** Contents alone move the section ratio between 2.72× (five lumps) and 5.73× (none). With the planned contents and the default thresholds, noise at 3× the estimate (wall spread and press noise together) moves the section median from 3.35× to 3.09× (lowest of 30 runs 2.59×), because noise flags extra coarse cells. Looser thresholds at high noise go lower still (`conditions.csv`, experiment `thresholds`).
- **Position moves the ratio a little and, at this grid, not the detection.** With the pockets shifted against the scan lattice, the adaptive scan at the default grid was all correct at every one of 30 offsets, and the section's median ratio ran 3.27–3.71× (planned position 3.35×). The headline number is at the low end of that range, so "about 3.3×" with the planned layout named is fair, and slightly conservative.
- **Time matters for the demo, presses for the claim.** The time ratio (3.21×) is a little lower than the press ratio and rests on an estimated timing model.

## Q7. Limits: what the simulator assumes

The simulator is good enough to compare planners on the same wall. It is not evidence that the hardware will detect lumps. Each assumption, what it could hide, and the real measurement that replaces it:

*Table: assumptions of the simulation and the hardware measurements that replace them.*

| Simulator assumes | Real foam / hardware may | Effect on this study | Measurement that replaces it |
|---|---|---|---|
| Force law F = k·d·(1 + 0.15 d): smooth, nearly linear, the same every press | be strongly nonlinear (foam densifies), rate-dependent, with a toe region at contact | the contrast a simulated press reads (O1) and the 1.5 / 0.7 thresholds may sit elsewhere | force–depth curves on normal foam, the PLA puck and the cotton/void pockets, at the real press speed; refit `relStiffness` from them |
| Wall spread: independent from cell to cell at the press positions (Gaussian, σ 4 %, **no spatial correlation**; the model's lattice is 5 mm × 5°, the fine grid itself) | be patchy or seamed (density gradients, liner joints spanning several cells), or stiffer near the pipe ends | spread drives every disagreement and false alarm here (Fig. 3, 4). Adaptive's lower false-alarm count assumes isolated noisy cells: a patch several cells wide would be flagged by the coarse pass too, so that advantage may shrink or vanish on a correlated wall. A correlated-wall sweep needs a change in core and was not run (future work) | a full raster of a lump-free stretch: σ of rel and its correlation length; then this study again with that correlation |
| Press noise: independent Gaussian, σ 2 % | include outliers (tip slip, cable snag) and correlated drift | false alarms; heavy tails would hit raster harder | 20 repeated presses at three fixed points |
| No hysteresis or creep beyond a −1 % per 100 presses drift, linear in the press index and never re-referenced; presses don't affect each other | recover slowly, so refine presses 5 mm from a fresh press read softer; drift may level off, recover between passes, or be removed by a re-tare or a reference update | adaptive's refine patch presses neighbours back to back; a recovery effect would bias it. The drift model penalises the longer scan: most of raster's extra false alarms at 2× spread come from it ([Q2](#q2-does-adaptive-find-the-same-inclusions-as-raster)), so a re-referenced or drift-compensated raster would close much of that gap | the same point pressed at 2, 10 and 60 s intervals; a 5 mm neighbour pressed right after; a reference spot re-pressed at intervals through a long scan |
| Perfect positioning: x and θ exact, no backlash, no shaft deflection | the 4:1 printed gear and lead screw have backlash; the shaft can bend under 4 N | location errors here (≈ 0.2 mm) are far below what hardware will show; the 15 mm hit rule is generous | dial indicator or the encoder on repeat moves; a press on a marked target |
| Inclusions: the full contents ratio across the whole pocket diameter (a flat top), fading over 5 mm past the edge; a press reads the value at its own point, with no averaging over the 10 mm tip | peak at the centre and fall off inside the pocket; have sharper or softer edges; be averaged over the tip's footprint; a void the tip sinks into without load | an off-centre coarse press anywhere inside the pocket radius reads the full contrast, which is what makes the default coarse pass certain to flag every Ø20 lump here. Small-lump results (Ø10 hit like Ø20) and the 12.0 mm reach of a coarse press in the alignment experiment are probably optimistic; O3: a no-load void reads normal | a raster across one pocket of each kind at 1 mm steps |
| Pocket positions: fixed at the planned centres, all on the fine lattice, each planned lump within 3.4 mm of a default coarse press; moved only as rigid shifts in the alignment experiment (full tube and section, documented noise) | sit a few millimetres off after seating and homing; real lumps are on no lattice and at no fixed spacing | on the default grid, none on detection (all correct at every offset) and a ratio of 3.27–3.71× on the section instead of one value; on the coarser grid, decisive (a lump lost in every run at 3 of 30 offsets). Every other experiment (noise, thresholds, strength, size, planner) was run at the planned positions only | homing repeatability and the phantom's seating offset; then scan the real phantom at two or three deliberate offsets |
| Force sensor noise 0.01 N, no temperature drift | HX711 drift, re-tare needed | small at these forces unless drift is large | 30 min logged at no load and at 2 N |
| Timing model (estimated; here about 1.8 s per raster press and 1.9 s per adaptive press, moves included) | differ, especially servo travel and settling | minutes in Q5 and the time ratio | time 50 real presses and 20 moves |
| Inclusion contrast: hard 3.0×, soft 0.5×, empty 0.4× normal wall (estimates, not measurements) | be anything: PLA in foam may read far stiffer, cotton or a void may not load the tip at all | every hit rate here follows from these values. "Every hard lump read as stiffer than normal" holds because a 3.0× lump reads 2.63×, well above the 1.5 threshold; the weak-lump rows in Q2 show what happens nearer the threshold | force–depth curves on each real pocket; set the contents ratios from them and run this study again |
| Normal plugs: the wall's own stiffness ± 2.5 % (one value per plug) | read softer or stiffer at the plug's cut edge, or sit proud of the wall | "false alarms near a plug 0/400" (Q3) holds by construction | a raster across a normal plug at fine steps |
| Standoff: every press starts 1.0–1.6 mm from the wall, uniform at random, the same at every θ | vary with θ if the shaft is off-centre or the bore is out of round, with the contact geometry changing around the turn | no eccentricity effect on contact detection or depth; a θ-dependent standoff could show up as a band of apparent stiffness | contact depth against θ over a full turn, at several x |
| Normal reference = median of normal-classed presses | be pulled when lumps are many or large (F1) | the demo margin-0 failure | fix F1 (candidates, not tested here: reference from the coarse pass or from a calibration run), then re-run this study |

Five more limits of the study itself:

- `contents_all` uses one wall per combination for the full tube and section (pooled by lump count, so each bucket still has at least 15 walls, except the single no-lump combination).
- The design is one factor at a time around the baseline, crossed only where an interaction was the question (noise × thresholds, strength × noise, size × grid × noise, position × grid). Thresholds × lump strength, for example, was not run.
- **Pocket position was varied in one experiment only**, as rigid shifts at documented noise. Position × noise, position × lump strength and position in the demo sector were not run, so "misses appear only here" statements are about this design.
- **The strength experiment ran with drift on only.** The weak-lump comparison between adaptive and raster therefore carries the drift confound: all of raster's own misses fall on the pocket it presses late. Strength × drift off was not run.
- Every condition outside the baseline reuses the same 30 walls, which makes comparisons between conditions paired and sharp but means counts pooled over conditions are not independent (they are printed without intervals).

## Appendix: full tables

All tables are generated from `docs/study/data/analysis/analysis.json`. Per-condition rows with every interval are in `docs/study/data/analysis/conditions.csv`. **All simulation.**

### A1. Ratio by number of non-normal pockets (contents_all, simulation)
Demo-sector rows pool several contents on the same 30 walls, so they carry no interval; the 30 walls are the independent unit (review round 2: an earlier version printed Wilson and bootstrap intervals on the pooled 270 and 810 runs, which were far too narrow).

*Table (simulation): adaptive advantage by number of non-normal pockets, all pocket combinations; a stratum with one wall has no interval. Full tube and section: one wall per combination, so runs are independent walls. Demo sector: every combination is run on the same 30 walls, so its rows are pooled counts with no interval, and the independent evidence is the 30 walls (second-to-last column, Wilson interval on walls). Source: `docs/study/data/analysis/analysis.json`.*

| Region | Non-normal pockets | Runs (combinations; distinct walls) | Adaptive presses (mean) | Ratio median (5th–95th pct; min–max) | Mean ratio, 95 % CI | Same outcomes | Adaptive all correct | Walls on which every combination had the same outcomes / was all correct | Runs with abnormal share > 45 % (F1) |
|---|---|---|---|---|---|---|---|---|---|
| Full tube | 0 | 1 (1; 1) | 384.0 | 5.81× (one wall) | 5.813 (n = 1, no interval) | 1/1 | 1/1 | each run is its own wall | 0 |
| Full tube | 1 | 15 (15; 15) | 446.5 | 5.00× (4.98–5.02; 4.98–5.06) | 4.999 (4.991–5.010) | 15/15 (79–100 %) | 15/15 (79–100 %) | each run is its own wall | 0 |
| Full tube | 2 | 90 (90; 90) | 508.6 | 4.38× (4.38–4.43; 4.38–4.44) | 4.388 (4.384–4.393) | 90/90 (95–100 %) | 90/90 (95–100 %) | each run is its own wall | 0 |
| Full tube | 3 | 270 (270; 270) | 569.7 | 3.90× (3.90–3.94; 3.90–3.98) | 3.918 (3.915–3.921) | 270/270 (98–100 %) | 270/270 (98–100 %) | each run is its own wall | 0 |
| Full tube | 4 | 405 (405; 405) | 630.0 | 3.55× (3.52–3.56; 3.52–3.61) | 3.543 (3.541–3.545) | 405/405 (99–100 %) | 405/405 (99–100 %) | each run is its own wall | 0 |
| Full tube | 5 | 243 (243; 243) | 689.6 | 3.23× (3.23–3.26; 3.23–3.26) | 3.237 (3.235–3.238) | 243/243 (98–100 %) | 243/243 (98–100 %) | each run is its own wall | 0 |
| 100 mm section | 0 | 1 (1; 1) | 264.0 | 5.73× (one wall) | 5.727 (n = 1, no interval) | 1/1 | 1/1 | each run is its own wall | 0 |
| 100 mm section | 1 | 15 (15; 15) | 324.0 | 4.64× (4.61–4.85; 4.61–4.85) | 4.668 (4.624–4.716) | 15/15 (79–100 %) | 15/15 (79–100 %) | each run is its own wall | 0 |
| 100 mm section | 2 | 90 (90; 90) | 383.0 | 3.94× (3.88–4.04; 3.88–4.10) | 3.949 (3.934–3.966) | 90/90 (95–100 %) | 90/90 (95–100 %) | each run is its own wall | 0 |
| 100 mm section | 3 | 270 (270; 270) | 441.4 | 3.45× (3.35–3.50; 3.35–3.51) | 3.426 (3.420–3.433) | 270/270 (98–100 %) | 270/270 (98–100 %) | each run is its own wall | 0 |
| 100 mm section | 4 | 405 (405; 405) | 498.9 | 3.02× (2.98–3.06; 2.98–3.10) | 3.031 (3.027–3.034) | 405/405 (99–100 %) | 405/405 (99–100 %) | each run is its own wall | 0 |
| 100 mm section | 5 | 243 (243; 243) | 555.6 | 2.72× (2.72–2.74; 2.72–2.79) | 2.721 (2.720–2.723) | 243/243 (98–100 %) | 243/243 (98–100 %) | each run is its own wall | 0 |
| Demo sector | 0 | 30 (1; 30) | 49.0 | 5.04× (5.04–5.04; 5.04–5.04) | 5.041 (all 30 equal, no interval) | 30/30 (88–100 %) | 30/30 (88–100 %) | each run is its own wall | 0 |
| Demo sector | 1 | 270 (9; 30) | 87.0 | 2.98× (2.60–2.98; 2.60–2.98) | 2.851 (pooled, no interval) | 270/270 (100.0 %; pooled, no interval) | 270/270 (100.0 %; pooled, no interval) | 30/30 (88–100 %) / 30/30 (88–100 %) | 0 |
| Demo sector | 2 | 810 (27; 30) | 123.0 | 2.01× (1.91–2.11; 1.91–2.11) | 2.011 (pooled, no interval) | 810/810 (100.0 %; pooled, no interval) | 810/810 (100.0 %; pooled, no interval) | 30/30 (88–100 %) / 30/30 (88–100 %) | 0 |
| Demo sector | 3 | 810 (27; 30) | 157.0 | 1.57× (1.57–1.57; 1.57–1.57) | 1.573 (pooled, no interval) | 810/810 (100.0 %; pooled, no interval) | 810/810 (100.0 %; pooled, no interval) | 30/30 (88–100 %) / 30/30 (88–100 %) | 810 |

### A2. Named phantoms (contents_named, 30 walls each, simulation)
*Table (simulation): named phantoms, 30 walls each. Source: `docs/study/data/analysis/analysis.json`.*

| Region | Phantom | Adaptive presses (median) | Ratio | Adaptive all correct | Raster all correct | Same outcomes | Abnormal share > 45 % |
|---|---|---|---|---|---|---|---|
| Full tube | default (HSNHN) | 572 | 3.90× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 0/30 |
| Full tube | no lumps (NNNNN) | 384 | 5.81× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 0/30 |
| Full tube | all hard (HHHHH) | 690 | 3.23× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 0/30 |
| Full tube | all soft (SSSSS) | 690 | 3.23× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 0/30 |
| Full tube | all empty (EEEEE) | 690 | 3.23× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 0/30 |
| Full tube | one hard (pocket 1) (HNNNN) | 446 | 5.00× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 0/30 |
| Full tube | one soft (pocket 2) (NSNNN) | 446 | 5.00× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 0/30 |
| 100 mm section | default (HSNHN) | 452 | 3.35× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 0/30 |
| 100 mm section | no lumps (NNNNN) | 264 | 5.73× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 0/30 |
| 100 mm section | all hard (HHHHH) | 556 | 2.72× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 0/30 |
| 100 mm section | all soft (SSSSS) | 556 | 2.72× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 0/30 |
| 100 mm section | all empty (EEEEE) | 556 | 2.72× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 0/30 |
| 100 mm section | one hard (pocket 1) (HNNNN) | 326 | 4.64× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 0/30 |
| 100 mm section | one soft (pocket 2) (NSNNN) | 326 | 4.64× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 0/30 |
| Demo sector | default (HSNHN) | 117 | 2.11× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 0/30 |
| Demo sector | no lumps (NNNNN) | 49 | 5.04× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 0/30 |
| Demo sector | all hard (HHHHH) | 157 | 1.57× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 30/30 |
| Demo sector | all soft (SSSSS) | 157 | 1.57× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 30/30 |
| Demo sector | all empty (EEEEE) | 157 | 1.57× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 30/30 |
| Demo sector | one hard (pocket 1) (HNNNN) | 83 | 2.98× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 0/30 |
| Demo sector | one soft (pocket 2) (NSNNN) | 83 | 2.98× | 30/30 (88–100 %) | 30/30 (88–100 %) | 100 % | 0/30 |

### A3. Planner: refine margin × coarse grid × noise (30 walls each, simulation)
Fig. 2 is in [Q1](#q1-how-large-is-the-adaptive-advantage-and-what-drives-it).

*Table (simulation): refine margin × coarse grid × noise, planned contents, 30 walls each. Source: `docs/study/data/analysis/analysis.json`.*

| Region | Noise | Coarse grid | Margin | Adaptive presses | Ratio (median) | Adaptive all correct | Same outcomes | Adaptive loc. err. median / 95th pct (mm) | Abnormal share > 45 % |
|---|---|---|---|---|---|---|---|---|---|
| Full tube | 1× | default | 0 | 490 | 4.56× | 30/30 (88–100 %) | 100 % | 1.01 / 1.15 | 0/30 |
| Full tube | 1× | default | 1 | 572 | 3.90× | 30/30 (88–100 %) | 100 % | 0.20 / 0.35 | 0/30 |
| Full tube | 1× | default | 2 | 662 | 3.37× | 30/30 (88–100 %) | 100 % | 0.21 / 0.35 | 0/30 |
| Full tube | 1× | coarser | 0 | 198 | 11.27× | 30/30 (88–100 %) | 100 % | 0.94 / 2.42 | 0/30 |
| Full tube | 1× | coarser | 1 | 282 | 7.91× | 30/30 (88–100 %) | 100 % | 0.18 / 0.87 | 0/30 |
| Full tube | 1× | coarser | 2 | 384 | 5.81× | 30/30 (88–100 %) | 100 % | 0.17 / 0.34 | 0/30 |
| Full tube | 1× | finer | 0 | 1177 | 1.90× | 0/30 (0–12 %) | 100 % | 3.36 / 3.36 | 0/30 |
| Full tube | 1× | finer | 1 | 1203 | 1.86× | 0/30 (0–12 %) | 100 % | 3.36 / 3.36 | 0/30 |
| Full tube | 1× | finer | 2 | 1283 | 1.74× | 0/30 (0–12 %) | 100 % | 3.36 / 3.36 | 0/30 |
| Full tube | 2× | default | 0 | 490 | 4.56× | 30/30 (88–100 %) | 93 % | 0.94 / 1.34 | 0/30 |
| Full tube | 2× | default | 1 | 572 | 3.90× | 29/30 (83–100 %) | 93 % | 0.23 / 0.53 | 0/30 |
| Full tube | 2× | default | 2 | 662 | 3.37× | 29/30 (83–100 %) | 93 % | 0.24 / 0.59 | 0/30 |
| Full tube | 2× | coarser | 0 | 198 | 11.27× | 30/30 (88–100 %) | 93 % | 0.89 / 2.48 | 0/30 |
| Full tube | 2× | coarser | 1 | 282 | 7.91× | 30/30 (88–100 %) | 93 % | 0.32 / 0.88 | 0/30 |
| Full tube | 2× | coarser | 2 | 384 | 5.81× | 27/30 (74–97 %) | 93 % | 0.22 / 0.49 | 0/30 |
| Full tube | 2× | finer | 0 | 1177 | 1.90× | 0/30 (0–12 %) | 93 % | 3.36 / 3.37 | 0/30 |
| Full tube | 2× | finer | 1 | 1203 | 1.86× | 0/30 (0–12 %) | 93 % | 3.36 / 3.37 | 0/30 |
| Full tube | 2× | finer | 2 | 1283 | 1.74× | 0/30 (0–12 %) | 93 % | 3.36 / 3.37 | 0/30 |
| 100 mm section | 1× | default | 0 | 370 | 4.09× | 30/30 (88–100 %) | 100 % | 1.01 / 1.15 | 0/30 |
| 100 mm section | 1× | default | 1 | 452 | 3.35× | 30/30 (88–100 %) | 100 % | 0.20 / 0.37 | 0/30 |
| 100 mm section | 1× | default | 2 | 525 | 2.88× | 30/30 (88–100 %) | 100 % | 0.20 / 0.35 | 0/30 |
| 100 mm section | 1× | coarser | 0 | 174 | 8.69× | 30/30 (88–100 %) | 100 % | 0.94 / 2.42 | 29/30 |
| 100 mm section | 1× | coarser | 1 | 258 | 5.86× | 30/30 (88–100 %) | 100 % | 0.17 / 0.88 | 0/30 |
| 100 mm section | 1× | coarser | 2 | 360 | 4.20× | 30/30 (88–100 %) | 100 % | 0.18 / 0.34 | 0/30 |
| 100 mm section | 1× | finer | 0 | 817 | 1.85× | 0/30 (0–12 %) | 100 % | 3.36 / 3.36 | 0/30 |
| 100 mm section | 1× | finer | 1 | 843 | 1.79× | 0/30 (0–12 %) | 100 % | 3.36 / 3.36 | 0/30 |
| 100 mm section | 1× | finer | 2 | 923 | 1.64× | 0/30 (0–12 %) | 100 % | 3.36 / 3.36 | 0/30 |
| 100 mm section | 2× | default | 0 | 370 | 4.09× | 30/30 (88–100 %) | 97 % | 0.94 / 1.35 | 0/30 |
| 100 mm section | 2× | default | 1 | 452 | 3.35× | 29/30 (83–100 %) | 97 % | 0.27 / 0.56 | 0/30 |
| 100 mm section | 2× | default | 2 | 525 | 2.88× | 30/30 (88–100 %) | 97 % | 0.27 / 0.53 | 0/30 |
| 100 mm section | 2× | coarser | 0 | 174 | 8.69× | 30/30 (88–100 %) | 97 % | 0.97 / 2.46 | 29/30 |
| 100 mm section | 2× | coarser | 1 | 258 | 5.86× | 30/30 (88–100 %) | 97 % | 0.33 / 0.88 | 0/30 |
| 100 mm section | 2× | coarser | 2 | 360 | 4.20× | 28/30 (78–99 %) | 97 % | 0.22 / 0.44 | 0/30 |
| 100 mm section | 2× | finer | 0 | 817 | 1.85× | 0/30 (0–12 %) | 97 % | 3.36 / 3.37 | 0/30 |
| 100 mm section | 2× | finer | 1 | 843 | 1.79× | 0/30 (0–12 %) | 97 % | 3.36 / 3.37 | 0/30 |
| 100 mm section | 2× | finer | 2 | 923 | 1.64× | 0/30 (0–12 %) | 97 % | 3.36 / 3.37 | 0/30 |
| Demo sector | 1× | default | 0 | 91 | 2.71× | 30/30 (88–100 %) | 100 % | 1.50 / 2.82 | 30/30 |
| Demo sector | 1× | default | 1 | 117 | 2.11× | 30/30 (88–100 %) | 100 % | 2.08 / 2.82 | 0/30 |
| Demo sector | 1× | default | 2 | 144 | 1.72× | 30/30 (88–100 %) | 100 % | 2.06 / 2.89 | 0/30 |
| Demo sector | 1× | coarser | 0 | 54 | 4.57× | 30/30 (88–100 %) | 100 % | 2.57 / 2.90 | 30/30 |
| Demo sector | 1× | coarser | 1 | 84 | 2.94× | 30/30 (88–100 %) | 100 % | 1.62 / 2.96 | 30/30 |
| Demo sector | 1× | coarser | 2 | 118 | 2.09× | 30/30 (88–100 %) | 100 % | 2.07 / 2.91 | 0/30 |
| Demo sector | 1× | finer | 0 | 158 | 1.56× | 0/30 (0–12 %) | 100 % | 1.93 / 3.36 | 0/30 |
| Demo sector | 1× | finer | 1 | 170 | 1.45× | 0/30 (0–12 %) | 100 % | 1.88 / 3.36 | 0/30 |
| Demo sector | 1× | finer | 2 | 196 | 1.26× | 0/30 (0–12 %) | 100 % | 1.83 / 3.36 | 0/30 |
| Demo sector | 2× | default | 0 | 91 | 2.71× | 30/30 (88–100 %) | 100 % | 1.49 / 2.96 | 30/30 |
| Demo sector | 2× | default | 1 | 117 | 2.11× | 30/30 (88–100 %) | 100 % | 1.99 / 3.04 | 0/30 |
| Demo sector | 2× | default | 2 | 144 | 1.72× | 29/30 (83–100 %) | 100 % | 2.09 / 2.95 | 0/30 |
| Demo sector | 2× | coarser | 0 | 54 | 4.57× | 30/30 (88–100 %) | 100 % | 2.59 / 2.98 | 30/30 |
| Demo sector | 2× | coarser | 1 | 84 | 2.94× | 30/30 (88–100 %) | 100 % | 1.56 / 3.02 | 30/30 |
| Demo sector | 2× | coarser | 2 | 118 | 2.09× | 30/30 (88–100 %) | 100 % | 2.05 / 3.03 | 0/30 |
| Demo sector | 2× | finer | 0 | 158 | 1.56× | 0/30 (0–12 %) | 100 % | 2.08 / 3.36 | 0/30 |
| Demo sector | 2× | finer | 1 | 170 | 1.45× | 0/30 (0–12 %) | 100 % | 2.13 / 3.36 | 0/30 |
| Demo sector | 2× | finer | 2 | 196 | 1.26× | 0/30 (0–12 %) | 100 % | 2.13 / 3.36 | 0/30 |

### A4. Noise: wall spread × press noise × drift (30 walls each, simulation)
*Table (simulation): wall spread × press noise × drift, planned contents, 30 walls each; hits as a share of target pockets, FA = mean false alarms per run by class (95 % bootstrap intervals in conditions.csv). Source: `docs/study/data/analysis/analysis.json`.*

| Region | Spread | Press noise | Drift | Ratio median (min) | Same outcomes | Same findings | Extra raster findings / run | Extra adaptive findings / run | Pockets adaptive missed, raster hit | Stiffer hit (A / R) | Softer hit (A / R) | Stiffer FA / run (A / R) | Softer FA / run (A / R) | Adaptive all correct | Raster all correct |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Full tube | 0.5× | 0.5× | on | 3.90× (3.90) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Full tube | 0.5× | 0.5× | off | 3.90× (3.90) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Full tube | 0.5× | 1× | on | 3.90× (3.90) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Full tube | 0.5× | 1× | off | 3.90× (3.90) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Full tube | 0.5× | 2× | on | 3.90× (3.90) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Full tube | 0.5× | 2× | off | 3.90× (3.90) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Full tube | 0.5× | 3× | on | 3.90× (3.90) | 30/30 (88–100 %) | 28/30 (78–99 %) | 0.067 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0.067 | 100 % | 93 % |
| Full tube | 0.5× | 3× | off | 3.90× (3.90) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Full tube | 1× | 0.5× | on | 3.90× (3.90) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Full tube | 1× | 0.5× | off | 3.90× (3.82) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Full tube | 1× | 1× | on | 3.90× (3.90) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Full tube | 1× | 1× | off | 3.90× (3.90) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Full tube | 1× | 2× | on | 3.90× (3.90) | 30/30 (88–100 %) | 29/30 (83–100 %) | 0.033 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0.033 | 100 % | 97 % |
| Full tube | 1× | 2× | off | 3.90× (3.90) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Full tube | 1× | 3× | on | 3.90× (3.82) | 29/30 (83–100 %) | 23/30 (59–89 %) | 0.267 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0.267 | 100 % | 77 % |
| Full tube | 1× | 3× | off | 3.90× (3.76) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Full tube | 2× | 0.5× | on | 3.90× (3.82) | 28/30 (78–99 %) | 8/30 (14–45 %) | 1.367 | 0.033 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0.067 / 1.4 | 93 % | 23 % |
| Full tube | 2× | 0.5× | off | 3.90× (3.82) | 29/30 (83–100 %) | 27/30 (74–97 %) | 0.1 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0.1 | 100 % | 90 % |
| Full tube | 2× | 1× | on | 3.90× (3.82) | 27/30 (74–97 %) | 8/30 (14–45 %) | 1.433 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 1.433 | 100 % | 27 % |
| Full tube | 2× | 1× | off | 3.90× (3.82) | 29/30 (83–100 %) | 27/30 (74–97 %) | 0.1 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0.1 | 100 % | 90 % |
| Full tube | 2× | 2× | on | 3.90× (3.76) | 28/30 (78–99 %) | 4/30 (5–30 %) | 2.333 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0.033 / 2.367 | 97 % | 13 % |
| Full tube | 2× | 2× | off | 3.90× (3.82) | 29/30 (83–100 %) | 20/30 (48–81 %) | 0.367 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0.033 / 0.4 | 97 % | 67 % |
| Full tube | 2× | 3× | on | 3.90× (3.55) | 24/30 (62–91 %) | 0/30 (0–12 %) | 5.133 | 0.033 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0.1 | 0.067 / 5.067 | 93 % | 0 % |
| Full tube | 2× | 3× | off | 3.90× (3.62) | 28/30 (78–99 %) | 9/30 (16–48 %) | 1.167 | 0.1 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0.133 / 1.2 | 87 % | 33 % |
| Full tube | 3× | 0.5× | on | 3.65× (3.41) | 10/30 (19–52 %) | 0/30 (0–12 %) | 20 | 0.167 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0.567 | 0.833 / 20.367 | 40 % | 0 % |
| Full tube | 3× | 0.5× | off | 3.62× (3.22) | 15/30 (33–67 %) | 0/30 (0–12 %) | 11.4 | 0.033 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0.7 / 12.267 | 50 % | 0 % |
| Full tube | 3× | 1× | on | 3.61× (3.32) | 9/30 (16–48 %) | 0/30 (0–12 %) | 20.433 | 0.433 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0.667 | 0.9 / 20.567 | 30 % | 0 % |
| Full tube | 3× | 1× | off | 3.55× (3.39) | 18/30 (42–76 %) | 0/30 (0–12 %) | 11.767 | 0.067 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0.667 / 12.533 | 47 % | 0 % |
| Full tube | 3× | 2× | on | 3.53× (3.19) | 14/30 (30–64 %) | 0/30 (0–12 %) | 23.633 | 0.467 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 1.267 | 1.4 / 23.767 | 23 % | 0 % |
| Full tube | 3× | 2× | off | 3.56× (3.27) | 14/30 (30–64 %) | 0/30 (0–12 %) | 14 | 0.4 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0.1 | 1.033 / 14.767 | 30 % | 0 % |
| Full tube | 3× | 3× | on | 3.53× (3.07) | 10/30 (19–52 %) | 0/30 (0–12 %) | 30.133 | 0.933 | 0 | 100 % / 100 % | 100 % / 100 % | 0.033 / 2.667 | 1.767 / 28.833 | 17 % | 0 % |
| Full tube | 3× | 3× | off | 3.46× (3.17) | 13/30 (27–61 %) | 0/30 (0–12 %) | 18.2 | 0.433 | 0 | 100 % / 100 % | 100 % / 100 % | 0.033 / 0.3 | 1.133 / 18.833 | 37 % | 0 % |
| 100 mm section | 0.5× | 0.5× | on | 3.35× (3.35) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| 100 mm section | 0.5× | 0.5× | off | 3.35× (3.35) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| 100 mm section | 0.5× | 1× | on | 3.35× (3.35) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| 100 mm section | 0.5× | 1× | off | 3.35× (3.35) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| 100 mm section | 0.5× | 2× | on | 3.35× (3.35) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| 100 mm section | 0.5× | 2× | off | 3.35× (3.35) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| 100 mm section | 0.5× | 3× | on | 3.35× (3.35) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| 100 mm section | 0.5× | 3× | off | 3.35× (3.35) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| 100 mm section | 1× | 0.5× | on | 3.35× (3.35) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| 100 mm section | 1× | 0.5× | off | 3.35× (3.35) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| 100 mm section | 1× | 1× | on | 3.35× (3.35) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| 100 mm section | 1× | 1× | off | 3.35× (3.35) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| 100 mm section | 1× | 2× | on | 3.35× (3.26) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| 100 mm section | 1× | 2× | off | 3.35× (3.26) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| 100 mm section | 1× | 3× | on | 3.35× (3.26) | 30/30 (88–100 %) | 29/30 (83–100 %) | 0.033 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0.033 | 100 % | 97 % |
| 100 mm section | 1× | 3× | off | 3.35× (3.26) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| 100 mm section | 2× | 0.5× | on | 3.35× (3.26) | 27/30 (74–97 %) | 21/30 (52–84 %) | 0.433 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0.433 | 100 % | 70 % |
| 100 mm section | 2× | 0.5× | off | 3.35× (3.26) | 30/30 (88–100 %) | 28/30 (78–99 %) | 0.067 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0.067 | 100 % | 93 % |
| 100 mm section | 2× | 1× | on | 3.35× (3.26) | 28/30 (78–99 %) | 18/30 (42–76 %) | 0.467 | 0.033 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0.033 / 0.467 | 97 % | 60 % |
| 100 mm section | 2× | 1× | off | 3.35× (3.26) | 29/30 (83–100 %) | 26/30 (70–95 %) | 0.133 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0.133 | 100 % | 87 % |
| 100 mm section | 2× | 2× | on | 3.35× (3.26) | 29/30 (83–100 %) | 16/30 (36–70 %) | 0.7 | 0.033 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0.033 / 0.7 | 97 % | 53 % |
| 100 mm section | 2× | 2× | off | 3.35× (3.19) | 29/30 (83–100 %) | 25/30 (66–93 %) | 0.167 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0.167 | 100 % | 83 % |
| 100 mm section | 2× | 3× | on | 3.35× (3.19) | 23/30 (59–89 %) | 6/30 (9–38 %) | 1.8 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0.033 | 0 / 1.767 | 100 % | 20 % |
| 100 mm section | 2× | 3× | off | 3.35× (3.19) | 25/30 (66–93 %) | 12/30 (24–58 %) | 0.933 | 0.067 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0.067 / 0.933 | 93 % | 43 % |
| 100 mm section | 3× | 0.5× | on | 3.19× (2.78) | 12/30 (24–58 %) | 0/30 (0–12 %) | 10.367 | 0.133 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0.1 | 0.767 / 10.933 | 53 % | 0 % |
| 100 mm section | 3× | 0.5× | off | 3.11× (2.86) | 14/30 (30–64 %) | 0/30 (0–12 %) | 8.1 | 0.067 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0.767 / 8.867 | 43 % | 0 % |
| 100 mm section | 3× | 1× | on | 3.19× (2.85) | 10/30 (19–52 %) | 0/30 (0–12 %) | 10.067 | 0.267 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0.033 | 0.8 / 10.633 | 47 % | 0 % |
| 100 mm section | 3× | 1× | off | 3.19× (2.78) | 14/30 (30–64 %) | 0/30 (0–12 %) | 8.3 | 0.133 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0.6 / 8.833 | 53 % | 0 % |
| 100 mm section | 3× | 2× | on | 3.15× (2.72) | 9/30 (16–48 %) | 0/30 (0–12 %) | 11.3 | 0.267 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0.2 | 0.9 / 11.867 | 40 % | 0 % |
| 100 mm section | 3× | 2× | off | 3.11× (2.80) | 18/30 (42–76 %) | 0/30 (0–12 %) | 8.9 | 0.267 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0.133 | 1.1 / 9.733 | 33 % | 0 % |
| 100 mm section | 3× | 3× | on | 3.09× (2.59) | 6/30 (9–38 %) | 0/30 (0–12 %) | 14.533 | 0.5 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0.633 | 1.367 / 15.1 | 17 % | 0 % |
| 100 mm section | 3× | 3× | off | 3.03× (2.55) | 11/30 (21–55 %) | 0/30 (0–12 %) | 11.633 | 0.667 | 0 | 100 % / 100 % | 100 % / 100 % | 0.067 / 0.3 | 1.467 / 12.2 | 17 % | 0 % |
| Demo sector | 0.5× | 0.5× | on | 2.11× (2.11) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Demo sector | 0.5× | 0.5× | off | 2.11× (2.11) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Demo sector | 0.5× | 1× | on | 2.11× (2.11) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Demo sector | 0.5× | 1× | off | 2.11× (2.11) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Demo sector | 0.5× | 2× | on | 2.11× (2.11) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Demo sector | 0.5× | 2× | off | 2.11× (2.11) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Demo sector | 0.5× | 3× | on | 2.11× (2.11) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Demo sector | 0.5× | 3× | off | 2.11× (2.11) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Demo sector | 1× | 0.5× | on | 2.11× (2.11) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Demo sector | 1× | 0.5× | off | 2.11× (2.11) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Demo sector | 1× | 1× | on | 2.11× (2.11) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Demo sector | 1× | 1× | off | 2.11× (2.11) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Demo sector | 1× | 2× | on | 2.11× (2.11) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Demo sector | 1× | 2× | off | 2.11× (2.11) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Demo sector | 1× | 3× | on | 2.11× (2.11) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Demo sector | 1× | 3× | off | 2.11× (2.11) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Demo sector | 2× | 0.5× | on | 2.11× (2.11) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Demo sector | 2× | 0.5× | off | 2.11× (2.11) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Demo sector | 2× | 1× | on | 2.11× (2.11) | 30/30 (88–100 %) | 29/30 (83–100 %) | 0.033 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0.033 | 100 % | 97 % |
| Demo sector | 2× | 1× | off | 2.11× (2.11) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Demo sector | 2× | 2× | on | 2.11× (2.11) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0 | 100 % | 100 % |
| Demo sector | 2× | 2× | off | 2.11× (2.11) | 29/30 (83–100 %) | 28/30 (78–99 %) | 0.067 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0.067 | 100 % | 93 % |
| Demo sector | 2× | 3× | on | 2.11× (2.11) | 29/30 (83–100 %) | 29/30 (83–100 %) | 0.033 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0.033 | 100 % | 97 % |
| Demo sector | 2× | 3× | off | 2.11× (2.11) | 29/30 (83–100 %) | 28/30 (78–99 %) | 0.067 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0 / 0.067 | 100 % | 93 % |
| Demo sector | 3× | 0.5× | on | 2.11× (1.86) | 22/30 (55–86 %) | 11/30 (21–55 %) | 1 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0.067 / 1.067 | 93 % | 33 % |
| Demo sector | 3× | 0.5× | off | 2.11× (1.86) | 22/30 (55–86 %) | 10/30 (19–52 %) | 1.033 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0.067 / 1.1 | 93 % | 30 % |
| Demo sector | 3× | 1× | on | 2.11× (1.86) | 22/30 (55–86 %) | 9/30 (16–48 %) | 1.033 | 0.033 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0.133 / 1.133 | 87 % | 30 % |
| Demo sector | 3× | 1× | off | 2.11× (1.86) | 23/30 (59–89 %) | 9/30 (16–48 %) | 0.967 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0.1 / 1.067 | 90 % | 27 % |
| Demo sector | 3× | 2× | on | 2.11× (1.86) | 21/30 (52–84 %) | 12/30 (24–58 %) | 1.067 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0.1 / 1.167 | 90 % | 33 % |
| Demo sector | 3× | 2× | off | 2.11× (1.86) | 21/30 (52–84 %) | 9/30 (16–48 %) | 1.133 | 0 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0 | 0.1 / 1.233 | 90 % | 27 % |
| Demo sector | 3× | 3× | on | 2.11× (1.64) | 21/30 (52–84 %) | 7/30 (11–41 %) | 1.667 | 0.067 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0.067 | 0.167 / 1.767 | 83 % | 20 % |
| Demo sector | 3× | 3× | off | 2.11× (1.86) | 21/30 (52–84 %) | 7/30 (11–41 %) | 1.733 | 0.1 | 0 | 100 % / 100 % | 100 % / 100 % | 0 / 0.067 | 0.1 / 1.667 | 90 % | 27 % |

### A5. Thresholds × noise (30 walls each, simulation)
*Table (simulation): detection and false alarms by threshold pair and noise, planned contents, 30 walls per mode each; hits as a share of target pockets; FA: mean per run with 95 % bootstrap interval; where no run had one: runs with any (0/n) and the 95 % Wilson upper bound on that share. Source: `docs/study/data/analysis/analysis.json`.*

| Region | Noise | Stiffer ≥ | Softer ≤ | Stiffer hit (A / R) | Softer hit (A / R) | Stiffer FA / run, adaptive | Stiffer FA / run, raster | Softer FA / run, adaptive | Softer FA / run, raster | Any FA, all classes (A / R) | All correct (A / R) | Same outcomes |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Full tube | 0.5× | 1.3 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Full tube | 0.5× | 1.3 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Full tube | 0.5× | 1.3 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Full tube | 0.5× | 1.5 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Full tube | 0.5× | 1.5 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Full tube | 0.5× | 1.5 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Full tube | 0.5× | 1.8 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Full tube | 0.5× | 1.8 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Full tube | 0.5× | 1.8 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Full tube | 1× | 1.3 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Full tube | 1× | 1.3 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Full tube | 1× | 1.3 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 3.267 (2.7–3.867) | 0 % / 97 % | 100 % / 3 % | 93 % |
| Full tube | 1× | 1.5 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Full tube | 1× | 1.5 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Full tube | 1× | 1.5 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 3.267 (2.7–3.867) | 0 % / 97 % | 100 % / 3 % | 93 % |
| Full tube | 1× | 1.8 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Full tube | 1× | 1.8 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Full tube | 1× | 1.8 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 3.267 (2.7–3.867) | 0 % / 97 % | 100 % / 3 % | 93 % |
| Full tube | 2× | 1.3 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0.067 (0–0.167) | 12.8 (11.6–14.034) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 7 % / 100 % | 93 % / 0 % | 90 % |
| Full tube | 2× | 1.3 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0.033 (0–0.1) | 12.633 (11.466–13.834) | 0.033 (0–0.1) | 2.3 (1.766–2.834) | 7 % / 100 % | 93 % / 0 % | 83 % |
| Full tube | 2× | 1.3 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0.1 (0–0.234) | 11.4 (10.233–12.534) | 2.767 (2.033–3.5) | 46.2 (43.866–48.534) | 87 % / 100 % | 13 % / 0 % | 20 % |
| Full tube | 2× | 1.5 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Full tube | 2× | 1.5 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0.033 (0–0.1) | 2.367 (1.833–2.9) | 3 % / 87 % | 97 % / 13 % | 93 % |
| Full tube | 2× | 1.5 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 2.367 (1.733–3.1) | 46.9 (44.466–49.334) | 90 % / 100 % | 10 % / 0 % | 23 % |
| Full tube | 2× | 1.8 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0.033 (0–0.1) | 0 % / 3 % | 100 % / 97 % | 100 % |
| Full tube | 2× | 1.8 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0.033 (0–0.1) | 2.4 (1.866–2.967) | 3 % / 87 % | 97 % / 13 % | 93 % |
| Full tube | 2× | 1.8 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 2.567 (1.866–3.334) | 47.033 (44.6–49.467) | 93 % / 100 % | 7 % / 0 % | 17 % |
| Full tube | 3× | 1.3 | 0.6 | 100 % / 100 % | 100 % / 100 % | 3 (2.3–3.734) | 57 (54.7–59.6) | 0.167 (0.033–0.3) | 2.267 (1.666–2.934) | 93 % / 100 % | 7 % / 0 % | 40 % |
| Full tube | 3× | 1.3 | 0.7 | 100 % / 100 % | 100 % / 100 % | 3.867 (3.2–4.534) | 54.367 (52.166–56.7) | 2.767 (2.266–3.334) | 26.567 (24.733–28.334) | 100 % / 100 % | 0 % / 0 % | 10 % |
| Full tube | 3× | 1.3 | 0.8 | 100 % / 100 % | 100 % / 100 % | 7.067 (6.266–7.834) | 44.233 (42.033–46.567) | 40.133 (36.732–43.534) | 103.533 (100.466–106.534) | 100 % / 100 % | 0 % / 0 % | 47 % |
| Full tube | 3× | 1.5 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 2.767 (2.233–3.3) | 0.1 (0–0.234) | 2.467 (1.833–3.134) | 10 % / 97 % | 90 % / 3 % | 87 % |
| Full tube | 3× | 1.5 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0.033 (0–0.1) | 2.667 (2.133–3.2) | 1.767 (1.3–2.267) | 28.833 (26.766–30.9) | 83 % / 100 % | 17 % / 0 % | 33 % |
| Full tube | 3× | 1.5 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0.133 (0.033–0.267) | 1.667 (1.2–2.134) | 38.133 (34.9–41.3) | 106.3 (103.4–109.1) | 100 % / 100 % | 0 % / 0 % | 40 % |
| Full tube | 3× | 1.8 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0.1 (0–0.234) | 2.467 (1.833–3.134) | 10 % / 90 % | 90 % / 10 % | 87 % |
| Full tube | 3× | 1.8 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 1.633 (1.133–2.167) | 29 (26.9–31.034) | 70 % / 100 % | 30 % / 0 % | 27 % |
| Full tube | 3× | 1.8 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 37.867 (34.566–41.034) | 106.4 (103.633–109.3) | 100 % / 100 % | 0 % / 0 % | 30 % |
| 100 mm section | 0.5× | 1.3 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| 100 mm section | 0.5× | 1.3 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| 100 mm section | 0.5× | 1.3 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| 100 mm section | 0.5× | 1.5 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| 100 mm section | 0.5× | 1.5 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| 100 mm section | 0.5× | 1.5 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| 100 mm section | 0.5× | 1.8 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| 100 mm section | 0.5× | 1.8 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| 100 mm section | 0.5× | 1.8 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| 100 mm section | 1× | 1.3 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| 100 mm section | 1× | 1.3 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| 100 mm section | 1× | 1.3 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0.233 (0.033–0.467) | 0 % / 17 % | 100 % / 83 % | 97 % |
| 100 mm section | 1× | 1.5 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| 100 mm section | 1× | 1.5 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| 100 mm section | 1× | 1.5 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0.233 (0.033–0.467) | 0 % / 17 % | 100 % / 83 % | 97 % |
| 100 mm section | 1× | 1.8 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| 100 mm section | 1× | 1.8 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| 100 mm section | 1× | 1.8 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0.233 (0.033–0.467) | 0 % / 17 % | 100 % / 83 % | 97 % |
| 100 mm section | 2× | 1.3 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0.067 (0–0.167) | 2.567 (2.1–3.034) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 7 % / 100 % | 93 % / 0 % | 93 % |
| 100 mm section | 2× | 1.3 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0.1 (0–0.234) | 2.567 (2.1–3.034) | 0.067 (0–0.167) | 0.667 (0.366–1) | 17 % / 100 % | 83 % / 0 % | 90 % |
| 100 mm section | 2× | 1.3 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0.133 (0.033–0.267) | 2.367 (1.966–2.767) | 1.533 (1.133–1.934) | 21.233 (19.766–22.634) | 80 % / 100 % | 20 % / 0 % | 13 % |
| 100 mm section | 2× | 1.5 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| 100 mm section | 2× | 1.5 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0.033 (0–0.1) | 0.7 (0.4–1.034) | 3 % / 47 % | 97 % / 53 % | 97 % |
| 100 mm section | 2× | 1.5 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 1.667 (1.266–2.067) | 21.467 (20–22.867) | 87 % / 100 % | 13 % / 0 % | 20 % |
| 100 mm section | 2× | 1.8 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| 100 mm section | 2× | 1.8 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0.033 (0–0.1) | 0.7 (0.4–1.034) | 3 % / 47 % | 97 % / 53 % | 97 % |
| 100 mm section | 2× | 1.8 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 1.9 (1.433–2.4) | 21.667 (20.166–23.1) | 87 % / 100 % | 13 % / 0 % | 20 % |
| 100 mm section | 3× | 1.3 | 0.6 | 100 % / 100 % | 100 % / 100 % | 1.867 (1.333–2.434) | 28.233 (26.4–30.1) | 0.2 (0.066–0.367) | 1.3 (0.9–1.767) | 83 % / 100 % | 17 % / 0 % | 33 % |
| 100 mm section | 3× | 1.3 | 0.7 | 100 % / 100 % | 100 % / 100 % | 2.433 (1.9–2.934) | 26.833 (24.933–28.834) | 2.033 (1.5–2.634) | 14.133 (12.7–15.567) | 97 % / 100 % | 3 % / 0 % | 10 % |
| 100 mm section | 3× | 1.3 | 0.8 | 100 % / 100 % | 100 % / 100 % | 4.767 (4.066–5.5) | 20.867 (19.1–22.667) | 27.433 (25.1–29.667) | 72.7 (70.4–75.134) | 100 % / 100 % | 0 % / 0 % | 47 % |
| 100 mm section | 3× | 1.5 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0.033 (0–0.1) | 0.7 (0.433–1) | 0.133 (0–0.3) | 1.4 (1–1.9) | 13 % / 93 % | 87 % / 7 % | 80 % |
| 100 mm section | 3× | 1.5 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0.633 (0.366–0.9) | 1.367 (1.066–1.7) | 15.1 (13.666–16.567) | 83 % / 100 % | 17 % / 0 % | 20 % |
| 100 mm section | 3× | 1.5 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0.467 (0.266–0.667) | 25.067 (23.133–26.967) | 74.433 (72.1–76.867) | 100 % / 100 % | 0 % / 0 % | 40 % |
| 100 mm section | 3× | 1.8 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0.133 (0.033–0.267) | 1.433 (1.033–1.9) | 13 % / 80 % | 87 % / 20 % | 80 % |
| 100 mm section | 3× | 1.8 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 1.167 (0.833–1.501) | 15.267 (13.766–16.767) | 73 % / 100 % | 27 % / 0 % | 20 % |
| 100 mm section | 3× | 1.8 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 25.367 (23.233–27.434) | 74.7 (72.333–77.167) | 100 % / 100 % | 0 % / 0 % | 33 % |
| Demo sector | 0.5× | 1.3 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 0.5× | 1.3 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 0.5× | 1.3 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 0.5× | 1.5 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 0.5× | 1.5 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 0.5× | 1.5 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 0.5× | 1.8 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 0.5× | 1.8 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 0.5× | 1.8 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 1× | 1.3 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 1× | 1.3 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 1× | 1.3 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 1× | 1.5 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 1× | 1.5 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 1× | 1.5 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 1× | 1.8 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 1× | 1.8 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 1× | 1.8 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 2× | 1.3 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0.2 (0.066–0.4) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 17 % | 100 % / 83 % | 97 % |
| Demo sector | 2× | 1.3 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0.2 (0.066–0.4) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 17 % | 100 % / 83 % | 97 % |
| Demo sector | 2× | 1.3 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0.2 (0.066–0.4) | 0.267 (0.1–0.467) | 1.733 (1.266–2.267) | 23 % / 83 % | 77 % / 17 % | 67 % |
| Demo sector | 2× | 1.5 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 2× | 1.5 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 2× | 1.5 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0.233 (0.066–0.434) | 1.733 (1.266–2.267) | 20 % / 80 % | 80 % / 20 % | 70 % |
| Demo sector | 2× | 1.8 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 2× | 1.8 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0 % / 0 % | 100 % / 100 % | 100 % |
| Demo sector | 2× | 1.8 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0.233 (0.066–0.434) | 1.767 (1.3–2.3) | 20 % / 80 % | 80 % / 20 % | 70 % |
| Demo sector | 3× | 1.3 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0.433 (0.233–0.634) | 2.867 (2.366–3.4) | 0.167 (0.033–0.335) | 0.1 (0–0.267) | 50 % / 93 % | 50 % / 7 % | 60 % |
| Demo sector | 3× | 1.3 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0.367 (0.166–0.567) | 2.567 (2.066–3.1) | 0.133 (0–0.3) | 1.733 (1.233–2.234) | 43 % / 97 % | 57 % / 3 % | 47 % |
| Demo sector | 3× | 1.3 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0.467 (0.266–0.667) | 2.133 (1.633–2.634) | 2.9 (2.233–3.634) | 8.867 (7.8–9.9) | 100 % / 100 % | 0 % / 0 % | 70 % |
| Demo sector | 3× | 1.5 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0.1 (0–0.234) | 0.167 (0.033–0.335) | 0.1 (0–0.267) | 13 % / 17 % | 87 % / 83 % | 100 % |
| Demo sector | 3× | 1.5 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0.067 (0–0.167) | 0.167 (0.033–0.3) | 1.767 (1.266–2.267) | 17 % / 80 % | 83 % / 20 % | 70 % |
| Demo sector | 3× | 1.5 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0.067 (0–0.167) | 2.667 (2.1–3.334) | 9.1 (8–10.2) | 97 % / 100 % | 3 % / 0 % | 60 % |
| Demo sector | 3× | 1.8 | 0.6 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0.167 (0.033–0.335) | 0.1 (0–0.267) | 13 % / 7 % | 87 % / 93 % | 100 % |
| Demo sector | 3× | 1.8 | 0.7 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 0.167 (0.033–0.3) | 1.767 (1.266–2.267) | 17 % / 77 % | 83 % / 23 % | 70 % |
| Demo sector | 3× | 1.8 | 0.8 | 100 % / 100 % | 100 % / 100 % | 0 (0/30 runs; ≤ 12 %) | 0 (0/30 runs; ≤ 12 %) | 2.8 (2.166–3.5) | 9.333 (8.166–10.5) | 97 % / 100 % | 3 % / 0 % | 60 % |

### A6. Inclusion strength (simulation)
Each lump is read with the other kind at its baseline level. An earlier version pooled a hard level over both soft levels (and a soft level over all three hard levels); those cells are the same 30 walls, so that doubled (tripled) the count and narrowed the intervals. The last column shows the repeats. The wall-level table for the weakest lumps is in [Q2](#q2-does-adaptive-find-the-same-inclusions-as-raster).

*Table (simulation): hit rate by inclusion strength, each lump read with the other kind at its baseline level (hard with soft 0.5×, soft with hard 3×), 30 distinct walls per row, drift on; Wilson intervals on pockets (two hard pockets share a wall on the tube, so the wall counts and a wall-level sign test are given too); a miss counted as never refined had no fine-pass press inside the pocket, so the coarse pass never flagged the lump; the last column lists the hits at every level of the other kind on the same 30 walls, to show that level hardly matters (these are repeats, not extra data). Source: `docs/study/data/analysis/analysis.json`.*

| Region | Noise | Pocket | True ratio | Other kind at | Reads at centre (raster, median) | Walls (pockets) | Adaptive hit, pockets | Raster hit, pockets | Walls with a miss (A / R) | Discordant pockets: only A missed / only R missed (exact p) | Walls where A was worse / R was worse (exact sign p) | Adaptive misses: lump never refined / refined | Hits at each level of the other kind, A; R |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Full tube | 1× | hard | 3.0× | 0.5× | 2.64× | 30 (60) | 60/60 (93–100 %) | 60/60 (93–100 %) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 60/60 at 0.5×, 60/60 at 0.7×; 60/60 at 0.5×, 60/60 at 0.7× |
| Full tube | 1× | hard | 2.0× | 0.5× | 1.92× | 30 (60) | 60/60 (93–100 %) | 60/60 (93–100 %) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 60/60 at 0.5×, 60/60 at 0.7×; 60/60 at 0.5×, 60/60 at 0.7× |
| Full tube | 1× | hard | 1.5× | 0.5× | 1.47× | 30 (60) | 54/60 (79–96 %) | 55/60 (81–97 %) | 6 / 5 | 3 / 2 (p = 1.00) | 3 / 2 (p = 1.00) | 3 / 3 | 54/60 at 0.5×, 55/60 at 0.7×; 55/60 at 0.5×, 55/60 at 0.7× |
| Full tube | 1× | soft | 0.5× | 3× | 0.51× | 30 (30) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 30/30 at 3×, 30/30 at 2×, 30/30 at 1.5×; 30/30 at 3×, 30/30 at 2×, 30/30 at 1.5× |
| Full tube | 1× | soft | 0.7× | 3× | 0.72× | 30 (30) | 26/30 (70–95 %) | 30/30 (88–100 %) | 4 / 0 | 4 / 0 (p = 0.13) | 4 / 0 (p = 0.13) | 4 / 0 | 26/30 at 3×, 25/30 at 2×, 27/30 at 1.5×; 30/30 at 3×, 30/30 at 2×, 30/30 at 1.5× |
| Full tube | 2× | hard | 3.0× | 0.5× | 2.63× | 30 (60) | 60/60 (93–100 %) | 60/60 (93–100 %) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 60/60 at 0.5×, 60/60 at 0.7×; 60/60 at 0.5×, 60/60 at 0.7× |
| Full tube | 2× | hard | 2.0× | 0.5× | 1.91× | 30 (60) | 60/60 (93–100 %) | 60/60 (93–100 %) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 60/60 at 0.5×, 60/60 at 0.7×; 60/60 at 0.5×, 60/60 at 0.7× |
| Full tube | 2× | hard | 1.5× | 0.5× | 1.45× | 30 (60) | 53/60 (77–95 %) | 60/60 (93–100 %) | 7 / 0 | 7 / 0 (p = 0.02) | 7 / 0 (p = 0.02) | 7 / 0 | 53/60 at 0.5×, 52/60 at 0.7×; 60/60 at 0.5×, 60/60 at 0.7× |
| Full tube | 2× | soft | 0.5× | 3× | 0.53× | 30 (30) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 30/30 at 3×, 30/30 at 2×, 30/30 at 1.5×; 30/30 at 3×, 30/30 at 2×, 30/30 at 1.5× |
| Full tube | 2× | soft | 0.7× | 3× | 0.73× | 30 (30) | 27/30 (74–97 %) | 30/30 (88–100 %) | 3 / 0 | 3 / 0 (p = 0.25) | 3 / 0 (p = 0.25) | 3 / 0 | 27/30 at 3×, 28/30 at 2×, 29/30 at 1.5×; 30/30 at 3×, 30/30 at 2×, 30/30 at 1.5× |
| 100 mm section | 1× | hard | 3.0× | 0.5× | 2.63× | 30 (60) | 60/60 (93–100 %) | 60/60 (93–100 %) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 60/60 at 0.5×, 60/60 at 0.7×; 60/60 at 0.5×, 60/60 at 0.7× |
| 100 mm section | 1× | hard | 2.0× | 0.5× | 1.89× | 30 (60) | 60/60 (93–100 %) | 60/60 (93–100 %) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 60/60 at 0.5×, 60/60 at 0.7×; 60/60 at 0.5×, 60/60 at 0.7× |
| 100 mm section | 1× | hard | 1.5× | 0.5× | 1.46× | 30 (60) | 50/60 (71–91 %) | 56/60 (84–98 %) | 9 / 4 | 8 / 2 (p = 0.11) | 7 / 2 (p = 0.18) | 7 / 3 | 50/60 at 0.5×, 50/60 at 0.7×; 56/60 at 0.5×, 56/60 at 0.7× |
| 100 mm section | 1× | soft | 0.5× | 3× | 0.52× | 30 (30) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 30/30 at 3×, 30/30 at 2×, 30/30 at 1.5×; 30/30 at 3×, 30/30 at 2×, 30/30 at 1.5× |
| 100 mm section | 1× | soft | 0.7× | 3× | 0.72× | 30 (30) | 27/30 (74–97 %) | 30/30 (88–100 %) | 3 / 0 | 3 / 0 (p = 0.25) | 3 / 0 (p = 0.25) | 3 / 0 | 27/30 at 3×, 28/30 at 2×, 26/30 at 1.5×; 30/30 at 3×, 30/30 at 2×, 30/30 at 1.5× |
| 100 mm section | 2× | hard | 3.0× | 0.5× | 2.60× | 30 (60) | 60/60 (93–100 %) | 60/60 (93–100 %) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 60/60 at 0.5×, 60/60 at 0.7×; 60/60 at 0.5×, 60/60 at 0.7× |
| 100 mm section | 2× | hard | 2.0× | 0.5× | 1.87× | 30 (60) | 60/60 (93–100 %) | 60/60 (93–100 %) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 60/60 at 0.5×, 60/60 at 0.7×; 60/60 at 0.5×, 60/60 at 0.7× |
| 100 mm section | 2× | hard | 1.5× | 0.5× | 1.45× | 30 (60) | 54/60 (79–96 %) | 60/60 (93–100 %) | 6 / 0 | 6 / 0 (p = 0.03) | 6 / 0 (p = 0.03) | 5 / 1 | 54/60 at 0.5×, 54/60 at 0.7×; 60/60 at 0.5×, 60/60 at 0.7× |
| 100 mm section | 2× | soft | 0.5× | 3× | 0.52× | 30 (30) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 30/30 at 3×, 30/30 at 2×, 30/30 at 1.5×; 30/30 at 3×, 30/30 at 2×, 30/30 at 1.5× |
| 100 mm section | 2× | soft | 0.7× | 3× | 0.73× | 30 (30) | 28/30 (78–99 %) | 30/30 (88–100 %) | 2 / 0 | 2 / 0 (p = 0.50) | 2 / 0 (p = 0.50) | 2 / 0 | 28/30 at 3×, 27/30 at 2×, 29/30 at 1.5×; 30/30 at 3×, 30/30 at 2×, 30/30 at 1.5× |
| Demo sector | 1× | hard | 3.0× | 0.5× | 2.62× | 30 (30) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 30/30 at 0.5×, 30/30 at 0.7×; 30/30 at 0.5×, 30/30 at 0.7× |
| Demo sector | 1× | hard | 2.0× | 0.5× | 1.88× | 30 (30) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 30/30 at 0.5×, 30/30 at 0.7×; 30/30 at 0.5×, 30/30 at 0.7× |
| Demo sector | 1× | hard | 1.5× | 0.5× | 1.48× | 30 (30) | 26/30 (70–95 %) | 30/30 (88–100 %) | 4 / 0 | 4 / 0 (p = 0.13) | 4 / 0 (p = 0.13) | 3 / 1 | 26/30 at 0.5×, 29/30 at 0.7×; 30/30 at 0.5×, 30/30 at 0.7× |
| Demo sector | 1× | soft | 0.5× | 3× | 0.52× | 30 (30) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 30/30 at 3×, 30/30 at 2×, 30/30 at 1.5×; 30/30 at 3×, 30/30 at 2×, 30/30 at 1.5× |
| Demo sector | 1× | soft | 0.7× | 3× | 0.72× | 30 (30) | 26/30 (70–95 %) | 30/30 (88–100 %) | 4 / 0 | 4 / 0 (p = 0.13) | 4 / 0 (p = 0.13) | 4 / 0 | 26/30 at 3×, 25/30 at 2×, 28/30 at 1.5×; 30/30 at 3×, 30/30 at 2×, 30/30 at 1.5× |
| Demo sector | 2× | hard | 3.0× | 0.5× | 2.57× | 30 (30) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 30/30 at 0.5×, 30/30 at 0.7×; 30/30 at 0.5×, 30/30 at 0.7× |
| Demo sector | 2× | hard | 2.0× | 0.5× | 1.86× | 30 (30) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 30/30 at 0.5×, 30/30 at 0.7×; 30/30 at 0.5×, 30/30 at 0.7× |
| Demo sector | 2× | hard | 1.5× | 0.5× | 1.43× | 30 (30) | 29/30 (83–100 %) | 30/30 (88–100 %) | 1 / 0 | 1 / 0 (p = 1.00) | 1 / 0 (p = 1.00) | 1 / 0 | 29/30 at 0.5×, 29/30 at 0.7×; 30/30 at 0.5×, 30/30 at 0.7× |
| Demo sector | 2× | soft | 0.5× | 3× | 0.51× | 30 (30) | 30/30 (88–100 %) | 30/30 (88–100 %) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 30/30 at 3×, 30/30 at 2×, 30/30 at 1.5×; 30/30 at 3×, 30/30 at 2×, 30/30 at 1.5× |
| Demo sector | 2× | soft | 0.7× | 3× | 0.71× | 30 (30) | 25/30 (66–93 %) | 30/30 (88–100 %) | 5 / 0 | 5 / 0 (p = 0.06) | 5 / 0 (p = 0.06) | 5 / 0 | 25/30 at 3×, 27/30 at 2×, 28/30 at 1.5×; 30/30 at 3×, 30/30 at 2×, 30/30 at 1.5× |

### A7. Inclusion size × coarse grid × noise (30 walls each, simulation)
*Table (simulation): pocket diameter × coarse grid × noise, 30 walls each. Source: `docs/study/data/analysis/analysis.json`.*

| Region | Noise | Coarse grid | Pocket Ø (mm) | Adaptive presses | Ratio | Stiffer hit (A / R) | Softer hit (A / R) | Adaptive all correct | Same outcomes |
|---|---|---|---|---|---|---|---|---|---|
| Full tube | 1× | default | 20 | 572 | 3.90× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| Full tube | 1× | default | 15 | 516 | 4.33× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| Full tube | 1× | default | 10 | 474 | 4.71× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| Full tube | 1× | coarser | 20 | 282 | 7.91× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| Full tube | 1× | coarser | 15 | 282 | 7.91× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| Full tube | 1× | coarser | 10 | 282 | 7.91× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| Full tube | 2× | default | 20 | 572 | 3.90× | 100 % / 100 % | 100 % / 100 % | 29/30 (83–100 %) | 93 % |
| Full tube | 2× | default | 15 | 516 | 4.33× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 93 % |
| Full tube | 2× | default | 10 | 474 | 4.71× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 90 % |
| Full tube | 2× | coarser | 20 | 282 | 7.91× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 93 % |
| Full tube | 2× | coarser | 15 | 282 | 7.91× | 100 % / 100 % | 100 % / 100 % | 29/30 (83–100 %) | 93 % |
| Full tube | 2× | coarser | 10 | 282 | 7.91× | 100 % / 100 % | 100 % / 100 % | 27/30 (74–97 %) | 90 % |
| 100 mm section | 1× | default | 20 | 452 | 3.35× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| 100 mm section | 1× | default | 15 | 396 | 3.82× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| 100 mm section | 1× | default | 10 | 354 | 4.27× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| 100 mm section | 1× | coarser | 20 | 258 | 5.86× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| 100 mm section | 1× | coarser | 15 | 258 | 5.86× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| 100 mm section | 1× | coarser | 10 | 258 | 5.86× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| 100 mm section | 2× | default | 20 | 452 | 3.35× | 100 % / 100 % | 100 % / 100 % | 29/30 (83–100 %) | 97 % |
| 100 mm section | 2× | default | 15 | 396 | 3.82× | 100 % / 100 % | 100 % / 100 % | 29/30 (83–100 %) | 77 % |
| 100 mm section | 2× | default | 10 | 354 | 4.27× | 100 % / 100 % | 100 % / 100 % | 29/30 (83–100 %) | 87 % |
| 100 mm section | 2× | coarser | 20 | 258 | 5.86× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 97 % |
| 100 mm section | 2× | coarser | 15 | 258 | 5.86× | 100 % / 100 % | 100 % / 100 % | 29/30 (83–100 %) | 77 % |
| 100 mm section | 2× | coarser | 10 | 258 | 5.86× | 100 % / 100 % | 100 % / 100 % | 29/30 (83–100 %) | 87 % |
| Demo sector | 1× | default | 20 | 117 | 2.11× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| Demo sector | 1× | default | 15 | 117 | 2.11× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| Demo sector | 1× | default | 10 | 97 | 2.55× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| Demo sector | 1× | coarser | 20 | 84 | 2.94× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| Demo sector | 1× | coarser | 15 | 84 | 2.94× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| Demo sector | 1× | coarser | 10 | 50 | 4.94× | 0 % / 100 % | 100 % / 100 % | 0/30 (0–12 %) | 0 % |
| Demo sector | 2× | default | 20 | 117 | 2.11× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| Demo sector | 2× | default | 15 | 117 | 2.11× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| Demo sector | 2× | default | 10 | 97 | 2.55× | 100 % / 100 % | 100 % / 100 % | 29/30 (83–100 %) | 100 % |
| Demo sector | 2× | coarser | 20 | 84 | 2.94× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| Demo sector | 2× | coarser | 15 | 84 | 2.94× | 100 % / 100 % | 100 % / 100 % | 30/30 (88–100 %) | 100 % |
| Demo sector | 2× | coarser | 10 | 50 | 4.94× | 10 % / 100 % | 100 % / 100 % | 3/30 (3–26 %) | 10 % |

### A8. Agreement tallied by experiment and region (simulation)
*Table (simulation): adaptive vs raster agreement tallied by experiment and region. These are counts over the conditions of this design, which reuse the same walls (see the distinct-walls column), so they carry no interval and are not estimates of a rate; per-condition intervals are in conditions.csv. Source: `docs/study/data/analysis/analysis.json`.*

| Experiment | Region | Tasks | Conditions | Distinct walls | Same outcomes | Same findings | Extra raster findings / run | Extra adaptive findings / run | Pockets adaptive missed, raster hit | Pockets raster missed, adaptive hit | The same two counts, each strength lump counted once |
|---|---|---|---|---|---|---|---|---|---|---|---|
| baseline | Full tube | 200 | 1 | 200 | 200/200 (100.0 %) | 200/200 (100.0 %) | 0 | 0 | 0 | 0 | same |
| baseline | 100 mm section | 200 | 1 | 200 | 200/200 (100.0 %) | 200/200 (100.0 %) | 0 | 0 | 0 | 0 | same |
| baseline | Demo sector | 200 | 1 | 200 | 200/200 (100.0 %) | 200/200 (100.0 %) | 0 | 0 | 0 | 0 | same |
| contents_all | Full tube | 1024 | 1024 | 1024 | 1,024/1,024 (100.0 %) | 1,023/1,024 (99.9 %) | 0.001 | 0 | 0 | 0 | same |
| contents_all | 100 mm section | 1024 | 1024 | 1024 | 1,024/1,024 (100.0 %) | 1,023/1,024 (99.9 %) | 0.001 | 0 | 0 | 0 | same |
| contents_all | Demo sector | 1920 | 64 | 30 | 1,920/1,920 (100.0 %) | 1,920/1,920 (100.0 %) | 0 | 0 | 0 | 0 | same |
| contents_named | Full tube | 210 | 7 | 30 | 210/210 (100.0 %) | 210/210 (100.0 %) | 0 | 0 | 0 | 0 | same |
| contents_named | 100 mm section | 210 | 7 | 30 | 210/210 (100.0 %) | 210/210 (100.0 %) | 0 | 0 | 0 | 0 | same |
| contents_named | Demo sector | 210 | 7 | 30 | 210/210 (100.0 %) | 210/210 (100.0 %) | 0 | 0 | 0 | 0 | same |
| noise | Full tube | 960 | 32 | 30 | 804/960 (83.8 %) | 573/960 (59.7 %) | 5.06 | 0.097 | 0 | 0 | same |
| noise | 100 mm section | 960 | 32 | 30 | 794/960 (82.7 %) | 631/960 (65.7 %) | 2.748 | 0.076 | 0 | 0 | same |
| noise | Demo sector | 960 | 32 | 30 | 890/960 (92.7 %) | 788/960 (82.1 %) | 0.307 | 0.006 | 0 | 0 | same |
| thresholds | Full tube | 1080 | 36 | 30 | 840/1,080 (77.8 %) | 524/1,080 (48.5 %) | 15.661 | 0.495 | 0 | 0 | same |
| thresholds | 100 mm section | 1080 | 36 | 30 | 835/1,080 (77.3 %) | 624/1,080 (57.8 %) | 8.035 | 0.363 | 0 | 0 | same |
| thresholds | Demo sector | 1080 | 36 | 30 | 971/1,080 (89.9 %) | 808/1,080 (74.8 %) | 0.901 | 0.041 | 0 | 0 | same |
| planner | Full tube | 540 | 18 | 30 | 522/540 (96.7 %) | 304/540 (56.3 %) | 1.181 | 0.013 | 0 | 0 | same |
| planner | 100 mm section | 540 | 18 | 30 | 531/540 (98.3 %) | 415/540 (76.9 %) | 0.343 | 0.004 | 0 | 0 | same |
| planner | Demo sector | 540 | 18 | 30 | 540/540 (100.0 %) | 539/540 (99.8 %) | 0 | 0.002 | 0 | 0 | same |
| strength | Full tube | 360 | 12 | 30 | 304/360 (84.4 %) | 170/360 (47.2 %) | 1.422 | 0.025 | 39 | 5 | 17 / 2 |
| strength | 100 mm section | 360 | 12 | 30 | 300/360 (83.3 %) | 228/360 (63.3 %) | 0.572 | 0.061 | 43 | 4 | 19 / 2 |
| strength | Demo sector | 360 | 12 | 30 | 332/360 (92.2 %) | 315/360 (87.5 %) | 0.217 | 0.003 | 28 | 0 | 14 / 0 |
| size | Full tube | 360 | 12 | 30 | 346/360 (96.1 %) | 193/360 (53.6 %) | 1.225 | 0.011 | 0 | 0 | same |
| size | 100 mm section | 360 | 12 | 30 | 336/360 (93.3 %) | 272/360 (75.6 %) | 0.356 | 0.014 | 0 | 0 | same |
| size | Demo sector | 360 | 12 | 30 | 303/360 (84.2 %) | 300/360 (83.3 %) | 0.164 | 0.003 | 57 | 0 | same |
| demo | Demo sector | 270 | 9 | 30 | 240/270 (88.9 %) | 240/270 (88.9 %) | 0.222 | 0.144 | 60 | 0 | same |
| alignment | Full tube | 2160 | 72 | 30 | 2,070/2,160 (95.8 %) | 2,070/2,160 (95.8 %) | 0.042 | 0 | 90 | 0 | same |
| alignment | 100 mm section | 2160 | 72 | 30 | 2,070/2,160 (95.8 %) | 2,070/2,160 (95.8 %) | 0.042 | 0 | 90 | 0 | same |

The strength rows count each lump under every level of the other kind (the same walls); the last column counts it once.

### A9. Core finding F1 in the study (simulation)
Runs whose abnormal share passed 45 %: in the demo sector's all-combinations sweep 810 of 1,920 adaptive runs (max share 0.490), all of them still correct (810/810); on the full tube and section none (max share 0.226 and 0.281). The one failure F1 causes in this study is the demo sector with two hard pockets at margin 0 ([Q5](#q5-open-question-1-demo-sector-options)). Raster runs never passed 45 %.

### A10. Pockets shifted against the scan lattice: the offsets with a miss (alignment experiment, simulation)
The summary table and Fig. 7 are in [Q2](#q2-does-adaptive-find-the-same-inclusions-as-raster). Every offset is a row of `conditions.csv` (experiment `alignment`). Below, each lump that adaptive missed at some offset; at every offset not listed, every lump was hit in all 30 runs in both modes.

*Table (simulation): the offsets at which adaptive missed a lump, by pocket; hits with 95 % Wilson intervals on the 30 walls of that offset. Source: `docs/study/data/analysis/analysis.json`.*

| Region | Coarse grid | Pocket Ø (mm) | Shift x (mm), θ (°) | Pocket | Centre to nearest coarse press (mm) | Adaptive hit | Raster hit | Adaptive runs all correct | Raster runs all correct | Ratio (median) |
|---|---|---|---|---|---|---|---|---|---|---|
| Full tube | coarser | 20 | 10, 10 | 2 (soft) | 14.2 | 0/30 (0–12 %) | 30/30 (88–100 %) | 0/30 (0–12 %) | 30/30 (88–100 %) | 7.70× |
| Full tube | coarser | 20 | 10, 15 | 4 (hard) | 14.2 | 0/30 (0–12 %) | 30/30 (88–100 %) | 0/30 (0–12 %) | 30/30 (88–100 %) | 7.70× |
| Full tube | coarser | 20 | 10, 25 | 1 (hard) | 14.2 | 0/30 (0–12 %) | 30/30 (88–100 %) | 0/30 (0–12 %) | 30/30 (88–100 %) | 7.70× |
| 100 mm section | coarser | 20 | 10, 10 | 2 (soft) | 14.2 | 0/30 (0–12 %) | 30/30 (88–100 %) | 0/30 (0–12 %) | 30/30 (88–100 %) | 6.33× |
| 100 mm section | coarser | 20 | 10, 15 | 4 (hard) | 14.2 | 0/30 (0–12 %) | 30/30 (88–100 %) | 0/30 (0–12 %) | 30/30 (88–100 %) | 5.68× |
| 100 mm section | coarser | 20 | 10, 25 | 1 (hard) | 14.2 | 0/30 (0–12 %) | 30/30 (88–100 %) | 0/30 (0–12 %) | 30/30 (88–100 %) | 6.33× |

---

## One-page summary for the course report

*Simulated validation study of the adaptive scan (simulation only; hardware validation follows).*

**What we did.** Before the hardware was ready, we ran the planner and the press model on a simulated phantom: the 4 in pipe with its five planned Ø20 mm pockets at estimated contrasts (hard 3.0×, soft 0.5× normal wall), a foam wall whose stiffness varies independently from cell to cell (σ 4 %, no spatial correlation), 2 % press noise and a slow drift that is never compensated. Each simulated wall was scanned twice, once with a full fine raster (5 mm × 5°) and once adaptively (a 10 mm × 15° coarse pass, then fine presses around cells that stand out), on the same wall (press noise from the same seeded stream, not matched spot by spot). 18,068 distinct paired scans covered every combination of pocket contents, noise from half to three times the estimate, three settings each for the two thresholds, the refine margin and the coarse grid, weaker and smaller lumps, and the pockets shifted against the scan lattice.

**Main result.** On the 100 mm validation section with the planned pockets, the adaptive scan used **3.3× fewer presses** than the raster (452 against 1,512; 14 against 45 simulated minutes) and found the same inclusions on **200/200 simulated walls** (95 % CI 98.1–100.0 %; the interval reflects simulator randomness only, not model error), with every hard lump read as "stiffer than normal", every soft one as "softer than normal" and no false alarms. Over the whole tube the saving was 3.9×.

**What sets the saving.** Mostly the number of lumps: each costs the adaptive scan 57–60 extra presses on the section, so the ratio runs from 2.7× with five lumps to 5.7× with none (all 1,024 pocket combinations: same outcomes in 1,024/1,024). Where the pockets sit against the scan lattice also moves it: between 3.3× and 3.7× on the section over 30 offsets, with every lump still found at every offset. A coarser 20 mm × 30° first pass nearly doubles the saving at the planned positions (5.9×) but is not safe: with the pockets shifted it lost a Ø20 lump in every run at 3 of 30 offsets, where a lump fell between its presses.

**Where adaptive and raster part ways.** (1) Wall variation at 2–3× the estimate: raster reports more false alarms. At 2× this is mostly the simulator's uncompensated drift acting over raster's four-times-longer scan, not the planner: the two modes' findings were identical on 8/30 full-tube walls with drift on and 27/30 with it off. At 3× raster still reports more with drift off (12.5 against 0.7 false alarms per scan). (2) Lumps at the threshold: in this simulator adaptive misses them more often than raster. Over the strength experiment, only adaptive missed 50 of the weakest lumps (hard 1.5×, soft 0.7×) and only raster 4, the same direction in all 12 region × noise × kind cells; counted by wall, adaptive was the worse mode on 21 of 30 walls and raster on 1 (exact sign test p < 0.001). The size of the gap at one setting is uncertain at 30 walls: on the section a 1.5× hard lump was found at 50/60 pockets by adaptive (71.9–90.7 %) and 56/60 by raster (84.0–97.4 %). In 47 of adaptive's 55 misses the coarse pass never flagged the lump. (3) A software weakness: the "normal" reference is a median, and when more than half of an adaptive scan's presses are abnormal (two hard lumps in the small demo sector with no refine margin) it flips and both lumps are lost; a candidate fix, not yet tested, is to take the reference from the coarse pass.

**Limits.** The simulator's foam is idealised: assumed inclusion contrasts (hard 3.0×, soft 0.5×, empty 0.4×), a smooth force law, Gaussian wall variation with no spatial correlation, a linear drift that is never compensated, no creep or recovery between neighbouring presses, perfect positioning, pockets at fixed planned positions on the scan lattice (moved only as rigid shifts, in one experiment), and lumps with their full contrast across the whole pocket and no averaging over the probe tip. Adaptive's lower false-alarm count rests on two of these (isolated noisy cells, and drift penalising the longer raster scan) and may not carry over to real foam. Its location errors (≈ 0.2 mm) and timing are optimistic. The hardware runs (n ≥ 10) will measure the real wall spread and its correlation length, press repeatability, drift, force–depth curves on each pocket and positioning error, and the headline will be restated with the real numbers.

*Figures 1 (ratio against number of lumps), 3 (agreement against noise) and 7 (pockets shifted against the lattice) suit the report. Student prototype, not a medical device.*
