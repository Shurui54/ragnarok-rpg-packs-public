// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon (client) - shared drawing pieces: Cobblemon's GUI textures, type icons, portraits
// =====================================================================================
var RMC = typeof RMC !== "undefined" && RMC ? RMC : {};
(function () {
    const K = RMC;
    K.TEX = "ragnamon:textures/gui/";
    K.TYPES = ["normal", "fire", "water", "grass", "electric", "ice", "fighting", "poison", "ground", "flying", "psychic", "bug", "rock", "ghost", "dragon", "dark", "steel", "fairy"];
    K.TYPE_COLOR = { normal: "#E8E8DA", fire: "#FF6E21", water: "#3FA5FF", grass: "#62D14F", electric: "#FFD314", ice: "#54F2F2",
        fighting: "#EF565D", poison: "#D651FF", ground: "#F4A453", flying: "#B8B2FF", psychic: "#FF5E9E", bug: "#D3D319",
        rock: "#B7A16E", ghost: "#9C80F7", dragon: "#7580FF", dark: "#587DA0", steel: "#ABD1F4", fairy: "#FF7FE5" };
    K.STATUS = { brn: "BRN", par: "PAR", psn: "PSN", tox: "TOX", slp: "SLP", frz: "FRZ" };
    K.STATUS_COL = { brn: "#FF6E21", par: "#FFD314", psn: "#D651FF", tox: "#9C3FBF", slp: "#9E9E9E", frz: "#54F2F2" };

    K.typeName = (t) => t ? t.charAt(0).toUpperCase() + t.slice(1) : "";
    K.over = (mx, my, x, y, w, h) => mx >= x && mx < x + w && my >= y && my < y + h;
    K.fit = function (ctx, text, w, scale) {
        text = String(text); scale = scale || 1;
        if (ctx.textWidth(text) * scale <= w) return text;
        while (text.length > 1 && ctx.textWidth(text + "...") * scale > w) text = text.substring(0, text.length - 1);
        return text + "...";
    };
    /** Cobblemon's 36px type icon at half size (18 px). */
    K.typeIcon = function (ctx, type, x, y, size) {
        let i = K.TYPES.indexOf(type);
        if (i < 0) return;
        size = size || 18;
        ctx.image(K.TEX + "types.png", x, y, size, size, i * 36, 0, 36, 36, 648, 36);
    };
    K.categoryIcon = function (ctx, c, x, y) {
        let i = c === "P" ? 0 : c === "S" ? 1 : 2;
        ctx.image(K.TEX + "categories.png", x, y, 12, 8, 0, i * 16, 24, 16, 24, 48);
    };
    /** Cobblemon's depletable bar colours: green to yellow to red. */
    K.hpColor = function (ratio) {
        let r = Math.min(1, 2 * (1 - ratio)), g = Math.min(1, 2 * ratio);
        let hx = (v) => { let s = Math.round(v * 255).toString(16); return s.length < 2 ? "0" + s : s; };
        return "#FF" + hx(r * 0.8) + hx(g * 0.8) + hx(0.27);
    };
    K.statusTag = function (ctx, st, x, y) {
        if (!st) return;
        ctx.image(K.TEX + "battle/battle_status_" + st + ".png", x, y, 37, 3.5, 0, 0, 74, 7, 74, 7);
    };
    /** A Pokemon's model (Cobblemon's GeckoLib model) with its feet at (x, y), turned to rot degrees: 180 faces the
     *  viewer (like the screen entity element; 200 is a little to the side). The canvas's own angle has 0 facing the
     *  viewer, so every screen, HUD and battle portrait goes through this one conversion. */
    K.model = function (ctx, key, model, x, y, px, rot) {
        if (!model || !model.geo) return;
        try { ctx.npc("rm_" + key, { model: "geo", geo: model.geo, scale: 1 }, x, y, px, (rot === undefined ? 200 : rot) - 180); } catch (e) {}
    };
    /**
     * Pixels per block so a Pokemon fits a box of size px. Screens draw the model at its own size (no base scale), so
     * this goes by the model's bind-pose bounds (bb: [half width, top, bottom] in blocks, from the data generator) and
     * the unscaled hitbox: the height, and the width capped (long bodies like Onix's lie flat in the bind pose and curl
     * up when animated), so wings and big bodies stay inside the tile.
     */
    K.fitPx = function (model, px) {
        if (!model) return px;
        let hb = model.hb || [1, 1], bb = model.bb;
        let h = Math.max(hb[1], bb ? bb[1] - Math.min(0, bb[2]) : 0);
        let hw = Math.min(bb ? bb[0] : hb[0] / 2, h * 1.1);
        return px / Math.max(0.5, h * 1.08, hw * 1.7);
    };
    /** A portrait: the model fitted into a box, clipped. */
    K.portrait = function (ctx, key, model, x, y, w, h, rot) {
        ctx.clip(x, y, w, h);
        let px = K.fitPx(model, Math.min(w, h) * 0.95);
        K.model(ctx, key, model, x + w / 2, y + h - 1, px, rot);
        ctx.unclip();
    };
    K.genderIcon = function (ctx, g, x, y) {
        if (g === "M") ctx.image(K.TEX + "party/party_gender_male.png", x, y, 5, 7, 0, 0, 5, 7, 5, 7);
        else if (g === "F") ctx.image(K.TEX + "party/party_gender_female.png", x, y, 5, 7, 0, 0, 5, 7, 5, 7);
    };
    K.small = function (ctx, text, x, y, color, align) { ctx.textAt(String(text), x, y, 0.5, color || "#FFFFFF", 1, align || "left", true); };

    // click areas registered while drawing
    K.hits = [];
    K.hit = function (x, y, w, h, fn) { K.hits.push({ x: x, y: y, w: w, h: h, fn: fn }); };
    K.click = function (mx, my) {
        for (let i = K.hits.length - 1; i >= 0; i--) { let h = K.hits[i]; if (h.fn && K.over(mx, my, h.x, h.y, h.w, h.h)) { h.fn(); return true; } }
        return false;
    };
    K.button = function (ctx, label, x, y, w, h, fn, enabled) {
        ctx.button(K.fit(ctx, label, w - 6), x, y, w, h, enabled !== false);
        if (enabled !== false) K.hit(x, y, w, h, fn);
    };
})();
