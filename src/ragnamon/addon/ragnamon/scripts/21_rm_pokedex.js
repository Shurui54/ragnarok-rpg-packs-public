// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - the Pokedex items and scanner (Cobblemon's PokedexItem)
// =====================================================================================
//  Cobblemon's seven Pokedex colours with its recipe (iron, copper, an apricorn of the colour and
//  a screen material) and the ragnamonpack's models. Right-click opens the Pokedex; right-click
//  while looking at a Pokemon (12 blocks) scans it: hold your aim on it for a second and it is
//  registered as seen and its entry opens, as Cobblemon's scanner does.
// =====================================================================================

RM.pokedexItem = {};
(function () {
    const D = RM.pokedexItem;
    D.COLORS = ["red", "yellow", "green", "blue", "pink", "black", "white"];
    const APRICORN = { red: "red", yellow: "yellow", green: "green", blue: "blue", pink: "pink", black: "black", white: "white" };
    const SCANS = {};
    D.ids = {};
    D.HELD = !!(RPG.platform && RPG.platform.has && RPG.platform.has("moreUseAnims"));
    D.COLORS.forEach((c) => {
        let name = "rm_pokedex_" + c;
        // Cobblemon's PokedexItem: held up like a horn for as long as the button is held (scanning what it is aimed at);
        // let go without a scan and the Pokedex opens. An engine without that animation keeps the instant use.
        let def = { name: "Pokedex", lore: "&7Right-click: open. Hold it on a Pokemon: scan it.", model: "ragnamon:rpg/item/pokedexes/pokedex_" + c,
            tab: "RagnaMon", maxStack: 1, type: "consumable", consume: false, useTime: 0, onUse: (p) => { D.use(p); return false; } };
        if (D.HELD) { delete def.onUse; Object.assign(def, { useTime: 72000, useAnim: "horn", onReleaseUsing: (p) => D.release(p) }); }
        let ref = RPG.items.define(name, def);
        D.ids[c] = "ragnarok_rpg:" + (RPG.items.id(name) || ref);
        RM.ITEM_IDS["pokedex_" + c] = D.ids[c];
    });
    try { RPG.tags.add("item", "ragnamon:pokedex_screen", [RM.ITEM_IDS.bright_powder, "minecraft:glow_ink_sac", "minecraft:redstone", "minecraft:glowstone_dust", "minecraft:blaze_powder", "minecraft:prismarine_crystals", "minecraft:amethyst_shard"].filter(Boolean)); } catch (e) { RPG.log("[RagnaMon] pokedex tag: " + e); }
    D.COLORS.forEach((c) => RM.RECIPES.push({ k: "shaped", id: "pokedex_" + c, p: ["IAC", "ISI", "IAC"],
        keys: { S: "#rm:pokedex_screen", C: "#c:ingots/copper", I: "#c:ingots/iron", A: "rm:" + APRICORN[c] + "_apricorn" }, r: { id: "rm:pokedex_" + c, count: 1 } }));

    /** The Pokemon a player aims at, or null. */
    function aimed(p) {
        let r = p.raycast(12, { entities: true, blocks: true });
        return r && r.hit === "entity" && r.entity && RM.world.isPokemon(r.entity) ? r.entity : null;
    }
    D.use = function (p) {
        let e = aimed(p);
        if (!e) { p.playSound("ragnamon:item.pokedex.open", 0.6, 1); RM.ui.openDex(p); return; }
        let s = SCANS[p.uuid];
        if (s && s.e === e.uuid) return;
        SCANS[p.uuid] = { e: e.uuid, t: 0 };
        p.playSound("ragnamon:item.pokedex.scan_open", 0.6, 1);
        p.actionbar("&bScanning...");
        let step = () => {
            let cur = SCANS[p.uuid];
            if (!cur || cur.e !== e.uuid) return;
            let now = aimed(p);
            if (!now || now.uuid !== e.uuid) { delete SCANS[p.uuid]; p.actionbar("&7Scan interrupted."); return; }
            if (++cur.t < 4) { p.actionbar("&bScanning" + ".".repeat(cur.t + 1)); RPG.schedule(5, step); return; }
            delete SCANS[p.uuid];
            let mon = e.getVar("rm", null);
            if (!mon) return;
            let first = !RM.store.dex(p)[mon.sp];
            RM.store.see(p, mon.sp);
            p.playSound(first ? "ragnamon:item.pokedex.scan_register_pokemon" : "ragnamon:item.pokedex.scan_detail", 0.7, 1);
            p.actionbar("&a" + RM.mon.name(mon) + (first ? " &7registered in your Pokedex!" : " &7scanned."));
            RM.fire("scan", p, mon, first);
            RM.ui.openDex(p, mon.sp);
        };
        RPG.schedule(5, step);
    };
    // held use (Cobblemon): aimed at a Pokemon, holding it scans; let go before the scan finished and it stops,
    // let go aimed at nothing and the Pokedex opens
    D.isDex = (id) => Object.keys(D.ids).some((c) => D.ids[c] === id);
    if (D.HELD) RPG.on("itemUseStart", (p, stack) => {
        if (!stack || !D.isDex(stack.id)) return;
        if (aimed(p)) D.use(p);
    });
    D.release = function (p) {
        let s = SCANS[p.uuid];
        if (s) { delete SCANS[p.uuid]; p.actionbar("&7Scan interrupted."); return; }
        if (!aimed(p)) { p.playSound("ragnamon:item.pokedex.open", 0.6, 1); RM.ui.openDex(p); }
    };
})();
