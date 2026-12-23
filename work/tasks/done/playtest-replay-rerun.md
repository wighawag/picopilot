---
title: playtest replay, drive a recorded run again
slug: playtest-replay-rerun
spec: playtest-replay
blockedBy: [playtest-replay-record]
covers: [3, 5, 6, 7]
---

## What to build

`picopilot playtest replay <artifact>` takes a `replay.json` (or the dir holding one), drives the recorded cart with the recorded input, frames, shot frames and seed through the same path as `playtest run`, and returns the same envelope. A cart that changed since the recording is reported, never silently replayed.

## Acceptance criteria

- [x] A replay sends the cart exactly the command blocks the recorded run did (asserted with the stub adapter).
- [x] The recorded copy of the cart is played; `--cart <path>` plays another. A missing cart is `cart-not-found`.
- [x] The envelope says whether the original cart changed since. A recorded copy whose hash differs is refused before launch with `playtest-replay-cart-changed`; an explicit `--cart` that differs is played and reported (`cartMatches: false`).
- [x] An invalid or other-version artifact surfaces the reader's structured code; PICO-8 absent is `pico8-not-found` with a nonzero exit.
- [x] The envelope is the `playtest run` one, plus the recorded exit reason and screenshots, so a different outcome shows without opening the artifact.
- [x] Screenshots go to an isolated temp dir by default, never over the recorded ones; `~/Desktop`, the cart and the artifact are asserted untouched.
- [x] Tests cover the above without PICO-8; a live record-then-replay with identical screenshots is checked by hand.
- [x] The `picopilot-debug` skill documents it, including when a replay may diverge.

## Blocked by

- `playtest-replay-record`: the artifact, its reader and `cartContentHash`.

## Prompt

> Goal: add `picopilot playtest replay <artifact>`, which drives a recorded playtest run again. FIRST check this task against the code: it may have drifted.
>
> Read ADR-0021 (the artifact and its promise), ADR-0011 (the drive-transform) and `CONTEXT.md`. In `packages/picopilot/src`, the artifact is `engine/pico8/replay.ts` (`parseReplay`, `cartContentHash`), and the one-shot run is `runOneShot` in `commands/playtest.ts`. Split the part of `runOneShot` that builds the harness, launches and shapes the envelope into a function both commands call; do not write a second drive path. Tests go in `commands/playtest.test.ts` with its stub adapter.
>
> PICO-8 footgun: never run `pico8 --help` or a bare `pico8` (they hang); only `-x`, with a timeout.
>
> Done = the acceptance criteria hold and the repo gate (`pnpm format:check && pnpm build && pnpm test`) is green. Add a changeset. Record any choice this task leaves open in a `## Decisions` block.

## Decisions

Changed from the task as first written: a recording now carries the played cart, so a changed game is reported instead of refused, and `--allow-changed` is not needed (`--cart` states that choice). The why is in ADR-0021.
