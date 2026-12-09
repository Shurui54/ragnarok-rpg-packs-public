// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - commands
// =====================================================================================
//  /pokestarter                       pick a starter (if you haven't)
//  /pokebattle <player>|accept|deny|team   challenge a player, team up for multi battles
//  /pokeedit, /spawnallpokemon             Cobblemon's admin commands (property strings)
//  /poketrade <player> <slot 1-6>     offer a party Pokemon; the trade happens when both offered
//  /pokedex                           open your Pokedex
//  /spectatebattle <player>           watch a player's battle (again to stop)
//  /pokecamera on|off                 the battle camera for you (when the server's battle.camera is on)
//  Admin (ragnamon.admin), with Cobblemon's names and aliases and its property strings
//  ("pikachu level=25 shiny alolan gender=female nature=modest"):
//  /pokegive|givepokemon <properties>, /pokegiveother|givepokemonother <player> <properties>,
//  /pokespawn|spawnpokemon <properties>, /pokespawnat|spawnpokemonat <x> <y> <z> <properties>,
//  /pokeheal|healpokemon [player], /levelup [player] <slot>, /teach <player> <slot> <move>,
//  /friendship [player] <slot> [value], /takepokemon <player> <slot>, /pokebox <player> <slot> [box],
//  /stopbattle <player>, /clearparty <player>, /held_item <player> <slot> <item|none>, /pc
// =====================================================================================

(function () {
    const C = RPG.commands;
    const speciesNames = () => RM.speciesIds();
    const players = () => RPG.server.players().map((q) => q.name);

    C.register("pokestarter", { root: true, permission: "ragnamon.use", description: "Pick your starter Pokemon",
        run(p) { if (p) RM.starter.open(p); } });

    C.register("pokecamera", { root: true, permission: "ragnamon.use", description: "The battle camera for you: /pokecamera on|off",
        suggest(p, args) { return args.length <= 1 ? ["on", "off"] : []; },
        run(p, args) {
            if (!p) return;
            let a = String(args[0] || "").toLowerCase();
            if (a === "on" || a === "off") p.setVar("rm.camera", a === "on");
            let mine = p.getVar("rm.camera", true) !== false;
            if (!RM.cfg("battle.camera", false)) RM.msg(p, "&7The battle camera is off on this server (battle.camera), as in Cobblemon.");
            else RM.msg(p, "&7Battle camera: " + (mine ? "&aon" : "&coff") + "&7 (/pokecamera on|off)");
        } });

    C.register("pokebattle", { root: true, permission: "ragnamon.use", description: "Challenge a player: /pokebattle <player> [singles|doubles|triples|multi], accept, deny, team <player>|accept|leave",
        suggest(p, args) { return args.length <= 1 ? ["accept", "deny", "team"].concat(players()) : args.length === 2 ? (args[0] === "team" ? ["accept", "leave"].concat(players()) : ["singles", "doubles", "triples", "multi"]) : []; },
        run(p, args) {
            if (!p) return;
            let sub = String(args[0] || "");
            if (sub === "accept") RM.battle.accept(p);
            else if (sub === "deny") RM.battle.deny(p);
            else if (sub === "team") {
                let t = String(args[1] || "");
                if (t === "accept") RM.battle.teamAccept(p);
                else if (t === "leave") RM.battle.teamLeave(p);
                else if (t) RM.battle.teamInvite(p, RPG.server.player(t));
                else { let q = RM.battle.partner(p); RM.msg(p, q ? "&7Your partner: &f" + q.name : "&7/pokebattle team <player> | accept | leave"); }
            }
            else if (sub) RM.battle.challenge(p, RPG.server.player(sub), String(args[1] || "singles").toLowerCase());
            else RM.msg(p, "&7/pokebattle <player> [singles|doubles|triples|multi] | accept | deny | team <player>|accept|leave");
        } });

    const TRADES = {};
    C.register("poketrade", { root: true, permission: "ragnamon.use", description: "Trade a party Pokemon: /poketrade <player> <slot 1-6>",
        suggest(p, args) { return args.length <= 1 ? players() : args.length === 2 ? ["1", "2", "3", "4", "5", "6"] : []; },
        run(p, args) {
            if (!p) return;
            let q = RPG.server.player(String(args[0] || "")), slot = parseInt(args[1], 10) - 1;
            if (!q || q.uuid === p.uuid) { RM.msg(p, "&7/poketrade <player> <slot 1-6>"); return; }
            let party = RM.store.party(p);
            if (!(slot >= 0 && slot < party.length)) { RM.msg(p, "&cPick a party slot from 1 to " + party.length + "."); return; }
            if (party.length <= 1) { RM.msg(p, "&cYou can't trade away your last Pokemon."); return; }
            if (RM.battle.of(p) || RM.battle.of(q)) { RM.msg(p, "&cNot during a battle."); return; }
            if (p.dimension !== q.dimension || p.distanceTo(q) > 12) { RM.msg(p, "&c" + q.name + " is too far away (12 blocks)."); return; }
            TRADES[p.uuid] = { to: q.uuid, u: party[slot].u, at: Date.now() };
            let theirs = TRADES[q.uuid];
            if (!theirs || theirs.to !== p.uuid || Date.now() - theirs.at > 120000) {
                RM.msg(p, "&7Offered &f" + RM.mon.name(party[slot]) + " &7to " + q.name + ". They answer with /poketrade " + p.name + " <slot>.");
                RM.msg(q, "&f" + p.name + " &eoffers to trade their &f" + RM.mon.name(party[slot]) + " &7(Lv." + party[slot].lv + ")&e. &7/poketrade " + p.name + " <slot>");
                return;
            }
            let a = RM.store.find(p, TRADES[p.uuid].u), b = RM.store.find(q, theirs.u);
            delete TRADES[p.uuid]; delete TRADES[q.uuid];
            if (!a || !b || a.where !== "party" || b.where !== "party") { RM.msg(p, "&cThe trade fell through."); return; }
            [p, q].forEach((x) => RM.out.recall(x, true));
            let ma = a.mon, mb = b.mon;
            RM.store.remove(p, ma.u); RM.store.remove(q, mb.u);
            RM.store.add(p, mb); RM.store.add(q, ma);
            RM.store.catch(p, mb.sp); RM.store.catch(q, ma.sp);
            RM.msg(p, "&aTraded " + RM.mon.name(ma) + " for " + RM.mon.name(mb) + "!");
            RM.msg(q, "&aTraded " + RM.mon.name(mb) + " for " + RM.mon.name(ma) + "!");
            RPG.schedule(20, () => { RM.evo.afterTrade(p, mb, ma); RM.evo.afterTrade(q, ma, mb); });
        } });

    C.register("pokedex", { root: true, permission: "ragnamon.use", description: "Open your Pokedex",
        run(p) {
            if (!p) return;
            let d = RM.store.dex(p), seen = 0, caught = 0;
            Object.keys(d).forEach((k) => { seen++; if (d[k] === 2) caught++; });
            RM.msg(p, "&fPokedex: &a" + caught + " caught&7, &e" + seen + " seen &7of " + RM.speciesIds().length + ".");
            RM.ui.openDex(p);
        } });

    // Cobblemon's property strings (06_rm_props.js)
    const parseProps = RM.props.parse, makeMon = RM.props.make;
    function giveTo(p, target, words) {
        let pr = parseProps(words), mon = makeMon(pr, 5);
        if (!target || !mon) { RM.msg(p, "&7/pokegive <species> [level=5] [shiny] [form or aspect] [gender=] [nature=] ..."); return; }
        mon.ot = target.uuid; mon.otn = target.name; mon.met = { lv: mon.lv, dim: target.dimension, t: Date.now(), ball: "poke_ball" };
        let where = RM.store.add(target, mon);
        RM.store.catch(target, mon.sp);
        let fn = RM.mon.formName(mon);
        RM.msg(p, where ? "&aGave " + target.name + " a Lv." + mon.lv + " " + RM.mon.name(mon) + (fn ? " &7(" + fn + ")" : "") + (mon.sh ? " &e(shiny)" : "") + "." : "&cTheir party and PC are full.");
    }
    function spawnAt(p, dim, x, y, z, words) {
        let pr = parseProps(words), mon = makeMon(pr, 10);
        if (!mon) { RM.msg(p, "&cUnknown species."); return; }
        let e = RM.world.spawn(dim, x, y, z, mon, null);
        if (e) RM.spawn.TRACK[e.uuid] = { owner: null, dim: dim };
        RM.msg(p, e ? "&aSpawned a Lv." + mon.lv + " " + RM.mon.name(mon) + "." : "&cCouldn't spawn it there.");
    }
    const propSuggest = (args, n) => args.length <= n ? speciesNames() : ["level=5", "level=50", "shiny", "gender=female", "nature=", "form="];
    /** A party slot argument (1-6) of a player: {target, slot, mon} or null (with a message). */
    function slotArg(p, name, slotText, usage) {
        let t = name ? RPG.server.player(String(name)) : p, slot = parseInt(slotText, 10) - 1;
        let party = t ? RM.store.party(t) : [];
        if (!t || !(slot >= 0 && slot < party.length)) { RM.msg(p, "&7" + usage); return null; }
        return { target: t, slot: slot, party: party, mon: party[slot] };
    }
    function healParty(p, t) {
        if (!t) return;
        if (RM.battle.of(t)) { RM.msg(p, "&cThey're in a battle."); return; }
        let party = RM.store.party(t);
        party.forEach((m) => RM.mon.healFull(m));
        RM.store.setParty(t, party);
        RM.msg(t, "&aYour Pokemon were fully healed!");
        if (t !== p && p) RM.msg(p, "&aHealed " + t.name + "'s party.");
    }

    ["pokegive", "givepokemon"].forEach((name) => C.register(name, { root: true, permission: "ragnamon.admin", description: "Give yourself a Pokemon: /" + name + " <species> [level=] [shiny] [form] ...",
        suggest(p, args) { return propSuggest(args, 1).concat(args.length <= 1 ? players() : []); },
        run(p, args) {
            // the old "/pokegive <player> <species>" form still works
            if (args[0] && RPG.server.player(args[0]) && !RM.findSpecies(args[0])) { giveTo(p, RPG.server.player(args[0]), args.slice(1)); return; }
            giveTo(p, p, args);
        } }));
    ["pokegiveother", "givepokemonother"].forEach((name) => C.register(name, { root: true, permission: "ragnamon.admin", description: "Give a player a Pokemon: /" + name + " <player> <species> [level=] ...",
        suggest(p, args) { return args.length <= 1 ? players() : propSuggest(args, 2); },
        run(p, args) { giveTo(p, RPG.server.player(String(args[0] || "")), args.slice(1)); } }));
    ["pokespawn", "spawnpokemon"].forEach((name) => C.register(name, { root: true, permission: "ragnamon.admin", description: "Spawn a wild Pokemon where you look: /" + name + " <species> [level=] [shiny] [form] ...",
        suggest(p, args) { return propSuggest(args, 1); },
        run(p, args) {
            if (!p) return;
            let r = p.raycast(8, { blocks: true });
            let hit = r && r.hit === "block";
            spawnAt(p, p.dimension, hit ? r.x : p.x, hit ? r.y : p.y, hit ? r.z : p.z, args);
        } }));
    ["pokespawnat", "spawnpokemonat"].forEach((name) => C.register(name, { root: true, permission: "ragnamon.admin", description: "Spawn a wild Pokemon at a position: /" + name + " <x> <y> <z> <species> ...",
        suggest(p, args) { return args.length <= 3 ? (p ? [String(Math.floor([p.x, p.y, p.z][args.length - 1] || 0))] : []) : propSuggest(args, 4); },
        run(p, args) {
            let c = [0, 1, 2].map((i) => { let v = String(args[i] || ""), base = p ? [p.x, p.y, p.z][i] : 0; return v.charAt(0) === "~" ? base + (parseFloat(v.slice(1)) || 0) : parseFloat(v); });
            if (c.some(isNaN)) { RM.msg(p, "&7/pokespawnat <x> <y> <z> <species> [level=] ..."); return; }
            spawnAt(p, p ? p.dimension : "minecraft:overworld", c[0], c[1], c[2], args.slice(3));
        } }));
    ["pokeheal", "healpokemon"].forEach((name) => C.register(name, { root: true, permission: "ragnamon.admin", description: "Heal a party: /" + name + " [player]",
        suggest() { return players(); },
        run(p, args) { healParty(p, args[0] ? RPG.server.player(args[0]) : p); } }));
    // Cobblemon's /pokeedit: change a party Pokemon with a property string
    C.register("pokeedit", { root: true, permission: "ragnamon.admin", description: "Change a party Pokemon: /pokeedit [player] <slot> <properties> (level=50 shiny nature=modest form=alolan ...)",
        suggest(p, args) { return args.length <= 1 ? players().concat(["1", "2", "3", "4", "5", "6"]) : args.length === 2 && RPG.server.player(String(args[0])) ? ["1", "2", "3", "4", "5", "6"] : ["level=50", "shiny=true", "shiny=false", "gender=female", "nature=", "form=", "ability=", "held_item=", "friendship=255", "moves=", "hp_iv=31", "nickname="]; },
        run(p, args) {
            let byName = args[0] && RPG.server.player(String(args[0])) && isNaN(parseInt(args[0], 10));
            let s = byName ? slotArg(p, args[0], args[1], "/pokeedit [player] <slot> <properties>") : slotArg(p, null, args[0], "/pokeedit [player] <slot> <properties>");
            if (!s) return;
            if (RM.battle.of(s.target)) { RM.msg(p, "&cThey're in a battle."); return; }
            let words = args.slice(byName ? 2 : 1);
            if (!words.length) { RM.msg(p, "&7/pokeedit [player] <slot> <properties>"); return; }
            let changed = RM.props.apply(s.mon, words.join(" "));
            if (!changed.length) { RM.msg(p, "&cNothing to change."); return; }
            RM.store.setParty(s.target, s.party);
            if (RM.out) RM.out.refresh(s.target, s.mon);
            RM.msg(p, "&aChanged " + RM.mon.name(s.mon) + "'s " + changed.join(", ") + ".");
        } });
    // Cobblemon's /spawnallpokemon: one of every species (by National Dex number) in rows beside you
    C.register("spawnallpokemon", { root: true, permission: "ragnamon.admin", description: "Spawn one of every species: /spawnallpokemon [from dex number] [to dex number]",
        suggest(p, args) { return args.length <= 1 ? ["1", "152"] : ["151", "251", "905"]; },
        run(p, args) {
            if (!p) return;
            let lo = parseInt(args[0], 10) || 1, hi = parseInt(args[1], 10) || 9999;
            let ids = Object.keys(RM.SPECIES).filter((id) => RM.SPECIES[id].dex >= lo && RM.SPECIES[id].dex <= hi).sort((a, b) => RM.SPECIES[a].dex - RM.SPECIES[b].dex);
            let n = 0, row = Math.max(1, Math.ceil(Math.sqrt(ids.length))), yaw = (p.yaw || 0) * Math.PI / 180;
            let fx = -Math.sin(yaw), fz = Math.cos(yaw), sx = Math.cos(yaw), sz = Math.sin(yaw);
            ids.forEach((id, i) => {
                let r = Math.floor(i / row) + 2, c = (i % row) - row / 2, x = p.x + fx * r * 3 + sx * c * 3, z = p.z + fz * r * 3 + sz * c * 3;
                let y = RPG.world.surfaceY(p.dimension, Math.floor(x), Math.floor(z));
                if (y < -9000) return;
                let mon = RM.mon.create(id, 10, {});
                let e = mon ? RM.world.spawn(p.dimension, x, y, z, mon, null) : null;
                if (e) { RM.spawn.TRACK[e.uuid] = { owner: null, dim: p.dimension }; n++; }
            });
            RM.msg(p, "&aSpawned " + n + " Pokemon" + (ids.length > n ? " (" + (ids.length - n) + " couldn't be placed)" : "") + ".");
        } });
    C.register("levelup", { root: true, permission: "ragnamon.admin", description: "Raise a party Pokemon one level: /levelup [player] <slot>",
        suggest(p, args) { return args.length <= 1 ? players().concat(["1", "2", "3", "4", "5", "6"]) : ["1", "2", "3", "4", "5", "6"]; },
        run(p, args) {
            let s = args.length >= 2 ? slotArg(p, args[0], args[1], "/levelup [player] <slot>") : slotArg(p, null, args[0], "/levelup [player] <slot>");
            if (!s) return;
            let mon = s.mon, sp = RM.speciesOf(mon);
            if (mon.lv >= RM.cfg("maxPokemonLevel", 100)) { RM.msg(p, "&c" + RM.mon.name(mon) + " is already at the highest level."); return; }
            let r = RM.mon.gainXp(mon, RM.expForLevel(sp.g, mon.lv + 1) - mon.xp, s.target);
            RM.store.setParty(s.target, s.party);
            RM.evo.afterLevel(s.target, mon, r);
            RM.msg(p, "&a" + RM.mon.name(mon) + " grew to level " + mon.lv + "!");
        } });
    C.register("teach", { root: true, permission: "ragnamon.admin", description: "Teach a party Pokemon a move it can learn: /teach <player> <slot> <move>",
        suggest(p, args) { return args.length <= 1 ? players() : args.length === 2 ? ["1", "2", "3", "4", "5", "6"] : Object.keys(RM.MOVES); },
        run(p, args) {
            let s = slotArg(p, args[0], args[1], "/teach <player> <slot> <move>");
            if (!s) return;
            let mv = String(args[2] || "").toLowerCase().replace(/[^a-z0-9]/g, ""), mon = s.mon, sp = RM.speciesOf(mon);
            if (!RM.move(mv)) { RM.msg(p, "&cUnknown move."); return; }
            // Cobblemon's teach checks the learnset (level-up, TM, tutor and egg moves)
            let can = sp.lv.some((e) => e[1] === mv) || (sp.tm || []).indexOf(mv) >= 0 || (sp.tut || []).indexOf(mv) >= 0 || (sp.eggm || []).indexOf(mv) >= 0;
            if (!can) { RM.msg(p, "&c" + RM.mon.name(mon) + " can't learn " + RM.move(mv).n + "."); return; }
            if (RM.mon.knows(mon, mv)) { RM.msg(p, "&c" + RM.mon.name(mon) + " already knows " + RM.move(mv).n + "."); return; }
            RM.mon.offerMove(mon, mv, null);
            RM.store.setParty(s.target, s.party);
            RM.msg(p, mon.mv.some((m) => m.id === mv) ? "&a" + RM.mon.name(mon) + " learned " + RM.move(mv).n + "!" : "&e" + RM.mon.name(mon) + " wants to learn " + RM.move(mv).n + ": open its summary to choose a move to forget.");
        } });
    C.register("friendship", { root: true, permission: "ragnamon.admin", description: "A party Pokemon's friendship: /friendship [player] <slot> [value]",
        suggest(p, args) { return args.length <= 1 ? players().concat(["1", "2", "3", "4", "5", "6"]) : ["1", "2", "3", "4", "5", "6", "0", "160", "255"]; },
        run(p, args) {
            let byName = args[0] && RPG.server.player(String(args[0])) && isNaN(parseInt(args[0], 10));
            let s = byName ? slotArg(p, args[0], args[1], "/friendship [player] <slot> [value]") : slotArg(p, null, args[0], "/friendship [player] <slot> [value]");
            if (!s) return;
            let v = parseInt(args[byName ? 2 : 1], 10);
            if (!isNaN(v)) { s.mon.fr = RM.clamp(v, 0, RM.cfg("maxPokemonFriendship", 255)); RM.store.setParty(s.target, s.party); }
            RM.msg(p, "&f" + RM.mon.name(s.mon) + "&7's friendship: &f" + (s.mon.fr || 0));
        } });
    C.register("takepokemon", { root: true, permission: "ragnamon.admin", description: "Take a Pokemon from a player's party: /takepokemon <player> <slot>",
        suggest(p, args) { return args.length <= 1 ? players() : ["1", "2", "3", "4", "5", "6"]; },
        run(p, args) {
            let s = slotArg(p, args[0], args[1], "/takepokemon <player> <slot>");
            if (!s) return;
            if (RM.battle.of(s.target)) { RM.msg(p, "&cThey're in a battle."); return; }
            RM.out.recall(s.target, true);
            RM.store.remove(s.target, s.mon.u);
            // Cobblemon's takepokemon gives it to the one who ran the command (a player), else it is gone
            if (p && p !== s.target) { s.mon.ot = s.mon.ot || s.target.uuid; RM.store.add(p, s.mon); }
            RM.msg(p, "&aTook " + RM.mon.name(s.mon) + " from " + s.target.name + ".");
        } });
    C.register("pokebox", { root: true, permission: "ragnamon.admin", description: "Move a party Pokemon into the PC: /pokebox <player> <slot> [box]",
        suggest(p, args) { return args.length <= 1 ? players() : ["1", "2", "3", "4", "5", "6"]; },
        run(p, args) {
            let s = slotArg(p, args[0], args[1], "/pokebox <player> <slot> [box]");
            if (!s) return;
            if (RM.battle.of(s.target)) { RM.msg(p, "&cThey're in a battle."); return; }
            if (s.party.length <= 1) { RM.msg(p, "&cThat's their last Pokemon."); return; }
            let want = parseInt(args[2], 10) - 1, n = RM.store.boxCount();
            let order = []; for (let i = 0; i < n; i++) order.push(i);
            if (want >= 0 && want < n) order = [want];
            for (let k = 0; k < order.length; k++) {
                let box = RM.store.box(s.target, order[k]), free = box.indexOf(null);
                if (free < 0) continue;
                RM.out.recall(s.target, true);
                RM.store.remove(s.target, s.mon.u);
                box = RM.store.box(s.target, order[k]); box[free] = s.mon; RM.store.setBox(s.target, order[k], box);
                RM.store.dirty(s.target);
                RM.msg(p, "&aMoved " + RM.mon.name(s.mon) + " to " + RM.store.boxName(s.target, order[k]) + ".");
                return;
            }
            RM.msg(p, "&cNo room in that PC.");
        } });
    C.register("stopbattle", { root: true, permission: "ragnamon.admin", description: "End a player's battle: /stopbattle <player>",
        suggest() { return players(); },
        run(p, args) {
            let t = args[0] ? RPG.server.player(String(args[0])) : p, B = t ? RM.battle.of(t) : null;
            if (!B) { RM.msg(p, "&7They're not in a battle."); return; }
            RM.battle.end(B, -1, "stopped");
            RM.msg(p, "&aStopped the battle.");
        } });
    ["spectatebattle"].forEach((name) => C.register(name, { root: true, permission: "ragnamon.use", description: "Watch a player's battle: /" + name + " <player> (again to stop)",
        suggest() { return players(); },
        run(p, args) {
            if (!p) return;
            let t = args[0] ? RPG.server.player(String(args[0])) : null;
            if (!t) { if (RM.battle.unspectate(p)) RM.msg(p, "&7Stopped watching."); else RM.msg(p, "&7/spectatebattle <player>"); return; }
            let r = RM.battle.spectate(p, t);
            RM.msg(p, r === true ? "&aWatching " + t.name + "'s battle. &7(/spectatebattle again to stop)" : "&c" + r);
        } }));
    C.register("clearparty", { root: true, permission: "ragnamon.admin", description: "Empty a player's party: /clearparty <player>",
        suggest() { return players(); },
        run(p, args) {
            let t = args[0] ? RPG.server.player(String(args[0])) : p;
            if (!t || RM.battle.of(t)) { RM.msg(p, "&7/clearparty <player> (not during a battle)"); return; }
            RM.out.recall(t, true); RM.store.setParty(t, []); RM.msg(p, "&aCleared " + t.name + "'s party.");
        } });
    C.register("checkspawn", { root: true, permission: "ragnamon.admin", description: "What could spawn where you stand: /checkspawn [bucket]",
        suggest() { return ["common", "uncommon", "rare", "ultra-rare"]; },
        run(p, args) {
            if (!p) return;
            let r = RM.spawn.check(p, args[0] ? String(args[0]).toLowerCase() : null);
            if (!r.list.length) { RM.msg(p, "&7Nothing can spawn here (" + r.biome + ")."); return; }
            RM.msg(p, "&eSpawns here &7(" + r.biome + ", " + { g: "land", s: "water surface", w: "underwater", l: "lava" }[r.position] + "):");
            RM.msg(p, r.list.slice(0, 20).map((e) => "&f" + ((RM.species(e.s) || {}).n || e.s) + " &7" + (e.chance * 100).toFixed(e.chance < 0.01 ? 2 : 1) + "%").join("&8, "));
        } });
    C.register("querylearnset", { root: true, permission: "ragnamon.admin", description: "Whether a party Pokemon can learn a move: /querylearnset <player> <slot> <move>",
        suggest(p, args) { return args.length <= 1 ? players() : args.length === 2 ? ["1", "2", "3", "4", "5", "6"] : Object.keys(RM.MOVES); },
        run(p, args) {
            let s = slotArg(p, args[0], args[1], "/querylearnset <player> <slot> <move>");
            if (!s) return;
            let mv = String(args[2] || "").toLowerCase().replace(/[^a-z0-9]/g, ""), sp = RM.speciesOf(s.mon);
            if (!RM.move(mv)) { RM.msg(p, "&cUnknown move."); return; }
            let how = [];
            sp.lv.forEach((e) => { if (e[1] === mv) how.push("level " + e[0]); });
            if ((sp.tm || []).indexOf(mv) >= 0) how.push("TM");
            if ((sp.tut || []).indexOf(mv) >= 0) how.push("tutor");
            if ((sp.eggm || []).indexOf(mv) >= 0) how.push("egg");
            RM.msg(p, how.length ? "&a" + RM.mon.name(s.mon) + " can learn " + RM.move(mv).n + " &7(" + how.join(", ") + ")" : "&c" + RM.mon.name(s.mon) + " can't learn " + RM.move(mv).n + ".");
        } });
    C.register("clearpc", { root: true, permission: "ragnamon.admin", description: "Empty a player's PC: /clearpc <player>",
        suggest() { return players(); },
        run(p, args) {
            let t = args[0] ? RPG.server.player(String(args[0])) : p;
            if (!t) { RM.msg(p, "&7/clearpc <player>"); return; }
            for (let b = 0; b < RM.store.boxCount(); b++) RM.store.setBox(t, b, []);
            RM.store.dirty(t);
            RM.msg(p, "&aCleared " + t.name + "'s PC.");
        } });
    C.register("held_item", { root: true, permission: "ragnamon.admin", description: "Set a party Pokemon's held item: /held_item <player> <slot> <item|none>",
        suggest(p, args) { return args.length <= 1 ? players() : args.length === 2 ? ["1", "2", "3", "4", "5", "6"] : ["none"].concat(Object.keys(RM.ITEMS)); },
        run(p, args) {
            let s = slotArg(p, args[0], args[1], "/held_item <player> <slot> <item|none>");
            if (!s) return;
            let it = String(args[2] || "none").replace(/^(cobblemon|ragnamon):/, "");
            if (it === "none") delete s.mon.held; else s.mon.held = it;
            RM.store.setParty(s.target, s.party);
            RM.msg(p, "&a" + RM.mon.name(s.mon) + (s.mon.held ? " now holds " + it + "." : " holds nothing now."));
        } });
    C.register("pc", { root: true, permission: "ragnamon.admin", description: "Open your PC anywhere",
        run(p) { if (p) { p.setVar("rm.pcpasture", null); RM.ui.openPc(p, p.getVar("rm.pcbox", 0) || 0); } } });
    C.register("ragnamon", { root: true, permission: "ragnamon.use", description: "RagnaMon help",
        run(p) {
            RM.msg(p, "&fRagnaMon " + RM.VERSION + " &7- a port of Cobblemon (MPL-2.0) for the Ragnarok Modding Toolkit.");
            RM.msg(p, "&7Keys: &fR &7send out / battle / recall, &fUp/Down &7pick a party slot, &fM &7party. Commands: /pokestarter, /pokebattle, /poketrade, /pokedex");
        } });
})();
