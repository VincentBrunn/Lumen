# Bench tester (`@pm/tester`, port 5300)

One page to test every wire of the Palpation Mapper. Start it from the repo root with `npm run tester`, then open http://localhost:5300.

Status: board layer done (T2); the page shell and all 11 cards with verdicts, Apply fix, notes and export/import done (T3a); Diagnose panels, Debug mode, the simulated bench panel, Flash firmware and the rotation words done (T3b); the end-to-end tests done (T3c). **Nothing here has run against a real board.**

## Layout
| Path | Holds |
|---|---|
| `src/board/protocol.ts` | Commands, error codes, pins, limits, config and event types. Mirrors `docs/bench/protocol.md` and `firmware/lib/pm_config` |
| `src/board/board.ts` | The `Board` interface, `BoardBase` (ids, acks, action ends, heartbeat, reboot handling), typed helpers (`readIo`, `getConfig`, `applyFlag`, ...) |
| `src/board/serialBoard.ts` | `SerialBoard`: the ESP32-S3 over native Web Serial (Chrome) |
| `src/board/simBoard.ts` | `SimBoard`: the firmware model on a pretend bench, realtime or manual clock |
| `src/sim/firmware.ts` | `SimFirmware`: a line-for-line port of `pm_proto`, `pm_hal` and `pm_bench` |
| `src/sim/hardware.ts` | `SimHardware`: the pretend machine, its physics, the fixture knobs and the injectable faults (`PART_FAULTS`) |
| `src/App.tsx`, `src/main.tsx` | The page: top bar, bring-up ladder, the 11 cards, footer |
| `src/cards/defs.ts` | The 11 cards in bring-up order: titles, parts and pins, verdict words, the software fix and its wiring alternative; the card 2 meter lines and their ranges |
| `src/cards/*Cards.tsx` | One component per card (actions, live readouts, suggestions) |
| `src/cards/diagnose.ts` | The Diagnose lists: per card, likely causes for “No response” with why, what to check, a page helper, and the live evidence that moves a cause up or rules it out |
| `src/state/findings.ts` | Verdicts, notes, readings, applied fixes, meter readings, rotation words (persisted in this browser); the status chip and summary logic |
| `src/state/session.ts` | The connection: board choice, link, live `io` stream, device config, `runOnCard`, plain-language error text |
| `src/state/exportFile.ts` | Export findings (JSON) and Import |
| `src/state/simBench.ts` | What you would see and feel at the simulated bench, and how the last move felt (for the Diagnose hints) |
| `src/state/ui.ts` | Which dialog is open (settings, flash) and which pin the debug panel marks |
| `src/ui/` | Top bar (Stop all, summary chip, Debug switch, Flash, findings menu, settings, theme), card frame, status chip, verdict picker, fix panel, `DiagnosePanel`, `DebugPanel` (12 pins, 1 Hz pulse), `FlashDialog` (esp-web-tools), `SimBench` (inject faults) |
| `qa/states.mjs` | Playwright: every card in every verdict state, Apply fix + re-test on all 8 fix cards, meter, card 11, Stop all, export/import, both themes. Writes `docs/bench/shots/` |
| `qa/diagnose.mjs` | Playwright: every Diagnose panel with each matching fault injected, Debug mode (pins, pulse, refusals, Stop all), the simulated bench panel, the Flash dialog and served image, the rotation words, axe on the new panels, both themes. Writes `docs/bench/shots/{light,dark}/diag-*`, `debug-*`, `flash-dialog.png`, ... |
| `qa/look.mjs` | Playwright: full-page screenshot per theme, console errors, horizontal overflow at a given size |
| `e2e/`, `playwright.config.ts` | The end-to-end tests (`@playwright/test`, both themes, 0 console errors per test): a clean run to 11 of 11 OK, one test per injected fault, Stop all mid-motion, export → import, axe, layout at 1440 and 1920, a slow-CPU run. Writes `docs/bench/shots/{light,dark}/clean-*`, `fault-*`, `stop-*`, `layout-*` |
| `test/` | vitest: the shared fixtures, one test per fault, the board layer, SerialBoard over a fake port, and `guide.test.ts`: the bring-up guide (`docs/bench/BRINGUP.md`) names every card, verdict, fix, Diagnose cause and meter line the page has |

## Using a board
```ts
const board = new SimBoard();               // or new SerialBoard() from a click
await board.open();                          // hello; pings every 500 ms from now on
const io = await readIo(board);              // one io snapshot
await board.action("bench.adv", { dir: "toward", mm: 5 });  // resolves on done / stopped / error
await applyFlag(board, "invert.advDir", true);              // the "Apply fix" button: cfg.set + cfg.save
await board.stop();                          // never refused
```
Refusals reject with `BoardError` whose `code` is the firmware's (`busy`, `home_pressed`, ...). Link problems use `timeout`, `closed`, `reset`, `not_open`, `unplugged`, `read_failed`.

SimBoard only: `setFault(part, kind)`, `setHand({ advSwitch, rotVane, tipPushN })`, `physical()` (what you would see at the bench), `powerOn(reason)`, and `advance(ms)` on a manual clock.

## Tests
`npm run test -w @pm/tester` and `npm run typecheck -w @pm/tester`. The fixtures in `firmware/test/fixtures/protocol-fixtures.json` are also run by the firmware (`pio test -e native -f test_fixtures`); both sides must pass the same file.

## Flashing
The top bar's **Flash** opens a dialog that uses [esp-web-tools](https://github.com/esphome/esp-web-tools) 10.5.2 with `firmware/image/manifest.json`. `vite.config.ts` serves `firmware/image/` at `/firmware/` (dev and preview) and copies it into `dist/firmware/` on a build. The manifest's two parts skip the NVS partition and it sets `new_install_prompt_erase: true`, so esp-web-tools asks before erasing (an "Erase device" box, unticked by default) instead of wiping the whole chip, as it otherwise does for a board without Improv Serial. Left unticked, a reflash keeps the stored flips and servo limits; the dialog says so (`firmware/README.md`). Over USB the page must let go of the port first; the dialog offers Disconnect. Fallback without the page: `PLATFORMIO_CORE_DIR="$PWD/firmware/.platformio" firmware/.venv/bin/pio run -d firmware -e esp32s3 -t upload`. Not tried on a board yet.

## End-to-end tests
`npm run e2e -w @pm/tester` (about 15 minutes; starts the tester on 5300 unless one is running, stops it afterwards). Every test runs in the light and the dark theme and fails on any console error. One worker by default (`PW_WORKERS=2` for a quicker run on an idle machine). On a laptop on battery, keep the lid open and the display awake while it runs (`caffeinate -dims npm run e2e -w @pm/tester`): a closed lid on battery sleeps the Mac whatever `caffeinate` says, and tests that span a sleep fail on time-outs.
- `clean-run`: every card tested the way a person would on a healthy board; ends at 11 of 11 OK.
- `faults`: one test per fault in `PART_FAULTS` (28, plus a check that the list is complete). Reversed: the fix line, Apply fix, re-test with the part still wired wrong, OK. No response: no fix line, the Diagnose panel's first cause, then repaired, re-tested, OK.
- `stop-all`: the button during a 10 mm advance, Esc during a 45° turn, Stop all during the card 11 sequence (checked on the simulated bench: nothing moves, drivers and servo let go).
- `export-import`: export, Clear all, import; and import in a fresh browser; a foreign file is refused.
- `a11y-layout`: axe (all default rules) quiet, busy and with every dialog or menu open; no overflow at 1440×900 and 1920×1080.
- `slow-machine`: 25 s with the CPU 8× slower, a noisy load cell and debug mode on: no console errors.

## Page QA
With `npm run tester` running: `node ui/tester/qa/states.mjs docs/bench/shots --theme both` (about 3 minutes; exits 1 on any failed check or console error), `node ui/tester/qa/diagnose.mjs docs/bench/shots --theme both` (about 3 minutes, same rules) and `node ui/tester/qa/look.mjs <outDir> 1920 1080`.
