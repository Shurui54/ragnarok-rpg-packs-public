// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon (client) - the party overlay on the left of the screen (Cobblemon's PartyOverlay)
// =====================================================================================
(function () {
    const K = RMC;
    const SLOT_W = 62, SLOT_H = 30, SPACING = 4, PORTRAIT = 21;
    var P = { party: [], sel: 0, out: null, battle: false, hidden: false };
    K.party = P;

    RPG.net.on("rm_party", (d) => { P.party = d.party || []; P.sel = d.sel || 0; P.out = d.out; P.battle = !!d.battle; });
    RPG.net.on("rm_hud", (d) => { if (d.toggle) P.hidden = !P.hidden; });

    RPG.hud.onRender((ctx) => {
        if (!P.party.length || P.hidden) return;
        let open = RPG.screen.getOpen();
        // like Cobblemon, the party overlay stays hidden while a battle (or another RagnaMon screen) is open
        if (open && open.indexOf("rm_") === 0) return;
        if (!ctx.group("rm_party", "Pokemon party", 0, Math.floor(ctx.height / 2 - (6 * SLOT_H) / 2 - SPACING * 5 / 2), SLOT_W + 8, 6 * (SLOT_H + SPACING))) return;
        let startY = Math.floor(ctx.height / 2 - (6 * SLOT_H) / 2 - (SPACING * 5) / 2);
        P.party.forEach((m, i) => {
            let sx = i === P.sel ? 6 : 0;
            let y = startY + (SLOT_H + SPACING) * i;
            let fainted = m.hp <= 0;
            // portrait behind the frame
            K.portrait(ctx, "hud" + m.u, m.model, sx + 22, y + 2, PORTRAIT, PORTRAIT, 205);
            let tex = fainted ? (i === P.sel ? "party_slot_fainted_active" : "party_slot_fainted") : i === P.sel ? "party_slot_active" : "party_slot";
            ctx.image(K.TEX + "party/" + tex + ".png", sx, y, SLOT_W, SLOT_H, 0, 0, SLOT_W, SLOT_H, SLOT_W, SLOT_H);
            K.small(ctx, "Lv.", sx + 6.5, y + 13.5, "#FFFFFF", "center");
            K.small(ctx, m.lv, sx + 6.5, y + 18, "#FFFFFF", "center");
            K.small(ctx, K.fit(ctx, m.n, 70, 0.5), sx + 2.5, y + 25, m.sh ? "#FFE066" : "#FFFFFF");
            K.genderIcon(ctx, m.g, sx + 40, y + 25);
            let ratio = Math.max(0, m.hp / Math.max(1, m.mhp)), barMax = 18;
            let bh = Math.round(barMax * ratio);
            ctx.rect(sx + 46, y + (barMax - bh) + 5, 2, bh, K.hpColor(ratio));
            if (m.st) ctx.rect(sx + 43, y + 5, 2, 2, K.STATUS_COL[m.st] || "#FFFFFF");
            if (m.u === P.out) ctx.image(K.TEX + "party/party_icon_released.png", sx + 50, y + 2, 8, 6, 0, 0, 24, 17, 24, 17);
            if (m.pevo) ctx.image(K.TEX + "party/party_slot_notification_evolution.png", sx + 56, y + 4, 18, 10, 0, 0, 37, 20, 37, 20);
        });
        ctx.endGroup();
    });
})();
