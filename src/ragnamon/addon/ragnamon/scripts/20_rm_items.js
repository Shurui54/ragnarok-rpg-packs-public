// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - items: Poke Balls, medicine, candies, evolution and held items, berries, mints
// =====================================================================================
//  Every item is a toolkit script item named "rm_<cobblemon id>" ("rm_poke_ball", "rm_potion")
//  drawn with Cobblemon's own texture. Balls are thrown (right-click, or from a dispenser);
//  the rest are used on a party Pokemon (right-click opens the party picker) or given to one
//  to hold (party screen: Give item).
// =====================================================================================

RM.items = {};
RM.ITEM_IDS = {};   // cobblemon id -> full registry id ("ragnarok_rpg:item_0123")
(function () {
    const I = RM.items;

    // what medicine / candies / mints / berries do (Cobblemon's values)
    I.EFFECTS = {
        potion: { heal: 20 }, super_potion: { heal: 60 }, hyper_potion: { heal: 120 }, max_potion: { heal: "full" },
        full_restore: { heal: "full", cure: "all" }, revive: { revive: 0.5 }, max_revive: { revive: 1 },
        antidote: { cure: ["psn", "tox"] }, paralyze_heal: { cure: ["par"] }, burn_heal: { cure: ["brn"] }, ice_heal: { cure: ["frz"] },
        awakening: { cure: ["slp"] }, full_heal: { cure: "all" }, heal_powder: { cure: "all", fr: -5 },
        energy_root: { heal: 80, fr: -10 }, revival_herb: { revive: 1, fr: -15 }, remedy: { heal: 20, fr: -5 },
        fine_remedy: { heal: 60, fr: -5 }, superb_remedy: { heal: 120, fr: -5 },
        ether: { pp: 10, one: true }, max_ether: { pp: "full", one: true }, elixir: { pp: 10 }, max_elixir: { pp: "full" },
        hp_up: { ev: 0 }, protein: { ev: 1 }, iron: { ev: 2 }, calcium: { ev: 3 }, zinc: { ev: 4 }, carbos: { ev: 5 },
        pp_up: { ppup: 1 }, pp_max: { ppup: 3 },
        rare_candy: { level: 1 }, exp_candy_xs: { xp: 100 }, exp_candy_s: { xp: 800 }, exp_candy_m: { xp: 3000 },
        exp_candy_l: { xp: 10000 }, exp_candy_xl: { xp: 30000 },
        ability_capsule: { ability: "normal" }, ability_patch: { ability: "hidden" },
        oran_berry: { heal: 10, held: true }, sitrus_berry: { heal: 0.25, held: true }, lum_berry: { cure: "all", held: true },
        cheri_berry: { cure: ["par"], held: true }, chesto_berry: { cure: ["slp"], held: true }, pecha_berry: { cure: ["psn", "tox"], held: true },
        rawst_berry: { cure: ["brn"], held: true }, aspear_berry: { cure: ["frz"], held: true }, leppa_berry: { pp: 10, one: true, held: true },
        persim_berry: { held: true }
    };
    RM.NATURE_LIST.forEach((n) => { I.EFFECTS[n + "_mint"] = { mint: n }; });

    I.name = function (id) { return (RM.ITEMS[id] || {}).n || id; };
    I.full = function (id) { return RM.ITEM_IDS[id] || null; };
    /** "rm:x" / "ragnamon:x" / "cobblemon:x" -> the script item name, "minecraft:..." as it is. */
    RM.itemRef = function (ref) {
        ref = String(ref || "");
        let m = /^(?:rm|ragnamon|cobblemon):(.+)$/.exec(ref);
        if (m) return RM.ITEMS[m[1]] ? "rm_" + m[1] : null;
        return ref;
    };
    /** The cobblemon id of a stack's item ("poke_ball"), or null when it isn't a RagnaMon item. */
    I.idOf = function (fullId) {
        if (!fullId) return null;
        if (!I._rev) { I._rev = {}; Object.keys(RM.ITEM_IDS).forEach((k) => { I._rev[RM.ITEM_IDS[k]] = k; }); }
        return I._rev[fullId] || null;
    };

    function define(id, def) {
        let it = RM.ITEMS[id];
        def.name = def.name || it.n;
        def.model = def.model || it.m;
        def.tab = "RagnaMon";
        if (it.tip && !def.lore) def.lore = "&7" + it.tip;
        let ref = def._throw ? RPG.items.throwable("rm_" + id, def, def._throw) : RPG.items.define("rm_" + id, def);
        delete def._throw;
        RM.ITEM_IDS[id] = "ragnarok_rpg:" + (RPG.items.id("rm_" + id) || ref);
    }

    Object.keys(RM.ITEMS).forEach((id) => {
        let it = RM.ITEMS[id];
        if (it.c === "ball") {
            let ball = RM.BALLS[id] || {};
            define(id, { type: "consumable", maxStack: 64, _throw: {
                speed: 1.5 * (ball.power || 1), gravity: 0.03 * (ball.power && ball.power > 1 ? 0.5 : 1), damage: 0, sound: "ragnamon:poke_ball.throw",
                onHit: (owner, target, x, y, z, proj) => { RM.capture.onBallHit(owner, target, id, x, y, z, proj); }
            } });
        } else if (it.c === "key") {
            // key items (07_rm_gimmicks.js): right-click registers it; carrying it works too
            define(id, { type: "consumable", maxStack: 1, consume: false, onUse: (p) => { RM.gimmicks.use(p, id); return false; } });
        } else if (it.c === "block") {
            return;   // placed blocks, defined in 55_rm_machines.js
        } else {
            let fx = I.EFFECTS[id];
            let usable = !!fx || it.c === "evolution" || it.c === "held" || it.c === "berry";
            let def = { type: it.c === "held" ? "accessory" : "consumable", maxStack: it.c === "held" ? 1 : 64, consume: false,
                onUse: usable ? (p) => { I.openPicker(p, id); return false; } : undefined };
            // berries plant on farmland (57_rm_berries.js); anywhere else they are used as usual
            if (it.c === "berry") def.onUseOnBlock = (p, x, y, z, face) => (RM.berries && RM.berries.DATA[id] ? RM.berries.plant(p, id, x, y, z, face) : false);
            define(id, def);
        }
    });

    // ---- the party picker: use an item on a party Pokemon ----
    I.openPicker = function (p, id) {
        let party = RM.store.party(p);
        if (!party.length) { RM.msg(p, "&cYou don't have any Pokemon."); return; }
        if (RM.battle && RM.battle.of(p)) { RM.msg(p, "&7Use items from the battle menu's Bag."); return; }
        RPG.net.send(p, "rm_pick", { item: id, name: I.name(id), party: party.map((m) => RM.mon.view(m, false)),
            moves: !!(I.EFFECTS[id] && (I.EFFECTS[id].one || I.EFFECTS[id].ppup)) });
    };
    RPG.net.on("rm_pick", (p, d) => {
        if (!d || !d.item || !d.u) return;
        let id = String(d.item);
        if (p.countItem("rm_" + id) < 1 && p.getGameMode() !== "creative") { RM.msg(p, "&cYou don't have that item any more."); return; }
        let found = RM.store.find(p, String(d.u));
        if (!found || found.where !== "party") return;
        let mon = found.mon;
        let r = I.apply(p, mon, id, d.move === undefined ? -1 : d.move | 0, null);
        if (!r.ok) { RM.msg(p, "&c" + (r.msg || "It won't have any effect.")); return; }
        if (r.consume !== false && p.getGameMode() !== "creative") p.takeItem("rm_" + id, 1);
        if (!r.evolved) RM.store.save(p, mon);
        if (r.msg) RM.msg(p, r.msg);
        p.playSound("ragnamon:item.use", 0.6, 1);
        RM.store.dirty(p);
        if (RM.out) RM.out.refresh(p, mon);
    });

    /**
     * Applies an item to a Pokemon (outside battle, or from the battle Bag when bp is given). Returns
     * {ok, msg, consume, evolved}. moveIdx: the move an Ether / PP Up works on (-1: the one that needs it most).
     */
    I.apply = function (p, mon, id, moveIdx, bp) {
        let it = RM.ITEMS[id] || {}, fx = I.EFFECTS[id], name = RM.mon.name(mon), max = RM.mon.maxHp(mon);
        if (it.c === "evolution" && (!fx || !fx.held)) {
            let evo = RM.evo ? RM.evo.byItem(p, mon, id) : null;
            if (evo) { RM.evo.evolve(p, mon, evo); return { ok: true, evolved: true, consume: true, msg: "" }; }
            if (bp) return { ok: false };
            return I.give(p, mon, id);
        }
        if (!fx) return bp ? { ok: false } : I.give(p, mon, id);
        let did = false, msgs = [];
        let fainted = mon.hp <= 0;
        if (fx.revive) {
            if (!fainted) return { ok: false };
            mon.hp = Math.max(1, Math.floor(max * fx.revive)); delete mon.ft; did = true; msgs.push(name + " was revived!");
        } else if (fainted && (fx.heal || fx.cure || fx.pp || fx.level || fx.xp)) {
            if (!fx.level && !fx.xp) return { ok: false };
        }
        if (fx.heal && !fainted && mon.hp < max) {
            let amt = fx.heal === "full" ? max : fx.heal < 1 ? Math.floor(max * fx.heal) : fx.heal;
            let before = mon.hp; mon.hp = Math.min(max, mon.hp + amt); did = true;
            msgs.push(name + " recovered " + (mon.hp - before) + " HP.");
        }
        if (fx.cure && mon.st && !fainted && (fx.cure === "all" || fx.cure.indexOf(mon.st) >= 0)) {
            mon.st = null; mon.slp = 0; did = true; msgs.push(name + " was cured.");
            if (bp) { bp.st = null; bp.slp = 0; }
        }
        if (fx.pp) {
            let list = fx.one ? [moveIdx >= 0 ? mon.mv[moveIdx] : mon.mv.slice().sort((a, b) => a.pp / RM.mon.maxPp(a) - b.pp / RM.mon.maxPp(b))[0]] : mon.mv;
            list.forEach((m) => { if (!m) return; let mp = RM.mon.maxPp(m); if (m.pp < mp) { m.pp = fx.pp === "full" ? mp : Math.min(mp, m.pp + fx.pp); did = true; } });
            if (did) msgs.push(name + "'s PP was restored.");
        }
        if (fx.ppup !== undefined) {
            let m = moveIdx >= 0 ? mon.mv[moveIdx] : mon.mv.slice().sort((a, b) => (a.ups || 0) - (b.ups || 0))[0];
            if (m && (m.ups || 0) < 3) { let before = RM.mon.maxPp(m); m.ups = Math.min(3, (m.ups || 0) + fx.ppup); m.pp += RM.mon.maxPp(m) - before; did = true; msgs.push(name + "'s " + (RM.move(m.id) || {}).n + " PP rose."); }
        }
        if (fx.ev !== undefined) {
            let total = mon.ev.reduce((a, b) => a + b, 0);
            if (mon.ev[fx.ev] < 252 && total < 510) { let add = Math.min(10, 252 - mon.ev[fx.ev], 510 - total); mon.ev[fx.ev] += add; did = true; RM.mon.friendship(mon, 2); msgs.push(name + "'s " + RM.STAT_NAMES[RM.STATS[fx.ev]] + " rose."); }
        }
        if (fx.level && !bp) {
            if (mon.lv >= RM.cfg("maxPokemonLevel", 100)) return { ok: false };
            let sp = RM.speciesOf(mon);
            let r = RM.mon.gainXp(mon, RM.expForLevel(sp.g, mon.lv + 1) - mon.xp, p);
            did = true; msgs.push(name + " grew to level " + mon.lv + "!");
            RM.evo && RM.evo.afterLevel(p, mon, r);
        }
        if (fx.xp && !bp) {
            if (mon.lv >= RM.cfg("maxPokemonLevel", 100)) return { ok: false };
            let before = mon.lv, r = RM.mon.gainXp(mon, fx.xp, p);
            did = true; msgs.push(name + " gained " + fx.xp + " Exp. Points" + (mon.lv > before ? " and grew to level " + mon.lv + "!" : "."));
            RM.evo && RM.evo.afterLevel(p, mon, r);
        }
        if (fx.mint && !bp) { if (mon.mint === fx.mint || !mon.mint && mon.nat === fx.mint) return { ok: false }; mon.mint = fx.mint; did = true; msgs.push(name + "'s stats changed like a " + fx.mint.charAt(0).toUpperCase() + fx.mint.slice(1) + " nature."); }
        if (fx.ability && !bp) {
            let sp = RM.speciesOf(mon), normal = sp.ab.filter((a) => a.indexOf(":") < 0), hid = sp.ab.filter((a) => a.indexOf("h:") === 0).map((a) => a.slice(2));
            let next = fx.ability === "hidden" ? hid[0] : normal.filter((a) => a !== mon.ab)[0];
            if (!next || next === mon.ab || fx.ability === "normal" && normal.indexOf(mon.ab) < 0) return { ok: false };
            mon.ab = next; did = true; msgs.push(name + "'s ability became " + RM.abilityName(next) + ".");
        }
        if (fx.fr && did) RM.mon.friendship(mon, fx.fr);
        if (!did) {
            if (fx.held && !bp) return I.give(p, mon, id);
            return { ok: false };
        }
        RM.fire("heal", p, mon, id);
        return { ok: true, msg: "&a" + msgs.join(" ") };
    };

    /** Gives a Pokemon an item to hold (the one it held comes back). */
    I.give = function (p, mon, id) {
        let old = mon.held;
        if (old === id) return { ok: false, msg: RM.mon.name(mon) + " is already holding that." };
        mon.held = id;
        if (old) p.giveItem("rm_" + old, 1);
        return { ok: true, msg: "&a" + RM.mon.name(mon) + " is now holding " + I.name(id) + "." };
    };
    I.take = function (p, mon) {
        if (!mon.held) return false;
        p.giveItem("rm_" + mon.held, 1);
        delete mon.held;
        return true;
    };

    // ---- tags and recipes (Cobblemon's) ----
    function compat(tag) {
        // Cobblemon's 1.21 "c:" tags: a RagnaMon tag holding Forge's, Fabric's and the vanilla item
        let pathName = tag.slice(3), parts = pathName.split("/"), vanilla = [];
        if (parts[0] === "ingots") vanilla.push("minecraft:" + parts[1] + "_ingot");
        else if (parts[0] === "nuggets") vanilla.push("minecraft:" + parts[1] + "_nugget");
        else if (parts[0] === "gems") vanilla.push("minecraft:" + parts[1]);
        else if (parts[0] === "dusts") vanilla.push("minecraft:" + parts[1] + (parts[1] === "glowstone" ? "_dust" : ""));
        else if (parts[0] === "storage_blocks") vanilla.push("minecraft:" + parts[1] + "_block");
        else if (parts[0] === "rods" && parts[1] === "wooden") vanilla.push("minecraft:stick");
        else if (parts[0] === "rods" && parts[1] === "blaze") vanilla.push("minecraft:blaze_rod");
        else if (parts[0] === "slime_balls" || parts[0] === "slimeballs") vanilla.push("minecraft:slime_ball");
        else if (parts[0] === "strings" || parts[0] === "string") vanilla.push("minecraft:string");
        else if (parts[0] === "leathers") vanilla.push("minecraft:leather");
        else if (parts[0] === "feathers") vanilla.push("minecraft:feather");
        else if (parts[0] === "eggs") vanilla.push("minecraft:egg");
        else if (parts[0] === "gunpowders") vanilla.push("minecraft:gunpowder");
        else if (parts[0] === "bones") vanilla.push("minecraft:bone");
        else if (parts[0] === "ender_pearls") vanilla.push("minecraft:ender_pearl");
        else if (parts[0] === "chests") vanilla.push("minecraft:chest");
        else if (parts[0] === "glass_blocks") vanilla.push("minecraft:glass");
        else if (parts[0] === "obsidians") vanilla.push("minecraft:obsidian");
        else if (parts[0] === "crops" && parts[1]) vanilla.push("minecraft:" + parts[1]);
        let name = "ragnamon:compat/" + pathName;
        try { RPG.tags.add("item", name, ["#forge:" + pathName, "#c:" + pathName].concat(vanilla)); } catch (e) {}
        return "#" + name;
    }
    function ref(x) {
        if (typeof x !== "string") return null;
        if (x.indexOf("#rm:") === 0) return "#ragnamon:" + x.slice(4);
        if (x.indexOf("#c:") === 0) return compat(x);
        if (x.indexOf("rm:") === 0) return RM.ITEM_IDS[x.slice(3)] || null;
        return x;
    }
    Object.keys(RM.ITEM_TAGS).forEach((t) => {
        let ids = RM.ITEM_TAGS[t].map(ref).filter(Boolean);
        try { RPG.tags.add("item", "ragnamon:" + t, ids); } catch (e) { RPG.log("[RagnaMon] tag " + t + ": " + e); }
    });
    RM.addRecipes = function () {
        RM.RECIPES.forEach((r) => {
            try {
                let res = { id: ref(r.r.id), count: r.r.count || 1 };
                if (!res.id) return;
                let one = (x) => typeof x === "object" && x && x.any ? ref(x.any[0]) : ref(x);
                if (r.k === "shaped") {
                    let keys = {}, ok = true;
                    Object.keys(r.keys).forEach((k) => { keys[k] = one(r.keys[k]); if (!keys[k]) ok = false; });
                    if (ok) RPG.recipes.addShaped("ragnamon:" + r.id, r.p, keys, res);
                } else if (r.k === "shapeless") {
                    let ings = r.i.map(one);
                    if (ings.every(Boolean)) RPG.recipes.addShapeless("ragnamon:" + r.id, ings, res);
                } else if (r.k === "smelting") RPG.recipes.addSmelting("ragnamon:" + r.id, one(r.i), res, r.xp || 0, r.t || 200);
                else if (r.k === "blasting") RPG.recipes.addBlasting("ragnamon:" + r.id, one(r.i), res, r.xp || 0, r.t || 100);
                else if (r.k === "smoking") RPG.recipes.addSmoking("ragnamon:" + r.id, one(r.i), res, r.xp || 0, r.t || 100);
                else if (r.k === "campfire_cooking") RPG.recipes.addCampfire("ragnamon:" + r.id, one(r.i), res, r.xp || 0, r.t || 600);
                else if (r.k === "brewing") {
                    let bottle = one(r.b);
                    if (bottle === "minecraft:potion") bottle = "minecraft:water";
                    RPG.recipes.addBrewing(bottle, one(r.i), res);
                }
            } catch (e) { RPG.log("[RagnaMon] recipe " + r.id + ": " + e); }
        });
    };
})();

// Berries grow on berry plants (57_rm_berries.js) and apricorns on apricorn trees (58_rm_apricorns.js). The old
// stand-ins from before them (berries from grass, apricorns from any leaves) stay as options, off by default.
// Medicinal leek plants are not ported, so leeks still fall from grass now and then.
RM.CFG_ITEMS = RPG.config.define("ragnamon_items", {
    apricornFromLeavesChance: { default: 0, min: 0, max: 1, comment: "Chance breaking any leaves drops an apricorn (the stand-in from before apricorn trees; 0 = off)" },
    berryFromGrassChance: { default: 0, min: 0, max: 1, comment: "Chance breaking grass or ferns drops a berry or a medicinal leek (the stand-in from before berry plants; 0 = off)" },
    leekFromGrassChance: { default: 0.01, min: 0, max: 1, comment: "Chance breaking grass or ferns drops a medicinal leek (stand-in for Cobblemon's medicinal leek plants, not ported)" }
});
RPG.on("blockBreak", (p, block, x, y, z, dim) => {
    if (!p || p.getGameMode() === "creative") return;
    let ap = Object.keys(RM.ITEMS).filter((k) => RM.ITEMS[k].c === "apricorn");
    if (/leaves$/.test(block) && Math.random() < RM.CFG_ITEMS.get("apricornFromLeavesChance")) {
        RPG.schedule(1, () => RPG.world.dropItem(dim, x + 0.5, y + 0.5, z + 0.5, "rm_" + RM.pick(ap), 1));
    } else if (/(^minecraft:(short_)?grass$|^minecraft:tall_grass$|fern$)/.test(block) && Math.random() < RM.CFG_ITEMS.get("berryFromGrassChance")) {
        let pool = ["oran_berry", "oran_berry", "pecha_berry", "cheri_berry", "chesto_berry", "rawst_berry", "aspear_berry", "sitrus_berry", "lum_berry", "leppa_berry", "persim_berry", "medicinal_leek"].filter((k) => RM.ITEMS[k]);
        RPG.schedule(1, () => RPG.world.dropItem(dim, x + 0.5, y + 0.5, z + 0.5, "rm_" + RM.pick(pool), 1));
    } else if (/(^minecraft:(short_)?grass$|^minecraft:tall_grass$|fern$)/.test(block) && RM.ITEMS.medicinal_leek && Math.random() < RM.CFG_ITEMS.get("leekFromGrassChance")) {
        RPG.schedule(1, () => RPG.world.dropItem(dim, x + 0.5, y + 0.5, z + 0.5, "rm_medicinal_leek", 1));
    }
});
