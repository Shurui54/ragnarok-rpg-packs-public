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
        let sp = RM.species(mon.sp);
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

    /** The ball sitting where the Pokemon was, shaking, then shut or broken. */
    C.playShakes = function (e, ballId, shakes, ok, crit) {
        if (!e) return;
        let dim = e.dimension, x = e.x, y = e.y + 0.1, z = e.z;
        let full = RM.items.full(ballId);
        e.setAI(false);
        e.setInvisible(true);
        RPG.world.sound(dim, "ragnamon:poke_ball.open", x, y, z, 0.8, 1);
        RPG.world.particle(dim, "minecraft:dust 1 1 1 1", x, y + e.height / 2, z, 20, Math.max(0.3, e.width / 2), 0.02);
        let disp = full ? RPG.world.spawnEntity(dim, "minecraft:item_display", x, y + 0.25, z,
            "{item:{id:\"" + full + "\",Count:1b},item_display:\"ground\",transformation:{left_rotation:[0f,0f,0f,1f],right_rotation:[0f,0f,0f,1f],translation:[0f,0f,0f],scale:[0.6f,0.6f,0.6f]},Tags:[\"rm_ball\"]}") : null;
        let n = Math.min(3, crit ? 1 : shakes), t = 18;
        [0, 1, 2].slice(0, n).forEach((i) => {
            let at = t + i * 20;
            RPG.schedule(at, () => {
                RPG.world.sound(dim, crit ? "ragnamon:poke_ball.shake.critical" : "ragnamon:poke_ball.shake", x, y, z, 0.8, 1);
                let d = disp ? RPG.world.entityAny(disp) : null;
                if (d) d.mergeNbt("{transformation:{left_rotation:[0f,0f," + (i % 2 ? "0.26f" : "-0.26f") + ",0.966f]}}");
                RPG.schedule(6, () => { let d2 = disp ? RPG.world.entityAny(disp) : null; if (d2) d2.mergeNbt("{transformation:{left_rotation:[0f,0f,0f,1f]}}"); });
            });
        });
        let end = t + n * 20 + 6;
        RPG.schedule(end, () => {
            if (ok) {
                RPG.world.sound(dim, "ragnamon:poke_ball.capture_succeeded", x, y, z, 1, 1);
                RPG.world.particle(dim, "minecraft:firework", x, y + 0.4, z, 12, 0.2, 0.05);
                RPG.schedule(20, () => { if (disp) RPG.world.removeEntity(disp); });
            } else {
                if (disp) RPG.world.removeEntity(disp);
                RPG.world.sound(dim, "ragnamon:poke_ball.break", x, y, z, 1, 1);
                RPG.world.particle(dim, "minecraft:poof", x, y + 0.4, z, 10, 0.3, 0.05);
                let e2 = RPG.world.entityByUuid(e.uuid);
                if (e2) { e2.setInvisible(false); if (!e2.hasTag("rm_battle")) e2.setAI(true); }
            }
        });
        return end;
    };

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

    /** A thrown Poke Ball landed. */
    C.onBallHit = function (owner, target, ballId, x, y, z, proj) {
        let p = owner && owner.isPlayer && owner.isPlayer() ? owner.asPlayer() : null;
        let dim = proj ? proj.dimension : owner ? owner.dimension : "minecraft:overworld";
        let dropBack = () => RPG.world.dropItem(dim, x, y + 0.2, z, "rm_" + ballId, 1);
        if (!target || !RM.world.isPokemon(target)) { if (p && p.getGameMode() !== "creative") dropBack(); RPG.world.sound(dim, "ragnamon:poke_ball.bounce", x, y, z, 0.7, 1); return; }
        if (!p || !RM.world.isWild(target)) { if (p && p.getGameMode() !== "creative") dropBack(); return; }
        if (target.hasTag("rm_battle")) {
            let B = RM.battle.of(p);
            if (B && target.getVar("rm.battle", null) === B.id && RM.battle.waitingFor(p)) { RM.battle.choose(p, { a: "item", item: ballId, thrown: true }); return; }
            RM.msg(p, "&cThat Pokemon is in someone else's battle.");
            if (p.getGameMode() !== "creative") dropBack();
            return;
        }
        if (RM.battle.of(p)) { RM.msg(p, "&cFinish your battle first."); if (p.getGameMode() !== "creative") dropBack(); return; }
        if (target.hasTag("rm_capturing")) { if (p.getGameMode() !== "creative") dropBack(); return; }
        let mon = target.getVar("rm", null);
        if (!mon) return;
        RPG.world.sound(dim, "ragnamon:poke_ball.hit", x, y, z, 0.8, 1);
        target.addTag("rm_capturing");
        RM.store.see(p, mon.sp);
        let res = C.calculate(p, target, mon, ballId, null);
        let end = C.playShakes(target, ballId, res.shakes, res.ok, res.crit);
        RPG.schedule(end + 2, () => {
            let e = RPG.world.entityByUuid(target.uuid);
            if (e) e.removeTag("rm_capturing");
            if (res.ok) C.finish(p, e, mon, ballId, false);
            else RM.msg(p, "&7" + ["Oh no! The Pokemon broke free!", "Aww! It appeared to be caught!", "Argh! Almost had it!", "Gah! It was so close, too!"][Math.min(3, res.shakes)]);
        });
    };
})();
