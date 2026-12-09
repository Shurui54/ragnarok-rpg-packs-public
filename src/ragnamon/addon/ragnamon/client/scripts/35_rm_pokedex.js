// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon (client) - the Pokedex (Cobblemon's PokedexGUI: entry grid on the left, details on the right)
// =====================================================================================
//  The layout follows Cobblemon's 345x207 screen: seen / caught counts in the header, a search bar over a 5-wide
//  grid of 25 px slots, and the info panel with the model on its type platform, then seven tabs (entry, abilities,
//  size, stats, drops, moves, evolutions). What an entry shows depends on knowledge: unknown entries show only their
//  number, seen ones their name, model and size, caught ones everything.
// =====================================================================================
(function () {
    const K = RMC;
    const W = 345, H = 207, SLOT = 25, GAP = 2, COLS = 5, ROWS_VISIBLE = 5;
    const T = K.TEX + "pokedex/";
    const TABS = ["info", "abilities", "size", "stats", "drops", "moves", "evolution_tree"];
    const TAB_TIP = ["Entry", "Abilities", "Size", "Stats", "Drops", "Moves", "Evolutions"];
    const STAT_NAMES = ["HP", "Attack", "Defence", "Sp. Atk", "Sp. Def", "Speed"];
    var D = { rows: [], parts: {}, of: 0, sel: null, info: null, tab: 0, scroll: 0, tabScroll: 0, search: "", filtered: [], spin: 0, wanted: null,
        all: [], regions: [], region: 0 };

    function send(d) { RPG.net.send("rm_ui", d); }

    RPG.net.on("rm_dex", (d) => {
        if (d.part === 0) { D.parts = {}; D.of = d.of; if (d.focus) D.wanted = d.focus; if (d.regions) D.regions = d.regions.map((x) => ({ id: x.id, n: x.n, ids: x.ids ? x.ids.split(",") : [] })); }
        D.parts[d.part] = d.rows;
        if (Object.keys(D.parts).length < D.of) return;
        D.all = [];
        for (let i = 0; i < D.of; i++) String(D.parts[i] || "").split("\n").forEach((line) => {
            if (!line) return;
            let f = line.split("|");
            D.all.push({ id: f[0], n: f[1], dex: f[2] | 0, t: f[3] ? f[3].split(",") : [], k: f[4] | 0 });
        });
        // a focused species outside the chosen regional dex shows the National one
        if (D.wanted && D.region && !regionHas(D.region, D.wanted)) D.region = 0;
        useRegion(D.region);
        let first = D.wanted ? D.rows.find((r) => r.id === D.wanted) : D.rows.find((r) => r.k > 0) || D.rows[0];
        D.wanted = null;
        if (first) select(first, true);
        open();
    });
    RPG.net.on("rm_dexinfo", (d) => {
        if (d.model && !d.fm) MODELS[d.id] = d.model;
        if (D.sel && d.id === D.sel.id) { D.info = d; D.tabScroll = 0; }
    });

    function open() {
        if (RPG.screen.getOpen() === "rm_dex") return;
        RPG.screen.open({ id: "rm_dex", background: "dim", pause: false, referenceHeight: RPG.screenHeight < H + 8 ? H + 8 : 0,
            elements: [{ id: "search", type: "input", anchor: "center", x: -W / 2 + 40, y: -H / 2 + 29, w: 112, h: 9, maxLength: 24, hint: "Search", bordered: false }],
            onRender: render, onMouse: (x, y, b, a) => { if (a === "down") K.click(x, y); }, onScroll: scrolled });
    }
    function scrolled(x, y, delta) {
        let o = origin();
        if (o && x >= o.x + 180) { D.tabScroll = Math.max(0, D.tabScroll - (delta > 0 ? 1 : -1)); return; }
        let maxRow = Math.max(0, Math.ceil(D.filtered.length / COLS) - ROWS_VISIBLE);
        D.scroll = RM_clamp(D.scroll - (delta > 0 ? 1 : -1), 0, maxRow);
    }
    function RM_clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
    var lastOrigin = null;
    function origin() { return lastOrigin; }

    function regionHas(i, id) { let r = D.regions[i]; return !r || !r.ids.length || r.ids.indexOf(id) >= 0; }
    /** Cobblemon's regional dexes: the National list, or a region's species in its own order. */
    function useRegion(i) {
        D.region = D.regions[i] ? i : 0;
        let r = D.regions[D.region];
        if (!r || !r.ids.length) D.rows = D.all;
        else { let by = {}; D.all.forEach((x) => { by[x.id] = x; }); D.rows = r.ids.map((id) => by[id]).filter(Boolean); }
        D.scroll = 0;
        filter();
    }
    RMC.dexRegion = function (i) { useRegion(i); return D.regions[D.region] ? D.regions[D.region].id : "national"; };
    function filter() {
        let q = String(D.search || "").toLowerCase().trim();
        D.filtered = !q ? D.rows : D.rows.filter((r) => String(r.dex) === q || r.k > 0 && r.n.toLowerCase().indexOf(q) >= 0
            || r.k === 2 && r.t.some((t) => t === q));
        let maxRow = Math.max(0, Math.ceil(D.filtered.length / COLS) - ROWS_VISIBLE);
        if (D.scroll > maxRow) D.scroll = maxRow;
    }
    function select(r, scrollTo) {
        D.sel = r; D.info = null; D.tabScroll = 0;
        send({ a: "dexinfo", id: r.id });
        if (scrollTo) {
            let i = D.filtered.indexOf(r);
            if (i >= 0) D.scroll = Math.max(0, Math.min(Math.floor(i / COLS) - 1, Math.ceil(D.filtered.length / COLS) - ROWS_VISIBLE));
        }
    }
    function num(n) { return ("000" + n).slice(-4); }
    /** Splits text into lines that fit w at a scale. */
    function wrap(ctx, text, w, scale) {
        let out = [], line = "";
        String(text || "").split(/\s+/).forEach((word) => {
            let next = line ? line + " " + word : word;
            if (ctx.textWidth(next) * scale > w && line) { out.push(line); line = word; } else line = next;
        });
        if (line) out.push(line);
        return out;
    }

    function render(ctx) {
        K.hits = [];
        let x0 = Math.round(ctx.width / 2 - W / 2), y0 = Math.round(ctx.height / 2 - H / 2);
        lastOrigin = { x: x0, y: y0 };
        let q = RPG.screen.value("search");
        if (q !== undefined && q !== null && String(q) !== D.search) { D.search = String(q); filter(); }
        D.spin = (D.spin + 0.6) % 360;

        ctx.image(T + "pokedex_base_red.png", x0, y0, W, H, 0, 0, W, H, W, H);
        ctx.image(T + "pokedex_screen.png", x0, y0, W, H, 0, 0, W, H, W, H);

        // header: region, seen and caught counts
        let seen = 0, caught = 0;
        D.rows.forEach((r) => { if (r.k > 0) seen++; if (r.k === 2) caught++; });
        ctx.image(T + "globe_icon.png", x0 + 26, y0 + 15, 7, 7, 0, 0, 14, 14, 14, 14);
        let rname = D.regions[D.region] ? D.regions[D.region].n : "National";
        ctx.textAt(rname + (D.regions.length > 1 ? "  \u25B8" : ""), x0 + 36, y0 + 15, 0.5, "#FFFFFF", 1, "left", true);
        // clicking the region name moves to the next regional dex (right-click / shift: back)
        if (D.regions.length > 1) K.hit(x0 + 24, y0 + 13, 70, 11, () => { useRegion((D.region + 1) % D.regions.length); if (D.filtered.length) select(D.filtered[0], true); });
        ctx.image(T + "caught_seen_icon.png", x0 + 252, y0 + 15, 7, 7, 0, 0, 14, 14, 14, 28);
        ctx.textAt(String(seen), x0 + 262, y0 + 15, 0.5, "#FFFFFF", 1, "left", true);
        ctx.image(T + "caught_seen_icon.png", x0 + 290, y0 + 15, 7, 7, 0, 14, 14, 14, 14, 28);
        ctx.textAt(String(caught), x0 + 300, y0 + 15, 0.5, "#FFFFFF", 1, "left", true);

        // search bar
        ctx.image(T + "pokedex_screen_bar_search.png", x0 + 26, y0 + 28, 139, 11, 0, 0, 139, 11, 139, 11);
        ctx.image(T + "search_icon.png", x0 + 28, y0 + 29.5, 7, 7, 0, 0, 14, 14, 14, 14);

        grid(ctx, x0 + 26, y0 + 39);

        // footer: what is selected
        ctx.image(T + "pokedex_screen_bar_category.png", x0 + 26, y0 + 180, 139, 11, 0, 0, 139, 11, 139, 11);
        ctx.textAt(D.filtered.length + " of " + D.rows.length + " entries", x0 + 30, y0 + 182.5, 0.5, "#FFFFFF", 1, "left", true);

        infoPanel(ctx, x0 + 180, y0 + 28);
        tabs(ctx, x0, y0);
    }

    function grid(ctx, gx, gy) {
        ctx.clip(gx, gy, 139, 141);
        let start = D.scroll * COLS, hover = null;
        askModels(D.filtered.slice(start, start + COLS * (ROWS_VISIBLE + 1)));
        for (let i = start; i < Math.min(D.filtered.length, start + COLS * (ROWS_VISIBLE + 1)); i++) {
            let r = D.filtered[i], c = (i - start) % COLS, row = Math.floor((i - start) / COLS);
            let x = gx + 1 + c * (SLOT + GAP), y = gy + 2 + row * (SLOT + GAP);
            ctx.image(T + "pokedex_slot.png", x, y, SLOT, SLOT, 0, 0, SLOT, SLOT, SLOT, SLOT);
            let isSel = D.sel && D.sel.id === r.id;
            let hov = K.over(ctx.mouseX, ctx.mouseY, x, y, SLOT, SLOT) && ctx.mouseY < gy + 141;
            if (r.k > 0) {
                if (D.sel && D.sel.id === r.id && D.info && D.info.model) K.portrait(ctx, "dxs" + r.id, D.info.model, x + 2, y + 2, SLOT - 4, SLOT - 4, 205);
                else slotModel(ctx, r, x, y);
            } else ctx.image(T + "pokedex_slot_unknown.png", x + 8.5, y + 7.5, 8, 10, 0, 0, 8, 10, 8, 10);
            if (r.k === 2) ctx.image(T + "caught_icon_small.png", x + SLOT - 7, y + 1.5, 5.5, 5.5, 0, 0, 11, 11, 11, 11);
            ctx.textAt(num(r.dex), x + 2, y + 2, 0.5, "#FFFFFF", 1, "left", true);
            if (isSel || hov) ctx.image(T + "slot_select.png", x, y, SLOT, SLOT, 0, hov && !isSel ? 25 : 0, SLOT, SLOT, SLOT, 50);
            if (hov) hover = r;
            if (y + SLOT > gy && y < gy + 141) K.hit(x, Math.max(y, gy), SLOT, Math.min(y + SLOT, gy + 141) - Math.max(y, gy), () => select(r, false));
        }
        ctx.unclip();
        // scroll bar
        let rowsAll = Math.ceil(D.filtered.length / COLS);
        if (rowsAll > ROWS_VISIBLE) {
            let th = Math.max(10, 141 * ROWS_VISIBLE / rowsAll), ty = gy + (141 - th) * D.scroll / Math.max(1, rowsAll - ROWS_VISIBLE);
            ctx.fill(gx + 137, gy, 2, 141, "#000000", 0.25);
            ctx.fill(gx + 137, ty, 2, th, "#FFFFFF", 0.7);
        }
        if (!D.rows.length) ctx.textAt("Loading...", gx + 70, gy + 60, 0.75, "#FFFFFF", 1, "center", true);
        return hover;
    }

    // models of the slots: the list does not carry them, so the client keeps the ones it has been shown
    var MODELS = {}, ASKED = {};
    RPG.net.on("rm_dexmodels", (d) => { Object.keys(d.models || {}).forEach((id) => { MODELS[id] = d.models[id]; }); });
    /** Asks for the models of the seen entries on screen that the client does not have yet (at most 30 at a time). */
    function askModels(list) {
        let want = list.filter((r) => r.k > 0 && !MODELS[r.id] && !ASKED[r.id]).slice(0, 30).map((r) => r.id);
        if (!want.length) return;
        want.forEach((id) => { ASKED[id] = true; });
        send({ a: "dexmodels", ids: want });
    }
    function slotModel(ctx, r, x, y) {
        let m = MODELS[r.id];
        if (m) K.portrait(ctx, "dxs" + r.id, m, x + 2, y + 2, SLOT - 4, SLOT - 4, 205);
        else ctx.textAt(K.fit(ctx, r.n, 40, 0.5), x + SLOT / 2, y + 15, 0.5, "#FFFFFF", 0.9, "center", true);
    }

    function infoPanel(ctx, px, py) {
        ctx.image(T + "pokedex_screen_info_overlay.png", px, py, 139, 163, 0, 0, 139, 163, 139, 163);
        let r = D.sel, d = D.info;
        if (!r) return;
        // name bar
        ctx.textAt(num(r.dex), px + 3, py + 3, 0.75, "#FFFFFF", 1, "left", true);
        ctx.textAt(K.fit(ctx, d ? d.n + (d.fm && d.fn ? " (" + d.fn + ")" : "") : r.k ? r.n : "???", 100, 0.75), px + 26, py + 3, 0.75, "#303030", 1, "left", false);
        // viewport, poke ball backdrop and platform
        ctx.image(T + "pokedex_screen_info_viewport.png", px, py + 24, 139, 70, 0, 0, 139, 70, 139, 70);
        ctx.image(T + "pokedex_screen_poke_ball.png", px + 15, py + 25, 109, 68, 0, 20, 109, 68, 109, 1744);
        ctx.image(T + "platform_base.png", px + 13, py + 69, 113, 24, 0, 0, 113, 24, 113, 30);
        let k = d ? d.k : r.k, types = d ? d.t || [] : r.k === 2 ? r.t : [];
        if (k === 2 && types.length) ctx.image(T + "platform_base_" + types[0] + ".png", px + 13, py + 66, 113, 27, 0, 0, 113, 27, 113, 30);
        ctx.image(T + "platform_shadow.png", px + 23.5, py + 76.5, 45, 10, 0, 0, 90, 20, 90, 20);
        if (d && d.model) {
            let shiny = D.shiny && d.shinyModel, mdl = shiny ? d.shinyModel : d.model;
            ctx.clip(px + 1, py + 25, 137, 68);
            K.model(ctx, "dxi" + r.id + (d.fm || "") + (shiny ? "s" : ""), mdl, px + 70, py + 84, K.fitPx(mdl, 58), 200 + Math.sin(D.spin * Math.PI / 180) * 25);
            ctx.unclip();
            // Cobblemon's viewport buttons: the shiny look (once caught) and the cry
            if (d.shinyModel) {
                let hov = K.over(ctx.mouseX, ctx.mouseY, px + 3, py + 81, 10, 10);
                ctx.image(T + "button_shiny.png", px + 3, py + 81, 10, 10, 0, D.shiny || hov ? 20 : 0, 20, 20, 20, 40);
                K.hit(px + 3, py + 81, 10, 10, () => { D.shiny = !D.shiny; RPG.uiSound("ragnamon:item.pokedex.click_short", 0.6, 1); });
            }
            let shov = K.over(ctx.mouseX, ctx.mouseY, px + 125, py + 81, 11, 10);
            ctx.image(T + "button_sound.png", px + 125, py + 81, 11, 10, shov ? 22 : 0, 0, 22, 20, 44, 20);
            K.hit(px + 125, py + 81, 11, 10, () => RPG.uiSound("ragnamon:pokemon." + r.id + ".cry", 0.8, 1));
        } else ctx.image(T + "platform_unknown.png", px + 50.5, py + 33, 39, 45, 0, 0, 390, 444, 390, 444);
        // type bar
        ctx.image(T + (types.length > 1 ? "type_bar_double.png" : "type_bar.png"), px, py + 14, 139, 25, 0, 0, 139, 25, 139, 25);
        types.forEach((t, i) => K.typeIcon(ctx, t, px + 3 + i * 18, py + 17, 16));
        // forms (Cobblemon's form arrows)
        if (d && d.forms && d.forms.length) {
            let all = [{ id: null, n: "Normal" }].concat(d.forms), at = Math.max(0, all.findIndex((f) => (f.id || null) === (d.fm || null)));
            let label = at > 0 ? all[at].n : "Normal";
            ctx.textAt(K.fit(ctx, label, 70, 0.5), px + 126, py + 29, 0.5, "#FFFFFF", 1, "right", true);
            K.button(ctx, "<", px + 2, py + 27, 9, 9, () => send({ a: "dexinfo", id: r.id, fm: all[(at + all.length - 1) % all.length].id }));
            K.button(ctx, ">", px + 128, py + 27, 9, 9, () => send({ a: "dexinfo", id: r.id, fm: all[(at + 1) % all.length].id }));
        }
        // tab content
        tabBody(ctx, px + 2, py + 107, 135, 42, r, d);
    }

    function tabBody(ctx, x, y, w, h, r, d) {
        let lines = [];
        let tab = TABS[D.tab], k = d ? d.k : r.k;
        if (!k) lines = ["Not yet seen."];
        else if (!d) lines = ["..."];
        else if (tab === "size") {
            let m = (d.ht || 0) / 10, kg = (d.wt || 0) / 10;
            lines = ["Height: " + m.toFixed(1) + " m", "Weight: " + kg.toFixed(1) + " kg"];
            drawSize(ctx, x, y, w, h, d);
            return;
        } else if (k < 2) lines = ["Catch this Pokemon to learn more about it."];
        else if (tab === "info") lines = wrap(ctx, d.desc || "No entry.", w - 4, 0.5);
        else if (tab === "abilities") (d.ab || []).forEach((a) => { lines.push("&f" + a.n + (a.h ? " &7(hidden)" : "")); wrap(ctx, a.d, w - 8, 0.5).forEach((l) => lines.push("  &7" + l)); });
        else if (tab === "stats") { statBars(ctx, x, y, w, d); return; }
        else if (tab === "drops") lines = (d.drops || []).length ? d.drops.map((e) => (e.q ? e.q + "x " : "") + nice(e.i) + (e.p ? "  (" + e.p + "%)" : "")) : ["No drops."];
        else if (tab === "moves") lines = (d.lv || []).map((e) => "Lv " + e[0] + "  " + e[1]);
        else if (tab === "evolution_tree") { if (d.pre) lines.push("&7Evolves from &f" + d.pre); (d.evo || []).forEach((e) => wrap(ctx, "> " + e, w - 4, 0.5).forEach((l) => lines.push(l))); if (!lines.length) lines.push("Does not evolve."); }
        let max = Math.floor(h / 6);
        if (D.tabScroll > Math.max(0, lines.length - max)) D.tabScroll = Math.max(0, lines.length - max);
        lines.slice(D.tabScroll, D.tabScroll + max).forEach((l, i) => colored(ctx, l, x + 2, y + 1 + i * 6));
        if (lines.length > max) ctx.textAt((D.tabScroll + max < lines.length ? "v" : "^"), x + w - 3, y + h - 6, 0.5, "#AAAAAA", 1, "right", false);
    }
    function nice(id) { return String(id).replace(/^.*:/, "").replace(/_/g, " ").replace(/\b[a-z]/g, (c) => c.toUpperCase()); }
    function colored(ctx, line, x, y) {
        let col = "#FFFFFF";
        let m = /^(\s*)&([0-9a-f])/.exec(line);
        if (m) { col = { f: "#FFFFFF", "7": "#AAAAAA", e: "#FFE066", a: "#55FF55" }[m[2]] || "#FFFFFF"; line = m[1] + line.slice(m[0].length); }
        ctx.textAt(line, x, y, 0.5, col, 1, "left", true);
    }
    function statBars(ctx, x, y, w, d) {
        let bs = d.bs || [0, 0, 0, 0, 0, 0], total = 0;
        bs.forEach((v, i) => {
            total += v;
            let yy = y + 1 + i * 6;
            ctx.textAt(STAT_NAMES[i], x + 2, yy, 0.5, "#FFFFFF", 1, "left", true);
            ctx.textAt(String(v), x + 46, yy, 0.5, "#FFFFFF", 1, "right", true);
            ctx.fill(x + 49, yy + 0.5, 80, 3, "#000000", 0.35);
            ctx.fill(x + 49, yy + 0.5, 80 * Math.min(1, v / 200), 3, K.hpColor(Math.min(1, v / 150)), 1);
        });
        ctx.textAt("Total " + total, x + w - 2, y + 37, 0.5, "#DDDDDD", 1, "right", true);
    }
    /** Cobblemon's size tab: the Pokemon beside a player outline on a grid. */
    function drawSize(ctx, x, y, w, h, d) {
        ctx.image(T + "height_grid.png", x - 1, y, 137, 42, 0, 0, 137, 42, 137, 42);
        let m = (d.ht || 0) / 10, scale = 34 / Math.max(1.8, m);
        let ph = 1.8 * scale, mh = Math.max(2, m * scale);
        ctx.fill(x + 20, y + 40 - ph, 6, ph, "#3A3A3A", 0.8);
        ctx.fill(x + 21.5, y + 40 - ph - 0.1, 3, 3, "#3A3A3A", 0.8);
        ctx.fill(x + 40, y + 40 - mh, Math.max(4, mh * 0.6), mh, K.TYPE_COLOR[(d.t || [])[0]] || "#9E9E9E", 0.8);
        ctx.textAt(m.toFixed(1) + " m", x + w - 2, y + 2, 0.5, "#FFFFFF", 1, "right", true);
        ctx.textAt(((d.wt || 0) / 10).toFixed(1) + " kg", x + w - 2, y + 9, 0.5, "#FFFFFF", 1, "right", true);
        ctx.textAt("You: 1.8 m", x + w - 2, y + 16, 0.5, "#AAAAAA", 1, "right", true);
    }

    function tabs(ctx, x0, y0) {
        let between = (W / 2 - 18.5 * 2) / TABS.length;
        TABS.forEach((t, i) => {
            let tx = x0 + W / 2 + 18.5 + i * between, ty = y0 + 181.5;
            let hov = K.over(ctx.mouseX, ctx.mouseY, tx, ty, 8, 8);
            ctx.image(T + "tab_" + t + ".png", tx, ty, 8, 8, 0, hov || i === D.tab ? 16 : 0, 16, 16, 16, 32);
            K.hit(tx - 1, ty - 1, 10, 10, () => { D.tab = i; D.tabScroll = 0; });
            if (hov) ctx.textAt(TAB_TIP[i], tx + 4, ty - 7, 0.5, "#FFFFFF", 1, "center", true);
        });
        let ax = x0 + W / 2 + 19.5 + D.tab * between;
        ctx.image(T + "select_arrow.png", ax - 2, y0 + 177, 6, 3, 0, 0, 12, 6, 12, 6);
    }

    RMC.dexDebug = function () { return { region: D.regions[D.region] ? D.regions[D.region].id : "national", rows: D.rows.length, filtered: D.filtered.length, sel: D.sel ? D.sel.id : null, info: !!D.info, tab: TABS[D.tab] }; };
    RMC.dexTab = function (i) { D.tab = i | 0; };
})();
