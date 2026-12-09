# RagnaMon parity checklist

How close RagnaMon is to Cobblemon, feature by feature. Status: **done** (behaves like Cobblemon), **partial**
(works, with the differences in Notes), **todo** (not ported yet). The work goes in this order: battles, battle move visuals, forms,
apricorn trees and berry plants, the Pokedex, pasture / breeding / eggs / fossils / riding, flying and swimming
movement, NPCs and dialogue, config / keybinds / commands.

## Battles

| Feature | Cobblemon | Status | Notes |
|---|---|---|---|
| Battle engine | Showdown (Cobblemon's fork) runs every battle | done | The toolkit's battle engine (a Showdown port) with the `ragnamon` battle dex: Showdown's data at a pinned commit plus Cobblemon's data mod where they differ (`data/battle/ragnamon`, `NOTICE.md`). The 0.1.0 hand-written engine is gone. |
| Singles | Yes | done | Wild, PvP and NPC. |
| Doubles | Yes | done | PvP (`/pokebattle <player> doubles`) and NPC (`RAGNAMON.battleNpc(..., { format: "doubles" })`). Wild battles are singles, as in Cobblemon. |
| Triples | Yes | done | Same as doubles. |
| Multi battles (2v2 players) | Yes | done | Showdown's multi game type: `/pokebattle team <player>` to team up, `/pokebattle <player> multi` to challenge another team; server addons can pair a player with a trainer partner against two trainers (`RAGNAMON.battleMulti`). Each player sees the field as a doubles battle and chooses for their own Pokemon; targets cover both teams. |
| Wild battles | Send out at a wild Pokemon | done | |
| PvP challenges | Challenge, accept, decline | done | `/pokebattle`, or R aimed at a player. |
| NPC trainer battles | Yes | done | Cobblemon's NPC entities with classes, presets, party providers (simple and pool), battle configuration (skill, auto heal, rechallenge, cooldown) and config variables, started from the trainer dialogue or the API (see NPCs). |
| Moves, abilities, items, statuses, weather, terrain | Showdown's | done | Everything Showdown implements, held items included. |
| Targeting in doubles and triples | Target select tiles | done | Adjacency as in Showdown. |
| Switching, forced switches | Yes | done | |
| Flee | Wild only, not when trapped | done | |
| Catching from the bag | Ball from the bag uses the turn; shake animation | done | Capture roll by Cobblemon's calculator, then the engine's capture. |
| Thrown balls at a battling Pokemon | Yes | done | |
| Bag items in battle | Medicine, PP items, revives, X items, Guard Spec., Dire Hit | done | Cobblemon's bag item scripts (MPL-2.0). Not in PvP, as in Cobblemon. |
| Mega Evolution, Terastallization, Z-Moves, Dynamax | Need the key item | done | The Key Stone, Tera Orb, Z-Ring and Dynamax Band (Cobblemon's ids) are craftable items: carried, used once (registered) or given by `defaultKeyItems`. 46 Mega Stones and 30 Z-Crystals (every one Showdown has for a species RagnaMon has) are held items found in loot chests. The battle screen shows the Mega, Tera, Z-Move and Dynamax buttons, with Z-Move and Max Move names. Dynamax runs only on Showdown's Gen 8 rules (the simulator refuses it in any other generation), so it needs `battle.dynamax` or `{dynamax: true}` on an NPC battle; those battles have no Terastallization. The key item recipes are RagnaMon's own (Cobblemon has none). |
| EXP after battle | Cobblemon's calculator, faced opponents, EXP Share | done | Awarded at the end, only when the foe team is wiped unless `awardExperienceOnBattleLoss`. |
| EVs after battle | Gen 8 yield, power items, Macho Brace | done | |
| Consumed held items | Kept or lost by battle kind | done | |
| Friendship loss on faint | -1 | done | |
| Wild heal after battle | A wild Pokemon still standing heals | done | |
| Battle UI layout | Tiles, menu, fight grid, switch, bag, log | done | Rebuilt with ragnamonpack's battle textures (condensed tiles in doubles and triples). |
| Turn timer (PvP) | Configurable | done | `battle.turnSeconds`. |
| Spectating | `/spectatebattle` | done | `/spectatebattle <player>` (within `battle.maxSpectateDistance`, 64 blocks). Spectators see the battle screen with HP in percent and nothing to choose; it closes when the battle ends. |
| Battle move visuals | Per-move particle effects (Bedrock particles) | partial | Every move has a visual: projectiles, beams, bolts, streams, impacts, contact lunges, sound rings, auras and so on, picked by type and category with about 200 common moves tuned by hand; status, stat, heal, faint, send-out, recall, capture, Mega and Tera effects; weather and terrain overlays over the battle. Drawn with the engine's client particles (sprite keyframes, additive blending) and vanilla particle textures, not Cobblemon's own particle art, under a per-tick sprite budget shared by the battles in view. `battle.moveEffects` turns them off. |
| Battle music | Per battle kind | todo | Not ported: Cobblemon's battle tracks are not licensed for redistribution, so this waits for own-made or freely licensed music. |

## Pokemon data

| Feature | Cobblemon | Status | Notes |
|---|---|---|---|
| Species | 905 implemented | done | |
| Regional and other forms | Alolan, Galarian, Hisuian, Paldean, battle forms, cosmetic forms | partial | 307 forms from Cobblemon's species data (stats, types, abilities, learnsets, size, evolutions), 196 with their own model from the ragnamonpack. Forms spawn from Cobblemon's spawn pool, evolve into forms (Alolan Vulpix + Ice Stone = Alolan Ninetales), show in the summary and Pokedex, and battle as their Showdown species. Battle-only forms (Mega and the like) come from Showdown in battle and have no models. Changing form outside battle: Rotom by right-clicking it with an appliance stand-in (furnace, cauldron, packed ice, feather, shears; redstone for the base form), and server addons add more with `RAGNAMON.formChange`. Not ported: other form changers (Furfrou trims, seasonal Deerling, the legendaries' items, whose species RagnaMon does not have). |
| Natures, IVs, EVs, friendship, experience groups | Yes | done | |
| Evolution | Level, item, friendship, time, held item, trade | done | Into and out of forms too. |

## World

| Feature | Cobblemon | Status | Notes |
|---|---|---|---|
| Wild spawning | Spawn pool, biome tags, buckets, conditions | done | |
| Apricorn trees | Plant, grow, harvest | partial | Cobblemon's tree shape, four ripening stages, right-click picking, bone meal, and world generation in Cobblemon's apricorn biomes at its rarity, with the ragnamonpack's models. Picking (and the sapling block) drops apricorn seeds (RagnaMon's own art, since the pack has none) that plant the sapling on dirt, grass or farmland; leaves with no log within six blocks decay unless a player placed them. Differences: only log, planks and leaves of the wood set. |
| Berry plants | Plant, mutate, harvest | done | All 70 berries: planted on farmland (berry soil), Cobblemon's six stages and timers (growth or refresh time x 1.4 spread over the stages, caught up by game time on random ticks), bone meal by `boneMealChance`, yield (base, preferred-biome bonus, favourite mulch standing in for it, Rich Mulch), mutation (12.5% with a matching neighbour, x4 with Surprise Mulch), harvest back to mature, Cobblemon's eight mulches with their recipes, and wild groves in new chunks (1 in 25, by weight among the berries that may grow in the biome, stage 3-5). The look is RagnaMon's own art (one plant model per stage with the flowers and fruit tinted in the berry's colour), not Cobblemon's per-berry shapes; mulch isn't drawn on the soil. |
| Healing Machine, PC | Yes | done | |
| Pasture | Pasture block | partial | Cobblemon's block and recipe, its limits (16 per pasture, 4 per chunk, 32 blocks wander), Pokemon from the PC roaming as owned entities that stay near it and come back if lost, recalled when they leave the box. Cobblemon shows its pasture widget in the PC's party panel; RagnaMon draws its own pasture panel beside its PC (whose layout is its own, see Screens). |
| Breeding and eggs | Not in Cobblemon (only its egg events) | done | Beyond Cobblemon: two compatible Pokemon in one pasture lay eggs by the main series daycare rules (egg groups, Ditto, 70/50/20% chances, the mother's species and form, incense babies, Everstone, Destiny Knot, power items, hidden abilities, egg moves, Poke Ball inheritance); eggs hatch by walking (egg cycles x 257 blocks, Flame Body and Magma Armor halve it). |
| Fossils | Restoration machine | partial | Cobblemon's 15 fossils and recipes, Monitor, Fossil Analyzer and Restoration Tank (models from the ragnamonpack), the three-block structure, inserting and taking back fossils, natural materials (Cobblemon's list and values) to 128, 12 minutes with the monitor's progress screens, five minutes' protection for the trainer, claiming with a Poke Ball (level 1, shiny 1 in 100), the revived Pokemon let out wild when the machine is broken. Fossils come from brushing vanilla suspicious sand and gravel (Cobblemon's own fossil structures are not ported); the tank's fill and the fossil inside are not drawn; no alpha roll. |
| Riding | Rideable species | partial | The 116 species Cobblemon gives seats, mounted by right-clicking your own Pokemon (others ride along as passengers). Cobblemon's land, air and liquid behaviours and stats map to the engine's rideable mobs: walking and jumping, flying after a double tap of jump (Space climbs, Left Alt dives), swimming at the surface or diving. The controllers (horse, bird, jet, hover, glider, boat, dolphin, submarine) set the speed and range but don't each handle differently, and there is no stamina. |
| Flying and swimming movement | Behaviours per species | partial | While ridden: flying and swimming as above. Wild and sent-out Pokemon still walk (and swim where the engine's mobs do); Cobblemon's per-species flying and swimming AI is not ported. |
| NPCs and dialogue | NPC entities, dialogue scripts | partial | NPC entities from Cobblemon-shaped classes and presets (Cobblemon's `standard` class and `battler_test` preset plus RagnaMon's trainer classes), names, skins (the vanilla player skins), aspects, levels and config variables; Cobblemon's dialogue JSON (pages, speakers with names and faces, option / text / auto-continue inputs, timeouts, escape actions, initialization actions) on a MoLang subset (`q.player`, `q.npc`, `q.dialogue`, `v.` variables, ternaries, `??`); the dialogue screen and NPC editor in Cobblemon's layouts; `/spawnnpc`, `/spawnnpcat`, `/npcedit`, `/npcdelete`, `/opendialogue`. Not ported: the full MoLang runtime and Cobblemon's other MoLang functions, NPC AI behaviours (wandering, looking around), custom NPC models (skins only), NPC interaction scripts beyond dialogue and battle. |

## Screens

| Feature | Cobblemon | Status | Notes |
|---|---|---|---|
| Party and summary | Yes | partial | Own layout. Models are fitted to their tiles from their bind-pose bounds, so large Pokemon stay inside. |
| PC | 40 boxes (configurable) | partial | Own layout; no wallpapers. |
| Starter screen | Yes | done | |
| Pokedex screen | Yes | partial | `/pokedex`, the Pokedex item or the Poke Navigator open Cobblemon's layout with the ragnamonpack's Pokedex textures: seen and caught counts, Cobblemon's regional dexes (click the region name), search by name, number or type, the entry grid with models, the info panel (model on its type platform, form arrows, shiny toggle once caught, cry button) and the entry, abilities, size, stats, drops, moves and evolution tabs, shown by knowledge (unknown, seen, caught). The Pokedex item in Cobblemon's seven colours with its recipe; aiming it at a Pokemon scans it into the Pokedex. Not ported: the scanner's camera view, gender toggles and animation buttons. |

## Config, keybinds, commands

| Feature | Cobblemon | Status | Notes |
|---|---|---|---|
| Config defaults | Cobblemon's values | partial | Defaults match; key names are RagnaMon's own, not Cobblemon's. |
| Keybinds | Throw party Pokemon (R), up/down shift party, summary (M), hide party (O), Poke Navigator | done | R, Up, Down, M and O match; N opens the Poke Navigator (Cobblemon's PokeNav layout: Pokemon, Pokedex, Exit). |
| `/pokegive`, `/pokespawn`, `/pokeheal`, `/pc`, `/pokedex` | Yes | done | Cobblemon's property strings: species, `level=`, `shiny`, `gender=`, `nature=`, `ability=`, `form=` or a bare aspect (`alolan`), `friendship=`, `held_item=`, `nickname=`, `moves=`, `ivs=`, `evs=`. |
| `/pokegiveother`, `/pokespawnat`, `/healpokemon`, `/levelup`, `/teach`, `/stopbattle`, `/spectatebattle`, `/pokebox`, `/takepokemon`, `/friendship` and the rest | Yes | partial | Ported, with Cobblemon's names and aliases: `/pokegiveother`, `/givepokemon(other)`, `/pokespawnat`, `/spawnpokemon(at)`, `/healpokemon`, `/levelup`, `/teach` (checks the learnset), `/friendship`, `/takepokemon`, `/pokebox`, `/stopbattle`, `/spectatebattle`, `/clearparty`, `/held_item`, `/querylearnset` (says how: level, TM, tutor or egg), `/checkspawn [bucket]` (what can spawn where you stand, with each one's chance), `/clearpc`, `/pokeedit` (property strings on a party Pokemon), `/spawnallpokemon [from] [to]`, and the NPC commands (`/spawnnpc`, `/spawnnpcat`, `/npcedit`, `/npcdelete`, `/opendialogue`). Not ported: `/bedrockparticle` and Cobblemon's debug commands. |
| `/pokebattle`, `/poketrade`, `/pokestarter` | Not Cobblemon's | n/a | RagnaMon's own (Cobblemon starts these from the world or its interaction wheel). |
