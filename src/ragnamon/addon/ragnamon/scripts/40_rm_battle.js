// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - battles (singles): wild, player vs player and NPC trainers
// =====================================================================================
//  Cobblemon runs Pokemon Showdown for its battles. Showdown can't run inside the toolkit's
//  script engine, so this is a rewrite of the parts of Showdown's Gen 9 rules singles battles
//  use: the damage formula, stat stages, accuracy, critical hits, priority and speed order,
//  STAB, the type chart, major statuses, confusion, flinching, protection, two-turn and
//  recharge moves, weather, screens, entry abilities, a set of abilities and held items, and
//  Showdown's move data (power, accuracy, PP, secondary effects, drain, recoil, healing...).
//  Experience, EVs and catching follow Cobblemon's own calculators.
//
//  A battle plays out in the world: each side's active Pokemon stands in front of its trainer,
//  turns resolve on the server and are replayed on the battle screen with their animations.
// =====================================================================================

RM.battle = {};
(function () {
    const BT = RM.battle;
    const LIST = {};        // id -> battle
    const BY = {};          // player uuid -> battle id
    const ACT_TICKS = 28;   // ticks one action takes on screen
    BT.LIST = LIST;

    // ---------------------------------------------------------------------------------------------
    //  small helpers
    // ---------------------------------------------------------------------------------------------
    BT.of = function (p) { let id = p && BY[p.uuid]; return id ? LIST[id] || null : null; };
    BT.byId = function (id) { return LIST[id] || null; };
    BT.isBusy = function (p) { return !!BT.of(p); };
    const STAGE_MULT = (s) => s >= 0 ? (2 + s) / 2 : 2 / (2 - s);
    const ACC_MULT = (s) => s >= 0 ? (3 + s) / 3 : 3 / (3 - s);
    const CRIT_CHANCE = [1 / 24, 1 / 8, 1 / 2, 1];
    const STAT_IDX = { atk: 1, def: 2, spa: 3, spd: 4, spe: 5 };
    const STATUS_NAME = { brn: "burned", par: "paralyzed", psn: "poisoned", tox: "badly poisoned", slp: "asleep", frz: "frozen" };

    function bpName(bp) { return (bp.side.kind === "wild" ? "The wild " : bp.side.kind === "npc" || bp.side.foe ? "The opposing " : "") + RM.mon.name(bp.mon); }
    function bpNameL(bp) { let n = bpName(bp); return n.indexOf("The ") === 0 ? "the " + n.slice(4) : n; }
    function hasAb(bp, ab) { return bp && bp.ab === ab && !bp.vol.abilityGone; }
    function holds(bp, item) { return bp && bp.mon.held === item && !bp.vol.itemGone; }
    function alive(bp) { return bp && bp.mon.hp > 0; }
    function maxHp(bp) { return bp.stats[0]; }
    function foeOf(B, bp) { return active(B.sides[1 - bp.side.i]); }
    function active(side) { return side.mons[side.active] || null; }
    function typesOf(bp) { return bp.types; }
    function grounded(bp) { return !typesOf(bp).includes("flying") && !hasAb(bp, "levitate") && !holds(bp, "air_balloon"); }

    function makeBp(side, mon) {
        let sp = RM.species(mon.sp);
        return { mon: mon, side: side, stats: RM.mon.calcStats(mon), types: sp.t.slice(), ab: mon.ab || "",
            stages: { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, acc: 0, eva: 0 }, vol: {}, turnsOut: 0, toxN: 0 };
    }

    // ---------------------------------------------------------------------------------------------
    //  starting a battle
    // ---------------------------------------------------------------------------------------------
    /**
     * opts: {kind: "wild" | "pvp" | "npc", a: side spec, b: side spec, center: {dim, x, y, z}}
     * side spec: {player} | {wild: entity} | {npc: entity or null, name, team: [pokemon], ai: "random" | "smart", rewards}
     */
    BT.start = function (opts) {
        let id = RM.uid();
        let B = { id: id, kind: opts.kind, turn: 0, sides: [], over: false, weather: null, weatherTurns: 0, center: opts.center,
            events: [], t: 0, busyUntil: 0, lastActivity: Date.now(), rewards: opts.rewards || null };
        [opts.a, opts.b].forEach((spec, i) => {
            let S = { i: i, choice: null, need: null, screens: {}, participants: {}, fled: false, entities: {} };
            if (spec.player) {
                S.kind = "player"; S.uuid = spec.player.uuid; S.name = spec.player.name;
                S.mons = RM.store.party(spec.player).map((m) => makeBp(S, JSON.parse(JSON.stringify(m))));
                let lead = spec.lead ? S.mons.findIndex((b) => b.mon.u === spec.lead) : -1;
                if (lead < 0 || !alive(S.mons[lead])) lead = S.mons.findIndex(alive);
                S.active = lead;
            } else if (spec.wild) {
                S.kind = "wild"; S.wildEntity = spec.wild.uuid; S.name = "Wild";
                S.mons = [makeBp(S, spec.wild.getVar("rm", null))];
                S.active = 0;
                S.entities[S.mons[0].mon.u] = spec.wild.uuid;
            } else {
                S.kind = "npc"; S.npc = spec.npc ? spec.npc.uuid : null; S.name = spec.name || "Trainer"; S.ai = spec.ai || "smart";
                S.mons = (spec.team || []).map((m) => makeBp(S, JSON.parse(JSON.stringify(m))));
                S.active = 0; S.foe = true; S.onEnd = spec.onEnd || null;
            }
            B.sides.push(S);
        });
        if (B.sides.some((S) => S.active < 0 || !S.mons.length)) return null;
        if (B.sides[1].kind === "player") B.sides[1].foe = true;
        LIST[id] = B;
        B.sides.forEach((S) => { if (S.uuid) BY[S.uuid] = id; });
        if (RM.fire("battleStart", B) === false) { cleanup(B); return null; }
        B.sides.forEach((S) => { S.participants[active(S).mon.u] = true; });
        // put the active Pokemon in the world, facing each other
        B.sides.forEach((S) => placeActive(B, S, true));
        B.sides.forEach((S) => { if (S.uuid) { let p = RM.online(S.uuid); if (p) RM.store.see(p, active(B.sides[1 - S.i]).mon.sp); } });
        log(B, B.kind === "wild" ? "A wild " + RM.mon.name(active(B.sides[1]).mon) + " appeared!" :
            B.kind === "npc" ? B.sides[1].name + " wants to battle!" : B.sides[0].name + " and " + B.sides[1].name + " are battling!");
        B.sides.forEach((S) => { if (S.kind !== "wild") log(B, (S.kind === "player" ? S.name + " sent out " : S.name + " sent out ") + RM.mon.name(active(S).mon) + "!"); });
        // entry abilities in speed order
        speedOrder(B.sides.map(active)).forEach((bp) => entryAbility(B, bp));
        flushEvents(B, true);
        RM.store.party && B.sides.forEach((S) => { if (S.uuid) { let p = RM.online(S.uuid); if (p) RM.store.dirty(p); } });
        return B;
    };

    /** The world spot a side's active Pokemon stands on. */
    function standSpot(B, S) {
        let c = B.center, other = B.sides[1 - S.i];
        let me = S.uuid ? RM.online(S.uuid) : null;
        if (S.kind === "wild") { let e = RPG.world.entityByUuid(S.wildEntity); if (e) return { x: e.x, y: e.y, z: e.z }; }
        if (S.kind === "npc" && S.npc) { let n = RPG.world.entityByUuid(S.npc); if (n) me = n; }
        let anchor = me || { x: c.x, y: c.y, z: c.z };
        let foeAnchor = other.kind === "wild" ? RPG.world.entityByUuid(other.wildEntity) : other.uuid ? RM.online(other.uuid) : other.npc ? RPG.world.entityByUuid(other.npc) : null;
        foeAnchor = foeAnchor || { x: c.x + 4, y: c.y, z: c.z };
        let dx = foeAnchor.x - anchor.x, dz = foeAnchor.z - anchor.z, len = Math.max(0.01, Math.sqrt(dx * dx + dz * dz));
        let step = Math.min(len * (other.kind === "wild" ? 0.5 : 0.3), 4);
        let x = anchor.x + dx / len * step, z = anchor.z + dz / len * step;
        let y = anchor.y;
        let top = RPG.world.generatedHeight(c.dim, Math.floor(x), Math.floor(z));
        if (Math.abs(top - y) <= 3) y = top;
        return { x: x, y: y, z: z };
    }
    function entityOf(B, S, bp) {
        let u = S.entities[bp.mon.u];
        return u ? RPG.world.entityByUuid(u) : null;
    }
    function placeActive(B, S, first) {
        let bp = active(S);
        if (!bp) return;
        if (S.kind === "wild") {
            let e = RPG.world.entityByUuid(S.wildEntity);
            if (e) { e.setAI(false); e.addTag("rm_battle"); e.setVar("rm.battle", B.id); }
            return;
        }
        // trainers: their sent-out Pokemon is recalled first (it walks into battle as the lead)
        if (S.kind === "player" && first && RM.out) {
            let p = RM.online(S.uuid);
            if (p) RM.out.recall(p, true);
        }
        let spot = standSpot(B, S);
        let owner = S.uuid ? RM.online(S.uuid) : null;
        let e = RM.world.spawn(B.center.dim, spot.x, spot.y, spot.z, bp.mon, owner || { uuid: "npc:" + B.id });
        if (!e) return;
        e.setAI(false); e.addTag("rm_battle"); e.setVar("rm.battle", B.id);
        S.entities[bp.mon.u] = e.uuid;
        RPG.world.sound(B.center.dim, "ragnamon:poke_ball.send_out", spot.x, spot.y, spot.z, 0.8, 1);
        RPG.world.particle(B.center.dim, "minecraft:cloud", spot.x, spot.y + 0.5, spot.z, 10, 0.3, 0.02);
        faceEachOther(B);
    }
    function removeActiveEntity(B, S, bp) {
        if (S.kind === "wild") return;
        let e = entityOf(B, S, bp);
        if (e) {
            RPG.world.sound(e.dimension, "ragnamon:poke_ball.recall", e.x, e.y, e.z, 0.7, 1);
            RPG.world.particle(e.dimension, "minecraft:dust 1 0.2 0.2 1.2", e.x, e.y + e.height / 2, e.z, 16, 0.3, 0.02);
            e.remove();
        }
        delete S.entities[bp.mon.u];
    }
    function faceEachOther(B) {
        let a = entityOf(B, B.sides[0], active(B.sides[0])) , b = entityOf(B, B.sides[1], active(B.sides[1]));
        if (B.sides[1].kind === "wild") b = RPG.world.entityByUuid(B.sides[1].wildEntity);
        if (a && b) { a.lookAt(b.x, b.y + b.height / 2, b.z); b.lookAt(a.x, a.y + a.height / 2, a.z); }
    }

    // ---------------------------------------------------------------------------------------------
    //  events: the log and animation cues one turn produces, replayed on clients
    // ---------------------------------------------------------------------------------------------
    function log(B, text) { B.events.push({ k: "log", t: B.t, text: text }); }
    function cue(B, ev) { ev.t = B.t; B.events.push(ev); }
    function tick(B, n) { B.t += n; }
    function hpCue(B, bp) { cue(B, { k: "hp", s: bp.side.i, hp: Math.max(0, bp.mon.hp), mhp: maxHp(bp) }); }

    /** Sends the turn's events to every player in the battle and plays the animations in the world in time with them. */
    function flushEvents(B, thenRequest) {
        let events = B.events;
        B.events = [];
        let total = B.t;
        B.t = 0;
        events.forEach((ev) => {
            if (ev.k === "anim" || ev.k === "faint" || ev.k === "fx") RPG.schedule(Math.max(1, ev.t), () => playCue(B, ev));
        });
        players(B).forEach((p) => RPG.net.send(p, "rm_battle_ev", { id: B.id, events: events, state: stateFor(B, p) }));
        B.busyUntil = RPG.world.gameTime(B.center.dim) + total;
        if (thenRequest) RPG.schedule(Math.max(1, total + 4), () => { if (!B.over && LIST[B.id]) requestChoices(B); });
    }
    function playCue(B, ev) {
        let S = B.sides[ev.s];
        if (!S) return;
        let bp = S.mons[ev.idx === undefined ? S.active : ev.idx];
        if (!bp) return;
        let e = S.kind === "wild" ? RPG.world.entityByUuid(S.wildEntity) : entityOf(B, S, bp);
        if (!e) return;
        let m = RM.species(bp.mon.sp).m;
        if (ev.k === "anim") {
            let clip = ev.a === "physical" ? m.attack || m.cry : ev.a === "special" ? m.special || m.cry : ev.a === "hurt" ? m.hurt : ev.a === "cry" ? m.cry : null;
            if (clip) e.playAnimation(clip);
            if (ev.a === "hurt") { RPG.world.particle(e.dimension, "minecraft:crit", e.x, e.y + e.height * 0.6, e.z, 8, e.width * 0.4, 0.1); }
            if ((ev.a === "physical" || ev.a === "special") && ev.type) {
                let foe = B.sides[1 - ev.s];
                let fe = foe.kind === "wild" ? RPG.world.entityByUuid(foe.wildEntity) : entityOf(B, foe, active(foe));
                let col = RM.TYPE_COLOR[ev.type] || "#FFFFFF";
                let r = parseInt(col.substr(1, 2), 16) / 255, g = parseInt(col.substr(3, 2), 16) / 255, b = parseInt(col.substr(5, 2), 16) / 255;
                let dust = "minecraft:dust " + r.toFixed(2) + " " + g.toFixed(2) + " " + b.toFixed(2) + " 1.4";
                if (fe) {
                    if (ev.a === "special") RPG.world.particleLine(e.dimension, dust, e.x, e.y + e.height * 0.6, e.z, fe.x, fe.y + fe.height * 0.6, fe.z, 0.35);
                    RM.out && RPG.schedule(6, () => RPG.world.particle(fe.dimension, dust, fe.x, fe.y + fe.height * 0.5, fe.z, 24, Math.max(0.3, fe.width * 0.5), 0.05));
                }
            }
        } else if (ev.k === "faint") {
            if (m.faint) e.playAnimation(m.faint, "hold");
            RPG.world.sound(e.dimension, "ragnamon:pokemon." + bp.mon.sp + ".cry", e.x, e.y, e.z, 0.8, 0.8);
        } else if (ev.k === "fx") {
            RPG.world.particle(e.dimension, ev.p || "minecraft:happy_villager", e.x, e.y + e.height * 0.6, e.z, 10, e.width * 0.5, 0.05);
        }
    }

    function players(B) { return B.sides.filter((S) => S.uuid).map((S) => RM.online(S.uuid)).filter(Boolean); }
    function sideOf(B, p) { return B.sides.find((S) => S.uuid === p.uuid) || null; }

    /** What the battle screen shows for one player. */
    function stateFor(B, p) {
        let me = sideOf(B, p), foe = B.sides[1 - me.i];
        let mine = active(me), theirs = active(foe);
        let o = { id: B.id, side: me.i, kind: B.kind, turn: B.turn, need: me.need, waiting: me.choice !== null && !B.over, over: B.over, weather: B.weather,
            me: { name: me.name, active: mine ? viewBp(mine, true) : null, team: me.mons.map((bp) => ({ u: bp.mon.u, n: RM.mon.name(bp.mon), sp: bp.mon.sp, lv: bp.mon.lv, hp: Math.max(0, bp.mon.hp), mhp: maxHp(bp), st: bp.mon.st, sh: !!bp.mon.sh, t: bp.types, model: RM.modelOf(bp.mon) })) },
            foe: { name: foe.name, kind: foe.kind, active: theirs ? viewBp(theirs, false) : null, count: foe.mons.length, left: foe.mons.filter(alive).length } };
        if (theirs && foe.kind === "wild") { o.foe.owned = RM.store.owns(p, theirs.mon.sp); o.canCatch = true; }
        if (mine && me.need === "move") {
            let locked = lockedMove(mine);
            o.moves = mine.mon.mv.map((m, i) => {
                let mv = RM.move(m.id) || {};
                let ok = m.pp > 0 && !(mine.vol.disable && mine.vol.disable.move === m.id) && !(mine.vol.taunt && mv.c === "X") && !(locked && locked !== m.id);
                return { i: i, id: m.id, n: mv.n || m.id, t: mv.t || "normal", c: mv.c || "X", pp: m.pp, mpp: RM.mon.maxPp(m), ok: ok,
                    eff: theirs && mv.c !== "X" ? RM.effectiveness(mv.t, typesOf(theirs)) : null, bp: mv.bp || 0, acc: mv.acc };
            });
            o.struggle = o.moves.every((m) => !m.ok);
            o.trapped = trapped(B, mine);
            o.bag = B.kind !== "pvp" ? bagFor(p, B) : [];
        }
        return o;
    }
    function viewBp(bp, full) {
        let o = { u: bp.mon.u, n: RM.mon.name(bp.mon), sp: bp.mon.sp, lv: bp.mon.lv, g: bp.mon.g, sh: !!bp.mon.sh, st: bp.mon.st, t: bp.types,
            hp: Math.max(0, bp.mon.hp), mhp: maxHp(bp), stages: bp.stages, model: RM.modelOf(bp.mon) };
        if (!full) o.pct = Math.ceil(Math.max(0, bp.mon.hp) / maxHp(bp) * 100);
        if (full) { o.xp = bp.mon.xp; let sp = RM.species(bp.mon.sp); o.xpLv = RM.expForLevel(sp.g, bp.mon.lv); o.xpNext = RM.expForLevel(sp.g, bp.mon.lv + 1); }
        return o;
    }
    function bagFor(p, B) {
        let out = [];
        Object.keys(RM.ITEMS).forEach((id) => {
            let it = RM.ITEMS[id];
            if (it.c !== "ball" && it.c !== "medicine" && it.c !== "berry") return;
            if (it.c === "ball" && B.kind !== "wild") return;
            if (it.c !== "ball" && !RM.items.EFFECTS[id]) return;
            let n = p.getGameMode() === "creative" ? 99 : p.countItem("rm_" + id);
            if (n > 0) out.push({ id: id, n: it.n, c: it.c, count: n, model: it.m });
        });
        return out;
    }

    // ---------------------------------------------------------------------------------------------
    //  choices
    // ---------------------------------------------------------------------------------------------
    function lockedMove(bp) { return bp.vol.charging ? bp.vol.charging : bp.vol.rampage ? bp.vol.rampage.move : bp.vol.encore ? bp.vol.encore.move : bp.vol.choiceLock || null; }
    function trapped(B, bp) {
        let foe = foeOf(B, bp);
        if (typesOf(bp).includes("ghost") || holds(bp, "shed_shell")) return false;
        if (bp.vol.trapped) return true;
        if (foe && (hasAb(foe, "arenatrap") && grounded(bp) || hasAb(foe, "shadowtag") || hasAb(foe, "magnetpull") && typesOf(bp).includes("steel"))) return true;
        return false;
    }

    function requestChoices(B) {
        if (B.over) return;
        B.turn++;
        B.sides.forEach((S) => {
            S.choice = null;
            let bp = active(S);
            if (!bp) return;
            // forced to continue a two-turn move, a rampage or a recharge: no choice to make
            if (bp.vol.recharge) { S.choice = { a: "recharge" }; return; }
            if (bp.vol.charging) { S.choice = { a: "move", id: bp.vol.charging }; return; }
            if (bp.vol.rampage) { S.choice = { a: "move", id: bp.vol.rampage.move }; return; }
            if (S.kind === "player") S.need = "move";
            else S.choice = aiChoice(B, S);
        });
        B.lastActivity = Date.now();
        sendStates(B);
        maybeResolve(B);
    }
    function sendStates(B) { players(B).forEach((p) => RPG.net.send(p, "rm_battle", stateFor(B, p))); }

    function aiChoice(B, S) {
        let bp = active(S), foe = foeOf(B, bp);
        let usable = bp.mon.mv.filter((m) => m.pp > 0 && RM.move(m.id) && !(bp.vol.disable && bp.vol.disable.move === m.id) && !(bp.vol.taunt && RM.move(m.id).c === "X"));
        if (!usable.length) return { a: "move", id: "struggle" };
        if (S.ai === "random" || S.kind === "wild") return { a: "move", id: RM.pick(usable).id };
        // trainers: the move with the best expected damage, a status move now and then, a switch when it can't hurt the foe
        let best = null, bestScore = -1;
        usable.forEach((m) => {
            let mv = RM.move(m.id), score;
            if (mv.c === "X") score = (bp.turnsOut === 0 && (mv.bo || mv.sbo || mv.st) ? 45 : 10) * Math.random();
            else {
                let eff = RM.effectiveness(mv.t, typesOf(foe));
                score = (mv.bp || 60) * eff * (typesOf(bp).includes(mv.t) ? 1.5 : 1) * ((mv.acc || 100) / 100) * (0.85 + Math.random() * 0.3);
            }
            if (score > bestScore) { bestScore = score; best = m; }
        });
        if (bestScore < 1) {
            let next = S.mons.findIndex((x, i) => i !== S.active && alive(x) && x.mon.mv.some((m) => { let mv = RM.move(m.id); return mv && mv.c !== "X" && RM.effectiveness(mv.t, typesOf(foe)) >= 1; }));
            if (next >= 0) return { a: "switch", idx: next };
        }
        return { a: "move", id: best.id };
    }

    /** A choice from a player's battle screen (or a thrown ball). */
    BT.choose = function (p, d) {
        let B = BT.of(p);
        if (!B || B.over || !d) return;
        let S = sideOf(B, p), bp = active(S);
        if (!S) return;
        let a = String(d.a || "");
        if (a === "forfeit") { endBattle(B, 1 - S.i, S.name + " forfeited."); return; }
        if (S.need === "switch") {
            let idx = S.mons.findIndex((x) => x.mon.u === d.u);
            if (a !== "switch" || idx < 0 || !alive(S.mons[idx])) return;
            S.need = null;
            doSwitch(B, S, idx, true);
            if (B.sides.every((X) => X.need !== "switch")) { flushEvents(B, true); } else { flushEvents(B, false); sendStates(B); }
            return;
        }
        if (S.need !== "move" || S.choice) return;
        if (a === "move") {
            if (d.struggle) S.choice = { a: "move", id: "struggle" };
            else {
                let m = bp.mon.mv[d.i | 0];
                if (!m || m.pp <= 0) return;
                let locked = lockedMove(bp);
                if (locked && locked !== m.id) return;
                if (bp.vol.disable && bp.vol.disable.move === m.id) return;
                if (bp.vol.taunt && (RM.move(m.id) || {}).c === "X") return;
                S.choice = { a: "move", id: m.id };
            }
        } else if (a === "switch") {
            let idx = S.mons.findIndex((x) => x.mon.u === d.u);
            if (idx < 0 || idx === S.active || !alive(S.mons[idx]) || trapped(B, bp)) return;
            S.choice = { a: "switch", idx: idx };
        } else if (a === "run") {
            if (B.kind !== "wild") { RM.msg(p, "&cYou can't run from a trainer battle."); return; }
            S.choice = { a: "run" };
        } else if (a === "item") {
            let id = String(d.item || ""), it = RM.ITEMS[id];
            if (!it || B.kind === "pvp") return;
            if (it.c === "ball") {
                if (B.kind !== "wild") return;
                if (!d.thrown && p.getGameMode() !== "creative" && !p.takeItem("rm_" + id, 1)) return;
                S.choice = { a: "ball", item: id };
            } else {
                let target = S.mons.find((x) => x.mon.u === d.u) || bp;
                if (p.getGameMode() !== "creative" && p.countItem("rm_" + id) < 1) return;
                S.choice = { a: "item", item: id, target: target.mon.u, move: d.move === undefined ? -1 : d.move | 0 };
            }
        } else return;
        S.need = null;
        sendStates(B);
        maybeResolve(B);
    };
    BT.waitingFor = function (p) { let B = BT.of(p); if (!B) return false; let S = sideOf(B, p); return S && S.need === "move" && !S.choice; };

    function maybeResolve(B) {
        if (B.over) return;
        if (B.sides.some((S) => !S.choice)) return;
        resolveTurn(B);
    }

    // ---------------------------------------------------------------------------------------------
    //  turn resolution
    // ---------------------------------------------------------------------------------------------
    function effSpeed(B, bp) {
        let s = bp.stats[5] * STAGE_MULT(bp.stages.spe);
        if (bp.mon.st === "par" && !hasAb(bp, "quickfeet")) s *= 0.5;
        if (hasAb(bp, "quickfeet") && bp.mon.st) s *= 1.5;
        if (B.weather === "rain" && hasAb(bp, "swiftswim") || B.weather === "sun" && hasAb(bp, "chlorophyll") ||
            B.weather === "sand" && hasAb(bp, "sandrush") || B.weather === "snow" && hasAb(bp, "slushrush")) s *= 2;
        if (holds(bp, "choice_scarf")) s *= 1.5;
        if (holds(bp, "iron_ball") || holds(bp, "power_anklet") || holds(bp, "power_band") || holds(bp, "power_belt") || holds(bp, "power_bracer") || holds(bp, "power_lens") || holds(bp, "power_weight") || holds(bp, "macho_brace")) s *= 0.5;
        return Math.floor(s);
    }
    function speedOrder(list) {
        return list.filter(Boolean).map((bp) => ({ bp: bp, s: effSpeed(bp.side.battle || LIST[bp.side.battleId] || { weather: null }, bp), r: Math.random() }))
            .sort((a, b) => b.s - a.s || a.r - b.r).map((x) => x.bp);
    }
    function priorityOf(B, S) {
        let c = S.choice;
        if (c.a === "run") return 8;
        if (c.a === "switch" || c.a === "item" || c.a === "ball") return 7;
        if (c.a === "recharge") return -8;
        let mv = RM.move(c.id) || { pri: 0 }, bp = active(S), pri = mv.pri || 0;
        if (hasAb(bp, "prankster") && mv.c === "X") pri += 1;
        if (hasAb(bp, "galewings") && mv.t === "flying" && bp.mon.hp >= maxHp(bp)) pri += 1;
        if (hasAb(bp, "triage") && (mv.heal || mv.drain)) pri += 3;
        return pri;
    }

    function resolveTurn(B) {
        B.sides.forEach((S) => { S.battleId = B.id; S.battle = B; });
        B.sides.forEach((S) => { let bp = active(S); if (bp) { bp.vol.flinch = false; bp.vol.protected = false; bp.vol.dmgTaken = null; bp.vol.movedThisTurn = false; } });
        let order = B.sides.map((S) => ({ S: S, pri: priorityOf(B, S), spe: active(S) ? effSpeed(B, active(S)) : 0, r: Math.random(),
            qc: active(S) && holds(active(S), "quick_claw") && Math.random() < 0.2 }))
            .sort((a, b) => b.pri - a.pri || (b.qc ? 1 : 0) - (a.qc ? 1 : 0) || b.spe - a.spe || a.r - b.r);
        for (let k = 0; k < order.length; k++) {
            if (B.over) break;
            let S = order[k].S, c = S.choice, bp = active(S);
            if (!bp) continue;
            if (c.a === "run") { tryRun(B, S); continue; }
            if (c.a === "switch") { doSwitch(B, S, c.idx, false); continue; }
            if (c.a === "item") { useItem(B, S, c); continue; }
            if (c.a === "ball") { throwBall(B, S, c.item); continue; }
            if (c.a === "recharge") { log(B, bpName(bp) + " must recharge!"); bp.vol.recharge = false; tick(B, 14); continue; }
            if (!alive(bp)) continue;
            useMove(B, bp, c.id, k === order.length - 1);
            if (checkFaints(B)) break;
        }
        if (!B.over) endOfTurn(B);
        if (!B.over) checkFaints(B);
        if (B.over) return;
        // replacements for fainted Pokemon, then the next turn
        let waiting = false;
        B.sides.forEach((S) => {
            if (alive(active(S))) return;
            let next = S.mons.findIndex(alive);
            if (next < 0) return;
            if (S.kind === "player") { S.need = "switch"; waiting = true; }
            else if (S.kind === "npc") doSwitch(B, S, S.ai === "random" ? next : bestSwitch(B, S), true);
        });
        RM.fire("turnEnd", B);
        savePlayers(B);
        if (waiting) { flushEvents(B, false); RPG.schedule(1, () => sendStates(B)); }
        else flushEvents(B, true);
    }
    function bestSwitch(B, S) {
        let foe = active(B.sides[1 - S.i]), best = S.mons.findIndex(alive), bestScore = -1;
        S.mons.forEach((bp, i) => {
            if (!alive(bp) || i === S.active) return;
            let score = 0;
            bp.mon.mv.forEach((m) => { let mv = RM.move(m.id); if (mv && mv.c !== "X") score = Math.max(score, (mv.bp || 0) * RM.effectiveness(mv.t, typesOf(foe))); });
            if (score > bestScore) { bestScore = score; best = i; }
        });
        return best;
    }

    function tryRun(B, S) {
        let bp = active(S);
        if (trapped(B, bp) && !hasAb(bp, "runaway")) { log(B, "You can't escape!"); tick(B, 16); return; }
        log(B, "Got away safely!");
        tick(B, 16);
        S.fled = true;
        endBattle(B, -1, null, "fled");
    }

    function doSwitch(B, S, idx, forced) {
        let out = active(S);
        if (out && alive(out)) {
            if (hasAb(out, "naturalcure")) out.mon.st = null;
            if (hasAb(out, "regenerator")) out.mon.hp = Math.min(maxHp(out), out.mon.hp + Math.floor(maxHp(out) / 3));
        }
        if (out) {
            if (!forced || alive(out)) log(B, (S.kind === "player" ? S.name + " withdrew " : S.name + " withdrew ") + RM.mon.name(out.mon) + "!");
            out.stages = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, acc: 0, eva: 0 };
            out.vol = {}; out.toxN = 0; out.types = RM.species(out.mon.sp).t.slice(); out.ab = out.mon.ab || "";
            removeActiveEntity(B, S, out);
        }
        S.active = idx;
        let inn = active(S);
        inn.turnsOut = 0;
        S.participants[inn.mon.u] = true;
        log(B, (S.kind === "player" ? S.name : S.name) + " sent out " + RM.mon.name(inn.mon) + "!");
        cue(B, { k: "switch", s: S.i, mon: viewBp(inn, S.kind === "player") });
        placeActive(B, S, false);
        tick(B, 20);
        B.sides.forEach((X) => { if (X.uuid && X !== S) { let p = RM.online(X.uuid); if (p) RM.store.see(p, inn.mon.sp); } });
        entryAbility(B, inn);
    }

    function entryAbility(B, bp) {
        let foe = foeOf(B, bp);
        if (hasAb(bp, "intimidate") && foe && alive(foe)) {
            log(B, bpName(bp) + "'s Intimidate cuts " + bpNameL(foe) + "'s attack!");
            if (["clearbody", "whitesmoke", "hypercutter", "innerfocus", "oblivious", "owntempo", "scrappy", "fullmetalbody"].indexOf(foe.ab) >= 0) log(B, bpName(foe) + "'s " + RM.abilityName(foe.ab) + " prevents it!");
            else boost(B, foe, { atk: -1 }, true, bp);
        }
        let w = { drizzle: "rain", drought: "sun", sandstream: "sand", snowwarning: "snow", orichalcumpulse: "sun" }[bp.ab];
        if (w && B.weather !== w) setWeather(B, w, holds(bp, { rain: "damp_rock", sun: "heat_rock", sand: "smooth_rock", snow: "icy_rock" }[w]) ? 8 : 5);
        if (hasAb(bp, "pressure")) log(B, bpName(bp) + " is exerting its pressure!");
        if (hasAb(bp, "moldbreaker")) log(B, bpName(bp) + " breaks the mold!");
    }
    function setWeather(B, w, turns) {
        B.weather = w; B.weatherTurns = turns;
        log(B, { rain: "It started to rain!", sun: "The sunlight turned harsh!", sand: "A sandstorm kicked up!", snow: "It started to snow!" }[w]);
        cue(B, { k: "weather", w: w });
        tick(B, 12);
    }

    // ---------------------------------------------------------------------------------------------
    //  moves
    // ---------------------------------------------------------------------------------------------
    function deductPp(B, bp, id) {
        let m = bp.mon.mv.find((x) => x.id === id);
        if (!m) return;
        let foe = foeOf(B, bp);
        m.pp = Math.max(0, m.pp - (foe && hasAb(foe, "pressure") ? 2 : 1));
    }

    function canMove(B, bp, mv) {
        // sleep, freeze, paralysis, flinch, confusion, taunt...
        if (bp.mon.st === "slp") {
            bp.mon.slp = (bp.mon.slp || 1) - (hasAb(bp, "earlybird") ? 2 : 1);
            if (bp.mon.slp <= 0) { bp.mon.st = null; log(B, bpName(bp) + " woke up!"); cue(B, { k: "status", s: bp.side.i, st: null }); }
            else if (!(mv && mv.sleepUse)) { log(B, bpName(bp) + " is fast asleep."); tick(B, 14); return false; }
        }
        if (bp.mon.st === "frz") {
            if (mv && (mv.thaw || ["flamewheel", "sacredfire", "flareblitz", "scald", "steameruption", "fusionflare", "pyroball", "burnup", "matchagotcha", "scorchingsands"].indexOf(mv.id) >= 0) || Math.random() < 0.2) {
                bp.mon.st = null; log(B, bpName(bp) + " thawed out!"); cue(B, { k: "status", s: bp.side.i, st: null });
            } else { log(B, bpName(bp) + " is frozen solid!"); tick(B, 14); return false; }
        }
        if (bp.vol.flinch) { log(B, bpName(bp) + " flinched and couldn't move!"); tick(B, 14); bp.vol.flinch = false; return false; }
        if (bp.vol.confusion) {
            bp.vol.confusion--;
            if (bp.vol.confusion <= 0) { log(B, bpName(bp) + " snapped out of its confusion!"); delete bp.vol.confusion; }
            else {
                log(B, bpName(bp) + " is confused!");
                if (Math.random() < 1 / 3) {
                    let a = bp.stats[1] * STAGE_MULT(bp.stages.atk), d = bp.stats[2] * STAGE_MULT(bp.stages.def);
                    let dmg = Math.floor(Math.floor(Math.floor(2 * bp.mon.lv / 5 + 2) * 40 * a / d) / 50) + 2;
                    dmg = Math.floor(dmg * (85 + Math.floor(Math.random() * 16)) / 100);
                    log(B, "It hurt itself in its confusion!");
                    damage(B, bp, Math.max(1, dmg), null);
                    tick(B, 14);
                    return false;
                }
            }
        }
        if (bp.mon.st === "par" && Math.random() < 0.25) { log(B, bpName(bp) + " is paralyzed! It can't move!"); tick(B, 14); return false; }
        if (bp.vol.attract && Math.random() < 0.5) { log(B, bpName(bp) + " is immobilized by love!"); tick(B, 14); return false; }
        return true;
    }

    function moveData(id) {
        let mv = RM.move(id);
        if (!mv) return null;
        let o = JSON.parse(JSON.stringify(mv));
        o.id = id;
        return o;
    }

    function useMove(B, bp, id, isLast) {
        let mv = moveData(id) || moveData("struggle");
        let foe = foeOf(B, bp);
        bp.vol.movedThisTurn = true;
        bp.turnsOut++;
        if (!canMove(B, bp, mv)) { delete bp.vol.charging; if (bp.vol.rampage) delete bp.vol.rampage; return; }
        if (bp.vol.taunt && mv.c === "X") { log(B, bpName(bp) + " can't use " + mv.n + " after the taunt!"); tick(B, 12); return; }
        let charging = bp.vol.charging === id;
        if (!charging && id !== "struggle" && !bp.vol.rampage) deductPp(B, bp, id);
        if (holds(bp, "choice_band") || holds(bp, "choice_specs") || holds(bp, "choice_scarf")) bp.vol.choiceLock = id;
        // Metronome picks a random move
        if (mv.fx === "metronome") {
            let ids = Object.keys(RM.MOVES).filter((k) => { let m = RM.MOVES[k]; return !m.ns && k !== "metronome" && k !== "struggle" && m.c !== undefined; });
            log(B, bpName(bp) + " used Metronome!");
            tick(B, 10);
            mv = moveData(RM.pick(ids));
            id = mv.id;
        }
        // type-changing abilities
        if (mv.t === "normal" && mv.c !== "X") {
            let to = { pixilate: "fairy", refrigerate: "ice", aerilate: "flying", galvanize: "electric" }[bp.ab];
            if (to) { mv.t = to; mv.bp = Math.floor(mv.bp * 1.2); }
        }
        if (mv.fx === "weatherball" && B.weather) { mv.t = { rain: "water", sun: "fire", sand: "rock", snow: "ice" }[B.weather]; mv.bp = 100; }
        // two-turn moves
        let twoTurn = ["solarbeam", "solarblade", "skyattack", "skullbash", "razorwind", "fly", "dig", "dive", "bounce", "phantomforce", "shadowforce", "freezeshock", "iceburn", "geomancy", "meteorbeam", "electroshot"];
        if (twoTurn.indexOf(id) >= 0 && !charging) {
            let skip = (id === "solarbeam" || id === "solarblade") && B.weather === "sun" || id === "electroshot" && B.weather === "rain" || holds(bp, "power_herb");
            if (!skip) {
                bp.vol.charging = id;
                bp.vol.semi = ["fly", "bounce"].indexOf(id) >= 0 ? "air" : id === "dig" ? "ground" : id === "dive" ? "water" : id === "phantomforce" || id === "shadowforce" ? "gone" : null;
                log(B, bpName(bp) + { fly: " flew up high!", dig: " burrowed its way under the ground!", dive: " hid underwater!", bounce: " sprang up!", skullbash: " tucked in its head!", solarbeam: " absorbed light!", solarblade: " absorbed light!", phantomforce: " vanished instantly!", shadowforce: " vanished instantly!", meteorbeam: " is overflowing with space power!" }[id] || " is charging up!");
                if (id === "skullbash") boost(B, bp, { def: 1 }, false, bp);
                if (id === "meteorbeam" || id === "electroshot") boost(B, bp, { spa: 1 }, false, bp);
                cue(B, { k: "anim", s: bp.side.i, a: "cry" });
                tick(B, 18);
                return;
            }
        }
        delete bp.vol.charging; delete bp.vol.semi;
        log(B, bpName(bp) + " used " + mv.n + "!");
        RM.fire("moveUsed", B, bp, mv);
        bp.vol.lastMove = id;
        cue(B, { k: "anim", s: bp.side.i, a: mv.c === "P" ? "physical" : mv.c === "S" ? "special" : "cry", type: mv.t });
        tick(B, 12);

        // moves on yourself / the field
        if (mv.tg === "self" || mv.tg === "allySide" || mv.tg === "all" || mv.tg === "allyTeam" || mv.tg === "adjacentAllyOrSelf" || mv.tg === "foeSide" && mv.c === "X") {
            selfMove(B, bp, foe, mv);
            tick(B, 10);
            return;
        }
        if (!foe || !alive(foe)) { log(B, "But there was no target..."); tick(B, 10); return; }
        // protection
        if (foe.vol.protected && mv.pr && !mv.breaksProtect) {
            log(B, bpName(foe) + " protected itself!");
            if (mv.ct && foe.vol.protected === "spikyshield") damage(B, bp, Math.floor(maxHp(bp) / 8), null);
            if (mv.ct && foe.vol.protected === "kingsshield") boost(B, bp, { atk: -1 }, false, foe);
            if (mv.ct && foe.vol.protected === "banefulbunker") setStatus(B, bp, "psn", foe);
            if (mv.ct && foe.vol.protected === "burningbulwark") setStatus(B, bp, "brn", foe);
            if (mv.ct && foe.vol.protected === "silktrap") boost(B, bp, { spe: -1 }, false, foe);
            if (mv.ct && foe.vol.protected === "obstruct") boost(B, bp, { def: -2 }, false, foe);
            tick(B, 12);
            if (bp.vol.rampage) delete bp.vol.rampage;
            return;
        }
        // semi-invulnerable foe
        if (foe.vol.semi) {
            let hits = foe.vol.semi === "air" && ["thunder", "hurricane", "gust", "twister", "skyuppercut", "smackdown", "thousandarrows"].indexOf(id) >= 0 ||
                foe.vol.semi === "ground" && ["earthquake", "magnitude", "fissure"].indexOf(id) >= 0 ||
                foe.vol.semi === "water" && ["surf", "whirlpool"].indexOf(id) >= 0;
            if (!hits && !hasAb(bp, "noguard") && !hasAb(foe, "noguard")) { log(B, bpName(bp) + "'s attack missed!"); tick(B, 12); return; }
        }
        // fake out / first impression
        if ((mv.fx === "fakeout" || mv.fx === "firstimpression") && bp.turnsOut > 1) { log(B, "But it failed!"); tick(B, 10); return; }
        if (mv.fx === "suckerpunch" && (foe.vol.movedThisTurn || !foe.side.choice || foe.side.choice.a !== "move" || (RM.move(foe.side.choice.id) || {}).c === "X")) { log(B, "But it failed!"); tick(B, 10); return; }
        if (mv.fx === "dreameater" && foe.mon.st !== "slp") { log(B, "But it failed!"); tick(B, 10); return; }
        if (mv.fx === "snore" && bp.mon.st !== "slp") { log(B, "But it failed!"); tick(B, 10); return; }
        if (mv.fx === "focuspunch" && bp.vol.dmgTaken) { log(B, bpName(bp) + " lost its focus and couldn't move!"); tick(B, 10); return; }
        if (mv.fx === "sleeptalk") {
            if (bp.mon.st !== "slp") { log(B, "But it failed!"); tick(B, 10); return; }
            let others = bp.mon.mv.filter((m) => m.id !== "sleeptalk" && twoTurn.indexOf(m.id) < 0);
            if (!others.length) { log(B, "But it failed!"); return; }
            useMoveDirect(B, bp, foe, moveData(RM.pick(others).id), isLast);
            return;
        }
        useMoveDirect(B, bp, foe, mv, isLast);
    }

    function useMoveDirect(B, bp, foe, mv, isLast) {
        // immunities from abilities
        let absorbed = absorbAbility(B, bp, foe, mv);
        if (absorbed) { tick(B, 12); return; }
        // accuracy
        if (!hitCheck(B, bp, foe, mv)) {
            log(B, bpName(bp) + "'s attack missed!");
            tick(B, 12);
            if (["highjumpkick", "jumpkick", "supercellslam", "axekick"].indexOf(mv.id) >= 0) { log(B, bpName(bp) + " kept going and crashed!"); damage(B, bp, Math.floor(maxHp(bp) / 2), null); }
            if (bp.vol.rampage) delete bp.vol.rampage;
            return;
        }
        if (mv.c === "X") { statusMove(B, bp, foe, mv); tick(B, 12); return; }
        let eff = typeEffect(B, bp, foe, mv);
        if (eff === 0) { log(B, "It doesn't affect " + bpNameL(foe) + "..."); tick(B, 12); if (bp.vol.rampage) delete bp.vol.rampage; return; }
        if (mv.ohko) {
            if (foe.mon.lv > bp.mon.lv || hasAb(foe, "sturdy")) { log(B, "But it failed!"); tick(B, 12); return; }
            damage(B, foe, foe.mon.hp, bp); log(B, "It's a one-hit KO!"); tick(B, 16); return;
        }
        // hits
        let hits = 1;
        if (mv.hits) {
            if (Array.isArray(mv.hits)) {
                if (hasAb(bp, "skilllink")) hits = mv.hits[1];
                else if (mv.hits[0] === 2 && mv.hits[1] === 5) { let r = Math.random(); hits = holds(bp, "loaded_dice") ? (r < 0.5 ? 4 : 5) : r < 0.35 ? 2 : r < 0.7 ? 3 : r < 0.85 ? 4 : 5; }
                else hits = RM.randInt(mv.hits[0], mv.hits[1]);
            } else hits = mv.hits;
        }
        let total = 0, n = 0, crits = 0;
        for (let h = 0; h < hits; h++) {
            if (!alive(foe) || !alive(bp)) break;
            if (mv.fx === "triplekick" || mv.fx === "tripleaxel") mv.bp = (mv.id === "tripleaxel" ? 20 : 10) * (h + 1);
            let r = calcDamage(B, bp, foe, mv, eff, isLast);
            if (r.crit) crits++;
            // false swipe / endure / focus sash / sturdy keep 1 HP
            let dmg = r.dmg;
            if (dmg >= foe.mon.hp) {
                if (mv.id === "falseswipe" || mv.id === "holdback") dmg = foe.mon.hp - 1;
                else if (foe.vol.endure) { dmg = foe.mon.hp - 1; log(B, bpName(foe) + " endured the hit!"); }
                else if (foe.mon.hp === maxHp(foe) && (hasAb(foe, "sturdy") || holds(foe, "focus_sash"))) {
                    dmg = foe.mon.hp - 1;
                    log(B, bpName(foe) + (hasAb(foe, "sturdy") ? " endured the hit!" : " hung on using its Focus Sash!"));
                    if (holds(foe, "focus_sash")) consumeItem(B, foe);
                }
            }
            if (foe.vol.substitute && !mv.snd && mv.id !== "struggle") {
                foe.vol.substitute -= dmg;
                log(B, "The substitute took damage for " + bpNameL(foe) + "!");
                if (foe.vol.substitute <= 0) { delete foe.vol.substitute; log(B, bpName(foe) + "'s substitute faded!"); }
                total += dmg; n++;
                continue;
            }
            damage(B, foe, dmg, bp);
            foe.vol.dmgTaken = { amount: dmg, cat: mv.c, by: bp };
            total += dmg; n++;
            contactEffects(B, bp, foe, mv);
            tick(B, hits > 1 ? 8 : 0);
        }
        if (crits) log(B, crits > 1 ? "Critical hits!" : "A critical hit!");
        if (eff > 1) log(B, "It's super effective!");
        else if (eff < 1) log(B, "It's not very effective...");
        if (hits > 1) log(B, "The Pokemon was hit " + n + " time(s)!");
        tick(B, 14);
        // drain / recoil / life orb / shell bell
        if (mv.drain && total > 0 && alive(bp)) {
            let heal = Math.max(1, Math.round(total * mv.drain * (holds(bp, "big_root") ? 1.3 : 1)));
            if (hasAb(foe, "liquidooze")) { damage(B, bp, heal, null); log(B, bpName(bp) + " sucked up the liquid ooze!"); }
            else { healBp(B, bp, heal); log(B, bpName(foe) + " had its energy drained!"); }
        }
        if (mv.recoil && total > 0 && alive(bp) && !hasAb(bp, "rockhead") && !hasAb(bp, "magicguard")) {
            damage(B, bp, Math.max(1, Math.round(total * mv.recoil)), null); log(B, bpName(bp) + " was damaged by the recoil!");
        }
        if (mv.id === "struggle" && alive(bp)) { damage(B, bp, Math.max(1, Math.round(maxHp(bp) / 4)), null); log(B, bpName(bp) + " was damaged by the recoil!"); }
        if (mv.recoilHalfMax && alive(bp)) damage(B, bp, Math.round(maxHp(bp) / 2), null);
        if (holds(bp, "life_orb") && total > 0 && alive(bp) && !hasAb(bp, "magicguard") && !hasAb(bp, "sheerforce")) { damage(B, bp, Math.max(1, Math.floor(maxHp(bp) / 10)), null); log(B, bpName(bp) + " lost some of its HP!"); }
        if (holds(bp, "shell_bell") && total > 0 && alive(bp)) healBp(B, bp, Math.max(1, Math.floor(total / 8)));
        // secondary effects (not through a substitute, not with Sheer Force or Shield Dust)
        if (alive(bp) && total > 0 && !hasAb(bp, "sheerforce")) {
            (mv.sec || []).forEach((s) => {
                let ch = s.ch * (hasAb(bp, "serenegrace") ? 2 : 1);
                if (Math.random() * 100 >= ch) return;
                if (s.sbo) boost(B, bp, s.sbo, false, bp);
                if (!alive(foe) || hasAb(foe, "shielddust") || holds(foe, "covert_cloak")) return;
                if (s.st) setStatus(B, foe, s.st, bp);
                if (s.bo) boost(B, foe, s.bo, false, bp);
                if (s.vol === "flinch" && !foe.vol.movedThisTurn && !hasAb(foe, "innerfocus")) foe.vol.flinch = true;
                if (s.vol === "confusion") confuse(B, foe);
            });
            if (holds(bp, "kings_rock") && alive(foe) && !foe.vol.movedThisTurn && Math.random() < 0.1) foe.vol.flinch = true;
        }
        if (alive(bp) && mv.sbo) boost(B, bp, mv.sbo, false, bp);
        if (mv.svol === "mustrecharge" || mv.recharge || ["hyperbeam", "gigaimpact", "blastburn", "hydrocannon", "frenzyplant", "rockwrecker", "roaroftime", "prismaticlaser", "eternabeam", "meteorassault"].indexOf(mv.id) >= 0) bp.vol.recharge = true;
        // rampage moves
        if (mv.fx === "outrage" || mv.fx === "thrash" || mv.fx === "petaldance" || mv.id === "ragingfury") {
            if (!bp.vol.rampage) bp.vol.rampage = { move: mv.id, turns: RM.randInt(2, 3) };
            bp.vol.rampage.turns--;
            if (bp.vol.rampage.turns <= 0) { delete bp.vol.rampage; confuse(B, bp, true); }
        }
        if (mv.fx === "rapidspin" && alive(bp)) { delete bp.vol.leechseed; delete bp.vol.trapped; boost(B, bp, { spe: 1 }, false, bp); }
        if (mv.fx === "knockoff" && alive(foe) && foe.mon.held && !foe.vol.itemGone) { log(B, bpName(bp) + " knocked off " + bpNameL(foe) + "'s " + RM.items.name(foe.mon.held) + "!"); foe.vol.itemGone = true; }
        if (mv.fx === "payday" && bp.side.uuid) bp.side.payday = (bp.side.payday || 0) + bp.mon.lv * 5;
        if (mv.selfKO && alive(bp)) damage(B, bp, bp.mon.hp, null);
        if (mv.pivot && alive(bp) && bp.side.kind === "npc") { let nx = bp.side.mons.findIndex((x, i) => i !== bp.side.active && alive(x)); if (nx >= 0) doSwitch(B, bp.side, nx, false); }
        if (mv.force && alive(foe) && alive(bp)) forceOut(B, bp, foe);
        if (!alive(foe) && hasAb(bp, "moxie")) boost(B, bp, { atk: 1 }, false, bp);
        if (!alive(foe) && foe.vol.destinybond) { log(B, bpName(foe) + " took its attacker down with it!"); damage(B, bp, bp.mon.hp, null); }
        berryCheck(B, foe); berryCheck(B, bp);
    }

    function forceOut(B, bp, foe) {
        if (B.kind === "wild" && foe.side.kind === "wild") { log(B, bpName(foe) + " fled!"); endBattle(B, -1, null, "fled"); return; }
        if (B.kind === "wild" && bp.side.kind === "wild") { log(B, bpName(foe) + " was blown away!"); endBattle(B, -1, null, "fled"); return; }
        let others = foe.side.mons.map((x, i) => i).filter((i) => i !== foe.side.active && alive(foe.side.mons[i]));
        if (!others.length) return;
        doSwitch(B, foe.side, RM.pick(others), true);
    }

    function hitCheck(B, bp, foe, mv) {
        if (!mv.acc || hasAb(bp, "noguard") || hasAb(foe, "noguard")) return true;
        if (mv.c === "X" && mv.tg === "self") return true;
        let acc = mv.acc;
        if (B.weather === "rain" && (mv.id === "thunder" || mv.id === "hurricane")) return true;
        if (B.weather === "snow" && mv.id === "blizzard") return true;
        if (B.weather === "sun" && (mv.id === "thunder" || mv.id === "hurricane")) acc = 50;
        let stage = RM.clamp(bp.stages.acc - (hasAb(bp, "unaware") ? 0 : foe.stages.eva), -6, 6);
        if (hasAb(bp, "keeneye") || hasAb(bp, "mindseye")) stage = RM.clamp(bp.stages.acc - Math.min(0, foe.stages.eva), -6, 6);
        acc *= ACC_MULT(stage);
        if (hasAb(bp, "compoundeyes")) acc *= 1.3;
        if (hasAb(bp, "hustle") && mv.c === "P") acc *= 0.8;
        if (holds(bp, "wide_lens")) acc *= 1.1;
        if (holds(bp, "zoom_lens") && foe.vol.movedThisTurn) acc *= 1.2;
        if (holds(foe, "bright_powder") || holds(foe, "lax_incense")) acc *= 0.9;
        if (B.weather === "sand" && hasAb(foe, "sandveil") || B.weather === "snow" && hasAb(foe, "snowcloak")) acc *= 0.8;
        return Math.random() * 100 < acc;
    }

    function typeEffect(B, bp, foe, mv) {
        if (mv.t === "ground" && !grounded(foe) && mv.id !== "thousandarrows") return 0;
        let types = typesOf(foe), m = 1;
        types.forEach((t) => {
            let e = (RM.TYPE_CHART[mv.t] || {})[t];
            if (e === undefined) e = 1;
            if (e === 0 && (hasAb(bp, "scrappy") || hasAb(bp, "mindseye")) && t === "ghost" && (mv.t === "normal" || mv.t === "fighting")) e = 1;
            if (e === 0 && mv.noImm) e = 1;
            m *= e;
        });
        if (mv.id === "freezedry" && types.includes("water")) m *= 4;
        if (hasAb(foe, "wonderguard") && m <= 1 && mv.c !== "X") return 0;
        if (mv.fixed !== undefined && m > 0) return 1;
        return m;
    }

    /** Water/Volt Absorb, Flash Fire, Levitate-like immunities, Lightning Rod... true when the move is absorbed. */
    function absorbAbility(B, bp, foe, mv) {
        if (!foe || !alive(foe) || mv.tg === "self" || hasAb(bp, "moldbreaker")) return false;
        let heal = (frac) => { if (foe.mon.hp < maxHp(foe)) { healBp(B, foe, Math.floor(maxHp(foe) * frac)); } log(B, bpName(foe) + "'s " + RM.abilityName(foe.ab) + " made the move useless!"); return true; };
        if (mv.t === "water" && (hasAb(foe, "waterabsorb") || hasAb(foe, "dryskin"))) return heal(0.25);
        if (mv.t === "electric" && hasAb(foe, "voltabsorb")) return heal(0.25);
        if (mv.t === "ground" && hasAb(foe, "eartheater")) return heal(0.25);
        if (mv.t === "fire" && hasAb(foe, "flashfire")) { foe.vol.flashfire = true; log(B, bpName(foe) + "'s Flash Fire raised the power of its Fire-type moves!"); return true; }
        if (mv.t === "fire" && hasAb(foe, "wellbakedbody")) { boost(B, foe, { def: 2 }, false, foe); return true; }
        if (mv.t === "electric" && (hasAb(foe, "lightningrod") || hasAb(foe, "motordrive"))) { boost(B, foe, hasAb(foe, "motordrive") ? { spe: 1 } : { spa: 1 }, false, foe); log(B, bpName(foe) + " took the attack!"); return true; }
        if (mv.t === "water" && hasAb(foe, "stormdrain")) { boost(B, foe, { spa: 1 }, false, foe); log(B, bpName(foe) + " took the attack!"); return true; }
        if (mv.t === "grass" && hasAb(foe, "sapsipper")) { boost(B, foe, { atk: 1 }, false, foe); log(B, bpName(foe) + " took the attack!"); return true; }
        if (mv.snd && hasAb(foe, "soundproof")) { log(B, bpName(foe) + "'s Soundproof blocks the move!"); return true; }
        if ((mv.id.indexOf("powder") >= 0 || mv.id.indexOf("spore") >= 0) && (typesOf(foe).includes("grass") || hasAb(foe, "overcoat") || holds(foe, "safety_goggles"))) { log(B, "It doesn't affect " + bpNameL(foe) + "..."); return true; }
        if (hasAb(bp, "prankster") && mv.c === "X" && typesOf(foe).includes("dark") && mv.tg !== "self") { log(B, "It doesn't affect " + bpNameL(foe) + "..."); return true; }
        return false;
    }

    function basePower(B, bp, foe, mv) {
        let p = mv.bp || 0;
        let hpFrac = bp.mon.hp / maxHp(bp);
        switch (mv.fx) {
            case "flail": case "reversal": { let r = Math.floor(48 * bp.mon.hp / maxHp(bp)); p = r <= 1 ? 200 : r <= 4 ? 150 : r <= 9 ? 100 : r <= 16 ? 80 : r <= 32 ? 40 : 20; break; }
            case "eruption": case "waterspout": p = Math.max(1, Math.floor(150 * hpFrac)); break;
            case "gyroball": p = Math.min(150, Math.floor(25 * effSpeed(B, foe) / Math.max(1, effSpeed(B, bp))) + 1); break;
            case "electroball": { let r = effSpeed(B, bp) / Math.max(1, effSpeed(B, foe)); p = r >= 4 ? 150 : r >= 3 ? 120 : r >= 2 ? 80 : r >= 1 ? 60 : 40; break; }
            case "lowkick": case "grassknot": { let w = (RM.species(foe.mon.sp).wt || 100) / 10; p = w >= 200 ? 120 : w >= 100 ? 100 : w >= 50 ? 80 : w >= 25 ? 60 : w >= 10 ? 40 : 20; break; }
            case "heavyslam": case "heatcrash": { let r = (RM.species(bp.mon.sp).wt || 1) / Math.max(1, RM.species(foe.mon.sp).wt || 1); p = r >= 5 ? 120 : r >= 4 ? 100 : r >= 3 ? 80 : r >= 2 ? 60 : 40; break; }
            case "return": p = Math.max(1, Math.floor((bp.mon.fr || 0) * 10 / 25)); break;
            case "frustration": p = Math.max(1, Math.floor((255 - (bp.mon.fr || 0)) * 10 / 25)); break;
            case "facade": if (bp.mon.st && bp.mon.st !== "slp" && bp.mon.st !== "frz") p *= 2; break;
            case "hex": if (foe.mon.st) p *= 2; break;
            case "venoshock": if (foe.mon.st === "psn" || foe.mon.st === "tox") p *= 2; break;
            case "acrobatics": if (!bp.mon.held || bp.vol.itemGone) p *= 2; break;
            case "knockoff": if (foe.mon.held && !foe.vol.itemGone) p = Math.floor(p * 1.5); break;
            case "brine": if (foe.mon.hp * 2 <= maxHp(foe)) p *= 2; break;
            case "wakeupslap": if (foe.mon.st === "slp") p *= 2; break;
            case "smellingsalts": if (foe.mon.st === "par") p *= 2; break;
            case "payback": if (foe.vol.movedThisTurn) p *= 2; break;
            case "revenge": case "avalanche": if (bp.vol.dmgTaken && bp.vol.dmgTaken.by === foe) p *= 2; break;
            case "assurance": if (foe.vol.dmgTaken) p *= 2; break;
            case "storedpower": case "powertrip": { let s = 0; ["atk", "def", "spa", "spd", "spe", "acc", "eva"].forEach((k) => { if (bp.stages[k] > 0) s += bp.stages[k]; }); p = 20 + 20 * s; break; }
            case "punishment": { let s = 0; ["atk", "def", "spa", "spd", "spe", "acc", "eva"].forEach((k) => { if (foe.stages[k] > 0) s += foe.stages[k]; }); p = Math.min(200, 60 + 20 * s); break; }
            case "crushgrip": case "wringout": p = Math.max(1, Math.floor(120 * foe.mon.hp / maxHp(foe))); break;
            case "hardpress": p = Math.max(1, Math.floor(100 * foe.mon.hp / maxHp(foe))); break;
            case "rollout": case "iceball": { bp.vol.rollout = (bp.vol.rollout || 0) + 1; p = p * Math.pow(2, Math.min(4, bp.vol.rollout - 1)); if (bp.vol.rollout >= 5) bp.vol.rollout = 0; break; }
            case "furycutter": { bp.vol.fury = Math.min(4, (bp.vol.fury || 0) + 1); p = Math.min(160, p * Math.pow(2, bp.vol.fury - 1)); break; }
            case "present": { let r = Math.random(); p = r < 0.4 ? 40 : r < 0.7 ? 80 : r < 0.8 ? 120 : 0; break; }
            case "magnitude": { let r = Math.random() * 100; p = r < 5 ? 10 : r < 15 ? 30 : r < 35 ? 50 : r < 65 ? 70 : r < 85 ? 90 : r < 95 ? 110 : 150; break; }
            case "solarbeam": case "solarblade": if (B.weather && B.weather !== "sun") p = Math.floor(p / 2); break;
        }
        if (mv.fx !== "furycutter") bp.vol.fury = 0;
        return p;
    }

    /** Showdown's Gen 9 damage formula. */
    function calcDamage(B, bp, foe, mv, eff, isLast) {
        if (mv.fixed === "level") return { dmg: bp.mon.lv, crit: false };
        if (typeof mv.fixed === "number") return { dmg: mv.fixed, crit: false };
        switch (mv.fx) {
            case "superfang": case "ruination": case "naturesmadness": return { dmg: Math.max(1, Math.floor(foe.mon.hp / 2)), crit: false };
            case "endeavor": return { dmg: Math.max(0, foe.mon.hp - bp.mon.hp), crit: false };
            case "finalgambit": { let d = bp.mon.hp; bp.mon.hp = 0; hpCue(B, bp); return { dmg: d, crit: false }; }
            case "psywave": return { dmg: Math.max(1, Math.floor(bp.mon.lv * (50 + Math.floor(Math.random() * 101)) / 100)), crit: false };
            case "counter": return { dmg: bp.vol.dmgTaken && bp.vol.dmgTaken.cat === "P" ? bp.vol.dmgTaken.amount * 2 : 0, crit: false };
            case "mirrorcoat": return { dmg: bp.vol.dmgTaken && bp.vol.dmgTaken.cat === "S" ? bp.vol.dmgTaken.amount * 2 : 0, crit: false };
            case "metalburst": return { dmg: bp.vol.dmgTaken ? Math.floor(bp.vol.dmgTaken.amount * 1.5) : 0, crit: false };
        }
        let power = basePower(B, bp, foe, mv);
        if (power <= 0) return { dmg: 0, crit: false };
        // ability / item power modifiers
        if (hasAb(bp, "technician") && power <= 60) power = Math.floor(power * 1.5);
        if (hasAb(bp, "ironfist") && mv.pun) power = Math.floor(power * 1.2);
        if (hasAb(bp, "strongjaw") && mv.bite) power = Math.floor(power * 1.5);
        if (hasAb(bp, "toughclaws") && mv.ct) power = Math.floor(power * 1.3);
        if (hasAb(bp, "sheerforce") && mv.sec) power = Math.floor(power * 1.3);
        if (hasAb(bp, "reckless") && mv.recoil) power = Math.floor(power * 1.2);
        if (hasAb(bp, "punkrock") && mv.snd) power = Math.floor(power * 1.3);
        if (hasAb(bp, "sharpness") && ["slash", "cut", "nightslash", "leafblade", "xscissor", "psychocut", "sacredsword", "airslash", "aerialace", "furycutter", "solarblade", "razorshell", "crosspoison", "aquacutter", "kowtowcleave", "stoneaxe", "ceaselessedge", "bitterblade", "behemothblade", "secretsword"].indexOf(mv.id) >= 0) power = Math.floor(power * 1.5);
        if (hasAb(bp, "analytic") && isLast) power = Math.floor(power * 1.3);
        if (hasAb(bp, "sandforce") && B.weather === "sand" && ["rock", "ground", "steel"].indexOf(mv.t) >= 0) power = Math.floor(power * 1.3);
        if (bp.vol.flashfire && mv.t === "fire") power = Math.floor(power * 1.5);
        let low = bp.mon.hp * 3 <= maxHp(bp);
        if (low && (hasAb(bp, "overgrow") && mv.t === "grass" || hasAb(bp, "blaze") && mv.t === "fire" || hasAb(bp, "torrent") && mv.t === "water" || hasAb(bp, "swarm") && mv.t === "bug")) power = Math.floor(power * 1.5);
        const TYPE_ITEMS = { charcoal: "fire", mystic_water: "water", miracle_seed: "grass", magnet: "electric", never_melt_ice: "ice", black_belt: "fighting",
            poison_barb: "poison", soft_sand: "ground", sharp_beak: "flying", twisted_spoon: "psychic", silver_powder: "bug", hard_stone: "rock",
            spell_tag: "ghost", dragon_fang: "dragon", black_glasses: "dark", metal_coat: "steel", silk_scarf: "normal", fairy_feather: "fairy" };
        if (bp.mon.held && !bp.vol.itemGone && TYPE_ITEMS[bp.mon.held] === mv.t) power = Math.floor(power * 1.2);
        if (holds(bp, "muscle_band") && mv.c === "P" || holds(bp, "wise_glasses") && mv.c === "S") power = Math.floor(power * 1.1);
        if (holds(bp, "punching_glove") && mv.pun) power = Math.floor(power * 1.1);
        if (foe.vol.semi === "ground" && (mv.id === "earthquake" || mv.id === "magnitude")) power *= 2;
        if (foe.vol.semi === "water" && (mv.id === "surf" || mv.id === "whirlpool")) power *= 2;
        if (hasAb(foe, "dryskin") && mv.t === "fire") power = Math.floor(power * 1.25);
        if (hasAb(foe, "heatproof") && mv.t === "fire") power = Math.floor(power * 0.5);

        // critical hit
        let stage = (mv.crit ? Math.min(3, mv.crit === 9 ? 3 : mv.crit - 1) : 0) + (bp.vol.focus ? 2 : 0) + (hasAb(bp, "superluck") ? 1 : 0) +
            (holds(bp, "scope_lens") || holds(bp, "razor_claw") ? 1 : 0) + (holds(bp, "leek") && bp.mon.sp.indexOf("farfetchd") === 0 ? 2 : 0);
        let crit = !hasAb(foe, "battlearmor") && !hasAb(foe, "shellarmor") && Math.random() < CRIT_CHANCE[Math.min(3, stage)];
        if (foe.side.screens.luckychant) crit = false;

        // attack and defense
        let physical = mv.c === "P";
        let atkMon = mv.offMon === "target" ? foe : bp;
        let aKey = mv.offStat === "def" ? "def" : physical ? "atk" : "spa";
        let dKey = mv.defStat === "def" || mv.id === "psyshock" || mv.id === "psystrike" || mv.id === "secretsword" ? "def" : physical ? "def" : "spd";
        let aStage = atkMon.stages[aKey], dStage = foe.stages[dKey];
        if (hasAb(foe, "unaware")) aStage = 0;
        if (hasAb(bp, "unaware") || mv.id === "chipaway" || mv.id === "sacredsword" || mv.id === "darkestlariat") dStage = 0;
        if (crit) { aStage = Math.max(0, aStage); dStage = Math.min(0, dStage); }
        let A = atkMon.stats[STAT_IDX[aKey]] * STAGE_MULT(aStage);
        let D = foe.stats[STAT_IDX[dKey]] * STAGE_MULT(dStage);
        if (aKey === "atk") {
            if (hasAb(bp, "hugepower") || hasAb(bp, "purepower")) A *= 2;
            if (hasAb(bp, "guts") && bp.mon.st) A *= 1.5;
            if (hasAb(bp, "hustle")) A *= 1.5;
            if (holds(bp, "choice_band")) A *= 1.5;
            if (hasAb(bp, "gorillatactics")) A *= 1.5;
        } else if (aKey === "spa") {
            if (holds(bp, "choice_specs")) A *= 1.5;
            if (hasAb(bp, "solarpower") && B.weather === "sun") A *= 1.5;
        }
        if (hasAb(foe, "thickfat") && (mv.t === "fire" || mv.t === "ice")) A *= 0.5;
        if (hasAb(foe, "waterbubble") && mv.t === "fire") A *= 0.5;
        if (hasAb(bp, "waterbubble") && mv.t === "water") A *= 2;
        if (dKey === "def" && hasAb(foe, "marvelscale") && foe.mon.st) D *= 1.5;
        if (dKey === "def" && hasAb(foe, "furcoat")) D *= 2;
        if (dKey === "spd" && holds(foe, "assault_vest")) D *= 1.5;
        if (holds(foe, "eviolite") && RM.species(foe.mon.sp).evo.length) D *= 1.5;
        if (B.weather === "sand" && dKey === "spd" && typesOf(foe).includes("rock")) D *= 1.5;
        if (B.weather === "snow" && dKey === "def" && typesOf(foe).includes("ice")) D *= 1.5;
        A = Math.max(1, Math.floor(A)); D = Math.max(1, Math.floor(D));

        let dmg = Math.floor(Math.floor(Math.floor(2 * bp.mon.lv / 5 + 2) * power * A / D) / 50) + 2;
        // weather
        if (B.weather === "rain") { if (mv.t === "water") dmg = Math.floor(dmg * 1.5); else if (mv.t === "fire") dmg = Math.floor(dmg * 0.5); }
        if (B.weather === "sun") { if (mv.t === "fire" || mv.id === "hydrosteam") dmg = Math.floor(dmg * 1.5); else if (mv.t === "water") dmg = Math.floor(dmg * 0.5); }
        if (crit) dmg = Math.floor(dmg * (hasAb(bp, "sniper") ? 2.25 : 1.5));
        dmg = Math.floor(dmg * (85 + Math.floor(Math.random() * 16)) / 100);
        if (typesOf(bp).includes(mv.t) && mv.id !== "struggle") dmg = Math.floor(dmg * (hasAb(bp, "adaptability") ? 2 : 1.5));
        dmg = Math.floor(dmg * eff);
        if (physical && bp.mon.st === "brn" && !hasAb(bp, "guts") && mv.fx !== "facade") dmg = Math.floor(dmg * 0.5);
        // other modifiers
        let screen = physical ? foe.side.screens.reflect || foe.side.screens.auroraveil : foe.side.screens.lightscreen || foe.side.screens.auroraveil;
        if (screen && !crit && mv.id !== "brickbreak" && mv.id !== "psychicfangs") dmg = Math.floor(dmg * 0.5);
        if (eff > 1 && (hasAb(foe, "filter") || hasAb(foe, "solidrock") || hasAb(foe, "prismarmor"))) dmg = Math.floor(dmg * 0.75);
        if (foe.mon.hp === maxHp(foe) && (hasAb(foe, "multiscale") || hasAb(foe, "shadowshield"))) dmg = Math.floor(dmg * 0.5);
        if (eff < 1 && hasAb(bp, "tintedlens")) dmg *= 2;
        if (eff > 1 && holds(bp, "expert_belt")) dmg = Math.floor(dmg * 1.2);
        if (holds(bp, "life_orb")) dmg = Math.floor(dmg * 1.3);
        if (hasAb(foe, "fluffy") && mv.ct) dmg = Math.floor(dmg * 0.5);
        if (hasAb(foe, "fluffy") && mv.t === "fire") dmg *= 2;
        if (hasAb(foe, "icescales") && !physical) dmg = Math.floor(dmg * 0.5);
        if (hasAb(foe, "punkrock") && mv.snd) dmg = Math.floor(dmg * 0.5);
        if (mv.id === "falseswipe" && dmg >= foe.mon.hp) dmg = foe.mon.hp - 1;
        return { dmg: Math.max(1, dmg), crit: crit };
    }

    function contactEffects(B, bp, foe, mv) {
        if (!mv.ct || !alive(bp) || holds(bp, "protective_pads") || hasAb(bp, "longreach")) return;
        if ((hasAb(foe, "roughskin") || hasAb(foe, "ironbarbs")) && !hasAb(bp, "magicguard")) { damage(B, bp, Math.max(1, Math.floor(maxHp(bp) / 8)), null); log(B, bpName(bp) + " was hurt by " + bpNameL(foe) + "'s " + RM.abilityName(foe.ab) + "!"); }
        if (holds(foe, "rocky_helmet") && !hasAb(bp, "magicguard")) { damage(B, bp, Math.max(1, Math.floor(maxHp(bp) / 6)), null); log(B, bpName(bp) + " was hurt by the Rocky Helmet!"); }
        if (Math.random() < 0.3) {
            if (hasAb(foe, "static")) setStatus(B, bp, "par", foe);
            else if (hasAb(foe, "flamebody")) setStatus(B, bp, "brn", foe);
            else if (hasAb(foe, "poisonpoint")) setStatus(B, bp, "psn", foe);
            else if (hasAb(foe, "effectspore") && !typesOf(bp).includes("grass")) setStatus(B, bp, RM.pick(["psn", "par", "slp"]), foe);
            else if (hasAb(foe, "cutecharm") && bp.mon.g !== "N" && foe.mon.g !== "N" && bp.mon.g !== foe.mon.g) { bp.vol.attract = true; log(B, bpName(bp) + " fell in love!"); }
        }
        if (hasAb(bp, "poisontouch") && Math.random() < 0.3) setStatus(B, foe, "psn", bp);
    }

    /** Status moves aimed at the foe. */
    function statusMove(B, bp, foe, mv) {
        if (foe.vol.substitute && mv.tg !== "self" && !mv.snd) { log(B, "But it failed!"); return; }
        let did = false;
        if (mv.st) { did = setStatus(B, foe, mv.st, bp, true) || did; }
        if (mv.bo) {
            if (foe.side.screens.mist && Object.keys(mv.bo).some((k) => mv.bo[k] < 0)) log(B, bpName(foe) + " is protected by the mist!");
            else did = boost(B, foe, mv.bo, false, bp) || did;
        }
        if (mv.vol === "confusion") did = confuse(B, foe) || did;
        if (mv.vol === "attract") { if (bp.mon.g !== "N" && foe.mon.g !== "N" && bp.mon.g !== foe.mon.g && !hasAb(foe, "oblivious")) { foe.vol.attract = true; log(B, bpName(foe) + " fell in love!"); did = true; } }
        switch (mv.fx) {
            case "leechseed":
                if (typesOf(foe).includes("grass") || foe.vol.leechseed) { log(B, "It doesn't affect " + bpNameL(foe) + "..."); return; }
                foe.vol.leechseed = true; log(B, bpName(foe) + " was seeded!"); did = true; break;
            case "yawn": if (!foe.mon.st && !foe.vol.yawn) { foe.vol.yawn = 2; log(B, bpName(bp) + " made " + bpNameL(foe) + " drowsy!"); did = true; } break;
            case "taunt": if (!foe.vol.taunt && !hasAb(foe, "oblivious")) { foe.vol.taunt = 3; log(B, bpName(foe) + " fell for the taunt!"); did = true; } break;
            case "disable": if (foe.vol.lastMove && !foe.vol.disable) { foe.vol.disable = { move: foe.vol.lastMove, turns: 4 }; log(B, bpName(foe) + "'s " + (RM.move(foe.vol.lastMove) || {}).n + " was disabled!"); did = true; } break;
            case "roar": case "whirlwind": forceOut(B, bp, foe); did = true; break;
            case "block": case "meanlook": case "spiderweb": foe.vol.trapped = true; log(B, bpName(foe) + " can no longer escape!"); did = true; break;
            case "painsplit": { let avg = Math.floor((bp.mon.hp + foe.mon.hp) / 2); bp.mon.hp = Math.min(maxHp(bp), avg); foe.mon.hp = Math.min(maxHp(foe), avg); hpCue(B, bp); hpCue(B, foe); log(B, "The battlers shared their pain!"); did = true; break; }
            case "psychup": foe.stages && Object.keys(foe.stages).forEach((k) => { bp.stages[k] = foe.stages[k]; }); log(B, bpName(bp) + " copied " + bpNameL(foe) + "'s stat changes!"); did = true; break;
            case "topsyturvy": Object.keys(foe.stages).forEach((k) => { foe.stages[k] = -foe.stages[k]; }); log(B, bpName(foe) + "'s stat changes were reversed!"); did = true; break;
            case "curse":
                if (typesOf(bp).includes("ghost")) { damage(B, bp, Math.floor(maxHp(bp) / 2), null); foe.vol.curse = true; log(B, bpName(bp) + " cut its own HP and put a curse on " + bpNameL(foe) + "!"); did = true; }
                break;
            case "transform": log(B, "But it failed!"); return;
        }
        if (mv.id === "trick" || mv.id === "switcheroo") { let a = bp.mon.held, b = foe.mon.held; if (a || b) { bp.mon.held = b; foe.mon.held = a; log(B, bpName(bp) + " switched items with its target!"); did = true; } }
        if (mv.id === "haze") { [bp, foe].forEach((x) => Object.keys(x.stages).forEach((k) => { x.stages[k] = 0; })); log(B, "All stat changes were eliminated!"); did = true; }
        if (!did && !mv.fx && !mv.st && !mv.bo && !mv.vol) log(B, "But nothing happened!");
        else if (!did) log(B, "But it failed!");
    }

    /** Status moves on yourself or your side. */
    function selfMove(B, bp, foe, mv) {
        let did = false;
        if (mv.bo) did = boost(B, bp, mv.bo, false, bp) || did;
        if (mv.sbo) did = boost(B, bp, mv.sbo, false, bp) || did;
        if (mv.heal) {
            let frac = mv.heal;
            if (["synthesis", "morningsun", "moonlight"].indexOf(mv.id) >= 0) frac = B.weather === "sun" ? 2 / 3 : B.weather ? 0.25 : 0.5;
            if (mv.id === "shoreup" && B.weather === "sand") frac = 2 / 3;
            if (bp.mon.hp >= maxHp(bp)) { log(B, bpName(bp) + "'s HP is full!"); return; }
            healBp(B, bp, Math.floor(maxHp(bp) * frac)); log(B, bpName(bp) + " had its HP restored."); did = true;
            if (mv.fx === "roost") bp.vol.roosted = true;
        }
        if (mv.weather) {
            let w = { raindance: "rain", sunnyday: "sun", sandstorm: "sand", hail: "snow", snowscape: "snow", chillyreception: "snow" }[mv.id] || mv.weather;
            w = w === "sunnyday" ? "sun" : w === "raindance" ? "rain" : w === "hail" ? "snow" : w;
            if (B.weather === w) { log(B, "But it failed!"); return; }
            setWeather(B, w, holds(bp, { rain: "damp_rock", sun: "heat_rock", sand: "smooth_rock", snow: "icy_rock" }[w]) ? 8 : 5); did = true;
        }
        let S = bp.side;
        switch (mv.fx) {
            case "protect": case "detect": case "kingsshield": case "spikyshield": case "banefulbunker": case "obstruct": case "silktrap": case "burningbulwark": case "endure": {
                let chance = 1 / Math.pow(3, bp.vol.protectCount || 0);
                if (Math.random() >= chance || foe && foe.vol.movedThisTurn) { bp.vol.protectCount = 0; log(B, "But it failed!"); return; }
                if (mv.fx === "endure") { bp.vol.endure = true; log(B, bpName(bp) + " braced itself!"); }
                else { bp.vol.protected = mv.fx; log(B, bpName(bp) + " protected itself!"); }
                bp.vol.protectCount = (bp.vol.protectCount || 0) + 1; bp.vol.keepProtect = true; return;
            }
            case "rest":
                if (bp.mon.hp >= maxHp(bp) || hasAb(bp, "insomnia") || hasAb(bp, "vitalspirit")) { log(B, "But it failed!"); return; }
                bp.mon.st = "slp"; bp.mon.slp = 3; bp.mon.hp = maxHp(bp); hpCue(B, bp); cue(B, { k: "status", s: S.i, st: "slp" });
                log(B, bpName(bp) + " slept and became healthy!"); return;
            case "reflect": case "lightscreen": case "auroraveil": case "safeguard": case "mist": case "luckychant":
                if (mv.fx === "auroraveil" && B.weather !== "snow") { log(B, "But it failed!"); return; }
                if (S.screens[mv.fx]) { log(B, "But it failed!"); return; }
                S.screens[mv.fx] = holds(bp, "light_clay") && mv.fx !== "safeguard" && mv.fx !== "mist" ? 8 : 5;
                let team = S.kind === "player" && !S.foe ? "your team" : "the opposing team";
                log(B, { reflect: "Reflect made " + team + " stronger against physical moves!", lightscreen: "Light Screen made " + team + " stronger against special moves!", auroraveil: "Aurora Veil made " + team + " stronger against physical and special moves!", safeguard: team.charAt(0).toUpperCase() + team.slice(1) + " cloaked itself in a mystical veil!", mist: team.charAt(0).toUpperCase() + team.slice(1) + " became shrouded in mist!", luckychant: "Lucky Chant shielded " + team + " from critical hits!" }[mv.fx]);
                return;
            case "bellydrum":
                if (bp.mon.hp <= maxHp(bp) / 2 || bp.stages.atk >= 6) { log(B, "But it failed!"); return; }
                damage(B, bp, Math.floor(maxHp(bp) / 2), null); bp.stages.atk = 6; log(B, bpName(bp) + " cut its own HP and maximized its Attack!"); return;
            case "focusenergy": if (bp.vol.focus) { log(B, "But it failed!"); return; } bp.vol.focus = true; log(B, bpName(bp) + " is getting pumped!"); return;
            case "refresh": if (!bp.mon.st || bp.mon.st === "slp" || bp.mon.st === "frz") { log(B, "But it failed!"); return; } bp.mon.st = null; cue(B, { k: "status", s: S.i, st: null }); log(B, bpName(bp) + "'s status returned to normal!"); return;
            case "healbell": case "aromatherapy": S.mons.forEach((x) => { x.mon.st = null; x.mon.slp = 0; }); cue(B, { k: "status", s: S.i, st: null }); log(B, "A bell chimed!"); return;
            case "haze": [bp, foe].forEach((x) => x && Object.keys(x.stages).forEach((k) => { x.stages[k] = 0; })); log(B, "All stat changes were eliminated!"); return;
            case "substitute":
                if (bp.vol.substitute || bp.mon.hp <= Math.floor(maxHp(bp) / 4)) { log(B, "But it failed!"); return; }
                damage(B, bp, Math.floor(maxHp(bp) / 4), null); bp.vol.substitute = Math.floor(maxHp(bp) / 4); log(B, bpName(bp) + " put in a substitute!"); return;
            case "wish": S.wish = { turns: 2, amount: Math.floor(maxHp(bp) / 2), from: RM.mon.name(bp.mon) }; log(B, bpName(bp) + " made a wish!"); return;
            case "ingrain": bp.vol.ingrain = true; bp.vol.trapped = true; log(B, bpName(bp) + " planted its roots!"); return;
            case "aquaring": bp.vol.aquaring = true; log(B, "A veil of water surrounded " + bpNameL(bp) + "!"); return;
            case "destinybond": bp.vol.destinybond = true; log(B, bpName(bp) + " is hoping to take its attacker down with it!"); return;
            case "perishsong": [bp, foe].forEach((x) => { if (x && !x.vol.perish) x.vol.perish = 4; }); log(B, "All Pokemon that heard the song will faint in three turns!"); return;
            case "memento": if (foe) boost(B, foe, { atk: -2, spa: -2 }, false, bp); damage(B, bp, bp.mon.hp, null); return;
            case "healingwish": case "lunardance": S.healingWish = true; damage(B, bp, bp.mon.hp, null); return;
            case "teleport": if (B.kind === "wild") { log(B, bpName(bp) + " teleported away!"); endBattle(B, -1, null, "fled"); return; } break;
            case "splash": log(B, "But nothing happened!"); return;
            case "celebrate": log(B, "Congratulations, " + (S.name || "Trainer") + "!"); return;
            case "curse":
                if (!typesOf(bp).includes("ghost")) { boost(B, bp, { spe: -1, atk: 1, def: 1 }, false, bp); return; }
                if (foe) { damage(B, bp, Math.floor(maxHp(bp) / 2), null); foe.vol.curse = true; log(B, bpName(bp) + " cut its own HP and put a curse on " + bpNameL(foe) + "!"); }
                return;
            case "defog": delete bp.vol.leechseed; if (foe) foe.side.screens = {}; log(B, "The obstacles were blown away!"); return;
        }
        if (!did && !mv.bo && !mv.sbo && !mv.heal && !mv.weather) log(B, "But nothing happened!");
    }

    // ---------------------------------------------------------------------------------------------
    //  hp, statuses, stat stages
    // ---------------------------------------------------------------------------------------------
    function damage(B, bp, amount, by) {
        amount = Math.max(0, Math.floor(amount));
        if (amount <= 0) return 0;
        let before = bp.mon.hp;
        bp.mon.hp = Math.max(0, bp.mon.hp - amount);
        cue(B, { k: "anim", s: bp.side.i, a: "hurt" });
        hpCue(B, bp);
        return before - bp.mon.hp;
    }
    function healBp(B, bp, amount) {
        if (!alive(bp)) return 0;
        let before = bp.mon.hp;
        bp.mon.hp = Math.min(maxHp(bp), bp.mon.hp + Math.max(0, Math.floor(amount)));
        if (bp.mon.hp !== before) { hpCue(B, bp); cue(B, { k: "fx", s: bp.side.i, p: "minecraft:heart" }); }
        return bp.mon.hp - before;
    }

    /** Gives a major status. quiet: no "But it failed" lines (secondary effects). Returns true when it took. */
    function setStatus(B, bp, st, by, fromMove) {
        if (!alive(bp)) return false;
        let fail = (why) => { if (fromMove) log(B, why || "But it failed!"); return false; };
        if (bp.mon.st) return fail(bpName(bp) + " is already " + STATUS_NAME[bp.mon.st] + "!");
        if (bp.side.screens.safeguard && by && by.side !== bp.side) return fail(bpName(bp) + " is protected by Safeguard!");
        let imm = [];
        typesOf(bp).forEach((t) => { imm = imm.concat(RM.TYPE_STATUS_IMMUNE[t] || []); });
        if ((st === "psn" || st === "tox") && by && hasAb(by, "corrosion")) imm = imm.filter((x) => x !== "psn" && x !== "tox");
        if (imm.indexOf(st) >= 0) return fail("It doesn't affect " + bpNameL(bp) + "...");
        if (st === "par" && typesOf(bp).includes("electric")) return fail("It doesn't affect " + bpNameL(bp) + "...");
        const AB_IMM = { slp: ["insomnia", "vitalspirit", "sweetveil", "comatose"], par: ["limber"], psn: ["immunity", "pastelveil"], tox: ["immunity", "pastelveil"], brn: ["waterveil", "waterbubble", "thermalexchange"], frz: ["magmaarmor"] };
        if ((AB_IMM[st] || []).indexOf(bp.ab) >= 0) return fail(bpName(bp) + "'s " + RM.abilityName(bp.ab) + " prevents it!");
        if (hasAb(bp, "leafguard") && B.weather === "sun") return fail();
        if (st === "frz" && B.weather === "sun") return false;
        bp.mon.st = st;
        if (st === "slp") bp.mon.slp = RM.randInt(1, 3) + 1;
        if (st === "tox") bp.toxN = 0;
        log(B, bpName(bp) + { brn: " was burned!", par: " is paralyzed! It may be unable to move!", psn: " was poisoned!", tox: " was badly poisoned!", slp: " fell asleep!", frz: " was frozen solid!" }[st]);
        cue(B, { k: "status", s: bp.side.i, st: st });
        if (hasAb(bp, "synchronize") && by && by !== bp && (st === "brn" || st === "par" || st === "psn" || st === "tox")) setStatus(B, by, st, bp, false);
        berryCheck(B, bp);
        return true;
    }
    function confuse(B, bp, quiet) {
        if (!alive(bp) || bp.vol.confusion || hasAb(bp, "owntempo")) { if (!quiet) log(B, bp.vol.confusion ? bpName(bp) + " is already confused!" : "But it failed!"); return false; }
        if (bp.side.screens.safeguard && !quiet) { log(B, bpName(bp) + " is protected by Safeguard!"); return false; }
        bp.vol.confusion = RM.randInt(2, 5);
        log(B, bpName(bp) + (quiet ? " became confused due to fatigue!" : " became confused!"));
        return true;
    }
    /** Changes stat stages with the main series' messages. Returns true when anything changed. */
    function boost(B, bp, boosts, intimidate, by) {
        if (!alive(bp)) return false;
        let changed = false;
        Object.keys(boosts).forEach((k) => {
            let n = boosts[k];
            if (!n || bp.stages[k] === undefined) return;
            if (n < 0 && by && by.side !== bp.side && (hasAb(bp, "clearbody") || hasAb(bp, "whitesmoke") || hasAb(bp, "fullmetalbody") || holds(bp, "clear_amulet") ||
                hasAb(bp, "hypercutter") && k === "atk" || hasAb(bp, "keeneye") && k === "acc" || hasAb(bp, "bigpecks") && k === "def")) {
                log(B, bpName(bp) + "'s " + (holds(bp, "clear_amulet") ? "Clear Amulet" : RM.abilityName(bp.ab)) + " prevents its stats from being lowered!"); return;
            }
            if (hasAb(bp, "contrary")) n = -n;
            if (hasAb(bp, "simple")) n *= 2;
            let before = bp.stages[k];
            bp.stages[k] = RM.clamp(before + n, -6, 6);
            let d = bp.stages[k] - before;
            let stat = RM.STAT_NAMES[k] || k;
            if (d === 0) log(B, bpName(bp) + "'s " + stat + " won't go any " + (n > 0 ? "higher!" : "lower!"));
            else {
                changed = true;
                let a = Math.abs(d);
                log(B, bpName(bp) + "'s " + stat + (d > 0 ? (a >= 3 ? " rose drastically!" : a === 2 ? " rose sharply!" : " rose!") : (a >= 3 ? " severely fell!" : a === 2 ? " harshly fell!" : " fell!")));
                cue(B, { k: "stage", s: bp.side.i, stat: k, v: bp.stages[k] });
                if (d < 0 && by && by.side !== bp.side) {
                    if (hasAb(bp, "defiant")) boost(B, bp, { atk: 2 }, false, bp);
                    if (hasAb(bp, "competitive")) boost(B, bp, { spa: 2 }, false, bp);
                }
            }
        });
        return changed;
    }

    function consumeItem(B, bp) { if (bp.mon.held) { bp.vol.itemGone = true; bp.vol.consumed = bp.mon.held; } }
    /** Held berries that trigger on their own. */
    function berryCheck(B, bp) {
        if (!bp || !alive(bp) || !bp.mon.held || bp.vol.itemGone) return;
        let id = bp.mon.held, low = bp.mon.hp * 2 <= maxHp(bp), quarter = bp.mon.hp * 4 <= maxHp(bp) || hasAb(bp, "gluttony") && low;
        let use = (text) => { log(B, bpName(bp) + " ate its " + RM.items.name(id) + "! " + (text || "")); consumeItem(B, bp); delete bp.mon.held; };
        if (id === "oran_berry" && low) { healBp(B, bp, 10); use(); }
        else if (id === "sitrus_berry" && low) { healBp(B, bp, Math.floor(maxHp(bp) / 4)); use(); }
        else if ((id === "figy_berry" || id === "wiki_berry" || id === "mago_berry" || id === "aguav_berry" || id === "iapapa_berry") && quarter) { healBp(B, bp, Math.floor(maxHp(bp) / 3)); use(); }
        else if (id === "lum_berry" && (bp.mon.st || bp.vol.confusion)) { bp.mon.st = null; delete bp.vol.confusion; cue(B, { k: "status", s: bp.side.i, st: null }); use(); }
        else if (id === "cheri_berry" && bp.mon.st === "par" || id === "chesto_berry" && bp.mon.st === "slp" || id === "pecha_berry" && (bp.mon.st === "psn" || bp.mon.st === "tox") ||
            id === "rawst_berry" && bp.mon.st === "brn" || id === "aspear_berry" && bp.mon.st === "frz") { bp.mon.st = null; cue(B, { k: "status", s: bp.side.i, st: null }); use(); }
        else if (id === "persim_berry" && bp.vol.confusion) { delete bp.vol.confusion; use(); }
        else if (quarter && { liechi_berry: "atk", ganlon_berry: "def", petaya_berry: "spa", apicot_berry: "spd", salac_berry: "spe" }[id]) { let s = {}; s[{ liechi_berry: "atk", ganlon_berry: "def", petaya_berry: "spa", apicot_berry: "spd", salac_berry: "spe" }[id]] = 1; use(); boost(B, bp, s, false, bp); }
        else if (id === "leppa_berry") { let m = bp.mon.mv.find((x) => x.pp === 0); if (m) { m.pp = Math.min(RM.mon.maxPp(m), 10); use(); } }
    }

    // ---------------------------------------------------------------------------------------------
    //  end of turn
    // ---------------------------------------------------------------------------------------------
    function endOfTurn(B) {
        tick(B, 4);
        // weather
        if (B.weather) {
            B.weatherTurns--;
            if (B.weatherTurns <= 0) { log(B, { rain: "The rain stopped.", sun: "The harsh sunlight faded.", sand: "The sandstorm subsided.", snow: "The snow stopped." }[B.weather]); B.weather = null; cue(B, { k: "weather", w: null }); }
            else if (B.weather === "sand") {
                speedOrder(B.sides.map(active)).forEach((bp) => {
                    if (!alive(bp) || typesOf(bp).some((t) => t === "rock" || t === "ground" || t === "steel") || ["sandveil", "sandrush", "sandforce", "overcoat", "magicguard"].indexOf(bp.ab) >= 0 || holds(bp, "safety_goggles")) return;
                    log(B, bpName(bp) + " is buffeted by the sandstorm!"); damage(B, bp, Math.max(1, Math.floor(maxHp(bp) / 16)), null);
                });
            }
        }
        speedOrder(B.sides.map(active)).forEach((bp) => {
            if (!alive(bp) || B.over) return;
            let S = bp.side, mh = maxHp(bp), magic = hasAb(bp, "magicguard");
            if (S.wish) { S.wish.turns--; if (S.wish.turns <= 0) { log(B, S.wish.from + "'s wish came true!"); healBp(B, bp, S.wish.amount); delete S.wish; } }
            if (B.weather === "rain" && (hasAb(bp, "raindish") || hasAb(bp, "dryskin"))) healBp(B, bp, Math.floor(mh / (hasAb(bp, "dryskin") ? 8 : 16)));
            if (B.weather === "sun" && (hasAb(bp, "dryskin") || hasAb(bp, "solarpower")) && !magic) damage(B, bp, Math.floor(mh / 8), null);
            if (B.weather === "snow" && hasAb(bp, "icebody")) healBp(B, bp, Math.floor(mh / 16));
            if (bp.vol.aquaring) healBp(B, bp, Math.floor(mh / 16));
            if (bp.vol.ingrain) healBp(B, bp, Math.floor(mh / 16));
            if (holds(bp, "leftovers") && bp.mon.hp < mh) { healBp(B, bp, Math.max(1, Math.floor(mh / 16))); log(B, bpName(bp) + " restored a little HP using its Leftovers!"); }
            if (holds(bp, "black_sludge")) { if (typesOf(bp).includes("poison")) healBp(B, bp, Math.max(1, Math.floor(mh / 16))); else if (!magic) { damage(B, bp, Math.max(1, Math.floor(mh / 8)), null); log(B, bpName(bp) + " was hurt by the Black Sludge!"); } }
            if (bp.vol.leechseed && !magic) {
                let foe = foeOf(B, bp), d = damage(B, bp, Math.max(1, Math.floor(mh / 8)), null);
                log(B, bpName(bp) + "'s health is sapped by Leech Seed!");
                if (foe && alive(foe)) healBp(B, foe, d);
            }
            if (alive(bp) && hasAb(bp, "shedskin") && bp.mon.st && Math.random() < 1 / 3) { bp.mon.st = null; cue(B, { k: "status", s: S.i, st: null }); log(B, bpName(bp) + "'s Shed Skin cured its status!"); }
            if (alive(bp) && !magic) {
                if (bp.mon.st === "brn") { log(B, bpName(bp) + " was hurt by its burn!"); damage(B, bp, Math.max(1, Math.floor(mh / 16)), null); }
                else if (bp.mon.st === "psn") { if (hasAb(bp, "poisonheal")) healBp(B, bp, Math.floor(mh / 8)); else { log(B, bpName(bp) + " was hurt by poison!"); damage(B, bp, Math.max(1, Math.floor(mh / 8)), null); } }
                else if (bp.mon.st === "tox") { bp.toxN = Math.min(15, (bp.toxN || 0) + 1); if (hasAb(bp, "poisonheal")) healBp(B, bp, Math.floor(mh / 8)); else { log(B, bpName(bp) + " was hurt by poison!"); damage(B, bp, Math.max(1, Math.floor(mh * bp.toxN / 16)), null); } }
            }
            if (alive(bp) && bp.vol.curse && !magic) { log(B, bpName(bp) + " is afflicted by the curse!"); damage(B, bp, Math.max(1, Math.floor(mh / 4)), null); }
            if (bp.vol.yawn) { bp.vol.yawn--; if (bp.vol.yawn <= 0) { delete bp.vol.yawn; setStatus(B, bp, "slp", null, false); } }
            if (bp.vol.taunt) { bp.vol.taunt--; if (bp.vol.taunt <= 0) { delete bp.vol.taunt; log(B, bpName(bp) + " shook off the taunt!"); } }
            if (bp.vol.disable) { bp.vol.disable.turns--; if (bp.vol.disable.turns <= 0) { delete bp.vol.disable; log(B, bpName(bp) + " is no longer disabled!"); } }
            if (bp.vol.perish) { bp.vol.perish--; log(B, bpName(bp) + "'s perish count fell to " + bp.vol.perish + "."); if (bp.vol.perish <= 0) damage(B, bp, bp.mon.hp, null); }
            if (alive(bp) && hasAb(bp, "speedboost") && bp.turnsOut > 0) boost(B, bp, { spe: 1 }, false, bp);
            if (alive(bp) && holds(bp, "flame_orb") && !bp.mon.st) setStatus(B, bp, "brn", null, false);
            if (alive(bp) && holds(bp, "toxic_orb") && !bp.mon.st) setStatus(B, bp, "tox", null, false);
            berryCheck(B, bp);
            delete bp.vol.endure;
            delete bp.vol.roosted;
            bp.vol.movedLast = true;
            if (!bp.vol.keepProtect) bp.vol.protectCount = 0;
            delete bp.vol.keepProtect;
        });
        B.sides.forEach((S) => {
            Object.keys(S.screens).forEach((k) => {
                S.screens[k]--;
                if (S.screens[k] <= 0) { delete S.screens[k]; log(B, { reflect: "Reflect", lightscreen: "Light Screen", auroraveil: "Aurora Veil", safeguard: "Safeguard", mist: "Mist", luckychant: "Lucky Chant" }[k] + " wore off!"); }
            });
        });
        tick(B, 6);
    }

    /** Handles fainted Pokemon: experience for the winner, and the battle's end when a side has nobody left. */
    function checkFaints(B) {
        let ended = false;
        B.sides.forEach((S) => {
            let bp = active(S);
            if (!bp || alive(bp) || bp.vol.faintDone) return;
            bp.vol.faintDone = true;
            log(B, bpName(bp) + " fainted!");
            cue(B, { k: "faint", s: S.i, idx: S.active });
            tick(B, 24);
            bp.mon.st = null; bp.mon.slp = 0;
            if (S.kind === "player") { RM.mon.friendship(bp.mon, -1); bp.mon.ft = Date.now(); }
            RM.fire("faint", B, bp);
            let other = B.sides[1 - S.i];
            if (other.kind === "player" && (S.kind !== "player" || RM.cfg("allowExperienceFromPvP", true))) giveExp(B, other, bp);
            if (S.healingWish) { delete S.healingWish; }
        });
        B.sides.forEach((S) => {
            if (ended) return;
            if (!S.mons.some(alive)) { ended = true; endBattle(B, 1 - S.i, null, "won"); }
        });
        return ended;
    }

    /** Cobblemon's StandardExperienceCalculator, with participants sharing like Showdown's Gen 6+ Exp. Share. */
    function giveExp(B, S, fainted) {
        let p = RM.online(S.uuid);
        let foeMon = fainted.mon, sp = RM.species(foeMon.sp);
        let mult = RM.cfg("experienceMultiplier", 2);
        S.mons.forEach((bp) => {
            let participated = !!S.participants[bp.mon.u];
            if (!participated && !holds(bp, "exp_share")) return;
            if (!alive(bp) && !RM.cfg("awardExperienceToFaintedPokemon", false)) return;
            let partMult = participated ? 1 : RM.cfg("experienceShareMultiplier", 0.5);
            let term1 = (sp.xp * foeMon.lv) / 5;
            let term3 = Math.pow((2 * foeMon.lv + 10) / (foeMon.lv + bp.mon.lv + 10), 2.5);
            let nonOt = bp.mon.ot && bp.mon.ot !== S.uuid ? 1.5 : 1;
            let lucky = holds(bp, "lucky_egg") ? RM.cfg("luckyEggMultiplier", 1.5) : 1;
            let evo = RM.evo && RM.evo.levelReady(bp.mon) ? 1.2 : 1;
            let aff = (bp.mon.fr || 0) >= 220 ? 1.2 : 1;
            let xp = Math.round((term1 * partMult * term3 + 1) * nonOt * lucky * evo * aff * mult);
            let hooked = RM.fire("experience", p, bp.mon, xp, foeMon);
            if (typeof hooked === "number") xp = Math.round(hooked);
            if (xp <= 0 || bp.mon.lv >= RM.cfg("maxPokemonLevel", 100)) return;
            // EVs (power items add 8 to their stat)
            let ev = sp.ev.slice();
            let power = { power_weight: 0, power_bracer: 1, power_belt: 2, power_lens: 3, power_band: 4, power_anklet: 5 }[bp.mon.held];
            if (power !== undefined) ev[power] += 8;
            if (holds(bp, "macho_brace")) ev = ev.map((v) => v * 2);
            RM.mon.addEvs(bp.mon, ev);
            let before = bp.mon.lv;
            let r = RM.mon.gainXp(bp.mon, xp, p);
            log(B, RM.mon.name(bp.mon) + " gained " + xp + " Exp. Points!");
            if (bp.mon.lv > before) {
                let oldStats = bp.stats;
                bp.stats = RM.mon.calcStats(bp.mon);
                log(B, RM.mon.name(bp.mon) + " grew to level " + bp.mon.lv + "!");
                cue(B, { k: "level", s: S.i, u: bp.mon.u, lv: bp.mon.lv, old: oldStats, stats: bp.stats });
                r.learned.forEach((m) => log(B, RM.mon.name(bp.mon) + " learned " + (RM.move(m) || {}).n + "!"));
                r.pending.forEach((m) => log(B, RM.mon.name(bp.mon) + " wants to learn " + (RM.move(m) || {}).n + "."));
                if (S.active === S.mons.indexOf(bp)) hpCue(B, bp);
                bp.levelResult = bp.levelResult || { learned: [], pending: [], levels: 0 };
                bp.levelResult.levels += r.levels;
            }
            cue(B, { k: "xp", s: S.i, u: bp.mon.u, xp: bp.mon.xp, lv: bp.mon.lv, xpLv: RM.expForLevel(RM.species(bp.mon.sp).g, bp.mon.lv), xpNext: RM.expForLevel(RM.species(bp.mon.sp).g, bp.mon.lv + 1) });
            tick(B, 10);
        });
    }

    // ---------------------------------------------------------------------------------------------
    //  items and balls in battle
    // ---------------------------------------------------------------------------------------------
    function useItem(B, S, c) {
        let p = RM.online(S.uuid);
        let target = S.mons.find((x) => x.mon.u === c.target) || active(S);
        if (!p || !target) return;
        let r = RM.items.apply(p, target.mon, c.item, c.move, target);
        log(B, S.name + " used " + RM.items.name(c.item) + "!");
        if (r.ok) {
            if (p.getGameMode() !== "creative") p.takeItem("rm_" + c.item, 1);
            if (target === active(S)) { hpCue(B, target); cue(B, { k: "status", s: S.i, st: target.mon.st }); cue(B, { k: "fx", s: S.i, p: "minecraft:happy_villager" }); }
            if (r.msg) log(B, String(r.msg).replace(/&./g, ""));
        } else log(B, "But it had no effect.");
        tick(B, 18);
    }

    function throwBall(B, S, ballId) {
        let p = RM.online(S.uuid), foeS = B.sides[1 - S.i], target = active(foeS);
        if (!p || !target || foeS.kind !== "wild") return;
        let e = RPG.world.entityByUuid(foeS.wildEntity);
        log(B, S.name + " threw a " + RM.items.name(ballId) + "!");
        tick(B, 10);
        let res = RM.capture.calculate(p, e, target.mon, ballId, B);
        cue(B, { k: "ball", s: foeS.i, ball: ballId, shakes: res.shakes, ok: res.ok, crit: res.crit });
        RPG.schedule(Math.max(1, B.t), () => RM.capture.playShakes(e, ballId, res.shakes, res.ok, res.crit));
        tick(B, 20 + res.shakes * 20);
        if (res.ok) {
            log(B, "Gotcha! " + RM.mon.name(target.mon) + " was caught!");
            tick(B, 16);
            B.caught = { ball: ballId, mon: target.mon };
            endBattle(B, S.i, null, "caught");
        } else {
            log(B, ["Oh no! The Pokemon broke free!", "Aww! It appeared to be caught!", "Argh! Almost had it!", "Gah! It was so close, too!"][Math.min(3, res.shakes)]);
            tick(B, 12);
        }
    }

    // ---------------------------------------------------------------------------------------------
    //  ending
    // ---------------------------------------------------------------------------------------------
    function savePlayers(B) {
        B.sides.forEach((S) => {
            if (S.kind !== "player") return;
            let p = RM.online(S.uuid);
            if (!p) return;
            let party = RM.store.party(p);
            S.mons.forEach((bp) => {
                let i = party.findIndex((m) => m.u === bp.mon.u);
                if (i < 0) return;
                let m = JSON.parse(JSON.stringify(bp.mon));
                if (bp.vol.consumed && m.held === bp.vol.consumed) delete m.held;
                party[i] = m;
            });
            RM.store.setParty(p, party);
        });
    }

    /** winner: side index, or -1 for nobody (fled / cancelled). */
    function endBattle(B, winner, text, how) {
        if (B.over) return;
        B.over = true;
        B.winner = winner; B.how = how;
        if (text) log(B, text);
        B.sides.forEach((S) => {
            if (S.kind === "player" && winner === S.i && how !== "fled") {
                let foe = B.sides[1 - S.i];
                if (foe.kind === "npc") { log(B, S.name + " defeated " + foe.name + "!"); }
                if (S.payday) { let p = RM.online(S.uuid); if (p) { p.addMoney(S.payday); log(B, S.name + " picked up " + S.payday + " coins!"); } }
            }
            if (S.kind === "player" && winner >= 0 && winner !== S.i) log(B, S.name + " is out of usable Pokemon!");
        });
        savePlayers(B);
        // caught: the Pokemon joins the party / PC
        if (how === "caught" && B.caught) {
            let p = RM.online(B.sides[winner].uuid);
            let e = RPG.world.entityByUuid(B.sides[1 - winner].wildEntity);
            if (p) RPG.schedule(Math.max(1, B.t), () => RM.capture.finish(p, e, B.caught.mon, B.caught.ball, true));
        }
        flushEvents(B, false);
        RPG.schedule(Math.max(10, B.busyUntil - RPG.world.gameTime(B.center.dim) + 30), () => cleanup(B));
        RM.fire("battleEnd", B, winner, how);
        let npcSide = B.sides.find((S) => S.kind === "npc");
        if (npcSide && npcSide.onEnd) { try { npcSide.onEnd(B, winner === npcSide.i ? "npc" : winner >= 0 ? "player" : "none"); } catch (e) { RPG.log("[RagnaMon] npc battle end: " + e); } }
    }

    function cleanup(B) {
        if (!LIST[B.id]) return;
        B.over = true;
        B.sides.forEach((S) => {
            if (S.kind === "wild") {
                let e = RPG.world.entityByUuid(S.wildEntity);
                if (e && B.how !== "caught") {
                    let mon = S.mons[0].mon;
                    if (mon.hp <= 0) { e.removeTag("rm_battle"); e.setAI(true); e.invulnerable = false; e.setVar("rm", mon); RM.world.rollDrops(mon).forEach((d) => RPG.world.dropItem(e.dimension, e.x, e.y + 0.3, e.z, d.item, d.count)); e.remove(); }
                    else { e.setVar("rm", mon); e.removeTag("rm_battle"); e.setVar("rm.battle", null); e.setAI(true); e.setHealth(Math.min(e.maxHealth, Math.max(1, mon.hp))); }
                }
            } else {
                Object.keys(S.entities).forEach((u) => { let e = RPG.world.entityByUuid(S.entities[u]); if (e) e.remove(); });
                S.entities = {};
            }
            if (S.uuid) {
                delete BY[S.uuid];
                let p = RM.online(S.uuid);
                if (p) {
                    RPG.net.send(p, "rm_battle", { id: B.id, over: true, closed: true });
                    // the lead walks out with its trainer again, if it's still standing
                    let lead = S.mons[S.active];
                    if (lead && alive(lead) && RM.out && RM.cfg("battle.sendOutAfterBattle", true)) RPG.schedule(5, () => RM.out.sendOut(p, lead.mon.u, true));
                    RM.store.dirty(p);
                    S.mons.forEach((bp) => { if (bp.levelResult && RM.evo) { let found = RM.store.find(p, bp.mon.u); if (found) { RM.evo.afterLevel(p, found.mon, bp.levelResult); RM.store.save(p, found.mon); } } });
                }
            }
        });
        delete LIST[B.id];
    }
    BT.end = function (B, winner, how) { endBattle(B, winner === undefined ? -1 : winner, null, how || "cancelled"); };
    BT.activeOf = function (p) { let B = BT.of(p); if (!B) return null; let S = sideOf(B, p); return S ? active(S) : null; };
    BT.sideOf = sideOf;
    BT.active = active;
    BT.flush = flushEvents;
    BT.stateFor = stateFor;

    // ---------------------------------------------------------------------------------------------
    //  starting battles from the world
    // ---------------------------------------------------------------------------------------------
    /** A player throws (sends out) a party Pokemon at a wild one. */
    BT.startWild = function (p, wild, leadUid) {
        if (BT.of(p)) { RM.msg(p, "&cYou're already in a battle."); return null; }
        if (!RM.world.isWild(wild)) return null;
        if (wild.hasTag("rm_battle")) { RM.msg(p, "&cThat Pokemon is already battling."); return null; }
        if (p.distanceTo(wild) > RM.cfg("battle.wildMaxDistance", 12)) { RM.msg(p, "&cThat Pokemon is too far away."); return null; }
        if (!RM.store.firstAble(p)) { RM.msg(p, "&cYou don't have a Pokemon that can battle."); return null; }
        let mon = wild.getVar("rm", null);
        if (!mon || mon.hp <= 0) return null;
        return BT.start({ kind: "wild", a: { player: p, lead: leadUid }, b: { wild: wild }, center: { dim: wild.dimension, x: (p.x + wild.x) / 2, y: (p.y + wild.y) / 2, z: (p.z + wild.z) / 2 } });
    };
    /** Starts a trainer battle (server addons, NPCs): team is a list of Pokemon (RAGNAMON.create). */
    BT.startNpc = function (p, opts) {
        if (BT.of(p) || !RM.store.firstAble(p)) return null;
        let npc = opts.npc || null;
        let c = npc ? { dim: npc.dimension, x: (p.x + npc.x) / 2, y: p.y, z: (p.z + npc.z) / 2 } : { dim: p.dimension, x: p.x, y: p.y, z: p.z };
        return BT.start({ kind: "npc", a: { player: p }, b: { npc: npc, name: opts.name || (npc ? npc.customName || npc.name : "Trainer"), team: opts.team, ai: opts.ai, onEnd: opts.onEnd }, center: c, rewards: opts.rewards });
    };
    const CHALLENGES = {};
    BT.challenge = function (p, q) {
        if (!q || q.uuid === p.uuid) return;
        if (BT.of(p) || BT.of(q)) { RM.msg(p, "&cOne of you is already battling."); return; }
        if (p.dimension !== q.dimension || p.distanceTo(q) > RM.cfg("battle.pvpMaxDistance", 32)) { RM.msg(p, "&c" + q.name + " is too far away."); return; }
        if (!RM.store.firstAble(p)) { RM.msg(p, "&cYou don't have a Pokemon that can battle."); return; }
        let mine = CHALLENGES[q.uuid];
        if (CHALLENGES[p.uuid] && CHALLENGES[p.uuid].from === q.uuid && Date.now() - CHALLENGES[p.uuid].at < 60000) { BT.accept(p); return; }
        CHALLENGES[q.uuid] = { from: p.uuid, at: Date.now() };
        RM.msg(p, "&7Battle challenge sent to &f" + q.name + "&7.");
        q.tellRich([RM.cfg("prefix", ""), "&f" + p.name + " &ewants to battle! ", { text: "&a[Accept]", command: "/pokebattle accept", hover: "Accept the battle" }, " ", { text: "&c[Decline]", command: "/pokebattle deny", hover: "Decline" }]);
        q.playSound("minecraft:block.note_block.pling", 0.6, 1.4);
    };
    BT.accept = function (p) {
        let c = CHALLENGES[p.uuid];
        delete CHALLENGES[p.uuid];
        if (!c || Date.now() - c.at > 60000) { RM.msg(p, "&cYou have no battle challenge."); return; }
        let q = RM.online(c.from);
        if (!q) { RM.msg(p, "&cThat player left."); return; }
        if (!RM.store.firstAble(p)) { RM.msg(p, "&cYou don't have a Pokemon that can battle."); return; }
        BT.start({ kind: "pvp", a: { player: q }, b: { player: p }, center: { dim: p.dimension, x: (p.x + q.x) / 2, y: p.y, z: (p.z + q.z) / 2 } });
    };
    BT.deny = function (p) { let c = CHALLENGES[p.uuid]; delete CHALLENGES[p.uuid]; if (c) { let q = RM.online(c.from); if (q) RM.msg(q, "&c" + p.name + " declined the battle."); RM.msg(p, "&7Declined."); } };

    // ---------------------------------------------------------------------------------------------
    //  upkeep: distance, disconnects, turn timers
    // ---------------------------------------------------------------------------------------------
    RPG.on("serverTick", () => {
        Object.keys(LIST).forEach((id) => {
            let B = LIST[id];
            if (B.over) return;
            let far = RM.cfg("battle.fleeDistance", 32);
            B.sides.forEach((S) => {
                if (!S.uuid || B.over) return;
                let p = RM.online(S.uuid);
                if (!p || !p.isAlive()) { endBattle(B, 1 - S.i, null, "left"); return; }
                if (p.dimension !== B.center.dim || Math.sqrt((p.x - B.center.x) * (p.x - B.center.x) + (p.z - B.center.z) * (p.z - B.center.z)) > far) {
                    if (B.kind === "wild") { RM.msg(p, "&7You left the battle."); endBattle(B, -1, null, "fled"); }
                    else endBattle(B, 1 - S.i, S.name + " left the battle.", "left");
                }
            });
            if (B.sides[1].kind === "wild" && !B.over) { let e = RPG.world.entityByUuid(B.sides[1].wildEntity); if (!e) endBattle(B, -1, null, "cancelled"); }
            let secs = RM.cfg("battle.turnSeconds", 0);
            if (!B.over && secs > 0 && B.kind === "pvp" && Date.now() - B.lastActivity > secs * 1000) {
                B.sides.forEach((S) => { if (S.need === "move" && !S.choice) { S.choice = aiChoice(B, S); S.choice.ai = true; S.need = null; } });
                B.lastActivity = Date.now();
                maybeResolve(B);
            }
        });
    });
    RPG.on("playerLeave", (p) => { let B = BT.of(p); if (B && !B.over) { let S = sideOf(B, p); endBattle(B, B.kind === "wild" ? -1 : 1 - S.i, null, "left"); } });
    RPG.net.on("rm_battle", (p, d) => BT.choose(p, d));
})();
