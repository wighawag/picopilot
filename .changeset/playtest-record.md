---
'picopilot': minor
---

Playtest runs can be kept and played again. `playtest run --record <dir>` writes the exact input timeline, frame count and seed (`replay.json`), a copy of the cart as it was played (`replay.p8`, `#include`s inlined) and the screenshots. `playtest replay <dir>` plays that run again, even after the game has changed, and reports whether it has; `--cart <path>` plays the same input on another cart, to check a fix. Add `--seed` when recording a cart that uses `rnd()`, so it plays the same way again. A dir that already holds a recording is refused, never overwritten.

Set `PICOPILOT_PLAYTEST_RECORD_DIR` to record every `playtest run` into its own numbered dir.
