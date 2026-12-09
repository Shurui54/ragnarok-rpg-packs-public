// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - Cobblemon's battle action effects (the timelines moves, statuses and stat changes play)
// =====================================================================================
//  data/ragnamon/action_effects.json holds Cobblemon's own timelines (tools/gen_action_effects.py
//  copies data/cobblemon/action_effects/). A timeline is a list of keyframes run one after another:
//    add_holds / remove_holds   what the battle waits for (here: the time "effects" is released)
//    pause                      wait (seconds), optionally only when its condition holds
//    animation                  a named animation on the entities its entityCondition picks (default:
//                               the user): the first name in the list the species has; then wait "delay"
//    entity_particles           a Bedrock particle effect at the locators of those entities, aimed at
//                               the targets' targetLocators when given; then wait "delay"
//    entity_sound               a sound at those entities
//    entity_molang              MoLang run on those entities: q.sound(id), q.particle(id, locator),
//                               q.play_animation(q.bedrock_stateful(group, name)) (a generic whole-model
//                               animation such as Tackle's lunge)
//    molang                     MoLang run once (the parts used in battle effects)
//    sequence / parallel / fork nested keyframes, as Cobblemon runs them
//  As in Cobblemon, the server runs the timeline and tells the clients what to draw when (the
//  "rm_vfx" message with fx "afx"; client/scripts/26_rm_actionfx.js draws it with the engine's
//  Bedrock particle runtime). Animations play on the server. A move without a timeline of its own
//  plays "generic_move", and "<move>_<species>" wins over "<move>", as in Cobblemon.
//
//  RM.afx.effectFor(move, species)   the timeline id a move plays
//  RM.afx.plan(id, ctx)              {dur, hold}: seconds until the timeline ends and until it
//                                    releases the "effects" hold (what the battle waits for)
//  RM.afx.run(id, ctx)               plays it; returns the same {dur, hold}
//  ctx = {users: [entity], targets: [entity], move: {name, type, damage_category}, missed: [entityId],
//         hurt: [entityId], failed: bool, hitCount: n, targetFainted: bool, send: fn(message),
//         model: fn(entity) -> species model}
// =====================================================================================

RM.afx = {};
(function () {
    const A = RM.afx;
    let data = null;
    try { data = RPG.files.readFrom("ragnamon", "ragnamon/action_effects.json"); } catch (e) { data = null; }
    if (!data) { try { data = RPG.files.read("ragnamon/action_effects.json"); } catch (e2) { data = null; } }
    A.EFFECTS = data || {};
    A.ready = Object.keys(A.EFFECTS).length > 0;
    if (!A.ready) RPG.log("[RagnaMon] missing data file ragnamon/action_effects.json: battles use the simple move visuals");

    A.has = (id) => !!A.EFFECTS[id];
    /** Cobblemon's lookup: "<move>_<species>", then "<move>", then "generic_move". */
    A.effectFor = (move, species) => (species && A.EFFECTS[move + "_" + species] ? move + "_" + species : A.EFFECTS[move] ? move : "generic_move");
    /** Cobblemon status names for Showdown's ids (statuses/<name>.json). */
    A.STATUS = { brn: "burn", par: "paralysis", psn: "poison", tox: "poisonbadly", slp: "sleep", confusion: "confused", attract: "attract" };

    const ns = (id) => { id = String(id || ""); return id.indexOf(":") < 0 ? "ragnamon:" + id : id.replace(/^cobblemon:/, "ragnamon:"); };
    const has = (list, e) => !!e && (list || []).indexOf(e.entityId) >= 0;

    function env(ctx, entity, isUser, out) {
        const ent = entity ? { is_user: isUser ? 1 : 0, uuid: entity.entityId, is_on_ground: entity.onGround ? 1 : 0 } : {};
        const missed = (u) => (u === undefined ? ((ctx.missed || []).length ? 1 : 0) : (ctx.missed || []).indexOf(u) >= 0 ? 1 : 0);
        const q = {
            entity: ent, is_user: isUser ? 1 : 0,
            missed: missed,
            hurt: (u) => ((ctx.hurt || []).indexOf(u) >= 0 ? 1 : 0),
            failed: (u) => (ctx.failed ? 1 : 0),
            hit_count: ctx.hitCount || 1,
            target_fainted: ctx.targetFainted ? 1 : 0,
            do_effect_walks: 0,
            move: ctx.move || {},
            instruction_id: "",
            // effects of entity MoLang: recorded, played by the caller at the keyframe's time
            sound: (id, vol, pitch) => { if (out) out.push({ k: "s", id: String(id), vol: vol, pitch: pitch }); return 1; },
            particle: (id, loc) => { if (out) out.push({ k: "p", id: String(id), loc: loc ? [String(loc)] : ["root"] }); return 1; },
            bedrock_stateful: (g, n) => String(g) + "." + String(n),
            bedrock: (g, n) => String(g) + "." + String(n),
            play_animation: (a) => { if (out && a) out.push({ k: "g", a: String(a) }); return 1; },
            pokemon: {}
        };
        return { q: q, c: {}, v: {}, t: {} };
    }
    function test(expr, ctx, entity, isUser, def) {
        if (expr === undefined || expr === null || expr === "") expr = def;
        if (expr === undefined || expr === null || expr === true) return true;
        try { let v = RM.molang.run(String(expr), env(ctx, entity, isUser, null)); return !!v && v !== "0"; } catch (e) { return false; }
    }
    /** A field that may be MoLang ("'ragnamon:impact_' + q.move.type") or a plain id. */
    function resolve(s, ctx) {
        s = String(s);
        if (!/q\.|'/.test(s)) return s;
        try { let v = RM.molang.run(s, env(ctx, null, false, null)); return v && v !== "0" && v !== 0 ? String(v) : s; } catch (e) { return s; }
    }
    function num(x, ctx) {
        if (typeof x === "number") return x;
        if (x === undefined || x === null) return 0;
        try { return Number(RM.molang.run(String(x), env(ctx, null, false, null))) || 0; } catch (e) { return 0; }
    }
    /** The entities a keyframe works on, with whether each is a user (users first, then targets, as Cobblemon's providers). */
    function picks(ctx, kf, def) {
        let out = [];
        (ctx.users || []).forEach((e) => { if (e && test(kf.entityCondition, ctx, e, true, def)) out.push({ e: e, user: true }); });
        (ctx.targets || []).forEach((e) => { if (e && (ctx.users || []).indexOf(e) < 0 && test(kf.entityCondition, ctx, e, false, def)) out.push({ e: e, user: false }); });
        return out;
    }
    /** The first of an animation keyframe's names the species has (Cobblemon's addFirstAnimation). */
    function clipFor(model, names) {
        if (!model) return null;
        const map = { physical: model.attack, special: model.special, status: model.status, recoil: model.hurt, cry: model.cry, faint: model.faint };
        for (let i = 0; i < names.length; i++) {
            let n = names[i];
            if (map[n]) return map[n];
            if (model.mv && model.mv[n]) return model.mv[n];
        }
        return null;
    }

    /**
     * Walks a keyframe list from time t (seconds), adding timed operations to ops; returns the time it ends.
     * st.hold is set to the time "effects" is released.
     */
    function walk(list, t, ctx, ops, st, depth) {
        if (depth > 8) return t;
        for (let i = 0; i < (list || []).length; i++) {
            let kf = list[i];
            if (!kf || typeof kf !== "object") continue;
            if (kf.condition !== undefined && kf.type !== "sequence" && kf.type !== "fork" && !test(kf.condition, ctx, null, false, true)) continue;
            switch (kf.type) {
                case "add_holds": break;
                case "remove_holds": if ((kf.holds || []).indexOf("effects") >= 0 && st.hold === null) st.hold = t; break;
                case "pause": t += num(kf.pause, ctx); break;
                case "animation": {
                    let names = (kf.animation || ["physical"]).map((n) => resolve(n, ctx));
                    let at = t;
                    picks(ctx, kf, "q.entity.is_user").forEach((p) => ops.push({ t: at, k: "anim", e: p.e, names: names }));
                    t += num(kf.delay, ctx);
                    break;
                }
                case "entity_particles": {
                    let id = kf.effect ? ns(resolve(kf.effect, ctx)) : null;
                    let locs = kf.locators || (kf.locator ? [kf.locator] : ["target"]);
                    let at = t;
                    if (id) picks(ctx, kf, "q.entity.is_user").forEach((p) => {
                        if (kf.targetLocators) (ctx.targets || []).forEach((tg) => ops.push({ t: at, k: "p", e: p.e, id: id, loc: locs, to: tg, tl: kf.targetLocators }));
                        else ops.push({ t: at, k: "p", e: p.e, id: id, loc: locs });
                    });
                    t += num(kf.delay, ctx);
                    break;
                }
                case "entity_sound": {
                    let id = kf.sound ? ns(resolve(kf.sound, ctx)) : null;
                    let at = t;
                    if (id) picks(ctx, kf, "q.entity.is_user").forEach((p) => ops.push({ t: at, k: "s", e: p.e, id: id }));
                    t += num(kf.delay, ctx);
                    break;
                }
                case "entity_molang": {
                    let exprs = Array.isArray(kf.expressions) ? kf.expressions : [kf.expressions];
                    let at = t;
                    picks(ctx, kf, "q.entity.is_user").forEach((p) => {
                        let out = [];
                        exprs.forEach((x) => { try { RM.molang.run(String(x || ""), env(ctx, p.e, p.user, out)); } catch (e) { /* as Cobblemon: a bad expression does nothing */ } });
                        out.forEach((o) => ops.push(Object.assign({ t: at, e: p.e }, o, o.k === "p" ? { id: ns(o.id) } : o.k === "s" ? { id: ns(o.id) } : {})));
                    });
                    t += num(kf.delay, ctx);
                    break;
                }
                case "molang": {
                    let exprs = Array.isArray(kf.expressions) ? kf.expressions : [kf.expressions];
                    let out = [], at = t, u = (ctx.users || [])[0];
                    exprs.forEach((x) => { try { RM.molang.run(String(x || ""), env(ctx, u, true, out)); } catch (e) {} });
                    if (u) out.forEach((o) => ops.push(Object.assign({ t: at, e: u }, o, o.k === "p" || o.k === "s" ? { id: ns(o.id) } : {})));
                    break;
                }
                case "sequence":
                    if (kf.condition === undefined || test(kf.condition, ctx, null, false, true)) t = walk(kf.keyframes, t, ctx, ops, st, depth + 1);
                    break;
                case "parallel": {
                    let end = t;
                    (kf.keyframes || []).forEach((k) => { end = Math.max(end, walk([k], t, ctx, ops, st, depth + 1)); });
                    t = end;
                    break;
                }
                case "fork":
                    t = walk(test(kf.condition, ctx, null, false, true) ? kf.ifTrue : kf.ifFalse, t, ctx, ops, st, depth + 1);
                    break;
                default: break; // keyframes battles here never use (moving to the target, running scripts)
            }
        }
        return t;
    }

    A.plan = (id, ctx, ops) => {
        let fx = A.EFFECTS[id];
        if (!fx) return { dur: 0, hold: 0 };
        if (fx.condition && !test(fx.condition, ctx, null, false, true)) return { dur: 0, hold: 0 };
        let st = { hold: null };
        let dur = walk(fx.timeline, 0, ctx, ops || [], st, 0);
        return { dur: dur, hold: st.hold === null ? dur : st.hold };
    };

    /** Ticks from seconds, as the battle's event clock counts them. */
    A.ticks = (s) => Math.max(0, Math.round(s * 20));

    A.run = (id, ctx) => {
        let ops = [];
        let r = A.plan(id, ctx, ops);
        ops.forEach((o) => {
            let fire = () => { try { play(o, ctx); } catch (e) { RPG.log("[RagnaMon] action effect " + id + ": " + e); } };
            let tk = A.ticks(o.t);
            if (tk <= 0) fire(); else RPG.schedule(tk, fire);
        });
        return r;
    };

    /** Sends an "rm_vfx" message to every player within radius blocks of an entity. */
    A.sendNear = (e, d, radius) => {
        let r = radius || 64;
        RPG.server.players().forEach((p) => { if (p.dimension === e.dimension && p.distanceTo(e) <= r) RPG.net.send(p, "rm_vfx", d); });
    };
    /** A generic whole-model animation (bedrock/generic: "evolution.evolution", "tackle.actor") on one Pokemon, for players near it. */
    A.genericAnim = (e, anim, model, radius) => A.sendNear(e, { fx: "afx", k: "g", a: anim, e: e.entityId, root: model && model.root ? model.root : null }, radius || 128);

    // ---- shiny sparkles (Cobblemon's PokemonClientDelegate.playWildShinySounds) ----
    // A wild shiny Pokemon within 24 blocks (Cobblemon's shinyNoticeParticlesDistance) sparkles every 3.5 seconds while it
    // is not battling, and shows a ring once each time a player comes into range.
    const SHINY_RANGE = 24, SHINY_COOLDOWN_MS = 3500;
    const shinySeen = {}, shinyLast = {};
    RPG.on("serverTick", () => {
        if (!A.ready) return;
        let now = Date.now(), live = {};
        RPG.server.players().forEach((p) => {
            let near;
            try { near = p.nearby(SHINY_RANGE, { tag: "rm_wild" }); } catch (e) { return; }
            near.forEach((e) => {
                let mon = RM.world && RM.world.wildData ? RM.world.wildData(e) : null;
                if (!mon || !mon.sh || !RM.world.isWild(e)) return;
                let key = p.uuid + "|" + e.entityId;
                live[key] = 1;
                let locs = ["shiny_particles", "middle", "root"];
                if (!e.hasTag("rm_battle") && now - (shinyLast[key] || 0) > SHINY_COOLDOWN_MS) {
                    shinyLast[key] = now;
                    RPG.net.send(p, "rm_vfx", { fx: "afx", k: "p", id: "ragnamon:shiny_sparkle_ambient_wild", e: e.entityId, loc: locs });
                }
                if (!shinySeen[key] && p.getGameMode() !== "spectator") {
                    shinySeen[key] = 1;
                    RPG.net.send(p, "rm_vfx", { fx: "afx", k: "p", id: "ragnamon:wild_shiny_ring", e: e.entityId, loc: locs });
                }
            });
        });
        Object.keys(shinySeen).forEach((k) => { if (!live[k]) delete shinySeen[k]; });
        Object.keys(shinyLast).forEach((k) => { if (!live[k] && now - shinyLast[k] > 60000) delete shinyLast[k]; });
    }, { interval: 5 });

    function play(o, ctx) {
        let e = o.e;
        if (!e || !e.isAlive()) return;
        switch (o.k) {
            case "anim": {
                let clip = clipFor(ctx.model ? ctx.model(e) : null, o.names);
                if (clip) e.playAnimation(clip);
                break;
            }
            case "p":
                if (ctx.send) ctx.send({ fx: "afx", k: "p", id: o.id, e: e.entityId, loc: o.loc, to: o.to && o.to.isAlive() ? o.to.entityId : undefined, tl: o.tl });
                break;
            case "s":
                RPG.world.sound(e.dimension, o.id, e.x, e.y, e.z, o.vol === undefined ? 1 : Number(o.vol) || 1, o.pitch === undefined ? 1 : Number(o.pitch) || 1);
                break;
            case "g":
                if (ctx.send) {
                    let m = ctx.model ? ctx.model(e) : null;
                    ctx.send({ fx: "afx", k: "g", a: o.a, e: e.entityId, root: m && m.root ? m.root : null });
                }
                break;
        }
    }
})();
