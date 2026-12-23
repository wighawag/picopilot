# END OF MY ROPE

*A goat with a grudge.* Theme: **tether**.

## Theme interpretation

The obvious tether game is a grappling hook, or two characters on one rope. Here the tether is a goat's grazing rope. It starts as the thing that limits you, then turns out to be your only weapon. The goat has no attack. Everything you do to the farm, you do by deciding where the rope goes. In the last field you use the same skill to destroy the rope itself, and for the first time you can run anywhere.

## The mechanic

The rope is real geometry. It has a fixed length, bends around posts, uses up length as it winds, and unwinds when you walk back. Fourteen hand-built fields each add or combine something:

- Cabbages are eaten on contact. Reaching them is the routing puzzle.
- Posts bend the rope, so the wrong side leaves you short.
- Scarecrows fall when you circle them once with the rope.
- Milk pails sit in ponds. Goats can't swim, but a tight rope can sweep across.
- Dogs are tripped by a tight rope. The pips are the trips left. Run rings, then turn back into them.
- Bells wake sleeping dogs if a tight rope touches them, so stay slack nearby.
- Red stakes re-tie you when you bump them, moving your whole reach.
- Chained dogs have a tether too, drawn as a ring.
- Saw blades cut your rope, if you hold it tight across them.

**Win** a field by clearing everything in it (the "left" counter). **Lose** if a dog catches you or the sun sets. Retry is instant. Progress and best times are saved, and the title screen has field select.

## Controls

- Arrows: walk
- Hold O (Z) or X: bite the rope, which pulls it tight at its current length
- O: start, continue, retry
- Pause menu: retry field, skip field

The rope bar turns white when the rope is tight. It also goes tight by itself near full stretch (the red mark).

## Calls made under the clock

- Built the rope model and all the hazards first, then spent the time on fields instead of more systems.
- A random-input fuzzer found a real dead state: the goat could freeze when wound close to a scarecrow. Fixed, and the fuzzer (including orbiting posts) no longer finds one.
- A planning bot running on the real game code cleared every field. It commits to 8 frames at a time, but it can see ahead, so it shows the fields are beatable, not how hard they feel. No human has playtested the difficulty.
- The bot sometimes ran out of time on field 9 by winding itself the wrong way round the posts. It cleared it on other seeds, so I left the field as it is.
- To judge difficulty, I made the bot clumsy (30% random inputs). It died within seconds on some fields, so dogs now wait over 2 seconds before the first chase and speed up more gently. It then won 5 of 8 tries on field 4 and 1 of 8 on field 14.
- Dogs start at about half the goat's speed, get faster by field, and show a "!" before each chase.
- The finale was too short with one blade, so it now needs two, on opposite sides.
- Dogs have no pathfinding and can get stuck behind water. I kept it, since luring them there is a fair trick.
- The music and every sound effect were checked by recording and level analysis, not by ear. That caught a silent bell late on, now fixed.
