// RagnaMon battle dex generator.
// Writes data/battle/ragnamon/, the dex the toolkit's battle engine (RPG.battles, Pokemon Showdown's simulator) runs
// RagnaMon's battles with, the same way Cobblemon feeds its Showdown fork:
//   - moves, abilities, items, conditions, type chart and natures: Pokemon Showdown's data (MIT) at the commit the
//     toolkit's simulator is pinned to (tools/battle-sim/SHOWDOWN_VERSION in the toolkit), compiled to CommonJS with
//     esbuild and copied as they are. cobblemon-showdown's own base data is from an older Showdown whose data calls
//     simulator functions the pinned simulator no longer has (this.actions.calcRecoilDamage...), so the base data has
//     to match the simulator; what Cobblemon changes lives in the fork's cobblemon mod, which is taken from the fork;
//   - species: built from Cobblemon's species files exactly as Cobblemon's PokemonSpecies.ShowdownSpecies does (one
//     entry per species and one per form, "Name-Form"), so stats, types and forms are Cobblemon's own;
//   - the fork's cobblemon mod (Wild Alpha rule and its condition), Cobblemon's held item scripts (extra berries) and
//     Cobblemon's bag item scripts (MPL-2.0), adapted to the engine's BagItems table;
//   - formats: Cobblemon's GEN_9_SINGLES / DOUBLES / TRIPLES / MULTI / ROYAL (BattleFormat.kt).
//
// usage: node gen_battle_dex.mjs <cobblemon checkout> <unzipped showdown.zip> <compiled Showdown data dir> <addon dir>
//   (the compiled data dir: esbuild --format=cjs of data/{moves,abilities,items,conditions,typechart,natures}.ts of
//   smogon/pokemon-showdown at the pinned commit)
import fs from "fs";
import path from "path";

const [COB, SD, PS, OUT] = process.argv.slice(2);
if (!COB || !SD || !PS || !OUT) { console.error("usage: node gen_battle_dex.mjs <cobblemon> <fork showdown> <showdown data js> <addon dir>"); process.exit(1); }
const DATA = path.join(COB, "common/src/main/resources/data/cobblemon");
const dex = path.join(OUT, "data/battle/ragnamon");
fs.rmSync(dex, { recursive: true, force: true });
fs.mkdirSync(path.join(dex, "mods/cobblemon"), { recursive: true });
const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const walk = (dir, out = []) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, out); else out.push(p); } return out; };
const toID = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "");

const SD_HEADER = "// Pokemon Showdown data (https://github.com/smogon/pokemon-showdown), MIT License, Copyright (c) 2011-2026\n" +
    "// Guangcong Luo and other contributors. Compiled to CommonJS, otherwise unmodified (see NOTICE.md).\n";
const FORK_HEADER = "// cobblemon-showdown (https://gitlab.com/cable-mc/cobblemon-showdown), Cobblemon's Showdown fork, MIT License.\n" +
    "// Its cobblemon mod, copied unmodified from the fork's compiled data (see NOTICE.md).\n";
function copyData(from, to) {
    const fork = from.indexOf("data/mods/") === 0;
    let src = fs.readFileSync(fork ? path.join(SD, from) : path.join(PS, path.basename(from)), "utf8").replace(/\/\/# sourceMappingURL=.*$/m, "");
    if (/require\(/.test(src)) throw new Error(from + " requires other modules");
    fs.writeFileSync(path.join(dex, to), (fork ? FORK_HEADER : SD_HEADER) + src);
}
copyData("data/moves.js", "moves.js");
copyData("data/abilities.js", "abilities.js");
copyData("data/conditions.js", "conditions.js");
copyData("data/typechart.js", "types.js");
copyData("data/natures.js", "natures.js");
copyData("data/mods/cobblemon/conditions.js", "mods/cobblemon/conditions.js");
copyData("data/mods/cobblemon/rulesets.js", "mods/cobblemon/rulesets.js");
fs.writeFileSync(path.join(dex, "mods/cobblemon/scripts.json"), JSON.stringify({ inherit: "base", gen: 9 }));

// items: the fork's table, then Cobblemon's held item scripts (MPL-2.0) on top
{
    let src = fs.readFileSync(path.join(PS, "items.js"), "utf8").replace(/\/\/# sourceMappingURL=.*$/m, "");
    let extra = [];
    for (const f of fs.readdirSync(path.join(DATA, "held_items")).filter((f) => f.endsWith(".js")).sort()) {
        let body = fs.readFileSync(path.join(DATA, "held_items", f), "utf8").replace(/^\s*\/\*[\s\S]*?\*\/\s*/, "").trim();
        extra.push(JSON.stringify(path.basename(f, ".js")) + ": (" + body + ")");
    }
    src += "\n// Cobblemon's held item scripts (data/cobblemon/held_items, Copyright (C) 2023 Cobblemon Contributors, MPL-2.0)\n" +
        "Object.assign(Items, {\n" + extra.join(",\n") + "\n});\n";
    fs.writeFileSync(path.join(dex, "items.js"), SD_HEADER + src);
}

// species, as PokemonSpecies.ShowdownSpecies builds them
const lang = readJson(path.join(COB, "common/src/main/resources/assets/cobblemon/lang/en_us.json"));
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const STAT = { hp: "hp", attack: "atk", defence: "def", special_attack: "spa", special_defence: "spd", speed: "spe" };
const pokedex = {};
let nSpecies = 0, nForms = 0;
for (const f of walk(path.join(DATA, "species")).filter((f) => f.endsWith(".json")).sort()) {
    const s = readJson(f);
    if (!s.implemented) continue;
    const name = s.name;
    function entry(form) {
        const g = (k) => form && form[k] !== undefined ? form[k] : s[k];
        const e = { num: s.nationalPokedexNumber, name: form ? name + "-" + form.name : name };
        if (form) { e.baseSpecies = name; e.forme = form.name; }
        const types = [g("primaryType")];
        const sec = form && form.primaryType !== undefined ? form.secondaryType : g("secondaryType");
        if (sec) types.push(sec);
        e.types = types.map(cap);
        e.abilities = { 0: "No Ability", 1: "No Ability", H: "No Ability", S: "No Ability" };
        const bs = g("baseStats") || {};
        e.baseStats = {};
        for (const k in STAT) e.baseStats[STAT[k]] = bs[k] || 1;
        const mr = g("maleRatio");
        if (mr === 0) e.gender = "F"; else if (mr === 1) e.gender = "M"; else if (mr === -1 || mr === 1.125) e.gender = "N";
        else if (typeof mr === "number") e.genderRatio = { M: mr, F: 1 - mr };
        e.heightm = (g("height") || 10) / 10;
        e.weightkg = (g("weight") || 10) / 10;
        if ((g("evolutions") || []).length) { e.evos = [""]; e.nfe = true; }
        if (toID(name) === "shedinja") e.maxHP = 1;
        e.eggGroups = (g("eggGroups") || []).map(cap);
        if (!form && (s.forms || []).length) {
            e.otherFormes = s.forms.map((x) => name + "-" + x.name);
            e.formeOrder = [name].concat(e.otherFormes);
        }
        if (form && form.battleOnly) e.battleOnly = typeof form.battleOnly === "string" ? form.battleOnly : name;
        if (form && form.requiredMove) e.requiredMove = form.requiredMove;
        if (form && form.requiredItem) e.requiredItem = form.requiredItem;
        if (form && form.requiredItems) e.requiredItems = form.requiredItems;
        if (form && form.gigantamaxMove) e.canGigantamax = form.gigantamaxMove;
        return e;
    }
    pokedex[toID(name)] = entry(null);
    nSpecies++;
    for (const form of s.forms || []) {
        const id = toID(name + "-" + form.name);
        if (pokedex[id]) continue;
        pokedex[id] = entry(form);
        nForms++;
    }
}
fs.writeFileSync(path.join(dex, "species.json"), JSON.stringify(pokedex));
// every species needs a formats-data entry for the simulator's species table (tiers only matter to Showdown's ladder)
const tiers = {};
for (const id in pokedex) tiers[id] = {};
fs.writeFileSync(path.join(dex, "tiers.json"), JSON.stringify(tiers));

// bag items: Cobblemon's scripts (MPL-2.0), with the fork-only Pokemon.updatePP call replaced by plain slot writes
{
    let out = [];
    for (const f of fs.readdirSync(path.join(DATA, "bag_items")).filter((f) => f.endsWith(".js")).sort()) {
        let body = fs.readFileSync(path.join(DATA, "bag_items", f), "utf8").replace(/^\s*\/\*[\s\S]*?\*\/\s*/, "").trim();
        body = body.replace(/pokemon\.updatePP\(\);?/g, "for (const s of pokemon.baseMoveSlots) if (s.id === move.id) s.pp = move.pp;");
        const id = path.basename(f, ".js");
        out.push(JSON.stringify(id.replace(/_/g, "")) + ": Object.assign({ name: " + JSON.stringify(id) + " }, (" + body + "))");
    }
    fs.writeFileSync(path.join(dex, "bagitems.js"), "// Cobblemon's bag item scripts (data/cobblemon/bag_items, Copyright (C) 2023 Cobblemon Contributors, MPL-2.0),\n" +
        "// as the engine's BagItems table. Used with the choice \"useitem <target> <id> [data...]\" (see scripts/40_rm_battle.js).\n" +
        "exports.BagItems = {\n" + out.join(",\n") + "\n};\n");
}

// formats: BattleFormat.kt (rules Obtainable, +Past, +Unobtainable only check teams, which Cobblemon never validates)
fs.writeFileSync(path.join(dex, "formats.json"), JSON.stringify([
    { name: "RagnaMon Singles", mod: "cobblemon", ruleset: [] },
    { name: "RagnaMon Doubles", mod: "cobblemon", gameType: "doubles", ruleset: [] },
    { name: "RagnaMon Triples", mod: "cobblemon", gameType: "triples", ruleset: [] },
    { name: "RagnaMon Multi", mod: "cobblemon", gameType: "multi", ruleset: [] },
    { name: "RagnaMon Royal", mod: "cobblemon", gameType: "freeforall", ruleset: [] },
    { name: "RagnaMon Wild Alpha", mod: "cobblemon", ruleset: ["Wild Alpha"] }
], null, 1));
console.log("species", nSpecies, "forms", nForms);
for (const f of fs.readdirSync(dex)) { const p = path.join(dex, f); if (fs.statSync(p).isFile()) console.log(f, Math.round(fs.statSync(p).size / 1024), "KB"); }
