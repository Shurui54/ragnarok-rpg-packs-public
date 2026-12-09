#!/usr/bin/env python3
"""Builds data/ragnamon/dexes.json from Cobblemon's regional Pokedex definitions (data/cobblemon/dexes, MPL-2.0).

usage: python3 gen_dexes.py <cobblemon checkout> <addon dir>

Each region lists its species in Cobblemon's order; a form entry ("rowlet-hisuibias") counts as its species, since the
Pokedex screen lists species. Species RagnaMon does not have are left out.
"""
import json, os, sys
cob, addon = sys.argv[1], sys.argv[2]
src = os.path.join(cob, "common/src/main/resources/data/cobblemon/dexes")
species = json.load(open(os.path.join(addon, "data/ragnamon/species.json")))
species = species.get("species", species)
NAMES = {"national": "National", "unknown": "Unknown"}
out = {"_notice": "Cobblemon's regional Pokedex lists (data/cobblemon/dexes), Copyright (C) 2023 Cobblemon Contributors, MPL-2.0.", "dexes": []}
defs = []
for f in sorted(os.listdir(src)):
    d = json.load(open(os.path.join(src, f)))
    defs.append((d.get("sortOrder", 99), f[:-5], d))
for order, rid, d in sorted(defs):
    ids, seen = [], set()
    for e in d.get("entries", []):
        sp = e.split(":")[-1].split("-")[0]
        if sp in species and sp not in seen:
            seen.add(sp); ids.append(sp)
    if rid != "national" and not ids:
        continue
    out["dexes"].append({"id": rid, "n": NAMES.get(rid, rid.capitalize()), "ids": ids})
json.dump(out, open(os.path.join(addon, "data/ragnamon/dexes.json"), "w"), separators=(",", ":"))
print([(x["id"], len(x["ids"])) for x in out["dexes"]])
