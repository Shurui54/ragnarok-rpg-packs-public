# Changelog

## 0.3.1 (unreleased)
- NPC trainers and dialogues as in Cobblemon: NPC classes and presets (Cobblemon's standard class and RagnaMon's
  youngster, lass, bug catcher, hiker, fisherman, ace trainer and veteran), parties from a fixed list or a
  level-banded pool, Cobblemon's dialogue box with portraits, options, text input and timers, trainer battles from
  the dialogue, victory and defeat lines, rematch cooldowns and "already beaten". Admin commands `/spawnnpc`,
  `/spawnnpcat`, `/npcedit` (an editor screen for name, class, level, skin, config and party), `/npcdelete` and
  `/opendialogue`. Server addons add classes, presets and dialogues in Cobblemon's JSON shapes.
- Multi battles: team up with `/pokebattle team <player>` and battle another team with `/pokebattle <player> multi`
  (2v2, one Pokemon each), or set up a player and a trainer partner against two trainers from a server addon.
- Battle gimmicks: the Key Stone, Tera Orb, Z-Ring and Dynamax Band are craftable items (carry one, or right-click
  it once), 46 Mega Stones and 30 Z-Crystals are held items found in loot chests, and the battle screen has Z-Move
  and Dynamax buttons. Dynamax only works on the Gen 8 rules (`battle.dynamax`), since the battle simulator allows it
  in no other generation.
- The Pokedex item in Cobblemon's seven colours (Cobblemon's recipe): right-click to open the Pokedex, or aim at a
  Pokemon to scan it into your Pokedex. The Pokedex screen now switches between the National dex and Cobblemon's
  regional dexes.
- The Poke Navigator (N) opens your party or the Pokedex.
- Apricorn seeds: picking an apricorn sometimes gives its seed, which you plant to grow a sapling; apricorn leaves
  far from a log now decay (leaves you placed never do).
- Rotom changes form outside battle: right-click your sent-out Rotom holding a furnace, cauldron, packed ice,
  feather or shears; redstone turns it back.
- The new item art (key items, Mega Stones, Z-Crystals, apricorn seeds) is in ragnamonpack 1.1.1, which this version
  needs.
- Fixed: a battle that had already been decided could not be ended from a server addon until its last animations
  finished, and a trainer whose choice reached a finished battle kept retrying it every tick.
- New admin commands: `/pokeedit [player] <slot> <properties>` and `/spawnallpokemon [from] [to]`.
- New hooks for server addons: `npcInteract`, `npcBattle`, `npcBattleEnd`, `dialogueOpen`, `formChange`,
  `scan`; new API calls for NPCs, dialogues, multi battles and form changes.

## 0.3.0
- Battle move visuals: every move now shows an effect, from projectiles, beams and bolts to impacts, contact
  lunges, sound rings and auras, chosen by type and category, with about 200 common moves given their own look.
  Status conditions, stat changes, healing, fainting, sending out, recalling, catching, Mega Evolution and
  Terastallization have effects too, and weather and terrain show over the battle. Effects share a per-tick budget
  so busy areas stay smooth; `battle.moveEffects` turns them off.
- Regional and cosmetic forms: Alolan, Galarian, Hisuian and Paldean forms and the rest of Cobblemon's forms, with
  their own stats, types, abilities, moves and models where the ragnamonpack has them. They spawn where Cobblemon
  spawns them, evolve as in Cobblemon (an Alolan Vulpix with an Ice Stone becomes an Alolan Ninetales) and battle
  as their form.
- The Pokedex screen (`/pokedex`), laid out like Cobblemon's: search, the entry grid, the model on its type
  platform, form arrows, and tabs for the entry text, abilities, size, stats, drops, moves and evolutions. What it
  shows depends on whether you have seen or caught the species. Catching a Pokemon now also marks its earlier
  evolutions as seen.
- Apricorn trees: saplings grow into trees whose apricorns ripen over time and are picked with a right-click
  (sometimes with a sapling). Bone meal speeds both up. Trees also grow in new chunks of forests, jungles, taigas,
  deserts, badlands and Cobblemon's other apricorn biomes. Apricorns no longer fall from ordinary leaves (the old
  `apricornFromLeavesChance` setting is now 0 by default).
- Spectating: `/spectatebattle <player>` watches a battle nearby.
- Cobblemon's admin commands and property strings: `/pokegive pikachu level=25 shiny alolan nature=modest`,
  `/pokegiveother`, `/pokespawn`, `/pokespawnat`, `/pokeheal`, `/healpokemon`, `/levelup`, `/teach`,
  `/friendship`, `/takepokemon`, `/pokebox`, `/stopbattle`, `/clearparty`, `/held_item`, `/querylearnset`,
  `/checkspawn` (what can spawn where you stand, with each chance) and `/clearpc`.
- Hide or show the party overlay with O, as in Cobblemon.
- Large Pokemon fit their tiles in the starter, summary and other screens instead of spilling out of them.
- Pastures and breeding: the Pasture block (Cobblemon's recipe) opens your PC with a pasture panel. Pokemon from
  your PC boxes roam around it, up to 16, and two compatible ones (shared egg group, opposite genders or Ditto)
  now and then lay an egg there, which you collect from the panel. Eggs hatch as you walk with them in your
  inventory (faster with Flame Body or Magma Armor in the party). Babies follow the main series rules: the
  mother's species and form, an Everstone passes the nature, a Destiny Knot five IVs, power items, hidden
  abilities, egg moves and the mother's Poke Ball.
- Riding: right-click your own Pokemon that Cobblemon lets you ride (116 species, such as Charizard, Lapras,
  Gyarados, Rapidash) to get on. Walk and jump on land; double tap jump to fly with a flier (Space climbs, Left
  Alt dives); swimmers carry you over water and divers under it. Speeds follow Cobblemon's riding stats. Needs
  engine 0.50.1; sneak-right-click still opens the summary.
- Berry plants: plant any of the 70 berries on farmland. They grow through six stages on Cobblemon's timers,
  flower, bear fruit and are picked with a right-click; neighbouring berries can mutate into new ones (Oran beside
  Cheri can give a Lum Berry), bone meal helps, and Cobblemon's eight mulches (with their recipes) speed growth,
  raise the yield or the mutation chance. Wild berry groves grow in new chunks. Berries no longer fall from grass
  (the old `berryFromGrassChance` setting is now 0 by default); medicinal leeks still do, now and then.
- Fossils: build Cobblemon's fossil machine (a Monitor on a Fossil Analyzer with a Restoration Tank beside it),
  put in a fossil (or a pair, for the Galar fossils), fill the tank with food and plants, and after 12 minutes
  claim the revived Pokemon with a Poke Ball. Fossils turn up when brushing suspicious sand and gravel.
- Fixed on Minecraft 1.20.1: RagnaMon's block tags (berry soil, apricorn leaves, fossil machine parts and the rest)
  never loaded, because the data pack used 1.21's folder name for them.
- New hooks for server addons: `ride`, `eggCollect`, `hatch`, `berryHarvest`, `berryMutation`, `fossilRevived`.

## 0.2.1
- Pokemon in the battle screen, party overlay, summary, PC and starter screens face you again (they were turned
  away). Pokemon in the world are unchanged.
- Pokemon animations in screens play at the same speed as in the world, whatever the frame rate (they ran once per
  frame; needs engine 0.50.1).

## 0.2.0
- Battles now run on the toolkit's battle engine (a port of Showdown) with Showdown's data and Cobblemon's
  changes to it, instead of RagnaMon's own engine: every move, ability, held item, status, weather and terrain
  works as in Cobblemon.
- Double and triple battles against players (`/pokebattle <player> doubles`) and NPC trainers, with target
  selection.
- Mega Evolution and Terastallization for players who hold the key item (`defaultKeyItems` config).
- Bag items in battle use Cobblemon's rules (medicine, PP items, revives, X items, Guard Spec., Dire Hit), and a
  ball from the bag uses the turn.
- Experience and EVs after the battle as in Cobblemon (faced opponents, EXP Share, power items, Macho Brace); new
  `awardExperienceOnBattleLoss` setting.
- The battle screen follows Cobblemon's layout, with condensed tiles in doubles and triples.
- The party overlay hides while the battle screen is open, as in Cobblemon.
- Trainer battles started without an NPC entity put the trainer's Pokemon in front of the player instead of on top
  of them.
- Needs engine 0.50.0 or newer and the ragnamonpack art pack 1.0.1: 1.0.0 stopped the client while resources loaded
  (a few animation files GeckoLib can't read, and the Poke Ball animations sitting with the models).

## 0.1.0
- First release: the Cobblemon port (species, spawning, catching, party and PC, battles, evolution, items,
  Healing Machine, PC, starters, commands, the RAGNAMON API for server addons).
