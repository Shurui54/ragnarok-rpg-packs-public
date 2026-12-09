// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - Cobblemon's property strings (PokemonProperties)
// =====================================================================================
//  "pikachu level=25 shiny alolan gender=female nature=modest" and the rest: species (first
//  word or species=), level / lvl, shiny (bare or =true / =false), gender (or a bare male /
//  female), nature, ability, form (form=, or a bare aspect like alolan), friendship,
//  held_item, nickname, moves=a,b,c, ivs / evs (31,31,...) or one stat at a time
//  (hp_iv=31, attack_ev=252, special_defence_iv=...), pokeball / ball, and the old
//  "<species> [level] [shiny]" order (a bare number is the level). Used by the admin
//  commands, /pokeedit and the NPC party data.
// =====================================================================================

RM.props = {};
(function () {
    const P = RM.props;
    const STAT_KEYS = { hp: 0, attack: 1, atk: 1, defence: 2, defense: 2, def: 2, special_attack: 3, spatk: 3, spa: 3,
        special_defence: 4, special_defense: 4, spdef: 4, spd: 4, speed: 5, spe: 5 };

    /** Words (an array, or one string) to {sp, lv, opts: {shiny, gender, nature, ability, moves, ivs, form, ball}, fr, held, nick, evs, iv, ev}. */
    P.parse = function (words) {
        if (typeof words === "string") words = words.trim().split(/\s+/);
        let o = { opts: {} }, rest = [];
        (words || []).forEach((w) => {
            w = String(w);
            if (!w) return;
            let eq = w.indexOf("="), k = eq > 0 ? w.slice(0, eq).toLowerCase() : null, v = eq > 0 ? w.slice(eq + 1) : null;
            if (!k) {
                let lw = w.toLowerCase().replace(/^(cobblemon|ragnamon):/, "");
                if (!o.sp && RM.findSpecies(lw)) o.sp = RM.findSpecies(lw);
                else if (/^\d+$/.test(lw) && o.sp && !o.lv) o.lv = parseInt(lw, 10);
                else if (lw === "shiny" || lw === "s") o.opts.shiny = true;
                else if (lw === "male" || lw === "female") o.opts.gender = lw === "male" ? "M" : "F";
                else rest.push(lw);
                return;
            }
            let m = /^(\w+?)_(iv|ev)$/.exec(k);
            if (m && STAT_KEYS[m[1]] !== undefined) {
                let arr = m[2] === "iv" ? (o.iv = o.iv || {}) : (o.ev = o.ev || {});
                arr[STAT_KEYS[m[1]]] = RM.clamp(parseInt(v, 10) || 0, 0, m[2] === "iv" ? 31 : 252);
                return;
            }
            if (k === "species") o.sp = RM.findSpecies(v.replace(/^(cobblemon|ragnamon):/, ""));
            else if (k === "level" || k === "lvl" || k === "l") o.lv = parseInt(v, 10);
            else if (k === "shiny") o.opts.shiny = /^(true|yes|1)$/i.test(v);
            else if (k === "gender") o.opts.gender = /^m/i.test(v) ? "M" : /^f/i.test(v) ? "F" : "N";
            else if (k === "nature") o.opts.nature = v.toLowerCase().replace(/^(cobblemon|ragnamon):/, "");
            else if (k === "ability") o.opts.ability = v.toLowerCase().replace(/^(cobblemon|ragnamon):/, "").replace(/[^a-z0-9]/g, "");
            else if (k === "form" || k === "aspect") o.form = v;
            else if (k === "friendship") o.fr = parseInt(v, 10);
            else if (k === "held_item" || k === "helditem") o.held = v.replace(/^(cobblemon|ragnamon|minecraft):/, "");
            else if (k === "nickname") o.nick = v.replace(/_/g, " ");
            else if (k === "moves") o.opts.moves = v.toLowerCase().split(",").map((x) => x.replace(/[^a-z0-9]/g, ""));
            else if (k === "pokeball" || k === "ball") o.opts.ball = v.replace(/^(cobblemon|ragnamon):/, "");
            else if (k === "ivs" || k === "evs") { let a = v.split(",").map((x) => RM.clamp(parseInt(x, 10) || 0, 0, k === "ivs" ? 31 : 252)); while (a.length < 6) a.push(a[a.length - 1] || 0); if (k === "ivs") o.opts.ivs = a; else o.evs = a; }
            else rest.push(w);
        });
        // bare words left over: a form's aspect ("alolan") or name ("alola")
        if (o.sp) rest.forEach((w) => { if (!o.form && RM.findForm(o.sp, w)) o.form = w; });
        if (o.form) o.opts.form = o.form;
        if (o.iv) { let a = o.opts.ivs ? o.opts.ivs.slice() : null; if (!a) { a = [0, 0, 0, 0, 0, 0].map(() => RM.randInt(0, 31)); } Object.keys(o.iv).forEach((i) => { a[i] = o.iv[i]; }); o.opts.ivs = a; }
        if (o.ev) { let a = o.evs ? o.evs.slice() : [0, 0, 0, 0, 0, 0]; Object.keys(o.ev).forEach((i) => { a[i] = o.ev[i]; }); o.evs = a; }
        return o;
    };

    /** A new Pokemon from parsed properties (defLv when no level is given), or null. */
    P.make = function (pr, defLv) {
        if (typeof pr === "string" || Array.isArray(pr)) pr = P.parse(pr);
        if (!pr || !pr.sp) return null;
        let mon = RM.mon.create(pr.sp, pr.lv || defLv, pr.opts);
        if (!mon) return null;
        if (pr.fr !== undefined && !isNaN(pr.fr)) mon.fr = RM.clamp(pr.fr, 0, RM.cfg("maxPokemonFriendship", 255));
        if (pr.held) mon.held = pr.held;
        if (pr.nick) mon.nick = pr.nick;
        if (pr.evs) { mon.ev = pr.evs; mon.hp = RM.mon.maxHp(mon); }
        return mon;
    };

    /**
     * Cobblemon's /pokeedit: applies parsed properties to an existing Pokemon (species and form change it in place,
     * level sets the experience, the rest replace that field). Returns the list of what changed.
     */
    P.apply = function (mon, pr) {
        if (typeof pr === "string" || Array.isArray(pr)) pr = P.parse(pr);
        let changed = [], o = pr.opts || {};
        if (pr.sp && pr.sp !== mon.sp) { mon.sp = pr.sp; delete mon.fm; changed.push("species"); }
        if (pr.form !== undefined) {
            let fm = RM.findForm(mon.sp, pr.form);
            if (fm && !RM.species(mon.sp).fo[fm].bo) { mon.fm = fm; changed.push("form"); }
            else if (/^(normal|base|none)$/i.test(pr.form)) { delete mon.fm; changed.push("form"); }
        }
        if (pr.lv) {
            let lv = RM.clamp(pr.lv, 1, RM.cfg("maxPokemonLevel", 100));
            mon.lv = lv; mon.xp = RM.expForLevel(RM.speciesOf(mon).g, lv); changed.push("level");
        }
        if (o.shiny !== undefined) { mon.sh = !!o.shiny; changed.push("shiny"); }
        if (o.gender) { mon.g = o.gender; changed.push("gender"); }
        if (o.nature && RM.NATURES[o.nature]) { mon.nat = o.nature; delete mon.mint; changed.push("nature"); }
        if (o.ability) { mon.ab = o.ability; changed.push("ability"); }
        if (o.moves) { let mv = o.moves.filter((m) => RM.move(m)).slice(0, 4); if (mv.length) { mon.mv = mv.map((id) => ({ id: id, pp: RM.move(id).pp, ups: 0 })); changed.push("moves"); } }
        if (o.ivs) { mon.iv = o.ivs.slice(0, 6); changed.push("IVs"); }
        if (pr.evs) { mon.ev = pr.evs.slice(0, 6); changed.push("EVs"); }
        if (o.ball) { mon.ball = o.ball; changed.push("ball"); }
        if (pr.fr !== undefined && !isNaN(pr.fr)) { mon.fr = RM.clamp(pr.fr, 0, RM.cfg("maxPokemonFriendship", 255)); changed.push("friendship"); }
        if (pr.held !== undefined) { if (pr.held === "none" || pr.held === "air") delete mon.held; else mon.held = pr.held; changed.push("held item"); }
        if (pr.nick !== undefined) { if (pr.nick === "none") delete mon.nick; else mon.nick = pr.nick; changed.push("nickname"); }
        let max = RM.mon.maxHp(mon);
        if (changed.length) mon.hp = mon.hp > 0 ? Math.min(max, Math.max(1, Math.round(mon.hp))) : 0;
        if (changed.indexOf("level") >= 0 || changed.indexOf("species") >= 0) mon.hp = mon.hp > 0 ? max : 0;
        return changed;
    };
})();
