---
"picopilot": minor
---

`playtest run --record <dir>` keeps a playtest run. It writes `<dir>/replay.json` with the exact input timeline, frame count, seed, a hash of the cart that was played (`#include`d files too) and the screenshots, which go to `<dir>/shots` unless you pass `--shot-dir`. Add `--seed` when the cart uses `rnd()`, so the same input plays the same way again. A dir that already holds a replay is refused, never overwritten.
