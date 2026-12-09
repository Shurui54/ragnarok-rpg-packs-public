// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - sending Pokemon out, the party keys, passive healing
// =====================================================================================
//  Keys (Cobblemon's defaults, rebindable in Options > Controls > RagnaMon):
//    R          send out / recall the selected party Pokemon; aimed at a wild Pokemon it starts a
//               battle, aimed at a player it challenges them
//    Up / Down  select the previous / next party slot
//    M          the party screen (summary, moves, held items, evolution)
//  Right-click your own Pokemon to open its summary, or to ride it when its species can be ridden (sneak-right-click
//  then opens the summary). Riding follows Cobblemon's riding data: walking and jumping, flying (double-tap jump;
//  Space climbs, Left Alt dives) and swimming, by species.
// =====================================================================================

RM.out = {};
(function () {
    const O = RM.out;
    const OUT = {};   // player uuid -> {u, e}
    O.uidOf = function (p) { let o = OUT[p.uuid]; return o ? o.u : null; };
    O.entityOf = function (p) { let o = OUT[p.uuid]; return o ? RPG.world.entityByUuid(o.e) : null; };

    function followGoal(owner) {
        return { type: "script", flags: ["move", "look"], checkInterval: 10,
            canUse: (mob) => { let p = RM.online(owner); return !!p && p.dimension === mob.dimension && mob.distanceTo(p) > 4; },
            canContinue: (mob) => { let p = RM.online(owner); return !!p && p.dimension === mob.dimension && mob.distanceTo(p) > 2.5; },
            tick: (mob) => {
                let p = RM.online(owner);
                if (!p) return;
                let d = mob.distanceTo(p);
                if (d > 20) mob.teleport(p.x - Math.sin(p.yaw * Math.PI / 180) * -1.5, p.y, p.z + Math.cos(p.yaw * Math.PI / 180) * -1.5);
                else if (!mob.isMoving() || d > 6) mob.moveTo(p.x, p.y, p.z, d > 8 ? 1.4 : 1.1);
            },
            stop: (mob) => mob.stopMoving() };
    }

    O.sendOut = function (p, uid, quiet) {
        if (RM.battle.of(p)) return null;
        let found = RM.store.find(p, uid);
        if (!found || found.where !== "party") return null;
        let mon = found.mon;
        if (mon.hp <= 0) { if (!quiet) RM.msg(p, "&c" + RM.mon.name(mon) + " has fainted and can't come out."); return null; }
        O.recall(p, true);
        if (RM.fire("sendOut", p, mon) === false) return null;
        let r = p.raycast(4, { blocks: true, entities: false });
        let x = r && r.hit === "block" ? r.x : p.x - Math.sin(p.yaw * Math.PI / 180) * 2.5;
        let z = r && r.hit === "block" ? r.z : p.z + Math.cos(p.yaw * Math.PI / 180) * 2.5;
        let y = r && r.hit === "block" && r.face === "up" ? r.y : p.y;
        let e = RM.world.spawn(p.dimension, x, y, z, mon, p);
        if (!e) return null;
        e.clearGoals("all");
        e.addGoal(2, followGoal(p.uuid));
        e.addGoal(5, { type: "lookAtPlayer", range: 8 });
        e.addGoal(6, { type: "randomLook" });
        e.addGoal(1, { type: "float" });
        e.lookAt(p.x, p.eyeY, p.z);
        OUT[p.uuid] = { u: mon.u, e: e.uuid };
        RPG.world.sound(p.dimension, mon.sh ? "ragnamon:poke_ball.shiny_send_out" : "ragnamon:poke_ball.send_out", x, y, z, 0.8, 1);
        RPG.world.particle(p.dimension, "minecraft:cloud", x, y + 0.4, z, 12, 0.3, 0.02);
        RPG.schedule(8, () => { let e2 = RPG.world.entityByUuid(e.uuid); if (e2) RM.world.cry(e2, mon); });
        RM.store.dirty(p);
        return e;
    };
    O.recall = function (p, quiet) {
        let o = OUT[p.uuid];
        if (!o) return false;
        delete OUT[p.uuid];
        let e = RPG.world.entityByUuid(o.e);
        if (e) {
            if (!quiet) RPG.world.sound(e.dimension, "ragnamon:poke_ball.recall", e.x, e.y, e.z, 0.7, 1);
            RPG.world.particle(e.dimension, "minecraft:dust 1 0.2 0.2 1.2", e.x, e.y + e.height / 2, e.z, 16, 0.3, 0.02);
            e.remove();
        }
        RM.fire("recall", p, o.u);
        RM.store.dirty(p);
        return true;
    };
    /** After a Pokemon changed (level, evolution, nickname): its sent-out body follows. */
    O.refresh = function (p, mon) {
        let o = OUT[p.uuid];
        if (!o || o.u !== mon.u) return;
        let e = RPG.world.entityByUuid(o.e);
        if (!e) return;
        if (e.rpgId !== RM.world.mobId(mon)) { O.sendOut(p, mon.u, true); return; }
        RM.world.label(e, mon);
        if (mon.hp <= 0) O.recall(p, true);
    };

    // ---- keys ----
    function throwKey(p) {
        if (!RM.has(p, "ragnamon.use")) return;
        let B = RM.battle.of(p);
        if (B) { RPG.net.send(p, "rm_battle", RM.battle.stateFor(B, p)); return; }
        let party = RM.store.party(p);
        if (!party.length) { RM.msg(p, "&7You don't have any Pokemon yet."); return; }
        let sel = party[RM.store.selected(p)];
        let r = p.raycast(RM.cfg("battle.wildMaxDistance", 12), { blocks: true, entities: true });
        let t = r && r.hit === "entity" ? r.entity : null;
        if (t && RM.world.isWild(t)) {
            if (sel.hp <= 0) { RM.msg(p, "&c" + RM.mon.name(sel) + " has fainted."); return; }
            O.recall(p, true);
            RPG.world.sound(p.dimension, "ragnamon:poke_ball.throw", p.x, p.y, p.z, 0.8, 1);
            RM.battle.startWild(p, t, sel.u);
            return;
        }
        if (t && t.isPlayer()) { RM.battle.challenge(p, t.asPlayer()); return; }
        if (O.uidOf(p) === sel.u) O.recall(p, false);
        else O.sendOut(p, sel.u, false);
    }
    RPG.keys.define("rm_throw", { name: "Send out / recall Pokemon", defaultKey: "r", category: "RagnaMon", onPress: throwKey });
    RPG.keys.define("rm_next", { name: "Next party Pokemon", defaultKey: "key.keyboard.down", category: "RagnaMon",
        onPress: (p) => { let n = RM.store.party(p).length; if (n) RM.store.select(p, (RM.store.selected(p) + 1) % n); } });
    RPG.keys.define("rm_prev", { name: "Previous party Pokemon", defaultKey: "key.keyboard.up", category: "RagnaMon",
        onPress: (p) => { let n = RM.store.party(p).length; if (n) RM.store.select(p, (RM.store.selected(p) + n - 1) % n); } });
    RPG.keys.define("rm_party", { name: "Party / summary", defaultKey: "m", category: "RagnaMon", onPress: (p) => RM.ui.openParty(p) });
    // Cobblemon's Poke Navigator (N): a menu of the party (summary) and the Pokedex
    RPG.keys.define("rm_pokenav", { name: "Poke Navigator", defaultKey: "n", category: "RagnaMon", onPress: (p) => { if (!RM.battle.of(p)) RPG.net.send(p, "rm_open", { screen: "pokenav" }); } });
    RPG.net.on("rm_nav", (p, d) => {
        if (!d || RM.battle.of(p)) return;
        if (d.a === "party") RM.ui.openParty(p);
        else if (d.a === "dex") RM.ui.openDex(p);
    });
    // Cobblemon's HidePartyBinding (O): the party overlay hides and comes back
    RPG.keys.define("rm_hide_party", { name: "Hide / show party overlay", defaultKey: "o", category: "RagnaMon", onPress: (p) => RPG.net.send(p, "rm_hud", { toggle: true }) });

    // ---- form changes outside battle: right-click your own sent-out Pokemon holding the item ----
    // Rotom takes over an appliance (the mainline Rotom Catalog's forms, with vanilla blocks standing in for the
    // appliances); a redstone dust sends it back out. Server addons add rules with RAGNAMON.formChange.
    O.FORM_ITEMS = {
        rotom: { "minecraft:furnace": "heat", "minecraft:cauldron": "wash", "minecraft:packed_ice": "frost", "minecraft:feather": "fan", "minecraft:shears": "mow", "minecraft:redstone": "" }
    };
    O.formChange = function (p, e) {
        let u = e.getVar("rm.u", null), found = u ? RM.store.find(p, u) : null;
        if (!found || e.hasTag("rm_battle")) return false;
        let mon = found.mon, rules = O.FORM_ITEMS[mon.sp], id = p.getHeldItem();
        if (!rules || !id || rules[id] === undefined) return false;
        let fm = rules[id] || null, sp = RM.species(mon.sp);
        if (fm && !(sp.fo && sp.fo[fm])) return false;
        if ((mon.fm || null) === fm) { p.actionbar("&7" + RM.mon.name(mon) + " is already in that form."); return true; }
        if (fm) mon.fm = fm; else delete mon.fm;
        RM.store.save(p, mon);
        RM.store.dirty(p);
        O.refresh(p, mon);
        RPG.world.particle(e.dimension, "minecraft:electric_spark", e.x, e.y + 0.6, e.z, 30, 0.5, 0.05);
        RPG.world.sound(e.dimension, "minecraft:block.beacon.power_select", e.x, e.y, e.z, 0.7, 1.4);
        RM.msg(p, "&a" + RM.mon.name(mon) + " changed form" + (fm ? " (" + (sp.fo[fm].n || fm) + ")" : "") + "!");
        RM.fire("formChange", p, mon, fm);
        return true;
    };
    RPG.on("entityInteract", (p, e) => {
        if (!e || !RM.world.isPokemon(e)) return;
        let owner = e.getVar("rm.owner", null);
        // Cobblemon's riding: right-click your own rideable Pokemon to get on (sneak-right-click for its summary); with
        // its trainer in the driver's seat, other players may take the other seats
        if (owner && e.rideable && !e.hasTag("rm_battle") && !e.hasTag("rm_pasture") && !p.isSneaking() && RM.cfg("riding.enabled", true)) {
            let riders = e.passengers || [];
            if (owner === p.uuid && !riders.some((r) => r.uuid === p.uuid)) { if (p.mount(e)) { RM.fire("ride", p, e); return false; } }
            else if (owner !== p.uuid && riders.length && riders[0].uuid === owner) { p.mount(e); return false; }
        }
        if (owner === p.uuid && !p.isSneaking() && O.formChange(p, e)) return false;
        if (owner === p.uuid) { RM.ui.openSummary(p, e.getVar("rm.u", null)); return false; }
        if (RM.world.isWild(e)) {
            let mon = e.getVar("rm", null);
            if (mon) { RM.store.see(p, mon.sp); p.actionbar("&f" + RM.mon.name(mon) + " &7Lv." + mon.lv + "  &8" + RM.mon.types(mon).map(RM.typeName).join(" / ")); }
            return false;
        }
    });

    // ---- upkeep: stray sent-out bodies, owners who left, passive healing ----
    RPG.on("playerLeave", (p) => O.recall(p, true));
    RPG.on("death", (p) => O.recall(p, true));
    RPG.on("dimensionChange", (p) => O.recall(p, true));
    RPG.on("entitySpawn", (e, reason) => {
        if (!e.hasTag || !e.hasTag("rm_owned") || e.hasTag("rm_pasture")) return;
        // a body saved with the world (a crash, a reload) whose trainer isn't walking with it any more
        let owner = e.getVar("rm.owner", null), o = owner ? OUT[owner] : null;
        if (!o || o.e !== e.uuid) { if (!e.hasTag("rm_battle") || !RM.battle.byId(e.getVar("rm.battle", ""))) RPG.schedule(1, () => { let x = RPG.world.entityByUuid(e.uuid); if (x) x.remove(); }); }
    });
    RPG.on("serverTick", () => {
        Object.keys(OUT).forEach((u) => {
            let p = RM.online(u), o = OUT[u];
            let e = RPG.world.entityByUuid(o.e);
            if (!p || !e) { delete OUT[u]; if (p) RM.store.dirty(p); return; }
            if (!RM.store.find(p, o.u) || RM.store.find(p, o.u).where !== "party") O.recall(p, true);
        });
    });
    let healClock = 0;
    RPG.on("serverTick", () => {
        healClock++;
        let timer = RM.cfg("healing.healTimer", 60), pct = RM.cfg("healing.healPercent", 0.05);
        let faintMs = RM.cfg("healing.defaultFaintTimer", 300) * 1000, wake = RM.cfg("healing.faintAwakenHealthPercent", 0.2);
        let healNow = pct > 0 && healClock % timer === 0;
        RPG.server.players().forEach((p) => {
            if (RM.battle.of(p)) return;
            let party = RM.store.party(p), changed = false;
            party.forEach((m) => {
                let max = RM.mon.maxHp(m);
                if (m.hp <= 0) {
                    if (faintMs > 0) { if (!m.ft) { m.ft = Date.now(); changed = true; } else if (Date.now() - m.ft >= faintMs) { m.hp = Math.max(1, Math.floor(max * wake)); delete m.ft; changed = true; } }
                } else if (healNow && m.hp < max) { m.hp = Math.min(max, m.hp + Math.max(1, Math.floor(max * pct))); changed = true; }
            });
            if (changed) RM.store.setParty(p, party);
        });
    });
    // after /rpg reload the old scripts' state is gone: clear bodies and battle locks the old scripts left behind
    RPG.on("reload", () => {
        RPG.server.players().forEach((p) => {
            p.nearby(96, { tag: "rm_owned" }).forEach((e) => { if (!e.hasTag("rm_pasture")) e.remove(); });
            p.nearby(96, { tag: "rm_battle" }).forEach((e) => { e.removeTag("rm_battle"); e.setVar("rm.battle", null); e.setAI(true); e.setInvisible(false); });
            RM.store.dirty(p);
        });
    });
})();
