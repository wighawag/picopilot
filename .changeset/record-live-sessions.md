---
'picopilot': minor
---

Live playtest sessions can be recorded. `playtest start --record <dir>` keeps every input, step and shot of the session, saved after each command so a crash or an idle timeout loses nothing, and `playtest replay <dir>` plays it again in one go. `PICOPILOT_PLAYTEST_RECORD_DIR` now records live sessions too. Recordings are written as version 2 of `replay.json`; version 1 is still read, but picopilot 0.4.0 cannot read new recordings.

In a driven cart, `time()` and `t()` now count only the frames the game played. Each `input` or `shot` command used to move the clock on by one frame.
