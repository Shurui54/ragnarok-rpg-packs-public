// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon (client) - party / summary screen, item picker, starter selection
// =====================================================================================
(function () {
    const K = RMC;
    const W = 336, H = 200;
    var V = { party: [], sel: 0, out: null, tab: "info", focus: null, confirmRelease: false, renaming: false, pick: null, pickMon: null, starter: null, region: 0, starterSel: 1 };

    function send(d) { RPG.net.send("rm_ui", d); }
    function origin(ctx) { return { x: Math.round(ctx.width / 2 - W / 2), y: Math.round(ctx.height / 2 - H / 2) }; }

    RPG.net.on("rm_open", (d) => {
        if (d.screen === "party" || d.screen === "summary") {
            V.party = d.screen === "party" ? d.party : (d.party || []).map((m) => m.u === d.mon.u ? d.mon : m);
            if (d.screen === "summary") {
                if (!V.party.some((m) => m.u === d.mon.u)) V.party = [d.mon];
                V.focus = d.mon.u;
                // the summary carries the full view of this Pokemon
                V.party = V.party.map((m) => m.u === d.mon.u ? d.mon : m);
            }
            if (d.sel !== undefined) V.sel = d.sel;
            if (d.out !== undefined) V.out = d.out;
            if (!V.focus || !V.party.some((m) => m.u === V.focus)) V.focus = V.party.length ? V.party[Math.min(V.sel, V.party.length - 1)].u : null;
            V.confirmRelease = false;
            openParty();
        } else if (d.screen === "starter") { V.starter = d.regions || []; V.region = 0; V.starterSel = 1; openStarter(); }
    });
    RPG.net.on("rm_pick", (d) => { V.pick = d; V.pickMon = null; openPick(); });

    // ---------------------------------------------------------------- party / summary
    function openParty() {
        if (RPG.screen.getOpen() === "rm_party") { RPG.screen.update("nick", { visible: V.renaming }); return; }
        V.renaming = false;
        RPG.screen.open({ id: "rm_party", background: "dim", pause: false, referenceHeight: RPG.screenHeight < H + 8 ? H + 8 : 0,
            elements: [{ id: "nick", type: "input", anchor: "center", x: -W / 2 + 128, y: -H / 2 + 172, w: 110, h: 14, maxLength: 16, visible: false, hint: "Nickname" }],
            onRender: renderParty, onMouse: (x, y, b, a) => { if (a === "down") K.click(x, y); }, onScroll: () => {} });
    }
    function focused() { return V.party.find((m) => m.u === V.focus) || V.party[0] || null; }

    function renderParty(ctx) {
        K.hits = [];
        let o = origin(ctx), x0 = o.x, y0 = o.y;
        ctx.panel(x0, y0, W, H);
        ctx.label("Party", x0 + 8, y0 + 7);
        // party list
        V.party.forEach((m, i) => {
            let x = x0 + 7, y = y0 + 19 + i * 29;
            let isF = m.u === V.focus;
            if (isF) ctx.inset(x, y, 104, 27); else ctx.recess(x, y, 104, 27);
            K.portrait(ctx, "pt" + m.u, m.model, x + 2, y + 2, 23, 23, 205);
            ctx.textAt(K.fit(ctx, m.n, 54, 0.75), x + 27, y + 3, 0.75, isF ? (m.sh ? "#FFE066" : "#FFFFFF") : "#404040", 1, "left", isF);
            ctx.textAt("Lv." + m.lv, x + 27, y + 11, 0.5, isF ? "#DDDDDD" : "#404040", 1, "left", false);
            let r = Math.max(0, m.hp / Math.max(1, m.mhp));
            ctx.fill(x + 27, y + 19, 50, 3, "#303030", 1);
            ctx.fill(x + 27, y + 19, 50 * r, 3, K.hpColor(r), 1);
            if (m.u === V.out) ctx.textAt("OUT", x + 80, y + 3, 0.5, "#55FF55", 1, "left", true);
            if (m.pevo) ctx.textAt("EVO", x + 80, y + 10, 0.5, "#FFE066", 1, "left", true);
            if (m.st) ctx.textAt(K.STATUS[m.st], x + 80, y + 17, 0.5, K.STATUS_COL[m.st], 1, "left", true);
            if (m.hp <= 0) ctx.textAt("FNT", x + 80, y + 17, 0.5, "#FF5555", 1, "left", true);
            K.hit(x, y, 90, 27, () => { V.focus = m.u; V.confirmRelease = false; V.tab = "info"; send({ a: "select", i: i }); send({ a: "summary", u: m.u }); });
            if (i > 0) K.button(ctx, "▲", x + 92, y + 1, 11, 12, () => send({ a: "swap", i: i, j: i - 1 }));
            if (i < V.party.length - 1) K.button(ctx, "▼", x + 92, y + 14, 11, 12, () => send({ a: "swap", i: i, j: i + 1 }));
        });
        if (!V.party.length) ctx.label("No Pokemon yet.", x0 + 10, y0 + 30);
        let m = focused();
        if (!m) return;
        // right side
        let rx = x0 + 118, ry = y0 + 19;
        ctx.inset(rx, ry, 74, 74);
        K.portrait(ctx, "sum" + m.u, m.model, rx + 1, ry + 1, 72, 72, 200);
        let ix = rx + 80;
        ctx.textAt(K.fit(ctx, m.n, 100), ix, ry + 1, 1, m.sh ? "#FFAA00" : "#404040", 1, "left", false);
        if (m.sh) ctx.textAt("✦", ix + Math.min(100, ctx.textWidth(m.n)) + 3, ry + 1, 1, "#FFAA00", 1, "left", false);
        K.genderIcon(ctx, m.g, ix + 128, ry + 2);
        ctx.textAt(K.fit(ctx, "Lv. " + m.lv + "   #" + ("00" + m.dex).slice(-4) + " " + m.sn + (m.fn ? " (" + m.fn + ")" : ""), 170, 0.75), ix, ry + 11, 0.75, "#404040", 1, "left", false);
        (m.t || []).forEach((t, i) => K.typeIcon(ctx, t, ix + i * 20, ry + 19, 18));
        let r = Math.max(0, m.hp / Math.max(1, m.mhp));
        ctx.fill(ix, ry + 40, 130, 4, "#303030", 1); ctx.fill(ix, ry + 40, 130 * r, 4, K.hpColor(r), 1);
        ctx.textAt("HP " + m.hp + "/" + m.mhp + (m.st ? "  " + K.STATUS[m.st] : ""), ix, ry + 46, 0.5, "#404040", 1, "left", false);
        if (m.xpNext !== undefined) {
            let xr = m.xpNext > m.xpLv ? Math.max(0, Math.min(1, (m.xp - m.xpLv) / (m.xpNext - m.xpLv))) : 1;
            ctx.fill(ix, ry + 53, 130, 2, "#303030", 1); ctx.fill(ix, ry + 53, 130 * xr, 2, "#3AC8F7", 1);
            ctx.textAt("EXP " + m.xp + (m.xpNext > m.xp ? "  (" + (m.xpNext - m.xp) + " to next)" : ""), ix, ry + 57, 0.5, "#404040", 1, "left", false);
        }
        ctx.textAt("Held: " + (m.held ? m.held.replace(/_/g, " ") : "nothing"), ix, ry + 64, 0.5, "#404040", 1, "left", false);
        // tabs
        let ty = ry + 78;
        ["info", "stats", "moves"].forEach((t, i) => {
            ctx.tabButton({ info: "Info", stats: "Stats", moves: "Moves" + (m.plearn ? " (!)" : "") }[t], rx + i * 70, ty, 68, 14, V.tab === t);
            K.hit(rx + i * 70, ty, 68, 14, () => { V.tab = t; });
        });
        let by = ty + 17;
        ctx.recess(rx, by, 210, 62);
        if (V.tab === "info") {
            let lines = [["Nature", cap(m.nat)], ["Ability", m.ab ? cap(m.ab) : "-"], ["Friendship", m.fr], ["Trainer", m.otn || "-"],
                ["Caught at", m.met ? "Lv. " + m.met.lv : "-"], ["Ball", (m.ball || "poke_ball").replace(/_/g, " ")]];
            lines.forEach((l, i) => { ctx.textAt(l[0], rx + 5 + (i % 2) * 105, by + 5 + Math.floor(i / 2) * 18, 0.5, "#606060", 1, "left", false); ctx.textAt(String(l[1]), rx + 5 + (i % 2) * 105, by + 11 + Math.floor(i / 2) * 18, 0.75, "#303030", 1, "left", false); });
        } else if (V.tab === "stats" && m.stats) {
            let names = ["HP", "Attack", "Defense", "Sp. Atk", "Sp. Def", "Speed"];
            ctx.textAt("Stat      Value   IV   EV", rx + 5, by + 3, 0.5, "#606060", 1, "left", false);
            names.forEach((n, i) => {
                let yy = by + 11 + i * 8.2;
                ctx.textAt(n, rx + 5, yy, 0.6, "#303030", 1, "left", false);
                ctx.textAt(String(m.stats[i]), rx + 70, yy, 0.6, "#303030", 1, "right", false);
                ctx.textAt(String(m.iv[i]), rx + 92, yy, 0.6, m.iv[i] === 31 ? "#2E8B57" : "#303030", 1, "right", false);
                ctx.textAt(String(m.ev[i]), rx + 115, yy, 0.6, "#303030", 1, "right", false);
                ctx.fill(rx + 122, yy + 1, Math.min(80, m.stats[i] / 3), 3, "#5AA0E0", 1);
            });
        } else if (V.tab === "moves") {
            let learning = m.plearn && m.plearn.length ? m.plearn[0] : null;
            if (learning) {
                ctx.textAt(m.n + " wants to learn " + cap(learning) + ". Pick a move to forget:", rx + 4, by + 2, 0.5, "#AA0000", 1, "left", false);
                K.button(ctx, "Don't learn", rx + 150, by + 50, 56, 11, () => send({ a: "learn", u: m.u, move: learning, slot: -1 }));
            }
            (m.mv || []).forEach((mv, i) => {
                let yy = by + (learning ? 9 : 3) + i * 12.5;
                let hov = learning && K.over(ctx.mouseX, ctx.mouseY, rx + 2, yy - 1, 206, 12);
                if (hov) ctx.fill(rx + 2, yy - 1, 206, 12, "#FFFFFF", 0.4);
                K.typeIcon(ctx, mv.t, rx + 4, yy, 10);
                K.categoryIcon(ctx, mv.c, rx + 16, yy + 1);
                ctx.textAt(mv.n, rx + 31, yy + 1, 0.75, "#303030", 1, "left", false);
                ctx.textAt((mv.bp ? "Pow " + mv.bp + "  " : "") + (mv.acc ? "Acc " + mv.acc + "  " : "") + "PP " + mv.pp + "/" + mv.mpp, rx + 205, yy + 2, 0.5, "#505050", 1, "right", false);
                if (learning) K.hit(rx + 2, yy - 1, 140, 12, () => send({ a: "learn", u: m.u, move: learning, slot: i }));
            });
            if (learning && m.mv.length < 4) K.button(ctx, "Learn", rx + 90, by + 50, 56, 11, () => send({ a: "learn", u: m.u, move: learning, slot: m.mv.length }));
        }
        // actions
        let ay = y0 + H - 22;
        if (V.renaming) {
            K.button(ctx, "Save", x0 + 242, ay - 6, 40, 16, () => { send({ a: "nick", u: m.u, name: RPG.screen.value("nick") }); V.renaming = false; RPG.screen.update("nick", { visible: false }); });
            K.button(ctx, "Cancel", x0 + 286, ay - 6, 42, 16, () => { V.renaming = false; RPG.screen.update("nick", { visible: false }); });
            return;
        }
        let bx = x0 + 118, bw = 51;
        K.button(ctx, m.u === V.out ? "Recall" : "Send out", bx, ay, bw, 16, () => send({ a: "sendout", u: m.u }), m.hp > 0 || m.u === V.out);
        if (m.pevo) K.button(ctx, "&eEvolve", bx + 53, ay, bw, 16, () => { RPG.net.send("rm_evolve", { u: m.u }); });
        else K.button(ctx, "Rename", bx + 53, ay, bw, 16, () => { V.renaming = true; RPG.screen.update("nick", { visible: true, value: m.n }); });
        K.button(ctx, m.held ? "Take item" : "Give item", bx + 106, ay, bw, 16, () => send({ a: m.held ? "take" : "give", u: m.u }));
        if (V.confirmRelease) K.button(ctx, "&cSure?", bx + 159, ay, bw, 16, () => { send({ a: "release", u: m.u }); V.confirmRelease = false; });
        else K.button(ctx, "Release", bx + 159, ay, bw, 16, () => { V.confirmRelease = true; });
    }
    function cap(s) { s = String(s || ""); return s.charAt(0).toUpperCase() + s.slice(1); }

    // ---------------------------------------------------------------- item picker
    function openPick() {
        RPG.screen.open({ id: "rm_pick", background: "dim", pause: false, elements: [], onRender: renderPick, onMouse: (x, y, b, a) => { if (a === "down") K.click(x, y); } });
    }
    function renderPick(ctx) {
        K.hits = [];
        let d = V.pick;
        if (!d) return;
        let w = 210, h = 30 + Math.max(1, d.party.length) * 26, x0 = Math.round(ctx.width / 2 - w / 2), y0 = Math.round(ctx.height / 2 - h / 2);
        ctx.panel(x0, y0, w, h);
        if (V.pickMon) {
            let m = V.pickMon;
            ctx.label("Which move? (" + d.name + ")", x0 + 8, y0 + 7);
            m.mv.forEach((mv, i) => {
                let y = y0 + 20 + i * 18;
                K.button(ctx, mv.n + "  " + mv.pp + "/" + mv.mpp, x0 + 8, y, w - 16, 16, () => { RPG.net.send("rm_pick", { item: d.item, u: m.u, move: i }); RPG.screen.close(); });
            });
            return;
        }
        ctx.label("Use " + d.name + " on...", x0 + 8, y0 + 7);
        d.party.forEach((m, i) => {
            let x = x0 + 7, y = y0 + 20 + i * 26;
            let hov = K.over(ctx.mouseX, ctx.mouseY, x, y, w - 14, 24);
            if (hov) ctx.inset(x, y, w - 14, 24); else ctx.recess(x, y, w - 14, 24);
            K.portrait(ctx, "pk" + m.u, m.model, x + 2, y + 2, 20, 20, 205);
            ctx.textAt(m.n + "  Lv." + m.lv, x + 26, y + 4, 0.75, hov ? "#FFFFFF" : "#303030", 1, "left", false);
            let r = Math.max(0, m.hp / Math.max(1, m.mhp));
            ctx.fill(x + 26, y + 15, 80, 3, "#303030", 1); ctx.fill(x + 26, y + 15, 80 * r, 3, K.hpColor(r), 1);
            ctx.textAt(m.hp + "/" + m.mhp + (m.st ? " " + K.STATUS[m.st] : ""), x + 112, y + 14, 0.5, hov ? "#FFFFFF" : "#303030", 1, "left", false);
            K.hit(x, y, w - 14, 24, () => {
                if (d.moves) V.pickMon = m;
                else { RPG.net.send("rm_pick", { item: d.item, u: m.u }); RPG.screen.close(); }
            });
        });
    }

    // ---------------------------------------------------------------- starter selection
    function openStarter() {
        RPG.screen.open({ id: "rm_starter", background: "dim", pause: false, closeOnEsc: true, elements: [], onRender: renderStarter,
            onMouse: (x, y, b, a) => { if (a === "down") K.click(x, y); } });
    }
    function renderStarter(ctx) {
        K.hits = [];
        let regions = V.starter || [];
        let w = 340, h = 210, x0 = Math.round(ctx.width / 2 - w / 2), y0 = Math.round(ctx.height / 2 - h / 2);
        ctx.panel(x0, y0, w, h);
        ctx.label("Choose your first partner", x0 + 8, y0 + 7);
        regions.forEach((r, i) => {
            ctx.tabButton(r.name, x0 + 7, y0 + 20 + i * 19, 66, 17, i === V.region);
            K.hit(x0 + 7, y0 + 20 + i * 19, 66, 17, () => { V.region = i; V.starterSel = 1; });
        });
        let reg = regions[V.region];
        if (!reg) return;
        let px = x0 + 80;
        reg.species.forEach((m, i) => {
            let cx = px + 8 + i * 84, cy = y0 + 22;
            let sel = i === V.starterSel;
            if (sel) ctx.inset(cx, cy, 80, 120); else ctx.recess(cx, cy, 80, 120);
            ctx.image(K.TEX + "starterselection/starter_platform_base_" + ((m.t || ["normal"])[0]) + ".png", cx + 4, cy + 86, 72, 19, 0, 0, 113, 30, 113, 30);
            // fitted into the tile above the platform and clipped to it, however big the Pokemon is
            let px2 = K.fitPx(m.model, 72);
            ctx.clip(cx + 1, cy + 1, 78, 104);
            K.model(ctx, "st" + m.sp, m.model, cx + 40, cy + 96, px2, sel ? 180 + Math.sin(RPG.nowMs() / 700) * 25 : 205);
            ctx.unclip();
            ctx.textAt(m.sn, cx + 40, cy + 108, 0.75, sel ? "#FFFFFF" : "#303030", 1, "center", sel);
            K.hit(cx, cy, 80, 120, () => { V.starterSel = i; });
        });
        let m = reg.species[V.starterSel];
        if (m) {
            let iy = y0 + 148;
            (m.t || []).forEach((t, i) => K.typeIcon(ctx, t, px + 8 + i * 20, iy, 18));
            ctx.textAt(m.sn + "   Lv. " + m.lv, px + 52, iy + 1, 0.75, "#303030", 1, "left", false);
            ctx.textAt("Moves: " + (m.mv || []).map((x) => x.n).join(", "), px + 52, iy + 11, 0.5, "#505050", 1, "left", false);
            K.button(ctx, "Choose " + m.sn, x0 + w - 118, y0 + h - 26, 110, 20, () => { RPG.net.send("rm_starter", { sp: m.sp }); RPG.screen.close(); });
        }
    }
})();
