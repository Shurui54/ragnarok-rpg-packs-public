# RagnaMon

Pokemon for the Ragnarok Modding Toolkit, ported from Cobblemon. Wild Pokemon roam the world with Cobblemon's own
models and animations, you catch them with Poke Balls, build a party, battle wild Pokemon, other players and NPC
trainers, and evolve them. The settings start out the same as Cobblemon's.

Turn it on for a world in the Addon Manager. The art (the `ragnamonpack` art pack, about 47 MB) downloads the first
time a world with RagnaMon starts.

## Playing

- **Starter**: the first time you join you pick a starter from any of the nine regions (`/pokestarter` if you
  closed the screen).
- **R**: send out or recall your selected Pokemon. Aim at a wild Pokemon to start a battle with it, aim at a player
  to challenge them.
- **Up / Down arrows**: pick the party slot R uses. **M**: the party screen (summary, stats, moves, held items,
  nickname, release, evolution).
- **Catching**: throw a Poke Ball at a wild Pokemon. It works outside a battle at half the catch rate, like
  Cobblemon, or from the Bag in a battle. All of Cobblemon's balls work, with their own catch bonuses.
- **Items**: right-click medicine, candies, mints, evolution stones and berries to use them on a party Pokemon.
  Give items to hold from the party screen (hold the item in your hand and press Give item).
- **Evolution**: when a Pokemon can evolve after levelling up, its slot shows EVO and the party screen has an
  Evolve button. Stones evolve on use; trade evolutions happen when traded (`/poketrade`).
- **Healing Machine and PC**: crafted with Cobblemon's recipes. Right-click the Healing Machine to heal your
  party and the PC to open your 40 boxes. Party Pokemon also recover slowly out of battle.
- **Crafting**: Poke Balls need apricorns and medicine needs berries, as in Cobblemon: pick apricorns from apricorn
  trees and grow berries on farmland (use a berry on the top of farmland to plant it; mulch and bone meal help).
- **Pasture and eggs**: right-click a Pasture block to open your PC with the pasture panel, hold a boxed Pokemon
  and press Pasture to let it roam. Two compatible Pokemon lay eggs now and then; collect them from the panel and
  walk to hatch them.
- **Riding**: right-click your own rideable Pokemon (Charizard, Lapras, Rapidash...) to get on; double tap jump to
  fly with a flier. Sneak-right-click opens its summary instead.
- **NPC trainers**: admins place trainers with `/spawnnpc <class> [level]` (youngster, lass, hiker, ace_trainer,
  veteran...). Talk to one to open its dialogue and battle; it remembers who beat it. `/npcedit` (looking at one)
  edits its name, class, level, skin, config and party; `/npcdelete` removes it.
- **Multi battles**: team up with `/pokebattle team <player>`, then challenge another team with
  `/pokebattle <player> multi` (2v2, one Pokemon each).
- **Battle gimmicks**: craft a Key Stone, Tera Orb, Z-Ring or Dynamax Band and carry it (or right-click it once).
  Mega Stones and Z-Crystals turn up in loot chests; give one to a Pokemon to hold. The Mega, Tera, Z-Move and
  Dynamax buttons show beside the moves when they can be used. Dynamax only works on the Gen 8 rules
  (`battle.dynamax` in the settings), because the battle simulator allows it nowhere else.
- **Poke Navigator (N)** and the **Pokedex** item: open your party and the Pokedex; right-click a Pokedex while
  aiming at a Pokemon to scan it. The Pokedex screen switches between the National and regional dexes.
- **Form changes**: right-click your own sent-out Rotom holding a furnace, cauldron, packed ice, feather or shears
  (redstone turns it back).
- **Fossils**: a Monitor on a Fossil Analyzer with a Restoration Tank beside it revives fossils (found by brushing
  suspicious sand and gravel): put the fossil in, fill the tank with food or plants, wait 12 minutes and use a
  Poke Ball on the machine.

Commands: `/pokestarter`, `/pokebattle <player> [singles|doubles|triples|multi] | accept | deny | team <player>|accept|leave`,
`/poketrade <player> <slot>`, `/pokedex`, `/ragnamon`. Admins: `/pokegive [player] <species> [level=] [shiny]`,
`/pokespawn <species> ...`, `/pokeedit [player] <slot> <properties>`, `/spawnallpokemon [from] [to]`,
`/pokeheal [player]`, `/pc`, `/spawnnpc <class> [level]`, `/spawnnpcat <x> <y> <z> <class> [level]`, `/npcedit`,
`/npcdelete`, `/opendialogue <dialogue> [player]`.

## Settings

`ragnarok_rpg/config/ragnamon.json` (or `/rpg config ragnamon ...`): shiny rate, experience multipliers, max
level, box count, spawning (distances, attempts, per-chunk cap, bucket weights, blacklist, dimensions,
despawner), battle distances, turn timer, key items and experience on a loss, healing, starters. Defaults are Cobblemon's.

## For server addons

Make your own addon that lists `"requires": ["ragnamon"]` in its addon.json and loads after it, then use the
`RAGNAMON` object (see `scripts/90_rm_api.js`):

```js
RAGNAMON.on("capture", (player, mon, ball) => { player.addMoney(10); });
RAGNAMON.on("spawn", (mon, dim, x, y, z, player) => { if (mon.sp === "mewtwo") return false; });
RAGNAMON.on("experience", (player, mon, xp) => xp * 2);
RAGNAMON.give(player, RAGNAMON.create("pikachu", 25, { shiny: true }));
RAGNAMON.battleNpc(player, { npc: entity, name: "Gym Leader", team: [RAGNAMON.create("onix", 14)],
    onEnd: (battle, winner) => { if (winner === "player") player.addMoney(500); } });
RAGNAMON.starters([{ name: "Ragnarok", species: ["charmander", "riolu", "gible"] }]);
// NPC classes, presets and dialogues in Cobblemon's JSON shapes (data/ragnamon/npcs.json has the built-in ones)
RAGNAMON.npcClass("myaddon:gym_leader", { names: ["Brock"], presets: ["ragnamon:trainer"], skill: 5,
    party: { type: "simple", pokemon: ["onix level=14", "geodude level=12"] } });
RAGNAMON.spawnNpc("myaddon:gym_leader", "minecraft:overworld", 10, 64, 10, 14);
RAGNAMON.battleMulti([{ player: p }, { name: "Rival", team: [...] }, { name: "Partner", team: [...] }, { name: "Rival 2", team: [...] }]);
```

NPC dialogues use Cobblemon's dialogue JSON (pages, speakers, option, text and auto-continue inputs, timeouts)
with a MoLang subset for the expressions (`q.player`, `q.npc`, `q.dialogue`, `v.` variables, `?:`, `??`, `&&`).

## Battle music

Like Cobblemon, RagnaMon ships no battle music, only three empty sound events: `ragnamon:battle.pvw.default`
(against a wild Pokemon), `ragnamon:battle.pvn.default` (against an NPC trainer) and `ragnamon:battle.pvp.default`
(against players). When a battle starts, each player in it hears the matching event on the Music channel, looping,
and the game's own music stays quiet until the battle ends, they flee or they leave. With the events empty that
means a quiet battle.

To add music, make a resource pack (the server's resource pack, or one each player adds) with your `.ogg` files and
`assets/ragnamon/sounds.json`:

```json
{
  "battle.pvw.default": { "sounds": [{ "name": "ragnamon:music/wild_battle", "stream": true }] },
  "battle.pvn.default": { "sounds": [{ "name": "ragnamon:music/trainer_battle", "stream": true }] },
  "battle.pvp.default": { "sounds": [{ "name": "ragnamon:music/pvp_battle", "stream": true }] },
  "battle.pvn.gym_leader": { "sounds": [{ "name": "ragnamon:music/gym_leader", "stream": true }] }
}
```

with the files at `assets/ragnamon/sounds/music/wild_battle.ogg` and so on (mono or stereo Ogg Vorbis). Only use
music you made or may share. Other choices, in `ragnarok_rpg/config/ragnamon.json` (`battle.music`):
`enabled`, `volume`, and `wild`, `npc` and `pvp` to play other events. An NPC class can name its own with
`"battleTheme": "ragnamon:battle.pvn.gym_leader"` (Cobblemon's field), a server addon passes `battleTheme` to
`RAGNAMON.battleNpc`, `RAGNAMON.setBattleTheme(player, id)` sets what a player's opponents hear in PvP, and a wild
Pokemon entity with the var `rm.battleTheme` plays that event instead.

## What's in this version (0.3.3)

Ported: 905 species (every one Cobblemon has implemented) with models, shiny looks and cries; natures, IVs, EVs,
experience groups, friendship; Cobblemon's world spawn pool with its biome tags, buckets, light, sky, time, weather,
moon and block conditions, fishing and the despawner; every Poke Ball with its 3D model and Cobblemon's capture calculator
(critical captures included), capture sequence, send-out and recall with Cobblemon's ball particles; party, 40-box PC, Pokedex seen and caught; battles on the toolkit's Showdown battle
engine with Cobblemon's battle data: singles, doubles and triples against wild Pokemon (singles), players and NPC
trainers, multi battles (2v2, teams of players or with trainer partners), every move, ability and held item Showdown
has, switching, fleeing, catching and bag items with Cobblemon's rules, Mega Evolution, Terastallization, Z-Moves and
Dynamax (Gen 8 rules) with craftable key items, Mega Stones and Z-Crystals; Cobblemon's NPC classes, presets, party
providers and dialogues with NPC trainers, the NPC editor and NPC commands; Cobblemon's experience and EV rules after
battle; battle move visuals for every move, with status, stat, weather and terrain effects; spectating battles;
regional and cosmetic forms (307, 196 with their own model) that spawn, evolve and battle as their form; level,
item, friendship, time, held-item and trade evolutions; medicine, candies, vitamins, PP items, mints, ability
capsules and patches, berries; apricorn trees (they grow from saplings and in apricorn biomes); berry plants with
mutations, mulch and wild groves; the pasture, breeding and eggs; riding (land, air and water) for Cobblemon's
rideable species; fossils and the fossil machine; the Pokedex screen with regional dexes, the Pokedex item and
scanner, the Poke Navigator; Healing Machine and PC; Cobblemon's crafting and brewing recipes; apricorn seeds and
leaf decay; Rotom's form changes outside battle; Cobblemon's admin commands with its property strings
(`/pokegive pikachu level=25 shiny`, `/pokeedit`, `/spawnallpokemon`).

Not ported yet: flying and swimming movement for wild Pokemon, battle music tracks (the slots are there, see
"Battle music"), Cobblemon's fossil structures, most
other out-of-battle form changes. `PARITY.md` has the full list.

## Licences

Scripts: MPL-2.0 (`LICENSE`). Art: CC BY-NC 3.0 in the `ragnamonpack` art pack. Credits and changes: `NOTICE.md`.
