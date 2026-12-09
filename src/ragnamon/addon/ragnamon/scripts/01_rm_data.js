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
/**
 * A Pokemon's species as its form makes it (Cobblemon's FormData): the species entry with the form's fields laid over
 * it (types, stats, abilities, moves, evolutions, model, size...). p: a Pokemon ({sp, fm}) or a species id (and form).
 * Unknown forms give the base species. Cached; treat the result as read-only.
 */
RM.speciesOf = function (p, fm) {
    let id = typeof p === "string" ? p : p && p.sp;
    let base = RM.species(id);
    if (typeof p === "object" && p) fm = p.fm;
    if (!base || !fm || !base.fo || !base.fo[fm]) return base;
    RM._formCache = RM._formCache || {};
    let key = id + "|" + fm, c = RM._formCache[key];
    if (c && c.__base === base) return c;
    let f = base.fo[fm];
    c = {};
    Object.keys(base).forEach((k) => { c[k] = base[k]; });
    Object.keys(f).forEach((k) => { if (k !== "n" && k !== "asp" && k !== "m") c[k] = f[k]; });
    if (f.m) c.m = f.m;
    c.fn = f.n; c.fid = fm; c.asp = f.asp || [];
    Object.defineProperty(c, "__base", { value: base, enumerable: false });
    RM._formCache[key] = c;
    return c;
};
/** The forms of a species a Pokemon can have outside battle: [{id, n, asp}] (battle-only ones, like Mega, are left out). */
RM.formsOf = function (id) {
    let sp = RM.species(id);
    if (!sp || !sp.fo) return [];
    return Object.keys(sp.fo).filter((k) => !sp.fo[k].bo).map((k) => ({ id: k, n: sp.fo[k].n, asp: sp.fo[k].asp || [] }));
};
/** A form of a species by id, name or aspect ("alola", "Alola", "alolan"), or null. */
RM.findForm = function (id, text) {
    let sp = RM.species(id), t = String(text || "").toLowerCase().replace(/[^a-z0-9_]/g, "");
    if (!sp || !sp.fo || !t) return null;
    let keys = Object.keys(sp.fo);
    for (let i = 0; i < keys.length; i++) {
        let f = sp.fo[keys[i]];
        if (keys[i] === t || String(f.n).toLowerCase().replace(/[^a-z0-9_]/g, "") === t || (f.asp || []).indexOf(t) >= 0) return keys[i];
    }
    return null;
};
/** The species a species evolves from, or null (worked out once from every evolution list). */
RM.preOf = function (id) {
    if (!RM._pre) { let pre = {}; Object.keys(RM.SPECIES).forEach((s) => (RM.SPECIES[s].evo || []).forEach((e) => { if (!pre[e.to] && e.to !== s) pre[e.to] = s; })); RM._pre = pre; }
    return RM._pre[id] || null;
};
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
