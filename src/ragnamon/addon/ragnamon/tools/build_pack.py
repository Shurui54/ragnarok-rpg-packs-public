#!/usr/bin/env python3
"""Builds the RagnaMon art pack (ragnamonpack) from a Cobblemon checkout.

usage: build_pack.py <cobblemon checkout> <species.json from gen_data.mjs> <output pack dir>

Everything is Cobblemon's art (CC BY-NC 3.0, see LICENSE and CREDITS.md in the pack). Changes made, as the licence asks:
  - files moved from assets/cobblemon/ to assets/ragnamon/ (bedrock/pokemon/models -> geo/pokemon,
    bedrock/pokemon/animations -> animations/pokemon) so GeckoLib finds them;
  - for species whose base look has overlay layers (flames, glowing parts), the layers' first frame is drawn over the
    texture into <texture>_rm.png;
  - item model JSON files written for the item textures (models/rpg/item/...);
  - Poke Ball animations and variant files kept out of geo/ (animations/poke_balls, variations/poke_balls);
  - animation keys GeckoLib can't read as a time (a stray "animation_length" in sound_effects) removed, and effect frames given as a list cut to their first effect;
  - Poke Ball particle flipbooks (textures/particle/balls) cut into one picture per frame (build_ballfx.py);
  - sounds.json reduced to cries, Poke Ball, battle, move, impact, status and shiny sounds, renamed into the ragnamon
    namespace, plus Cobblemon's three battle music events (battle.pvw/pvn/pvp.default), left empty as in Cobblemon;
  - the move, status and shiny particle effects (bedrock/particles) and their pictures (textures/particle) copied with
    every "cobblemon:" identifier, sound and picture name renamed to "ragnamon:".
"""
import json, os, shutil, sys
from PIL import Image

cob, species_path, out = sys.argv[1:4]
RES = os.path.join(cob, "common/src/main/resources/assets/cobblemon")
A = os.path.join(out, "assets/ragnamon")
if os.path.isdir(os.path.join(out, "assets")):
    shutil.rmtree(os.path.join(out, "assets"))
os.makedirs(A)

def copytree(src, dst, ext=None):
    n = 0
    for d, _, fs in os.walk(src):
        for f in fs:
            if ext and not f.endswith(ext):
                continue
            s = os.path.join(d, f)
            t = os.path.join(dst, os.path.relpath(s, src))
            os.makedirs(os.path.dirname(t), exist_ok=True)
            shutil.copyfile(s, t)
            n += 1
    return n

species = json.load(open(species_path))
counts = {}
counts["geo"] = copytree(os.path.join(RES, "bedrock/pokemon/models"), os.path.join(A, "geo/pokemon"), ".geo.json")
counts["animations"] = copytree(os.path.join(RES, "bedrock/pokemon/animations"), os.path.join(A, "animations/pokemon"), ".json")

def fix_animation(path):
    """GeckoLib reads every key of sound_effects, particle_effects and timeline as a time, and a stray key (some
    Cobblemon files put "animation_length" inside sound_effects) throws while resources load, crashing the client."""
    with open(path) as f:
        doc = json.load(f)
    changed = False
    for anim in (doc.get("animations") or {}).values():
        for sec in ("sound_effects", "particle_effects", "timeline"):
            frames = anim.get(sec)
            if not isinstance(frames, dict):
                continue
            for k in list(frames):
                v = frames[k]
                try:
                    float(k)
                except ValueError:
                    del frames[k]
                    changed = True
                    continue
                # GeckoLib wants one object per effect frame (Bedrock also allows a list); a timeline frame may be a list
                if sec == "timeline":
                    if not isinstance(v, (str, list)):
                        del frames[k]
                        changed = True
                elif isinstance(v, list):
                    objs = [x for x in v if isinstance(x, dict)]
                    if objs:
                        frames[k] = objs[0]
                    else:
                        del frames[k]
                    changed = True
                elif not isinstance(v, dict):
                    del frames[k]
                    changed = True
                if sec == "sound_effects" and k in frames and not isinstance(frames[k].get("effect"), str):
                    del frames[k]
                    changed = True
    if changed:
        with open(path, "w") as f:
            json.dump(doc, f, indent=2)
    return changed

# GeckoLib reads every JSON under geo/ as a model, so only the models go there
counts["poke ball geo"] = copytree(os.path.join(RES, "bedrock/poke_balls/models"), os.path.join(A, "geo/poke_balls/models"), ".json")
counts["poke ball animations"] = copytree(os.path.join(RES, "bedrock/poke_balls/animations"), os.path.join(A, "animations/poke_balls"), ".json")
counts["poke ball variations"] = copytree(os.path.join(RES, "bedrock/poke_balls/variations"), os.path.join(A, "variations/poke_balls"), ".json")
counts["animations fixed"] = sum(fix_animation(os.path.join(d, f)) for d, _, fs in os.walk(os.path.join(A, "animations")) for f in fs)
counts["pokemon textures"] = copytree(os.path.join(RES, "textures/pokemon"), os.path.join(A, "textures/pokemon"), ".png")
counts["item textures"] = copytree(os.path.join(RES, "textures/item"), os.path.join(A, "textures/item"), ".png")
counts["gui textures"] = copytree(os.path.join(RES, "textures/gui"), os.path.join(A, "textures/gui"), ".png")
counts["block textures"] = copytree(os.path.join(RES, "textures/block"), os.path.join(A, "textures/block"), ".png")
copytree(os.path.join(RES, "textures/block"), os.path.join(A, "textures/block"), ".mcmeta")
# animated item textures keep their .mcmeta
copytree(os.path.join(RES, "textures/item"), os.path.join(A, "textures/item"), ".mcmeta")

# ---- overlay layers baked onto the base texture ----
baked = 0
for sid, s in species.items():
    m = s["m"]
    for key, lkey in (("tex", "layers"), ("shiny", "shinyLayers")):
        if not m.get(key) or not m.get(lkey):
            continue
        base_p = os.path.join(A, "textures/pokemon", m[key])
        if not os.path.isfile(base_p):
            continue
        im = Image.open(base_p).convert("RGBA")
        for lay in m[lkey]:
            lp = os.path.join(A, "textures/pokemon", lay)
            if not os.path.isfile(lp):
                continue
            li = Image.open(lp).convert("RGBA")
            if li.size != im.size:
                li = li.resize(im.size, Image.NEAREST)
            im = Image.alpha_composite(im, li)
        im.save(base_p[:-4] + "_rm.png")
        baked += 1
counts["baked layers"] = baked

# ---- item models: models/rpg/item/<subpath>.json for every item texture ----
items = 0
tex_root = os.path.join(A, "textures/item")
for d, _, fs in os.walk(tex_root):
    for f in fs:
        if not f.endswith(".png"):
            continue
        rel = os.path.relpath(os.path.join(d, f), tex_root)[:-4].replace(os.sep, "/")
        mp = os.path.join(A, "models/rpg/item", rel + ".json")
        os.makedirs(os.path.dirname(mp), exist_ok=True)
        json.dump({"parent": "minecraft:item/generated", "textures": {"layer0": "ragnamon:item/" + rel}}, open(mp, "w"))
        items += 1
counts["item models"] = items

# ---- block models (healing machine, PC...) as script block models: models/rpg/block/<name>.json ----
def remap_model(d):
    t = json.dumps(d)
    t = t.replace('"cobblemon:block/', '"ragnamon:rpg/block/') if '"parent": "cobblemon:block/' in t else t
    return json.loads(t.replace("cobblemon:block/", "ragnamon:block/").replace("ragnamon:block/functional", "ragnamon:block/functional"))
def fix_refs(d):
    if isinstance(d.get("parent"), str) and d["parent"].startswith("cobblemon:block/"):
        d["parent"] = "ragnamon:rpg/block/" + d["parent"].split("/", 1)[1]
    if isinstance(d.get("textures"), dict):
        for k, v in d["textures"].items():
            if isinstance(v, str) and v.startswith("cobblemon:"):
                d["textures"][k] = "ragnamon:" + v.split(":", 1)[1]
    return d
bm = 0
mdir = os.path.join(RES, "models/block")
for f in os.listdir(mdir):
    if f.endswith(".json"):
        d = fix_refs(json.load(open(os.path.join(mdir, f))))
        t = os.path.join(A, "models/rpg/block", f)
        os.makedirs(os.path.dirname(t), exist_ok=True)
        json.dump(d, open(t, "w"))
        bm += 1
counts["block models"] = bm
# the PC is two blocks (bottom + top): one model 2 blocks tall for a single script block
def shifted(elements, dy):
    out = []
    for e in elements:
        e = json.loads(json.dumps(e))
        e["from"][1] += dy; e["to"][1] += dy
        if "rotation" in e and "origin" in e["rotation"]:
            e["rotation"]["origin"][1] += dy
        out.append(e)
    return out
for top in ("pc_top", "pc_top_on"):
    b = fix_refs(json.load(open(os.path.join(mdir, "pc_bottom.json"))))
    t = fix_refs(json.load(open(os.path.join(mdir, top + ".json"))))
    merged = {"textures": dict(b.get("textures", {}))}
    merged["textures"].update(t.get("textures", {}))
    if "texture_size" in b:
        merged["texture_size"] = b["texture_size"]
    merged["elements"] = b.get("elements", []) + shifted(t.get("elements", []), 16)
    if "display" in b:
        merged["display"] = b["display"]
    json.dump(merged, open(os.path.join(A, "models/rpg/block", "rm_pc" + ("_on" if top.endswith("_on") else "") + ".json"), "w"))

# ---- particle effects (Bedrock format, drawn by the engine's RPG.particles.effect) and their pictures ----
def copy_renamed(src, dst):
    n = 0
    for d, _, fs in os.walk(src):
        for f in fs:
            if not f.endswith(".json"):
                continue
            s = os.path.join(d, f)
            t = os.path.join(dst, os.path.relpath(s, src))
            os.makedirs(os.path.dirname(t), exist_ok=True)
            with open(s, encoding="utf-8") as fh:
                text = fh.read()
            with open(t, "w", encoding="utf-8") as fh:
                fh.write(text.replace("cobblemon:", "ragnamon:"))
            n += 1
    return n
counts["particle effects"] = copy_renamed(os.path.join(RES, "bedrock/particles"), os.path.join(A, "bedrock/particles"))
counts["particle textures"] = copytree(os.path.join(RES, "textures/particle"), os.path.join(A, "textures/particle"), ".png")
copytree(os.path.join(RES, "textures/particle"), os.path.join(A, "textures/particle"), ".mcmeta")

# ---- sounds: cries, Poke Balls, battle, PC, moves, impacts, statuses, shiny chimes ----
src_sounds = json.load(open(os.path.join(RES, "sounds.json")))
keep_prefix = ("poke_ball.", "battle.", "pc.", "evolution.", "pokedex.", "gui.", "item.", "move.", "pokemon.", "block.healing_machine", "block.pc",
               "impact.", "status.", "particle.")
sounds = {}
files = set()
for k, v in src_sounds.items():
    if not k.startswith(keep_prefix):
        continue
    if k.startswith("pokemon.") and not k.endswith(".cry"):
        continue
    entries = []
    for e in v.get("sounds", []):
        if isinstance(e, str):
            e = {"name": e}
        e = dict(e)
        name = e["name"].split(":", 1)[-1]
        if e.get("type") == "event":
            continue
        e["name"] = "ragnamon:" + name
        files.add(name)
        entries.append(e)
    if entries:
        o = {"sounds": entries}
        if "subtitle" in v:
            o["subtitle"] = v["subtitle"]
        sounds[k] = o
copied = 0
for name in files:
    s = os.path.join(RES, "sounds", name + ".ogg")
    if os.path.isfile(s):
        t = os.path.join(A, "sounds", name + ".ogg")
        os.makedirs(os.path.dirname(t), exist_ok=True)
        shutil.copyfile(s, t)
        copied += 1
# Cobblemon's battle music events, empty as in Cobblemon (it ships no tracks): defined so a resource pack can fill
# them (a pack's sounds.json adds its entries to these) and the client knows them before any pack does
for k in ("battle.pvw.default", "battle.pvn.default", "battle.pvp.default"):
    sounds.setdefault(k, {"sounds": []})
json.dump(sounds, open(os.path.join(A, "sounds.json"), "w"), indent=1)
counts["sound events"] = len(sounds)
counts["sound files"] = copied

# ---- Poke Ball particle effects (build_ballfx.py): Cobblemon's flipbooks cut into frames under textures/particle/balls,
# their settings written for the addon's client effects (client/scripts/26_rm_ballfx.js) ----
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_ballfx
counts["ball effects"], counts["ball effect frames"] = build_ballfx.build(cob, out, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

# ---- RagnaMon's own art (asset-packs-src/ragnamonpack, drawn by ragnamon_art.py) over the top, and the pack's metadata ----
OWN = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "asset-packs-src", "ragnamonpack")
counts["own art"] = copytree(os.path.join(OWN, "assets"), os.path.join(out, "assets")) if os.path.isdir(os.path.join(OWN, "assets")) else 0
if os.path.isfile(os.path.join(OWN, "pack.json")):
    meta = json.load(open(os.path.join(OWN, "pack.json")))
    meta.pop("buildFrom", None)
    json.dump(meta, open(os.path.join(out, "pack.json"), "w"), indent=2)
if os.path.isfile(os.path.join(OWN, "CREDITS.md")):
    shutil.copyfile(os.path.join(OWN, "CREDITS.md"), os.path.join(out, "CREDITS.md"))

# ---- licence and credits travel with the pack ----
shutil.copyfile(os.path.join(RES, "bedrock/pokemon/models/license"), os.path.join(out, "LICENSE"))
total = 0
for d, _, fs in os.walk(os.path.join(out, "assets")):
    total += sum(os.path.getsize(os.path.join(d, f)) for f in fs)
print(json.dumps(counts), "total", total // 1048576, "MB")
