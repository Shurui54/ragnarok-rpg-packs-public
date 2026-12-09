// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon (client) - the NPC editor (/npcedit; Cobblemon's NPCEditorScreen layout)
// =====================================================================================
//  Name at the top, the NPC's model on the left with its aspects under it, and on the right its
//  class, level and skin with the class's config variables (Cobblemon's ConfigVariableList: a
//  text field per NUMBER / TEXT variable, a toggle per BOOLEAN one, seven to a page). The party
//  sits along the bottom; New party rolls it again; Save sends everything to the server.
// =====================================================================================
(function () {
    const K = RMC;
    const W = 360, H = 220, ROWS = 7;
    var E = { d: null, page: 0, cls: null, skin: null, bools: {} };

    RPG.net.on("rm_open", (d) => {
        if (d.screen !== "npcedit") return;
        E.d = d; E.page = 0; E.cls = d.cls; E.skin = d.skin; E.bools = {};
        d.cfg.forEach((v) => { if (v.type === "BOOLEAN") E.bools[v.n] = v.value === "true" || v.value === "1"; });
        openScreen();
    });
    function rowEls() {
        let d = E.d, els = [];
        d.cfg.forEach((v, i) => {
            if (v.type === "BOOLEAN") return;
            let row = i - E.page * ROWS;
            els.push({ id: "cfg_" + v.n, type: "input", anchor: "center", x: -W / 2 + 230, y: -H / 2 + 58 + row * 15, w: 112, h: 12, maxLength: 256,
                value: v.value, visible: row >= 0 && row < ROWS, tooltip: v.desc ? { title: v.label, lines: [v.desc] } : v.label });
        });
        return els;
    }
    function openScreen() {
        let d = E.d;
        let els = [
            { id: "name", type: "input", anchor: "center", x: -W / 2 + 14, y: -H / 2 + 10, w: 188, h: 12, maxLength: 32, value: d.name, bordered: false },
            { id: "aspects", type: "input", anchor: "center", x: -W / 2 + 15, y: -H / 2 + 158, w: 110, h: 12, maxLength: 72, value: d.aspects, hint: "aspects: a, b", tooltip: "Aspects, comma separated" },
            { id: "cls", type: "dropdown", anchor: "center", x: -W / 2 + 138, y: -H / 2 + 39, w: 112, h: 13, value: d.cls,
                options: d.classes.map((c) => ({ value: c, label: c.replace(/^ragnamon:/, "") })), onChange: (id, v) => { E.cls = v; } },
            { id: "lv", type: "input", anchor: "center", x: -W / 2 + 270, y: -H / 2 + 39, w: 24, h: 13, maxLength: 3, value: String(d.lv), tooltip: "Level" },
            { id: "skin", type: "dropdown", anchor: "center", x: -W / 2 + 298, y: -H / 2 + 39, w: 46, h: 13, value: d.skin,
                options: d.skins.map((s) => ({ value: s, label: s })), onChange: (id, v) => { E.skin = v; } }
        ].concat(rowEls());
        RPG.screen.open({ id: "rm_npcedit", background: "dim", pause: false, closeOnEsc: true, elements: els,
            onRender: render, onMouse: (x, y, b, a) => { if (a === "down") K.click(x, y); } });
    }
    function setPage(n) {
        E.page = n;
        E.d.cfg.forEach((v, i) => { if (v.type !== "BOOLEAN") { let row = i - n * ROWS; RPG.screen.update("cfg_" + v.n, { visible: row >= 0 && row < ROWS, y: -H / 2 + 58 + row * 15 }); } });
    }
    function save(reroll) {
        let d = E.d, cfg = {};
        d.cfg.forEach((v) => { cfg[v.n] = v.type === "BOOLEAN" ? String(!!E.bools[v.n]) : String(RPG.screen.value("cfg_" + v.n)); });
        RPG.net.send("rm_npc", { a: "save", u: d.u, name: String(RPG.screen.value("name") || d.name), aspects: String(RPG.screen.value("aspects") || ""),
            cls: E.cls, lv: parseInt(RPG.screen.value("lv"), 10) || d.lv, skin: E.skin, cfg: cfg, reroll: !!reroll });
        RPG.screen.close();
    }

    function render(ctx) {
        K.hits = [];
        let d = E.d;
        if (!d) return;
        let x0 = Math.round(ctx.width / 2 - W / 2), y0 = Math.round(ctx.height / 2 - H / 2);
        ctx.image(K.TEX + "npc/base.png", x0, y0, W, H, 0, 0, W, H, W, H);
        let id = String(d.eid);
        while (id.length < 12) id = "0" + id;
        ctx.textAt(id, x0 + 348, y0 + 9, 1, "#FFFFFF", 1, "right", true);
        // the NPC itself, turning slowly
        ctx.clip(x0 + 13, y0 + 36, 114, 110);
        ctx.npc("rm_npced_" + (E.skin || d.skin), { skin: skinPath(E.skin || d.skin), slim: /:slim$/.test(E.skin || d.skin) }, x0 + 70, y0 + 140, 52, (RPG.nowMs() / 40) % 360);
        ctx.unclip();
        // config variables (labels; BOOLEAN ones are toggles)
        let total = Math.max(1, Math.ceil(d.cfg.length / ROWS));
        d.cfg.forEach((v, i) => {
            let row = i - E.page * ROWS;
            if (row < 0 || row >= ROWS) return;
            let y = y0 + 58 + row * 15;
            ctx.textAt(K.fit(ctx, v.label, 88, 0.75), x0 + 140, y + 3, 0.75, "#FFFFFF", 1, "left", true);
            if (v.type === "BOOLEAN") K.button(ctx, E.bools[v.n] ? "Yes" : "No", x0 + 230, y, 40, 12, () => { E.bools[v.n] = !E.bools[v.n]; });
        });
        if (total > 1) {
            K.button(ctx, "<", x0 + 296, y0 + 192 - 14, 14, 12, () => setPage(Math.max(0, E.page - 1)), E.page > 0);
            ctx.textAt((E.page + 1) + "/" + total, x0 + 318, y0 + 192 - 12, 0.75, "#FFFFFF", 1, "center", true);
            K.button(ctx, ">", x0 + 328, y0 + 192 - 14, 14, 12, () => setPage(Math.min(total - 1, E.page + 1)), E.page < total - 1);
        }
        // the party along the bottom
        (d.party || []).forEach((m, i) => {
            let px = x0 + 140 + i * 18, py = y0 + 176;
            ctx.slot(px, py, 16);
            K.portrait(ctx, "npced" + m.u, m.model, px + 1, py + 1, 14, 14, 205);
            if (K.over(ctx.mouseX, ctx.mouseY, px, py, 16, 16)) K.small(ctx, m.n + " Lv." + m.lv, px, py - 6, "#FFFFFF");
        });
        if (!(d.party || []).length) K.small(ctx, "No fixed party (a new one each battle)", x0 + 140, y0 + 182, "#FFFFFF");
        K.button(ctx, "New party", x0 + 12, y0 + 199, 70, 16, () => save(true));
        K.button(ctx, "Save", x0 + 348 - 60, y0 + 199, 60, 16, () => save(false));
    }
    function skinPath(s) {
        s = String(s || "steve");
        if (s.indexOf("/") >= 0) return s;
        return "minecraft:textures/entity/player/" + (/:slim$/.test(s) ? "slim" : "wide") + "/" + s.replace(/:slim$/, "") + ".png";
    }
})();
