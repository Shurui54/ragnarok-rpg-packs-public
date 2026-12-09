// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - fossils (Cobblemon's fossil items, Fossil Analyzer, Restoration Tank, Monitor and FossilMultiblockStructure)
// =====================================================================================
//  The machine is Cobblemon's three blocks: a Monitor on top of a Fossil Analyzer, and a Restoration Tank beside the
//  analyzer. Right-click any of them: a fossil goes into the analyzer (up to three; the two-fossil Galar species
//  take a pair), an empty hand takes the last one back, and natural materials (food, plants, berries...: Cobblemon's
//  list with its values) fill the tank to 128. With a fossil that makes something and a full tank the machine runs
//  for 12 minutes, the monitor showing its progress. Then the trainer who put the fossil in has five minutes to
//  claim it with a Poke Ball (anyone may after that): a level 1 Pokemon caught in that ball, shiny one time in 100.
//  Breaking the machine while it holds a revived Pokemon lets it out wild.
//  Fossils come from brushing suspicious sand and gravel (vanilla's archaeology loot gets a chance at one; Cobblemon
//  places its own fossil structures, not ported).
// =====================================================================================

RM.CFG_FOSSIL = RPG.config.define("ragnamon_fossils", {
    fossilMachineShinyChance: { default: 100, min: 1, max: 100000, comment: "One revived Pokemon in this many is shiny (Cobblemon: 100)" },
    maxInsertedFossilItems: { default: 2, min: 0, max: 8, comment: "Cobblemon's maxInsertedFossilItems: a fossil goes in while fewer than this many plus one are inside" },
    archaeologyFossilChance: { default: 0.2, min: 0, max: 1, comment: "Chance brushing suspicious sand or gravel gives a fossil instead of its usual find" }
});

RM.fossils = {};
(function () {
    const F = RM.fossils;
    let data = null;
    try { data = RPG.files.readFrom("ragnamon", "ragnamon/fossils.json"); } catch (e) { data = null; }
    if (!data) { try { data = RPG.files.read("ragnamon/fossils.json"); } catch (e2) { data = null; } }
    data = data || {};
    F.RECIPES = data.fossils || {};
    F.MATERIALS = data.materials || [];
    const MATERIAL_TO_START = 128, TIME_TO_TAKE = 1200 * 12, TIME_PER_STAGE = TIME_TO_TAKE / 8, PROTECTION_TIME = 1200 * 5;
    F.TIME_TO_TAKE = TIME_TO_TAKE;
    const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    const NAMES = { old_amber_fossil: "Old Amber Fossil", fossilized_bird: "Fossilized Bird", fossilized_dino: "Fossilized Dino",
        fossilized_drake: "Fossilized Drake", fossilized_fish: "Fossilized Fish" };
    function title(s) { return s.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" "); }

    // ---------------------------------------------------------------- fossil items
    F.ITEMS = {};
    F.KINDS = [];
    Object.keys(F.RECIPES).forEach((r) => F.RECIPES[r].forEach((f) => { if (F.KINDS.indexOf(f) < 0) F.KINDS.push(f); }));
    F.KINDS.sort();
    F.KINDS.forEach((f) => {
        RPG.items.define("rm_" + f, { name: NAMES[f] || title(f), model: "ragnamon:rpg/item/fossils/" + f, tab: "RagnaMon", maxStack: 64,
            lore: ["&7Put it in a Fossil Analyzer to revive the Pokemon it holds."] });
        F.ITEMS[f] = "ragnarok_rpg:" + (RPG.items.id("rm_" + f) || "rm_" + f);
        RM.ITEM_IDS[f] = F.ITEMS[f];
    });
    F.kindOf = function (itemId) { return F.KINDS.find((k) => F.ITEMS[k] === itemId) || null; };
    /** Cobblemon's Fossils.getFossilByItemStacks: the species whose fossils are exactly these. */
    F.result = function (list) {
        let key = list.slice().sort().join(",");
        return Object.keys(F.RECIPES).find((r) => F.RECIPES[r].slice().sort().join(",") === key) || null;
    };

    // ---------------------------------------------------------------- the blocks
    const M = "ragnamon:rpg/block/";
    function def(name, d) { RPG.blocks.define(name, d); return RPG.blocks.id(name); }
    F.ids = {};
    F.ids.analyzer = def("rm_fossil_analyzer", { name: "Fossil Analyzer", model: M + "fossil_analyzer", rotation: "horizontal", hardness: 2, sound: "metal",
        shape: "full", drops: "self", blockEntity: { tickInterval: 20, onTick: (be) => F.tick(be) },
        onUse: (p, x, y, z) => F.use(p, x, y, z), onBreak: (p, x, y, z) => F.broken(p, x, y, z) });
    F.ids.tank = def("rm_restoration_tank", { name: "Restoration Tank", model: M + "restoration_tank", rotation: "horizontal", hardness: 2, sound: "glass",
        shape: [1, 0, 1, 15, 32, 15], renderType: "translucent", drops: "self", light: 4,
        onUse: (p, x, y, z) => F.use(p, x, y, z) });
    F.ids.monitor = def("rm_monitor", { name: "Monitor", model: M + "monitor", rotation: "horizontal", hardness: 2, sound: "metal", shape: "full", drops: "self",
        onUse: (p, x, y, z) => F.use(p, x, y, z) });
    F.ids.screens = [];
    for (let i = 0; i <= 8; i++) {
        F.ids.screens.push(def("rm_monitor_scanning_" + i, { name: "Monitor", model: M + "monitor_scanning_" + i, rotation: "horizontal", hardness: 2, sound: "metal",
            shape: "full", drops: [{ item: "rm_monitor", count: 1 }], itemModel: M + "monitor", light: 6, onUse: (p, x, y, z) => F.use(p, x, y, z) }));
    }
    const MONITORS = [F.ids.monitor].concat(F.ids.screens);
    RPG.tags.add("block", "minecraft:mineable/pickaxe", [F.ids.analyzer, F.ids.tank].concat(MONITORS).filter(Boolean));
    try {
        RPG.recipes.addShaped("ragnamon:monitor", ["III", "CGC", "IRI"], { I: "minecraft:iron_ingot", C: "minecraft:copper_ingot", G: "minecraft:glass", R: "minecraft:redstone_torch" }, F.ids.monitor);
        RPG.recipes.addShaped("ragnamon:fossil_analyzer", ["DAD", "IGI", "DRD"], { I: "minecraft:iron_ingot", D: "minecraft:cobbled_deepslate", G: "minecraft:glass",
            R: "minecraft:redstone", A: "minecraft:amethyst_shard" }, F.ids.analyzer);
        RPG.recipes.addShaped("ragnamon:restoration_tank", ["III", "GRG", "GCG"], { I: "minecraft:iron_ingot", G: "minecraft:glass", R: RM.ITEM_IDS.revive || "minecraft:golden_apple",
            C: "minecraft:composter" }, F.ids.tank);
    } catch (e) { RPG.log("[RagnaMon] fossil machine recipes: " + e); }

    // ---------------------------------------------------------------- the structure (Cobblemon's FossilMultiblockBuilder)
    function facing(dim, x, y, z) { let m = /facing=(\w+)/.exec(RPG.world.getBlockState(dim, x, y, z) || ""); return m ? m[1] : "north"; }
    /** The machine a block belongs to: {analyzer, monitor, tank} positions, or null when it is not complete. */
    F.structure = function (dim, x, y, z) {
        let id = RPG.world.getBlock(dim, x, y, z), an = null;
        if (id === F.ids.analyzer) an = [x, y, z];
        else if (MONITORS.indexOf(id) >= 0) an = RPG.world.getBlock(dim, x, y - 1, z) === F.ids.analyzer ? [x, y - 1, z] : null;
        else if (id === F.ids.tank) {
            for (let i = 0; i < 4 && !an; i++) { let d = DIRS[i]; if (RPG.world.getBlock(dim, x + d[0], y, z + d[1]) === F.ids.analyzer) an = [x + d[0], y, z + d[1]]; }
        }
        if (!an) return null;
        if (MONITORS.indexOf(RPG.world.getBlock(dim, an[0], an[1] + 1, an[2])) < 0) return null;
        let tank = null;
        for (let i = 0; i < 4 && !tank; i++) { let d = DIRS[i]; if (RPG.world.getBlock(dim, an[0] + d[0], an[1], an[2] + d[1]) === F.ids.tank) tank = [an[0] + d[0], an[1], an[2] + d[1]]; }
        if (!tank) return null;
        return { dim: dim, analyzer: an, monitor: [an[0], an[1] + 1, an[2]], tank: tank };
    };
    function stateOf(be) {
        let d = be.data || {};
        if (!Array.isArray(d.f)) d.f = [];
        if (d.om === undefined) d.om = 0;
        if (d.t === undefined) d.t = -1;
        if (d.pt === undefined) d.pt = -1;
        return d;
    }
    F.state = function (dim, x, y, z) {
        let s = F.structure(dim, x, y, z);
        if (!s) return null;
        let be = RPG.blocks.entityAt(dim, s.analyzer[0], s.analyzer[1], s.analyzer[2]);
        return be && be.valid ? { s: s, be: be, d: stateOf(be) } : null;
    };
    function screen(s, d) {
        let m = s.monitor, f = facing(s.dim, m[0], m[1], m[2]), id;
        if (d.pt > 0 || d.c) id = F.ids.screens[8];
        else if (d.t <= 0) id = F.ids.monitor;
        else id = F.ids.screens[Math.max(0, Math.min(8, Math.floor((TIME_TO_TAKE - d.t) / TIME_PER_STAGE)))];
        if (id && RPG.world.getBlock(s.dim, m[0], m[1], m[2]) !== id) RPG.world.setBlock(s.dim, m[0], m[1], m[2], id + "[facing=" + f + "]");
    }
    const running = (d) => d.t > 0;

    // ---------------------------------------------------------------- natural materials (Cobblemon's NaturalMaterials)
    function inTag(itemId, tag) {
        let m = /^ragnamon:(\w+)$/.exec(tag);
        if (m) {
            let k = RM.items.idOf(itemId), it = k ? RM.ITEMS[k] : null;
            if (!it) return false;
            if (m[1] === "berries") return it.c === "berry";
            if (m[1] === "apricorns") return it.c === "apricorn";
            if (m[1] === "mints" || m[1] === "mint_leaves") return it.c === "mint";
            return false;
        }
        if (RPG.tags.has("item", itemId, tag)) return true;
        let c = /^c:(.+)$/.exec(tag);
        return !!c && RPG.tags.has("item", itemId, "forge:" + c[1]);
    }
    /** {n, r} for an item that fills the tank, or null. */
    F.material = function (itemId) {
        for (let i = 0; i < F.MATERIALS.length; i++) {
            let e = F.MATERIALS[i];
            if (e.i) {
                let want = e.i.indexOf("ragnamon:") === 0 ? RM.ITEM_IDS[e.i.slice(9)] : e.i;
                if (want && want === itemId) return e;
            } else if (e.t && inTag(itemId, e.t)) return e;
        }
        return null;
    };

    // ---------------------------------------------------------------- using it (Cobblemon's useWithoutItem)
    function sound(s, snd) { RPG.world.sound(s.dim, snd, s.tank[0] + 0.5, s.tank[1] + 1, s.tank[2] + 0.5, 0.8, 1); }
    F.use = function (p, x, y, z) {
        let dim = p.dimension, st = F.state(dim, x, y, z);
        if (!st) { RM.msg(p, "&7A fossil machine is a &fMonitor &7on top of a &fFossil Analyzer&7, with a &fRestoration Tank &7beside the analyzer."); return; }
        let s = st.s, be = st.be, d = st.d, held = p.getHeldItem() || "minecraft:air";
        let creative = p.getGameMode() === "creative";
        let ballId = RM.items.idOf(held);
        if (ballId && (RM.ITEMS[ballId] || {}).c === "ball") {
            if (d.c) {
                if (d.o && d.pt > 0 && d.o !== p.uuid) { p.actionbar("&cThis Pokemon belongs to " + (d.on || "someone else") + " for a few more minutes."); return; }
                if (!creative) p.takeItem("rm_" + ballId, 1);
                F.claim(p, s, be, d, ballId);
                return;
            }
        }
        if (held === "minecraft:air") {
            if (!running(d) && !d.c && d.f.length) {
                let f = d.f.pop();
                p.giveItem("rm_" + f, 1);
                d.r = d.f.length ? F.result(d.f) : null;
                be.data = d;
                sound(s, "minecraft:block.iron_trapdoor.open");
            } else F.status(p, d);
            return;
        }
        let kind = F.kindOf(held);
        if (kind) {
            if (running(d) || d.c) { F.status(p, d); return; }
            if (d.f.length > RM.CFG_FOSSIL.get("maxInsertedFossilItems")) { p.actionbar("&cThe analyzer is full."); return; }
            if (!creative) p.takeItem("rm_" + kind, 1);
            d.o = p.uuid; d.on = p.name;
            d.f.push(kind);
            d.r = F.result(d.f);
            be.data = d;
            sound(s, "minecraft:block.iron_trapdoor.close");
            p.actionbar(d.r ? "&aThe analyzer found " + ((RM.species(d.r) || {}).n || d.r) + "'s DNA." : "&7The analyzer can't make anything from this yet.");
            return;
        }
        let mat = F.material(held);
        if (mat) {
            if (running(d) || d.c || d.om >= MATERIAL_TO_START) { F.status(p, d); return; }
            if (mat.n <= 0 && d.om === 0) return;
            d.om = Math.max(0, Math.min(MATERIAL_TO_START, d.om + mat.n));
            if (!creative) { p.takeItem(held, 1); if (mat.r) p.giveItem(mat.r, 1); }
            be.data = d;
            RPG.world.sound(dim, "minecraft:block.composter.fill", s.tank[0] + 0.5, s.tank[1] + 1, s.tank[2] + 0.5, 0.8, 1);
            p.actionbar("&aTank: &f" + d.om + "&7/" + MATERIAL_TO_START);
            return;
        }
        F.status(p, d);
    };
    F.status = function (p, d) {
        if (d.c) p.actionbar("&a" + ((RM.species(d.r) || {}).n || d.r) + " is ready: use a Poke Ball on the machine.");
        else if (running(d)) p.actionbar("&bReviving " + ((RM.species(d.r) || {}).n || d.r) + "... &f" + Math.ceil(d.t / 1200) + " min left");
        else p.actionbar("&7Fossils: &f" + (d.f.length ? d.f.map((f) => NAMES[f] || title(f)).join(", ") : "none") + " &7- Tank: &f" + d.om + "&7/" + MATERIAL_TO_START);
    };
    /** Catches the revived Pokemon in the ball. */
    F.claim = function (p, s, be, d, ballId) {
        let mon = RM.mon.create(d.r, 1, { ball: ballId });
        if (mon) {
            if (!mon.sh && Math.random() * RM.CFG_FOSSIL.get("fossilMachineShinyChance") < 1) mon.sh = true;
            mon.ot = p.uuid; mon.otn = p.name;
            mon.met = { lv: 1, dim: p.dimension, t: Date.now(), fossil: true };
            if (RM.fire("fossilRevived", p, mon) !== false) {
                let where = RM.store.add(p, mon);
                if (where) {
                    RM.store.catch(p, mon.sp);
                    RM.msg(p, "&a" + RM.mon.name(mon) + (mon.sh ? " &e(shiny!)" : "") + " &awas revived" + (where.where === "pc" ? " &7(sent to your PC)" : "") + "&a!");
                    p.playSound("ragnamon:poke_ball.send_out", 1, 1);
                }
            }
        }
        d.c = false; d.o = null; d.on = null; d.pt = -1; d.r = d.f.length ? F.result(d.f) : null;
        be.data = d;
        screen(s, d);
    };

    // ---------------------------------------------------------------- running (Cobblemon's tick)
    F.tick = function (be) {
        let dim = be.dimension, s = F.structure(dim, be.x, be.y, be.z);
        let d = stateOf(be), changed = false, step = 20;
        if (d.pt > 0) { d.pt = Math.max(0, d.pt - step); changed = true; }
        if (d.pt === 0) { d.pt = -1; d.o = null; d.on = null; if (s) sound(s, "minecraft:block.note_block.chime"); }
        if (!d.c) {
            if (d.t === -1 && d.om >= MATERIAL_TO_START && d.r && s) {
                d.t = TIME_TO_TAKE; changed = true;
                sound(s, "minecraft:block.beacon.activate");
            } else if (d.t > 0) {
                if (!s) { d.t = -1; changed = true; }   // taken apart while running: it stops (the fossils stay inside)
                else {
                    d.t = Math.max(0, d.t - step); changed = true;
                    if (d.t === 0) {
                        sound(s, "minecraft:block.beacon.power_select");
                        d.f = []; d.c = true; d.t = -1; d.om = 0;
                        if (d.o) d.pt = PROTECTION_TIME;
                    } else if (Math.random() < 0.3) RPG.world.particle(dim, "minecraft:bubble_pop", s.tank[0] + 0.5, s.tank[1] + 1.2, s.tank[2] + 0.5, 4, 0.2, 0.01);
                }
            }
        }
        if (s) screen(s, d);
        if (changed) be.data = d;
    };
    /** Test and admin helper: runs the machine's clock forward. */
    F.advance = function (dim, x, y, z, ticks) {
        let st = F.state(dim, x, y, z);
        if (!st) return false;
        for (let n = 0; n < ticks; n += 20) F.tick(st.be);
        return true;
    };

    F.broken = function (p, x, y, z) {
        let dim = p ? p.dimension : "minecraft:overworld";
        let be = RPG.blocks.entityAt(dim, x, y, z);
        if (!be || !be.valid) return;
        let d = stateOf(be);
        if (d.t === -1 || d.t >= 20) d.f.forEach((f) => RPG.world.dropItem(dim, x + 0.5, y + 0.5, z + 0.5, "rm_" + f, 1));
        if (d.c && d.r) {
            let mon = RM.mon.create(d.r, 1, {});
            if (mon) RM.world.spawn(dim, x + 0.5, y + 1, z + 0.5, mon, null);
        }
        be.data = { f: [], om: 0, t: -1, pt: -1 };
    };

    // ---------------------------------------------------------------- where fossils come from
    try {
        RPG.loot.modify("minecraft:archaeology/*", { fn: (ctx, items) => {
            if (Math.random() >= RM.CFG_FOSSIL.get("archaeologyFossilChance") || !F.KINDS.length) return;
            return [{ id: F.ITEMS[RM.pick(F.KINDS)], count: 1 }];
        } });
    } catch (e) { RPG.log("[RagnaMon] fossil archaeology loot: " + e); }
})();
