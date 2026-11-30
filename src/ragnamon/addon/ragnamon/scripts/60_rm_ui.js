// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - the server side of the party, summary, PC and starter screens
// =====================================================================================

RM.ui = {};
(function () {
    const U = RM.ui;

    U.openParty = function (p) {
        let party = RM.store.party(p);
        RPG.net.send(p, "rm_open", { screen: "party", sel: RM.store.selected(p), out: RM.out.uidOf(p), battle: !!RM.battle.of(p),
            party: party.map((m) => RM.mon.view(m, true)) });
    };
    U.openSummary = function (p, uid) {
        let found = uid ? RM.store.find(p, uid) : null;
        if (!found) { U.openParty(p); return; }
        RPG.net.send(p, "rm_open", { screen: "summary", where: found.where, mon: RM.mon.view(found.mon, true),
            party: RM.store.party(p).map((m) => RM.mon.view(m, false)) });
    };
    U.openPc = function (p, box) {
        if (RM.battle.of(p)) { RM.msg(p, "&cYou can't use the PC during a battle."); return; }
        let n = RM.store.boxCount();
        box = RM.clamp(box | 0, 0, n - 1);
        p.setVar("rm.pcbox", box);
        RPG.net.send(p, "rm_open", { screen: "pc", box: box, boxes: n, name: RM.store.boxName(p, box),
            slots: RM.store.box(p, box).map((m) => m ? RM.mon.view(m, true) : null), party: RM.store.party(p).map((m) => RM.mon.view(m, true)) });
    };
    U.refresh = function (p, screen, extra) {
        if (screen === "pc") U.openPc(p, p.getVar("rm.pcbox", 0) || 0);
        else if (screen === "summary" && extra) U.openSummary(p, extra);
        else U.openParty(p);
    };

    function usingPc(p) {
        // the PC screen only works next to a PC block, or for admins
        return true;
    }

    RPG.net.on("rm_ui", (p, d) => {
        if (!d || !RM.has(p, "ragnamon.use")) return;
        let a = String(d.a || ""), inBattle = !!RM.battle.of(p);
        let screen = d.screen || "party";
        if (a === "select") { RM.store.select(p, d.i | 0); return; }
        if (a === "summary") { U.openSummary(p, String(d.u)); return; }
        if (a === "party") { U.openParty(p); return; }
        if (inBattle && a !== "learn") { RM.msg(p, "&cNot during a battle."); return; }
        if (a === "swap") {
            let party = RM.store.party(p), i = d.i | 0, j = d.j | 0;
            if (i < 0 || j < 0 || i >= party.length || j >= party.length || i === j) return;
            let t = party[i]; party[i] = party[j]; party[j] = t;
            RM.store.setParty(p, party);
            if (RM.store.selected(p) === i) RM.store.select(p, j); else if (RM.store.selected(p) === j) RM.store.select(p, i);
            U.refresh(p, screen);
            return;
        }
        if (a === "sendout") { let f = RM.store.find(p, String(d.u)); if (f && f.where === "party") { if (RM.out.uidOf(p) === f.mon.u) RM.out.recall(p, false); else RM.out.sendOut(p, f.mon.u, false); } U.refresh(p, screen); return; }
        if (a === "pc") { U.openPc(p, d.box | 0); return; }
        let found = d.u ? RM.store.find(p, String(d.u)) : null;
        if (a === "take") {
            if (!found) return;
            if (RM.items.take(p, found.mon)) { RM.store.save(p, found.mon); RM.msg(p, "&7Took the item from " + RM.mon.name(found.mon) + "."); }
            U.refresh(p, screen, found.mon.u);
            return;
        }
        if (a === "give") {
            if (!found) return;
            let held = p.getHeldItem(), id = RM.items.idOf(held);
            if (!id) { RM.msg(p, "&cHold a RagnaMon item in your hand to give it."); return; }
            if (p.getGameMode() !== "creative" && !p.takeItem("rm_" + id, 1)) return;
            let r = RM.items.give(p, found.mon, id);
            if (!r.ok) { p.giveItem("rm_" + id, 1); RM.msg(p, "&c" + (r.msg || "It can't hold that.")); return; }
            RM.store.save(p, found.mon);
            RM.msg(p, r.msg);
            U.refresh(p, screen, found.mon.u);
            return;
        }
        if (a === "learn") {
            if (!found || !found.mon.plearn) return;
            let move = String(d.move || "");
            if (found.mon.plearn.indexOf(move) < 0) return;
            if (d.slot === -1 || d.slot === undefined) {
                found.mon.plearn = found.mon.plearn.filter((x) => x !== move);
                if (!found.mon.plearn.length) delete found.mon.plearn;
                RM.msg(p, "&7" + RM.mon.name(found.mon) + " did not learn " + (RM.move(move) || {}).n + ".");
            } else {
                let old = found.mon.mv[d.slot | 0];
                RM.mon.replaceMove(found.mon, d.slot | 0, move);
                RM.msg(p, "&a" + RM.mon.name(found.mon) + (old ? " forgot " + (RM.move(old.id) || {}).n + " and" : "") + " learned " + (RM.move(move) || {}).n + "!");
            }
            RM.store.save(p, found.mon);
            U.openSummary(p, found.mon.u);
            return;
        }
        if (a === "nick") {
            if (!found) return;
            let name = String(d.name || "").replace(/&/g, "").substring(0, 16).trim();
            if (name && name !== (RM.species(found.mon.sp) || {}).n) found.mon.nick = name; else delete found.mon.nick;
            RM.store.save(p, found.mon);
            RM.out.refresh(p, found.mon);
            U.openSummary(p, found.mon.u);
            return;
        }
        if (a === "release") {
            if (!found) return;
            if (found.where === "party" && RM.store.party(p).length <= 1) { RM.msg(p, "&cYou can't release your last party Pokemon."); return; }
            if (RM.fire("release", p, found.mon) === false) return;
            if (RM.out.uidOf(p) === found.mon.u) RM.out.recall(p, true);
            if (found.mon.held) RM.items.take(p, found.mon);
            RM.store.remove(p, found.mon.u);
            RM.msg(p, "&7" + RM.mon.name(found.mon) + " was released. Bye-bye!");
            p.playSound("ragnamon:pc.release", 0.7, 1);
            U.refresh(p, screen);
            return;
        }
        if (a === "pcmove") {
            // drag between party slots and PC slots: {from: {where, box, idx}, to: {where, box, idx}}
            let f = d.from || {}, t = d.to || {};
            let party = RM.store.party(p);
            let get = (x) => x.where === "party" ? party[x.idx] || null : RM.store.box(p, x.box | 0)[x.idx | 0] || null;
            let a1 = get(f), a2 = get(t);
            if (!a1) return;
            if (f.where === "party" && t.where === "pc" && !a2 && party.length <= 1) { RM.msg(p, "&cYou need at least one Pokemon in your party."); return; }
            if (RM.out.uidOf(p) === a1.u || a2 && RM.out.uidOf(p) === a2.u) RM.out.recall(p, true);
            if (f.where === "party" && t.where === "party") { party[f.idx] = a2; party[t.idx] = a1; RM.store.setParty(p, party.filter(Boolean)); }
            else if (f.where === "pc" && t.where === "pc") {
                let bf = RM.store.box(p, f.box), bt = f.box === t.box ? bf : RM.store.box(p, t.box);
                bf[f.idx] = a2; bt[t.idx] = a1;
                RM.store.setBox(p, f.box, bf); if (f.box !== t.box) RM.store.setBox(p, t.box, bt);
            } else {
                let pcSide = f.where === "pc" ? f : t, partySide = f.where === "party" ? f : t;
                let box = RM.store.box(p, pcSide.box);
                let fromPc = pcSide === f ? a1 : a2, fromParty = partySide === f ? a1 : a2;
                box[pcSide.idx] = fromParty || null;
                if (fromPc) { if (partySide.idx < party.length) party[partySide.idx] = fromPc; else party.push(fromPc); }
                else party.splice(partySide.idx, 1);
                if (party.length > 6) return;
                RM.store.setBox(p, pcSide.box, box);
                RM.store.setParty(p, party.filter(Boolean));
            }
            p.playSound("ragnamon:pc.drop", 0.6, 1);
            U.openPc(p, p.getVar("rm.pcbox", 0) || 0);
            return;
        }
        if (a === "boxname") {
            let names = p.getVar("rm.pcnames", null) || {};
            let nm = String(d.name || "").replace(/&/g, "").substring(0, 20).trim();
            if (nm) names[d.box | 0] = nm; else delete names[d.box | 0];
            p.setVar("rm.pcnames", names);
            U.openPc(p, d.box | 0);
        }
    });
})();
