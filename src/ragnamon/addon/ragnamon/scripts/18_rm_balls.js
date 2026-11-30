// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - Poke Ball catch modifiers (Cobblemon's PokeBalls.kt / CatchRateModifiers.kt)
// =====================================================================================
//  mult(ctx) gives the ball's catch rate multiplier; ctx = {player, mon, entity, battle, turn}.
//  power: how far it flies (Cobblemon's throwPower). guaranteed: always catches.
//  effect(mon): what the ball does to the caught Pokemon.
// =====================================================================================

RM.BALLS = (function () {
    const B = {};
    const flat = (m) => () => m;
    const playerLevels = (ctx) => {
        if (ctx.battle) { let a = ctx.battle.activeOf(ctx.player); return a ? [a.mon.lv] : [1]; }
        return RM.store.party(ctx.player).map((m) => m.lv);
    };
    const playerMons = (ctx) => ctx.battle ? [ctx.battle.activeOf(ctx.player)].filter(Boolean).map((a) => a.mon) : [];
    ["poke_ball", "slate_ball", "azure_ball", "verdant_ball", "roseate_ball", "citrine_ball", "premier_ball", "cherish_ball",
     "ancient_poke_ball", "ancient_citrine_ball", "ancient_verdant_ball", "ancient_azure_ball", "ancient_roseate_ball",
     "ancient_slate_ball", "ancient_ivory_ball"].forEach((id) => { B[id] = { mult: flat(1) }; });
    B.great_ball = { mult: flat(1.5) };
    B.ultra_ball = { mult: flat(2) };
    B.master_ball = { guaranteed: true };
    B.safari_ball = { mult: (c) => c.battle ? 1 : 1.5 };
    B.fast_ball = { mult: (c) => RM.species(c.mon.sp).bs[5] >= 100 ? 4 : 1 };
    B.level_ball = { mult: (c) => {
        let hi = Math.max.apply(null, playerLevels(c)), lv = c.mon.lv;
        return hi > lv * 4 ? 4 : hi > lv * 2 ? 3 : hi > lv ? 2 : 1;
    } };
    B.lure_ball = { mult: (c) => c.entity && c.entity.hasTag("rm_fished") ? 4 : 1 };
    B.heavy_ball = { mult: (c) => { let w = RM.species(c.mon.sp).wt || 0; return w >= 3000 ? 4 : w >= 2000 ? 2.5 : w >= 1000 ? 1.5 : 1; } };
    B.love_ball = { mult: (c) => {
        if (c.mon.g === "N") return 1;
        let opp = playerMons(c).filter((m) => m.g !== "N" && m.g !== c.mon.g);
        return opp.some((m) => m.sp === c.mon.sp) ? 8 : opp.length ? 2.5 : 1;
    } };
    B.friend_ball = { mult: flat(1), effect: (mon) => { mon.fr = 150; } };
    B.moon_ball = { mult: (c) => {
        let dim = c.player.dimension;
        if (RPG.world.timeOfDay(dim) < 12000) return 1;
        let phase = Math.floor(RPG.world.getTime(dim) / 24000) % 8;
        return phase === 2 || phase === 6 ? 1.5 : phase === 1 || phase === 7 ? 2.5 : phase === 0 ? 4 : 1;
    } };
    B.sport_ball = { mult: flat(1.5) };
    B.net_ball = { mult: (c) => RM.species(c.mon.sp).t.some((t) => t === "bug" || t === "water") ? 3 : 1 };
    B.dive_ball = { mult: (c) => c.entity && c.entity.underWater ? 3.5 : 1 };
    B.nest_ball = { mult: (c) => c.mon.lv < 30 ? (41 - c.mon.lv) / 10 : 1 };
    B.repeat_ball = { mult: (c) => RM.store.owns(c.player, c.mon.sp) ? 3.5 : 1 };
    B.timer_ball = { mult: (c) => c.battle ? Math.min(4, 1 + c.battle.turn * (1229 / 4096)) : 1 };
    B.luxury_ball = { mult: flat(1) };
    B.dusk_ball = { mult: (c) => {
        let e = c.entity || c.player, l = RPG.world.light(e.dimension, Math.floor(e.x), Math.floor(e.y), Math.floor(e.z));
        let raw = l ? Math.max(l.block, RPG.world.isDay(e.dimension) ? l.sky : 0) : 15;
        return raw === 0 ? 3.5 : raw <= 7 ? 3 : 1;
    } };
    B.heal_ball = { mult: flat(1), effect: (mon) => { RM.mon.healFull(mon); } };
    B.quick_ball = { mult: (c) => c.battle && c.battle.turn <= 1 ? 5 : 1 };
    B.park_ball = { mult: (c) => { let e = c.entity || c.player; return RPG.world.biomeIs(e.dimension, Math.floor(e.x), Math.floor(e.y), Math.floor(e.z), "#ragnamon:is_temperate") ? 2.5 : 1; } };
    B.dream_ball = { mult: (c) => c.mon.st === "slp" ? 4 : 1 };
    B.beast_ball = { mult: (c) => (RM.species(c.mon.sp).lab || []).indexOf("ultra_beast") >= 0 ? 5 : 0.1 };
    B.ancient_great_ball = { mult: flat(1.5) };
    B.ancient_ultra_ball = { mult: flat(2) };
    B.ancient_heavy_ball = { mult: flat(1), power: 0.75 };
    B.ancient_leaden_ball = { mult: flat(1.5), power: 0.75 };
    B.ancient_gigaton_ball = { mult: flat(2), power: 0.75 };
    B.ancient_feather_ball = { mult: flat(1), power: 2.5 };
    B.ancient_wing_ball = { mult: flat(1.5), power: 2.5 };
    B.ancient_jet_ball = { mult: flat(2), power: 2.5 };
    B.ancient_origin_ball = { guaranteed: true };
    return B;
})();
