# Bench firmware: safety rules

The rules the bench firmware (`software/firmware`, library `pm_bench`) implements and its host tests (`test_bench`) check.

- Boot: drivers **disabled** (respecting `invert.enable`), servo **not driven** until first commanded, no motion.
- Every motion is bounded per command (advance ≤ 10 mm, rotation ≤ 45°, servo ≤ 5° per step) and slow (advance ≤ 5 mm/s, rotation ≤ 30°/s, with acceleration). Servo pulse clamped to configured limits inside a hard 600–2400 µs envelope; slew-limited.
- **Stop** is immediate and also disables the drivers. Any motion in progress stops if the host goes silent (heartbeat timeout ≈ 2 s) or the port closes.
- Advance never moves further *toward home* while the home input reads pressed (after polarity). Drivers auto-release after ~30 s idle.
- A missing or hung sensor never blocks the loop: I²C and HX711 reads have timeouts and report an error event.
- All inversion is applied in one HAL layer. Logic above it only ever says "toward phantom", "θ+", "tip out".
- Hardware-free logic (protocol parsing, limits, config, bench state machine) compiles and is unit-tested on the Mac (`native` env, fake HAL, fake clock).
