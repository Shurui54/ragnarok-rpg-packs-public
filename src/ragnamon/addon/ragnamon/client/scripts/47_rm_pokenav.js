// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon (client) - the Poke Navigator (N; Cobblemon's PokeNavScreen layout)
// =====================================================================================
//  Cobblemon's 436 x 250 frame with six tiles in a 3 x 2 grid: Pokemon (the party and summary),
//  the Pokedex, Exit, and filler tiles. Arrow keys and Enter move and pick, as in Cobblemon.
// =====================================================================================
(function () {
    const K = RMC;
    const W = 436, H = 250, TW = 128, TH = 79;
    var N = { sel: 0 };
    K.pokenav = N;
    // the tiles: an icon texture (the pack's) or a filler with a label
    const TILES = [
        { id: "party", tex: "pokenav_pokemon.png", label: "Pokemon" },
        { id: "dex", tex: "pokenav_filler.png", label: "Pokedex" },
        { id: "exit", tex: "pokenav_exit.png", label: "Exit" },
        { id: null, tex: "pokenav_filler.png" }, { id: null, tex: "pokenav_filler.png" }, { id: null, tex: "pokenav_filler.png" }
    ];
    RPG.net.on("rm_open", (d) => {
        if (!d || d.screen !== "pokenav") return;
        N.sel = 0;
        RPG.screen.open({ id: "rm_pokenav", background: "dim", pause: false, closeOnEsc: true, elements: [],
            onRender: render, onMouse: (x, y, b, a) => { if (a === "down") K.click(x, y); },
            onKey: (key, action) => {
                if (action !== "down") return;
                let c = N.sel % 3, r = Math.floor(N.sel / 3);
                if (key === "key.keyboard.left") c = (c + 2) % 3;
                else if (key === "key.keyboard.right") c = (c + 1) % 3;
                else if (key === "key.keyboard.up" || key === "key.keyboard.down") r = 1 - r;
                else if (key === "key.keyboard.enter" || key === "key.keyboard.space") { pick(TILES[N.sel]); return false; }
                else return;
                N.sel = r * 3 + c;
                return false;
            } });
    });
    function pick(t) {
        if (!t || !t.id) return;
        RPG.uiSound("ragnamon:gui.click", 0.6, 1);
        if (t.id === "exit") { RPG.screen.close(); return; }
        RPG.screen.close();
        RPG.net.send("rm_nav", { a: t.id });
    }
    function render(ctx) {
        K.hits.length = 0;
        let x0 = Math.round(ctx.width / 2 - W / 2), y0 = Math.round(ctx.height / 2 - H / 2);
        ctx.image(K.TEX + "pokenav/pokenav_base.png", x0, y0, W, H, 0, 0, 872, 500, 872, 500);
        TILES.forEach((t, i) => {
            let tx = x0 + 16 + (i % 3) * 138, ty = y0 + 16 + Math.floor(i / 3) * 114;
            let hov = K.over(ctx.mouseX, ctx.mouseY, tx, ty, TW, TH);
            if (hov && t.id) N.sel = i;
            ctx.image(K.TEX + "pokenav/" + t.tex, tx, ty, TW, TH, 0, 0, 256, 158, 256, 158);
            if (t.label && t.tex === "pokenav_filler.png") ctx.textAt(t.label, tx + TW / 2, ty + TH / 2 - 4, 1.5, "#FFFFFF", 1, "center", true);
            if (N.sel === i && t.id) ctx.image(K.TEX + "pokenav/pokenav_select.png", tx + 5, ty + 5, 118, 69, 0, 0, 236, 138, 236, 138);
            if (t.label) ctx.textAt(t.label, tx + TW / 2, ty + TH + 4, 1, "#FFFFFF", 1, "center", true);
            if (t.id) K.hit(tx, ty, TW, TH, () => pick(t));
        });
    }
})();
