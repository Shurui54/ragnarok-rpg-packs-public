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
    B.fast_ball = { mult: (c) => RM.speciesOf(c.mon).bs[5] >= 100 ? 4 : 1 };
    B.level_ball = { mult: (c) => {
        let hi = Math.max.apply(null, playerLevels(c)), lv = c.mon.lv;
        return hi > lv * 4 ? 4 : hi > lv * 2 ? 3 : hi > lv ? 2 : 1;
    } };
    B.lure_ball = { mult: (c) => c.entity && c.entity.hasTag("rm_fished") ? 4 : 1 };
    B.heavy_ball = { mult: (c) => { let w = RM.speciesOf(c.mon).wt || 0; return w >= 3000 ? 4 : w >= 2000 ? 2.5 : w >= 1000 ? 1.5 : 1; } };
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
    B.net_ball = { mult: (c) => RM.speciesOf(c.mon).t.some((t) => t === "bug" || t === "water") ? 3 : 1 };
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
    B.beast_ball = { mult: (c) => (RM.speciesOf(c.mon).lab || []).indexOf("ultra_beast") >= 0 ? 5 : 0.1 };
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

/**
 * How a ball looks and sounds, as Cobblemon draws it (its bedrock/poke_balls variations and posers): the shared Poke
 * Ball model and animations (the ancient balls have their own, the Beast Ball throws with its own spin), the ball's
 * texture, and whether its sounds are the ancient ones. Cobblemon's 3D item model (<ball>_model.json) is the same
 * geometry, so the held ball is drawn with this model too, with Cobblemon's hand transforms (ITEM_DISPLAY).
 */
RM.BALL_LOOK = function (id) {
    let ancient = /^ancient_/.test(id), kind = ancient ? "ancient_poke_ball" : "poke_ball";
    return {
        model: "ragnamon:geo/poke_balls/models/" + kind + ".geo.json",
        texture: "ragnamon:textures/item/poke_balls/models/" + id + ".png",
        animation: "ragnamon:animations/poke_balls/" + kind + ".animation.json",
        anim: (clip) => "animation." + kind + "." + clip,
        throwClip: "animation." + kind + "." + (id === "beast_ball" ? "throw_beast" : "throw"),
        ancient: ancient,
        // Cobblemon's particle folder for the ball ("pokeball", "greatball", "ancientpokeball")
        fx: id.replace(/_/g, "")
    };
};
/**
 * Cobblemon's poke_ball_model.json display transforms (2D in the inventory and item frames, 3D in hands, on the
 * ground and on heads, as its ItemRendererMixin does), moved for a GeckoLib model whose origin is the item's centre
 * instead of the model's corner (translation - 16 x rotation(scale x (0.5, 0.51, 0.5))).
 */
RM.BALL_ITEM_DISPLAY = {
    thirdperson_righthand: { rotation: [0, 37, 0], translation: [0.398, -3.08, -1.037], scale: [0.5, 0.5, 0.5] },
    thirdperson_lefthand: { rotation: [0, 37, 0], translation: [-5.852, -3.08, 3.713], scale: [0.5, 0.5, 0.5] },
    firstperson_righthand: { rotation: [0, 124, 0], translation: [13.841, -8.16, -11.394] },
    firstperson_lefthand: { rotation: [0, 124, 0], translation: [22.841, -8.16, 1.856] },
    ground: { translation: [-0.3, -1.896, -0.3], scale: [0.6, 0.6, 0.6] },
    head: { translation: [0.1, -7.188, 0.1], scale: [1.8, 1.8, 1.8] }
};
