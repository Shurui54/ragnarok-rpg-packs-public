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
//  moveUsed, turnEnd, ride, eggCollect, hatch, berryHarvest, berryMutation, fossilRevived, npcInteract
//  (player, npc; false stops the dialogue), npcBattle (player, npc, battle), npcBattleEnd (player, npc,
//  "player" | "npc" | "none"), dialogueOpen (player, dialogue id, npc), formChange (player, mon, form or null),
//  scan (player, mon, first time) when a Pokedex scans a Pokemon.
//  Every hook gets the objects
//  described in the RagnaMon README.
//
//  NPCs and dialogues (Cobblemon's NPC class and dialogue JSON, see 62_rm_dialogue.js and 63_rm_npcs.js):
//    RAGNAMON.npcClass("myaddon:gym_leader", { names: ["Brock"], presets: ["ragnamon:trainer"], party: {...} });
//    RAGNAMON.dialogue("myaddon:greeting", { speakers: {...}, pages: [...] });
//    RAGNAMON.spawnNpc("myaddon:gym_leader", dim, x, y, z, level); RAGNAMON.openDialogue(player, id, npc)
//
//  Multi battles and gimmicks:
//    RAGNAMON.battleMulti([{ player: p }, { name: "Rival", team: [...] }, { name: "Partner", team: [...] }, { name: "Rival 2", team: [...] }]);
//    RAGNAMON.battleNpc(player, { name: "Leon", dynamax: true, team: [...] });   // on the Gen 8 (Dynamax) rules
//    RAGNAMON.formChange("rotom", "minecraft:furnace", "heat");                  // a form-change item outside battle
//
//  Battle music (sound events a resource pack fills, see the README):
//    RAGNAMON.battleNpc(player, { name: "Brock", team: [...], battleTheme: "ragnamon:battle.pvn.gym_leader" });
//    RAGNAMON.setBattleTheme(player, "ragnamon:battle.pvp.champion");  // what this player's opponents hear ("" clears)
//    RAGNAMON.battleMusic(player)                                       // the event playing for them, or null
//    wild Pokemon: entity.setVar("rm.battleTheme", "ragnamon:battle.pvw.legendary") before the battle starts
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
    /** A 2v2 multi battle: sides [a, b, a2, b2] ({player, lead} or {npc, name, team, ai, onEnd}); a and a2 against b and b2. */
    /** A form change outside battle: right-clicking your own sent-out species holding item turns it into form ("" = base form). */
    formChange: function (species, item, form) { (RM.out.FORM_ITEMS[species] = RM.out.FORM_ITEMS[species] || {})[item] = form || ""; },
    battleMulti: function (sides, opts) { return RM.battle.startMulti(sides, opts || {}); },
    /** The player's multi battle partner (an online player) or null. */
    battlePartner: function (player) { return RM.battle.partner(player); },
    inBattle: function (player) { return !!RM.battle.of(player); },
    battleMusic: function (player) { return RM.battle.musicOf(player); },
    setBattleTheme: function (player, id) { player.setVar("rm.battleTheme", id ? String(id) : null); },
    endBattle: function (player) { let B = RM.battle.of(player); if (B) RM.battle.end(B, -1, "cancelled"); },
    species: function (id) { return RM.species(id); },
    speciesList: function () { return RM.speciesIds(); },
    move: function (id) { return RM.move(id); },
    config: function (key) { return RM.cfg(key); },
    dex: function (player) { return RM.store.dex(player); },
    starters: function (list) { if (list) RM.STARTERS = list; return RM.STARTERS; },
    balls: RM.BALLS,
    itemId: function (cobblemonId) { return "rm_" + cobblemonId; },
    npcClass: function (id, def) { return RM.npcs.defineClass(id, def); },
    npcPreset: function (id, def) { return RM.npcs.definePreset(id, def); },
    dialogue: function (id, def) { return RM.dialogue.define(id, def); },
    spawnNpc: function (cls, dim, x, y, z, level) { return RM.npcs.spawn(cls, dim, x, y, z, level); },
    npcData: function (entity) { return RM.npcs.data(entity); },
    openDialogue: function (player, id, npc) { return RM.dialogue.open(player, id, npc || null); },
    battleNpcEntity: function (player, npc, format) { return RM.npcs.startBattle(npc, player, format); }
};
