#!/usr/bin/env python3
"""Generates RagnaMon's battle action effects from a Cobblemon checkout (Cobblemon's own data, MPL-2.0).

usage: gen_action_effects.py <cobblemon checkout> <built ragnamonpack dir> [addon dir]

Writes, in the addon:
  data/ragnamon/action_effects.json   every timeline from data/cobblemon/action_effects/ (moves, statuses, stat
                                      changes, effect damage, activations, starts), keyed by its file name as in
                                      Cobblemon, with "cobblemon:" renamed to "ragnamon:" (the art pack's namespace);
  client/scripts/27_rm_afx_anims.js   Cobblemon's generic move and evolution animations (bedrock/generic/animations:
                                      the whole model moved, turned and scaled), for client/scripts/26_rm_actionfx.js;
and adds to every species model in data/ragnamon/species.json (the pack's animation and geo files are read for these):
  status   the "status" animation, when the species has one;
  mv       the extra named battle animations of the species' poser ({"volttackle": "animation.pikachu.volttackle"});
  root     the top-level bones of the geo model (what Cobblemon's generic animations move as "root_part").
gen_data.mjs makes the same three fields when it regenerates species.json.
"""
import json, os, re, sys

cob, pack = sys.argv[1:3]
addon = sys.argv[3] if len(sys.argv) > 3 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
RES = os.path.join(cob, "common/src/main/resources")
AE = os.path.join(RES, "data/cobblemon/action_effects")
ASSETS = os.path.join(RES, "assets/cobblemon")
PACK = os.path.join(pack, "assets/ragnamon")


def rename(o):
    return json.loads(json.dumps(o).replace("cobblemon:", "ragnamon:"))


def clean(tl):
    """Keyframes that are not objects (an unfinished file lists bare names) are left out, as Cobblemon's reader fails on them."""
    out = []
    for k in tl:
        if not isinstance(k, dict):
            continue
        k = dict(k)
        for f in ("keyframes", "ifTrue", "ifFalse"):
            if isinstance(k.get(f), list):
                k[f] = clean(k[f])
        out.append(k)
    return out


# ---- timelines ----
effects = {}
for folder in ("moves", "statuses", "misc", "damages", "activates", "starts"):
    d = os.path.join(AE, folder)
    for f in sorted(os.listdir(d)):
        if not f.endswith(".json"):
            continue
        name = f[:-5]
        if name in ("furfrou_trim", "oldscratch"):
            continue  # a cosmetic for one species, and an unfinished file Cobblemon never loads successfully
        try:
            doc = json.load(open(os.path.join(d, f), encoding="utf-8"))
        except ValueError as e:
            print("skip", f, e)
            continue
        tl = clean(doc.get("timeline") or [])
        if not tl:
            continue
        entry = {"timeline": rename(tl)}
        if doc.get("condition"):
            entry["condition"] = doc["condition"]
        effects[name] = entry
json.dump(effects, open(os.path.join(addon, "data/ragnamon/action_effects.json"), "w"), separators=(",", ":"), sort_keys=True)

# ---- generic animations (whole-model moves) ----
def keys(ch):
    if ch is None:
        return None
    if isinstance(ch, (int, float)):
        return [[0, [ch, ch, ch]]]
    if isinstance(ch, list):
        return [[0, ch]]
    out = []
    for t, v in ch.items():
        try:
            tt = float(t)
        except ValueError:
            continue
        if isinstance(v, dict):
            v = v.get("post") or v.get("pre") or v.get("vector")
        if isinstance(v, (int, float)):
            v = [v, v, v]
        if isinstance(v, list) and len(v) == 3 and all(isinstance(x, (int, float)) for x in v):
            out.append([round(tt, 4), v])
    out.sort(key=lambda a: a[0])
    return out or None


anims = {}
gdir = os.path.join(ASSETS, "bedrock/generic/animations")
for d, _, fs in os.walk(gdir):
    for f in fs:
        if not f.endswith(".json"):
            continue
        doc = json.load(open(os.path.join(d, f), encoding="utf-8"))
        for aname, a in (doc.get("animations") or {}).items():
            bone = (a.get("bones") or {}).get("root_part")
            o = {"len": a.get("animation_length", 0)}
            if bone:
                for ch, k in (("position", "p"), ("rotation", "r"), ("scale", "s")):
                    v = keys(bone.get(ch))
                    if v and not (k == "s" and all(x[1] == [1, 1, 1] for x in v)):
                        o[k] = v
            if a.get("particle_effects"):
                o["fx"] = rename([[float(t), v] for t, v in a["particle_effects"].items() if isinstance(v, dict)])
            if a.get("sound_effects"):
                o["snd"] = rename([[float(t), v] for t, v in a["sound_effects"].items() if isinstance(v, dict)])
            anims[aname.replace("animation.", "", 1)] = o
with open(os.path.join(addon, "client/scripts/27_rm_afx_anims.js"), "w") as fh:
    fh.write("// Copyright (C) 2023 Cobblemon Contributors\n// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)\n"
             "// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not\n"
             "// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.\n"
             "// Generated by tools/gen_action_effects.py from Cobblemon's bedrock/generic/animations: the whole model moved (p, model\n"
             "// pixels), turned (r, degrees) and scaled (s) over time (seconds), for client/scripts/26_rm_actionfx.js. Do not edit.\n")
    fh.write("RMC.AFX_ANIMS = " + json.dumps(anims, separators=(",", ":"), sort_keys=True) + ";\n")

# ---- species models: status clip, extra poser animations, root bones ----
posers = {}
for d, _, fs in os.walk(os.path.join(ASSETS, "bedrock/pokemon/posers")):
    for f in fs:
        if f.endswith(".json"):
            try:
                posers[f[:-5]] = json.load(open(os.path.join(d, f), encoding="utf-8"))
            except ValueError:
                pass
REF = re.compile(r"q\.bedrock(?:_primary|_stateful)?\(\s*'([^']+)'\s*,\s*'([^']+)'")
BASIC = {"cry", "recoil", "faint", "physical", "special", "status"}
clip_cache, root_cache = {}, {}


def clips(anim_rel):
    if anim_rel not in clip_cache:
        try:
            clip_cache[anim_rel] = set((json.load(open(os.path.join(PACK, "animations/pokemon", anim_rel), encoding="utf-8")).get("animations") or {}).keys())
        except (OSError, ValueError):
            clip_cache[anim_rel] = set()
    return clip_cache[anim_rel]


def roots(geo_rel):
    if geo_rel not in root_cache:
        out = []
        try:
            doc = json.load(open(os.path.join(PACK, "geo/pokemon", geo_rel), encoding="utf-8"))
            for g in doc.get("minecraft:geometry") or []:
                for b in g.get("bones") or []:
                    if not b.get("parent") and b.get("name"):
                        out.append(b["name"])
                break
        except (OSError, ValueError):
            pass
        root_cache[geo_rel] = out
    return root_cache[geo_rel]


stats = {"status": 0, "mv": 0, "root": 0}


def patch(m):
    group = None
    for k in ("cry", "attack", "special", "hurt", "faint", "battle", "idle"):
        if isinstance(m.get(k), str) and m[k].startswith("animation."):
            group = m[k].split(".")[1]
            break
    have = clips(m["anim"]) if m.get("anim") else set()
    if group and "animation." + group + ".status" in have:
        m["status"] = "animation." + group + ".status"
        stats["status"] += 1
    poser = posers.get(group) if group else None
    mv = {}
    for name, expr in ((poser or {}).get("animations") or {}).items():
        r = REF.search(expr or "")
        if name in BASIC or not r:
            continue
        cid = "animation." + r.group(1) + "." + r.group(2)
        if cid in have:
            mv[name] = cid
    if mv:
        m["mv"] = mv
        stats["mv"] += 1
    rb = roots(m["geo"]) if m.get("geo") else []
    if rb:
        m["root"] = rb
        stats["root"] += 1


def walk(o):
    if isinstance(o, dict):
        if isinstance(o.get("geo"), str) and o.get("tex"):
            patch(o)
        for v in o.values():
            walk(v)
    elif isinstance(o, list):
        for v in o:
            walk(v)


sp_path = os.path.join(addon, "data/ragnamon/species.json")
species = json.load(open(sp_path, encoding="utf-8"))
walk(species)
with open(sp_path, "w", encoding="utf-8") as fh:
    json.dump(species, fh, separators=(",", ":"), ensure_ascii=False)  # as gen_data.mjs writes it (JSON.stringify)
print(json.dumps({"effects": len(effects), "generic animations": len(anims), **stats}))
