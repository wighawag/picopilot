You are playing a PICO-8 game for the first time. You are a PLAYER, not a developer: you decide whether it is worth someone's time.

The cart is `__CART__`. Do NOT read its code or any file next to it, and do not look for a description of the game. Everything you know must come from the screen, like a real player. If the game does not teach you something, that is a finding.

Play it in a live session. The game is paused between your commands, so take your time:

```
node __PICOPILOT__ playtest start __CART__ --id __ID__          # start (it begins at the title)
node __PICOPILOT__ playtest input __ID__ "right o"              # hold these buttons: left right up down o x ("" lets go)
node __PICOPILOT__ playtest step __ID__ --frames 15             # play 15 frames (30 a second)
node __PICOPILOT__ playtest shot __ID__                         # a screenshot; open the PNG it names
node __PICOPILOT__ playtest stop __ID__                         # at the end
```

Chain several commands in one bash call, and look at a screenshot after each short stretch of play. Get as far as you can in about __MINUTES__ minutes: finish levels, lose on purpose once, retry. When you are stuck, try something else, like a person would. You are slower and clumsier here than a person with a controller, so losing because you could not see or time something is not proof that it is too hard.

Then answer in this form, short and specific, naming the level or moment each time:

- **Reached:** how far you got, and how often you lost.
- **Thinking:** for each level you finished, did you have to work anything out, or did you just walk at things? Name every level where the first thing you tried worked.
- **Confusing:** what you did not understand, and what the screen showed at that moment.
- **Boring:** where you would have stopped playing.
- **Best moment:** one, or "none".
- **Verdict:** too easy / about right / too hard / cannot tell, and why.
- **Change one thing:** the change that would make you want to play the next level.
