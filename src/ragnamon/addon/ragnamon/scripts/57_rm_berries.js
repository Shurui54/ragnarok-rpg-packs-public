// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - berry plants (Cobblemon's BerryBlock, BerryBlockEntity, MulchItem and BerryGroveFeature)
// =====================================================================================
//  A berry is planted on farmland by using it on the top face. The plant goes through Cobblemon's six stages
//  (planted, two sprout stages, mature, flowering, fruiting) on random ticks with Cobblemon's timers: the growth
//  time (or the refresh time after a harvest) in minutes x 1.4, spread over the stages left with 80-100% variance,
//  caught up by game time between random ticks. Bone meal works with the berry's boneMealChance. On flowering the
//  plant rolls its yield (base yield, the preferred-biome bonus, Rich Mulch) and Cobblemon's mutation: a 12.5% chance
//  (x4 with Surprise Mulch) that one berry becomes the mutation of this berry and a neighbouring plant's
//  (north, east, south or west). Right-click (or break) a fruiting plant to pick it: the berries drop and it goes
//  back to mature. Mulch (Cobblemon's eight) goes on a plant that has not flowered yet; a shovel scrapes it off.
//  New chunks grow berry groves (Cobblemon's 1 in 25 chunks, a berry picked by weight among those that may grow in
//  the biome, 3-5 plants on wild soil at stage 3 to 5).
//  One block per stage is shared by every berry: which berry, its timers and its yield live in the block's data, and
//  the flowers and fruit are tinted with the berry's colour (RagnaMon's own models in the ragnamonpack).
// =====================================================================================

RM.CFG_BERRY = RPG.config.define("ragnamon_berries", {
    generateGroves: { default: true, comment: "Grow berry groves in new chunks" },
    groveChunkRarity: { default: 25, min: 1, max: 100000, comment: "One chunk in this many tries a grove (Cobblemon's conditional_rarity_filter, 25)" },
    mutationChance: { default: 0.125, min: 0, max: 1, comment: "Chance a flowering plant with a matching neighbour mutates one berry (Cobblemon: 125 in 1000)" }
});

RM.berries = {};
(function () {
    const B = RM.berries;
    let data = null;
    try { data = RPG.files.readFrom("ragnamon", "ragnamon/berries.json"); } catch (e) { data = null; }
    if (!data) { try { data = RPG.files.read("ragnamon/berries.json"); } catch (e2) { data = null; } }
    B.DATA = data || {};
    const MATURE = 3, FLOWER = 4, FRUIT = 5, TICKS_PER_MINUTE = 1200;
    B.MULCH = { coarse: -1, growth: 5, humid: -1, loamy: -1, peat: -1, rich: 5, sandy: -1, surprise: 3 };
    const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    // Cobblemon's shapes: planted (0-1), sprout (2), mature (3-5) on its "tall" berries
    const SHAPES = [[0, 0, 0, 16, 4, 16], [0, 0, 0, 16, 4, 16], [0, 0, 0, 16, 16, 16], [0, 0, 0, 16, 24, 16], [0, 0, 0, 16, 24, 16], [0, 0, 0, 16, 24, 16]];
    B.ids = [];
    B.byId = {};

    const ri = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
    const rng = (r) => ri(r[0], r[1]);

    for (let age = 0; age <= FRUIT; age++) {
        let name = "rm_berry_plant_" + age;
        RPG.blocks.define(name, {
            name: "Berry Plant", model: "ragnamon:rpg/block/berry_stage_" + age, itemModel: "ragnamon:rpg/item/berries/oran_berry",
            shape: [SHAPES[age]], collision: false, decor: true, renderType: "cutout", hardness: 0.2, sound: "sweet_berry_bush",
            mapColor: "plant", drops: "none", tint: { data: "c", color: "#ffffff" },
            support: ["#ragnamon:berry_soil", "#ragnamon:berry_wild_soil"],
            onUse: (p, x, y, z) => B.use(p, x, y, z),
            onBreak: (p, x, y, z) => B.broken(p, x, y, z),
            onRandomTick: (dim, x, y, z) => B.randomTick(dim, x, y, z)
        });
        let id = RPG.blocks.id(name);
        B.ids[age] = id;
        if (id) B.byId[id] = age;
    }
    // farmland under a plant stays farmland
    RPG.tags.add("block", "minecraft:maintains_farmland", B.ids.filter(Boolean));
    RPG.tags.add("block", "minecraft:mineable/hoe", B.ids.filter(Boolean));

    // ---------------------------------------------------------------- mulch items (Cobblemon's MulchItem and recipes)
    B.MULCH_IDS = {};
    function title(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
    RPG.items.define("rm_mulch_base", { name: "Mulch Base", model: "ragnamon:rpg/item/mulches/mulch_base", tab: "RagnaMon", maxStack: 64,
        lore: ["&7Combine with a material to make mulch."] });
    B.MULCH_IDS.base = "ragnarok_rpg:" + (RPG.items.id("rm_mulch_base") || "rm_mulch_base");
    const LORE = { coarse: "Speeds nothing, but some berries love it.", growth: "Halves the time to the next stage (5 uses).", humid: "Some berries love it.",
        loamy: "Some berries love it.", peat: "Some berries love it.", rich: "+1 to 2 berries per harvest (5 uses).", sandy: "Some berries love it.",
        surprise: "Four times the mutation chance (3 uses)." };
    Object.keys(B.MULCH).forEach((m) => {
        RPG.items.define("rm_" + m + "_mulch", { name: title(m) + " Mulch", model: "ragnamon:rpg/item/mulches/" + m + "_mulch", tab: "RagnaMon", maxStack: 64,
            lore: ["&7Use on a berry plant that hasn't flowered.", "&8" + LORE[m]],
            onUseOnBlock: (p, x, y, z, face, st) => B.applyMulch(p, x, y, z, m) });
        B.MULCH_IDS[m] = "ragnarok_rpg:" + (RPG.items.id("rm_" + m + "_mulch") || "rm_" + m + "_mulch");
    });
    try {
        RPG.recipes.addShapeless("ragnamon:mulch_base", ["minecraft:bone_meal", "minecraft:rotten_flesh", "minecraft:dirt", "minecraft:paper"], { id: B.MULCH_IDS.base, count: 3 });
        const MAT = { coarse: "minecraft:coarse_dirt", growth: "minecraft:bone_meal", humid: "minecraft:mud", loamy: "minecraft:dirt", peat: "minecraft:moss_block",
            rich: "minecraft:blaze_powder", sandy: "minecraft:sand", surprise: "minecraft:glistering_melon_slice" };
        Object.keys(MAT).forEach((m) => RPG.recipes.addShapeless("ragnamon:" + m + "_mulch", [MAT[m], B.MULCH_IDS.base], { id: B.MULCH_IDS[m], count: 1 }));
    } catch (e) { RPG.log("[RagnaMon] mulch recipes: " + e); }

    // ---------------------------------------------------------------- reading and writing plants
    /** {age, d (the block's data), berry (its data)} at a spot, or null when it is not a berry plant. */
    B.at = function (dim, x, y, z) {
        let age = B.byId[RPG.world.getBlock(dim, x, y, z)];
        if (age === undefined) return null;
        let d = RPG.world.getBlockData(dim, x, y, z) || {};
        if (!d.b || !B.DATA[d.b]) d.b = "oran_berry";
        return { age: age, d: d, berry: B.DATA[d.b] };
    };
    function save(dim, x, y, z, d) { RPG.world.setBlockData(dim, x, y, z, d); }
    function setStage(dim, x, y, z, age, d) {
        RPG.world.setBlock(dim, x, y, z, B.ids[age]);
        save(dim, x, y, z, d);
    }
    function mulchMod(d, timer, decrement) {
        if (d.m !== "growth") return timer;
        if (decrement) decMulch(d);
        return Math.floor(timer * 0.5);
    }
    function decMulch(d) {
        if (!d.m || B.MULCH[d.m] === -1) return;
        d.md = (d.md || 0) - 1;
        if (d.md <= 0) { d.m = null; d.md = 0; }
    }
    /** Cobblemon's goToNextStageTimer. */
    function nextStage(d, stagesLeft) {
        let avg = Math.floor(d.g / stagesLeft);
        d.st = ri(Math.floor(avg * 8 / 10), avg);
        d.g -= d.st;
    }
    /** Cobblemon's resetGrowTimers: from planting (growth time) or after a harvest (refresh time). */
    function resetTimers(d, age) {
        if (age === FRUIT) return;
        let b = B.DATA[d.b], r = age === 0 ? b.gt : b.rt;
        let lo = Math.floor(r[0] * 14 / 10), hi = Math.floor(r[1] * 14 / 10);
        d.g = mulchMod(d, ri(lo, hi) * TICKS_PER_MINUTE, true);
        nextStage(d, age < MATURE ? MATURE - age : FRUIT - age);
    }
    /** The data a fresh plant of berry starts with. */
    B.fresh = function (berry, age, generated) {
        let d = { b: berry, c: (B.DATA[berry] || {}).c || "#ffffff", g: 0, st: 0, lt: 0, y: [], m: null, md: 0 };
        if (generated) d.gen = true;
        resetTimers(d, age === undefined ? 0 : Math.min(age, MATURE));
        return d;
    };
    /** Places a plant (stage age, default 0). generated: grown by world generation, already bearing at 4 and 5. */
    B.place = function (dim, x, y, z, berry, age, generated) {
        age = age || 0;
        let d = B.fresh(berry, age, generated);
        if (generated && age >= FLOWER) simpleYield(d);
        setStage(dim, x, y, z, age, d);
        return d;
    };

    // ---------------------------------------------------------------- growing
    B.randomTick = function (dim, x, y, z) {
        let t = B.at(dim, x, y, z);
        if (!t || t.age >= FRUIT) return;
        let now = RPG.world.gameTime(dim), d = t.d;
        let elapsed = d.lt > 0 ? Math.max(1, now - d.lt) : 1;
        d.lt = now;
        if (d.st > 0) d.st = Math.max(0, d.st - elapsed);
        if (d.st <= 0) B.grow(dim, x, y, z, false, d);
        else save(dim, x, y, z, d);
    };
    /** Cobblemon's growHelper. Returns true when the plant grew a stage. */
    B.grow = function (dim, x, y, z, boneMealed, dIn) {
        let t = B.at(dim, x, y, z);
        if (!t) return false;
        let d = dIn || t.d;
        if (boneMealed && Math.random() > t.berry.bm) return false;
        let cur = t.age, next = cur + 1;
        if (next > FRUIT) return false;
        if (cur === MATURE) {
            growthPoints(dim, x, y, z, d, t.berry);
            mutation(dim, x, y, z, d);
        }
        nextStage(d, FRUIT - cur);
        setStage(dim, x, y, z, next, d);
        return true;
    };
    function inPreferred(dim, x, y, z, berry) { return berry.pb.length > 0 && RPG.world.biomeIs(dim, x, y, z, berry.pb); }
    /** Cobblemon's calculateYield: base, the preferred-biome bonus (or a favourite mulch standing in for it), Rich Mulch. */
    B.yieldFor = function (dim, x, y, z, d, berry) {
        let n = rng(berry.y);
        if (inPreferred(dim, x, y, z, berry) || (d.m && berry.mu.indexOf(d.m) >= 0)) n += rng(berry.by);
        if (d.m === "rich") { n += ri(1, 2); decMulch(d); }
        return Math.min(n, berry.gp || 16);
    };
    function growthPoints(dim, x, y, z, d, berry) {
        let n = B.yieldFor(dim, x, y, z, d, berry);
        d.y = [];
        for (let i = 0; i < n; i++) d.y.push(d.b);
    }
    function simpleYield(d) {
        let n = rng(B.DATA[d.b].y);
        d.y = [];
        for (let i = 0; i < n; i++) d.y.push(d.b);
    }
    /** Cobblemon's determineMutation. */
    function mutation(dim, x, y, z, d) {
        let own = B.DATA[d.b], offers = [];
        DIRS.forEach((o) => {
            let n = B.at(dim, x + o[0], y, z + o[1]);
            if (!n) return;
            let m = own.mx[n.d.b];
            if (m && B.DATA[m] && offers.indexOf(m) < 0) offers.push(m);
        });
        if (!offers.length) return null;
        let chance = RM.CFG_BERRY.get("mutationChance");
        if (d.m === "surprise") { chance *= 4; decMulch(d); }
        if (Math.random() >= chance || !d.y.length) return null;
        let pick = RM.pick(offers);
        if (RM.fire("berryMutation", d.b, pick, dim, x, y, z) === false) return null;
        d.y[Math.floor(Math.random() * d.y.length)] = pick;
        return pick;
    }
    B._mutation = mutation;

    // ---------------------------------------------------------------- picking
    /** Cobblemon's harvest: the berries as item stacks, the plant back to mature with refresh timers. */
    B.harvest = function (dim, x, y, z, p) {
        let t = B.at(dim, x, y, z);
        if (!t || t.age !== FRUIT) return [];
        let counts = {};
        (t.d.y || []).forEach((b) => { counts[b] = (counts[b] || 0) + 1; });
        let drops = Object.keys(counts).map((b) => ({ item: RM.ITEM_IDS[b] || "rm_" + b, count: counts[b], berry: b }));
        if (p && RM.fire("berryHarvest", p, t.d.b, drops, dim, x, y, z) === false) return [];
        let d = t.d;
        d.y = [];
        d.lt = 0;
        resetTimers(d, MATURE);
        setStage(dim, x, y, z, MATURE, d);
        return drops;
    };
    function dropAll(dim, x, y, z, drops) {
        drops.forEach((s) => { if (s.item) RPG.world.dropItem(dim, x + 0.5, y + 0.5, z + 0.5, s.item, s.count); });
    }
    B.use = function (p, x, y, z) {
        let dim = p.dimension, t = B.at(dim, x, y, z);
        if (!t) return;
        let held = p.getHeldItem() || "";
        if (/_shovel$/.test(held) && t.d.m) {
            t.d.m = null; t.d.md = 0;
            save(dim, x, y, z, t.d);
            RPG.world.sound(dim, "minecraft:block.rooted_dirt.break", x + 0.5, y + 0.5, z + 0.5, 0.6, 1);
            return;
        }
        if (held === "minecraft:bone_meal" && t.age < FRUIT) {
            if (p.getGameMode() !== "creative") p.takeItem("minecraft:bone_meal", 1);
            RPG.world.particle(dim, "minecraft:happy_villager", x + 0.5, y + 0.5, z + 0.5, 10, 0.35, 0);
            B.grow(dim, x, y, z, true);
            return;
        }
        let mulch = Object.keys(B.MULCH_IDS).find((k) => B.MULCH_IDS[k] === held);
        if (mulch && mulch !== "base") { B.applyMulch(p, x, y, z, mulch); return; }
        if (t.age === FRUIT) {
            dropAll(dim, x, y + 0.2, z, B.harvest(dim, x, y, z, p));
            RPG.world.sound(dim, "minecraft:block.sweet_berry_bush.pick_berries", x + 0.5, y + 0.5, z + 0.5, 1, 0.8 + Math.random() * 0.4);
            return;
        }
        // a look at the plant: which berry, how far along
        let name = (RM.ITEMS[t.d.b] || {}).n || t.d.b;
        p.actionbar("&a" + name + " &7- " + ["planted", "sprouting", "growing", "mature", "flowering", "ready"][t.age] + (t.d.m ? " &8(" + title(t.d.m) + " Mulch)" : ""));
    };
    B.broken = function (p, x, y, z) {
        if (!p) return;
        let dim = p.dimension, t = B.at(dim, x, y, z);
        if (!t) return;
        let creative = p.getGameMode() === "creative";
        if (creative) return;
        if (t.age === 0) RPG.world.dropItem(dim, x + 0.5, y + 0.3, z + 0.5, RM.ITEM_IDS[t.d.b] || "rm_" + t.d.b, 1);
        else if (t.age === FRUIT) {
            let counts = {};
            (t.d.y || []).forEach((b) => { counts[b] = (counts[b] || 0) + 1; });
            Object.keys(counts).forEach((b) => RPG.world.dropItem(dim, x + 0.5, y + 0.3, z + 0.5, RM.ITEM_IDS[b] || "rm_" + b, counts[b]));
        }
    };

    // ---------------------------------------------------------------- planting and mulch
    /** A berry used on a block: planted on top of farmland (Cobblemon's BerryItem places its plant). */
    B.plant = function (p, berry, x, y, z, face) {
        if (face !== "up" || !B.DATA[berry] || !B.ids[0]) return false;
        let dim = p.dimension, soil = RPG.world.getBlock(dim, x, y, z);
        if (soil !== "minecraft:farmland" && !RPG.tags.has("block", soil, "ragnamon:berry_soil")) return false;
        if (!RPG.world.isReplaceable(dim, x, y + 1, z)) return false;
        B.place(dim, x, y + 1, z, berry, 0, false);
        if (p.getGameMode() !== "creative") p.takeItem("rm_" + berry, 1);
        RPG.world.sound(dim, "minecraft:block.sweet_berry_bush.place", x + 0.5, y + 1, z + 0.5, 1, 1);
        return true;
    };
    /** Cobblemon's canHaveMulchApplied / applyMulch: no mulch yet, not flowered. */
    B.applyMulch = function (p, x, y, z, m) {
        let dim = p.dimension, t = B.at(dim, x, y, z);
        if (!t) return false;
        if (t.d.m || t.age >= FLOWER) { p.actionbar("&7This plant can't take mulch now."); return true; }
        t.d.m = m; t.d.md = B.MULCH[m];
        // refreshTimers: Growth Mulch halves what is left
        if (m === "growth") { t.d.g = Math.floor(t.d.g * 0.5); t.d.st = Math.floor(t.d.st * 0.5); }
        save(dim, x, y, z, t.d);
        if (p.getGameMode() !== "creative") p.takeItem("rm_" + m + "_mulch", 1);
        RPG.world.sound(dim, "minecraft:block.rooted_dirt.place", x + 0.5, y + 0.3, z + 0.5, 0.6, 1);
        RPG.world.particle(dim, "minecraft:composter", x + 0.5, y + 0.2, z + 0.5, 8, 0.3, 0);
        return true;
    };

    // ---------------------------------------------------------------- world generation (Cobblemon's BerryGroveFeature)
    function canSpawn(c, dim, x, y, z, berry) {
        if (c.v === "all_biome") return true;
        if (c.v === "preferred_biome") return inPreferred(dim, x, y, z, berry);
        if (c.v === "specific_biome") return !!c.b && RPG.world.biomeIs(dim, x, y, z, c.b);
        return false;
    }
    /** The berries that may grow a grove at a spot, with their grove size there. */
    B.grovesAt = function (dim, x, y, z) {
        let out = [];
        Object.keys(B.DATA).forEach((k) => {
            let b = B.DATA[k], size = 0, any = false;
            (b.sp || []).forEach((c) => { if (canSpawn(c, dim, x, y, z, b)) { any = true; size += rng(c.g); } });
            if (any && size > 0) out.push({ berry: k, size: size, w: b.w || 1 });
        });
        return out;
    };
    function weighted(list) {
        let total = list.reduce((s, e) => s + e.w, 0), r = Math.random() * total;
        for (let i = 0; i < list.length; i++) { r -= list[i].w; if (r <= 0) return list[i]; }
        return list[list.length - 1];
    }
    function clampedNormal(mean, dev, lo, hi) {
        let u = 1 - Math.random(), v = Math.random();
        let n = mean + dev * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
        return Math.max(lo, Math.min(hi, Math.round(n)));
    }
    function wildSoil(dim, x, y, z) { return RPG.tags.has("block", RPG.world.getBlock(dim, x, y, z), "ragnamon:berry_wild_soil"); }
    function replaceable(dim, x, y, z) { return RPG.tags.has("block", RPG.world.getBlock(dim, x, y, z), "ragnamon:berry_replaceable"); }
    /** Grows a grove around (x, y, z) (the spot above the soil). Returns how many plants it placed. */
    B.grove = function (dim, x, y, z, pick) {
        pick = pick || (function () { let l = B.grovesAt(dim, x, y, z); return l.length ? weighted(l) : null; })();
        if (!pick) return 0;
        let spots = [];
        [0, 1, -1].forEach((dy) => [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]].forEach((o) => spots.push([x + o[0], y + dy, z + o[1]])));
        for (let i = spots.length - 1; i > 0; i--) { let j = Math.floor(Math.random() * (i + 1)), s = spots[i]; spots[i] = spots[j]; spots[j] = s; }
        let left = pick.size;
        spots.forEach((s) => {
            if (left <= 0 || !replaceable(dim, s[0], s[1], s[2]) || !wildSoil(dim, s[0], s[1] - 1, s[2])) return;
            B.place(dim, s[0], s[1], s[2], pick.berry, clampedNormal(4, 1, 3, 5), true);
            if (replaceable(dim, s[0], s[1] + 1, s[2])) RPG.world.setBlock(dim, s[0], s[1] + 1, s[2], "minecraft:air");
            left--;
        });
        return pick.size - left;
    };
    RPG.on("chunkLoad", (dim, cx, cz, isNew) => {
        if (!isNew || !RM.CFG_BERRY.get("generateGroves") || !B.ids[0]) return;
        if (Math.random() >= 1 / RM.CFG_BERRY.get("groveChunkRarity")) return;
        // Cobblemon's locate_predicate: up to 64 tries for wild soil with room above (kept inside the chunk)
        for (let i = 0; i < 64; i++) {
            let x = cx * 16 + 2 + Math.floor(Math.random() * 12), z = cz * 16 + 2 + Math.floor(Math.random() * 12);
            let y = RPG.world.surfaceY(dim, x, z);
            if (y < -9000) return;
            for (let dy = 0; dy >= -1; dy--) {
                if (wildSoil(dim, x, y + dy - 1, z) && replaceable(dim, x, y + dy, z)) { B.grove(dim, x, y + dy, z); return; }
            }
        }
    }, { dimensions: ["minecraft:overworld"] });
})();
