// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - Pokemon (one owned or wild Pokemon as plain saved data)
// =====================================================================================
//  A Pokemon is a plain object, saved as JSON in the owner's player data (party / PC) or on a
//  wild entity:
//    u     unique id            sp   species id        lv   level          xp  experience
//    nat   nature               g    "M" | "F" | "N"   sh   shiny          ab  ability
//    iv/ev [hp, atk, def, spa, spd, spe]               hp   current HP     st  status
//    slp   sleep turns left     mv   [{id, pp, ups}]   fr   friendship     ball  Poke Ball id
//    ot/otn original trainer uuid / name               nick nickname       held  held item id
//    met   {lv, dim, t}         ft   when it fainted (ms) pevo  evolution waiting for the owner
//    plearn moves waiting to be learnt (the owner picks which to forget)  scale  size (0.95-1.05)
//    fm    form id (Showdown's: "alola", "galar"...), left out for the base form
// =====================================================================================

RM.mon = {};
(function () {
    const S = RM.mon;

    S.calcStats = function (p) {
        let sp = RM.speciesOf(p);
        if (!sp) return [1, 1, 1, 1, 1, 1];
        let nat = RM.NATURES[p.mint || p.nat] || [1, 1], out = [];
        for (let i = 0; i < 6; i++) {
            let base = Math.floor((2 * sp.bs[i] + (p.iv[i] || 0) + Math.floor((p.ev[i] || 0) / 4)) * p.lv / 100);
            if (i === 0) out.push(sp.bs[0] === 1 ? 1 : base + p.lv + 10);   // Shedinja: always 1
            else {
                let m = nat[0] === nat[1] ? 1 : nat[0] === i ? 1.1 : nat[1] === i ? 0.9 : 1;
                out.push(Math.floor((base + 5) * m));
            }
        }
        return out;
    };
    S.maxHp = function (p) { return S.calcStats(p)[0]; };
    S.name = function (p) { return p.nick || ((RM.species(p.sp) || {}).n) || p.sp; };
    S.types = function (p) { return ((RM.speciesOf(p) || {}).t) || ["normal"]; };
    /** The form's display name ("Alola"), or "" for the base form. */
    S.formName = function (p) { let sp = RM.speciesOf(p); return (sp && sp.fn) || ""; };
    S.fainted = function (p) { return !p || p.hp <= 0; };

    /** The last four level-up moves at or below the level (the main series' wild moveset). */
    S.levelMoves = function (spId, lv, fm) {
        let sp = RM.speciesOf(spId, fm), out = [];
        if (!sp) return [{ id: "tackle", pp: 35, ups: 0 }];
        sp.lv.forEach((e) => { if (e[0] <= lv && out.indexOf(e[1]) < 0) out.push(e[1]); });
        out = out.slice(-4);
        if (!out.length) out = ["tackle"];
        return out.map((id) => ({ id: id, pp: (RM.move(id) || { pp: 10 }).pp, ups: 0 }));
    };
    S.maxPp = function (m) { let mv = RM.move(m.id); let base = mv ? mv.pp : 10; return base + Math.floor(base * (m.ups || 0) / 5); };

    S.pickAbility = function (spId, hidden, fm) {
        let sp = RM.speciesOf(spId, fm);
        if (!sp || !sp.ab.length) return "";
        let normal = sp.ab.filter((a) => a.indexOf("h:") !== 0 && a.indexOf(":") < 0);
        let hid = sp.ab.filter((a) => a.indexOf("h:") === 0).map((a) => a.substring(2));
        if (hidden && hid.length) return RM.pick(hid);
        return normal.length ? RM.pick(normal) : hid.length ? hid[0] : "";
    };
    S.pickGender = function (spId, fm) {
        let sp = RM.speciesOf(spId, fm);
        if (!sp || sp.mr < 0) return "N";
        return Math.random() < sp.mr ? "M" : "F";
    };

    /**
     * A new Pokemon. opts: shiny (true/false or left out to roll the shiny rate), nature, gender, ivs (array),
     * perfectIvs (count of 31s, like legendaries' 3), hidden (hidden ability), ball, moves (ids), form (a form id, name
     * or aspect: "alola", "alolan"; battle-only forms are refused).
     */
    S.create = function (spId, lv, opts) {
        opts = opts || {};
        if (!RM.species(spId)) return null;
        let fm = opts.form ? RM.findForm(spId, opts.form) : null;
        if (fm && RM.species(spId).fo[fm].bo) fm = null;
        let sp = RM.speciesOf(spId, fm);
        lv = RM.clamp(Math.floor(lv || 1), 1, RM.cfg("maxPokemonLevel", 100));
        let iv = opts.ivs ? opts.ivs.slice(0, 6) : [0, 0, 0, 0, 0, 0].map(() => RM.randInt(0, 31));
        if (opts.perfectIvs) {
            let idx = [0, 1, 2, 3, 4, 5].sort(() => Math.random() - 0.5).slice(0, opts.perfectIvs);
            idx.forEach((i) => { iv[i] = 31; });
        }
        let p = {
            u: RM.uid(), sp: spId, lv: lv, xp: RM.expForLevel(sp.g, lv),
            nat: opts.nature && RM.NATURES[opts.nature] ? opts.nature : RM.pick(RM.NATURE_LIST),
            g: opts.gender || S.pickGender(spId, fm),
            sh: opts.shiny === undefined || opts.shiny === null ? Math.random() * RM.cfg("shinyRate", 8192) < 1 : !!opts.shiny,
            iv: iv, ev: [0, 0, 0, 0, 0, 0], hp: 1, st: null,
            mv: opts.moves ? opts.moves.filter((m) => RM.move(m)).slice(0, 4).map((id) => ({ id: id, pp: RM.move(id).pp, ups: 0 })) : S.levelMoves(spId, lv, fm),
            ab: opts.ability || S.pickAbility(spId, opts.hidden, fm), fr: sp.fr, ball: opts.ball || "poke_ball",
            scale: Math.round((0.95 + Math.random() * 0.1) * 1000) / 1000
        };
        if (fm) p.fm = fm;
        p.hp = S.maxHp(p);
        RM.fire("create", p, opts);
        return p;
    };

    S.healFull = function (p) {
        p.hp = S.maxHp(p); p.st = null; p.slp = 0; delete p.ft;
        p.mv.forEach((m) => { m.pp = S.maxPp(m); });
    };

    S.friendship = function (p, delta) {
        if (delta > 0 && p.ball === "luxury_ball") delta *= 2;
        p.fr = RM.clamp(Math.round((p.fr || 0) + delta), 0, RM.cfg("maxPokemonFriendship", 255));
    };

    /** Adds EVs (510 total, 252 per stat). */
    S.addEvs = function (p, ev) {
        let total = p.ev.reduce((a, b) => a + b, 0);
        for (let i = 0; i < 6; i++) {
            let add = Math.min(ev[i] || 0, 252 - p.ev[i], 510 - total);
            if (add > 0) { p.ev[i] += add; total += add; }
        }
    };

    /**
     * Gives experience. Returns {levels, learned: [move ids added], pending: [move ids that need a slot]}.
     * Raises HP by what max HP grew, learns new level-up moves into free slots and queues the rest (plearn),
     * friendship +5/+3/+2 per level like the main series, then queues a level evolution (pevo).
     */
    S.gainXp = function (p, amount, owner) {
        let sp = RM.species(p.sp), res = { levels: 0, learned: [], pending: [] };
        if (!sp || amount <= 0) return res;
        let maxLv = RM.cfg("maxPokemonLevel", 100);
        if (p.lv >= maxLv) return res;
        p.xp += Math.floor(amount);
        while (p.lv < maxLv && p.xp >= RM.expForLevel(sp.g, p.lv + 1)) {
            let before = S.maxHp(p);
            p.lv++;
            res.levels++;
            if (p.hp > 0) p.hp += S.maxHp(p) - before;
            S.friendship(p, p.fr < 100 ? 5 : p.fr < 200 ? 3 : 2);
            S.learnLevelMoves(p, p.lv, res);
            RM.fire("levelUp", p, owner || null);
        }
        if (p.lv >= maxLv) p.xp = Math.min(p.xp, RM.expForLevel(sp.g, maxLv));
        return res;
    };
    S.setLevel = function (p, lv) {
        let sp = RM.species(p.sp);
        lv = RM.clamp(Math.floor(lv), 1, RM.cfg("maxPokemonLevel", 100));
        let ratio = p.hp / Math.max(1, S.maxHp(p));
        p.lv = lv; p.xp = RM.expForLevel(sp.g, lv);
        p.hp = Math.max(p.hp > 0 ? 1 : 0, Math.round(S.maxHp(p) * ratio));
    };
    S.knows = function (p, id) { return p.mv.some((m) => m.id === id); };
    S.learnLevelMoves = function (p, lv, res) {
        let sp = RM.speciesOf(p);
        sp.lv.forEach((e) => {
            if (e[0] !== lv || S.knows(p, e[1])) return;
            S.offerMove(p, e[1], res);
        });
    };
    /** A move to learn: added when there's a free slot, else queued for the owner to choose. */
    S.offerMove = function (p, id, res) {
        if (!RM.move(id) || S.knows(p, id)) return;
        if (RM.fire("learnMove", p, id) === false) return;
        if (p.mv.length < 4) { p.mv.push({ id: id, pp: RM.move(id).pp, ups: 0 }); if (res) res.learned.push(id); }
        else {
            p.plearn = p.plearn || [];
            if (p.plearn.indexOf(id) < 0) p.plearn.push(id);
            if (res) res.pending.push(id);
        }
    };
    S.replaceMove = function (p, slot, id) {
        if (slot < 0 || slot > 3 || !RM.move(id)) return false;
        let m = { id: id, pp: RM.move(id).pp, ups: 0 };
        if (slot >= p.mv.length) p.mv.push(m); else p.mv[slot] = m;
        if (p.plearn) { p.plearn = p.plearn.filter((x) => x !== id); if (!p.plearn.length) delete p.plearn; }
        return true;
    };

    /** Everything the client screens show about a Pokemon. */
    S.view = function (p, full) {
        let sp = RM.speciesOf(p) || { n: p.sp, t: ["normal"], m: {}, dex: 0, g: "medium_fast" };
        let st = S.calcStats(p);
        let o = { u: p.u, sp: p.sp, n: S.name(p), sn: sp.n, dex: sp.dex, lv: p.lv, g: p.g, sh: !!p.sh, hp: Math.max(0, p.hp), mhp: st[0],
            st: p.st || null, t: sp.t, fm: p.fm || null, fn: sp.fn || null, ball: p.ball, model: RM.modelOf(p), held: p.held || null, pevo: p.pevo || null, plearn: p.plearn || null, pas: !!p.pas };
        if (full) {
            o.stats = st; o.iv = p.iv; o.ev = p.ev; o.nat = p.nat; o.ab = p.ab; o.fr = p.fr; o.xp = p.xp;
            o.xpLv = RM.expForLevel(sp.g, p.lv); o.xpNext = p.lv >= RM.cfg("maxPokemonLevel", 100) ? p.xp : RM.expForLevel(sp.g, p.lv + 1);
            o.otn = p.otn || ""; o.met = p.met || null; o.scale = p.scale || 1;
            o.mv = p.mv.map((m) => { let mv = RM.move(m.id) || {}; return { id: m.id, n: mv.n || m.id, t: mv.t || "normal", c: mv.c || "X", bp: mv.bp || 0, acc: mv.acc, pp: m.pp, mpp: S.maxPp(m) }; });
        } else {
            o.mv = p.mv.map((m) => { let mv = RM.move(m.id) || {}; return { id: m.id, n: mv.n || m.id, t: mv.t || "normal", c: mv.c || "X", pp: m.pp, mpp: S.maxPp(m) }; });
        }
        return o;
    };
})();

/** The GeckoLib model of a Pokemon for client portraits (ctx.npc) and the mob definitions. */
RM.modelOf = function (p) {
    let sp = RM.speciesOf(p);
    if (!sp) return null;
    let m = sp.m, shiny = typeof p === "object" && p.sh && m.shiny;
    let tex = shiny ? m.shiny : m.tex;
    if (shiny ? m.shinyLayers : m.layers) tex = tex.replace(/\.png$/, "_rm.png");
    let geo = { model: "ragnamon:geo/pokemon/" + m.geo, texture: "ragnamon:textures/pokemon/" + tex };
    if (m.anim) geo.animation = "ragnamon:animations/pokemon/" + m.anim;
    if (m.idle) geo.idle = m.idle;
    return { geo: geo, scale: sp.sc, portrait: m.portrait || null, hb: sp.hb, bb: m.bb || null };
};
