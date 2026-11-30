// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - commands
// =====================================================================================
//  /pokestarter                       pick a starter (if you haven't)
//  /pokebattle <player>|accept|deny   challenge a player
//  /poketrade <player> <slot 1-6>     offer a party Pokemon; the trade happens when both offered
//  /pokedex                           your Pokedex progress
//  /pokegive [player] <species> [level] [shiny]     (ragnamon.admin)
//  /pokespawn <species> [level] [shiny]             (ragnamon.admin)
//  /pokeheal [player]                               (ragnamon.admin)
//  /pc [player]                                     (ragnamon.admin: open a PC anywhere)
// =====================================================================================

(function () {
    const C = RPG.commands;
    const speciesNames = () => RM.speciesIds();
    const players = () => RPG.server.players().map((q) => q.name);

    C.register("pokestarter", { root: true, permission: "ragnamon.use", description: "Pick your starter Pokemon",
        run(p) { if (p) RM.starter.open(p); } });

    C.register("pokebattle", { root: true, permission: "ragnamon.use", description: "Challenge a player: /pokebattle <player>, accept, deny",
        suggest(p, args) { return args.length <= 1 ? ["accept", "deny"].concat(players()) : []; },
        run(p, args) {
            if (!p) return;
            let sub = String(args[0] || "");
            if (sub === "accept") RM.battle.accept(p);
            else if (sub === "deny") RM.battle.deny(p);
            else if (sub) RM.battle.challenge(p, RPG.server.player(sub));
            else RM.msg(p, "&7/pokebattle <player> | accept | deny");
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

    C.register("pokedex", { root: true, permission: "ragnamon.use", description: "Your Pokedex progress",
        run(p) {
            if (!p) return;
            let d = RM.store.dex(p), seen = 0, caught = 0;
            Object.keys(d).forEach((k) => { seen++; if (d[k] === 2) caught++; });
            RM.msg(p, "&fPokedex: &a" + caught + " caught&7, &e" + seen + " seen &7of " + RM.speciesIds().length + ".");
        } });

    function parseShiny(x) { return x === "shiny" || x === "true" || x === "s"; }
    C.register("pokegive", { root: true, permission: "ragnamon.admin", description: "Give a Pokemon: /pokegive [player] <species> [level] [shiny]",
        suggest(p, args) { return args.length <= 1 ? players().concat(speciesNames()) : args.length === 2 ? speciesNames() : ["5", "50", "100", "shiny"]; },
        run(p, args) {
            let target = p, i = 0;
            if (args[0] && RPG.server.player(args[0]) && !RM.findSpecies(args[0])) { target = RPG.server.player(args[0]); i = 1; }
            let sp = RM.findSpecies(args[i]);
            if (!target || !sp) { RM.msg(p, "&7/pokegive [player] <species> [level] [shiny]"); return; }
            let lv = parseInt(args[i + 1], 10) || 5, shiny = parseShiny(args[i + 1]) || parseShiny(args[i + 2]);
            let mon = RM.mon.create(sp, lv, { shiny: shiny });
            mon.ot = target.uuid; mon.otn = target.name; mon.met = { lv: mon.lv, dim: target.dimension, t: Date.now(), ball: "poke_ball" };
            let where = RM.store.add(target, mon);
            RM.store.catch(target, sp);
            RM.msg(p, where ? "&aGave " + target.name + " a Lv." + mon.lv + " " + RM.mon.name(mon) + (mon.sh ? " &e(shiny)" : "") + "." : "&cTheir party and PC are full.");
        } });
    C.register("pokespawn", { root: true, permission: "ragnamon.admin", description: "Spawn a wild Pokemon: /pokespawn <species> [level] [shiny]",
        suggest(p, args) { return args.length <= 1 ? speciesNames() : ["5", "50", "100", "shiny"]; },
        run(p, args) {
            if (!p) return;
            let sp = RM.findSpecies(args[0]);
            if (!sp) { RM.msg(p, "&cUnknown species."); return; }
            let lv = parseInt(args[1], 10) || 10, shiny = parseShiny(args[1]) || parseShiny(args[2]);
            let r = p.raycast(8, { blocks: true });
            let x = r && r.hit === "block" ? r.x : p.x, y = r && r.hit === "block" ? r.y + (r.face === "up" ? 0 : 0) : p.y, z = r && r.hit === "block" ? r.z : p.z;
            let mon = RM.mon.create(sp, lv, { shiny: shiny });
            let e = RM.world.spawn(p.dimension, x, y, z, mon, null);
            if (e) RM.spawn.TRACK[e.uuid] = { owner: null, dim: p.dimension };
            RM.msg(p, e ? "&aSpawned a Lv." + lv + " " + RM.mon.name(mon) + "." : "&cCouldn't spawn it there.");
        } });
    C.register("pokeheal", { root: true, permission: "ragnamon.admin", description: "Heal a party: /pokeheal [player]",
        suggest() { return players(); },
        run(p, args) {
            let t = args[0] ? RPG.server.player(args[0]) : p;
            if (!t) return;
            if (RM.battle.of(t)) { RM.msg(p, "&cThey're in a battle."); return; }
            let party = RM.store.party(t);
            party.forEach((m) => RM.mon.healFull(m));
            RM.store.setParty(t, party);
            RM.msg(t, "&aYour Pokemon were fully healed!");
            if (t !== p) RM.msg(p, "&aHealed " + t.name + "'s party.");
        } });
    C.register("pc", { root: true, permission: "ragnamon.admin", description: "Open your PC anywhere",
        run(p) { if (p) RM.ui.openPc(p, p.getVar("rm.pcbox", 0) || 0); } });
    C.register("ragnamon", { root: true, permission: "ragnamon.use", description: "RagnaMon help",
        run(p) {
            RM.msg(p, "&fRagnaMon " + RM.VERSION + " &7- a port of Cobblemon (MPL-2.0) for the Ragnarok Modding Toolkit.");
            RM.msg(p, "&7Keys: &fR &7send out / battle / recall, &fUp/Down &7pick a party slot, &fM &7party. Commands: /pokestarter, /pokebattle, /poketrade, /pokedex");
        } });
})();
