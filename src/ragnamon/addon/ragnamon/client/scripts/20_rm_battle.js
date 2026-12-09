// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon (client) - the battle screen (Cobblemon's BattleOverlay / BattleGUI layout)
// =====================================================================================
//  Info tiles top left (yours) and top right (the opponent's); in doubles and triples they are
//  Cobblemon's condensed tiles, stacked. The action menu sits bottom left (Fight, Bag, Switch,
//  Run / Forfeit) and asks for each of your active Pokemon in turn; moves are a 2 x 2 grid with
//  the gimmick buttons, then a target pick when the move needs one. The battle log is bottom
//  right. The world stays visible behind it. Escape hides it; R brings it back.
// =====================================================================================
(function () {
    const K = RMC;
    const TILE_W = 140, TILE_H = 40, C_TILE_W = 128, C_TILE_H = 28, INSET_X = 12, INSET_Y = 10;
    var S = { st: null, queue: [], log: [], disp: [{}, {}], menu: "main", hidden: false, bagPick: null, bagMon: null, gimmick: null,
        pickMove: null, lastKey: null };
    K.battle = S;

    function now() { return RPG.nowMs(); }
    function send(d) { RPG.net.send("rm_battle", d); }
    function mySide() { return S.st ? S.st.side : 0; }
    /** The active slot the menu asks about: the first one that still needs a choice. */
    function curSlot(st) {
        if (!st || !st.slots) return -1;
        for (let i = 0; i < st.slots.length; i++) if (st.slots[i].need && !st.slots[i].done) return i;
        return -1;
    }

    function applyState(st) {
        // a new battle starts with an empty log
        if (st && st.id && !st.closed && st.id !== S.lastId) { S.lastId = st.id; S.log = []; }
        S.st = st;
        if (!st) return;
        if (st.closed) { S.st = null; S.queue = []; S.pendingState = null; S.disp = [{}, {}]; if (RPG.screen.getOpen() === "rm_battle") RPG.screen.close(); return; }
        if (!S.queue.length) syncDisp();
        let key = st.need + ":" + st.turn + ":" + curSlot(st);
        if (key !== S.lastKey) { S.lastKey = key; S.menu = st.need === "switch" ? "switch" : "main"; S.bagPick = null; S.bagMon = null; S.pickMove = null; S.gimmick = null; }
        if (st.need) S.hidden = false;
        if (!S.hidden && RPG.screen.getOpen() !== "rm_battle") openScreen();
    }
    function syncDisp() {
        let st = S.st, me = mySide(), foe = 1 - me;
        if (!st || !st.me) return;
        [[me, st.me.actives], [foe, st.foe.actives]].forEach((pair) => {
            let d = S.disp[pair[0]];
            (pair[1] || []).forEach((a, slot) => {
                if (!a) { delete d[slot]; return; }
                let old = d[slot];
                d[slot] = { hp: a.hp, mhp: a.mhp, a: a, shown: old && old.a && old.a.u === a.u ? old.shown : undefined };
            });
        });
    }
    function dispOf(s, u, slot) {
        let d = S.disp[s];
        if (slot !== undefined && slot >= 0 && d[slot] && d[slot].a && d[slot].a.u === u) return d[slot];
        let k = Object.keys(d).find((x) => d[x] && d[x].a && d[x].a.u === u);
        return k === undefined ? null : d[k];
    }

    /** True while the battle screen waits for this player's choice (no animation playing); for tests and other addons. */
    K.battleDebug = () => ({ open: RPG.screen.getOpen(), st: !!S.st, id: S.st ? S.st.id : null, need: S.st ? S.st.need : null, slot: S.st ? curSlot(S.st) : -1, queue: S.queue.length, pending: !!S.pendingState });
    K.battleReady = () => !!(S.st && S.st.need && !S.queue.length && !S.pendingState && curSlot(S.st) >= 0);
    // a battle that closed never touches the screen again (a late message must not overwrite the next battle)
    const ended = {};
    function stale(id, closed) { if (!id) return false; if (ended[id]) return true; if (closed) ended[id] = true; return false; }
    RPG.net.on("rm_battle", (st) => {
        if (st && stale(st.id, st.closed)) return;
        if (S.queue.length && st && !st.closed) S.pendingState = st; else applyState(st);
    });
    RPG.net.on("rm_battle_ev", (d) => {
        if (!d || stale(d.id, false)) return;
        if (S.pendingState && S.pendingState.id !== d.id) S.pendingState = null;
        let t0 = now();
        if (d.id && d.id !== S.lastId) { S.lastId = d.id; S.log = []; }
        (d.events || []).forEach((ev) => { ev.at = t0 + (ev.t || 0) * 50; S.queue.push(ev); });
        if (!S.st) { applyState(d.state); }
        else S.pendingState = d.state;
        if (!S.hidden && RPG.screen.getOpen() !== "rm_battle") openScreen();
    });

    function playQueue() {
        let t = now();
        while (S.queue.length && S.queue[0].at <= t) {
            let ev = S.queue.shift();
            if (ev.k === "log") { S.log.push(ev.text); if (S.log.length > 80) S.log.shift(); }
            else if (ev.k === "switch") { S.disp[ev.s][ev.slot] = { hp: ev.mon.hp, mhp: ev.mon.mhp, a: ev.mon, shown: ev.mon.hp / Math.max(1, ev.mon.mhp) }; }
            else {
                let d = ev.u ? dispOf(ev.s, ev.u, ev.slot) : null;
                if (!d) continue;
                if (ev.k === "hp") { d.hp = ev.hp; d.mhp = ev.mhp; }
                else if (ev.k === "status") d.a.st = ev.st;
                else if (ev.k === "faint") d.hp = 0;
                else if (ev.k === "tera") { d.a.t = [ev.type]; d.a.tera = ev.type; }
                else if (ev.k === "level") d.a.lv = ev.lv;
                else if (ev.k === "xp") { d.a.xp = ev.xp; d.a.lv = ev.lv; d.a.xpLv = ev.xpLv; d.a.xpNext = ev.xpNext; }
            }
        }
        if (!S.queue.length && S.pendingState) { let st = S.pendingState; S.pendingState = null; applyState(st); syncDisp(); }
    }

    function openScreen() {
        RPG.screen.open({ id: "rm_battle", background: "none", pause: false, closeOnEsc: true, elements: [],
            onRender: render, onMouse: (x, y, b, a) => { if (a === "down") K.click(x, y); return true; },
            onKey: (key, action) => { if (action === "down" && key === "key.keyboard.backspace") { back(); return false; } },
            onClose: () => { S.hidden = true; } });
    }
    function back() {
        let st = S.st;
        if (!st || !st.need) return;
        if (S.menu === "target") { S.menu = "fight"; S.pickMove = null; return; }
        if (S.menu === "bag" && (S.bagPick || S.bagMon)) { if (S.bagMon) S.bagMon = null; else S.bagPick = null; return; }
        if (S.menu !== "main" && !(S.menu === "switch" && st.need === "switch")) { S.menu = "main"; return; }
        if (st.slots.some((x) => x.done)) send({ a: "undo" });
    }

    // ---------------------------------------------------------------- tiles
    function tilePos(ctx, left, rank, count, compact) {
        let x = INSET_X + (count - rank - 1) * 4;
        let y = INSET_Y + rank * (compact ? 30 : 40);
        if (!left) x = ctx.width - x - (compact ? C_TILE_W : TILE_W);
        return { x: x, y: y };
    }
    function infoTile(ctx, x, y, d, reversed, ally, compact, owned, selected) {
        if (!d || !d.a) return;
        let a = d.a;
        let tw = compact ? C_TILE_W : TILE_W, th = compact ? C_TILE_H : TILE_H;
        let pd = compact ? 19 : 28, pox = compact ? 4 : 5, poy = compact ? 7 : 8, iox = compact ? 6 : 7;
        let px = x + (reversed ? tw - pd - pox : pox);
        ctx.image(K.TEX + "battle/" + (compact ? "battle_info_underlay_condensed" : "battle_info_underlay") + ".png", px, y + poy, pd, pd, 0, 0, pd, pd, pd, pd);
        K.portrait(ctx, "bt" + (ally ? "a" : "f") + a.u, a.model, px, y + poy, pd, pd, reversed ? 160 : 200);
        let base = compact ? (reversed ? "battle_info_base_flipped_condensed" : "battle_info_base_condensed") : (reversed ? "battle_info_base_flipped" : "battle_info_base");
        ctx.image(K.TEX + "battle/" + base + ".png", x, y, tw, th, 0, compact && selected ? C_TILE_H : 0, tw, th, tw, compact ? C_TILE_H * 2 : TILE_H);
        if (selected && Math.floor(now() / 500) % 2 === 0) ctx.fill(x, y, tw, th, "#FFFFFF", 0.08);
        let ix = x + (reversed ? iox : pd + pox + iox);
        let ty = y + (compact ? 5 : 7);
        if (owned) ctx.image(K.TEX + "battle/battle_owned_indicator.png", ix, ty + 1, 5, 5, 0, 0, 10, 10, 10, 10);
        let nx = ix + (owned ? 7 : 0);
        ctx.textAt(K.fit(ctx, a.n, 60 - (owned ? 7 : 0)), nx, ty, 1, a.sh ? "#FFE066" : "#FFFFFF", 1, "left", true);
        if (a.g === "M") ctx.textAt("♂", ix + 63, ty, 1, "#32CBFF", 1, "left", true);
        else if (a.g === "F") ctx.textAt("♀", ix + 63, ty, 1, "#FC5454", 1, "left", true);
        ctx.textAt("Lv.", ix + 69, ty, 1, "#FFFFFF", 1, "left", true);
        ctx.textAt(String(a.lv), ix + 82, ty, 1, "#FFFFFF", 1, "left", true);
        // animated HP bar
        let target = Math.max(0, d.hp) / Math.max(1, d.mhp);
        if (d.shown === undefined) d.shown = target;
        d.shown += (target - d.shown) * 0.12;
        if (Math.abs(target - d.shown) < 0.002) d.shown = target;
        let full = 97, bw = d.shown * full;
        let off = compact ? (reversed ? 1 : 3) : 2;
        let bx = reversed ? ix - off + (full - bw) : ix - off;
        let by = y + (compact ? 16 : 22);
        ctx.fill(bx, by, bw, 4, K.hpColor(d.shown), 1);
        let txt = ally ? Math.max(0, Math.round(d.shown * d.mhp)) + "/" + d.mhp : Math.ceil(d.shown * 100) + "%";
        K.small(ctx, txt, ix + (reversed ? 44.5 : 39.5), by, "#FFFFFF", "center");
        if (a.st) {
            let sw = compact ? 40 : 37;
            ctx.image(K.TEX + "battle/battle_status_" + a.st + ".png", x + (reversed ? 65 : (compact ? 23 : 38)), y + (compact ? 22 : 28), sw, compact ? 6 : 7,
                reversed ? 0 : 74 - sw, compact ? 1 : 0, sw, compact ? 6 : 7, 74, 7);
            let lx = x + (compact ? (reversed ? 87 : 30) : (reversed ? 86 : 41));
            ctx.textAt(K.STATUS[a.st] || a.st.toUpperCase(), lx, y + (compact ? 23 : 27), compact ? 0.5 : 0.75, "#FFFFFF", 1, "left", true);
        }
        if (!compact) (a.t || []).forEach((t, i) => K.typeIcon(ctx, t, ix + 2 + i * 12, y + 28, 10));
        if (a.tera) K.small(ctx, "Tera " + K.typeName(a.tera), ix + (reversed ? 2 : 40), y + (compact ? 23 : 34), K.TYPE_COLOR[a.tera] || "#FFFFFF");
        if (ally && !compact && a.xpNext && a.xpNext > a.xpLv) {
            let r = Math.max(0, Math.min(1, (a.xp - a.xpLv) / (a.xpNext - a.xpLv)));
            ctx.fill(ix - 2, y + 27, 97 * r, 1, "#FF3AC8F7", 1);
        }
    }

    function optionTile(ctx, name, x, y, fn, enabled) {
        let hov = enabled !== false && K.over(ctx.mouseX, ctx.mouseY, x, y, 90, 26);
        ctx.image(K.TEX + "battle/battle_menu_" + name + ".png", x, y, 90, 26, 0, hov ? 26 : 0, 90, 26, 90, 52);
        if (enabled === false) ctx.fill(x, y, 90, 26, "#000000", 0.45);
        let label = { fight: "Fight", bag: "Bag", switch: "Switch", run: "Run", forfeit: "Forfeit" }[name];
        ctx.textAt(label, x + 45 + 10, y + 9, 1.1, "#FFFFFF", 1, "center", true);
        if (enabled !== false) K.hit(x, y, 90, 26, fn);
    }
    function backButton(ctx) {
        let bx = 9, by = ctx.height - 22, hov = K.over(ctx.mouseX, ctx.mouseY, bx, by, 29, 17);
        ctx.image(K.TEX + "battle/battle_back.png", bx, by, 29, 17, 0, hov ? 34 : 0, 58, 34, 58, 68);
        K.hit(bx, by, 29, 17, back);
    }

    function render(ctx) {
        playQueue();
        K.hits = [];
        let st = S.st;
        if (!st || !st.me) return;
        let me = mySide(), foe = 1 - me, n = st.n || 1, compact = n > 1;
        let cs = curSlot(st), busy = S.queue.length > 0 || !!S.pendingState;
        for (let i = 0; i < n; i++) {
            let p = tilePos(ctx, true, i, n, compact);
            infoTile(ctx, p.x, p.y, S.disp[me][i], false, true, compact, false, compact && !busy && i === cs);
        }
        for (let i = 0; i < n; i++) {
            let rank = n - i - 1, p = tilePos(ctx, false, rank, n, compact);
            infoTile(ctx, p.x, p.y, S.disp[foe][i], true, false, compact, st.foe.owned && st.foe.owned[i], false);
        }
        if (st.foe && st.foe.kind !== "wild") {
            K.small(ctx, st.foe.name + "  " + st.foe.left + "/" + st.foe.count, ctx.width - INSET_X - 9, INSET_Y - 5, "#FFFFFF", "right");
        }
        if (st.weather) ctx.textAt({ rain: "Rain", sun: "Harsh sunlight", sand: "Sandstorm", snow: "Snow" }[st.weather] || "", ctx.width / 2, INSET_Y + 2, 0.75, "#FFFFFF", 0.9, "center", true);
        drawLog(ctx);
        let baseX = 12, baseY = ctx.height - 85;
        if (st.over) { ctx.textAt("The battle is over.", baseX, baseY + 30, 1, "#FFFFFF", 1, "left", true); return; }
        if (st.spectator) { K.small(ctx, "Spectating  (/spectatebattle to stop)", baseX, baseY + 30, "#FFFFFF"); return; }
        if (busy || !st.need || cs < 0) {
            let dots = [".", "..", "..."][Math.floor(now() / 400) % 3];
            ctx.textAt(busy ? "" : "Waiting for the other trainer" + dots, baseX, baseY + 30, 1, "#FFFFFF", 0.9, "left", true);
            return;
        }
        let sl = st.slots[cs], act = st.me.actives[cs];
        if (st.need === "switch") { drawSwitch(ctx, st, cs, baseX, ctx.height - 132); return; }
        if (S.menu === "main") {
            let benchOk = st.me.team.some((m) => m.hp > 0 && !st.me.actives.some((x) => x && x.u === m.u));
            optionTile(ctx, "fight", baseX, baseY, () => { if (sl.struggle) send({ a: "move", slot: cs, i: 1 }); else S.menu = "fight"; });
            optionTile(ctx, "bag", baseX + 93, baseY, () => { S.menu = "bag"; }, st.kind !== "pvp" && (st.bag || []).length > 0);
            optionTile(ctx, "switch", baseX, baseY + 29, () => { S.menu = "switch"; }, !sl.trapped && benchOk);
            if (st.kind === "wild") optionTile(ctx, "run", baseX + 93, baseY + 29, () => send({ a: "run" }));
            else optionTile(ctx, "forfeit", baseX + 93, baseY + 29, () => { S.menu = "forfeit"; });
            K.small(ctx, "What will " + (act ? act.n : "you") + " do?", baseX, baseY - 8, "#FFFFFF");
            if (st.slots.some((x) => x.done)) backButton(ctx);
            return;
        }
        if (S.menu === "fight") drawMoves(ctx, st, sl, cs, 20, ctx.height - 84);
        else if (S.menu === "target") drawTargets(ctx, st, sl, cs);
        else if (S.menu === "switch") drawSwitch(ctx, st, cs, baseX, ctx.height - 132);
        else if (S.menu === "bag") drawBag(ctx, st, cs, baseX, ctx.height - 140);
        else if (S.menu === "forfeit") {
            ctx.textAt("Forfeit the battle?", baseX, baseY, 1, "#FFFFFF", 1, "left", true);
            K.button(ctx, "Forfeit", baseX, baseY + 14, 80, 20, () => send({ a: "forfeit" }));
            K.button(ctx, "Keep battling", baseX + 86, baseY + 14, 90, 20, () => { S.menu = "main"; });
        }
        backButton(ctx);
    }

    /** A move as the chosen gimmick turns it: a Z-Move or Max Move takes its name (and the server picks its target). */
    function gimmickMove(sl, m, i) {
        if (S.gimmick === "zmove" && sl.canZ) { let z = sl.canZ[i]; return z ? { i: m.i, n: z.n, t: m.t, c: m.c, pp: m.pp, mpp: m.mpp, ok: m.ok, tg: m.tg, z: true } : { i: m.i, n: m.n, t: m.t, c: m.c, pp: m.pp, mpp: m.mpp, ok: false, tg: m.tg }; }
        if (S.gimmick === "max" && sl.canMax && sl.canMax[i]) return { i: m.i, n: sl.canMax[i].n, t: m.c === "X" ? "normal" : m.t, c: m.c, pp: m.pp, mpp: m.mpp, ok: m.ok, tg: m.c === "X" ? null : m.tg, max: true };
        return m;
    }
    function chooseMove(st, sl, cs, m) {
        if (m.tg && m.tg.length > 1) { S.pickMove = m; S.menu = "target"; return; }
        send({ a: "move", slot: cs, i: m.i, target: m.tg && m.tg.length ? m.tg[0].loc : undefined, gimmick: S.gimmick || undefined });
        S.menu = "main"; S.gimmick = null;
    }

    function drawMoves(ctx, st, sl, cs, x, y) {
        (sl.moves || []).forEach((m0, i) => {
            let m = gimmickMove(sl, m0, i);
            let mx = i % 2 === 0 ? x : x + 13 + 92, my = i > 1 ? y + 24 + 5 : y;
            let t = S.gimmick === "terastal" && sl.canTera && m.c !== "X" && m.id === "terablast" ? sl.canTera : m.t;
            let col = K.TYPE_COLOR[t] || "#FFFFFF";
            let hov = m.ok && K.over(ctx.mouseX, ctx.mouseY, mx, my, 92, 24);
            ctx.quad(K.TEX + "battle/battle_move.png", mx, my, 92, 24, 0, hov ? 0.5 : 0, 1, hov ? 1 : 0.5, col, m.ok ? 1 : 0.5);
            ctx.image(K.TEX + "battle/battle_move_overlay.png", mx, my, 92, 24, 0, 0, 92, 24, 92, 24);
            K.typeIcon(ctx, t, mx - 9, my + 2, 18);
            K.categoryIcon(ctx, m.c, mx + 48, my + 14.5);
            ctx.textAt(K.fit(ctx, m.n, 70), mx + 17, my + 3, 1, "#FFFFFF", m.ok ? 1 : 0.5, "left", true);
            let ppCol = m.pp === 0 ? "#FF5555" : m.pp <= Math.floor(m.mpp / 2) ? "#FFAA00" : "#FFFFFF";
            ctx.textAt(m.pp + "/" + m.mpp, mx + 75, my + 14, 0.75, ppCol, 1, "center", true);
            if (m.eff !== null && m.eff !== undefined && hov) {
                let e = m.eff === 0 ? "No effect" : m.eff >= 2 ? "Super effective" : m.eff < 1 ? "Not very effective" : "Effective";
                K.small(ctx, e + (m.bp ? "  Power " + m.bp : "") + (m.acc ? "  Acc " + m.acc : ""), mx, my - 6, "#FFFFFF");
            }
            if (m.ok) K.hit(mx, my, 92, 24, () => chooseMove(st, sl, cs, m));
        });
        // gimmick buttons next to the back button (Cobblemon's BattleGimmickButton: 36 x 34 at half scale)
        let gx = 9 + 29 * 0.65 + 4, gy = ctx.height - 22;
        [["mega", sl.canMega], ["terastal", sl.canTera], ["zmove", sl.canZ && sl.canZ.some(Boolean)], ["max", sl.canMax]].filter((g) => g[1]).forEach((g, i) => {
            let bx = gx + 26 * i, on = S.gimmick === g[0], hov = K.over(ctx.mouseX, ctx.mouseY, bx, gy, 18, 17);
            ctx.image(K.TEX + "battle/battle_gimmick_" + g[0] + ".png", bx, gy, 18, 17, 0, on || hov ? 34 : 0, 36, 34, 36, 68);
            K.hit(bx, gy, 18, 17, () => { S.gimmick = on ? null : g[0]; RPG.uiSound("minecraft:block.anvil.land", 0.3, 1.6); });
        });
    }

    /** Cobblemon's BattleTargetSelection: foes in the top row, your side below. */
    function drawTargets(ctx, st, sl, cs) {
        let m = S.pickMove;
        if (!m) { S.menu = "fight"; return; }
        let n = st.n, w = 93, h = 33;
        let top = ctx.height - 148 - 30;
        K.small(ctx, "Use " + m.n + " on which Pokemon?", 12, top - 8, "#FFFFFF");
        let me = mySide(), foe = 1 - me;
        let row = (sideIdx, y, list, rev) => {
            for (let i = 0; i < n; i++) {
                let slot = rev ? n - 1 - i : i;
                let x = ctx.width / 2 - (w + 2) * n / 2 + 2 + i * w;
                let t = m.tg.find((q) => q.s === sideIdx && q.slot === slot);
                let d = S.disp[sideIdx][slot];
                let ok = !!t, hov = ok && K.over(ctx.mouseX, ctx.mouseY, x, y, w, h);
                ctx.image(K.TEX + "battle/" + (ok ? "target_select" : "target_select_disabled") + ".png", x, y, w, h, 0, hov ? h : 0, w, h, w, ok ? h * 2 : h);
                if (d && d.a) {
                    ctx.textAt(K.fit(ctx, d.a.n, 60), x + 6, y + 4, 0.75, "#FFFFFF", ok ? 1 : 0.5, "left", true);
                    K.small(ctx, "Lv." + d.a.lv, x + 6, y + 13, "#FFFFFF");
                    let r = Math.max(0, d.hp / Math.max(1, d.mhp));
                    ctx.fill(x + 5, y + 22, 60 * r, 3, K.hpColor(r), ok ? 1 : 0.5);
                    K.portrait(ctx, "tg" + d.a.u, d.a.model, x + w - 27, y + 3, 24, 26, sideIdx === me ? 200 : 160);
                }
                if (ok) K.hit(x, y, w, h, () => { send({ a: "move", slot: cs, i: m.i, target: t.loc, gimmick: S.gimmick || undefined }); S.menu = "main"; S.pickMove = null; S.gimmick = null; });
            }
        };
        row(foe, top + 44, m.tg, true);
        row(me, top + 44 + h + 1, m.tg, false);
    }

    function teamTile(ctx, m, tx, ty, ok, key, fn) {
        let hov = ok && K.over(ctx.mouseX, ctx.mouseY, tx, ty, 94, 29);
        ctx.image(K.TEX + "battle/" + (ok ? "party_select" : "party_select_disabled") + ".png", tx, ty, 94, 29, 0, hov ? 29 : 0, 94, 29, 94, 58);
        K.portrait(ctx, key + m.u, m.model, tx + 3, ty + 2, 24, 24, 200);
        ctx.textAt(K.fit(ctx, m.n, 58), tx + 30, ty + 4, 0.75, m.sh ? "#FFE066" : "#FFFFFF", 1, "left", true);
        K.small(ctx, "Lv." + m.lv, tx + 30, ty + 13, "#FFFFFF");
        let r = Math.max(0, m.hp / Math.max(1, m.mhp));
        ctx.fill(tx + 30, ty + 20, 58 * r, 3, K.hpColor(r), 1);
        K.small(ctx, m.hp + "/" + m.mhp, tx + 90, ty + 13, "#FFFFFF", "right");
        if (m.st) K.small(ctx, K.STATUS[m.st], tx + 60, ty + 13, K.STATUS_COL[m.st]);
        if (ok) K.hit(tx, ty, 94, 29, fn);
    }

    function drawSwitch(ctx, st, cs, x, y) {
        let forced = st.need === "switch";
        K.small(ctx, forced ? "Choose a Pokemon to send out." : "Switch to which Pokemon?", x, y - 8, "#FFFFFF");
        st.me.team.forEach((m, i) => {
            let tx = x + (i % 2) * 97, ty = y + Math.floor(i / 2) * 31;
            let onField = st.me.actives.some((a) => a && a.u === m.u);
            teamTile(ctx, m, tx, ty, m.hp > 0 && !onField, "sw", () => { send({ a: "switch", slot: cs, u: m.u }); S.menu = forced ? "switch" : "main"; });
        });
    }

    /** Which party Pokemon a bag item can go on (the server checks again). */
    function bagOk(it, m) {
        let hurt = m.hp > 0 && m.hp < m.mhp;
        switch (it.pick) {
            case "hurt": return hurt;
            case "fainted": return m.hp <= 0;
            case "status": return m.hp > 0 && !!m.st;
            case "hurtOrStatus": return m.hp > 0 && (hurt || !!m.st);
            default: return m.hp > 0;
        }
    }

    function drawBag(ctx, st, cs, x, y) {
        let items = st.bag || [];
        if (S.bagPick && S.bagMon) {
            let it = S.bagPick, m = S.bagMon;
            K.small(ctx, "Restore PP of which move?", x, y - 8, "#FFFFFF");
            (m.moves || []).forEach((mv, i) => {
                let ok = mv.pp < mv.mpp;
                K.button(ctx, mv.n + "  " + mv.pp + "/" + mv.mpp, x, y + i * 22, 150, 20, () => { send({ a: "item", slot: cs, item: it.id, u: m.u, move: i }); S.bagPick = null; S.bagMon = null; S.menu = "main"; }, ok);
            });
            return;
        }
        if (S.bagPick) {
            let it = S.bagPick;
            K.small(ctx, "Use " + it.n + " on which Pokemon?", x, y - 8, "#FFFFFF");
            st.me.team.forEach((m, i) => {
                let tx = x + (i % 2) * 97, ty = y + Math.floor(i / 2) * 31;
                teamTile(ctx, m, tx, ty, bagOk(it, m), "bg", () => {
                    if (it.pick === "move") { S.bagMon = m; return; }
                    send({ a: "item", slot: cs, item: it.id, u: m.u }); S.bagPick = null; S.menu = "main";
                });
            });
            return;
        }
        K.small(ctx, "Bag", x, y - 8, "#FFFFFF");
        ctx.tooltipBox(x - 2, y - 2, 196, 112);
        items.slice(0, 24).forEach((it, i) => {
            let tx = x + (i % 2) * 96, ty = y + Math.floor(i / 2) * 9;
            let hov = K.over(ctx.mouseX, ctx.mouseY, tx, ty, 94, 9);
            if (hov) ctx.fill(tx - 1, ty - 1, 94, 9, "#FFFFFF", 0.15);
            ctx.textAt(K.fit(ctx, it.n, 72, 0.75) + "", tx, ty, 0.75, it.c === "ball" ? "#FFE066" : "#FFFFFF", 1, "left", true);
            ctx.textAt("x" + it.count, tx + 92, ty, 0.75, "#AAAAAA", 1, "right", true);
            K.hit(tx, ty, 94, 9, () => {
                if (it.c === "ball") { send({ a: "item", slot: cs, item: it.id }); S.menu = "main"; }
                else S.bagPick = it;
            });
        });
    }

    function drawLog(ctx) {
        let w = 169, h = 55, x = ctx.width - w - 12, y = ctx.height - h - 12;
        ctx.image(K.TEX + "battle/battle_log.png", x, y, w, h, 0, 0, w, h, w, h);
        let lines = [];
        S.log.slice(-8).forEach((t) => { ctx.richLines(t, 146 * 2).forEach((l) => lines.push(l)); });
        lines = lines.slice(-4);
        ctx.push(); ctx.translate(x + 8, y + 6); ctx.scale(0.5, 0.5);
        lines.forEach((l, i) => ctx.rich(l, 0, i * 20, "#FFFFFF", true));
        ctx.pop();
    }

    RPG.on("tick", () => {
        if (!S.st) return;
        // keep events flowing even while the screen is hidden
        if (RPG.screen.getOpen() !== "rm_battle") playQueue();
    });
})();
