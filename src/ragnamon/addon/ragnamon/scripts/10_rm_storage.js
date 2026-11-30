// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - party, PC and Pokedex storage (saved in each player's data)
// =====================================================================================
//  rm.party       up to 6 Pokemon (an array, no gaps)
//  rm.pc.<n>      PC box n (0-based): an array of 30 slots, null where empty
//  rm.pcnames     box names
//  rm.dex         { species: 1 seen | 2 caught }
//  rm.sel         the party slot the send-out key throws
//  rm.starter     true once a starter was picked
// =====================================================================================

RM.store = {};
(function () {
    const T = RM.store, BOX = 30;
    T.BOX_SIZE = BOX;

    T.party = function (p) { let a = p.getVar("rm.party", null); return Array.isArray(a) ? a.filter((x) => x && x.sp) : []; };
    T.setParty = function (p, list) { p.setVar("rm.party", list.filter((x) => x && x.sp).slice(0, 6)); T.dirty(p); };
    T.boxCount = function () { return RM.cfg("defaultBoxCount", 40); };
    T.box = function (p, n) {
        let a = p.getVar("rm.pc." + n, null);
        if (!Array.isArray(a)) a = [];
        while (a.length < BOX) a.push(null);
        return a.slice(0, BOX).map((x) => x && x.sp ? x : null);
    };
    T.setBox = function (p, n, list) { p.setVar("rm.pc." + n, list.every((x) => !x) ? null : list); };
    T.boxName = function (p, n) { let names = p.getVar("rm.pcnames", null) || {}; return names[n] || "Box " + (n + 1); };

    /** Adds a caught / given Pokemon: to the party if there's room, else the first free PC slot. Returns where it went. */
    T.add = function (p, mon) {
        let party = T.party(p);
        if (party.length < 6) { party.push(mon); T.setParty(p, party); return { where: "party", idx: party.length - 1 }; }
        for (let b = 0; b < T.boxCount(); b++) {
            let box = T.box(p, b);
            for (let i = 0; i < BOX; i++) if (!box[i]) { box[i] = mon; T.setBox(p, b, box); return { where: "pc", box: b, idx: i }; }
        }
        return null;
    };

    /** Finds a Pokemon by unique id: {where: "party" | "pc", box, idx, mon} or null. */
    T.find = function (p, uid) {
        let party = T.party(p);
        for (let i = 0; i < party.length; i++) if (party[i].u === uid) return { where: "party", idx: i, mon: party[i] };
        for (let b = 0; b < T.boxCount(); b++) {
            let box = T.box(p, b);
            for (let i = 0; i < BOX; i++) if (box[i] && box[i].u === uid) return { where: "pc", box: b, idx: i, mon: box[i] };
        }
        return null;
    };
    /** Saves a changed Pokemon back where it lives (matched by unique id). */
    T.save = function (p, mon) {
        let party = T.party(p);
        for (let i = 0; i < party.length; i++) if (party[i].u === mon.u) { party[i] = mon; T.setParty(p, party); return true; }
        for (let b = 0; b < T.boxCount(); b++) {
            let box = T.box(p, b);
            for (let i = 0; i < BOX; i++) if (box[i] && box[i].u === mon.u) { box[i] = mon; T.setBox(p, b, box); return true; }
        }
        return false;
    };
    T.remove = function (p, uid) {
        let party = T.party(p);
        let i = party.findIndex((m) => m.u === uid);
        if (i >= 0) { let m = party.splice(i, 1)[0]; T.setParty(p, party); return m; }
        for (let b = 0; b < T.boxCount(); b++) {
            let box = T.box(p, b);
            for (let j = 0; j < BOX; j++) if (box[j] && box[j].u === uid) { let m = box[j]; box[j] = null; T.setBox(p, b, box); return m; }
        }
        return null;
    };
    T.updateParty = function (p, fn) { let party = T.party(p); fn(party); T.setParty(p, party); return party; };

    // ---- Pokedex ----
    T.dex = function (p) { return p.getVar("rm.dex", null) || {}; };
    T.see = function (p, sp) { let d = T.dex(p); if (!d[sp]) { d[sp] = 1; p.setVar("rm.dex", d); } };
    T.catch = function (p, sp) {
        let d = T.dex(p);
        if (d[sp] !== 2) { d[sp] = 2; p.setVar("rm.dex", d); }
        // every pre-evolution counts as seen
        let pre = (RM.species(sp) || {}).pre;
        while (pre) { if (!d[pre]) { d[pre] = 1; p.setVar("rm.dex", d); } pre = (RM.species(pre) || {}).pre; }
    };
    T.caughtCount = function (p) { let d = T.dex(p), n = 0; Object.keys(d).forEach((k) => { if (d[k] === 2) n++; }); return n; };
    T.owns = function (p, sp) { return T.dex(p)[sp] === 2; };

    // ---- the party HUD on the client follows these ----
    T.dirty = function (p) { RM._dirty = RM._dirty || {}; RM._dirty[p.uuid] = true; };
    T.selected = function (p) { let n = T.party(p).length; let s = p.getVar("rm.sel", 0) || 0; return n ? RM.clamp(s, 0, n - 1) : 0; };
    T.select = function (p, s) { p.setVar("rm.sel", s); T.dirty(p); };
    T.firstAble = function (p) { let party = T.party(p); for (let i = 0; i < party.length; i++) if (party[i].hp > 0) return party[i]; return null; };
    T.pushHud = function (p) {
        let party = T.party(p);
        RPG.net.send(p, "rm_party", { sel: T.selected(p), out: RM.out ? RM.out.uidOf(p) : null, battle: !!(RM.battle && RM.battle.of(p)),
            party: party.map((m) => RM.mon.view(m, false)) });
    };
})();

RPG.on("serverTick", () => {
    if (!RM._dirty) return;
    let d = RM._dirty; RM._dirty = null;
    Object.keys(d).forEach((u) => { let p = RM.online(u); if (p) RM.store.pushHud(p); });
}, { interval: 2 });
