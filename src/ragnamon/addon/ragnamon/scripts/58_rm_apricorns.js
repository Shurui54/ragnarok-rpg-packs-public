// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - apricorn trees (Cobblemon's ApricornBlock, ApricornSaplingBlock and ApricornTreeFeature)
// =====================================================================================
//  Saplings grow into apricorn trees like vanilla saplings (light 9+, two growth steps, bone meal helps). A tree is
//  Cobblemon's shape: a five-log trunk in layered leaves with up to eight apricorns hanging off the leaves. Apricorns
//  ripen through four stages on random ticks (one in five), and a ripe one is picked with a right-click (or broken)
//  for its apricorn, with Cobblemon's one-in-ten chance of an apricorn seed too, which is planted on dirt or grass as
//  the sapling (the sapling block drops its seed again). Leaves with no apricorn log within six blocks decay, unless
//  a player placed them, as vanilla leaves do. New chunks in Cobblemon's apricorn biomes grow trees with
//  Cobblemon's rarity: one chunk in eight, times 1 (dense), 0.1 (normal) or 0.01 (sparse biomes).
// =====================================================================================

RM.CFG_APRICORN = RPG.config.define("ragnamon_apricorns", {
    generateTrees: { default: true, comment: "Grow apricorn trees in new chunks of Cobblemon's apricorn biomes" },
    baseApricornTreeGenerationChance: { default: 0.1, min: 0, max: 1, comment: "Cobblemon's baseApricornTreeGenerationChance (per chunk, after its 1-in-8 rarity, times the biome's density)" },
    ripenChance: { default: 0.2, min: 0, max: 1, comment: "Chance a random tick ripens an apricorn one stage (Cobblemon: 1 in 5)" },
    saplingDropChance: { default: 0.1, min: 0, max: 1, comment: "Chance picking a ripe apricorn also gives its seed (Cobblemon's seed chance)" },
    leafDecay: { default: true, comment: "Apricorn leaves far from a log decay like vanilla leaves (player-placed leaves never do)" }
});

RM.apricorns = {};
(function () {
    const A = RM.apricorns;
    const COLORS = ["black", "blue", "green", "pink", "red", "white", "yellow"];
    const MODEL = "ragnamon:rpg/block/";
    const DIRS = { north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0] };
    const OPP = { north: "south", south: "north", east: "west", west: "east" };
    A.COLORS = COLORS;
    A.ids = {};          // block name -> full id
    A.byId = {};         // full id -> { kind, color, age }

    function reg(name, info, def) {
        RPG.blocks.define(name, def);
        let id = RPG.blocks.id(name);
        A.ids[name] = id;
        if (id) A.byId[id] = info;
        return id;
    }
    function itemName(n, fallback) { return (RM.ITEMS[n] || {}).n || fallback; }
    function title(c) { return c.charAt(0).toUpperCase() + c.slice(1); }

    // Cobblemon's apricorn seeds: planted on dirt, grass or farmland they become the sapling
    A.seedIds = {};
    COLORS.forEach((c) => {
        let ref = RPG.items.define("rm_" + c + "_apricorn_seed", { name: title(c) + " Apricorn Seed", model: "ragnamon:rpg/item/apricorn_seeds/" + c + "_apricorn_seed", tab: "RagnaMon", maxStack: 64,
            onUseOnBlock: (p, x, y, z, face) => A.plantSeed(p, c, x, y, z, face) });
        A.seedIds[c] = "ragnarok_rpg:" + (RPG.items.id("rm_" + c + "_apricorn_seed") || ref);
    });
    reg("rm_apricorn_log", { kind: "log" }, { name: "Apricorn Log", model: MODEL + "apricorn_log", rotation: "axis", shape: "full", hardness: 2, sound: "wood", drops: "self" });
    reg("rm_apricorn_planks", { kind: "planks" }, { name: "Apricorn Planks", model: MODEL + "apricorn_planks", shape: "full", hardness: 2, sound: "wood", drops: "self" });
    reg("rm_apricorn_leaves", { kind: "leaves" }, { name: "Apricorn Leaves", model: MODEL + "apricorn_leaves", shape: "full", decor: true, renderType: "cutout",
        hardness: 0.2, sound: "azalea_leaves", drops: [{ item: "minecraft:stick", count: 1, chance: 0.05 }],
        onBreak: (p, x, y, z) => { if (p) RPG.schedule(1, () => A.dropLoose(p.dimension, x, y, z)); },
        // vanilla's persistent leaves: placed by a player, they never decay
        onPlace: (p, x, y, z) => { if (p) RPG.world.setBlockData(p.dimension, x, y, z, { p: 1 }); },
        onRandomTick: (dim, x, y, z) => A.leafTick(dim, x, y, z) });
    COLORS.forEach((c) => {
        let fruit = "rm_" + c + "_apricorn";
        reg("rm_" + c + "_apricorn_sapling", { kind: "sapling", color: c }, {
            name: title(c) + " Apricorn Sapling", model: MODEL + c + "_apricorn_sapling", shape: "plant", decor: true, renderType: "cutout",
            hardness: 0, sound: "grass", drops: [{ item: "rm_" + c + "_apricorn_seed", count: 1 }], support: ["#minecraft:dirt", "minecraft:farmland"],
            useWith: ["minecraft:bone_meal"],
            onUse: (p, x, y, z) => A.boneMeal(p, x, y, z),
            onRandomTick: (dim, x, y, z) => A.saplingTick(dim, x, y, z, c)
        });
        for (let age = 0; age <= 3; age++) {
            let ripe = age === 3;
            let def = {
                name: itemName(c + "_apricorn", title(c) + " Apricorn"), model: MODEL + (ripe ? c + "_apricorn" : "apricorn_stage_" + age),
                itemModel: "ragnamon:rpg/item/" + c + "_apricorn",
                rotation: "horizontal", decor: true, renderType: "cutout", hardness: 0.2, sound: "wood", collision: false,
                // Cobblemon's shapes, facing north here: the fruit hangs off the south side of its block
                shape: [[6.5 - age * 0.5, 8 - age * 1.5, 13 - age, 9.5 + age * 0.5, 11 + age * 0.5, 16]],
                drops: ripe ? [{ item: fruit, count: 1 }, { item: "rm_" + c + "_apricorn_seed", count: 1, chance: RM.CFG_APRICORN.get("saplingDropChance") }] : "none",
                onUse: ripe ? (p, x, y, z) => A.pick(p, x, y, z) : (p, x, y, z) => A.boneMeal(p, x, y, z)
            };
            if (!ripe) { def.onRandomTick = (dim, x, y, z) => A.ripenTick(dim, x, y, z); def.useWith = ["minecraft:bone_meal"]; }
            reg("rm_" + c + "_apricorn_" + age, { kind: "apricorn", color: c, age: age }, def);
        }
    });
    A.plantSeed = function (p, c, x, y, z, face) {
        if (face !== "up") return false;
        let dim = p.dimension, soil = RPG.world.getBlock(dim, x, y, z);
        if (soil !== "minecraft:farmland" && !RPG.tags.has("block", soil, "minecraft:dirt")) return false;
        if (!RPG.world.isReplaceable(dim, x, y + 1, z)) return false;
        RPG.world.setBlock(dim, x, y + 1, z, A.ids["rm_" + c + "_apricorn_sapling"]);
        if (p.getGameMode() !== "creative") p.takeItem("rm_" + c + "_apricorn_seed", 1);
        RPG.world.sound(dim, "minecraft:block.grass.place", x + 0.5, y + 1, z + 0.5, 1, 1);
        return true;
    };
    /** Vanilla's leaf decay: no apricorn log within six steps through leaves, and not placed by a player. */
    A.leafTick = function (dim, x, y, z) {
        if (!RM.CFG_APRICORN.get("leafDecay")) return;
        let d = RPG.world.getBlockData(dim, x, y, z);
        if (d && d.p) return;
        if (A.nearLog(dim, x, y, z, 6)) return;
        RPG.world.setBlock(dim, x, y, z, "minecraft:air");
        if (Math.random() < 0.05) RPG.world.dropItem(dim, x + 0.5, y + 0.5, z + 0.5, "minecraft:stick", 1);
        A.dropLoose(dim, x, y, z);
    };
    A.nearLog = function (dim, x, y, z, max) {
        let seen = {}, q = [[x, y, z, 0]], log = A.ids.rm_apricorn_log, lv = leavesId();
        seen[x + "," + y + "," + z] = 1;
        while (q.length) {
            let c = q.shift();
            if (c[3] >= max) continue;
            for (let k = 0; k < 6; k++) {
                let nx = c[0] + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = c[1] + (k === 2 ? 1 : k === 3 ? -1 : 0), nz = c[2] + (k === 4 ? 1 : k === 5 ? -1 : 0);
                let key = nx + "," + ny + "," + nz;
                if (seen[key]) continue;
                seen[key] = 1;
                let id = RPG.world.getBlock(dim, nx, ny, nz);
                if (id === log) return true;
                if (id === lv) q.push([nx, ny, nz, c[3] + 1]);
            }
        }
        return false;
    };
    RPG.tags.add("block", "minecraft:logs_that_burn", [A.ids.rm_apricorn_log]);
    RPG.tags.add("item", "minecraft:logs_that_burn", [A.ids.rm_apricorn_log]);
    RPG.tags.add("block", "minecraft:planks", [A.ids.rm_apricorn_planks]);
    RPG.tags.add("item", "minecraft:planks", [A.ids.rm_apricorn_planks]);
    RPG.tags.add("block", "minecraft:leaves", [A.ids.rm_apricorn_leaves]);
    RPG.tags.add("block", "minecraft:mineable/axe", [A.ids.rm_apricorn_log, A.ids.rm_apricorn_planks]);
    RPG.tags.add("block", "minecraft:mineable/hoe", [A.ids.rm_apricorn_leaves]);
    RPG.tags.add("item", "minecraft:saplings", COLORS.map((c) => A.ids["rm_" + c + "_apricorn_sapling"]));
    try { RPG.recipes.addShapeless("ragnamon:apricorn_planks", [A.ids.rm_apricorn_log], { id: A.ids.rm_apricorn_planks, count: 4 }); } catch (e) { RPG.log("[RagnaMon] apricorn planks recipe: " + e); }

    // ---------------------------------------------------------------- reading blocks
    /** {kind, color, age, facing} of the block at a spot, or null when it is not an apricorn tree block. */
    A.at = function (dim, x, y, z) {
        let st = RPG.world.getBlockState(dim, x, y, z) || "", i = st.indexOf("[");
        let id = i >= 0 ? st.slice(0, i) : st, info = A.byId[id];
        if (!info) return null;
        let f = /facing=(\w+)/.exec(st);
        return { kind: info.kind, color: info.color, age: info.age, facing: f ? f[1] : "north" };
    };
    function apricornId(c, age) { return A.ids["rm_" + c + "_apricorn_" + age]; }
    /** An apricorn hangs off the leaves in direction `toward` (Cobblemon's FACING). The model is made hanging off its
     *  south side and the engine turns it like vanilla (facing north = as made), so the block faces away from them. */
    A.place = function (dim, x, y, z, c, age, toward) {
        RPG.world.setBlock(dim, x, y, z, apricornId(c, age) + "[facing=" + OPP[toward] + "]");
    };
    function leavesId() { return A.ids.rm_apricorn_leaves; }

    // ---------------------------------------------------------------- apricorns
    A.ripenTick = function (dim, x, y, z) {
        let b = A.at(dim, x, y, z);
        if (!b || b.kind !== "apricorn" || b.age >= 3) return;
        if (!attached(dim, x, y, z, b)) { RPG.world.setBlock(dim, x, y, z, "minecraft:air"); return; }
        if (Math.random() < RM.CFG_APRICORN.get("ripenChance")) RPG.world.setBlock(dim, x, y, z, apricornId(b.color, b.age + 1) + "[facing=" + b.facing + "]");
    };
    function attached(dim, x, y, z, b) {
        let d = DIRS[OPP[b.facing]];
        return RPG.world.getBlock(dim, x + d[0], y, z + d[2]) === leavesId();
    }
    /** Picks a ripe apricorn: Cobblemon's harvest drops the loot and puts the block back to stage 0, facing kept. */
    A.pick = function (p, x, y, z) {
        let dim = p.dimension, b = A.at(dim, x, y, z);
        if (!b || b.kind !== "apricorn" || b.age < 3) return;
        RPG.world.setBlock(dim, x, y, z, apricornId(b.color, 0) + "[facing=" + b.facing + "]");
        RPG.world.dropItem(dim, x + 0.5, y + 0.4, z + 0.5, "rm_" + b.color + "_apricorn", 1);
        if (Math.random() < RM.CFG_APRICORN.get("saplingDropChance")) RPG.world.dropItem(dim, x + 0.5, y + 0.4, z + 0.5, A.seedIds[b.color], 1);
        RPG.world.sound(dim, "minecraft:block.wood.break", x + 0.5, y + 0.5, z + 0.5, 0.7, 1.2);
        RM.fire("apricornPicked", p, b.color);
    };
    /** Apricorns next to broken leaves fall (Cobblemon's canSurvive). */
    A.dropLoose = function (dim, x, y, z) {
        Object.keys(DIRS).forEach((k) => {
            let d = DIRS[k], ax = x + d[0], az = z + d[2], b = A.at(dim, ax, y, az);
            if (b && b.kind === "apricorn" && OPP[b.facing] === OPP[k] && !attached(dim, ax, y, az, b)) {
                RPG.world.setBlock(dim, ax, y, az, "minecraft:air");
                if (b.age === 3) RPG.world.dropItem(dim, ax + 0.5, y + 0.5, az + 0.5, "rm_" + b.color + "_apricorn", 1);
            }
        });
    };

    // ---------------------------------------------------------------- saplings and bone meal
    A.saplingTick = function (dim, x, y, z, c) {
        let l = RPG.world.light(dim, x, y + 1, z);
        if (l && l.combined < 9) return;
        if (Math.random() >= 1 / 7) return;
        A.advanceSapling(dim, x, y, z, c);
    };
    /** Vanilla's two sapling steps: the first is remembered in the block's data, the second grows the tree. */
    A.advanceSapling = function (dim, x, y, z, c) {
        let d = RPG.world.getBlockData(dim, x, y, z) || {};
        if (!d.stage) { RPG.world.setBlockData(dim, x, y, z, { stage: 1 }); return false; }
        return A.growTree(dim, x, y, z, c, false);
    };
    A.boneMeal = function (p, x, y, z) {
        let dim = p.dimension, b = A.at(dim, x, y, z);
        if (!b) return;
        if (b.kind === "apricorn" && b.age >= 3) return;
        if (p.getGameMode() !== "creative" && !p.takeItem("minecraft:bone_meal", 1)) return;
        RPG.world.particle(dim, "minecraft:happy_villager", x + 0.5, y + 0.5, z + 0.5, 8, 0.3, 0);
        if (b.kind === "sapling") { if (Math.random() < 0.45) A.advanceSapling(dim, x, y, z, b.color); }
        else RPG.world.setBlock(dim, x, y, z, apricornId(b.color, b.age + 1) + "[facing=" + b.facing + "]");
    };

    // ---------------------------------------------------------------- the tree (Cobblemon's ApricornTreeFeature)
    function clear(dim, x, y, z) {
        let id = RPG.world.getBlock(dim, x, y, z);
        return id === "minecraft:air" || id === "minecraft:cave_air" || id === leavesId() || /leaves$/.test(id) || id === "minecraft:short_grass" || id === "minecraft:grass" || id === "minecraft:tall_grass" || id === "minecraft:fern" || id === "minecraft:snow";
    }
    function air(dim, x, y, z) { let id = RPG.world.getBlock(dim, x, y, z); return id === "minecraft:air" || id === "minecraft:cave_air"; }
    function leaf(dim, x, y, z) { if (clear(dim, x, y, z)) RPG.world.setBlock(dim, x, y, z, leavesId()); }
    function rnd(n) { return Math.floor(Math.random() * n); }
    const CARD = ["north", "east", "south", "west"];

    /** Grows a tree with its trunk at (x, y, z). generating: apricorns start at a random stage (world generation).
     *  False when there is no room (the trunk and the two blocks above it must be clear) or no dirt below. */
    A.growTree = function (dim, x, y, z, c, generating) {
        if (!RPG.tags.has("block", RPG.world.getBlock(dim, x, y - 1, z), "minecraft:dirt") && RPG.world.getBlock(dim, x, y - 1, z) !== "minecraft:farmland") return false;
        for (let dy = 1; dy <= 6; dy++) if (!clear(dim, x, y + dy, z)) return false;
        let log = A.ids.rm_apricorn_log;
        for (let dy = 0; dy <= 4; dy++) RPG.world.setBlock(dim, x, y + dy, z, log + "[axis=y]");
        let spots = [];
        // layer one: a ring around the trunk, four high
        let l1 = y + 1;
        CARD.forEach((k) => { let d = DIRS[k]; for (let o = 0; o <= 3; o++) leaf(dim, x + d[0], l1 + o, z + d[2]); });
        let v = variation(x, l1, z);
        leaf(dim, v[0][0], v[0][1], v[0][2]); leaf(dim, v[1][0], v[1][1], v[1][2]);
        [[1, 1], [-1, -1], [1, -1], [-1, 1]].forEach((o) => { for (let k = 0; k <= 3; k++) leaf(dim, x + o[0], l1 + k, z + o[1]); });
        // layer two: two blocks out, where the apricorns hang
        let l2 = y + 2;
        CARD.forEach((k) => {
            let d = DIRS[k], lx = x + d[0] * 2, lz = z + d[2] * 2, s = [];
            leaf(dim, lx, l2, lz); s.push([OPP[k], lx + d[0], l2, lz + d[2]]);
            leaf(dim, lx, l2 + 1, lz); s.push([OPP[k], lx + d[0], l2 + 1, lz + d[2]]);
            spots.push(s);
        });
        [[1, 2], [-1, 2], [1, -2], [-2, 1], [2, 1], [-2, -1], [-1, -2], [2, -1]].forEach((o) => {
            let lx = x + o[0], lz = z + o[1], s = [];
            for (let h = 0; h <= 1; h++) {
                leaf(dim, lx, l2 + h, lz);
                CARD.forEach((k) => { let d = DIRS[k]; if (air(dim, lx + d[0], l2 + h, lz + d[2])) s.push([OPP[k], lx + d[0], l2 + h, lz + d[2]]); });
            }
            spots.push(s);
        });
        // the topper and layer four's random extensions
        leaf(dim, x, y + 5, z);
        CARD.forEach((k) => { let d = DIRS[k]; leaf(dim, x + d[0], y + 5, z + d[2]); });
        layerFour(x, y + 4, z).forEach((list) => list.forEach((b) => leaf(dim, b[0], b[1], b[2])));
        // up to eight apricorns, each in a different group of spots
        let groups = spots.filter((s) => s.length);
        for (let i = groups.length - 1; i > 0; i--) { let j = rnd(i + 1), t = groups[i]; groups[i] = groups[j]; groups[j] = t; }
        groups.slice(0, 8).forEach((s) => {
            let sp = s[rnd(s.length)], toward = sp[0], d = DIRS[toward];
            if (RPG.world.getBlock(dim, sp[1] + d[0], sp[2], sp[3] + d[2]) === leavesId() && air(dim, sp[1], sp[2], sp[3])) A.place(dim, sp[1], sp[2], sp[3], c, generating ? rnd(4) : 0, toward);
        });
        return true;
    };
    function variation(x, y, z) {
        let d = DIRS[CARD[rnd(4)]], p1 = [x + d[0] * 2, y, z + d[2] * 2], o = Math.random() < 0.5 ? -1 : 1;
        return [p1, d[0] === 0 ? [p1[0] + o, y, p1[2]] : [p1[0], y, p1[2] + o]];
    }
    function layerFour(x, y, z) {
        let out = [], left = CARD.slice(), n = 2 + rnd(2);
        for (let i = 0; i < n; i++) {
            let k = left.splice(rnd(left.length), 1)[0];
            let d = DIRS[k], p1 = [x + d[0] * 2, y, z + d[2] * 2], o = Math.random() < 0.5 ? -1 : 1;
            let p2 = d[0] === 0 ? [p1[0] + o, y, p1[2]] : [p1[0], y, p1[2] + o];
            out.push(rnd(3) === 0 ? [p1, p2] : [Math.random() < 0.5 ? p1 : p2]);
        }
        return out;
    }

    // ---------------------------------------------------------------- world generation
    A.densityAt = function (dim, x, y, z) {
        if (RPG.world.biomeIs(dim, x, y, z, "#ragnamon:has_feature/apricorns_dense")) return 1;
        if (RPG.world.biomeIs(dim, x, y, z, "#ragnamon:has_feature/apricorns_normal")) return 0.1;
        if (RPG.world.biomeIs(dim, x, y, z, "#ragnamon:has_feature/apricorns_sparse")) return 0.01;
        return 0;
    };
    RPG.on("chunkLoad", (dim, cx, cz, isNew) => {
        if (!isNew || !RM.CFG_APRICORN.get("generateTrees")) return;
        if (Math.random() >= 1 / 8) return;                                   // Cobblemon's rarity_filter chance 8
        // inside the chunk by the tree's reach (three blocks, apricorns included), so it never touches an unloaded neighbour
        let x = cx * 16 + 3 + rnd(10), z = cz * 16 + 3 + rnd(10);
        let y = RPG.world.surfaceY(dim, x, z);
        if (y < -9000) return;
        let dens = A.densityAt(dim, x, y, z);
        if (!dens || Math.random() > dens * RM.CFG_APRICORN.get("baseApricornTreeGenerationChance")) return;
        if (!clear(dim, x, y, z)) return;
        A.growTree(dim, x, y, z, COLORS[rnd(COLORS.length)], true);
    }, { dimensions: ["minecraft:overworld"] });
})();
