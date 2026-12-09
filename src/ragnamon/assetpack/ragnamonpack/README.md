ragnamonpack: the RagnaMon addon's art pack.

Most of it is Cobblemon's art (CC BY-NC 3.0), which is not kept in this repository: build it from a Cobblemon
checkout with addons-src/ragnamon/tools/build_pack.py <cobblemon> <species.json> <out>. This folder holds the pack's
metadata (pack.json, its "version" is the pack's) and RagnaMon's OWN art, drawn by
addons-src/ragnamon/tools/ragnamon_art.py (the egg item, berry plant blocks and their seed-stage items, apricorn seeds, key items, Mega Stones, Z-Crystals). build_pack.py
copies assets/ from here over its output and adds the credit lines. Because it is only part of the pack,
tools/publish_packs.py skips this folder ("buildFrom" in pack.json): publish the built pack instead.
