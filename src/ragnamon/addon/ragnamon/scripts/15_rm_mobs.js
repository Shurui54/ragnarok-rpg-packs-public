// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - Pokemon in the world (one mob definition per species, shiny looks apart)
// =====================================================================================
//  Every species is a toolkit mob "rm_<species>" (and "rm_<species>_s" for its shiny look) drawn
//  with Cobblemon's own GeckoLib model, texture and animations from the ragnamonpack art pack.
//  The Pokemon itself lives in the entity var "rm" (wild) or in its owner's party ("rm.u" points
//  at it while it is sent out).
// =====================================================================================

RPG.project.configure({ assetPacks: ["ragnamonpack@1.1.3"] });

RM.world = {};
(function () {
    const W = RM.world;
    /** The mob a Pokemon is: one per species, form with its own model, and shiny look ("rm_vulpix_f_alola_s"). */
    W.mobId = function (sp, shiny, fm) {
        if (typeof sp === "object" && sp) { let mon = sp, s = RM.speciesOf(mon); return W.mobId(mon.sp, mon.sh && !!(s && s.m.shiny), s && s.fid && s.fo[s.fid].m ? s.fid : null); }
        return "rm_" + sp + (fm ? "_f_" + fm : "") + (shiny ? "_s" : "");
    };

    /**
     * The engine's ride settings from Cobblemon's riding data (01_rm_data: sp.ride), converted from its ride
     * controllers' stat expressions (data/cobblemon/ride_settings): each value is min + (max - min) x stat / 100 with
     * the controller's own min and max, the stat being the low end of the species' range. Land (horse and the like):
     * top speed 0.1 to 1.2 blocks a tick, reached sprinting; air: bird 4 to 20, jet 4 to 24, hover 1 to 20, rocket 4 to
     * 24 blocks a second; gliders sink as they go; water: dolphin 2 to 24 and submarine 2 to 12 blocks a second (both
     * follow the rider's look underwater), boat 0.08 to 0.75 blocks a tick at the surface. Only species with seats are
     * rideable, as in Cobblemon.
     */
    W.rideSettings = function (sp) {
        let r = sp && sp.ride;
        if (!r || !r.s || !r.s.length) return null;
        const lerp = (lo, hi, st) => lo + (hi - lo) * RM.clamp(st || 0, 0, 100) / 100;
        let out = { seats: r.s.map((s) => s || [0, sp.hb[1] * 0.85, 0]), speed: 0.2, sprint: 1.6, jump: 0.45 };
        if (r.land) {
            let top = lerp(0.1, 1.2, r.land.sp);
            out.speed = Math.round(Math.max(0.12, top / 1.6) * 1000) / 1000;
            out.jump = r.land.ju > 0 ? Math.round(lerp(0.35, 0.85, r.land.ju) * 100) / 100 : 0.35;
        }
        if (r.air) {
            let k = r.air.k, range = k === "hover" ? [1, 20] : k === "jet" || k === "rocket" ? [4, 24] : k === "glider" ? [10, 14] : [4, 20];
            out.fly = Math.round(lerp(range[0], range[1], r.air.sp) / 20 * 1000) / 1000;
            if (k === "glider") out.climb = 0.04;
        }
        if (r.liquid) {
            let k = r.liquid.k;
            if (k === "boat") out.swim = Math.round(lerp(0.08, 0.75, r.liquid.sp) * 1000) / 1000;
            else { out.swim = Math.round(lerp(2, k === "submarine" ? 12 : 24, r.liquid.sp) / 20 * 1000) / 1000; out.dive = true; }
        }
        return out;
    };

    function defineSpecies(id, fm) {
        let sp = RM.speciesOf(id, fm), m = sp.m;
        [false, true].forEach((shiny) => {
            if (shiny && !m.shiny) return;
            let look = RM.modelOf({ sp: id, sh: shiny, fm: fm });
            let geo = look.geo;
            if (m.walk) geo.walk = m.walk;
            if (m.swim) geo.swim = m.swim;
            if (m.fly) { geo.fly = m.fly; geo.flyFast = m.fly; }
            if (m.hurt) geo.hurt = m.hurt;
            if (m.faint) { geo.death = m.faint; geo.deathTime = 2; }
            let ws = sp.beh && sp.beh.ws ? sp.beh.ws : 0.27;
            let def = {
                name: sp.n, geo: geo, health: 20, damage: 0, armor: 0,
                speed: RM.clamp(ws, 0.12, 0.5) * 0.9, hostile: false, attacks: false, xp: 0, loot: [],
                scale: sp.sc, width: sp.hb[0], height: sp.hb[1], persistent: false
            };
            let ride = W.rideSettings(sp);
            if (ride && RPG.platform && RPG.platform.has && RPG.platform.has("rideableMobs")) def.ride = ride;
            RPG.mobs.define(W.mobId(id, shiny, fm), def);
        });
    }
    RM.speciesIds().forEach((id) => {
        defineSpecies(id, null);
        let fo = RM.SPECIES[id].fo || {};
        Object.keys(fo).forEach((fm) => { if (fo[fm].m) defineSpecies(id, fm); });
    });

    W.isPokemon = function (e) { return !!e && e.living && String(e.rpgId || "").indexOf("rm_") === 0; };
    W.wildData = function (e) { return W.isPokemon(e) ? e.getVar("rm", null) : null; };
    W.isWild = function (e) { return W.isPokemon(e) && !e.getVar("rm.owner", null) && !!e.getVar("rm", null); };
    W.ownerOf = function (e) { return W.isPokemon(e) ? e.getVar("rm.owner", null) : null; };

    W.label = function (e, mon) {
        let parts = [];
        if (RM.cfg("ui.displayEntityNameLabel", true)) parts.push((mon.sh ? "&e" : "&f") + RM.mon.name(mon) + (mon.g === "M" ? " &b♂" : mon.g === "F" ? " &c♀" : ""));
        if (RM.cfg("ui.displayEntityLevelLabel", true)) parts.push("&7Lv." + mon.lv);
        e.setCustomName(parts.join(" "));
        e.setNameVisible(false);
    };

    /** Puts a Pokemon in the world: a wild one (owner null) or one sent out by its owner. */
    W.spawn = function (dim, x, y, z, mon, owner) {
        let e = RPG.world.spawnMob(dim, W.mobId(mon), x, y, z);
        if (!e) return null;
        if (mon.scale && Math.abs(mon.scale - 1) > 0.001) e.setScale(RM.speciesOf(mon).sc * mon.scale);
        let max = Math.max(1, RM.mon.maxHp(mon));
        e.setMaxHealth(Math.min(1024, max));
        e.setHealth(Math.max(1, Math.min(1024, mon.hp)));
        e.setVar("rm.born", RPG.world.gameTime(dim));
        if (owner) {
            e.setVar("rm.owner", owner.uuid);
            e.setVar("rm.u", mon.u);
            e.addTag("rm_owned");
            e.invulnerable = true;
            e.persistent = true;
        } else {
            e.setVar("rm", mon);
            e.addTag("rm_wild");
        }
        W.label(e, mon);
        if (mon.sh) W.shinySparkle(e);
        return e;
    };
    W.shinySparkle = function (e) {
        RPG.world.particle(e.dimension, "minecraft:end_rod", e.x, e.y + e.height * 0.6, e.z, 12, Math.max(0.3, e.width * 0.6), 0.02);
        RPG.world.sound(e.dimension, "ragnamon:poke_ball.shiny_send_out", e.x, e.y, e.z, 0.6, 1);
    };
    W.cry = function (e, mon) {
        let sp = RM.speciesOf(mon);
        RPG.world.sound(e.dimension, "ragnamon:pokemon." + mon.sp + ".cry", e.x, e.y, e.z, 1, 1);
        if (sp && sp.m.cry) e.playAnimation(sp.m.cry);
    };

    /** Species drops (Cobblemon's drop tables): rolled when a wild Pokemon is knocked out by a player or in battle. */
    W.rollDrops = function (mon) {
        let sp = RM.speciesOf(mon), out = [];
        if (!sp || !sp.drops) return out;
        let entries = sp.drops.e.slice().sort(() => Math.random() - 0.5);
        entries.forEach((d) => {
            if (out.length >= sp.drops.n) return;
            let item = RM.itemRef(d.i);
            if (!item) return;
            if (d.p !== undefined && d.p !== null) { if (Math.random() * 100 < d.p) out.push({ item: item, count: 1 }); return; }
            let q = String(d.q || "1").split("-").map((x) => parseInt(x, 10));
            let n = RM.randInt(q[0] || 0, q[1] === undefined || isNaN(q[1]) ? q[0] || 1 : q[1]);
            if (n > 0) out.push({ item: item, count: n });
        });
        return out;
    };
})();

// Pokemon never pick fights, never take fall or suffocation damage from scripts' point of view, and owned
// or battling ones can't be hurt at all. Wild ones out of battle can be hit by players (Cobblemon's
// playerDamagePokemon): their HP follows the entity's health.
RPG.on("damageAttempt", (e) => {
    let t = e.target;
    if (!RM.world.isPokemon(t)) return;
    if (t.getVar("rm.owner", null) || t.hasTag("rm_battle")) { e.cancel(); return; }
    let a = e.attacker;
    if (a && a.isPlayer() && !RM.cfg("battle.playerDamagePokemon", true)) e.cancel();
});
RPG.on("damageFinal", (e) => {
    let t = e.target;
    if (!RM.world.isWild(t)) return;
    let mon = t.getVar("rm", null);
    if (!mon) return;
    mon.hp = Math.max(0, Math.round(t.health - e.amount));
    t.setVar("rm", mon);
});
RPG.on("entityDrops", (ent, killer, drops) => {
    if (!RM.world.isPokemon(ent)) return;
    drops.clear();
    drops.xp = 0;
    let mon = ent.getVar("rm", null);
    if (!mon || !killer || !killer.isPlayer()) return;
    RM.world.rollDrops(mon).forEach((d) => RPG.world.dropItem(drops.dimension, drops.x, drops.y, drops.z, d.item, d.count));
});
