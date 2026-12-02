# Isaac Goal Picker

Picks one thing to chase in your next run(s) of *The Binding of Isaac: Repentance+*, based on what your save file has unlocked.

**Use it:** https://matheuscorreia.github.io/isaac-goal-picker/ — drop in `rep+persistentgamedataN.dat`. The file is read in the browser and never uploaded.

## How it picks

Every open thing in the save becomes a goal: locked achievements, missing completion marks (one per character × boss) and challenges with locked rewards. Goals are grouped into tiers, in this default order (reorderable in the page):

1. Miscellaneous achievements
2. Challenge unlocks
3. Challenge completions
4. New characters
5. Completion marks
6. Other (donation machines, dailies, online)

Each goal has prerequisites (character unlocked, area reachable, other achievements). Only goals whose prerequisites are met can be picked. If a goal is blocked, whatever blocks it inherits its priority, transitively. For example, "Beat Isaac as Cain" is a completion mark, but it gets pulled up to *Challenge unlocks* because the PAY TO PLAY challenge needs it.

Picking: a tier is chosen with weight `variety^n` (n = position among tiers that have something doable), then a goal within it, with promoted goals weighted 2×. Reroll never repeats the current goal.

Achievements are also tagged by how you get them (`LUCK` / `GRIND` in `tools/build_kb.py`). Only actionable ones (and marks/challenges) can be the main goal. Luck-based ones (need a specific item, room or boss to show up) and long grinds go to a "keep an eye out this run" side list of three, highest priority first. A settings toggle lets grinds be main goals too.

Other features:

- **Progress** on count achievements (e.g. "Defeat Isaac 5 times: 4/5"), read from the save's event counters (indices from REPENTOGON's `EventCounter` enum).
- **Same run** pairing: a character-free achievement gets a completion mark whose route passes the same boss, and a mark gets a compatible achievement.
- **Not now** (hidden until a save with new progress loads), **Never**, and **Skip all <character>**; manage them under settings.
- **What changed** since the last load, and whether the current goal got done.
- **Refresh** (Chrome/Edge): remembers the save file so it can be re-read in one click.
- **Wrong?** link on each goal opens a prefilled GitHub issue.

Aggregate achievements (Dead God, Platinum God, "all Hard marks as X", Bestiary, etc.) are never offered; they come on their own.

## Where the save is

- Steam Cloud on (default, also with REPENTOGON): `Steam\userdata\<id>\250900\remote\rep+persistentgamedata1.dat`
- Steam Cloud off: `Documents\My Games\Binding of Isaac Repentance+\rep+persistentgamedata1.dat`

### Refresh with a Steam Cloud save

Chrome won't remember files inside Program Files. `tools/windows/sync-save.bat` copies the save to `Documents\Isaac Goal Picker\` and opens the page; pick & remember that copy once, then run the script and press Refresh after each session.

## Development

```
python3 tools/build_kb.py     # vendor/*.json -> src/kb.json (achievements + prerequisite rules)
python3 tools/build_page.py   # src/* -> docs/index.html (single file, served by GitHub Pages)
```

Prerequisite rules live in `tools/build_kb.py` (`BOSSES`, `OVERRIDES`, text matching as a fallback). The engine (`src/engine.js`) is a plain ES module and runs in Node for testing.

## Credits & license

- Achievement data: [reiassezbeau/isaac-completion-tracker](https://github.com/reiassezbeau/isaac-completion-tracker) (GPL-3.0), compiled from the [Isaac wiki](https://bindingofisaacrebirth.wiki.gg/).
- Save format and completion-mark counter indices: [PeruManterola/isaac-save-viewer](https://github.com/PeruManterola/isaac-save-viewer) (GPL-3.0), format reversed by Blade.

Because it builds on GPL-3.0 data, this project is GPL-3.0 too.
