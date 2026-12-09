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
        let payload = { screen: "pc", box: box, boxes: n, name: RM.store.boxName(p, box),
            slots: RM.store.box(p, box).map((m) => m ? RM.mon.view(m, true) : null), party: RM.store.party(p).map((m) => RM.mon.view(m, true)) };
        if (RM.pasture) RM.pasture.decorate(p, payload);
        RPG.net.send(p, "rm_open", payload);
    };
    U.refresh = function (p, screen, extra) {
        if (screen === "pc") U.openPc(p, p.getVar("rm.pcbox", 0) || 0);
        else if (screen === "summary" && extra) U.openSummary(p, extra);
        else U.openParty(p);
    };

    // ---------------------------------------------------------------- Pokedex (Cobblemon's PokedexGUI)
    //  The list goes out in pieces ("id|Name|dex|type,type|knowledge" lines), the details of one entry on request.
    //  Knowledge follows Cobblemon: 0 unknown (number only), 1 seen (name, model, size), 2 caught (everything).
    // Cobblemon's regional Pokedexes (data/ragnamon/dexes.json, built by tools/gen_dexes.py): the screen switches between them
    let DEXES = null;
    try { DEXES = RPG.files.readFrom("ragnamon", "ragnamon/dexes.json"); } catch (e) { DEXES = null; }
    if (!DEXES) { try { DEXES = RPG.files.read("ragnamon/dexes.json"); } catch (e2) { DEXES = null; } }
    U.DEXES = (DEXES && DEXES.dexes) || [];
    U.openDex = function (p, focus) {
        let d = RM.store.dex(p), ids = RM.speciesIds().filter((id) => RM.SPECIES[id].dex > 0);
        ids.sort((a, b) => RM.SPECIES[a].dex - RM.SPECIES[b].dex);
        let rows = ids.map((id) => { let s = RM.SPECIES[id], k = d[id] | 0; return id + "|" + (k ? s.n : "") + "|" + s.dex + "|" + (k === 2 ? s.t.join(",") : "") + "|" + k; });
        let per = 300, parts = Math.max(1, Math.ceil(rows.length / per));
        for (let i = 0; i < parts; i++) {
            RPG.net.send(p, "rm_dex", { part: i, of: parts, rows: rows.slice(i * per, (i + 1) * per).join("\n"),
                focus: i === 0 ? (focus || null) : undefined, regions: i === 0 ? U.DEXES.map((x) => ({ id: x.id, n: x.n, ids: x.ids.join(",") })) : undefined });
        }
    };
    function words(x) { return String(x || "").replace(/^.*:/, "").replace(/_/g, " ").replace(/\b[a-z]/g, (c) => c.toUpperCase()); }
    /** How an evolution happens, in a few words ("Level 16", "Fire Stone", "Trade holding Metal Coat, night"). */
    U.evoText = function (e) {
        let parts = [];
        if (e.k === "item") parts.push(words(e.item));
        else if (e.k === "trade") parts.push("Trade");
        let req = e.req || [];
        let lv = req.find((r) => r.k === "level");
        if (lv) parts.unshift("Level " + (lv.min || 1));
        else if (e.k === "level") parts.push("Level up");
        req.forEach((r) => {
            if (r.k === "friendship") parts.push("high friendship");
            else if (r.k === "statCompare") parts.push(words(r.high) + " higher than " + words(r.low));
            else if (r.k === "statEqual") parts.push(words(r.a) + " equal to " + words(r.b));
            else if (r.k === "time") parts.push(String(r.range || ""));
            else if (r.k === "held") parts.push("holding " + words(r.item));
            else if (r.k === "move") parts.push("knows " + ((RM.move(r.move) || {}).n || words(r.move)));
            else if (r.k === "moveType") parts.push("knows a " + words(r.type) + " move");
            else if (r.k === "biome") parts.push("in a certain place");
            else if (r.k === "weather") parts.push(r.thunder ? "thunderstorm" : r.rain ? "rain" : "clear weather");
            else if (r.k === "moon") parts.push(words(String(r.phase || "").toLowerCase()));
            else if (r.k === "props" && /gender=(\w+)/.test(r.target || "")) parts.push(/gender=(\w+)/.exec(r.target)[1]);
            else if (r.k === "party") parts.push("with " + words((RM.species(r.target) || {}).n || r.target) + " in the party");
        });
        if (!parts.length) parts.push("Level up");
        if (parts[0] === "Level up" && parts.length > 1) return "Level up with " + parts.slice(1).join(", ");
        return parts.join(", ");
    };
    U.dexInfo = function (p, id, fm) {
        let base = RM.species(id);
        if (!base || !(base.dex > 0)) return;
        let k = RM.store.dex(p)[id] | 0;
        if (fm && (!base.fo || !base.fo[fm] || base.fo[fm].bo)) fm = null;
        let sp = RM.speciesOf(id, fm || null) || base;
        let o = { id: id, fm: fm || null, k: k, dex: base.dex, n: k ? base.n : "???", forms: [] };
        if (k) {
            o.fn = sp.fn || null;
            o.forms = RM.formsOf(id).map((f) => ({ id: f.id, n: f.n }));
            o.model = RM.modelOf({ sp: id, fm: fm || null });
            if (k === 2) { let sm = RM.modelOf({ sp: id, fm: fm || null, sh: true }); if (sm && o.model && sm.geo && o.model.geo && sm.geo.texture !== o.model.geo.texture) o.shinyModel = sm; }
            o.ht = sp.ht; o.wt = sp.wt;
        }
        if (k === 2) {
            o.t = sp.t;
            o.desc = sp.desc || "";
            o.ab = (sp.ab || []).map((a) => { let h = a.indexOf("h:") === 0, aid = h ? a.slice(2) : a;
                return { n: RM.abilityName(aid), d: (RM.ABILITIES[aid] || {}).d || "", h: h }; });
            o.bs = sp.bs;
            o.evo = (sp.evo || []).map((e) => { let to = RM.species(e.to); return to ? to.n + (e.fm && to.fo && to.fo[e.fm] ? " (" + to.fo[e.fm].n + ")" : "") + ": " + U.evoText(e) : null; }).filter((x, i, a) => x && a.indexOf(x) === i);
            let pre = RM.preOf(id);
            if (pre) o.pre = RM.SPECIES[pre].n;
            o.lv = (sp.lv || []).map((e) => [e[0], (RM.move(e[1]) || { n: e[1] }).n]);
            o.drops = ((sp.drops || base.drops || {}).e || []).map((e) => ({ i: e.i, q: e.q || null, p: e.p || null }));
        }
        RPG.net.send(p, "rm_dexinfo", o);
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
        if (a === "dex") { U.openDex(p); return; }
        if (a === "dexmodels") {
            let d0 = RM.store.dex(p), out = {};
            [].concat(d.ids || []).slice(0, 30).forEach((id) => { id = String(id); if ((d0[id] | 0) > 0 && RM.species(id)) out[id] = RM.modelOf({ sp: id }); });
            RPG.net.send(p, "rm_dexmodels", { models: out });
            return;
        }
        if (a === "dexinfo") { U.dexInfo(p, String(d.id || ""), d.fm ? String(d.fm) : null); return; }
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
            if (RM.pasture) RM.pasture.left(p, found.mon);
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
                if (fromPc && fromPc.pas && RM.pasture) RM.pasture.left(p, fromPc);   // into the party: back from the pasture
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
        if (a === "pasture" || a === "unpasture" || a === "eggs") {
            let at = p.getVar("rm.pcpasture", null);
            if (!at || !RM.pasture) return;
            if (a === "pasture") { let why = RM.pasture.tether(p, at, String(d.u || "")); if (why) RM.msg(p, "&c" + why); }
            else if (a === "unpasture") {
                let f = RM.store.find(p, String(d.u || ""));
                let be = RM.pasture.be(at.d, at.x, at.y, at.z), t = be && (be.data.list || []).find((x) => x.u === String(d.u || ""));
                // your own Pokemon, or anyone's for an admin
                if (t && (t.o === p.uuid || RM.has(p, "ragnamon.admin"))) RM.pasture.unpasture(at, t.u);
                else if (f && f.mon.pas) { RM.pasture.left(p, f.mon); RM.store.save(p, f.mon); }
            } else RM.pasture.collect(p, at);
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
