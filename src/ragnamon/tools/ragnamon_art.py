#!/usr/bin/env python3
"""Draws RagnaMon's own art (not Cobblemon's) into asset-packs-src/ragnamonpack/assets/ragnamon/.

usage: python3 addons-src/ragnamon/tools/ragnamon_art.py

The ragnamonpack art pack is mostly Cobblemon's art, built from a Cobblemon checkout by build_pack.py; what this
draws is RagnaMon's own pixel art for the things that pack lacks (the egg, berry plants), in the pack's style:
16x16 textures with a dark outline and two-tone shading. build_pack.py copies these files over its output.
Deterministic: the same files every run.
"""
import json, os, random
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "asset-packs-src", "ragnamonpack", "assets", "ragnamon")

def save(img, rel):
    p = os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    img.save(p)

def model(rel, doc):
    p = os.path.join(ROOT, "models", rel + ".json")
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w") as f:
        json.dump(doc, f, indent=1)

def hexc(h, a=255):
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)

def shade(c, k):
    return tuple(max(0, min(255, int(v * k))) for v in c[:3]) + (c[3],)

def outline(img, col):
    """A one-pixel dark rim round every opaque shape."""
    w, h = img.size
    src = img.copy()
    px, sp = img.load(), src.load()
    for y in range(h):
        for x in range(w):
            if sp[x, y][3]:
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < w and 0 <= ny < h and sp[nx, ny][3] and sp[nx, ny] != col:
                    px[x, y] = col
                    break
    return img

# ---------------------------------------------------------------- the egg (item)
def egg():
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    px = img.load()
    base, light, dark, spot, spot_d = hexc("#F4ECD2"), hexc("#FFFBEF"), hexc("#D7C9A4"), hexc("#6DBE5A"), hexc("#4B9A3E")
    cx, cy = 7.5, 8.6
    for y in range(16):
        for x in range(16):
            # an egg: narrower at the top
            ry = 6.6
            rx = 4.9 + (y - cy) * 0.12
            if ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1.0:
                c = base
                if x - cx + (y - cy) * 0.6 < -3.2: c = light
                elif x - cx + (y - cy) * 0.5 > 2.6: c = dark
                px[x, y] = c
    for sx, sy, r in ((5, 5, 1.3), (9.5, 7.5, 1.6), (6, 11, 1.4), (10, 12, 1.0), (8, 3.5, 0.8)):
        for y in range(16):
            for x in range(16):
                if px[x, y][3] and (x - sx) ** 2 + (y - sy) ** 2 <= r * r:
                    px[x, y] = spot_d if x - sx + y - sy > 0.6 else spot
    outline(img, hexc("#5A4A32"))
    save(img, "textures/item/pokemon_egg.png")
    model("rpg/item/pokemon_egg", {"parent": "minecraft:item/generated", "textures": {"layer0": "ragnamon:item/pokemon_egg"}})

# ---------------------------------------------------------------- berry plants (blocks)
# Six stages, one block each, shared by every berry: the fruit and flowers are drawn in grey and tinted per berry from
# the block's data (tintindex 0), so a plant shows its own berry's colour without a model per berry.
LEAF, LEAF_L, LEAF_D, STEM = hexc("#5DA845"), hexc("#86CC5C"), hexc("#3C7A31"), hexc("#6E8B3A")
RIM = hexc("#24461E")

def leaf_blob(px, cx, cy, rx, ry, tilt=0.0):
    for y in range(16):
        for x in range(16):
            dx, dy = x - cx, y - cy
            u, v = dx + dy * tilt, dy - dx * tilt
            if (u / rx) ** 2 + (v / ry) ** 2 <= 1.0:
                c = LEAF
                if u + v < -rx * 0.5: c = LEAF_L
                elif u - v > rx * 0.6: c = LEAF_D
                px[x, y] = c

def berry_textures():
    rnd = random.Random(7)
    # soil mound (top of stage 0)
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0)); px = img.load()
    soil, soil_l, soil_d = hexc("#6B4A2E"), hexc("#86603C"), hexc("#4D331F")
    for y in range(16):
        for x in range(16):
            r = rnd.random()
            px[x, y] = soil_l if r < 0.2 else soil_d if r > 0.82 else soil
    for x, y in ((7, 7), (8, 7), (7, 8), (8, 8)): px[x, y] = hexc("#C9A86A")
    px[9, 8] = hexc("#9A7A44")
    save(img, "textures/block/berry/berry_soil.png")
    # sprout: two leaves on a stem
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0)); px = img.load()
    for y in range(8, 16): px[7, y] = STEM; px[8, y] = shade(STEM, 0.85)
    leaf_blob(px, 4.5, 8.0, 3.4, 1.8, 0.35)
    leaf_blob(px, 11.0, 7.0, 3.4, 1.8, -0.35)
    leaf_blob(px, 7.5, 4.0, 1.6, 2.6)
    outline(img, RIM)
    save(img, "textures/block/berry/berry_sprout.png")
    # bush: a leafy shrub, stems at the bottom
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0)); px = img.load()
    for x0 in (5, 8, 10):
        for y in range(10, 16): px[x0, y] = STEM
    for cx, cy, rx, ry, t in ((4, 9, 3.4, 2.2, 0.3), (11.5, 8.5, 3.4, 2.2, -0.3), (7.5, 6.5, 4.0, 2.6, 0.0),
                              (4.5, 4.5, 2.8, 2.0, 0.4), (11, 3.8, 2.8, 2.0, -0.4), (7.5, 2.2, 2.2, 1.8, 0.0), (8, 10.5, 2.6, 1.6, 0.1)):
        leaf_blob(px, cx, cy, rx, ry, t)
    for _ in range(14):
        x, y = rnd.randrange(16), rnd.randrange(12)
        if px[x, y][3] and px[x, y] == LEAF: px[x, y] = LEAF_L if rnd.random() < 0.5 else LEAF_D
    outline(img, RIM)
    save(img, "textures/block/berry/berry_bush.png")
    # flower petals (grey, tinted per berry): a 4x4 cell in the corner of a 16x16 sheet is what the model maps
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0)); px = img.load()
    for y in range(16):
        for x in range(16):
            d = abs(x - 7.5) + abs(y - 7.5)
            if d <= 7.5:
                g = 255 if d > 3 else 236
                px[x, y] = (g, g, g, 255)
    for y in range(6, 10):
        for x in range(6, 10): px[x, y] = hexc("#F2D24B")
    outline(img, (150, 150, 150, 255))
    save(img, "textures/block/berry/berry_flower.png")
    # fruit (grey, tinted per berry): a round berry with a highlight and a darker underside
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0)); px = img.load()
    for y in range(16):
        for x in range(16):
            dx, dy = x - 7.5, y - 7.5
            if dx * dx + dy * dy <= 56:
                g = 230
                if dx + dy > 4: g = 165
                elif dx + dy > 0: g = 200
                if (x - 5) ** 2 + (y - 4.5) ** 2 <= 3.2: g = 255
                px[x, y] = (g, g, g, 255)
    outline(img, (90, 90, 90, 255))
    save(img, "textures/block/berry/berry_fruit.png")

def cross(y0, y1, half, tex, uv=(0, 0, 16, 16)):
    """Two crossed planes like a vanilla plant, from y0 to y1, half wide."""
    out = []
    for ang in (45, -45):
        out.append({"from": [8 - half, y0, 8], "to": [8 + half, y1, 8], "shade": False,
                    "rotation": {"origin": [8, 8, 8], "axis": "y", "angle": ang, "rescale": False},
                    "faces": {"north": {"uv": list(uv), "texture": tex}, "south": {"uv": list(uv), "texture": tex}}})
    return out

def bead(x, y, z, s, tex):
    f = {"uv": [0, 0, 16, 16], "texture": tex, "tintindex": 0}
    return {"from": [x, y, z], "to": [x + s, y + s, z + s], "faces": {k: dict(f) for k in ("north", "south", "east", "west", "up", "down")}}

def berry_models():
    T = {"soil": "ragnamon:block/berry/berry_soil", "sprout": "ragnamon:block/berry/berry_sprout", "bush": "ragnamon:block/berry/berry_bush",
         "flower": "ragnamon:block/berry/berry_flower", "fruit": "ragnamon:block/berry/berry_fruit"}
    def tex(**k):
        d = {"particle": T["bush"]}; d.update({n: T[n] for n in k}); return d
    mound = {"from": [5, 0, 5], "to": [11, 1, 11], "faces": {"up": {"uv": [5, 5, 11, 11], "texture": "#soil"},
             **{k: {"uv": [5, 0, 11, 1], "texture": "#soil"} for k in ("north", "south", "east", "west")}}}
    model("rpg/block/berry_stage_0", {"textures": tex(soil=1), "elements": [mound]})
    model("rpg/block/berry_stage_1", {"textures": tex(soil=1, sprout=1), "elements": [mound] + cross(0, 6, 3, "#sprout")})
    model("rpg/block/berry_stage_2", {"textures": tex(sprout=1), "elements": cross(0, 13, 6.5, "#sprout")})
    bush = cross(0, 22, 8, "#bush") + cross(0, 15, 6, "#bush")
    model("rpg/block/berry_stage_3", {"textures": tex(bush=1), "elements": bush})
    flowers = [bead(x, y, z, 3, "#flower") for x, y, z in ((3, 16, 7), (10, 13, 4), (7, 19, 10), (11, 9, 10), (4, 10, 3))]
    model("rpg/block/berry_stage_4", {"textures": tex(bush=1, flower=1), "elements": bush + flowers})
    fruits = [bead(x, y, z, 4, "#fruit") for x, y, z in ((2.5, 15, 6.5), (9.5, 12, 3.5), (6.5, 18, 9.5), (10.5, 8, 9.5), (3.5, 9, 2.5))]
    model("rpg/block/berry_stage_5", {"textures": tex(bush=1, fruit=1), "elements": bush + fruits})

if __name__ == "__main__":
    egg()
    berry_textures()
    berry_models()
    print("drew into", os.path.normpath(ROOT))
