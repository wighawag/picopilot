---
name: picopilot-debug
description: Close the run-test loop for a PICO-8 cart with picopilot. Run the cart headless and read printh output, use the static verify gate honestly (well-formed is not proven-to-run), understand the structured pico8-not-found / shrinko-not-found boundaries, and export with a screenshot as the label splash. Use when a cart misbehaves, you need to confirm it boots, or you are exporting it.
---

# picopilot debug

Static checks tell you a cart is well-formed; only running it tells you it works.
picopilot gives you both a static gate and a headless run so you can drive a
closed loop. (See `picopilot-overview` for the `#include` discipline and
`picopilot-code` for the token loop.)

## Static first: `picopilot verify`

`picopilot verify` runs tokens + integrity and returns ONE structured pass/fail
envelope. It is STATIC and NEVER runs the cart, so:

- A green verify means "well-formed", NOT "it runs". The passing result points
  you at `picopilot run` to confirm the cart boots. Do not stop at green.
- `warnings` on a pass list calls that draw an EMPTY sprite or play a SILENT sfx or
  pattern. The cart runs without them, so nothing else will tell you. Fix each one.
- A fail lists WHICH check flunked (over budget, or a malformed cart), so you fix
  the named thing.
- With shrinko absent, verify is `gate-incapable` (a distinct nonzero outcome,
  NEVER green): it cannot check token bloat, so it refuses to report pass.

## Then run it: `picopilot run`

`picopilot run <cart>` launches PICO-8 headless (`pico8 -x`), streams stdout,
ENDS the run the moment the cart prints a done-sentinel, and collects one
structured result: the screenshot PNG paths, the captured `printh` stdout, and
the exit reason (`sentinel` / `timeout` / `exit`). Read the screenshots to SEE
the running game; read printh for text traces. On a backstop `timeout` it CTAs
you to `verify`/`tokens` to catch a code fault.

`run` requires PICO-8 (a licensed, paid binary with no pip/npm path). If PICO-8
is absent, `run` returns a structured `pico8-not-found` result with a remedy
(`set PICO8_PATH or install PICO-8`) and a nonzero exit, not a crash or a hang.
Use the static `verify` loop while PICO-8 is unavailable; it never needs it.

### NEVER run `pico8 --help` / `--version` / bare `pico8` (they BLOCK your tool call)

PICO-8 is a GUI app with NO headless diagnostic mode. `pico8 --help`,
`pico8 --version`, and bare `pico8` do NOT print text and exit like a normal
CLI, they LAUNCH THE INTERACTIVE APP and hang forever (verified: `timeout 5
pico8 --help` exits 124 with zero output). Running one from an agent/automation
context STALLS your own tool call indefinitely (it has already bitten this
project's agents more than once, hanging a whole build). Do NOT invoke `pico8`
to "see its flags" or check it works. The only safe, non-blocking calls are the
automation ones, ALWAYS with `</dev/null` + a `timeout` backstop:
`pico8 -x <cart>`, `pico8 -run <cart>`, `pico8 <cart> -export foo.p8.png`. And
prefer to let picopilot (`run`, `audio render`, etc.) shell out for you rather
than calling `pico8` by hand. To learn a CLI flag, read the PICO-8 manual, never
ask the binary.

### The cart must COOPERATE (the recipe `run` orchestrates)

There is no "screenshot an arbitrary running cart" hook and a cart CANNOT quit
the PICO-8 app itself (`extcmd("shutdown")` works only in EXPORTED binaries).
So the cart takes its own screenshots and signals when it is done, and `run`
does the watch + kill + collect. Add these debug lines to the cart, run, then
remove them:

```lua
-- screenshot on a frame timer (the verb is "screen", NOT "screenshot")
if t==20 then extcmd("set_filename","frame_0") extcmd("screen") end
if t==40 then extcmd("set_filename","frame_1") extcmd("screen") end
-- signal done so run kills PICO-8 promptly (it can't self-quit)
if t==45 then printh("__PICOPILOT_DONE__") end
```

Load-bearing details (each an easy wrong guess, all tested):

- The screenshot verb is **`extcmd("screen")`**. `extcmd("screenshot")` ERRORS
  ("unknown extcmd"). `extcmd("set_filename","frame_0")` before it names the next
  shot deterministically (so you can read `frame_0.png`, `frame_1.png`, ... in
  order and PERCEIVE MOTION by comparing frames).
- The done-sentinel is the default `__PICOPILOT_DONE__` on its OWN line via
  `printh`. `run` kills PICO-8 the instant it matches, so the run lasts exactly
  as long as the cart's logic needs, no blind wait. `--sentinel` changes it.
- A cart that never prints the sentinel is killed by the backstop
  (`--backstop-ms`, default 15000) and reported as `exitReason: timeout`.
- `-x` IS genuinely headless (runs with no display); the external kill is needed
  only because a cart cannot self-quit, NOT because of a window.
- Screenshots go to a run-controlled dir (`--shot-dir`, default an isolated temp
  dir), never `~/Desktop`.

To SEE the game actually being PLAYED (drive input + capture gameplay), use
`picopilot playtest`, next. (`run` boots the cart and captures what it does on
its own; `playtest` drives it.) There is also a legacy `run --input` that passes
a one-shot `-p`/`stat(6)` string, but it only works if the cart hand-decodes
`stat(6)`; for driving an arbitrary game, `playtest` is the tool, not `run
--input`.

## Actually PLAY it: `picopilot playtest`

`picopilot playtest` drives ANY normally-written cart (one that reads real
`btn`/`btnp`) with NO change to it: on a THROWAWAY copy it redefines `btn`/`btnp`
to read a harness-piped held-buttons byte (reconstructing `btnp` edges) and OWNS the frame
loop, so it advances an exact number of frames, PAUSES (freezing all state,
including logic in `_draw`) for a clean screenshot, and captures gameplay (not
the title). Your `main.p8` is never mutated. `playtest` requires PICO-8 and
returns the same structured `pico8-not-found` boundary as `run` when it is
absent. (Mechanism: ADR-0011.)

There are three ways to drive a cart; pick by how much continuity you need.

### One-shot: `picopilot playtest run <cart>`

The whole scripted input is known up front, so the cart replays it to completion
and exits, returning ONE envelope (screenshot paths + captured printh + the
steps run). Great for a scripted playtest or benchmark judging.

```
picopilot playtest run main.p8                          # generic driver (press-to-start + gentle presses)
picopilot playtest run game.p8 --input "z"              # just press O (a bare button = a press at frame 0)
picopilot playtest run game.p8 --input "3:o, 18-22:o, 20:right"  # a timeline: press/hold at specific frames
picopilot playtest run game.p8 --seed 1 --input "o"     # opt-in srand for deterministic replay
```

`--input` accepts EITHER a bare list of buttons (`"z"`, `"o right"`, pressed at
frame 0, the same "just press these" form as the session `input` verb) OR a
timeline of `frame:button` (a single press, one clean `btnp` edge) /
`from-to:button` (a hold). A button is a NAME (`o x left right up down`, aliases
`l r u d`, PICO-8 keys `z`/`x`) or a bit `0..5`. Omit `--input` for the generic
one-button/runner/flappy driver. The run lasts until just after your last input
(at least 40 frames) and takes three screenshots across it, the last one after
that input. It plays in REAL TIME (1000 frames is about 34 s at 30fps). Pass
`--frames` to go on longer. `--seed n` injects `srand(n)` at cart start
(never silent) so a random cart replays identically. Screenshots go to
`--shot-dir` (default an isolated temp dir, NEVER `~/Desktop`).

**Keep a run worth keeping: `--record <dir>`, then `playtest replay <dir>`.** The
dir gets `replay.json` (the exact input timeline in the `--input` grammar, the
frame count and the seed), `replay.p8` (a copy of the cart as it was played) and
the screenshots in `shots/`. Record the run that shows a bug, or the one that
proves the game can be won.

```
picopilot playtest run game.p8 --seed 1 --input "3:o, 40:o" --record replays/dies-at-gate
picopilot playtest replay replays/dies-at-gate                  # the same run again, on the recorded cart
picopilot playtest replay replays/dies-at-gate --cart game.p8   # the same input on the game as it is now: is it fixed?
```

`replay` reports `currentCart` (has the game changed since?) and `recorded` (the
original outcome and screenshots) to compare with. Pass `--seed` when you record
a cart that uses `rnd()`: an unseeded cart may not play the same way again, and
nor may one that reads the clock (`stat(80..95)`) or reseeds itself. A dir that
already holds a recording is refused, never overwritten.

### (A) Resumable LIVE session: `start` -> `step`/`input`/`shot` -> `stop`

When you want to PLAY across turns (look at the last frame, decide, inject input,
step, look again), keep the game ALIVE and PAUSED between your turns. `start`
launches a persistent driven PICO-8 and returns a SESSION ID; every other verb
addresses that id in a SEPARATE invocation, and the game stays alive + paused in
between. Stepping is deterministic via a stdout ACK handshake (the host waits for
the cart's ack before returning), so you always act on a settled, known frame, no
wall-clock guessing.

```
ID=$(picopilot playtest start main.p8 --format json | jq -r .id)   # launch, get the id
picopilot playtest input  $ID "right o"    # hold buttons for the next steps (names: left/right/up/down/o/x)
picopilot playtest step   $ID --frames 30  # advance EXACTLY 30 frames, then pause
picopilot playtest shot   $ID              # screenshot the current frozen frame -> a PNG path
picopilot playtest status $ID              # is it alive? how many frames in?
picopilot playtest stop   $ID              # tear it down (quit PICO-8, reap the dir)
```

Lifecycle notes (each verified/handled, not a hope):

- Each verb WRITES a fixed-size command block and WAITS for the cart's ACK, so a
  `step N` advances exactly N frames and a `shot` between steps captures the
  frozen intended frame. Between verbs the game is frozen (stable framebuffer).
- ONE session per id; MULTIPLE concurrent sessions are allowed (distinct ids get
  distinct daemons/dirs). Omit `--id` for a fresh random id; pass `--id name` for
  a stable one.
- ORPHAN reaping: a session you never `stop` self-reaps after an idle window
  (`--idle-timeout-ms`, default 10 min), so a walked-away session cannot leak a
  live PICO-8 forever. `stop` is idempotent (safe on an already-dead session).
- PICO-8 dying mid-session surfaces as a STRUCTURED error on the next verb
  (`playtest-session-process-dead`), never a hang; a command with no ACK by the
  deadline is `playtest-session-ack-timeout`. `start` with PICO-8 absent is
  `pico8-not-found`, same as `run`.
- `start --record <dir>` keeps the whole session as a recording, saved after every
  verb, so it survives a crash or an idle reap. `playtest replay <dir>` then plays
  it again in one go: the way to turn "I got stuck here" into a repeatable case.
- Screenshots + the throwaway driven cart live under a controlled temp session
  dir, never `~/Desktop` or your carts root.

### (C) Stateless REPLAY (the free fallback, no daemon)

You do NOT always need a live session. Because the one-shot is deterministic
under `--seed`, you can "resume" by RE-INVOKING `playtest run` with an
ACCUMULATING script each turn: re-run from frame 0 with the same seed plus the
new presses appended. It is cheap, reproducible, and daemon-free.

```
picopilot playtest run game.p8 --seed 1 --input "3:4"                 # turn 1
picopilot playtest run game.p8 --seed 1 --input "3:4, 40:1"          # turn 2 (replays turn 1, then the new press)
picopilot playtest run game.p8 --seed 1 --input "3:4, 40:1, 55:5"    # turn 3 ...
```

Prefer (C) for short, replay-safe games (it needs no live process). Use the live
session (A) for true continuity: long games, or games that reseed from a
NON-deterministic source (wall-clock/entropy) mid-run and so cannot be replayed
from frame 0. Both drive the SAME cart-side transform; only the host lifecycle
differs.

## Is it too easy? Run players through every level

`game-design-reference` asks for the win rate of players who do not think. Do it INSIDE the real cart, on a copy: replace `btn`/`btnp`, then call the game's own `_update` in a loop from `_init`. Nothing is drawn and no frame is waited for, so hundreds of plays take about a minute. Append this to a copy of `main.lua` (`bot.lua`, with a `bot.p8` that includes it), fill in the four marked places, and `picopilot run bot.p8 --backstop-ms 100000`:

```lua
b_held,b_prev=0,0
function btn(b) return b and b_held>>b&1>0 or not b and b_held end
function btnp(b) local e=b_held&~b_prev return b and e>>b&1>0 or not b and e end
b_clk=0                                -- the real clock stands still in here
function time() return b_clk end
if(type(t)=="function") t=time
function sfx() end music=sfx
_init0,_update0=_init,_update
function _update() end
function _draw() end
function b_player()                      -- (1) the buttons to hold this frame
 if(not b_cur or b_gone(b_cur) or b_stall>60) b_cur,b_stall,b_best=b_pick(),0,999
 if(not b_cur) return 0
 local d=abs(b_cur.x-p.x)+abs(b_cur.y-p.y)
 if d<b_best then b_best=d b_stall=0 else b_stall+=1 end
 if(b_stall>6 and b_stall%20<8) return b_side -- stuck: sidestep, picked per try
 return (b_cur.x<p.x-1 and 1 or b_cur.x>p.x+1 and 2 or 0)+(b_cur.y<p.y-1 and 4 or b_cur.y>p.y+1 and 8 or 0)
end
function b_pick()                        -- (2) your list of goals
 if(b_random) return rnd(goals)
 local n,b=nil,999
 for o in all(goals) do local d=abs(o.x-p.x)+abs(o.y-p.y) if(d<b) n,b=o,d end
 return n
end
function b_gone(o) return count(goals,o)==0 end
function _init()
 _init0()
 for lv=1,num_levels do
  for r=0,1 do
   b_random=r==1
   local won,secs=0,0
   for try=1,10 do
    load_level(lv) srand(try)          -- (3) start a level, already in play
    b_cur,b_stall,b_best,b_held,b_prev,b_side=nil,0,999,0,0,2^flr(rnd(4))
    local f=0
    while playing() and f<900 do b_prev=b_held b_held=b_player() _update0() f+=1 b_clk+=1/30 end
    if(won_level()) won+=1 secs+=f/30  -- (4) playing() and won_level(); 900 frames = give up after 30s
   end
   printh(lv..(b_random and " random " or " nearest ")..won.."/10"..(won>0 and " "..flr(secs/won).."s" or ""))
  end
 end
 printh("__PICOPILOT_DONE__")
end
```

Give the player everything the CONTROLS teach (hold the button near a thing that needs it, circle a thing that must be circled) and nothing about the PLAN; a player that does not know the controls loses everywhere and tells you nothing. In `_update60` games, replace `_update` with `_update60`, 30 with 60 and 900 with 1800.

## Ship it: `picopilot export` and the label splash

`picopilot export <cart> [dest]` writes a playable `index.html` + `index.js` bundle (requires PICO-8). PICO-8 needs a `__label__` (the loading splash) to export well; a labelless cart gives a blank splash or no bundle at all. Give it one from the game itself, with no image tool. The simplest way captures a frame for you:

```sh
picopilot export main.p8 out --label-frame 0    # run the cart with no input, use frame 0 (the title screen)
```

`--label-frame <n>` runs any cart headlessly through the playtest harness with NO input and bakes frame `n` in (0-based: 0 is the first drawn frame); the cart does not need to screenshot itself. Use 0 for the title screen, or a later frame if the title fades in or animates. Check the result: the output's `labelSource` is `frame`, and a cart that never reaches frame `n` fails as `label-frame-not-captured`. To look at a frame BEFORE baking it, a session reproduces it exactly: `playtest start main.p8`, `playtest step <id> --frames <n+1>`, `playtest shot <id>` (not `playtest run`, which presses buttons). With no input it cannot get past the title, so for a GAMEPLAY splash, drive the cart and pass the screenshot you want:

```sh
picopilot playtest run main.p8 --input "..."     # or: picopilot run main.p8 --shot-dir shots
picopilot export main.p8 out --label shots/<name>.png   # <name>: a path listed under `screenshots`
```

Pass the screenshot unchanged. `run` and `playtest` write PICO-8's pixel-exact upscale (384x384 at the default 3x `screenshot_scale`), and `--label` accepts any square multiple of 128 (128x128, 256x256, 384x384, ...) and samples it back down to 128x128. Any 128x128 PNG works too, including palette-indexed and greyscale ones. Do NOT resize or convert it with ImageMagick first: that is never needed, and a resize that is not an exact multiple is rejected (`label-wrong-size`). An existing `__label__` in the cart always wins; `--label` only fills a missing one. `--label` and `--label-frame` never write into your cart (they export a labeled copy), so pass one on every export; passing both is an error. `picopilot serve` (play the build in a browser) takes the same two flags for the same reason, e.g. `picopilot serve main.p8 --label-frame 0`.

## The two structured boundaries

Both dependency boundaries are soft and well-signposted, so read the result, do
not guess:

- `shrinko-not-found` (remedy `uv pip install shrinko`): gates the token/lint
  commands and therefore `verify`.
- `pico8-not-found` (remedy `set PICO8_PATH or install PICO-8`): gates `run`,
  `playtest`, `audio render`, and binary/PNG exports.

Each is a structured `{ ok: false, reason, remedy }` envelope with a nonzero
exit, telling you exactly which capability is gated and how to enable it.
