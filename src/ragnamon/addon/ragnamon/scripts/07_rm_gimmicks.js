// =====================================================================================
//  RagnaMon - battle gimmick items: key items, Mega Stones and Z-Crystals
// =====================================================================================
//  Cobblemon's key item ids, as items: key_stone (Mega Evolution), tera_orb (Terastallization),
//  z_ring (Z-Moves) and dynamax_band (Dynamax). A key item works while it is in the player's
//  inventory, or once it was used (right-click registers it, rm.keyItems), or for everyone when
//  it is listed in defaultKeyItems. Mega Stones and Z-Crystals (data/ragnamon/gimmicks.json,
//  built by tools/gen_gimmicks.js from the battle dex's items) are held items: give one to a
//  Pokemon from the party screen. The key items are crafted; Mega Stones and Z-Crystals turn up
//  in chest loot (megaStoneChestChance, zCrystalChestChance). Dynamax only exists in the
//  simulator's Gen 8 rules (Showdown allows it in no other generation), so it works in battles
//  on the Dynamax formats: battle.dynamax in the config, or {dynamax: true} on an NPC battle.
//  Items are registered by 20_rm_items.js from RM.ITEMS like every other RagnaMon item.
// =====================================================================================

RM.gimmicks = {};
(function () {
    const G = RM.gimmicks;
    let data = null;
    try { data = RPG.files.readFrom("ragnamon", "ragnamon/gimmicks.json"); } catch (e) { data = null; }
    if (!data) { try { data = RPG.files.read("ragnamon/gimmicks.json"); } catch (e2) { data = null; } }
    data = data || { mega: {}, z: {} };
    G.MEGA = data.mega || {};
    G.Z = data.z || {};
    G.KEY = {
        key_stone: { n: "Key Stone", tip: "Lets a Pokemon holding its Mega Stone Mega Evolve in battle" },
        tera_orb: { n: "Tera Orb", tip: "Lets a Pokemon Terastallize in battle" },
        z_ring: { n: "Z-Ring", tip: "Lets a Pokemon holding a Z-Crystal use its Z-Move in battle" },
        dynamax_band: { n: "Dynamax Band", tip: "Lets a Pokemon Dynamax in battles on the Dynamax rules" }
    };
    const title = (s) => String(s).replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
    Object.keys(G.KEY).forEach((id) => { RM.ITEMS[id] = { n: G.KEY[id].n, c: "key", m: "ragnamon:rpg/item/key_items/" + id, tip: G.KEY[id].tip }; });
    Object.keys(G.MEGA).forEach((id) => {
        let s = G.MEGA[id], sp = RM.SPECIES[s.sp];
        RM.ITEMS[id] = { n: s.n, c: "held", m: "ragnamon:rpg/item/mega_stones/" + id, tip: "Lets " + (sp ? sp.n : title(s.sp)) + " Mega Evolve in battle (with a Key Stone)" };
    });
    Object.keys(G.Z).forEach((id) => {
        let z = G.Z[id], sp = z.sp ? RM.SPECIES[z.sp] : null;
        RM.ITEMS[id] = { n: z.n, c: "held", m: "ragnamon:rpg/item/z_crystals/" + id,
            tip: z.move ? "Lets " + (sp ? (z.fm ? title(z.fm) + " " : "") + sp.n : "its Pokemon") + " turn " + z.from + " into " + z.move + " (with a Z-Ring)"
                : "Turns " + title(z.t) + "-type moves into Z-Moves (with a Z-Ring)" };
    });
    // the key items' recipes (RagnaMon's own: Cobblemon has none)
    RM.RECIPES.push(
        { k: "shaped", id: "key_stone", p: [" A ", "ADA", " A "], keys: { A: "#c:gems/amethyst", D: "#c:gems/diamond" }, r: { id: "rm:key_stone", count: 1 } },
        { k: "shaped", id: "tera_orb", p: ["GAG", "ADA", "GAG"], keys: { G: "minecraft:glass", A: "#c:gems/amethyst", D: "#c:gems/diamond" }, r: { id: "rm:tera_orb", count: 1 } },
        { k: "shaped", id: "z_ring", p: ["GQG", "G G", "GGG"], keys: { G: "#c:ingots/gold", Q: "#c:gems/quartz" }, r: { id: "rm:z_ring", count: 1 } },
        { k: "shaped", id: "dynamax_band", p: ["WRW", "WSW"], keys: { W: "#minecraft:wool", R: "minecraft:redstone_block", S: "#c:strings" }, r: { id: "rm:dynamax_band", count: 1 } });

    /** Registers a key item for a player (as using it does). */
    G.grant = function (p, id) {
        let own = p.getVar("rm.keyItems", null) || [];
        if (own.indexOf(id) >= 0) return false;
        own.push(id);
        p.setVar("rm.keyItems", own);
        return true;
    };
    G.use = function (p, id) {
        let k = G.KEY[id];
        if (!k) return;
        if (G.grant(p, id)) { RM.msg(p, "&aThe " + k.n + " is ready: " + k.tip.charAt(0).toLowerCase() + k.tip.slice(1) + "."); p.playSound("minecraft:block.amethyst_block.chime", 0.8, 1.2); }
        else RM.msg(p, "&7Your " + k.n + " is ready. " + k.tip + ".");
    };
    /** The Mega Stone that lets this species Mega Evolve, or null. */
    G.megaStoneFor = function (sp) { return Object.keys(G.MEGA).filter((id) => G.MEGA[id].sp === sp); };

    // Mega Stones and Z-Crystals in chest loot
    try {
        RPG.loot.modify("#chests", { fn: (ctx, items) => {
            let megas = Object.keys(G.MEGA), zs = Object.keys(G.Z), extra = [];
            if (megas.length && Math.random() < RM.cfg("megaStoneChestChance", 0.03)) extra.push(RM.pick(megas));
            if (zs.length && Math.random() < RM.cfg("zCrystalChestChance", 0.03)) extra.push(RM.pick(zs));
            if (!extra.length) return;
            return items.concat(extra.map((id) => ({ id: RM.ITEM_IDS[id], count: 1 })).filter((s) => !!s.id));
        } });
    } catch (e) { RPG.log("[RagnaMon] gimmick loot: " + e); }
})();
