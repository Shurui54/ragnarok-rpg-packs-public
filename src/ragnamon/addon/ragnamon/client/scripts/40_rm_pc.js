// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon (client) - the PC (Cobblemon's 30-slot boxes, party panel beside them)
// =====================================================================================
//  Click a Pokemon to pick it up, click a slot to put it down (swaps with what's there). Hover
//  shows its details; the arrows change box; Release frees the one in your hand.
// =====================================================================================
(function () {
    const K = RMC;
    const W = 349, H = 205, CELL = 26;
    var P = { d: null, held: null, hover: null, confirm: false, renaming: false };

    RPG.net.on("rm_open", (d) => {
        if (d.screen !== "pc") return;
        P.d = d; P.held = null; P.confirm = false;
        if (RPG.screen.getOpen() !== "rm_pc") {
            P.renaming = false;
            RPG.screen.open({ id: "rm_pc", background: "dim", pause: false, referenceHeight: RPG.screenHeight < H + 8 ? H + 8 : 0,
                elements: [{ id: "boxname", type: "input", anchor: "center", x: -W / 2 + 140, y: -H / 2 + 8, w: 100, h: 12, maxLength: 20, visible: false }],
                onRender: render, onMouse: (x, y, b, a) => { if (a === "down") { if (!K.click(x, y) && b === 1) P.held = null; } },
                onClose: () => { P.held = null; } });
        }
    });
    function send(d) { RPG.net.send("rm_ui", Object.assign({ screen: "pc" }, d)); }

    function slotClick(where, idx) {
        let d = P.d;
        let mon = where === "party" ? d.party[idx] || null : d.slots[idx] || null;
        if (!P.held) { if (mon) P.held = { where: where, box: d.box, idx: idx, mon: mon }; return; }
        if (P.held.where === where && P.held.idx === idx && (where === "party" || P.held.box === d.box)) { P.held = null; return; }
        send({ a: "pcmove", from: { where: P.held.where, box: P.held.box, idx: P.held.idx }, to: { where: where, box: d.box, idx: idx } });
        P.held = null;
    }

    function cell(ctx, x, y, m, key, onClick, picked) {
        let hov = K.over(ctx.mouseX, ctx.mouseY, x, y, CELL - 2, CELL - 2);
        ctx.slot(x, y, CELL - 2);
        if (m && !picked) {
            K.portrait(ctx, key + m.u, m.model, x + 1, y + 1, CELL - 4, CELL - 4, 205);
            if (m.sh) ctx.textAt("✦", x + CELL - 8, y + 1, 0.5, "#FFE066", 1, "left", true);
            if (m.hp <= 0) ctx.fill(x + 1, y + 1, CELL - 4, CELL - 4, "#FF0000", 0.25);
        }
        if (picked) ctx.fill(x + 1, y + 1, CELL - 4, CELL - 4, "#FFFFFF", 0.25);
        if (hov) { ctx.fill(x + 1, y + 1, CELL - 4, CELL - 4, "#FFFFFF", 0.2); if (m) P.hover = m; }
        K.hit(x, y, CELL - 2, CELL - 2, onClick);
    }

    function render(ctx) {
        K.hits = [];
        P.hover = null;
        let d = P.d;
        if (!d) return;
        let x0 = Math.round(ctx.width / 2 - W / 2), y0 = Math.round(ctx.height / 2 - H / 2);
        ctx.panel(x0, y0, W, H);
        // party column
        ctx.label("Party", x0 + 8, y0 + 7);
        [0, 1, 2, 3, 4, 5].forEach((i) => {
            let m = d.party[i] || null;
            let picked = P.held && P.held.where === "party" && P.held.idx === i;
            cell(ctx, x0 + 8 + (i % 2) * CELL, y0 + 20 + Math.floor(i / 2) * CELL, m, "pp", () => slotClick("party", Math.min(i, d.party.length)), picked);
        });
        // box
        let bx = x0 + 70, by = y0 + 20;
        K.button(ctx, "<", bx, y0 + 4, 14, 13, () => send({ a: "pc", box: (d.box + d.boxes - 1) % d.boxes }));
        K.button(ctx, ">", bx + 6 * CELL - 14, y0 + 4, 14, 13, () => send({ a: "pc", box: (d.box + 1) % d.boxes }));
        if (!P.renaming) {
            ctx.textAt(d.name + "  (" + (d.box + 1) + "/" + d.boxes + ")", bx + 3 * CELL, y0 + 7, 0.75, "#404040", 1, "center", false);
            K.hit(bx + 20, y0 + 4, 6 * CELL - 40, 12, () => { P.renaming = true; RPG.screen.update("boxname", { visible: true, value: d.name }); });
        } else {
            K.button(ctx, "OK", bx + 6 * CELL + 4, y0 + 4, 20, 13, () => { send({ a: "boxname", box: d.box, name: RPG.screen.value("boxname") }); P.renaming = false; RPG.screen.update("boxname", { visible: false }); });
        }
        d.slots.forEach((m, i) => {
            let picked = P.held && P.held.where === "pc" && P.held.box === d.box && P.held.idx === i;
            cell(ctx, bx + (i % 6) * CELL, by + Math.floor(i / 6) * CELL, m, "pc", () => slotClick("pc", i), picked);
        });
        // details of what's hovered or held
        let info = P.hover || (P.held ? P.held.mon : null);
        let ix = x0 + 238, iy = y0 + 20;
        ctx.inset(ix, iy, 104, 150);
        if (info) {
            K.portrait(ctx, "pi" + info.u, info.model, ix + 2, iy + 2, 100, 60, 200);
            ctx.textAt(K.fit(ctx, info.n, 96, 0.75), ix + 4, iy + 64, 0.75, info.sh ? "#FFE066" : "#FFFFFF", 1, "left", true);
            ctx.textAt("Lv. " + info.lv + "  " + info.sn, ix + 4, iy + 73, 0.5, "#DDDDDD", 1, "left", true);
            (info.t || []).forEach((t, i) => K.typeIcon(ctx, t, ix + 4 + i * 14, iy + 80, 12));
            ctx.textAt("HP " + info.hp + "/" + info.mhp, ix + 4, iy + 95, 0.5, "#DDDDDD", 1, "left", true);
            if (info.nat) ctx.textAt("Nature: " + info.nat, ix + 4, iy + 102, 0.5, "#DDDDDD", 1, "left", true);
            if (info.ab) ctx.textAt("Ability: " + info.ab, ix + 4, iy + 109, 0.5, "#DDDDDD", 1, "left", true);
            if (info.iv) ctx.textAt("IVs: " + info.iv.join("/"), ix + 4, iy + 116, 0.5, "#DDDDDD", 1, "left", true);
            (info.mv || []).forEach((mv, i) => ctx.textAt(mv.n, ix + 4 + (i % 2) * 50, iy + 125 + Math.floor(i / 2) * 7, 0.5, K.TYPE_COLOR[mv.t] || "#FFFFFF", 1, "left", true));
        } else ctx.textAt("Hover a Pokemon", ix + 52, iy + 70, 0.5, "#AAAAAA", 1, "center", true);
        // held Pokemon follows the mouse
        if (P.held) K.portrait(ctx, "ph" + P.held.mon.u, P.held.mon.model, ctx.mouseX - 12, ctx.mouseY - 12, 24, 24, 205);
        // actions
        let ay = y0 + H - 24;
        if (P.held) {
            if (P.confirm) K.button(ctx, "&cRelease " + K.fit(ctx, P.held.mon.n, 50) + "?", x0 + 8, ay, 100, 16, () => { send({ a: "release", u: P.held.mon.u }); P.held = null; P.confirm = false; });
            else K.button(ctx, "Release", x0 + 8, ay, 60, 16, () => { P.confirm = true; });
            K.button(ctx, "Summary", x0 + 112, ay, 60, 16, () => { RPG.net.send("rm_ui", { a: "summary", u: P.held.mon.u }); });
        } else ctx.textAt("Click a Pokemon to pick it up, click a slot to put it down.", x0 + 8, ay + 4, 0.5, "#404040", 1, "left", false);
    }
})();
