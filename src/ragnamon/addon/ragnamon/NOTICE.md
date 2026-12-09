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
- Since 0.3.0 also: forms (`gen_data.mjs` reads the `forms` of Cobblemon's species files and its species feature
  resolvers for their models), the Pokedex screen (the layout of Cobblemon's `PokedexGUI` and its widgets), apricorn
  trees (`ApricornBlock`, `ApricornSaplingBlock`, `ApricornTreeFeature` and the apricorn biome tags and placement)
  and the admin commands with Cobblemon's property strings (`PokemonProperties`). Display text in
  `data/ragnamon/` (species, form, move, ability and item names, item tooltips and the Pokedex entries) is from
  Cobblemon's `en_us.json` lang file. The simple battle move visuals (`client/scripts/25_rm_vfx.js`) are RagnaMon's own,
  drawn with vanilla Minecraft particle textures (since 0.3.3 they are the fallback for Cobblemon's action effects,
  below, and the Poke Ball effects use Cobblemon's).
- Since 0.3.3: the Poke Ball sequence (throwing, capturing, sending out and recalling) follows Cobblemon's
  `PokeBallItem`, `EmptyPokeBallEntity`, `PokeBallPosableState`, the ball models' animations and
  `PokemonClientDelegate` (beam timings), and the Pokedex item's use follows `PokedexItem`. The ball particle table
  `client/scripts/26_rm_ballfx.js` is converted by `tools/build_ballfx.py` from Cobblemon's Bedrock particle files
  (`bedrock/particles/balls/`, MPL-2.0); their textures, cut into frames, ship in the ragnamonpack (CC BY-NC 3.0).
- Also since 0.3.0: pastures (`PastureBlock`, `PokemonPastureBlockEntity` and their config), riding (the
  species `riding` data and Cobblemon's ride settings, mapped by `tools/gen_data.mjs` to the toolkit's rideable
  mobs), berry plants (`BerryBlock`, `BerryBlockEntity`, `MulchVariant`, `BerryGroveFeature` and the berry data,
  converted by `tools/gen_world_data.py`) and fossils (`FossilMultiblockStructure`, the fossil recipes and natural
  materials, converted by the same tool). Cobblemon has no breeding: RagnaMon's eggs follow the main series games'
  daycare rules, with Cobblemon's egg groups and egg moves.
- Since 0.3.1: NPCs and dialogues. `data/ragnamon/npcs.json` (built by `tools/gen_npcs.py`) holds
  Cobblemon's `standard` NPC class, its `battler_test` preset and its example dialogues (`data/cobblemon/npcs`,
  `npc_presets`, `dialogues`, renamed into the `ragnamon` namespace) next to RagnaMon's own trainer classes and
  trainer dialogue. The NPC classes, presets, party providers and config variables follow Cobblemon's
  `NPCClass`, `NPCPreset`, `SimpleNPCPartyProvider` and `PoolNPCPartyProvider`; the dialogue runner follows its
  `Dialogue` JSON (pages, speakers, inputs, timeouts); `scripts/61_rm_molang.js` is RagnaMon's own small MoLang
  interpreter for the expressions those files use. The dialogue box and NPC editor screens copy the layout of
  Cobblemon's `DialogueScreen` and `NPCEditorScreen` and use the ragnamonpack's dialogue and NPC textures. The
  regional Pokedex lists (`data/ragnamon/dexes.json`, built by `tools/gen_dexes.py`) are Cobblemon's
  `data/cobblemon/dexes`; the Pokedex item and its recipe follow `PokedexItem` and Cobblemon's recipes; the Poke
  Navigator copies the layout of Cobblemon's `PokeNavScreen`.
- Since 0.3.1, battle gimmicks: `data/ragnamon/gimmicks.json` (built by `tools/gen_gimmicks.js`) lists the Mega
  Stones and Z-Crystals of Showdown's item data (MIT). The key items use Cobblemon's ids (`key_stone`, `tera_orb`,
  `z_ring`, `dynamax_band`); their recipes are RagnaMon's own. `mods/cobblemongen8/` and the Dynamax formats in
  `data/battle/ragnamon/formats.json` are RagnaMon's own.
- Since 0.3.3, battle action effects: `data/ragnamon/action_effects.json` is Cobblemon's
  `data/cobblemon/action_effects` (move, status, stat change, effect damage, activation and start timelines, MPL 2.0)
  and `client/scripts/27_rm_afx_anims.js` holds Cobblemon's generic move and evolution animations
  (`bedrock/generic/animations`), both converted by `tools/gen_action_effects.py` with `cobblemon:` renamed to
  `ragnamon:`. `scripts/41_rm_actionfx.js` runs the timelines as Cobblemon's `ActionEffectTimeline` and its
  keyframes do (`ActionEffects.getEffect` lookup with `generic_move` as the fallback, the instructions that start
  them: `MoveInstruction`, `DamageInstruction`, `BoostInstruction`, `CantInstruction`, `ActivateInstruction`), the
  shiny sparkles follow `PokemonClientDelegate.playWildShinySounds` and the evolution sequence follows
  `Evolution.forceEvolve`. The particle effects themselves are Cobblemon's Bedrock particle files and pictures in the
  ragnamonpack, drawn by the toolkit's own particle runtime.
- RagnaMon's own art, drawn for it and not taken from Cobblemon or anywhere else: the Pokemon Egg, the berry plant
  models and textures, the apricorn seeds, the four key items, the Mega Stones and the Z-Crystals
  (`tools/ragnamon_art.py`, kept in `asset-packs-src/ragnamonpack/`). They ship in the ragnamonpack under the same
  licence as the rest of it.
- Cobblemon's art (models, animations, textures, sounds) is **not** in this addon. It comes from the separate
  `ragnamonpack` art pack, licensed under **Creative Commons Attribution-NonCommercial 3.0** like Cobblemon's
  art, with its own `LICENSE` and `CREDITS.md`. Don't sell it or put it behind a paywall.

## Pokemon Showdown

Cobblemon battles with Pokemon Showdown (https://github.com/smogon/pokemon-showdown, MIT License,
Copyright (c) 2011-2026 Guangcong Luo and other contributors). RagnaMon does too: its battles run on the
toolkit's battle engine, which runs Showdown's simulator, and the addon brings the battle data in
`data/battle/ragnamon/`, built by `tools/gen_battle_dex.mjs`:

- `moves.js`, `abilities.js`, `items.js`, `conditions.js`, `types.js` and `natures.js` are Showdown's own data
  files (`data/*.ts`, compiled to JavaScript) at the commit the toolkit's simulator is built from, under Showdown's
  MIT License (the notice is at the top of each file). They come from upstream Showdown rather than Cobblemon's
  fork because the fork's base data is older than the simulator and calls functions it no longer has.
- `mods/cobblemon/` is the `cobblemon` mod from Cobblemon's Showdown fork
  (https://gitlab.com/cable-mc/cobblemon-showdown, MIT License, the same copyright plus the Cobblemon
  Contributors): its conditions and rulesets (Wild Alpha).
- `items.js` also carries Cobblemon's held item scripts and `bagitems.js` Cobblemon's bag item scripts
  (`data/cobblemon/held_items`, `data/cobblemon/bag_items`, Copyright (C) 2023 Cobblemon Contributors, MPL 2.0).
  The bag item scripts call the fork's `Pokemon.updatePP`, which upstream Showdown lacks; that call was replaced
  by the equivalent move slot writes.
- `species.json` is built from Cobblemon's species files the way Cobblemon's `ShowdownSpecies` registers them
  with Showdown (MPL 2.0); `tiers.json` and `formats.json` are RagnaMon's own.

RagnaMon's own move table (`data/ragnamon/moves.json`, used for screens and the trainer AI) and type chart
(`data/ragnamon/types.json`) are converted from the copy of Showdown's data Cobblemon ships.

## Trademarks

Pokemon and Pokemon character names are trademarks of Nintendo, Game Freak and The Pokemon Company.
RagnaMon, like Cobblemon, is an unofficial fan project, not affiliated with or endorsed by them or by the
Cobblemon team.
