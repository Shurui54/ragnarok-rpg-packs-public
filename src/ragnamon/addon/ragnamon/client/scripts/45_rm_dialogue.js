// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon (client) - the dialogue screen (Cobblemon's DialogueScreen and its widgets)
// =====================================================================================
//  The box (196 x 74) sits a little above the middle of the screen with the speaker's name on
//  top and the portrait beside it (left or right as the page says, with the arrow towards the
//  box), the options below it (side by side, 96 wide, or one per row, 196 wide), a text field for
//  text input and the timer bar under the box while a page has a deadline. Clicking the box moves
//  on when the page has no choice to make. Escape tells the server (the dialogue's escape action).
// =====================================================================================
(function () {
    const K = RMC;
    const BOX_W = 196, BOX_H = 74, PORT_W = 38, PORT_H = 36, NAME_H = 17, OPT_H = 21, OPT_NARROW = 96, OPT_WIDE = 196, LINE_W = 168, LINE_H = 12;
    const D = K.TEX + "dialogue/";
    var S = { d: null, opened: 0, waiting: false };
    K.dialogue = S;

    function send(m) { m.page = S.d ? S.d.page : 0; RPG.net.send("rm_dialogue", m); S.waiting = true; S.sentAt = RPG.nowMs(); }
    RPG.net.on("rm_dialogue", (d) => {
        if (!d) return;
        if (d.close) { S.d = null; if (RPG.screen.getOpen() === "rm_dialogue") RPG.screen.close(); return; }
        S.d = d; S.opened = RPG.nowMs(); S.waiting = false;
        let input = d.input && d.input.kind === "text";
        if (RPG.screen.getOpen() !== "rm_dialogue") open(input);
        else RPG.screen.update("text", { visible: input, value: "" });
    });
    function open(input) {
        RPG.screen.open({ id: "rm_dialogue", background: "none", pause: false, closeOnEsc: true,
            elements: [{ id: "text", type: "input", anchor: "center", x: -BOX_W / 2 + 4, y: -BOX_H / 2 - 30 + BOX_H + 7 + 6, w: BOX_W - 8, h: 10, maxLength: 64, visible: !!input, bordered: false, autofocus: true }],
            onRender: render, onMouse: (x, y, b, a) => { if (a === "down") K.click(x, y); return true; },
            onKey: (key, action) => { if (action === "down" && (key === "key.keyboard.enter" || key === "key.keyboard.keypad.enter") && S.d && S.d.input && S.d.input.kind === "text") { submitText(); return false; } },
            onClose: () => { if (S.d) { RPG.net.send("rm_dialogue", { a: "escape", page: S.d.page }); S.d = null; } } });
    }
    function submitText() { if (S.waiting) return; send({ a: "text", value: String(RPG.screen.value("text") || "") }); }

    function wrap(ctx, text, w) {
        let out = [];
        String(text).split("\n").forEach((para) => {
            let line = "";
            para.split(" ").forEach((word) => {
                let t = line ? line + " " + word : word;
                if (ctx.textWidth(t) > w && line) { out.push(line); line = word; } else line = t;
            });
            out.push(line);
        });
        return out;
    }
    function face(ctx, f, x, y) {
        ctx.image(D + "dialogue_portrait_background.png", x, y, PORT_W, PORT_H, 0, 0, PORT_W, PORT_H, PORT_W, PORT_H);
        ctx.clip(x + 3, y + 3, PORT_W - 6, PORT_H - 6);
        let cx = x + PORT_W / 2, rot = f.left ? 205 : 155;
        if (f.face === "player") ctx.player(cx, y + 3 + 15, 0, rot - 180, { still: true, anchor: "head", headSize: 18 });
        else if (f.face === "npc") ctx.npc("rm_dlg_" + f.skin, { skin: f.skin, slim: /\/slim\//.test(f.skin) }, cx, y + 3 + 52 * 1.95 - 6, 52, rot - 180);
        else if (f.face === "mon" && f.model) K.portrait(ctx, "dlg", f.model, x + 3, y + 3, PORT_W - 6, PORT_H - 4, rot);
        ctx.unclip();
        ctx.image(D + (f.left ? "dialogue_portrait_left.png" : "dialogue_portrait_right.png"), x, y, PORT_W, PORT_H, 0, 0, PORT_W, PORT_H, PORT_W, PORT_H);
        // the little arrow pointing at the box (Cobblemon draws it from the box texture's right edge)
        ctx.image(D + "dialogue_box.png", x + (f.left ? PORT_W - 6 : 0), y + PORT_H - 6, 6, 11, BOX_W, f.left ? 11 : 0, 6, 11, 208, 74);
    }

    function render(ctx) {
        K.hits = [];
        let d = S.d;
        if (!d) return;
        // an answer that changed nothing on the server leaves the page as it was: take input again
        if (S.waiting && RPG.nowMs() - S.sentAt > 1000) S.waiting = false;
        let cx = ctx.width / 2, boxY = Math.round(ctx.height / 2 - BOX_H / 2 - 30), boxX = Math.round(cx - BOX_W / 2);
        let inp = d.input || { kind: "next" };
        // the box and its lines
        ctx.image(d.bg || D + "dialogue_box.png", boxX, boxY, BOX_W, BOX_H, 0, 0, BOX_W, BOX_H, 208, 74);
        let lines = [];
        (d.lines || []).forEach((l) => { lines = lines.concat(wrap(ctx, l, LINE_W)); });
        ctx.clip(boxX, boxY + 1, BOX_W - 1, BOX_H - 2);
        lines.forEach((l, i) => ctx.textAt(l, boxX + 14, boxY + 6 + i * LINE_H, 1, d.color || "#FFFFFF", 1, "left", true));
        ctx.unclip();
        if (d.name) {
            ctx.image(D + "dialogue_name.png", boxX, boxY - NAME_H + 1, BOX_W, NAME_H, 0, 0, BOX_W, NAME_H, BOX_W, NAME_H);
            ctx.textAt(d.name, cx, boxY - NAME_H + 6, 1, "#FFFFFF", 1, "center", true);
        }
        if (d.face) face(ctx, d.face, d.face.left ? boxX - PORT_W + 1 : boxX + BOX_W - 1, boxY - NAME_H + 1);
        let skip = inp.kind === "next" || (inp.kind === "auto" && inp.skip !== false);
        if (skip) {
            if (Math.floor(RPG.nowMs() / 500) % 2 === 0 && !S.waiting) ctx.textAt("▼", boxX + BOX_W - 14, boxY + BOX_H - 13, 0.75, "#FFFFFF", 0.9, "left", true);
            K.hit(boxX, boxY, BOX_W, BOX_H, () => { if (!S.waiting) { send({ a: "next" }); RPG.uiSound("ragnamon:gui.click", 0.6, 1); } });
        }
        // the timer bar under the box
        if (inp.deadline && inp.timer !== false) {
            let left = Math.max(0, 1 - (RPG.nowMs() - S.opened) / (inp.deadline * 1000));
            ctx.image(D + "dialogue_timer_bar.png", Math.round(cx - 93), boxY + BOX_H - 1, Math.round(186 * left), 4, 0, 0, Math.round(186 * left), 4, 186, 4);
        }
        let optY = boxY + BOX_H + 7;
        if (inp.kind === "option") {
            let opts = inp.options || [], vertical = !!inp.vertical;
            let hs = vertical ? 0 : 4 + OPT_NARROW, vs = vertical ? 4 + OPT_H : 0, start = cx - ((opts.length - 1) * hs) / 2;
            opts.forEach((o, i) => {
                let w = vertical ? OPT_WIDE : OPT_NARROW, x = Math.round(start + i * hs - w / 2), y = optY + i * vs;
                let hov = o.ok && K.over(ctx.mouseX, ctx.mouseY, x, y, w, OPT_H);
                ctx.image(D + (vertical ? "dialogue_button_full.png" : "dialogue_button.png"), x, y, w, OPT_H, 0, o.ok ? (hov ? OPT_H : 0) : OPT_H * 2, w, OPT_H, w, OPT_H * 3);
                ctx.textAt(K.fit(ctx, o.text, w - 8), x + w / 2, y + OPT_H / 2 - 3, 1, o.ok ? "#FFFFFF" : "#8D8D8D", 1, "center", true);
                if (o.ok) K.hit(x, y, w, OPT_H, () => { if (!S.waiting) { send({ a: "option", value: o.value }); RPG.uiSound("ragnamon:gui.click", 0.6, 1); } });
            });
        } else if (inp.kind === "text") {
            ctx.image(D + "dialogue_text_input.png", boxX, optY, BOX_W, 21, 0, 0, BOX_W, 21, BOX_W, 21);
        }
    }
    K.dialogueDebug = () => ({ open: RPG.screen.getOpen(), page: S.d ? S.d.page : -1, name: S.d ? S.d.name : null, lines: S.d ? S.d.lines : [], input: S.d ? S.d.input : null });
})();
