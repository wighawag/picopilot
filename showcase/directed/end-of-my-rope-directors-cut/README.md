# End of My Rope: Director's Cut

A harder version of the 50-minute jam entry in `showcase/tether/50min/end-of-my-rope`, made after a human found that one too easy. It is in the "Games" section of the website (`website/static/games/directed/end-of-my-rope-directors-cut`). A human has not played this final version through yet.

## What changed

- 16 fields, most of them new. The puzzle fields give you about 4 to 8 pixels more rope than the shortest that works.
- **Pumpkins** shorten your rope by 10 when eaten, so the order matters. The shorter rope reels the goat in: without that, a goat already at full stretch could keep the old reach, and three fields could only be won through that quirk. **Roses** end the field if a tight rope crosses them. **Grey stakes** snap when you leave them, so each is used once.
- Dogs are about 40% faster and get up sooner.
- Each field has a gold time. The sun waits for your first step on fields without dogs. Hold X to start over (only O bites the rope now).

## Tools

`tools/` holds a port of the game rules to JavaScript, used to design the fields. Change a rule in `main.lua` and `sim.mjs` must follow.

- `solve.mjs` finds a near-fastest solution, `judge.mjs` measures how hard it is to work out (how many orders win, does "nearest thing first" win), `gen.mjs` searches random layouts.
- `bot.mjs` plays the dog fields with human-like reactions and a share of fumbled inputs.
- `fuzz.mjs` looks for positions the goat cannot leave.
- `check.mjs` plays the solutions in the real cart through `picopilot playtest run` (needs PICO-8 and a built picopilot). Run it after any change to a field.
