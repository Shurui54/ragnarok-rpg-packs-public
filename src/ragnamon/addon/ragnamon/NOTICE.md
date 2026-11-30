# RagnaMon notices

RagnaMon is an addon for the Ragnarok Modding Toolkit. It is a port of **Cobblemon**
(https://gitlab.com/cable-mc/cobblemon, https://cobblemon.com), rewritten as toolkit scripts.

## Cobblemon

- Cobblemon is Copyright (C) 2023 Cobblemon Contributors and its source code is licensed under the
  **Mozilla Public License 2.0**. RagnaMon's scripts are a modified version of that work (a "Larger Work" in the
  MPL's terms where they sit next to the toolkit) and are likewise licensed under the MPL 2.0 (see `LICENSE`).
  The scripts in `scripts/` and `client/scripts/` are their complete source code.
- What changed: Cobblemon's Kotlin systems were reimplemented as JavaScript for the toolkit's script engine
  (Forge, NeoForge and Fabric 1.20.1). Species, spawn, item, recipe and tag data in `data/ragnamon/` and
  `datapack/` were converted from Cobblemon's data files by `tools/gen_data.mjs` (renamed into the `ragnamon`
  namespace, recipes and tags adapted to 1.20.1). The capture, experience and spawn bucket rules follow
  Cobblemon's `CobblemonCaptureCalculator`, `StandardExperienceCalculator`, `PokeBalls.kt`,
  `CatchRateModifiers.kt` and `best-spawner-config.json`; default settings follow `CobblemonConfig.kt`.
- Cobblemon's art (models, animations, textures, sounds) is **not** in this addon. It comes from the separate
  `ragnamonpack` art pack, licensed under **Creative Commons Attribution-NonCommercial 3.0** like Cobblemon's
  art, with its own `LICENSE` and `CREDITS.md`. Don't sell it or put it behind a paywall.

## Pokemon Showdown

Cobblemon battles with Pokemon Showdown (https://github.com/smogon/pokemon-showdown, MIT License,
Copyright (c) 2011-2026 Guangcong Luo and other contributors). RagnaMon's move data (`data/ragnamon/moves.json`)
and type chart (`data/ragnamon/types.json`) are converted from the copy of Showdown's data Cobblemon ships, and
`scripts/40_rm_battle.js` reimplements the parts of Showdown's Gen 9 battle rules singles battles use (Showdown
itself can't run in the toolkit's script engine).

## Trademarks

Pokemon and Pokemon character names are trademarks of Nintendo, Game Freak and The Pokemon Company.
RagnaMon, like Cobblemon, is an unofficial fan project, not affiliated with or endorsed by them or by the
Cobblemon team.
