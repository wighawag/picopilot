# Audio renders started at the same moment can collide on their virtual display

Spotted: 2026-12-23. Four `picopilot audio render` commands started together on a machine with no display (`display: xvfb-run`): one failed at once with `XIO: fatal IO error 0 (Success) on X server ":101"` and `xvfb-run ... kill: No such process`, `exitReason: exit`, `captured: false`. The same command, started 3 seconds after the others, worked. `xvfb-run -a` picks a free display number and then starts the server, so two starting together can probably pick the same one (not confirmed).

It probably cost the tether jam agent three readings: it rendered several SFX in parallel, three gave no analysis, and it re-ran them one by one. Possible fix: retry once when the X server dies before the harness starts, or choose the display number under a lock.
