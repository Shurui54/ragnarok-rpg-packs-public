#!/usr/bin/env python3
"""Writes data/ragnamon/berries.json and fossils.json from a Cobblemon checkout's data (MPL-2.0): the berries
(data/cobblemon/berries/*.json), the fossil recipes (fossils/*.json) and the restoration tank's natural materials
(natural_materials/*.json).

usage: python3 addons-src/ragnamon/tools/gen_world_data.py <cobblemon checkout>

Per berry: yield, growth and refresh times (minutes), the preferred-biome bonus, favourite mulches, mutations, bone
meal chance, world generation (grove size, weight, biome conditions) and a tint colour for RagnaMon's berry plant
models, taken from the average colour of the berry's item texture.
"""
import json, os, sys, glob
from PIL import Image

cob = sys.argv[1]
RES = os.path.join(cob, "common/src/main/resources")
DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "ragnamon")
OUT = os.path.join(DATA, "berries.json")

def strip(i): return i.split(":", 1)[1] if ":" in i else i
def tag(t): return "#ragnamon:" + strip(t) if t.startswith("cobblemon:") else "#" + t

def tint(name):
    p = os.path.join(RES, "assets/cobblemon/textures/item/berries", name + ".png")
    if not os.path.exists(p): return None
    im = Image.open(p).convert("RGBA")
    data = im.get_flattened_data() if hasattr(im, "get_flattened_data") else im.getdata()
    px = [c for c in data if c[3] > 200]
    # the berry's own colour: the saturated, not-too-dark pixels (no outline, leaf or highlight)
    def sat(c): mx, mn = max(c[:3]), min(c[:3]); return (mx - mn) / mx if mx else 0
    best = [c for c in px if 60 < max(c[:3]) and sat(c) > 0.25 and not (c[1] > c[0] + 20 and c[1] > c[2] + 20)] or px
    best = sorted(best, key=lambda c: -sum(c[:3]))[: max(1, len(best) // 2)]   # the lit half, not the shading
    r, g, b = (sum(c[i] for c in best) // len(best) for i in range(3))
    return "#%02X%02X%02X" % (r, g, b)

out = {}
for f in sorted(glob.glob(os.path.join(RES, "data/cobblemon/berries/*.json"))):
    n = os.path.basename(f)[:-5]
    d = json.load(open(f))
    rng = lambda k: [d[k]["min"], d[k]["max"]]
    bonus = [0, 0]
    for g in d.get("growthFactors", []):
        if g.get("variant") == "cobblemon:preferred_biome":
            bonus = [g["bonusYield"]["min"], g["bonusYield"]["max"]]
    spawn = []
    for c in d.get("spawnConditions", []):
        e = {"v": strip(c["variant"]), "g": [c.get("minGroveSize", 1), c.get("maxGroveSize", 1)]}
        if c.get("biomes"): e["b"] = [tag(b[1:]) if b.startswith("#") else b for b in c["biomes"]]
        spawn.append(e)
    out[n] = {
        "y": rng("baseYield"), "gt": rng("growthTime"), "rt": rng("refreshRate"), "by": bonus,
        "pb": [tag(t) for t in d.get("preferredBiomeTags", [])],
        "mu": [m.lower() for m in d.get("favoriteMulches", [])],
        "mx": {strip(k): strip(v) for k, v in (d.get("mutations") or {}).items()},
        "gp": len(d.get("growthPoints", [])) or 16, "bm": d.get("boneMealChance", 0.5), "w": d.get("weight", 1), "sp": spawn,
        "c": tint(n) or "#C04040", "dye": (d.get("colour") or "").lower()
    }
with open(OUT, "w") as fh:
    json.dump(out, fh, separators=(",", ":"), sort_keys=True)
print(len(out), "berries ->", os.path.normpath(OUT))

# fossils: result -> the fossil items it takes; natural materials: item or tag -> content (and a returned item)
fossils = {}
for f in sorted(glob.glob(os.path.join(RES, "data/cobblemon/fossils/*.json"))):
    d = json.load(open(f))
    fossils[strip(d["result"])] = [strip(x) for x in d["fossils"]]
materials = []
for f in sorted(glob.glob(os.path.join(RES, "data/cobblemon/natural_materials/*.json"))):
    for m in json.load(open(f)):
        e = {"n": m["content"]}
        if "item" in m: e["i"] = m["item"].replace("cobblemon:", "ragnamon:")
        if "tag" in m: e["t"] = m["tag"][1:].replace("cobblemon:", "ragnamon:")
        if m.get("returnItem"): e["r"] = m["returnItem"]
        materials.append(e)
with open(os.path.join(DATA, "fossils.json"), "w") as fh:
    json.dump({"fossils": fossils, "materials": materials}, fh, separators=(",", ":"), sort_keys=True)
print(len(fossils), "fossils,", len(materials), "natural materials")
