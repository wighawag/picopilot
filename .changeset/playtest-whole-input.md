---
'picopilot': patch
---

`playtest run` plays the whole `--input`. It used to stop at frame 40 unless `--frames` was given, silently dropping every later input. Without `--frames` it now runs until just after the last input (still 40 frames for short scripts), and a `--frames` that cuts the input short is reported as a `warning`. The three screenshots are spread over the run instead of always being at frames 12, 22 and 34, and the default backstop grows with the run, so long runs are no longer killed after 20 seconds.
