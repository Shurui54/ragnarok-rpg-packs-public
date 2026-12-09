#!/usr/bin/env python3
"""Poke Ball effects for the RagnaMon art pack and addon, from a Cobblemon checkout.

usage: build_ballfx.py <cobblemon checkout> <pack dir> [<addon dir>]

Cobblemon draws its Poke Ball particles (send-out flash and sparks, capture stars, the ancient balls' smoke and
sparks) with Bedrock "snowstorm" particle files. Toolkit engines with the Bedrock particle runtime (0.50.2,
"bedrockParticles") play those files from the art pack (build_pack.py copies them) by their identifier, written here
for each effect. For older engines this tool turns each file into what RagnaMon's fallback needs
(client/scripts/25_rm_vfx.js draws it with RPG.particles.sprite):
  - each flipbook texture (one strip of frames) is cut into one picture per frame under
    <pack>/assets/ragnamon/textures/particle/balls/<path>_<frame>.png (the particle atlas wants single pictures);
  - the emitter and particle settings (count or rate, shape, offset, direction, speed, acceleration, drag, size,
    lifetime, frame rate, spin, tint) are written to <addon>/client/scripts/26_rm_ballfx.js as RMC.BALLFX, with
    Molang expressions turned into small expression trees the client evaluates (numbers, math.random,
    math.random_integer, cos, sin, + - * /, and the variables these files use).
Cobblemon's art is CC BY-NC 3.0 (credited in the pack's CREDITS.md); its particle settings come from files under
the MPL-2.0. build_pack.py calls this at the end of a full build.
"""
import json, os, re, sys
from PIL import Image

def parse(expr):
    """A Molang expression as a tree: a number, ["r", lo, hi], ["ri", lo, hi], ["v", name], [op, a, b], ["neg", a],
    ["cos", a] / ["sin", a] (degrees, as Molang)."""
    if isinstance(expr, (int, float)):
        return float(expr)
    s = str(expr).strip().rstrip(";")
    toks = re.findall(r"\d+\.?\d*|\.\d+|[A-Za-z_][A-Za-z_0-9.]*|[-+*/(),]", s)
    pos = [0]

    def peek():
        return toks[pos[0]] if pos[0] < len(toks) else None

    def take():
        t = toks[pos[0]]; pos[0] += 1; return t

    def atom():
        t = take()
        if t == "(":
            v = add(); take(); return v
        if t == "-":
            return ["neg", atom()]
        if re.match(r"^[\d.]", t):
            return float(t)
        name = t.lower()
        if peek() == "(":
            take()
            args = []
            if peek() != ")":
                args.append(add())
                while peek() == ",":
                    take(); args.append(add())
            take()
            if name == "math.random": return ["r", args[0], args[1]]
            if name == "math.random_integer": return ["ri", args[0], args[1]]
            if name == "math.cos": return ["cos", args[0]]
            if name == "math.sin": return ["sin", args[0]]
            raise ValueError("unsupported function " + name + " in " + s)
        return ["v", name.replace("variable.", "").replace("v.", "")]

    def mul():
        v = atom()
        while peek() in ("*", "/"):
            op = take(); v = [op, v, atom()]
        return v

    def add():
        v = mul()
        while peek() in ("+", "-"):
            op = take(); v = [op, v, mul()]
        return v

    tree = add()
    if pos[0] != len(toks):
        raise ValueError("could not read " + s)
    return tree

def vec(v):
    return [parse(x) for x in v] if isinstance(v, list) else v

def effect(path, res, frames_out, out_tex_root):
    d = json.load(open(path))["particle_effect"]
    c = d["components"]
    tex = d["description"]["basic_render_parameters"]["texture"]          # textures/particles/balls/x/y
    rel = tex.split("textures/particles/", 1)[1] if "textures/particles/" in tex else tex.split("textures/particle/", 1)[1]
    bb = c.get("minecraft:particle_appearance_billboard", {})
    uv = bb.get("uv", {})
    fb = uv.get("flipbook")
    src = os.path.join(res, "textures/particle", rel + ".png")
    n = 1
    if os.path.isfile(src):
        im = Image.open(src).convert("RGBA")
        if fb:
            tw, th = uv.get("texture_width", im.width), uv.get("texture_height", im.height)
            sx, sy = im.width / tw, im.height / th
            fw, fh = fb["size_UV"]; stx, sty = fb["step_UV"]; bx, by = fb.get("base_UV", [0, 0])
            n = int(fb.get("max_frame", 1))
            for i in range(n):
                x0, y0 = (bx + stx * i) * sx, (by + sty * i) * sy
                box = (int(round(x0)), int(round(y0)), int(round(x0 + fw * sx)), int(round(y0 + fh * sy)))
                if box[2] > im.width or box[3] > im.height:
                    n = i; break
                o = os.path.join(out_tex_root, rel + "_%d.png" % i)
                os.makedirs(os.path.dirname(o), exist_ok=True)
                im.crop(box).save(o)
                frames_out.append(o)
        else:
            o = os.path.join(out_tex_root, rel + "_0.png")
            os.makedirs(os.path.dirname(o), exist_ok=True)
            im.save(o)
            frames_out.append(o)
    spec = {"id": d["description"]["identifier"].replace("cobblemon:", "ragnamon:"), "tex": "ragnamon:balls/" + rel, "frames": n, "fps": (fb or {}).get("frames_per_second", 0),
            "size": vec(bb.get("size", [0.1, 0.1]))}
    life = c.get("minecraft:particle_lifetime_expression", {}).get("max_lifetime", 1)
    spec["life"] = parse(life)
    if "minecraft:emitter_rate_instant" in c:
        spec["count"] = parse(c["minecraft:emitter_rate_instant"].get("num_particles", 1))
    if "minecraft:emitter_rate_steady" in c:
        r = c["minecraft:emitter_rate_steady"]
        spec["rate"] = parse(r.get("spawn_rate", 1)); spec["max"] = parse(r.get("max_particles", 50))
    once = c.get("minecraft:emitter_lifetime_once")
    loop = c.get("minecraft:emitter_lifetime_looping")
    spec["active"] = parse((once or loop or {}).get("active_time", 1))
    shape = c.get("minecraft:emitter_shape_sphere")
    if shape is not None:
        spec["shape"] = "sphere"
    else:
        shape = c.get("minecraft:emitter_shape_point", {})
        spec["shape"] = "point"
    spec["offset"] = vec(shape.get("offset", [0, 0, 0]))
    spec["radius"] = parse(shape.get("radius", 0))
    spec["surface"] = bool(shape.get("surface_only", False))
    dirn = shape.get("direction", "outwards")
    spec["dir"] = vec(dirn) if isinstance(dirn, list) else dirn
    spec["speed"] = parse(c.get("minecraft:particle_initial_speed", 0))
    mo = c.get("minecraft:particle_motion_dynamic", {})
    spec["acc"] = vec(mo.get("linear_acceleration", [0, 0, 0]))
    spec["drag"] = parse(mo.get("linear_drag_coefficient", 0))
    sp = c.get("minecraft:particle_initial_spin")
    if sp:
        spec["spin"] = parse(sp.get("rotation", 0)); spec["spinRate"] = parse(sp.get("rotation_rate", 0))
    init = c.get("minecraft:emitter_initialization", {})
    vars_ = {}
    for key in ("creation_expression", "per_update_expression"):
        for part in str(init.get(key, "")).split(";"):
            if "=" in part:
                k, v = part.split("=", 1)
                vars_[k.strip().replace("variable.", "").replace("v.", "")] = parse(v)
    if vars_:
        spec["vars"] = vars_
    tint = c.get("minecraft:particle_appearance_tinting", {}).get("color")
    if isinstance(tint, dict) and "gradient" in tint:
        g = tint["gradient"]
        spec["tint"] = [[float(k), v] for k, v in sorted(g.items(), key=lambda kv: float(kv[0]))]
    return spec

def build(cob, pack, addon=None):
    res = os.path.join(cob, "common/src/main/resources/assets/cobblemon")
    pdir = os.path.join(res, "bedrock/particles")
    out_tex = os.path.join(pack, "assets/ragnamon/textures/particle/balls")
    frames = []
    table = {}
    for d, _, fs in os.walk(os.path.join(pdir, "balls")):
        for f in sorted(fs):
            if not f.endswith(".particle.json"):
                continue
            path = os.path.join(d, f)
            key = os.path.relpath(path, os.path.join(pdir, "balls"))[:-len(".particle.json")].replace(os.sep, "/")
            table[key] = effect(path, res, frames, out_tex)
    if addon:
        js = os.path.join(addon, "client/scripts/26_rm_ballfx.js")
        with open(js, "w") as o:
            o.write("// Generated by tools/build_ballfx.py from Cobblemon's Poke Ball particle files (MPL-2.0); do not edit.\n")
            o.write("// Copyright (C) 2023 Cobblemon Contributors\n// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)\n")
            o.write("// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not\n")
            o.write("// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.\n")
            # most balls share their settings and differ only in pictures: each effect is [settings index, texture, frames,
            # the effect's Bedrock identifier in the art pack (played by RPG.particles.effect where the engine has it)]
            tpls, index, eff = [], {}, {}
            for k in sorted(table):
                spec = dict(table[k]); tex = spec.pop("tex"); n = spec.pop("frames"); bid = spec.pop("id")
                key = json.dumps(spec, sort_keys=True)
                if key not in index:
                    index[key] = len(tpls); tpls.append(spec)
                eff[k] = [index[key], tex, n, bid]
            o.write("RMC.BALLFX = {tpl:" + json.dumps(tpls, separators=(",", ":"), sort_keys=True) + ",\nfx:"
                    + json.dumps(eff, separators=(",", ":"), sort_keys=True) + "};\n")
    return len(table), len(frames)

if __name__ == "__main__":
    effects, frames = build(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
    print("ball effects:", effects, "frames:", frames)
