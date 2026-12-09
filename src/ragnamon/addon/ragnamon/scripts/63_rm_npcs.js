// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - NPCs (Cobblemon's NPCEntity, NPCClass, NPCPreset, party providers and commands)
// =====================================================================================
//  An NPC class is Cobblemon's JSON (data/ragnamon/npcs.json "classes", or RAGNAMON.npcClass):
//    names           picked at random for a new NPC
//    presets         NPC presets ("presets") merged in first; the class's own fields win
//    interaction     {type: "dialogue", dialogue: id} | {type: "none"}
//    battleConfiguration {canChallenge}
//    battleTheme     a sound event the player hears while battling this NPC (Cobblemon's field), e.g.
//                    "ragnamon:battle.pvn.gym_leader" from a resource pack; unset: battle.music.npc
//    party           {type: "simple", pokemon: [property strings]}
//                    {type: "pool", minPokemon, maxPokemon, isStatic, useFixedRandom,
//                     pool: [{pokemon, weight, selectableTimes, npcLevels "1-8", level, levelVariation}]}
//    skill           0-5: 0 and 1 battle at random, 2 and up pick the best damage (RagnaMon's trainer AI)
//    autoHealParty   heal the party after each battle (else a static party stays hurt)
//    randomizePartyOrder, config ([{variableName, displayName, description, type NUMBER | BOOLEAN | TEXT,
//                    defaultValue}]: per NPC values, edited with /npcedit, read as q.npc.config.<name>)
//    skin            RagnaMon's addition: a vanilla player skin ("steve", "alex", "noor:slim" or a texture
//                    path); Cobblemon draws its own NPC models, which the ragnamonpack doesn't carry
//  An NPC entity keeps its class, level, name, skin, aspects, config values, static party, who beat
//  it and when each player last battled it (entity var "rm.npc"), so it survives restarts.
//  Queries for dialogue data (q.npc): name, class, level, aspects, has_aspect(a), in_battle,
//  is_in_battle_with(player), is_doing_activity(...), was_hurt_by(player), can_battle,
//  can_challenge(player), challenge_block(player) ('', 'cooldown', 'beaten', 'busy', 'party'),
//  defeated_by(player), start_battle(player, 'single' | 'double' | 'triple'), heal_party(),
//  config.<name>, face(left), say(text).
//  Commands (Cobblemon's): /spawnnpc <class> [level], /spawnnpcat <x> <y> <z> <class> [level],
//  /npcedit (the NPC you look at), /npcdelete [the NPC you look at], /opendialogue <id> [player].
// =====================================================================================

RM.npcs = {};
(function () {
    const N = RM.npcs;
    const CLASSES = {}, PRESETS = {};
    N.CLASSES = CLASSES; N.PRESETS = PRESETS;
    const SKIN_NAMES = ["steve", "alex", "ari", "efe", "kai", "makena", "noor", "sunny", "zuri"];
    const SKINS = [];
    SKIN_NAMES.forEach((s) => { SKINS.push(s); SKINS.push(s + ":slim"); });
    N.SKINS = SKINS;
    const key = (id) => { let k = String(id || "").toLowerCase(); if (k.indexOf(":") < 0) k = "ragnamon:" + k; return k.replace(/^cobblemon:/, "ragnamon:"); };
    const FORMAT = { single: "singles", singles: "singles", double: "doubles", doubles: "doubles", triple: "triples", triples: "triples" };

    /** The vanilla texture of a skin name ("noor:slim" -> minecraft:textures/entity/player/slim/noor.png), or the path itself. */
    N.skinPath = function (s) {
        s = String(s || "steve");
        if (s.indexOf("/") >= 0) return s;
        let slim = /:slim$/.test(s), name = s.replace(/:slim$/, "");
        if (SKIN_NAMES.indexOf(name) < 0) name = "steve";
        return "minecraft:textures/entity/player/" + (slim ? "slim" : "wide") + "/" + name + ".png";
    };
    const defId = (skin) => "rm_npc_" + String(skin).replace(":", "_");
    // one NPC definition per vanilla skin; everything else about an NPC lives on the entity
    SKINS.forEach((s) => {
        RPG.npcs.define(defId(s), { name: "Trainer", skin: N.skinPath(s), slim: /:slim$/.test(s), lookAtPlayers: true, invulnerable: true,
            immovable: true, showName: true, onInteract: (p, e) => { N.interact(p, e); return false; } });
    });

    // ------------------------------------------------------------------ classes and presets
    N.defineClass = function (id, def) { CLASSES[key(id)] = def; return key(id); };
    N.definePreset = function (id, def) { PRESETS[key(id)] = def; return key(id); };
    /** A class with its presets merged in (presets first, in order; the class's own fields win; config lists join). */
    N.resolve = function (id) {
        let c = CLASSES[key(id)];
        if (!c) return null;
        let out = {}, config = [];
        (c.presets || []).forEach((pid) => {
            let pr = PRESETS[key(pid)];
            if (!pr) return;
            Object.keys(pr).forEach((k) => { if (k === "config") config = config.concat(pr.config || []); else if (pr[k] !== null && pr[k] !== undefined) out[k] = pr[k]; });
        });
        Object.keys(c).forEach((k) => { if (k === "config") config = config.concat(c.config || []); else if (k !== "presets") out[k] = c[k]; });
        // a variable defined again later (the class over its presets) replaces the earlier one in place
        let at = {}, list = [];
        config.forEach((v) => { if (at[v.variableName] !== undefined) list[at[v.variableName]] = v; else { at[v.variableName] = list.length; list.push(v); } });
        out.config = list;
        out.id = key(id);
        return out;
    };
    N.classes = function () { return Object.keys(CLASSES).sort(); };

    // ------------------------------------------------------------------ the entity
    N.data = function (e) { return e ? e.getVar("rm.npc", null) : null; };
    N.isNpc = function (e) { return !!N.data(e); };
    N.save = function (e, d) { e.setVar("rm.npc", d); };
    function cfgValue(c, v, d) {
        let raw = d.cfg && d.cfg[v.variableName] !== undefined ? d.cfg[v.variableName] : v.defaultValue;
        if (String(v.type).toUpperCase() === "NUMBER") return parseFloat(raw) || 0;
        if (String(v.type).toUpperCase() === "BOOLEAN") return raw === true || raw === "true" || raw === 1 ? 1 : 0;
        return raw === undefined || raw === null ? "" : String(raw);
    }
    N.config = function (e) {
        let d = N.data(e), c = d ? N.resolve(d.cls) : null, out = {};
        if (!c) return out;
        c.config.forEach((v) => { out[v.variableName] = cfgValue(c, v, d); });
        return out;
    };
    N.name = function (e) { let d = N.data(e); return (d && d.name) || (e && e.customName) || "Trainer"; };

    /** Spawns an NPC of a class at a level (1 when left out). Returns the entity or null. */
    N.spawn = function (cls, dim, x, y, z, level, yaw) {
        let c = N.resolve(cls);
        if (!c) return null;
        let skin = c.skin ? String(c.skin) : RM.pick(SKINS);
        if (SKINS.indexOf(skin) < 0 && skin.indexOf("/") < 0) skin = "steve";
        let e = RPG.world.spawnNpc(dim, defId(SKINS.indexOf(skin) >= 0 ? skin : "steve"), x, y, z);
        if (!e) return null;
        let name = c.names && c.names.length ? RM.pick(c.names) : "Trainer";
        let d = { cls: c.id, lv: Math.max(1, Math.floor(level || 1)), name: name, skin: skin, aspects: aspectsFor(c), cfg: {}, wins: {}, last: {}, hurt: {} };
        if (c.party && c.party.isStatic !== false) d.party = N.makeParty(c, d.lv, e);
        e.setCustomName(name);
        if (yaw !== undefined) e.setRotation(yaw, 0);
        N.save(e, d);
        return e;
    };
    function aspectsFor(c) {
        let out = [], v = c.variation || c.variations || {};
        Object.keys(v).forEach((k) => {
            let opt = v[k];
            if (Array.isArray(opt)) { if (opt.length) out.push(String(RM.pick(opt))); }
            else if (opt && opt.type === "weighted") {
                let total = 0; (opt.options || []).forEach((o) => { total += o.weight || 1; });
                let r = Math.random() * total;
                for (let i = 0; i < (opt.options || []).length; i++) { r -= opt.options[i].weight || 1; if (r <= 0) { out.push(String(opt.options[i].aspect)); break; } }
            }
        });
        return out;
    }

    // ------------------------------------------------------------------ party providers
    /** Cobblemon's SimplePartyProvider and PoolPartyProvider: the NPC's Pokemon at its level. */
    N.makeParty = function (c, level, e) {
        let pc = c.party;
        if (!pc) return [];
        let env = { q: { level: level, npc: e ? N.struct(e, null) : 0 }, c: {}, v: {}, t: {} };
        let out = [];
        if (pc.type === "simple" || !pc.type) {
            (pc.pokemon || []).forEach((s) => { let m = RM.props.make(s, level); if (m) out.push(m); });
        } else if (pc.type === "pool") {
            let seed = e ? hash(e.uuid) : Math.floor(Math.random() * 1e9);
            let rnd = pc.useFixedRandom ? () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; } : Math.random;
            let min = RM.molang.number(pc.minPokemon, env, 1), max = RM.molang.number(pc.maxPokemon, env, 6);
            let want = Math.floor(min + rnd() * (max - min + 1));
            let pool = (pc.pool || []).map((x) => (typeof x === "string" ? { pokemon: x } : x)).filter((x) => {
                let r = x.npcLevels ? String(x.npcLevels).split("-").map((n) => parseInt(n, 10)) : [1, 100];
                return level >= r[0] && level <= (r[1] || r[0]) && RM.molang.number(x.selectableTimes === undefined ? 1 : x.selectableTimes, env, 1) > 0;
            });
            let used = new Map();
            while (want > 0 && pool.some((x) => RM.molang.number(x.weight === undefined ? 1 : x.weight, env, 1) !== 0)) {
                let forced = pool.filter((x) => RM.molang.number(x.weight, env, 1) === -1);
                let pick = forced.length ? forced[Math.floor(rnd() * forced.length)] : null;
                if (!pick) {
                    let total = 0; pool.forEach((x) => { total += Math.max(0, RM.molang.number(x.weight === undefined ? 1 : x.weight, env, 1)); });
                    let r = rnd() * total;
                    for (let i = 0; i < pool.length; i++) { r -= Math.max(0, RM.molang.number(pool[i].weight === undefined ? 1 : pool[i].weight, env, 1)); if (r <= 0) { pick = pool[i]; break; } }
                    pick = pick || pool[pool.length - 1];
                }
                used.set(pick, (used.get(pick) || 0) + 1);
                if (used.get(pick) >= RM.molang.number(pick.selectableTimes === undefined ? 1 : pick.selectableTimes, env, 1)) pool.splice(pool.indexOf(pick), 1);
                want--;
                let variation = Math.floor(rnd() * (RM.molang.number(pick.levelVariation || 0, env, 0) + 1));
                let pr = RM.props.parse(pick.pokemon);
                if (!pr.lv) pr.lv = pick.level !== undefined ? RM.molang.number(pick.level, env, level) : level + variation;
                let m = RM.props.make(pr, level);
                if (m) out.push(m);
            }
        }
        if (c.randomizePartyOrder) out.sort(() => Math.random() - 0.5);
        out.forEach((m) => { m.ot = "npc"; });
        return out.slice(0, 6);
    };
    function hash(s) { let h = 0; s = String(s); for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h) || 1; }
    /** The party the NPC battles with now: its static party, or a fresh one from the pool. */
    N.partyFor = function (e) {
        let d = N.data(e), c = d ? N.resolve(d.cls) : null;
        if (!c) return [];
        if (d.party) return d.party;
        return N.makeParty(c, d.lv, e);
    };

    // ------------------------------------------------------------------ battles
    N.battleOf = function (e) {
        let B = null;
        Object.keys(RM.battle.LIST).forEach((id) => { let b = RM.battle.LIST[id]; if (!b.over && b.sides.some((S) => S.npc === e.uuid)) B = b; });
        return B;
    };
    /** Why a player can't battle this NPC now: "" (they can), "busy", "party", "cooldown", "beaten", "nobattle". */
    N.challengeBlock = function (e, p) {
        let d = N.data(e), c = d ? N.resolve(d.cls) : null;
        if (!c) return "nobattle";
        if (c.battleConfiguration && c.battleConfiguration.canChallenge === false) return "nobattle";
        if (N.battleOf(e)) return "busy";
        let party = d.party || null;
        if (party && !party.some((m) => m.hp > 0) && !c.autoHealParty) return "party";
        let cfg = N.config(e);
        if (p) {
            if (cfg.can_rechallenge === 0 && d.wins && d.wins[p.uuid]) return "beaten";
            let cd = cfg.challenge_cooldown || 0, last = d.last && d.last[p.uuid];
            if (cd > 0 && last !== undefined && RPG.world.gameTime(e.dimension) - last < cd) return "cooldown";
        }
        return "";
    };
    /** Starts a trainer battle between a player and the NPC. Returns the battle or null. */
    N.startBattle = function (e, p, format) {
        let d = N.data(e), c = d ? N.resolve(d.cls) : null;
        if (!c || !p) return null;
        if (N.challengeBlock(e, p)) return null;
        if (RM.battle.of(p)) return null;
        let team = N.partyFor(e).map((m) => { let x = JSON.parse(JSON.stringify(m)); if (c.autoHealParty) RM.mon.healFull(x); return x; });
        if (!team.some((m) => m.hp > 0)) return null;
        RM.dialogue.close(p);
        d.last = d.last || {}; d.last[p.uuid] = RPG.world.gameTime(e.dimension); N.save(e, d);
        e.lookAt(p.x, p.y + 1.6, p.z);
        let B = RM.battle.startNpc(p, { npc: e, name: N.name(e), team: team, format: FORMAT[String(format || "single").toLowerCase()] || "singles",
            ai: (c.skill === undefined ? 5 : c.skill) <= 1 ? "random" : "smart", keepState: !c.autoHealParty && !!d.party, battleTheme: c.battleTheme,
            onEnd: (b, winner) => N.afterBattle(e.uuid, p.uuid, b, winner) });
        if (B) RM.fire("npcBattle", p, e, B);
        return B;
    };
    N.afterBattle = function (npcUuid, playerUuid, B, winner) {
        let e = RPG.world.entityByUuid(npcUuid), p = RM.online(playerUuid);
        if (!e) return;
        let d = N.data(e), c = d ? N.resolve(d.cls) : null;
        if (!d || !c) return;
        if (winner === "player") { d.wins = d.wins || {}; d.wins[playerUuid] = Date.now(); }
        let S = B.sides.find((X) => X.kind === "npc");
        if (d.party && S) {
            if (c.autoHealParty) d.party.forEach((m) => RM.mon.healFull(m));
            else d.party = S.mons.map((m) => JSON.parse(JSON.stringify(m)));
        }
        N.save(e, d);
        let cfg = N.config(e), line = winner === "player" ? cfg.defeat_text : winner === "npc" ? cfg.victory_text : "";
        if (p && line) RPG.schedule(60, () => { let cur = RM.battle.of(p); if (!cur || cur === B) RM.dialogue.say(p, e, line); });
        RM.fire("npcBattleEnd", p, e, winner);
    };

    // ------------------------------------------------------------------ MoLang struct (q.npc)
    N.struct = function (e, p) {
        let d = N.data(e) || {}, c = N.resolve(d.cls) || {};
        let cfg = N.config(e);
        return {
            name: () => N.name(e), "class": d.cls || "", level: d.lv || 1, uuid: e.uuid, is_npc: 1,
            aspects: (d.aspects || []).join(","), has_aspect: (a) => ((d.aspects || []).indexOf(String(a)) >= 0 ? 1 : 0),
            in_battle: () => (N.battleOf(e) ? 1 : 0),
            is_in_battle_with: (pl) => { let B = N.battleOf(e); return B && pl && B.sides.some((S) => S.uuid === pl.uuid) ? 1 : 0; },
            is_doing_activity: function () {
                let acts = Array.prototype.slice.call(arguments).map(String), busy = !!N.battleOf(e);
                return (busy && acts.indexOf("cobblemon:battling") >= 0) || (!busy && acts.indexOf("minecraft:idle") >= 0) ? 1 : 0;
            },
            was_hurt_by: (pl) => (pl && d.hurt && d.hurt[pl.uuid] ? 1 : 0),
            has_party: () => (c.party ? 1 : 0),
            can_battle: () => { let party = d.party; return c.party && (!party || party.some((m) => m.hp > 0) || c.autoHealParty) ? 1 : 0; },
            can_challenge: (pl) => (N.challengeBlock(e, pl && pl.uuid ? RM.online(pl.uuid) : p) ? 0 : 1),
            challenge_block: (pl) => N.challengeBlock(e, pl && pl.uuid ? RM.online(pl.uuid) : p),
            defeated_by: (pl) => (pl && d.wins && d.wins[pl.uuid] ? 1 : 0),
            start_battle: (pl, fmt) => { let t = pl && pl.uuid ? RM.online(pl.uuid) : p; return N.startBattle(e, t, fmt) ? 1 : 0; },
            heal_party: () => { if (d.party) { d.party.forEach((m) => RM.mon.healFull(m)); N.save(e, d); } return 1; },
            config: cfg,
            face: (left) => ({ face: "npc", left: left ? 1 : 0, skin: N.skinPath(d.skin), id: e.entityId }),
            say: (text) => { if (p) RM.dialogue.say(p, e, String(text)); return 1; }
        };
    };

    // ------------------------------------------------------------------ talking to it
    N.interact = function (p, e) {
        let d = N.data(e);
        if (!d) return;
        let c = N.resolve(d.cls);
        if (!c) { RM.msg(p, "&cThis NPC's class (" + d.cls + ") is gone."); return; }
        if (RM.battle.of(p)) return;
        e.lookAt(p.x, p.y + 1.6, p.z);
        let it = c.interaction || { type: "none" };
        if (RM.fire("npcInteract", p, e) === false) return;
        if (it.type === "dialogue" && it.dialogue) { if (!RM.dialogue.open(p, it.dialogue, e)) RM.msg(p, "&cMissing dialogue " + it.dialogue + "."); }
        else if (it.type === "battle" || (it.type !== "none" && c.battleConfiguration && c.battleConfiguration.canChallenge)) {
            let why = N.challengeBlock(e, p);
            if (why) RM.dialogue.say(p, e, blockText(e, why)); else N.startBattle(e, p, it.format || "single");
        }
    };
    function blockText(e, why) {
        let cfg = N.config(e);
        if (why === "cooldown") return cfg.challenge_cooldown_text || "I'm not ready for another battle yet.";
        if (why === "beaten") return "You already beat me!";
        if (why === "busy") return "I'm in the middle of a battle!";
        if (why === "party") return "My Pokemon are worn out.";
        return "I don't battle.";
    }
    RPG.on("damageAttempt", (ev) => {
        let t = ev.target;
        if (!t || !ev.attacker || !ev.attacker.isPlayer || !ev.attacker.isPlayer()) return;
        let d = N.data(t);
        if (!d) return;
        d.hurt = d.hurt || {}; d.hurt[ev.attacker.uuid] = Date.now(); N.save(t, d);
    });

    /** The NPC a player looks at (8 blocks), or null. */
    N.lookedAt = function (p) {
        let r = p.raycast(8, { entities: true, blocks: true });
        return r && r.hit === "entity" && r.entity && N.isNpc(r.entity) ? r.entity : null;
    };

    // ------------------------------------------------------------------ the NPC editor (/npcedit)
    N.openEditor = function (p, e) {
        let d = N.data(e), c = N.resolve(d.cls) || { config: [] };
        RPG.net.send(p, "rm_open", { screen: "npcedit", u: e.uuid, eid: e.entityId, name: N.name(e), cls: d.cls, classes: N.classes(), lv: d.lv,
            skin: d.skin, skins: SKINS, aspects: (d.aspects || []).join(", "), party: (d.party || []).map((m) => RM.mon.view(m, false)),
            cfg: c.config.map((v) => ({ n: v.variableName, label: v.displayName || v.variableName, desc: v.description || "", type: String(v.type || "TEXT").toUpperCase(),
                value: d.cfg && d.cfg[v.variableName] !== undefined ? String(d.cfg[v.variableName]) : String(v.defaultValue === undefined ? "" : v.defaultValue) })) });
    };
    N.saveEditor = function (p, msg) {
        if (!RM.has(p, "ragnamon.admin")) return;
        let e = RPG.world.entityByUuid(String(msg.u || ""));
        let d = N.data(e);
        if (!d) return;
        let c = N.resolve(d.cls);
        if (msg.name) { d.name = String(msg.name).slice(0, 32); e.setCustomName(d.name); }
        if (msg.aspects !== undefined) d.aspects = String(msg.aspects).split(",").map((x) => x.trim()).filter(Boolean).slice(0, 16);
        if (msg.cfg && c) c.config.forEach((v) => { if (msg.cfg[v.variableName] !== undefined) { d.cfg = d.cfg || {}; d.cfg[v.variableName] = String(msg.cfg[v.variableName]).slice(0, 256); } });
        let lv = parseInt(msg.lv, 10), clsChanged = msg.cls && N.resolve(msg.cls) && key(msg.cls) !== d.cls;
        if (clsChanged) { d.cls = key(msg.cls); c = N.resolve(d.cls); }
        let lvChanged = lv >= 1 && lv <= 100 && lv !== d.lv;
        if (lvChanged) d.lv = lv;
        if ((clsChanged || lvChanged || msg.reroll) && c) d.party = c.party && c.party.isStatic !== false ? N.makeParty(c, d.lv, e) : null;
        if (msg.skin && SKINS.indexOf(msg.skin) >= 0 && msg.skin !== d.skin) {
            // the skin is the definition: swap the entity for one of the new skin, keeping everything else
            d.skin = msg.skin;
            let n = RPG.world.spawnNpc(e.dimension, defId(d.skin), e.x, e.y, e.z);
            if (n) { n.setRotation(e.yaw, 0); n.setCustomName(d.name); N.save(n, d); e.remove(); RM.msg(p, "&aSaved."); return; }
        }
        N.save(e, d);
        RM.msg(p, "&aSaved " + d.name + ".");
    };
    RPG.net.on("rm_npc", (p, msg) => { if (msg && msg.a === "save") N.saveEditor(p, msg); });

    // ------------------------------------------------------------------ commands
    const C = RPG.commands;
    const lvArg = (s) => { let n = parseInt(s, 10); return n >= 1 && n <= 100 ? n : 1; };
    C.register("spawnnpc", { root: true, permission: "ragnamon.admin", description: "Spawn an NPC where you stand: /spawnnpc <class> [level]",
        suggest(p, args) { return args.length <= 1 ? N.classes().map((k) => k.replace(/^ragnamon:/, "")) : ["1", "10", "25", "50", "100"]; },
        run(p, args) {
            if (!p || !args[0]) { RM.msg(p, "&7/spawnnpc <class> [level]  &8(" + N.classes().map((k) => k.replace(/^ragnamon:/, "")).join(", ") + ")"); return; }
            let e = N.spawn(args[0], p.dimension, p.x, p.y, p.z, lvArg(args[1]), (p.yaw + 180) % 360);
            RM.msg(p, e ? "&aSpawned " + N.name(e) + " &7(" + key(args[0]).replace(/^ragnamon:/, "") + ", level " + N.data(e).lv + ")." : "&cUnknown NPC class " + args[0] + ".");
        } });
    C.register("spawnnpcat", { root: true, permission: "ragnamon.admin", description: "Spawn an NPC at a position: /spawnnpcat <x> <y> <z> <class> [level]",
        suggest(p, args) { return args.length <= 3 ? (p ? [String(Math.floor([p.x, p.y, p.z][args.length - 1] || 0))] : []) : args.length === 4 ? N.classes().map((k) => k.replace(/^ragnamon:/, "")) : ["1", "10", "50"]; },
        run(p, args) {
            let c = [0, 1, 2].map((i) => { let v = String(args[i] || ""), base = p ? [p.x, p.y, p.z][i] : 0; return v.charAt(0) === "~" ? base + (parseFloat(v.slice(1)) || 0) : parseFloat(v); });
            if (c.some(isNaN) || !args[3]) { RM.msg(p, "&7/spawnnpcat <x> <y> <z> <class> [level]"); return; }
            let e = N.spawn(args[3], p ? p.dimension : "minecraft:overworld", c[0], c[1], c[2], lvArg(args[4]));
            RM.msg(p, e ? "&aSpawned " + N.name(e) + "." : "&cUnknown NPC class " + args[3] + ".");
        } });
    C.register("npcedit", { root: true, permission: "ragnamon.admin", description: "Edit the NPC you look at",
        run(p) {
            if (!p) return;
            let e = N.lookedAt(p);
            if (!e) { RM.msg(p, "&cLook at a RagnaMon NPC."); return; }
            N.openEditor(p, e);
        } });
    C.register("npcdelete", { root: true, permission: "ragnamon.admin", description: "Remove the NPC you look at",
        run(p) {
            if (!p) return;
            let e = N.lookedAt(p);
            if (!e) { RM.msg(p, "&cLook at a RagnaMon NPC."); return; }
            let B = N.battleOf(e);
            if (B) RM.battle.end(B, -1, "cancelled");
            RM.msg(p, "&aRemoved " + N.name(e) + ".");
            e.remove();
        } });
    C.register("opendialogue", { root: true, permission: "ragnamon.admin", description: "Open a dialogue: /opendialogue <dialogue> [player]",
        suggest(p, args) { return args.length <= 1 ? RM.dialogue.list() : RPG.server.players().map((q) => q.name); },
        run(p, args) {
            let t = args[1] ? RPG.server.player(String(args[1])) : p;
            if (!t || !args[0]) { RM.msg(p, "&7/opendialogue <dialogue> [player]"); return; }
            if (!RM.dialogue.open(t, args[0], N.lookedAt(t))) RM.msg(p, "&cUnknown dialogue " + args[0] + ".");
        } });

    // ------------------------------------------------------------------ data
    let data = RM.dialogue.DATA || {};
    Object.keys(data.presets || {}).forEach((id) => N.definePreset(id, data.presets[id]));
    Object.keys(data.classes || {}).forEach((id) => N.defineClass(id, data.classes[id]));
})();
