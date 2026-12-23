---
title: playtest run --record, keep a run as a versioned replay.json
slug: playtest-replay-record
spec: playtest-replay
blockedBy: []
covers: [1, 2, 4, 8, 9]
---

## What to build

`picopilot playtest run <cart> --record <dir>` keeps the run it played as `<dir>/replay.json` (ADR-0021), with its screenshots in `<dir>/shots` unless `--shot-dir` says otherwise. The artifact format is a pure `engine/pico8` seam that writes, reads and checks it. The game-jam harness records its capture run.

## Acceptance criteria

- [x] The artifact holds the cart path + content hash, the effective input timeline, frames, shot frames, seed, tool version, exit reason and a shot manifest.
- [x] It round-trips; a damaged artifact and one of another version are refused with distinct structured codes.
- [x] The hash changes when an included file or a sprite changes, and not when a label is baked in.
- [x] An existing recording is refused before PICO-8 launches; PICO-8 absent writes no replay.
- [x] A timed-out run is recorded, and the manifest lists only the shots that run wrote.
- [x] The game-jam harness records a seeded replay per entry; the `picopilot-debug` skill documents `--record`.
- [x] Live check (manual tier, PICO-8 0.2.7): two recordings of the same seeded cart that uses `rnd()` and `#include main.lua` gave byte-identical screenshots.

## Decisions

See ADR-0021. Known limit: the harness records ITS OWN capture run. The plays the jam agent makes while building are recorded only if the agent passes `--record` itself, so US 2 is met for the capture, not for every agent play.
