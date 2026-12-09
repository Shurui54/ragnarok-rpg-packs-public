// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - evolution (Cobblemon's level-up, item and trade evolutions)
// =====================================================================================
//  Like Cobblemon, a Pokemon that can evolve after levelling up waits for its trainer: its party
//  slot shows an "Evolve" button. Item evolutions happen when the item is used on it; trade
//  evolutions when it's traded (/poketrade). An Everstone stops level evolutions.
// =====================================================================================

RM.evo = {};
(function () {
    const E = RM.evo;

    function propsOk(mon, target) {
        let t = String(target || "").toLowerCase();
        if (!t) return true;
        let ok = true;
        t.split(/\s+/).forEach((part) => {
            let kv = part.split("=");
            let k = kv.length > 1 ? kv[0] : part, v = kv.length > 1 ? kv[1] : "true";
            if (k === "female" || k === "gender" && v === "female") ok = ok && mon.g === "F";
            else if (k === "male" || k === "gender" && v === "male") ok = ok && mon.g === "M";
        });
        return ok;
    }

    /** Whether one requirement holds. ctx: {player, item, trade}. Unknown kinds (distance walked, battles won...) count as met. */
    function reqOk(r, mon, ctx) {
        let p = ctx.player;
        switch (r.k) {
            case "level": return mon.lv >= (r.min || 1) && (!r.max || mon.lv <= r.max);
            case "friendship": return (mon.fr || 0) >= (r.min || 160);
            case "time": {
                if (!p) return false;
                let t = RPG.world.timeOfDay(p.dimension);
                let ranges = { day: [[23460, 23999], [0, 12541]], night: [[12542, 23459]], dusk: [[11834, 13701]], dawn: [[22300, 23999], [0, 166]], morning: [[23000, 23999], [0, 4999]], noon: [[5000, 6999]], afternoon: [[7000, 12999]], evening: [[13000, 16999]], midnight: [[17000, 18999]], any: [[0, 23999]] }[r.range];
                if (!ranges) ranges = String(r.range).split(",").map((x) => x.split("-").map((n) => parseInt(n, 10)));
                return ranges.some((x) => t >= x[0] && t <= x[1]);
            }
            case "held": return mon.held === String(r.item).replace(/^mc:/, "minecraft:");
            case "move": return RM.mon.knows(mon, r.move);
            case "moveType": return mon.mv.some((m) => (RM.move(m.id) || {}).t === r.type);
            case "props": return propsOk(mon, r.target);
            case "biome": return !!p && RPG.world.biomeIs(p.dimension, Math.floor(p.x), Math.floor(p.y), Math.floor(p.z), r.biomes);
            case "weather": { if (!p) return false; let w = RPG.world.weather(p.dimension) || {}; return (!r.rain || w.raining) && (!r.thunder || w.thundering); }
            case "party": { if (!p) return false; let has = RM.store.party(p).some((m) => m.u !== mon.u && (m.sp === String(r.target).split(" ")[0] || (RM.species(m.sp) || { t: [] }).t.indexOf(String(r.target).replace("type=", "")) >= 0)); return r.contains ? has : !has; }
            case "statCompare": { let s = RM.mon.calcStats(mon), i = { attack: 1, defence: 2, defense: 2, special_attack: 3, special_defence: 4, speed: 5, hp: 0 }; return s[i[r.high]] > s[i[r.low]]; }
            case "statEqual": { let s = RM.mon.calcStats(mon), i = { attack: 1, defence: 2, defense: 2, special_attack: 3, special_defence: 4, speed: 5, hp: 0 }; return s[i[r.a]] === s[i[r.b]]; }
            case "moon": return !!p && RPG.world.moonPhase(p.dimension) === r.phase;
            case "not": {
                let inner = r.req || {};
                if (inner.variant === "held_item") return mon.held !== String(inner.itemCondition || "").replace(/^cobblemon:/, "");
                if (inner.variant === "properties") return !propsOk(mon, inner.target);
                if (inner.variant === "time_range") return !reqOk({ k: "time", range: inner.range }, mon, ctx);
                if (inner.variant === "biome") return !reqOk({ k: "biome", biomes: [].concat(inner.biomeCondition || []).map((b) => String(b).replace("#cobblemon:", "#ragnamon:")) }, mon, ctx);
                return true;
            }
            default: return true;
        }
    }
    function allOk(evo, mon, ctx) { return (evo.req || []).every((r) => reqOk(r, mon, ctx)); }

    E.levelReady = function (mon) {
        let sp = RM.speciesOf(mon);
        if (!sp || mon.held === "everstone") return false;
        return sp.evo.some((e) => e.k === "level" && (e.req || []).some((r) => r.k === "level") && allOk(e, mon, { player: null }));
    };
    /** The evolutions open to a Pokemon now (its form's list), the most specific first (Raichu's Alolan form in its biome). */
    E.candidates = function (p, mon, kind, item) {
        let sp = RM.speciesOf(mon);
        if (!sp) return [];
        return (sp.evo || []).filter((e) => e.k === kind && (!item || e.item === item) && allOk(e, mon, { player: p }))
            .sort((a, b) => (b.req || []).length - (a.req || []).length);
    };
    /** The species and form an evolution leads to: its own form, else the Pokemon's form when the result has it too. */
    E.resultForm = function (mon, evo) {
        if (evo.fm) return evo.fm;
        let to = RM.species(evo.to);
        return mon.fm && to && to.fo && to.fo[mon.fm] && !to.fo[mon.fm].bo ? mon.fm : null;
    };
    E.byItem = function (p, mon, item) { return E.candidates(p, mon, "item", item)[0] || null; };

    /** After levels were gained (battle, candy): a level evolution that is now possible waits for the trainer. */
    E.afterLevel = function (p, mon, res) {
        if (!p || mon.held === "everstone" || mon.pevo) return;
        let c = E.candidates(p, mon, "level");
        if (!c.length) return;
        mon.pevo = c[0].to;
        if (c[0].fm) mon.pevofm = c[0].fm; else delete mon.pevofm;
        RM.msg(p, "&e" + RM.mon.name(mon) + " is ready to evolve! &7Open your party (&fM&7) to evolve it.");
        p.playSound("ragnamon:evolution.notification", 0.8, 1);
        RM.store.dirty(p);
    };

    /** Evolves a Pokemon (saved by the caller unless it's in the party, which this saves). */
    const EVOLVING = {};
    E.evolve = function (p, mon, evo) {
        let from = RM.speciesOf(mon), newFm = E.resultForm(mon, evo), to = RM.speciesOf(evo.to, newFm);
        if (!to || EVOLVING[mon.u]) return false;
        if (RM.fire("evolve", p, mon, evo.to) === false) return false;
        let e = RM.out ? RM.out.entityOf(p) : null;
        if (e && RM.out.uidOf(p) === mon.u && RM.afx && RM.afx.ready) {
            // Cobblemon's evolution on a sent-out Pokemon (Evolution.forceEvolve): it holds still; after 1 s the generic
            // "evolution" animation plays (12 s: the spin, its particles and the evolution sound); the species changes at
            // 11.2 s and the new one cries at 12 s
            EVOLVING[mon.u] = true;
            try { e.setAI(false); } catch (ex) {}
            RPG.schedule(20, () => { if (e.isAlive()) RM.afx.genericAnim(e, "evolution.evolution", from.m, 128); });
            RPG.schedule(224, () => {
                let f = RM.store.find(p, mon.u);
                if (!f || !RM.online(p.uuid)) { delete EVOLVING[mon.u]; if (e.isAlive()) try { e.setAI(true); } catch (ex) {} return; }
                commit(p, f.mon, evo, true);
            });
            RPG.schedule(240, () => {
                delete EVOLVING[mon.u];
                let f = RM.store.find(p, mon.u), e2 = RM.out ? RM.out.entityOf(p) : null;
                if (f && e2 && RM.out.uidOf(p) === mon.u && RM.world && RM.world.cry) RM.world.cry(e2, f.mon);
                if (f) finished(p, f.mon);
            });
            return true;
        }
        return commit(p, mon, evo, false);
    };
    function finished(p, mon) {
        if (mon.plearn && mon.plearn.length) RM.msg(p, "&e" + RM.mon.name(mon) + " wants to learn a new move. &7Open its summary to choose.");
    }
    /** The evolution itself (species, form, ability, HP, moves, Shedinja), with its message. */
    function commit(p, mon, evo, cinematic) {
        let from = RM.speciesOf(mon), newFm = E.resultForm(mon, evo), to = RM.speciesOf(evo.to, newFm);
        if (!to) return false;
        let oldName = RM.mon.name(mon), oldMax = RM.mon.maxHp(mon);
        let abIdx = from.ab.filter((a) => a.indexOf(":") < 0).indexOf(mon.ab), wasHidden = from.ab.indexOf("h:" + mon.ab) >= 0;
        mon.sp = evo.to;
        if (newFm) mon.fm = newFm; else delete mon.fm;
        let normal = to.ab.filter((a) => a.indexOf(":") < 0), hid = to.ab.filter((a) => a.indexOf("h:") === 0).map((a) => a.slice(2));
        mon.ab = wasHidden && hid.length ? hid[0] : normal[Math.max(0, Math.min(normal.length - 1, abIdx))] || mon.ab;
        if (mon.hp > 0) mon.hp = Math.max(1, mon.hp + RM.mon.maxHp(mon) - oldMax);
        delete mon.pevo; delete mon.pevofm;
        if (evo.consume && mon.held) delete mon.held;
        if (from.n === mon.nick) delete mon.nick;
        (evo.learn || []).forEach((m) => RM.mon.offerMove(mon, m, null));
        RM.speciesOf(mon).lv.forEach((e) => { if (e[0] === 0) RM.mon.offerMove(mon, e[1], null); });
        RM.store.save(p, mon);
        RM.store.catch(p, mon.sp);
        // Nincada leaves a Shedinja behind in a free slot when there's a Poke Ball in the bag
        if (from && mon.sp === "ninjask" && RM.species("shedinja") && RM.store.party(p).length < 6 && p.countItem("rm_poke_ball") > 0) {
            p.takeItem("rm_poke_ball", 1);
            let sh = RM.mon.create("shedinja", mon.lv, { nature: mon.nat, shiny: mon.sh, ivs: mon.iv.slice() });
            sh.ot = mon.ot; sh.otn = mon.otn; sh.ball = "poke_ball";
            RM.store.add(p, sh); RM.store.catch(p, "shedinja");
        }
        RM.msg(p, "&aCongratulations! Your " + oldName + " evolved into " + to.n + "!");
        // without the animation (the Pokemon is not out), Cobblemon plays the evolution UI sound to the owner
        if (!cinematic) p.playSound("ragnamon:" + (RM.afx && RM.afx.ready ? "evolution.ui" : "evolution.full"), 0.9, 1);
        p.toast({ title: "&a" + oldName + " evolved!", text: "into " + to.n, ticks: 80, style: "challenge" });
        let e = RM.out ? RM.out.entityOf(p) : null;
        if (e && RM.out.uidOf(p) === mon.u) {
            if (!cinematic) RPG.world.particle(e.dimension, "minecraft:end_rod", e.x, e.y + e.height / 2, e.z, 40, Math.max(0.5, e.width), 0.08);
            RM.out.refresh(p, mon);
        }
        if (!cinematic) finished(p, mon);
        RM.store.dirty(p);
        return true;
    }

    RPG.net.on("rm_evolve", (p, d) => {
        if (!d || !d.u || RM.battle.of(p)) return;
        let found = RM.store.find(p, String(d.u));
        if (!found || found.where !== "party") return;
        let mon = found.mon;
        if (d.cancel) { delete mon.pevo; delete mon.pevofm; RM.store.save(p, mon); RM.store.dirty(p); return; }
        if (!mon.pevo) return;
        let evo = (RM.speciesOf(mon).evo || []).find((e) => e.to === mon.pevo && (e.fm || null) === (mon.pevofm || null));
        if (!evo) { delete mon.pevo; delete mon.pevofm; RM.store.save(p, mon); return; }
        E.evolve(p, mon, evo);
    });

    /** Trade evolutions: run on a Pokemon that just changed hands. */
    E.afterTrade = function (p, mon, otherMon) {
        let sp = RM.speciesOf(mon);
        if (!sp || mon.held === "everstone") return;
        let evo = (sp.evo || []).find((e) => e.k === "trade" && (!e.req || e.req.every((r) => r.k !== "party" || otherMon && (otherMon.sp === String(r.target).split(" ")[0])) && allOk({ req: (e.req || []).filter((r) => r.k !== "party") }, mon, { player: p })));
        if (evo) E.evolve(p, mon, evo);
    };
})();
