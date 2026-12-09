# RagnaMon art pack credits

Nearly everything in this pack is art from **Cobblemon** (https://gitlab.com/cable-mc/cobblemon, https://cobblemon.com),
by the Cobblemon Contributors, licensed under the **Creative Commons Attribution-NonCommercial 3.0** licence
(full text in `LICENSE`). It may be shared and adapted for non-commercial purposes only, with this credit kept.

Changes made to the original work:
- Files moved from `assets/cobblemon/` to `assets/ragnamon/`: Pokemon models from `bedrock/pokemon/models` to
  `geo/pokemon`, animations from `bedrock/pokemon/animations` to `animations/pokemon`, Poke Ball models to
  `geo/poke_balls` (their animations to `animations/poke_balls`, variant files to `variations/poke_balls`); textures, sounds and block models kept their paths under the new namespace.
- For species whose look has overlay layers (flames, glowing parts), the first frame of each layer was drawn over
  the texture into a new `<texture>_rm.png`.
- Item model files (`models/rpg/item/...`) were written for the item textures, block models were moved to
  `models/rpg/block/`, and the PC's two block models were merged into one (`rm_pc.json`, `rm_pc_on.json`).
- Animation keys GeckoLib can't read as a time (a stray `animation_length` in `sound_effects`) were removed, and effect frames given as a list were cut to their first effect.
- The Poke Ball particle textures (`textures/particle/balls/`, Cobblemon's flipbook strips) were cut into one picture
  per frame (`<name>_<frame>.png`), since 1.1.3.
- `sounds.json` was reduced to cries and Poke Ball, battle, PC, evolution, item and Healing Machine sounds.

## RagnaMon's own art

Since 1.1.0 the pack also holds art drawn for RagnaMon itself (not taken or traced from Cobblemon), under the same
CC BY-NC 3.0 terms: the egg item (`textures/item/pokemon_egg.png`), the berry plant blocks
(`textures/block/rm_berry/`, `models/rpg/block/rm_berry_*`) and their models. Since 1.1.1 also the apricorn seeds,
the key items, the Mega Stones and the Z-Crystals (`textures/item/{apricorn_seeds,key_items,mega_stones,z_crystals}/`
and their models). It is drawn by `tools/ragnamon_art.py` in the RagnaMon addon's source.

Since 1.1.2 `sounds.json` also defines Cobblemon's three battle music events (`battle.pvw.default`,
`battle.pvn.default`, `battle.pvp.default`) with no sounds, as Cobblemon does, for resource packs to fill.

Since 1.1.3 the pack also holds Cobblemon's particle effects and their pictures: the Bedrock particle effect files
(`bedrock/particles/`, every `cobblemon:` identifier, picture and sound name in them renamed to `ragnamon:`, nothing
else changed) and the particle pictures (`textures/particle/`), for the battle action effects; and `sounds.json` also
keeps the move impact, status and shiny chime sounds those effects play (`impact.*`, `status.*`, `particle.*`). It also holds Cobblemon's Poke Ball particle art (send-out flashes and sparks, capture stars and
sparks, the ancient balls' smoke and sparks), cut into frames as described above, for RagnaMon's throw, capture,
send-out and recall effects.

Pokemon and Pokemon character names are trademarks of Nintendo, Game Freak and The Pokemon Company. This pack is
an unofficial fan work, not affiliated with or endorsed by them or by the Cobblemon team.
