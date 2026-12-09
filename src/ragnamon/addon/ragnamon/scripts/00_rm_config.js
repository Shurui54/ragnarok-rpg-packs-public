// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - settings (ragnarok_rpg/config/ragnamon.json, or /rpg config ragnamon ...)
// =====================================================================================
//  RagnaMon is a port of Cobblemon (https://cobblemon.com, MPL-2.0) to the Ragnarok Modding
//  Toolkit. Defaults follow Cobblemon's own config (CobblemonConfig.kt) so a fresh world plays
//  like Cobblemon does. See NOTICE.md for credits and what changed.
//
//  Permissions (operators have them all; change with /rpg perm):
//    ragnamon.use      play: party, PC, battles, catching (everyone by default)
//    ragnamon.admin    /pokegive, /pokeheal <player>, /pokespawn, /pokeedit, /ragnamon reload
// =====================================================================================

var RM = typeof RM !== "undefined" && RM ? RM : {};
RM.VERSION = "0.3.3";

RM.CFG = RPG.config.define("ragnamon", {
    prefix: { default: "&b[&fRagnaMon&b] &r", comment: "Put before this addon's chat messages" },
    maxPokemonLevel: { default: 100, min: 1, max: 100, integer: true, comment: "Highest level a Pokemon can reach" },
    maxPokemonFriendship: { default: 255, min: 0, max: 255, integer: true, comment: "Highest friendship" },
    shinyRate: { default: 8192, min: 1, max: 1000000, comment: "1 in this many wild Pokemon are shiny" },
    experienceMultiplier: { default: 2, min: 0, max: 100, comment: "Multiplies battle experience (Cobblemon's default is 2)" },
    experienceShareMultiplier: { default: 0.5, min: 0, max: 10, comment: "Share of experience party members that didn't battle get while one holds an Exp. Share" },
    awardExperienceToFaintedPokemon: { default: false, comment: "Fainted participants still get experience" },
    allowExperienceFromPvP: { default: true, comment: "Player battles give experience" },
    awardExperienceOnBattleLoss: { default: false, comment: "Experience is given even when the other side wasn't fully knocked out (Cobblemon's default: false)" },
    defaultKeyItems: { default: [], comment: "Key items every player has, e.g. [\"tera_orb\", \"key_stone\"] (tera_orb: Terastallization, key_stone: Mega Evolution, z_ring: Z-Moves, dynamax_band: Dynamax)" },
    megaStoneChestChance: { default: 0.03, min: 0, max: 1, comment: "Chance a loot chest also holds a Mega Stone" },
    zCrystalChestChance: { default: 0.03, min: 0, max: 1, comment: "Chance a loot chest also holds a Z-Crystal" },
    luckyEggMultiplier: { default: 1.5, min: 0, max: 100, comment: "Experience multiplier for a Pokemon holding a Lucky Egg" },
    defaultBoxCount: { default: 40, min: 1, max: 100, integer: true, comment: "PC boxes every player has (30 Pokemon each)" },
    riding: {
        enabled: { default: true, comment: "Players can ride their sent-out Pokemon whose species Cobblemon makes rideable" }
    },
    starters: {
        enabled: { default: true, comment: "Offer a starter Pokemon the first time a player joins" },
        level: { default: 5, min: 1, max: 100, integer: true, comment: "Starter level" }
    },
    spawning: {
        enabled: { default: true, comment: "Wild Pokemon spawn around players" },
        ticksBetweenSpawnAttempts: { default: 20, min: 1, max: 6000, integer: true, comment: "Ticks between spawn passes around each player" },
        minimumDistanceFromPlayer: { default: 16, min: 4, max: 128, comment: "Closest a wild Pokemon spawns to a player" },
        maximumDistanceFromPlayer: { default: 64, min: 8, max: 160, comment: "Furthest a wild Pokemon spawns from a player" },
        maximumSpawnsPerPass: { default: 8, min: 1, max: 64, integer: true, comment: "Spawn attempts per pass" },
        pokemonPerChunk: { default: 1, min: 0, max: 16, comment: "Wild Pokemon allowed per loaded chunk around a player (Cobblemon: 1)" },
        maxPerPlayer: { default: 24, min: 0, max: 200, integer: true, comment: "Most wild Pokemon spawned for one player at a time" },
        minimumDistanceBetweenEntities: { default: 8, min: 0, max: 64, comment: "Wild Pokemon don't spawn closer than this to another one" },
        minimumLevelRangeMax: { default: 10, min: 1, max: 100, integer: true, comment: "Smallest spread of the level ranges spawns pick from" },
        despawnerNearDistance: { default: 32, min: 8, max: 256, comment: "Wild Pokemon closer than this to a player never despawn" },
        despawnerFarDistance: { default: 96, min: 16, max: 512, comment: "Wild Pokemon further than this from every player despawn at once" },
        despawnerMinAgeTicks: { default: 600, min: 0, max: 72000, integer: true, comment: "Youngest a wild Pokemon may despawn" },
        despawnerMaxAgeTicks: { default: 3600, min: 0, max: 720000, integer: true, comment: "Oldest a wild Pokemon gets before it despawns" },
        buckets: {
            common: { default: 94, min: 0, max: 1000, comment: "Weight of the common bucket" },
            uncommon: { default: 5, min: 0, max: 1000, comment: "Weight of the uncommon bucket" },
            rare: { default: 0.5, min: 0, max: 1000, comment: "Weight of the rare bucket" },
            ultraRare: { default: 0.2, min: 0, max: 1000, comment: "Weight of the ultra-rare bucket" }
        },
        fishingChance: { default: 0.5, min: 0, max: 1, comment: "Chance a fishing catch is a Pokemon instead of an item (where one can be found)" },
        blacklist: { default: [], comment: "Species that never spawn, e.g. [\"mewtwo\"]" },
        dimensions: { default: ["minecraft:overworld", "minecraft:the_nether", "minecraft:the_end"], comment: "Dimensions wild Pokemon spawn in" }
    },
    battle: {
        wildMaxDistance: { default: 12, min: 2, max: 64, comment: "Furthest you can start a battle with a wild Pokemon" },
        pvpMaxDistance: { default: 32, min: 2, max: 256, comment: "Furthest two players can be to battle" },
        fleeDistance: { default: 32, min: 4, max: 256, comment: "Walking this far from a battle ends it" },
        turnSeconds: { default: 0, min: 0, max: 600, integer: true, comment: "Seconds to choose in player battles before the simulator's default move is picked (0: no limit)" },
        sendOutAfterBattle: { default: true, comment: "Your lead walks out with you again after a battle" },
        playerDamagePokemon: { default: true, comment: "Players can hurt wild Pokemon by hitting them (outside battles)" },
        maxSpectateDistance: { default: 64, min: 4, max: 512, comment: "Furthest a player can be from a battle to watch it (/spectatebattle)" },
        dynamax: { default: false, comment: "Singles and doubles battles run on the simulator's Gen 8 rules, the only ones with Dynamax (and without Terastallization)" },
        moveEffects: { default: true, comment: "Move visuals in battles (projectiles, beams, impacts, weather and terrain); players can also turn them down on their own computer" },
        actionEffects: { default: true, comment: "Battles play Cobblemon's action effects: each move's, status's and stat change's own timeline of animations, Bedrock particles and sounds, and the battle waits for them as Cobblemon's does (false: the simple visuals and RagnaMon's shorter pacing)" },
        camera: { default: false, comment: "Battle camera: the view frames the attacker and its target while a move plays. Off by default, as Cobblemon has no battle camera; each player can also turn it off for themselves (/ragnamon camera off)" },
        music: {
            enabled: { default: true, comment: "Battle music: each player's client plays the battle's sound event while the battle runs, and the game's own music stays quiet (RagnaMon ships no tracks: a resource pack fills the events)" },
            volume: { default: 1, min: 0, max: 1, comment: "Volume of the battle music (the players' Music slider applies on top)" },
            wild: { default: "ragnamon:battle.pvw.default", comment: "Sound event played in battles against wild Pokemon" },
            npc: { default: "ragnamon:battle.pvn.default", comment: "Sound event played in battles against NPC trainers (an NPC class's battleTheme wins)" },
            pvp: { default: "ragnamon:battle.pvp.default", comment: "Sound event played in battles against other players (the opponent's own battle theme wins)" }
        }
    },
    healing: {
        healPercent: { default: 0.05, min: 0, max: 1, comment: "Share of max HP party Pokemon recover every healTimer seconds while out of battle (0: off)" },
        healTimer: { default: 60, min: 1, max: 3600, integer: true, comment: "Seconds between passive heals" },
        defaultFaintTimer: { default: 300, min: 0, max: 36000, integer: true, comment: "Seconds a fainted party Pokemon takes to wake up on its own (0: never)" },
        faintAwakenHealthPercent: { default: 0.2, min: 0.01, max: 1, comment: "HP share a Pokemon wakes up from fainting with" },
        maxHealerCharge: { default: 6, min: 1, max: 100, comment: "Pokemon a Healing Machine heals before it needs to recharge" },
        secondsToChargeHealingMachine: { default: 900, min: 0, max: 36000, comment: "Seconds a Healing Machine takes to charge fully" },
        infiniteHealerCharge: { default: false, comment: "Healing Machines never run out" }
    },
    ui: {
        displayEntityLevelLabel: { default: true, comment: "Show the level over Pokemon" },
        displayEntityNameLabel: { default: true, comment: "Show the name over Pokemon" }
    }
});

RPG.perms.group("default", ["ragnamon.use"]);
RPG.perms.group("admin", ["ragnamon.*"]);

RM.cfg = function (key, fb) { let v = RM.CFG.get(key); return v === undefined || v === null ? fb : v; };
RM.msg = function (p, text) { if (p) p.tell(RM.cfg("prefix", "") + text); else RPG.log(String(text).replace(/&./g, "")); };
RM.has = function (p, node) { return !p || RPG.perms.has(p, node); };
RM.online = function (uuid) { let out = null; RPG.server.players().forEach((q) => { if (q.uuid === uuid) out = q; }); return out; };
RM.rand = function () { return Math.random(); };
RM.randInt = function (a, b) { return a + Math.floor(Math.random() * (b - a + 1)); };
RM.pick = function (arr) { return arr.length ? arr[Math.floor(Math.random() * arr.length)] : null; };
RM.clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
RM.uid = function () { return (Date.now().toString(36) + Math.floor(Math.random() * 0x7fffffff).toString(36)).toUpperCase(); };

// Hooks other addons use (a server's own RagnaMon tweaks): RM.hooks.<name>.push(fn). See scripts/90_rm_api.js.
RM.hooks = RM.hooks || {};
["spawn", "capture", "captureAttempt", "battleStart", "battleEnd", "faint", "evolve", "levelUp", "learnMove", "starter",
 "experience", "release", "heal", "sendOut", "recall", "create", "moveUsed", "turnEnd", "ride", "eggCollect", "hatch", "berryHarvest", "berryMutation", "fossilRevived", "npcInteract", "npcBattle", "npcBattleEnd", "dialogueOpen", "formChange", "scan"].forEach((k) => { RM.hooks[k] = RM.hooks[k] || []; });
/** Runs every hook of a kind; returns false when any hook returned false (vetoed), else the last non-undefined value. */
RM.fire = function (kind) {
    let args = Array.prototype.slice.call(arguments, 1), out, veto = false;
    (RM.hooks[kind] || []).forEach((fn) => {
        try { let r = fn.apply(null, args); if (r === false) veto = true; else if (r !== undefined) out = r; }
        catch (e) { RPG.log("[RagnaMon] a " + kind + " hook failed: " + e); }
    });
    return veto ? false : out;
};
