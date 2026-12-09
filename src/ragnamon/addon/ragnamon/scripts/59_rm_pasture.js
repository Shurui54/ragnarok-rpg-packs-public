// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - the pasture block, breeding and eggs
// =====================================================================================
//  Pasture (Cobblemon's PastureBlock and PokemonPastureBlockEntity): right-click it to open the PC with a pasture
//  panel. A Pokemon from a PC box can be let out to roam within pastureMaxWanderDistance of the block; it stays in
//  its box (marked as pastured) and comes back when recalled, moved into the party, released or when the block is
//  broken. Cobblemon's limits: 16 per pasture, and no more than pastureMaxPerChunk Pokemon per chunk around it.
//
//  Breeding and eggs: Cobblemon itself has no breeding (only its CollectEggEvent and HatchEggEvent hooks), so this
//  follows the main series' daycare rules with Cobblemon's data (egg groups, egg cycles, egg moves, gender ratios):
//  two pastured Pokemon of one trainer that share an egg group, or one of them a Ditto, now and then leave an egg at
//  the pasture. The egg is the lowest stage of the mother's line (the non-Ditto parent's), with the mother's form,
//  3 IVs from the parents (5 with a Destiny Knot, the power item's stat always), the nature of an Everstone holder,
//  the mother's ability slot (a hidden ability passes 60% of the time), egg moves either parent knows, and the
//  mother's Poke Ball. Eggs hatch in the inventory after egg cycles x eggStepsPerCycle blocks walked (half with a
//  Flame Body, Magma Armor or Steam Engine Pokemon in the party).
// =====================================================================================

RM.CFG_PASTURE = RPG.config.define("ragnamon_pasture", {
    defaultPasturedPokemonLimit: { default: 16, min: 1, max: 64, integer: true, comment: "Pokemon one pasture holds (Cobblemon's defaultPasturedPokemonLimit)" },
    pastureBlockUpdateTicks: { default: 40, min: 5, max: 1200, integer: true, comment: "Ticks between pasture checks (Cobblemon's pastureBlockUpdateTicks)" },
    pastureMaxWanderDistance: { default: 32, min: 4, max: 64, integer: true, comment: "How far pastured Pokemon roam from the block (Cobblemon's pastureMaxWanderDistance)" },
    pastureMaxPerChunk: { default: 4, min: 0.5, max: 64, comment: "Most Pokemon per chunk around a pasture before it refuses more (Cobblemon's pastureMaxPerChunk)" },
    breeding: {
        enabled: { default: true, comment: "Pastured Pokemon breed and leave eggs" },
        eggCheckSeconds: { default: 300, min: 5, max: 86400, integer: true, comment: "Seconds between egg rolls for each pasture" },
        maxEggsPerPasture: { default: 4, min: 1, max: 32, integer: true, comment: "Eggs a pasture keeps waiting before it stops rolling" },
        allowDifferentTrainers: { default: false, comment: "Pokemon of two different trainers in one pasture may breed (the egg goes to the mother's trainer)" },
        eggStepsPerCycle: { default: 257, min: 1, max: 10000, integer: true, comment: "Blocks walked per egg cycle (the main series' 257 steps)" }
    }
});

RM.hooks.eggCollect = RM.hooks.eggCollect || [];
RM.hooks.hatch = RM.hooks.hatch || [];

// ---------------------------------------------------------------- breeding rules
RM.breed = {};
(function () {
    const B = RM.breed;
    const POWER = { power_weight: 0, power_bracer: 1, power_belt: 2, power_lens: 3, power_band: 4, power_anklet: 5 };
    // babies that only hatch when a parent holds an incense; Cobblemon has no incense items, so these lines start one
    // stage up, as they do in the main series without the incense
    const INCENSE_BABIES = { azurill: 1, wynaut: 1, budew: 1, chingling: 1, bonsly: 1, mimejr: 1, happiny: 1, munchlax: 1, mantyke: 1 };
    const HATCH_FASTER = { flamebody: 1, magmaarmor: 1, steamengine: 1 };
    B.POWER = POWER;

    function groups(mon) { let s = RM.speciesOf(mon); return (s && s.egg) || []; }
    B.isDitto = function (mon) { return groups(mon).indexOf("ditto") >= 0; };
    function undiscovered(mon) { let g = groups(mon); return !g.length || g.indexOf("undiscovered") >= 0; }

    /**
     * Whether two Pokemon can breed: {ok, mother, father, chance} or {ok: false, why}. chance is the main series'
     * daycare odds: same species 70% (other trainer) / 50%, different species 50% / 20%; with a Ditto as other
     * species.
     */
    B.compatible = function (a, b) {
        if (!a || !b || a.u === b.u) return { ok: false, why: "same" };
        if (a.hp !== undefined && a.hp <= 0 || b.hp !== undefined && b.hp <= 0) return { ok: false, why: "fainted" };
        if (undiscovered(a) || undiscovered(b)) return { ok: false, why: "undiscovered" };
        let da = B.isDitto(a), db = B.isDitto(b);
        if (da && db) return { ok: false, why: "two dittos" };
        let mother, father;
        if (da || db) {
            let other = da ? b : a;
            mother = other.g === "M" ? (da ? a : b) : other;
            father = mother === a ? b : a;
        } else {
            if (a.g === "N" || b.g === "N" || a.g === b.g) return { ok: false, why: "genders" };
            let ga = groups(a), gb = groups(b);
            if (!ga.some((g) => gb.indexOf(g) >= 0)) return { ok: false, why: "egg groups" };
            mother = a.g === "F" ? a : b;
            father = mother === a ? b : a;
        }
        let sameSpecies = a.sp === b.sp, sameTrainer = !!a.ot && a.ot === b.ot;
        let chance = sameSpecies ? (sameTrainer ? 0.5 : 0.7) : (sameTrainer ? 0.2 : 0.5);
        return { ok: true, mother: mother, father: father, chance: chance };
    };

    /** The species an egg holds: the bottom of the line of the non-Ditto parent (Nidoran and Illumise lines split). */
    B.offspringSpecies = function (mother, father) {
        let base = B.isDitto(mother) ? father : mother;
        let sp = base.sp, guard = 0, pre = RM.preOf(sp);
        while (pre && guard++ < 6) {
            if (INCENSE_BABIES[pre]) break;
            sp = pre;
            pre = RM.preOf(sp);
        }
        if (sp === "nidoranf" && RM.species("nidoranm") && Math.random() < 0.5) sp = "nidoranm";
        else if (sp === "illumise" && RM.species("volbeat") && Math.random() < 0.5) sp = "volbeat";
        else if (sp === "volbeat" && !B.isDitto(mother) && mother.sp === "illumise") sp = Math.random() < 0.5 ? "volbeat" : "illumise";
        return sp;
    };

    function abilitySlot(mon) {
        let s = RM.speciesOf(mon);
        if (!s || !mon.ab) return { hidden: false, i: 0 };
        let normal = s.ab.filter((a) => a.indexOf(":") < 0), hidden = s.ab.filter((a) => a.indexOf("h:") === 0).map((a) => a.substring(2));
        if (hidden.indexOf(mon.ab) >= 0) return { hidden: true, i: 0 };
        let i = normal.indexOf(mon.ab);
        return { hidden: false, i: i < 0 ? 0 : i };
    }

    /** The Pokemon inside a new egg (level 1, not yet hatched). */
    B.makeEgg = function (mother, father) {
        let parent = B.isDitto(mother) ? father : mother, other = parent === mother ? father : mother;
        let sp = B.offspringSpecies(mother, father);
        let fm = parent.fm && RM.species(sp) && (RM.species(sp).fo || {})[parent.fm] && !RM.species(sp).fo[parent.fm].bo ? parent.fm : null;
        // nature: an Everstone holder passes its own (either at random when both hold one)
        let stones = [mother, father].filter((m) => m.held === "everstone");
        let nature = stones.length ? RM.pick(stones).nat : null;
        // IVs: 3 (5 with a Destiny Knot) stats from either parent; a power item's stat always comes from its holder
        let iv = [0, 0, 0, 0, 0, 0].map(() => RM.randInt(0, 31));
        let count = mother.held === "destiny_knot" || father.held === "destiny_knot" ? 5 : 3;
        let chosen = [];
        let powers = [mother, father].filter((m) => POWER[m.held] !== undefined);
        if (powers.length) { let pm = RM.pick(powers), st = POWER[pm.held]; chosen.push(st); iv[st] = pm.iv[st] | 0; }
        let rest = [0, 1, 2, 3, 4, 5].filter((i) => chosen.indexOf(i) < 0).sort(() => Math.random() - 0.5);
        while (chosen.length < count && rest.length) { let st = rest.shift(); chosen.push(st); iv[st] = (Math.random() < 0.5 ? mother : father).iv[st] | 0; }
        // ability: the mother's slot (a Ditto pair: the non-Ditto parent's); a hidden ability passes 60% of the time
        let slot = abilitySlot(parent), s = RM.speciesOf(sp, fm);
        let normal = s.ab.filter((a) => a.indexOf(":") < 0), hidden = s.ab.filter((a) => a.indexOf("h:") === 0).map((a) => a.substring(2));
        let ability;
        if (slot.hidden && hidden.length && Math.random() < 0.6) ability = hidden[0];
        else if (normal.length) ability = Math.random() < 0.8 ? normal[Math.min(slot.i, normal.length - 1)] : RM.pick(normal);
        else ability = hidden[0] || "";
        // moves: the level 1 moves, then egg moves either parent knows (newest last, four kept)
        let eggm = s.eggm || RM.species(sp).eggm || [];
        let known = {};
        [mother, father].forEach((m) => (m.mv || []).forEach((mv) => { known[mv.id || mv] = 1; }));
        let moves = RM.mon.levelMoves(sp, 1, fm).map((m) => m.id);
        eggm.forEach((id) => { if (known[id] && moves.indexOf(id) < 0 && RM.move(id)) moves.push(id); });
        moves = moves.slice(-4);
        // ball: the mother's (a Ditto pair: the non-Ditto parent's; same species: either), never a Master or Cherish Ball
        let ball = mother.sp === father.sp ? RM.pick([mother, father]).ball : parent.ball;
        if (!ball || ball === "master_ball" || ball === "cherish_ball") ball = "poke_ball";
        let egg = RM.mon.create(sp, 1, { form: fm, ivs: iv, nature: nature || undefined, ability: ability, moves: moves, ball: ball });
        if (!egg) return null;
        egg.fr = (RM.speciesOf(egg) || {}).fr || 50;
        return egg;
    };

    /** Blocks to walk before an egg of this Pokemon hatches. */
    B.steps = function (mon) {
        let s = RM.species(mon.sp) || {};
        return Math.max(1, (s.ec || 20) * RM.CFG_PASTURE.get("breeding.eggStepsPerCycle"));
    };
    B.hatchFaster = function (party) { return party.some((m) => m.hp > 0 && HATCH_FASTER[m.ab]); };
})();

// ---------------------------------------------------------------- eggs (an item that holds the Pokemon)
RM.eggs = {};
(function () {
    const E = RM.eggs;
    RPG.items.define("rm_pokemon_egg", { name: "Pokemon Egg", model: "ragnamon:rpg/item/pokemon_egg", maxStack: 1, tab: "RagnaMon",
        lore: ["&7Keep it in your inventory and walk: it hatches after a while."] });
    E.ID = "ragnarok_rpg:" + (RPG.items.id("rm_pokemon_egg") || "rm_pokemon_egg");

    function hint(steps, total) {
        let cycles = steps / RM.CFG_PASTURE.get("breeding.eggStepsPerCycle");
        if (cycles > 10) return "&7It looks like this egg will take a long time to hatch.";
        if (cycles > 5) return "&7What will hatch from this? It doesn't seem close.";
        if (cycles > 1) return "&7It moves now and then. It may be close to hatching.";
        return "&eSounds are coming from inside! It will hatch soon!";
    }
    /** The item stack for an egg holding mon. */
    E.stack = function (mon, steps) {
        let total = RM.breed.steps(mon);
        steps = steps === undefined ? total : steps;
        return { id: E.ID, count: 1, name: "&fPokemon Egg", lore: [hint(steps, total)], data: { rm: mon, steps: steps, total: total } };
    };
    E.isEgg = function (st) { return !!st && st.id === E.ID && !!st.data && !!st.data.rm; };

    /** Hatches an egg for p: into the party, or the PC when the party is full. */
    E.hatch = function (p, mon) {
        if (RM.fire("hatch", p, mon) === false) return false;
        mon.ot = p.uuid; mon.otn = p.name;
        mon.met = { lv: 1, dim: p.dimension, t: Date.now(), egg: true };
        mon.hp = RM.mon.maxHp(mon);
        let where = RM.store.add(p, mon);
        if (!where) { RM.msg(p, "&cYour party and PC are full: the egg can't hatch yet."); return false; }
        RM.store.catch(p, mon.sp);
        RPG.world.sound(p.dimension, "minecraft:entity.turtle.egg_hatch", p.x, p.y, p.z, 1, 1);
        RPG.world.particle(p.dimension, "minecraft:item " + E.ID, p.x, p.y + 1, p.z, 12, 0.3, 0.05);
        RM.msg(p, "&aYour egg hatched into " + (mon.sh ? "&e✦ " : "") + RM.mon.name(mon) + "&a!" + (where.where === "pc" ? " &7(sent to your PC)" : ""));
        p.toast({ title: "&fAn egg hatched!", text: RM.mon.name(mon), icon: E.ID, style: "goal" });
        return true;
    };

    // walking hatches eggs: blocks moved since the last check (teleports and flying fast don't count)
    const LAST = {};
    E.walk = function (p, blocks) {
        if (blocks <= 0) return;
        let party = RM.store.party(p), mult = RM.breed.hatchFaster(party) ? 2 : 1;
        for (let slot = 0; slot < 36; slot++) {
            let st = p.getStack(slot);
            if (!E.isEgg(st)) continue;
            let left = (st.data.steps === undefined ? RM.breed.steps(st.data.rm) : st.data.steps) - blocks * mult;
            if (left <= 0) {
                p.setStack(slot, null);
                if (!E.hatch(p, st.data.rm)) p.setStack(slot, E.stack(st.data.rm, 0));
                continue;
            }
            p.setStack(slot, E.stack(st.data.rm, Math.ceil(left)));
        }
    };
    RPG.on("serverTick", () => {
        RPG.server.players().forEach((p) => {
            let l = LAST[p.uuid];
            LAST[p.uuid] = { x: p.x, z: p.z, d: p.dimension };
            if (!l || l.d !== p.dimension) return;
            let d = Math.hypot(p.x - l.x, p.z - l.z);
            if (d > 0.3 && d < 12 && p.findStack((st) => E.isEgg(st)) >= 0) E.walk(p, d);
        });
    }, { interval: 20 });
    RPG.on("playerLeave", (p) => { delete LAST[p.uuid]; });
})();

// ---------------------------------------------------------------- the pasture block
RM.pasture = {};
(function () {
    const PA = RM.pasture;
    const cfg = (k) => RM.CFG_PASTURE.get(k);
    const key = (dim, x, y, z) => dim + "|" + x + "|" + y + "|" + z;
    PA.key = key;

    RPG.blocks.define("rm_pasture", {
        name: "Pasture", model: "ragnamon:rpg/block/pasture", rotation: "horizontal", hardness: 2, sound: "wood", light: 0,
        shape: [2, 0, 2, 14, 28, 14], renderType: "cutout",
        blockEntity: { tickInterval: 40, onTick: (be) => PA.tick(be) },
        onUse: (p, x, y, z) => PA.open(p, p.dimension, x, y, z),
        onBreak: (p, x, y, z) => PA.broken(p ? p.dimension : "", x, y, z)
    });
    PA.ID = RPG.blocks.id("rm_pasture") || "ragnarok_rpg:rm_pasture";
    RM.ITEM_IDS.pasture = PA.ID;
    // Cobblemon's recipe: planks round a PC, wheat and a hopper below
    try {
        RPG.recipes.addShaped("rm_pasture", ["PPP", "PCP", "WHW"], { P: "#minecraft:planks", C: RM.ITEM_IDS.pc, W: "minecraft:wheat", H: "minecraft:hopper" }, PA.ID);
    } catch (e) { RPG.log("[RagnaMon] pasture recipe: " + e); }

    function data(be) {
        let d = be.data || {};
        if (!Array.isArray(d.list)) d.list = [];
        if (!Array.isArray(d.eggs)) d.eggs = [];
        return d;
    }
    PA.be = function (dim, x, y, z) { let be = RPG.blocks.entityAt(dim, x, y, z); return be && be.valid ? be : null; };

    /** A small copy of a Pokemon kept with the pasture: enough to breed while its trainer is away. */
    PA.snapshot = function (m) {
        return { u: m.u, sp: m.sp, fm: m.fm || null, g: m.g, lv: m.lv, sh: !!m.sh, nat: m.nat, ab: m.ab, iv: m.iv.slice(), held: m.held || null,
            ball: m.ball, ot: m.ot || null, hp: m.hp, mv: (m.mv || []).map((x) => x.id), nick: m.nick || null };
    };

    PA.open = function (p, dim, x, y, z) {
        if (!RM.has(p, "ragnamon.use")) return;
        if (RM.battle.of(p)) { RM.msg(p, "&cNot during a battle."); return; }
        p.setVar("rm.pcpasture", { d: dim, x: x, y: y, z: z });
        p.playSound("ragnamon:pc.on", 0.6, 1);
        RM.ui.openPc(p, p.getVar("rm.pcbox", 0) || 0);
    };

    /** Adds the pasture panel to a PC screen opened from a pasture. */
    PA.decorate = function (p, payload) {
        let at = p.getVar("rm.pcpasture", null);
        if (!at) return;
        let be = PA.be(at.d, at.x, at.y, at.z);
        if (!be || Math.abs(p.x - at.x - 0.5) > 8 || Math.abs(p.z - at.z - 0.5) > 8 || p.dimension !== at.d) { p.setVar("rm.pcpasture", null); return; }
        let d = data(be);
        payload.pasture = {
            max: cfg("defaultPasturedPokemonLimit"), eggs: d.eggs.filter((e) => e.o === p.uuid).length,
            list: d.list.map((t) => {
                let found = t.o === p.uuid ? RM.store.find(p, t.u) : null, s = found ? found.mon : t.s;
                return { u: t.u, mine: t.o === p.uuid, on: t.on, n: s.nick || (RM.species(s.sp) || {}).n || s.sp, lv: s.lv, sh: !!s.sh, g: s.g,
                    model: RM.modelOf(s) };
            })
        };
    };

    function spotBehind(p, dim, x, y, z, width) {
        let dx = x + 0.5 - p.x, dz = z + 0.5 - p.z, len = Math.max(0.01, Math.hypot(dx, dz));
        dx /= len; dz /= len;
        let dist = Math.ceil(width) + 1.5;
        for (let i = 0; i < 6; i++) {
            let tx = Math.floor(x + 0.5 + dx * (dist + i)), tz = Math.floor(z + 0.5 + dz * (dist + i));
            for (let oy = 2; oy >= -4; oy--) {
                let ty = y + oy;
                if (RPG.world.isReplaceable(dim, tx, ty, tz) && RPG.world.isReplaceable(dim, tx, ty + 1, tz) && !RPG.world.isReplaceable(dim, tx, ty - 1, tz))
                    return [tx + 0.5, ty, tz + 0.5];
            }
        }
        return [x + 0.5 + dx * 2, y, z + 0.5 + dz * 2];
    }

    function spawnBody(dim, x, y, z, mon, owner, pos) {
        let e = RM.world.spawn(dim, x, y, z, mon, owner);
        if (!e) return null;
        e.addTag("rm_pasture");
        e.setVar("rm.pasture", pos);
        e.setVar("rm.pmon", PA.snapshot(mon));
        return e;
    }

    /** Lets a Pokemon from p's PC out to roam the pasture at pos. Returns a message when it can't. */
    PA.tether = function (p, pos, uid) {
        let be = PA.be(pos.d, pos.x, pos.y, pos.z);
        if (!be) return "The pasture is gone.";
        let found = RM.store.find(p, uid);
        if (!found) return "That Pokemon isn't yours.";
        if (found.where !== "pc") return "Only Pokemon in your PC boxes can go to a pasture.";
        let mon = found.mon;
        if (mon.hp <= 0) return RM.mon.name(mon) + " has fainted.";
        if (mon.pas) return RM.mon.name(mon) + " is already at a pasture.";
        let d = data(be);
        if (d.list.length >= cfg("defaultPasturedPokemonLimit")) return "The pasture is full.";
        let radius = cfg("pastureMaxWanderDistance"), near = 0;
        p.nearby(radius).forEach((e) => { if (RM.world.isPokemon(e)) near++; });
        let chunks = (radius / 16) * 2;
        if (near >= cfg("pastureMaxPerChunk") * chunks * chunks) return "There are too many Pokemon nearby.";
        let sp = RM.speciesOf(mon), spot = spotBehind(p, pos.d, pos.x, pos.y, pos.z, sp ? sp.hb[0] * sp.sc : 1);
        let e = spawnBody(pos.d, spot[0], spot[1], spot[2], mon, p, pos);
        if (!e) return "It couldn't get out.";
        mon.pas = { d: pos.d, x: pos.x, y: pos.y, z: pos.z };
        RM.store.save(p, mon);
        d.list.push({ u: mon.u, o: p.uuid, on: p.name, e: e.uuid, s: PA.snapshot(mon) });
        be.data = d;
        RPG.world.sound(pos.d, mon.sh ? "ragnamon:poke_ball.shiny_send_out" : "ragnamon:poke_ball.send_out", spot[0], spot[1], spot[2], 0.8, 1);
        RPG.world.particle(pos.d, "minecraft:cloud", spot[0], spot[1] + 0.4, spot[2], 10, 0.3, 0.02);
        return null;
    };

    function removeBody(t) { let e = t.e ? RPG.world.entityByUuid(t.e) : null; if (e) e.remove(); }
    function clearMark(owner, uid) {
        let p = RM.online(owner);
        if (!p) return;
        let f = RM.store.find(p, uid);
        if (f && f.mon.pas) { delete f.mon.pas; RM.store.save(p, f.mon); }
    }
    /** Brings a pastured Pokemon back (it stays in its PC box). */
    PA.unpasture = function (pos, uid) {
        let be = pos ? PA.be(pos.d, pos.x, pos.y, pos.z) : null;
        if (be) {
            let d = data(be), t = d.list.find((x) => x.u === uid);
            if (t) { removeBody(t); d.list = d.list.filter((x) => x.u !== uid); be.data = d; clearMark(t.o, uid); return true; }
        }
        return false;
    };
    /** A Pokemon left its PC box (moved to the party, released, traded): its pasture body goes. */
    PA.left = function (p, mon) {
        if (!mon || !mon.pas) return;
        PA.unpasture(mon.pas, mon.u);
        delete mon.pas;
    };

    PA.broken = function (dim, x, y, z) {
        let be = PA.be(dim, x, y, z);
        if (!be) return;
        let d = data(be);
        d.list.forEach((t) => { removeBody(t); clearMark(t.o, t.u); });
        // waiting eggs drop with the block
        d.eggs.forEach((egg) => RPG.world.dropItem(dim, x + 0.5, y + 0.5, z + 0.5, egg.item || E_STACK(egg.mon), 1));
        be.data = { list: [], eggs: [] };
    };
    function E_STACK(mon) { return RM.eggs.stack(mon); }

    /** Gives p the eggs waiting for them at the pasture. */
    PA.collect = function (p, pos) {
        let be = PA.be(pos.d, pos.x, pos.y, pos.z);
        if (!be) return 0;
        let d = data(be), mine = d.eggs.filter((e) => e.o === p.uuid), n = 0;
        mine.forEach((egg) => {
            if (RM.fire("eggCollect", p, egg.mon, egg.mother || null, egg.father || null) === false) return;
            p.giveStack(RM.eggs.stack(egg.mon));
            n++;
        });
        d.eggs = d.eggs.filter((e) => e.o !== p.uuid);
        be.data = d;
        if (n) { RM.msg(p, "&aYou collected " + (n === 1 ? "an egg" : n + " eggs") + " from the pasture."); p.playSound("minecraft:entity.chicken.egg", 0.8, 1); }
        return n;
    };

    /** One breeding roll for a pasture's Pokemon (only pairs whose trainer may breed them). Returns the new egg or null. */
    PA.rollEgg = function (d, force) {
        if (d.eggs.length >= cfg("breeding.maxEggsPerPasture")) return null;
        let mons = d.list.map((t) => Object.assign({ _o: t.o }, t.s));
        let pairs = [];
        for (let i = 0; i < mons.length; i++) for (let j = i + 1; j < mons.length; j++) {
            if (mons[i]._o !== mons[j]._o && !cfg("breeding.allowDifferentTrainers")) continue;
            let c = RM.breed.compatible(mons[i], mons[j]);
            if (c.ok) pairs.push(c);
        }
        if (!pairs.length) return null;
        let c = RM.pick(pairs);
        if (!force && Math.random() >= c.chance) return null;
        let egg = RM.breed.makeEgg(c.mother, c.father);
        if (!egg) return null;
        let entry = { o: (RM.breed.isDitto(c.mother) ? c.father : c.mother)._o, mon: egg, mother: c.mother.u, father: c.father.u };
        d.eggs.push(entry);
        return entry;
    };

    PA.tick = function (be) {
        let d = data(be), changed = false, dim = be.dimension, radius = cfg("pastureMaxWanderDistance");
        let pos = { d: dim, x: be.x, y: be.y, z: be.z };
        d.list = d.list.filter((t) => {
            let p = RM.online(t.o);
            if (p) {
                // the trainer is here: their saved Pokemon is the truth (released, moved or changed since)
                let f = RM.store.find(p, t.u);
                if (!f || f.where !== "pc" || !f.mon.pas || key(f.mon.pas.d, f.mon.pas.x, f.mon.pas.y, f.mon.pas.z) !== key(dim, be.x, be.y, be.z)) { removeBody(t); changed = true; return false; }
                t.s = PA.snapshot(f.mon); t.on = p.name;
            }
            let e = t.e ? RPG.world.entityByUuid(t.e) : null;
            if (!e) {
                // gone (killed by something, or wandered into an unloaded chunk): a fresh body at the pasture; a stale one
                // that loads later is removed when it does
                let m = Object.assign({}, t.s, { mv: (t.s.mv || []).map((id) => ({ id: id, pp: 1, ups: 0 })), ev: [0, 0, 0, 0, 0, 0] });
                let body = spawnBody(dim, be.x + 0.5 + (Math.random() - 0.5) * 4, be.y + 1, be.z + 0.5 + (Math.random() - 0.5) * 4, m, p || { uuid: t.o, name: t.on }, pos);
                if (body) { t.e = body.uuid; changed = true; }
            } else if (Math.abs(e.x - be.x) > radius || Math.abs(e.z - be.z) > radius || Math.abs(e.y - be.y) > radius) {
                e.teleport(be.x + 0.5, be.y + 1, be.z + 0.5);
            }
            return true;
        });
        // breeding
        if (cfg("breeding.enabled") && d.list.length >= 2) {
            let now = RPG.world.gameTime(dim);
            if (!d.next) { d.next = now + cfg("breeding.eggCheckSeconds") * 20; changed = true; }
            else if (now >= d.next) {
                d.next = now + cfg("breeding.eggCheckSeconds") * 20;
                PA.rollEgg(d, false);
                changed = true;
            }
        }
        if (d.eggs.length) RPG.world.particle(dim, "minecraft:heart", be.x + 0.5, be.y + 1.9, be.z + 0.5, 1, 0.2, 0.01);
        if (changed) be.data = d;
    };

    // a pasture body saved with the world that its pasture no longer lists (a duplicate after a respawn, a broken block)
    RPG.on("entitySpawn", (e) => {
        if (!e.hasTag || !e.hasTag("rm_pasture")) return;
        RPG.schedule(2, () => {
            let x = RPG.world.entityByUuid(e.uuid);
            if (!x) return;
            let at = x.getVar("rm.pasture", null), be = at ? PA.be(at.d, at.x, at.y, at.z) : null;
            if (!be) { if (at && RPG.world.getBlock(at.d, at.x, at.y, at.z) !== PA.ID) x.remove(); return; }
            if (!data(be).list.some((t) => t.e === x.uuid)) x.remove();
        });
    });
})();
