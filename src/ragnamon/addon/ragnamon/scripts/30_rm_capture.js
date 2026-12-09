// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - catching (Cobblemon's CobblemonCaptureCalculator)
// =====================================================================================
//  Throw a Poke Ball at a wild Pokemon, in a battle or out of one (out of battle the catch rate
//  is halved, like Cobblemon). The ball pulls the Pokemon in, shakes up to three times and
//  clicks shut, or breaks open.
// =====================================================================================

RM.capture = {};
(function () {
    const C = RM.capture;

    /** Cobblemon's capture calculation: {ok, shakes, crit}. */
    C.calculate = function (p, entity, mon, ballId, battle) {
        let ball = RM.BALLS[ballId] || { mult: () => 1 };
        if (ball.guaranteed) return { ok: true, shakes: 4, crit: false };
        let sp = RM.speciesOf(mon);
        let maxHp = RM.mon.maxHp(mon), hp = Math.max(0, mon.hp);
        let inBattle = battle ? 1 : 0.5;
        let ctx = { player: p, mon: mon, entity: entity, battle: battle, turn: battle ? battle.turn : 0 };
        let bonusBall = 1;
        try { bonusBall = ball.mult ? ball.mult(ctx) : 1; } catch (e) { bonusBall = 1; }
        let bonusStatus = mon.st === "slp" || mon.st === "frz" ? 2.5 : mon.st ? 1.5 : 1;
        let bonusLevel = mon.lv < 13 ? Math.max(Math.floor((36 - 2 * mon.lv) / 10), 1) : 1;
        let rate = (3 * maxHp - 2 * hp) * sp.cr * inBattle * bonusBall / (3 * maxHp);
        rate *= bonusStatus * bonusLevel;
        // level difficulty: Cobblemon compares with the highest level on the thrower's side of the battle
        if (battle) {
            let mine = battle.activeOf(p);
            let hi = mine ? mine.mon.lv : null;
            if (hi !== null && hi < mon.lv) rate *= Math.max(0.1, Math.min(1, 1 - Math.floor((mon.lv - hi) / Math.floor(RM.cfg("maxPokemonLevel", 100) / 2))));
        }
        let hooked = RM.fire("captureAttempt", p, mon, ballId, rate);
        if (typeof hooked === "number") rate = hooked;
        // critical capture (Pokedex progress)
        let caught = RM.store.caughtCount(p);
        let cm = caught <= 30 ? 0 : caught <= 150 ? 0.5 : caught <= 300 ? 1 : caught <= 450 ? 1.5 : caught <= 600 ? 2 : 2.5;
        let crit = Math.floor(Math.random() * 256) < Math.round(rate * cm / 6);
        let shakeProb = Math.round(65536 / Math.pow(255 / Math.max(0.0001, rate), 0.1875));
        let shakes = 0;
        for (let i = 0; i < 4; i++) {
            if (Math.floor(Math.random() * 65537) < shakeProb) shakes++;
            if (i === 0 && crit) return { ok: shakes === 1, shakes: shakes, crit: true };
        }
        return { ok: shakes === 4, shakes: shakes, crit: false };
    };

    // ---- the ball in the world (Cobblemon's EmptyPokeBallEntity) ----
    // One mob per ball, drawn with Cobblemon's ball model, texture and animations; it never saves (a ball left over
    // from a stopped server removes itself on its first tick) and nothing hurts or pushes it.
    C.LIVE = {};
    C.mobId = (ballId) => "rmball_" + ballId;
    Object.keys(RM.ITEMS || {}).forEach((id) => {
        if (RM.ITEMS[id].c !== "ball") return;
        let look = RM.BALL_LOOK(id);
        RPG.mobs.define(C.mobId(id), {
            name: RM.ITEMS[id].n, scripted: true, health: 20, damage: 0, armor: 0, speed: 0, hostile: false, attacks: false, xp: 0, loot: [],
            geo: { model: look.model, texture: look.texture, animation: look.animation, idle: look.anim("shut_idle") },
            // Cobblemon: a 0.4 block box, the model drawn at 0.7
            scale: 0.7, width: 0.4 / 0.7, height: 0.4 / 0.7, shadowRadius: 0.2, persistent: false, nametag: "never",
            onTick: (mob) => { if (!C.LIVE[mob.uuid]) mob.remove(); }
        });
    });
    const SECONDS = (s) => Math.round(s * 20);
    // Cobblemon's timings (EmptyPokeBallEntity, PokeBallPosableState, PokemonClientDelegate), in ticks
    const T = { open: SECONDS(0.2), beam: SECONDS(0.7), shut: SECONDS(0.2 + 1.75), fall: SECONDS(2.2), fallMax: SECONDS(1.5),
        beforeShake: SECONDS(1), betweenShakes: SECONDS(1.25), capture: SECONDS(1), captureAncient: SECONDS(1.8), breakGone: SECONDS(1.2) };
    C.TIMING = T;

    /** Visual cues for the clients near a spot (client/scripts/25_rm_vfx.js). */
    C.fx = function (dim, x, z, d) {
        RPG.server.players().forEach((q) => {
            if (q.dimension !== dim || Math.hypot(q.x - x, q.z - z) > 64) return;
            RPG.net.send(q, "rm_vfx", d);
        });
    };
    function sound(dim, look, key, x, y, z, vol) {
        // the ancient balls have their own open, shut, bounce, break, capture and shake sounds
        let anc = look.ancient && /^(open|shut|bounce|break|capture_succeeded|shake)$/.test(key);
        RPG.world.sound(dim, "ragnamon:poke_ball." + key + (anc ? ".ancient" : ""), x, y, z, vol === undefined ? 0.8 : vol, 1);
    }

    /**
     * Cobblemon's catch sequence for a ball that hit Pokemon e (res from calculate):
     * the ball bounces back off it (the Pokemon flinches), opens; at 0.7 s it stops in the air and the red beam pulls
     * the Pokemon in (tinted red, shrinking to nothing); at 1.95 s the lid shuts; at 2.2 s the Pokemon is gone and the
     * ball falls. On the ground it bounces (a critical capture plays its own wobble instead), waits 1 s, then shakes
     * every 1.25 s, once per passed check up to three, and clicks shut with stars (gone 1 s later; 1.8 s for the
     * ancient balls) or bursts open, the Pokemon growing back out of it. done(ok) runs when it is decided (a caught
     * Pokemon is still in the world, invisible, for the caller to take).
     * opts: from {x, y, z} where the ball hit (default: in front of the Pokemon facing the thrower), dir {x, z} the
     * way it was flying, thrower (an entity), battle (the Pokemon stays where it is when it breaks free).
     */
    C.playCapture = function (e, ballId, res, opts, done) {
        opts = opts || {};
        let finished = false;
        const finish = (ok) => { if (finished) return; finished = true; try { if (done) done(ok); } catch (ex) { RPG.log("[RagnaMon] capture: " + ex); } };
        if (!e) { finish(false); return; }
        let look = RM.BALL_LOOK(ballId), dim = e.dimension, mon = e.getVar("rm", null);
        let thrower = opts.thrower || null;
        let from = opts.from;
        if (!from) {
            let tx = thrower ? thrower.x - e.x : 1, tz = thrower ? thrower.z - e.z : 0, l = Math.max(0.01, Math.hypot(tx, tz));
            from = { x: e.x + tx / l * (e.width / 2 + 0.3), y: e.y + e.height * 0.6, z: e.z + tz / l * (e.width / 2 + 0.3) };
        }
        let dir = opts.dir || { x: e.x - from.x, z: e.z - from.z };
        let ball = RPG.world.spawnMob(dim, C.mobId(ballId), from.x, from.y, from.z);
        if (!ball) {
            // no ball (no art pack, a full world): decide without the show
            RPG.schedule(T.fall, () => finish(res.ok));
            return;
        }
        C.LIVE[ball.uuid] = true;
        try { ball.invulnerable = true; } catch (ex) {}
        let ballUuid = ball.uuid, eUuid = e.uuid;
        const B = () => RPG.world.entityByUuid(ballUuid);
        const P = () => RPG.world.entityByUuid(eUuid);
        const gone = () => { delete C.LIVE[ballUuid]; let b = B(); if (b) b.remove(); };
        const facePokemon = () => { let b = B(), p = P(); if (b && p && b.setRotation) b.setRotation(Math.atan2(-(p.x - b.x), p.z - b.z) * 180 / Math.PI, 0); };
        facePokemon();
        // HIT: the hit sound, the Pokemon flinches, the ball bounces back and up, turned 60 degrees left or right
        sound(dim, look, "hit", from.x, from.y, from.z, 1);
        e.setAI(false);
        let sp = mon ? RM.speciesOf(mon) : null;
        if (sp && sp.m && sp.m.hurt) e.playAnimation(sp.m.hurt);
        let l = Math.max(0.0001, Math.hypot(dir.x, dir.z)), bx = -dir.x / l, bz = -dir.z / l;
        let a = (Math.random() < 0.5 ? 1 : -1) * Math.PI / 3, rx = bx * Math.cos(a) - bz * Math.sin(a), rz = bx * Math.sin(a) + bz * Math.cos(a);
        if (ball.setVelocity) ball.setVelocity(rx * 0.1, 1 / 3, rz * 0.1);
        const alive = () => { let p = P(), b = B(); if (p && b) return true; if (b) gone(); if (p && !finished) { p.setInvisible(false); if (!p.hasTag("rm_battle")) p.setAI(true); } finish(false); return false; };
        RPG.schedule(T.open, () => {
            let b = B(); if (!b || !alive()) return;
            b.playAnimation(look.anim("open"), "hold");
            sound(dim, look, "open", b.x, b.y, b.z);
        });
        RPG.schedule(T.beam, () => {
            let b = B(); if (!b || !alive()) return;
            b.setVelocity(0, 0, 0); b.setNoGravity(true);
            facePokemon();
            sound(dim, look, "recall", b.x, b.y, b.z, 0.6);
            let p = P();
            C.fx(dim, b.x, b.z, { fx: "pbeam", e: p.entityId, from: b.entityId, ball: ballId });
        });
        RPG.schedule(T.shut, () => {
            let b = B(); if (!b || !alive()) return;
            b.playAnimation(look.anim("shut"));
            sound(dim, look, "shut", b.x, b.y, b.z);
        });
        RPG.schedule(T.fall, () => {
            let b = B(); if (!b || !alive()) return;
            let p = P();
            p.setInvisible(true); if (p.setSilent) p.setSilent(true);
            b.setNoGravity(false);
            let waited = 0;
            const land = () => {
                let b2 = B(); if (!b2 || !alive()) return;
                if (b2.onGround || ++waited >= T.fallMax) { b2.setVelocity(0, 0, 0); b2.setNoGravity(true); shakes(); return; }
                RPG.schedule(1, land);
            };
            RPG.schedule(1, land);
        });
        // on the ground: Cobblemon's beginCapture / shakeBall
        function shakes() {
            let rolls = res.shakes === 4 ? 3 : res.shakes;
            let iterations = res.crit ? res.shakes + 2 : res.shakes + 1, n = 0, animatedCrit = false;
            let b = B();
            if (res.crit) { b.playAnimation(look.anim("critical")); RPG.world.sound(dim, "ragnamon:poke_ball.shake.critical", b.x, b.y, b.z, 0.8, 1); }
            else { b.playAnimation(look.anim("bounce")); sound(dim, look, "bounce", b.x, b.y, b.z); }
            const step = () => {
                if (finished || !alive()) return;
                n++;
                let b3 = B();
                if (res.crit && !animatedCrit) { animatedCrit = true; }
                else {
                    if (look.ancient && rolls > 1) rolls = 1;
                    if (rolls <= 0) { if (res.ok) caught(); else breakFree(); return; }
                    if (look.ancient) {
                        let hop = { 1: ["weirdhop"], 2: ["bighop"], 3: ["midhop1", "midhop2"], 4: ["smallhop1", "smallhop2"] }[res.shakes] || ["smallhop1"];
                        b3.playAnimation(look.anim(hop[Math.floor(Math.random() * hop.length)]));
                        RPG.world.sound(dim, "ragnamon:poke_ball.shake.ancient", b3.x, b3.y, b3.z, 0.8, 1);
                        RPG.schedule(15, () => { let b4 = B(); if (b4) RPG.world.sound(dim, "ragnamon:poke_ball.land.ancient", b4.x, b4.y, b4.z, 0.8, 1); });
                        C.fx(dim, b3.x, b3.z, { fx: "pbsmoke", from: b3.entityId, ball: ballId });
                    } else {
                        b3.playAnimation(look.anim("bob" + (1 + Math.floor(Math.random() * 6))));
                        RPG.world.sound(dim, "ragnamon:poke_ball.shake", b3.x, b3.y, b3.z, 0.8, 1);
                    }
                    C.fx(dim, b3.x, b3.z, { fx: "pbshake", from: b3.entityId, ball: ballId });
                    rolls--;
                }
                if (n < iterations) RPG.schedule(T.betweenShakes, step);
            };
            RPG.schedule(T.beforeShake, step);
        }
        function caught() {
            let b = B();
            b.playAnimation(look.anim("capture"), "hold");
            RPG.schedule(1, () => { let b2 = B(); if (b2) sound(dim, look, "capture_succeeded", b2.x, b2.y, b2.z, 1); });
            C.fx(dim, b.x, b.z, { fx: "pbcaught", from: b.entityId, ball: ballId, anc: look.ancient ? 1 : 0 });
            RPG.schedule(look.ancient ? T.captureAncient : T.capture, () => { gone(); finish(true); });
        }
        function breakFree() {
            let b = B(), p = P();
            if (!opts.battle) p.teleport(b.x, b.y, b.z);
            p.setInvisible(false); if (p.setSilent) p.setSilent(false);
            if (!p.hasTag("rm_battle")) p.setAI(true);
            // Cobblemon wakes a wild Pokemon that broke out of a ball outside battle
            if (!opts.battle && mon && mon.st === "slp") { let m2 = p.getVar("rm", null); if (m2) { delete m2.st; p.setVar("rm", m2); } }
            b.playAnimation(look.anim("break"), "hold");
            sound(dim, look, "break", b.x, b.y, b.z, 1);
            C.fx(dim, b.x, b.z, { fx: "pbout", e: p.entityId, from: b.entityId, ball: ballId, sh: mon && mon.sh ? 1 : 0 });
            RPG.schedule(T.breakGone, gone);
            RPG.schedule(2, () => finish(false));
        }
    };
    // ---- sending out and recalling (Cobblemon's sendOutWithAnimation and recallWithAnimation) ----
    T.sendFlight = 10; T.sendCry = 30; T.recall = 12;
    /**
     * Pokemon e (just spawned) comes out of ballId: thrower (an entity, may be an NPC or null) throws the ball, which
     * flies to e's spot in half a second playing its throw animation while e stays hidden; on landing the ball pops
     * open in a flash and is gone, and e grows out of it with the send-out sound (Cobblemon's shiny one for a shiny),
     * crying a second and a half later. quiet: no throw, e simply appears with the flash. cry(e): the cry to play.
     */
    C.sendOutShow = function (e, ballId, opts) {
        opts = opts || {};
        if (!e) return;
        let dim = e.dimension, look = RM.BALL_LOOK(ballId || "poke_ball"), t = opts.thrower || null, eUuid = e.uuid;
        let to = { x: e.x, y: e.y, z: e.z };
        let air = t && !opts.quiet ? T.sendFlight : 0;
        C.fx(dim, to.x, to.z, { fx: "sendout", e: e.entityId, ball: ballId || "poke_ball", sh: opts.sh ? 1 : 0, air: air, battle: opts.battle ? 1 : 0, b: opts.b });
        const land = () => {
            let p = RPG.world.entityByUuid(eUuid);
            if (!p) return;
            p.setInvisible(false);
            RPG.world.sound(dim, opts.sh ? "ragnamon:poke_ball.shiny_send_out" : "ragnamon:poke_ball.send_out", p.x, p.y, p.z, 0.8, 1);
            RPG.schedule(T.sendCry, () => { let p2 = RPG.world.entityByUuid(eUuid); if (p2 && opts.cry) try { opts.cry(p2); } catch (ex) {} });
        };
        if (!air) { land(); return; }
        e.setInvisible(true);
        RPG.world.sound(dim, "ragnamon:poke_ball.throw", t.x, t.y, t.z, 0.6, 1);
        let yaw = (t.yaw || 0) * Math.PI / 180;
        let from = { x: t.x - Math.cos(yaw) * 0.35 - Math.sin(yaw) * 0.3, y: (t.eyeY !== undefined ? t.eyeY : t.y + 1.5) - 0.3, z: t.z - Math.sin(yaw) * 0.35 + Math.cos(yaw) * 0.3 };
        let ball = RPG.world.spawnMob(dim, C.mobId(ballId || "poke_ball"), from.x, from.y, from.z);
        if (!ball) { RPG.schedule(air, land); return; }
        C.LIVE[ball.uuid] = true;
        try { ball.invulnerable = true; } catch (ex) {}
        ball.setNoGravity(true);
        ball.playAnimation(look.anim(look.throwClip), "loop");
        let bu = ball.uuid, arc = 0.6 + Math.hypot(to.x - from.x, to.z - from.z) * 0.08;
        // one step a tick (a function per step: the script engine shares a loop's let between its closures)
        const flyStep = (i) => RPG.schedule(i, () => {
            let b = RPG.world.entityByUuid(bu), k = i / air;
            if (b) b.teleport(from.x + (to.x - from.x) * k, from.y + (to.y + 0.3 - from.y) * k + arc * Math.sin(k * Math.PI), from.z + (to.z - from.z) * k);
            if (i === air) {
                // the Pokemon comes out even if the ball is gone (removed by a command, a reload)
                if (b) b.playAnimation(look.anim("open"), "hold");
                land();
                RPG.schedule(4, () => { delete C.LIVE[bu]; let b2 = RPG.world.entityByUuid(bu); if (b2) b2.remove(); });
            }
        });
        for (let i = 1; i <= air; i++) flyStep(i);
    };
    /**
     * Pokemon e goes back: a red beam from to (its trainer, an entity or null) pulls it in, tinted red and shrinking,
     * with the recall sound; it is removed 0.6 s later (at once when quiet). then() runs after it is gone.
     */
    C.recallShow = function (e, opts, then) {
        opts = opts || {};
        if (!e) { if (then) then(); return; }
        if (opts.quiet) { e.remove(); if (then) then(); return; }
        let dim = e.dimension, u = e.uuid;
        e.setAI(false);
        RPG.world.sound(dim, "ragnamon:poke_ball.recall", e.x, e.y, e.z, 0.6, 1);
        C.fx(dim, e.x, e.z, { fx: "recall", e: e.entityId, to: opts.to && opts.to.entityId !== undefined ? opts.to.entityId : null,
            x: e.x, y: e.y + e.height / 2, z: e.z, h: e.height, b: opts.b });
        RPG.schedule(T.recall, () => { let e2 = RPG.world.entityByUuid(u); if (e2) e2.remove(); if (then) then(); });
    };

    /** Older name: the sequence above without a hit position. Returns nothing; done(ok) comes from playCapture. */
    C.playShakes = function (e, ballId, shakes, ok, crit, done) { C.playCapture(e, ballId, { shakes: shakes, ok: ok, crit: crit }, {}, done); };

    /** A caught Pokemon goes to its new trainer. */
    C.finish = function (p, e, mon, ballId, inBattle) {
        mon = JSON.parse(JSON.stringify(mon));
        mon.ball = ballId;
        mon.ot = p.uuid; mon.otn = p.name;
        mon.met = { lv: mon.lv, dim: p.dimension, t: Date.now(), ball: ballId };
        delete mon.ft;
        let ball = RM.BALLS[ballId];
        if (ball && ball.effect) ball.effect(mon);
        if (mon.hp <= 0) mon.hp = 1;
        if (RM.fire("capture", p, mon, ballId, e) === false) return;
        let where = RM.store.add(p, mon);
        RM.store.catch(p, mon.sp);
        if (e) e.remove();
        if (!where) { RM.msg(p, "&cYour party and PC are full! " + RM.mon.name(mon) + " was released."); return; }
        RM.msg(p, "&a" + RM.mon.name(mon) + (where.where === "party" ? " was added to your party!" : " was sent to " + RM.store.boxName(p, where.box) + " in your PC."));
        p.toast({ title: "&a" + RM.mon.name(mon) + " caught!", text: "Lv. " + mon.lv + (mon.sh ? " &e✦ Shiny" : ""), icon: "rm_" + ballId, ticks: 80, style: "goal" });
        RM.store.dirty(p);
    };

    /** Where a player's last ball hit, for a ball thrown into a battle (40_rm_battle.js throwBall). */
    C.lastHit = {};

    /** A thrown Poke Ball landed (Cobblemon's onHitBlock / onHitEntity). */
    C.onBallHit = function (owner, target, ballId, x, y, z, proj) {
        let p = owner && owner.isPlayer && owner.isPlayer() ? owner.asPlayer() : null;
        let dim = proj ? proj.dimension : owner ? owner.dimension : "minecraft:overworld";
        let dropBack = () => { if (p && p.getGameMode() !== "creative") RPG.world.dropItem(dim, x, y + 0.2, z, "rm_" + ballId, 1); };
        if (!target) {
            // a block: a puff, a wooden click, and the ball drops
            RPG.world.particle(dim, "minecraft:cloud", x, y, z, 2, 0.05, 0.02);
            RPG.world.sound(dim, "minecraft:block.wood.place", x, y, z, 1, 2);
            dropBack();
            return;
        }
        if (!RM.world.isPokemon(target)) { dropBack(); return; }
        let mon = target.getVar("rm", null);
        if (!p || !RM.world.isWild(target)) { if (p && mon) RM.msg(p, "&c" + RM.mon.name(mon) + " is not wild!"); dropBack(); return; }
        let hit = { x: x, y: y, z: z, dir: proj && (proj.vx || proj.vz) ? { x: proj.vx, z: proj.vz } : { x: target.x - p.x, z: target.z - p.z } };
        if (target.hasTag("rm_battle")) {
            let B = RM.battle.of(p);
            if (B && target.getVar("rm.battle", null) === B.id && RM.battle.waitingFor(p)) { C.lastHit[p.uuid] = hit; RM.battle.choose(p, { a: "item", item: ballId, thrown: true }); return; }
            RM.msg(p, "&cThat Pokemon is in someone else's battle.");
            dropBack();
            return;
        }
        if (RM.battle.of(p)) { RM.msg(p, "&cYou can't do that while in a battle!"); dropBack(); return; }
        if (target.hasTag("rm_capturing")) { if (mon) RM.msg(p, "&c" + RM.mon.name(mon) + " is busy!"); dropBack(); return; }
        if (!mon) return;
        target.addTag("rm_capturing");
        RM.store.see(p, mon.sp);
        let res = C.calculate(p, target, mon, ballId, null);
        C.playCapture(target, ballId, res, { from: { x: x, y: y, z: z }, dir: hit.dir, thrower: p }, (ok) => {
            let e = RPG.world.entityByUuid(target.uuid);
            if (e) e.removeTag("rm_capturing");
            if (ok) C.finish(p, e, mon, ballId, false);
            else RM.msg(p, "&7" + ["Oh no! The Pokemon broke free!", "Aww! It appeared to be caught!", "Argh! Almost had it!", "Gah! It was so close, too!"][Math.min(3, res.shakes)]);
        });
    };
})();
