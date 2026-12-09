#!/usr/bin/env python3
"""Draws RagnaMon's own art (not Cobblemon's) into asset-packs-src/ragnamonpack/assets/ragnamon/.

usage: python3 addons-src/ragnamon/tools/ragnamon_art.py

The ragnamonpack art pack is mostly Cobblemon's art, built from a Cobblemon checkout by build_pack.py; what this
draws is RagnaMon's own pixel art for the things that pack lacks (the egg, berry plants, apricorn seeds, key items, Mega Stones, Z-Crystals), in the pack's style:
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

# ---------------------------------------------------------------- battle gimmick items
# The key items, Mega Stones and Z-Crystals (07_rm_gimmicks.js). Our own designs, drawn like the rest: 16x16, a dark
# rim, two-tone shading. Mega Stones are marbles with a two-strand swirl in their Mega form's type colours;
# Z-Crystals are cut gems in their type's colour, a Pokemon's own crystal split with its second colour and a notch.
TYPE = {"normal": "#C8C8B4", "fire": "#FF6E21", "water": "#3FA5FF", "grass": "#62D14F", "electric": "#FFD314", "ice": "#54F2F2",
        "fighting": "#EF565D", "poison": "#B24FE0", "ground": "#E0A050", "flying": "#A8A2FF", "psychic": "#FF5E9E", "bug": "#B8C21A",
        "rock": "#B7A16E", "ghost": "#8C70E7", "dragon": "#6570FF", "dark": "#4E6A88", "steel": "#A0BCD4", "fairy": "#FF8FE5"}

def mix(a, b, k):
    return tuple(int(a[i] * (1 - k) + b[i] * k) for i in range(3)) + (255,)

def marble(img, cx, cy, r, base, glass=True):
    px = img.load()
    for y in range(16):
        for x in range(16):
            d = ((x - cx) ** 2 + (y - cy) ** 2) ** 0.5
            if d <= r:
                c = base
                if x - cx + (y - cy) < -r * 0.9: c = shade(base, 1.25)
                elif x - cx + (y - cy) > r * 0.8: c = shade(base, 0.72)
                px[x, y] = c
    if glass:
        px[int(cx - r * 0.45), int(cy - r * 0.5)] = (255, 255, 255, 255)

def mega_stone(id_, types):
    import math
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    px = img.load()
    c1 = hexc(TYPE.get(types[0], "#C8C8B4"))
    c2 = hexc(TYPE.get(types[1] if len(types) > 1 else types[0], "#C8C8B4"))
    if c2 == c1: c2 = shade(c1, 0.6)
    glassc = mix(c1, (235, 240, 250), 0.55)
    marble(img, 7.5, 7.5, 5.6, glassc, False)
    # two strands twisting round the middle, phase from the name so stones differ
    ph = (sum(map(ord, id_)) % 12) / 12 * math.pi
    for i in range(40):
        t = i / 39
        y = 3.0 + t * 9.5
        for k, col in ((0, c1), (1, c2)):
            x = 7.5 + math.sin(t * 2 * math.pi + ph + k * math.pi) * 2.6
            xi, yi = int(round(x)), int(round(y))
            if px[xi, yi][3]: px[xi, yi] = col if (k == 0) == (math.cos(t * 2 * math.pi + ph) > 0) else shade(col, 0.8)
    px[5, 4] = (255, 255, 255, 255); px[4, 5] = (255, 255, 255, 220)
    outline(img, hexc("#2A2638"))
    save(img, "textures/item/mega_stones/" + id_ + ".png")
    model("rpg/item/mega_stones/" + id_, {"parent": "minecraft:item/generated", "textures": {"layer0": "ragnamon:item/mega_stones/" + id_}})

def z_crystal(id_, t, own):
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    px = img.load()
    base = hexc(TYPE.get(t, "#C8C8B4"))
    # an elongated hexagonal gem standing upright
    for y in range(1, 15):
        w = min(y - 0.5, 14.5 - y, 3.6) * 1.15
        for x in range(16):
            if abs(x - 7.5) <= w:
                c = base
                if x < 7: c = shade(base, 1.22)
                if x > 8: c = shade(base, 0.75)
                if own and y > 8: c = mix(c, (255, 255, 255), 0.35) if x <= 7 else shade(c, 0.85)
                px[x, y] = c
    # facet line and glints
    for y in range(3, 13): px[7, y] = shade(base, 1.4) if px[7, y][3] else px[7, y]
    px[6, 4] = (255, 255, 255, 255); px[6, 5] = (255, 255, 255, 200)
    if own:
        for x in (6, 7, 8, 9): px[x, 8] = shade(base, 0.5)
    outline(img, hexc("#1E2230"))
    save(img, "textures/item/z_crystals/" + id_ + ".png")
    model("rpg/item/z_crystals/" + id_, {"parent": "minecraft:item/generated", "textures": {"layer0": "ragnamon:item/z_crystals/" + id_}})

def key_items():
    import math
    # Key Stone: a swirl marble set in a silver ring
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0)); px = img.load()
    for y in range(16):
        for x in range(16):
            d = ((x - 7.5) ** 2 + (y - 7.5) ** 2) ** 0.5
            if 5.0 < d <= 7.0: px[x, y] = hexc("#D8DEE8") if x + y < 15 else hexc("#9AA4B4")
    marble(img, 7.5, 7.5, 4.6, hexc("#E8ECFF"))
    for i in range(30):
        t = i / 29; a = t * 2.4 * math.pi
        x, y = 7.5 + math.cos(a) * t * 3.6, 7.5 + math.sin(a) * t * 3.6
        px[int(round(x)), int(round(y))] = hexc("#F2A93B") if i % 2 else hexc("#4BA3E3")
    px[5, 5] = (255, 255, 255, 255)
    outline(img, hexc("#2A2638"))
    save(img, "textures/item/key_items/key_stone.png")
    # Tera Orb: a faceted crystal orb, teal with a pink core
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0)); px = img.load()
    marble(img, 7.5, 8.0, 6.0, hexc("#5ED6D0"))
    for y in range(16):
        for x in range(16):
            if px[x, y][3]:
                if abs(x - 7.5) + abs(y - 8) < 3.2: px[x, y] = hexc("#FF7FC8")
                elif (x + y) % 4 == 0: px[x, y] = shade(px[x, y], 1.18)
    for x in range(5, 11): px[x, 1] = hexc("#B8C2CC")
    for x in range(6, 10): px[x, 0] = hexc("#8C96A4")
    px[5, 5] = (255, 255, 255, 255)
    outline(img, hexc("#1E2A30"))
    save(img, "textures/item/key_items/tera_orb.png")
    # Z-Ring: a white bracelet with a gem slot
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0)); px = img.load()
    for y in range(16):
        for x in range(16):
            d = (((x - 7.5) / 6.5) ** 2 + ((y - 8.5) / 5.0) ** 2) ** 0.5
            if 0.62 < d <= 1.0: px[x, y] = hexc("#F4F4F0") if y < 8 else hexc("#C8CCD4")
    for y in range(11, 15):
        for x in range(6, 10): px[x, y] = hexc("#7A8494")
    for y in range(12, 14):
        for x in range(7, 9): px[x, y] = hexc("#FFD24A")
    outline(img, hexc("#2A2E38"))
    save(img, "textures/item/key_items/z_ring.png")
    # Dynamax Band: a pink and red wristband with a glowing stone
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0)); px = img.load()
    for y in range(16):
        for x in range(16):
            d = (((x - 7.5) / 6.8) ** 2 + ((y - 8.0) / 5.6) ** 2) ** 0.5
            if 0.58 < d <= 1.0: px[x, y] = hexc("#E8487A") if (x + y) % 5 else hexc("#FF8AB0")
    for y in range(2, 7):
        for x in range(5, 11):
            if abs(x - 7.5) + abs(y - 4.5) <= 3: px[x, y] = hexc("#FF3050") if x > 7 else hexc("#FF9AA8")
    px[6, 3] = (255, 255, 255, 255)
    outline(img, hexc("#3A1426"))
    save(img, "textures/item/key_items/dynamax_band.png")
    for k in ("key_stone", "tera_orb", "z_ring", "dynamax_band"):
        model("rpg/item/key_items/" + k, {"parent": "minecraft:item/generated", "textures": {"layer0": "ragnamon:item/key_items/" + k}})

def gimmicks():
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "ragnamon", "gimmicks.json")) as f:
        g = json.load(f)
    key_items()
    for k, v in g["mega"].items(): mega_stone(k, v["t"])
    for k, v in g["z"].items(): z_crystal(k, v["t"], bool(v.get("sp")))

# ---------------------------------------------------------------- apricorn seeds (items)
APRICORN = {"black": "#3A3A44", "blue": "#3C78E0", "green": "#4FB04A", "pink": "#F27FB8", "red": "#E0443C", "white": "#ECECE4", "yellow": "#F2D040"}

def apricorn_seeds():
    for name, col in APRICORN.items():
        img = Image.new("RGBA", (16, 16), (0, 0, 0, 0)); px = img.load()
        base = hexc(col)
        # a plump seed lying low, lit from the top left
        for y in range(16):
            for x in range(16):
                if ((x - 7.5) / 4.6) ** 2 + ((y - 10.5) / 3.6) ** 2 <= 1.0:
                    c = base
                    if x - 7.5 + (y - 10.5) < -2.6: c = shade(base, 1.25) if name != "white" else hexc("#FFFFFF")
                    elif x - 7.5 + (y - 10.5) > 2.2: c = shade(base, 0.72)
                    px[x, y] = c
        px[5, 9] = (255, 255, 255, 230)
        # a sprout with two leaves
        for y in range(4, 8): px[8, y] = STEM
        for x, y in ((6, 4), (7, 4), (6, 5), (9, 3), (10, 3), (10, 4), (11, 3)):
            px[x, y] = LEAF_L if y < 4 else LEAF
        outline(img, RIM if name != "black" else hexc("#121216"))
        save(img, "textures/item/apricorn_seeds/" + name + "_apricorn_seed.png")
        model("rpg/item/apricorn_seeds/" + name + "_apricorn_seed", {"parent": "minecraft:item/generated", "textures": {"layer0": "ragnamon:item/apricorn_seeds/" + name + "_apricorn_seed"}})

if __name__ == "__main__":
    egg()
    berry_textures()
    berry_models()
    gimmicks()
    apricorn_seeds()
    print("drew into", os.path.normpath(ROOT))
