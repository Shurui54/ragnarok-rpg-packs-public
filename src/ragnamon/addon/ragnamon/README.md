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
- **Crafting**: Poke Balls need apricorns and medicine needs berries, as in Cobblemon. Until apricorn trees and
  berry plants are ported, apricorns drop from leaves and berries from grass now and then (`ragnamon_items` config).

Commands: `/pokestarter`, `/pokebattle <player> | accept | deny`, `/poketrade <player> <slot>`, `/pokedex`,
`/ragnamon`. Admins: `/pokegive [player] <species> [level] [shiny]`, `/pokespawn <species> [level] [shiny]`,
`/pokeheal [player]`, `/pc`.

## Settings

`ragnarok_rpg/config/ragnamon.json` (or `/rpg config ragnamon ...`): shiny rate, experience multipliers, max
level, box count, spawning (distances, attempts, per-chunk cap, bucket weights, blacklist, dimensions,
despawner), battle distances and turn timer, healing, starters. Defaults are Cobblemon's.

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
```

## What's in this version (0.1.0)

Ported: 905 species (every one Cobblemon has implemented) with models, shiny looks and cries; natures, IVs, EVs,
experience groups, friendship; Cobblemon's world spawn pool with its biome tags, buckets, light, sky, time, weather,
moon and block conditions, fishing and the despawner; every Poke Ball and Cobblemon's capture calculator
(critical captures included); party, 40-box PC, Pokedex seen and caught; singles battles against wild Pokemon,
players and NPC trainers with Showdown's move data, the Gen 9 damage formula, statuses, stat stages, weather,
screens, two-turn and recharge moves, about 120 abilities and 80 held items and berries; Cobblemon's experience calculator;
level, item, friendship, time, held-item and trade evolutions; medicine, candies, vitamins, PP items, mints,
ability capsules and patches, berries; Healing Machine and PC; Cobblemon's crafting and brewing recipes.

Not ported yet: regional and other alternate forms, the rest of the abilities and held items and some unusual
moves (they run as plain damage or status moves), double battles, Tera, Mega and Z-moves, apricorn trees and berry
plants, riding, pasture, breeding, fossils, the Pokedex screen, Cobblemon's NPCs and dialogue, flying and
swimming movement AI.

## Licences

Scripts: MPL-2.0 (`LICENSE`). Art: CC BY-NC 3.0 in the `ragnamonpack` art pack. Credits and changes: `NOTICE.md`.
