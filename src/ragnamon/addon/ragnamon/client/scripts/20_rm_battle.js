// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon (client) - the battle screen (Cobblemon's BattleOverlay / BattleGUI layout)
// =====================================================================================
//  Info tiles top left (yours) and top right (the opponent's), the action menu bottom left
//  (Fight, Bag, Switch, Run / Forfeit), moves in a 2 x 2 grid, the battle log bottom right.
//  The world stays visible behind it. Escape hides it; R brings it back.
// =====================================================================================
(function () {
    const K = RMC;
    const TILE_W = 140, TILE_H = 40, INSET_X = 12, INSET_Y = 10;
    var S = { st: null, queue: [], log: [], disp: {}, menu: "main", hidden: false, bagPick: null, lastNeed: null };
    K.battle = S;

    function now() { return RPG.nowMs(); }
    function send(d) { RPG.net.send("rm_battle", d); }
    function mySide() { return S.st ? S.st.side : 0; }

    function applyState(st) {
        let prevNeed = S.st ? S.st.need : null;
        S.st = st;
        if (!st) return;
        if (st.closed) { S.st = null; S.queue = []; if (RPG.screen.getOpen() === "rm_battle") RPG.screen.close(); return; }
        let me = mySide(), foe = 1 - me;
        if (st.me && st.me.active && !S.disp[me]) S.disp[me] = { hp: st.me.active.hp, mhp: st.me.active.mhp, a: st.me.active };
        if (st.foe && st.foe.active && !S.disp[foe]) S.disp[foe] = { hp: st.foe.active.hp, mhp: st.foe.active.mhp, a: st.foe.active, pct: st.foe.active.pct };
        if (!S.queue.length) syncDisp();
        if (st.need !== prevNeed) S.menu = st.need === "switch" ? "switch" : "main";
        if (st.need) S.hidden = false;
        if (!S.hidden && RPG.screen.getOpen() !== "rm_battle") openScreen();
    }
    function syncDisp() {
        let st = S.st, me = mySide(), foe = 1 - me;
        if (!st) return;
        if (st.me && st.me.active) S.disp[me] = { hp: st.me.active.hp, mhp: st.me.active.mhp, a: st.me.active, shown: (S.disp[me] || {}).shown };
        if (st.foe && st.foe.active) S.disp[foe] = { hp: st.foe.active.hp, mhp: st.foe.active.mhp, a: st.foe.active, pct: st.foe.active.pct, shown: (S.disp[foe] || {}).shown };
    }

    RPG.net.on("rm_battle", (st) => { applyState(st); });
    RPG.net.on("rm_battle_ev", (d) => {
        let t0 = now();
        (d.events || []).forEach((ev) => { ev.at = t0 + (ev.t || 0) * 50; S.queue.push(ev); });
        S.pendingState = d.state;
        if (S.pendingState && !S.st) applyState(S.pendingState);
        if (!S.hidden && RPG.screen.getOpen() !== "rm_battle") openScreen();
    });

    function playQueue() {
        let t = now();
        while (S.queue.length && S.queue[0].at <= t) {
            let ev = S.queue.shift();
            if (ev.k === "log") { S.log.push(ev.text); if (S.log.length > 60) S.log.shift(); }
            else if (ev.k === "hp") { let d = S.disp[ev.s] || (S.disp[ev.s] = {}); d.hp = ev.hp; d.mhp = ev.mhp; if (d.pct !== undefined) d.pct = Math.ceil(ev.hp / Math.max(1, ev.mhp) * 100); }
            else if (ev.k === "switch") { S.disp[ev.s] = { hp: ev.mon.hp, mhp: ev.mon.mhp, a: ev.mon, pct: ev.mon.pct, shown: ev.mon.hp / Math.max(1, ev.mon.mhp) }; }
            else if (ev.k === "status") { let d = S.disp[ev.s]; if (d && d.a) d.a.st = ev.st; }
            else if (ev.k === "level") { let d = S.disp[ev.s]; if (d && d.a && d.a.u === ev.u) d.a.lv = ev.lv; }
            else if (ev.k === "faint") { let d = S.disp[ev.s]; if (d) d.hp = 0; }
        }
        if (!S.queue.length && S.pendingState) { let st = S.pendingState; S.pendingState = null; applyState(st); syncDisp(); }
    }

    function openScreen() {
        RPG.screen.open({ id: "rm_battle", background: "none", pause: false, closeOnEsc: true, elements: [],
            onRender: render, onMouse: (x, y, b, a) => { if (a === "down") K.click(x, y); return true; },
            onKey: (key, action) => { if (action === "down" && (key === "key.keyboard.backspace") && S.menu !== "main" && S.st && S.st.need === "move") { S.menu = "main"; return false; } },
            onClose: () => { S.hidden = true; } });
    }

    // ---------------------------------------------------------------- drawing
    function infoTile(ctx, x, y, d, reversed, ally) {
        if (!d || !d.a) return;
        let a = d.a;
        // portrait behind the tile
        ctx.image(K.TEX + "battle/battle_info_underlay.png", x + (reversed ? TILE_W - 5 - 28 : 5), y + 8, 28, 28, 0, 0, 28, 28, 28, 28);
        K.portrait(ctx, "bt" + (ally ? "a" : "f") + a.u, a.model, x + (reversed ? TILE_W - 5 - 28 : 5), y + 8, 28, 28, reversed ? 160 : 200);
        ctx.image(K.TEX + "battle/" + (reversed ? "battle_info_base_flipped" : "battle_info_base") + ".png", x, y, TILE_W, TILE_H, 0, 0, TILE_W, TILE_H, TILE_W, TILE_H);
        let ix = x + (reversed ? 7 : 28 + 5 + 7);
        ctx.textAt(K.fit(ctx, a.n, 60), ix, y + 7, 1, a.sh ? "#FFE066" : "#FFFFFF", 1, "left", true);
        if (a.g === "M") ctx.textAt("♂", ix + 63, y + 7, 1, "#32CBFF", 1, "left", true);
        else if (a.g === "F") ctx.textAt("♀", ix + 63, y + 7, 1, "#FC5454", 1, "left", true);
        ctx.textAt("Lv.", ix + 69, y + 7, 1, "#FFFFFF", 1, "left", true);
        ctx.textAt(String(a.lv), ix + 82, y + 7, 1, "#FFFFFF", 1, "left", true);
        // animated HP bar
        let target = Math.max(0, d.hp) / Math.max(1, d.mhp);
        if (d.shown === undefined) d.shown = target;
        d.shown += (target - d.shown) * 0.12;
        if (Math.abs(target - d.shown) < 0.002) d.shown = target;
        let full = 97, bw = d.shown * full;
        let bx = reversed ? ix - 2 + (full - bw) : ix - 2;
        ctx.fill(bx, y + 22, bw, 4, K.hpColor(d.shown), 1);
        let txt = ally ? Math.max(0, Math.round(d.shown * d.mhp)) + "/" + d.mhp : Math.ceil(d.shown * 100) + "%";
        K.small(ctx, txt, ix + (reversed ? 44.5 : 39.5), y + 22, "#FFFFFF", "center");
        if (a.st) { ctx.textAt(K.STATUS[a.st], ix + (reversed ? 84 : 84), y + 29, 0.5, K.STATUS_COL[a.st], 1, "left", true); }
        (a.t || []).forEach((t, i) => K.typeIcon(ctx, t, ix + 2 + i * 12, y + 28, 10));
        if (!ally && S.st && S.st.foe && S.st.foe.owned) ctx.image(K.TEX + "battle/battle_owned_indicator.png", x + TILE_W - 12, y + 9, 5, 5, 0, 0, 10, 10, 10, 10);
        if (ally && a.xpNext && a.xpNext > a.xpLv) {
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

    function render(ctx) {
        playQueue();
        K.hits = [];
        let st = S.st;
        if (!st) return;
        let me = mySide(), foe = 1 - me;
        infoTile(ctx, INSET_X, INSET_Y, S.disp[me], false, true);
        infoTile(ctx, ctx.width - INSET_X - TILE_W, INSET_Y, S.disp[foe], true, false);
        if (st.foe && st.foe.kind !== "wild") {
            K.small(ctx, st.foe.name + "  " + st.foe.left + "/" + st.foe.count, ctx.width - INSET_X - 9, INSET_Y - 5, "#FFFFFF", "right");
        }
        if (st.weather) ctx.textAt({ rain: "Rain", sun: "Harsh sunlight", sand: "Sandstorm", snow: "Snow" }[st.weather] || "", ctx.width / 2, INSET_Y + 2, 0.75, "#FFFFFF", 0.9, "center", true);
        drawLog(ctx);
        let busy = S.queue.length > 0 || !!S.pendingState;
        let baseX = 12, baseY = ctx.height - 85;
        if (st.over) { ctx.textAt("The battle is over.", baseX, baseY + 30, 1, "#FFFFFF", 1, "left", true); return; }
        if (busy || !st.need) {
            let dots = ["." , "..", "..."][Math.floor(now() / 400) % 3];
            ctx.textAt(busy ? "" : "Waiting for the other trainer" + dots, baseX, baseY + 30, 1, "#FFFFFF", 0.9, "left", true);
            return;
        }
        if (S.menu === "main") {
            optionTile(ctx, "fight", baseX, baseY, () => { S.menu = st.struggle ? "main" : "fight"; if (st.struggle) send({ a: "move", struggle: true }); });
            optionTile(ctx, "bag", baseX + 93, baseY, () => { S.menu = "bag"; }, st.kind !== "pvp" && (st.bag || []).length > 0);
            optionTile(ctx, "switch", baseX, baseY + 29, () => { S.menu = "switch"; }, !st.trapped && st.me.team.some((m) => m.hp > 0 && (!st.me.active || m.u !== st.me.active.u)));
            if (st.kind === "wild") optionTile(ctx, "run", baseX + 93, baseY + 29, () => send({ a: "run" }));
            else optionTile(ctx, "forfeit", baseX + 93, baseY + 29, () => { S.menu = "forfeit"; });
            K.small(ctx, "What will " + (st.me.active ? st.me.active.n : "you") + " do?", baseX, baseY - 8, "#FFFFFF");
        } else if (S.menu === "fight") drawMoves(ctx, st, 20, ctx.height - 84);
        else if (S.menu === "switch") drawSwitch(ctx, st, baseX, ctx.height - 132);
        else if (S.menu === "bag") drawBag(ctx, st, baseX, ctx.height - 140);
        else if (S.menu === "forfeit") {
            ctx.textAt("Forfeit the battle?", baseX, baseY, 1, "#FFFFFF", 1, "left", true);
            K.button(ctx, "Forfeit", baseX, baseY + 14, 80, 20, () => send({ a: "forfeit" }));
            K.button(ctx, "Keep battling", baseX + 86, baseY + 14, 90, 20, () => { S.menu = "main"; });
        }
        if (S.menu !== "main" && !(S.menu === "switch" && st.need === "switch")) {
            let bx = 9, by = ctx.height - 22, hov = K.over(ctx.mouseX, ctx.mouseY, bx, by, 29, 17);
            ctx.image(K.TEX + "battle/battle_back.png", bx, by, 29, 17, 0, hov ? 34 : 0, 58, 34, 58, 68);
            K.hit(bx, by, 29, 17, () => { S.menu = "main"; });
        }
    }

    function drawMoves(ctx, st, x, y) {
        (st.moves || []).forEach((m, i) => {
            let mx = i % 2 === 0 ? x : x + 13 + 92, my = i > 1 ? y + 24 + 5 : y;
            let col = K.TYPE_COLOR[m.t] || "#FFFFFF";
            let hov = m.ok && K.over(ctx.mouseX, ctx.mouseY, mx, my, 92, 24);
            ctx.quad(K.TEX + "battle/battle_move.png", mx, my, 92, 24, 0, hov ? 0.5 : 0, 1, hov ? 1 : 0.5, col, m.ok ? 1 : 0.5);
            ctx.image(K.TEX + "battle/battle_move_overlay.png", mx, my, 92, 24, 0, 0, 92, 24, 92, 24);
            K.typeIcon(ctx, m.t, mx - 9, my + 2, 18);
            K.categoryIcon(ctx, m.c, mx + 48, my + 14.5);
            ctx.textAt(K.fit(ctx, m.n, 70), mx + 17, my + 3, 1, "#FFFFFF", m.ok ? 1 : 0.5, "left", true);
            let ppCol = m.pp === 0 ? "#FF5555" : m.pp <= Math.floor(m.mpp / 2) ? "#FFAA00" : "#FFFFFF";
            ctx.textAt(m.pp + "/" + m.mpp, mx + 75, my + 14, 0.75, ppCol, 1, "center", true);
            if (m.eff !== null && m.eff !== undefined && hov) {
                let e = m.eff === 0 ? "No effect" : m.eff >= 2 ? "Super effective" : m.eff < 1 ? "Not very effective" : "Effective";
                K.small(ctx, e + (m.bp ? "  Power " + m.bp : "") + (m.acc ? "  Acc " + m.acc : ""), mx, my - 6, "#FFFFFF");
            }
            if (m.ok) K.hit(mx, my, 92, 24, () => { send({ a: "move", i: m.i }); S.menu = "main"; });
        });
    }

    function drawSwitch(ctx, st, x, y) {
        K.small(ctx, st.need === "switch" ? "Choose a Pokemon to send out." : "Switch to which Pokemon?", x, y - 8, "#FFFFFF");
        st.me.team.forEach((m, i) => {
            let tx = x + (i % 2) * 97, ty = y + Math.floor(i / 2) * 31;
            let current = st.me.active && m.u === st.me.active.u && st.need !== "switch";
            let ok = m.hp > 0 && !current;
            let hov = ok && K.over(ctx.mouseX, ctx.mouseY, tx, ty, 94, 29);
            ctx.image(K.TEX + "battle/" + (ok ? "party_select" : "party_select_disabled") + ".png", tx, ty, 94, 29, 0, hov ? 29 : 0, 94, 29, 94, 58);
            K.portrait(ctx, "sw" + m.u, m.model, tx + 3, ty + 2, 24, 24, 200);
            ctx.textAt(K.fit(ctx, m.n, 58), tx + 30, ty + 4, 0.75, m.sh ? "#FFE066" : "#FFFFFF", 1, "left", true);
            K.small(ctx, "Lv." + m.lv, tx + 30, ty + 13, "#FFFFFF");
            let r = Math.max(0, m.hp / Math.max(1, m.mhp));
            ctx.fill(tx + 30, ty + 20, 58 * r, 3, K.hpColor(r), 1);
            K.small(ctx, m.hp + "/" + m.mhp, tx + 90, ty + 13, "#FFFFFF", "right");
            if (m.st) K.small(ctx, K.STATUS[m.st], tx + 60, ty + 13, K.STATUS_COL[m.st]);
            if (ok) K.hit(tx, ty, 94, 29, () => { send({ a: "switch", u: m.u }); S.menu = "main"; });
        });
    }

    function drawBag(ctx, st, x, y) {
        let items = st.bag || [];
        if (S.bagPick) {
            let it = S.bagPick;
            K.small(ctx, "Use " + it.n + " on which Pokemon?", x, y - 8, "#FFFFFF");
            st.me.team.forEach((m, i) => {
                let tx = x + (i % 2) * 97, ty = y + Math.floor(i / 2) * 31;
                let hov = K.over(ctx.mouseX, ctx.mouseY, tx, ty, 94, 29);
                ctx.image(K.TEX + "battle/party_select.png", tx, ty, 94, 29, 0, hov ? 29 : 0, 94, 29, 94, 58);
                K.portrait(ctx, "bg" + m.u, m.model, tx + 3, ty + 2, 24, 24, 200);
                ctx.textAt(K.fit(ctx, m.n, 58), tx + 30, ty + 4, 0.75, "#FFFFFF", 1, "left", true);
                let r = Math.max(0, m.hp / Math.max(1, m.mhp));
                ctx.fill(tx + 30, ty + 20, 58 * r, 3, K.hpColor(r), 1);
                K.small(ctx, m.hp + "/" + m.mhp, tx + 90, ty + 13, "#FFFFFF", "right");
                K.hit(tx, ty, 94, 29, () => { send({ a: "item", item: it.id, u: m.u }); S.bagPick = null; S.menu = "main"; });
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
                if (it.c === "ball") { send({ a: "item", item: it.id }); S.menu = "main"; }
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
