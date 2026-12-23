# A playtest replay is a versioned record of the effective run, driven again through the same transform

`playtest run --record <dir>` writes `<dir>/replay.json`: format + version, the picopilot version, the cart (relative path + content hash), the input timeline in the `--input` grammar, frame count, shot frames, seed, and what the run produced (exit reason, screenshots). Beside it are `replay.p8`, the cart as it was played, and the screenshots. `playtest replay <dir>` is `playtest run` fed from that dir, over the ADR-0011 drive-transform, so there is no second driver and no second input format. A playtest used to leave nothing that said what was played, and a human reviewing a jam entry had to rebuild the run from the agent's session log.

## Decisions

- **The promise: same cart, same input, same seed, same run.** A cart that uses `rnd()` unseeded, reads the clock or reseeds itself may diverge. Recording does NOT add a seed by itself, because ADR-0011 never injects `srand` silently; `seed: null` says the run was not seeded.
- **The effective run is recorded, not the flags.** The generic input, default frame count and default shot frames are written out, so changing those defaults later does not change old replays.
- **The cart hash covers what plays.** It hashes the cart with every `#include` inlined and `__label__` left out. The scaffold cart is one `#include main.lua` line, so hashing the `.p8` file would miss nearly every edit, and baking a label at export must not make a replay look stale.
- **The played cart is kept, not only referenced.** An agent edits its cart between playtests and rarely commits, so with a hash alone nearly every recording would be stale within minutes. `replay` plays the copy, reports whether the original has changed since, and refuses a copy whose hash no longer matches. `--cart` plays the same input on another cart, which is how to check a fix.
- **A recording holds its own screenshots,** copied when `--shot-dir` points elsewhere, because a shared shot dir is overwritten by the next run.
- **`PICOPILOT_PLAYTEST_RECORD_DIR` records every `playtest run` and `playtest start`** into numbered dirs, for a harness that cannot rely on the agent to pass `--record`.
- **A live session records the same artifact** (`playtest start --record`, or the env var), as if it had been one scripted run. The daemon writes it after every verb, because a session often ends by crashing or being reaped. Version 2 of the format allows what a session can do and a script did not: a shot before the first frame (-1) and several shots of one frame. A shot runs the cart's `_draw`, which may use `rnd()`, so dropping one would change the rest of the run.
- **`time()` in a driven cart counts played frames only.** PICO-8's own clock also counts the frames that INPUT and SHOT commands take, so the same play read a different time depending on how it was driven.
- **An unknown version is refused, not guessed at.** So is an existing `replay.json` in the `--record` dir: a recording is kept on purpose, so it is never overwritten.
- **Every run PICO-8 completes is recorded, including a timed-out one,** since a run that hangs is worth reproducing.

## Considered Options

- **Reference the cart by path and hash only (rejected).** See above: it detects a stale recording but cannot play it.
- **Always record (rejected).** Every probe would leave files nobody asked for.
- **Evolve the bench's `drive.json` (rejected).** It is the command's raw output, including error text, not a contract to read back.
- **Hash the framebuffers and assert them on replay (deferred).** The version field leaves room for it.
