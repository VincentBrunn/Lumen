# Study data (task 02b, node B2): simulation only

**Every number in this folder comes from the simulated phantom in `ui/core`, with estimated parameters. None of it is hardware data.** It does not replace the n ≥ 10 hardware validation.

Reproduce from the repo root: `npm run study -w @pm/core`. It takes about 1.8 minutes on 8 worker threads of an M4. With `--workers 1` it takes about 9.5 minutes and writes the same bytes. `npm run study:all -w @pm/core` runs the study, then the analysis, figures and report (`study:report`), then the number check (`study:trace`), so `analysis/` cannot fall behind the CSVs.

**Byte-identical on re-run.** A re-run on the same machine writes byte-identical files, whatever the worker count (checked on Node v25.2.1). Nothing time- or machine-dependent is written into the four CSVs. `study.json` also carries an `environment` block with the Node, d3-dsv and piscina versions as provenance, so on another Node version (the repo allows ≥ 20) that block differs and `study.json` is not byte-identical there. `study.json` lists each CSV's SHA-256, and the analysis refuses to run if a CSV does not match its hash.

The run exits with an error if the default phantom stops reproducing the numbers in `docs/decisions.md`, or if the study's own path disagrees with core. `--quick` writes a small smoke design to `docs/study/data-quick/`, which is git-ignored. Code: `ui/core/study/` (`design.ts` design, `measure.ts` one unit, `tables.ts` tables, `run.ts` runner). Tests: `ui/core/test/study-harness.test.ts`.

## Files
Join the CSVs on `task_id`. Each file holds one kind of observation:

| File | One row per | Rows |
|---|---|---|
| `tasks.csv` | task: an experiment, a condition and a seed | 19,691 |
| `runs.csv` | task × mode (`adaptive`, `raster`) | 39,382 |
| `pairs.csv` | task: adaptive against raster on the same wall | 19,691 |
| `pockets.csv` | task × mode × pocket inside the scanned region | 173,306 |

Review round 2 added the `alignment` experiment (tasks t15372 onward), two columns to `tasks.csv` (`shift_x_mm`, `shift_theta_deg`) and one to `pockets.csv` (`fine_in_pocket`). Every earlier row is otherwise unchanged: `runs.csv` and `pairs.csv` begin with their earlier contents byte for byte, and so do the earlier columns of `pockets.csv`.
| `study.json` | the whole study: design, baseline, experiments, counts, checksums, the reproduce check, environment, notes | 1 |

## Columns

**`tasks.csv`**
- `experiment`: `reproduce`, `baseline`, `contents_all`, `contents_named`, `noise`, `thresholds`, `planner`, `strength`, `size`, `demo`, `alignment`.
- `condition`: a readable label, unique within an experiment and region.
- `region`: `full` = x 0–150 mm, full turn. `section` = x 20–120 mm, full turn (the 100 mm validation section). `demo` = x 25–85 mm, θ 210–300°.
- `contents`: pockets 1–5, one letter each. H = hard, S = soft, N = normal plug, E = empty.
- `spread_mult`, `noise_mult`: factors on the documented wall spread (σ 4 %) and press noise (σ 2 %). Force-sensor noise stays at 0.01 N throughout.
- `drift`: whether the −1 % per 100 presses drift term is on.
- `stiffer_threshold`, `softer_threshold`: classification thresholds on relative stiffness.
- `margin`: refine margin in fine cells.
- `coarse`: the coarse grid. `default` = 10 mm × 15°, `coarser` = 20 mm × 30°, `finer` = 5 mm × 10°. The fine grid is always 5 mm × 5°.
- `hard_rel`, `soft_rel`: the true contents ratio of hard and soft pockets. Empty stays 0.4. A normal plug stays 1 ± 2.5 %.
- `diameter_mm`: pocket diameter. All five pockets are set to it.
- `shift_x_mm`, `shift_theta_deg`: a rigid shift of all five pocket centres against the scan lattice. 0 everywhere except in the `alignment` experiment. **With both at 0 every pocket centre is at its planned position: on the fine lattice, and for the three planned lumps within 3.4 mm of a default coarse press.**
- `seed`: the phantom seed. It sets the wall's spread field, the normal plugs' targets and the press-noise stream.

**`runs.csv`**
- `sim_id`: the simulation behind the row. Tasks that need the same simulation share it. For example, the raster run is the same for every margin and coarse grid, and baseline seeds 1–30 equal the noise experiment's 1× / 1× / drift-on cell. **When pooling across experiments, count distinct `sim_id`, not rows.**
- `presses`, `minutes`: press count and simulated scan time (timing model in `docs/decisions.md`).
- `coarse_presses`, `fine_presses`: by pass. Raster presses count as fine.
- `flagged`: coarse cells that triggered refinement. Empty for raster.
- `abnormal_share`: share of presses classed stiffer or softer. `share_flag` is true above 0.45 (core finding F1: above 0.5 the normal reference flips).
- `ref_k`: the run's normal reference stiffness, N/mm (nominal).
- `findings`, `stiffer_findings`, `softer_findings`: clustered findings.
- `hard_targets`, `hard_hits`, `hard_misses`, `hard_fa`: hard pockets in the region, and core `detection` counts. Same for `soft_*`, where soft and empty pockets are both targets for "softer than normal". A false alarm is any finding not matched to a target pocket of its class within 15 mm.
- `loc_err_mean`, `loc_err_max`: distance from each hit's finding to its pocket centre, mm. Empty when there are no hits.
- `all_correct`: every target pocket was hit, with no misses and no false alarms.

**`pairs.csv`**
- `ratio` = raster presses ÷ adaptive presses. `time_ratio` is the same for minutes.
- `same_inclusions`: core `compareRuns`. Both runs report the same findings: same class, centres within 15 mm.
- `matched`, `only_raster`, `only_adaptive`: findings counts from the same comparison.
- `same_outcomes`: every pocket in the region has the same outcome in both modes (hit, miss, false-alarm, correct-normal).

**`pockets.csv`**
- `truth`: the pocket's contents.
- `target_rel`: true relative stiffness at the pocket centre. This is the contents ratio. For a normal plug it is its seeded value.
- `outcome`: core `detection` per pocket. For a normal plug, `false-alarm` means any finding within 15 mm.
- `loc_err_mm`, `finding_rel`: the matched finding's distance and mean relative stiffness. `finding_rel` is the contrast the simulated presses read, which the press model compresses (core observation O1).
- `centre_rel`, `centre_cls`: the press at the pocket centre, if the run pressed it. For pocket 4 an adaptive run always does: its centre is a default coarse point.
- `fine_in_pocket`: adaptive runs only: the number of fine-pass presses inside the pocket (surface distance to its centre ≤ its radius). 0 means no coarse cell on the pocket was flagged, so it was never refined. Empty for raster runs.

## Design
Seeds are 1 … n in every condition (common random numbers), so differences between conditions are paired on the same walls. Raster and adaptive in one task share the seed, so they scan the same wall (the same spread field and plug values). The press noise comes from the same seeded stream in press order, so it is not matched position by position: a given spot gets different noise in the two modes, and in two adaptive variants with different plans. Only the first press coincides.

| Experiment | Regions | Factors | Seeds per condition |
|---|---|---|---|
| `reproduce` | full, section, demo | default phantom | seed 571 only |
| `baseline` | full, section, demo | documented settings, default contents | 200 |
| `contents_all` | full, section | all 4⁵ = 1,024 pocket combinations | **1 wall each** (seed 10000 + index): a random-effects sample. Pool by stratum, e.g. by number of lumps. |
| `contents_all` | demo | its three pockets in all 64 combinations, pockets 4–5 normal | 30 |
| `contents_named` | all three | default, no lumps, all hard, all soft, all empty, one hard, one soft | 30 |
| `noise` | all three | spread 0.5/1/2/3× × press noise 0.5/1/2/3× × drift on/off | 30 |
| `thresholds` | all three | stiffer 1.3/1.5/1.8 × softer 0.6/0.7/0.8 × noise 0.5/1/2/3× (spread and press noise together) | 30 |
| `planner` | all three | margin 0/1/2 × coarse default/coarser/finer × noise 1/2× | 30 |
| `strength` | all three | hard 3.0/2.0/1.5× × soft 0.5/0.7× × noise 1/2× | 30 |
| `size` | all three | diameter 20/15/10 mm × coarse default/coarser × noise 1/2× | 30 |
| `demo` | demo | sector contents (default; drop the soft pocket; two hard) × margin 0/1/2 | 30 |
| `alignment` | full, section | all five pocket centres shifted rigidly: 24 fine-lattice offsets covering one 20 mm × 30° cell (x −5/0/5/10 mm × θ 0/5/…/25°) plus 6 half-cell offsets (x 2.5/7.5 mm × θ 2.5/7.5/12.5°), Ø20, coarse default and coarser; and Ø10 on the default grid at the 12 offsets distinct within its 10 mm × 15° cell | 30 |

The x shifts run from −5 to +10 mm so that all five pockets stay inside the 100 mm section at every offset. The demo sector is left out: pockets 1 and 2 sit next to its θ edges, so a shift moves a lump out of the scanned region. The unshifted cell is the baseline simulation (seeds 1–30), not a new one.

## How the harness varies what core fixes
- **Refine margin.** Core hard-codes one fine cell. `study/margin.ts` copies core's `refinePoints`, `Planner` (adaptive) and `simulateRun`, with the margin as a parameter. With margin 1 it matches core press for press. The test checks this across three regions, three coarse grids and two seeds and threshold sets.
- **Inclusion strength, size and position.** These are not `PhantomConfig` fields. `study/overrides.ts` sets `CONTENT_REL.hard`, `CONTENT_REL.soft` and each `POCKETS[i]`'s diameter and centre in memory for one run, then restores them in `finally`. No source file is edited. Outside the `alignment` experiment the pocket centres don't move. Inside it they move together, and core's own `detection` and `nearestPocket` score against the moved centres, because they read `POCKETS` when called.

## Default-phantom check (gate)
Core `simulateRun` and the study's own path both give these numbers. They match `docs/decisions.md`. Details are under `reproduce` in `study.json`.

| Region | Adaptive | Raster | Ratio | decisions.md |
|---|---|---|---|---|
| Full tube | 572 / 17.9 min | 2,232 / 66.6 min | 3.90× | 572 / 18 min vs 2,232 / 67 min (3.9×) |
| 100 mm section | 452 / 14.0 min | 1,512 / 45.0 min | 3.35× | 452 / 14 min vs 1,512 / 45 min (3.3×) |
| Demo sector | 117 / 3.55 min | 247 / 7.2 min | 2.11× | 117 presses / 3.5 min (open question 1) |
