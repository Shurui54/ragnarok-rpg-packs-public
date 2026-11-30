// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - the API for other addons (a server's own RagnaMon changes)
// =====================================================================================
//  Make an addon that lists "ragnamon" in addon.json "requires" with a higher loadOrder, then:
//
//    RAGNAMON.on("capture", (player, mon, ball) => { ... });       // return false to stop it
//    RAGNAMON.on("spawn", (mon, dim, x, y, z, player, entry) => { if (mon.sp === "mew") return false; });
//    RAGNAMON.on("experience", (player, mon, xp) => xp * 2);       // return a number to change it
//    RAGNAMON.give(player, RAGNAMON.create("pikachu", 25, { shiny: true }));
//    RAGNAMON.battleNpc(player, { npc: entity, name: "Gym Leader Brock", team: [RAGNAMON.create("onix", 14)],
//        onEnd: (battle, winner) => { if (winner === "player") player.addMoney(500); } });
//    RAGNAMON.species("pikachu").bs[5] = 120;                      // change data after load
//    RAGNAMON.config("shinyRate")                                  // read a setting
//
//  Hooks: spawn, capture, captureAttempt (number = new catch rate), battleStart, battleEnd, faint,
//  evolve, levelUp, learnMove, starter, experience, release, heal, sendOut, recall, create,
//  moveUsed, turnEnd. Every hook gets the objects described in the RagnaMon README.
// =====================================================================================

var RAGNAMON = {
    version: RM.VERSION,
    on: function (hook, fn) { (RM.hooks[hook] = RM.hooks[hook] || []).push(fn); return fn; },
    off: function (hook, fn) { let l = RM.hooks[hook] || []; let i = l.lastIndexOf(fn); if (i >= 0) l.splice(i, 1); return i >= 0; },
    create: function (species, level, opts) { return RM.mon.create(String(species).toLowerCase(), level, opts); },
    give: function (player, mon) { let w = RM.store.add(player, mon); if (w) { RM.store.catch(player, mon.sp); RM.store.dirty(player); } return w; },
    party: function (player) { return RM.store.party(player); },
    setParty: function (player, list) { RM.store.setParty(player, list); },
    box: function (player, n) { return RM.store.box(player, n); },
    setBox: function (player, n, list) { RM.store.setBox(player, n, list); },
    find: function (player, uid) { return RM.store.find(player, uid); },
    save: function (player, mon) { let r = RM.store.save(player, mon); RM.store.dirty(player); return r; },
    stats: function (mon) { return RM.mon.calcStats(mon); },
    heal: function (mon) { RM.mon.healFull(mon); },
    gainXp: function (player, mon, xp) { let r = RM.mon.gainXp(mon, xp, player); RM.evo.afterLevel(player, mon, r); return r; },
    evolve: function (player, mon, toSpecies) { return RM.evo.evolve(player, mon, { to: toSpecies, k: "script" }); },
    spawn: function (dim, x, y, z, species, level, opts) { let m = RM.mon.create(species, level, opts); if (!m) return null; let e = RM.world.spawn(dim, x, y, z, m, null); if (e) RM.spawn.TRACK[e.uuid] = { owner: null, dim: dim }; return e; },
    wildData: function (entity) { return RM.world.wildData(entity); },
    battleWild: function (player, entity) { return RM.battle.startWild(player, entity, null); },
    battleNpc: function (player, opts) { return RM.battle.startNpc(player, opts || {}); },
    inBattle: function (player) { return !!RM.battle.of(player); },
    endBattle: function (player) { let B = RM.battle.of(player); if (B) RM.battle.end(B, -1, "cancelled"); },
    species: function (id) { return RM.species(id); },
    speciesList: function () { return RM.speciesIds(); },
    move: function (id) { return RM.move(id); },
    config: function (key) { return RM.cfg(key); },
    dex: function (player) { return RM.store.dex(player); },
    starters: function (list) { if (list) RM.STARTERS = list; return RM.STARTERS; },
    balls: RM.BALLS,
    itemId: function (cobblemonId) { return "rm_" + cobblemonId; }
};
