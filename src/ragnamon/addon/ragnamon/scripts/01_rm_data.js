// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - game data (species, moves, types, natures, experience groups)
// =====================================================================================
//  The JSON files in data/ragnamon/ are generated from Cobblemon's species and spawn data and
//  the Pokemon Showdown move data Cobblemon battles with (tools/gen_data.mjs in the RagnaMon
//  source). A server addon can change any of it after load: RAGNAMON.species("pikachu").bs[5] = 120.
// =====================================================================================

(function () {
    function load(name) {
        let d = null;
        try { d = RPG.files.readFrom("ragnamon", "ragnamon/" + name); } catch (e) { d = null; }
        if (!d) { try { d = RPG.files.read("ragnamon/" + name); } catch (e2) { d = null; } }
        if (!d) RPG.log("[RagnaMon] missing data file ragnamon/" + name);
        return d || {};
    }
    RM.SPECIES = load("species.json");
    RM.MOVES = load("moves.json");
    RM.SPAWNS = load("spawns.json");
    let items = load("items.json");
    RM.ITEMS = items.items || {};
    RM.ITEM_TAGS = items.tags || {};
    RM.RECIPES = items.recipes || [];
    RM.ABILITIES = load("abilities.json");
    let types = load("types.json");
    RM.TYPES = types.order || [];
    RM.TYPE_CHART = types.chart || {};
    RM.TYPE_STATUS_IMMUNE = types.statusImmune || {};
})();

RM.TYPE_COLOR = { normal: "#E8E8DA", fire: "#FF6E21", water: "#3FA5FF", grass: "#62D14F", electric: "#FFD314", ice: "#54F2F2",
    fighting: "#EF565D", poison: "#D651FF", ground: "#F4A453", flying: "#B8B2FF", psychic: "#FF5E9E", bug: "#D3D319",
    rock: "#B7A16E", ghost: "#9C80F7", dragon: "#7580FF", dark: "#587DA0", steel: "#ABD1F4", fairy: "#FF7FE5" };
RM.STATS = ["hp", "atk", "def", "spa", "spd", "spe"];
RM.STAT_NAMES = { hp: "HP", atk: "Attack", def: "Defense", spa: "Sp. Atk", spd: "Sp. Def", spe: "Speed", acc: "accuracy", eva: "evasiveness" };

// natures: [raised, lowered] (index into RM.STATS), neutral ones raise and lower the same stat
RM.NATURES = {
    hardy: [1, 1], lonely: [1, 2], brave: [1, 5], adamant: [1, 3], naughty: [1, 4],
    bold: [2, 1], docile: [2, 2], relaxed: [2, 5], impish: [2, 3], lax: [2, 4],
    timid: [5, 1], hasty: [5, 2], serious: [5, 5], jolly: [5, 3], naive: [5, 4],
    modest: [3, 1], mild: [3, 2], quiet: [3, 5], bashful: [3, 3], rash: [3, 4],
    calm: [4, 1], gentle: [4, 2], sassy: [4, 5], careful: [4, 3], quirky: [4, 4]
};
RM.NATURE_LIST = Object.keys(RM.NATURES);

// experience needed for a level, by group (the main series formulas Cobblemon uses)
RM.expForLevel = function (group, n) {
    if (n <= 1) return 0;
    let n3 = n * n * n;
    switch (group) {
        case "fast": return Math.floor(4 * n3 / 5);
        case "medium_slow": return Math.floor(6 / 5 * n3 - 15 * n * n + 100 * n - 140);
        case "slow": return Math.floor(5 * n3 / 4);
        case "erratic":
            if (n < 50) return Math.floor(n3 * (100 - n) / 50);
            if (n < 68) return Math.floor(n3 * (150 - n) / 100);
            if (n < 98) return Math.floor(n3 * Math.floor((1911 - 10 * n) / 3) / 500);
            return Math.floor(n3 * (160 - n) / 100);
        case "fluctuating":
            if (n < 15) return Math.floor(n3 * (Math.floor((n + 1) / 3) + 24) / 50);
            if (n < 36) return Math.floor(n3 * (n + 14) / 50);
            return Math.floor(n3 * (Math.floor(n / 2) + 32) / 50);
        default: return n3; // medium_fast
    }
};

RM.species = function (id) { return RM.SPECIES[String(id || "").toLowerCase()] || null; };
RM.move = function (id) { return RM.MOVES[String(id || "").toLowerCase()] || null; };
RM.speciesIds = function () { return Object.keys(RM.SPECIES); };
RM.typeName = function (t) { return t ? t.charAt(0).toUpperCase() + t.slice(1) : ""; };
RM.effectiveness = function (moveType, defTypes) {
    let m = 1, row = RM.TYPE_CHART[moveType] || {};
    defTypes.forEach((t) => { if (row[t] !== undefined) m *= row[t]; });
    return m;
};
RM.findSpecies = function (text) {
    let t = String(text || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (RM.SPECIES[t]) return t;
    let ids = Object.keys(RM.SPECIES);
    for (let i = 0; i < ids.length; i++) if (RM.SPECIES[ids[i]].n.toLowerCase().replace(/[^a-z0-9]/g, "") === t) return ids[i];
    let n = parseInt(t, 10);
    if (n > 0) for (let i = 0; i < ids.length; i++) if (RM.SPECIES[ids[i]].dex === n) return ids[i];
    return null;
};
RM.abilityName = function (id) { return (RM.ABILITIES[id] || {}).n || (id ? id.charAt(0).toUpperCase() + id.slice(1) : ""); };
