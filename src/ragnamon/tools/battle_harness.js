// Loads the toolkit's battle sandbox (showdown-sim.js + sim-host.js from the engine's resources) in Node with
// RagnaMon's battle dex and plays seeded battles, to check the dex before an in-game test. Not shipped.
// usage: node battle_harness.js <toolkit checkout> <addon dir> [battles]
const fs = require("fs"), path = require("path"), vm = require("vm");
const [ROOT, ADDON, N] = process.argv.slice(2);
const BATTLE = path.join(ROOT, "common/src/main/resources/ragnarok_rpg/battle");
const ctx = vm.createContext({ console });
vm.runInContext(fs.readFileSync(path.join(BATTLE, "showdown-sim.js"), "utf8") + "\nglobalThis.Sim = Sim;", ctx, { filename: "showdown-sim.js" });
vm.runInContext(fs.readFileSync(path.join(BATTLE, "sim-host.js"), "utf8"), ctx, { filename: "sim-host.js" });
const host = vm.runInContext("__rrt", ctx);
const NAMES = { species: ["pokedex", "Pokedex"], moves: ["moves", "Moves"], abilities: ["abilities", "Abilities"], items: ["items", "Items"],
    learnsets: ["learnsets", "Learnsets"], types: ["typechart", "TypeChart"], conditions: ["conditions", "Conditions"], rulesets: ["rulesets", "Rulesets"],
    natures: ["natures", "Natures"], tiers: ["formats-data", "FormatsData"], scripts: ["scripts", "Scripts"], aliases: ["aliases", "*"], tags: ["tags", "Tags"],
    bagitems: ["bagitems", "BagItems"] };
const dexDir = path.join(ADDON, "data/battle/ragnamon");
(function load(dir, rel) {
    for (const f of fs.readdirSync(dir).sort()) {
        const p = path.join(dir, f);
        if (fs.statSync(p).isDirectory()) { load(p, rel + f + "/"); continue; }
        const base = f.replace(/\.(js|json)$/, "");
        const simDir = rel ? "data/" + rel.replace(/\/$/, "") : base === "formats" ? "config" : "data";
        const t = base === "formats" && !rel ? ["formats", "Formats"] : NAMES[base];
        const text = fs.readFileSync(p, "utf8");
        if (f.endsWith(".json")) host.defineJson(simDir + "/" + t[0], t[1], text);
        else host.defineModule(simDir + "/" + t[0], vm.runInContext("(function (exports, module, require) {" + text + "\n})", ctx, { filename: rel + f }));
    }
})(dexDir, "");
host.finish();
console.log("formats", host.formats());

const species = JSON.parse(fs.readFileSync(path.join(ADDON, "data/ragnamon/species.json"), "utf8"));
const moves = JSON.parse(fs.readFileSync(path.join(ADDON, "data/ragnamon/moves.json"), "utf8"));
const ids = Object.keys(species);
let seed = 12345;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
function randomSet(lv) {
    const id = ids[rnd(ids.length)], sp = species[id];
    const learn = sp.lv.filter((x) => x[0] <= lv).map((x) => x[1]).filter((m) => moves[m]);
    const mv = [...new Set(learn)].slice(-4);
    const ab = (sp.ab[rnd(sp.ab.length)] || "").replace(/^h:/, "");
    const items = ["leftovers", "choiceband", "choicescarf", "lifeorb", "focussash", "sitrusberry", "lumberry", "rockyhelmet", "assaultvest", "eviolite", "airballoon", "weaknesspolicy", "", "", ""];
    return { name: sp.n, species: id, level: lv, item: items[rnd(items.length)], moves: mv.length ? mv : ["tackle"], ability: ab, nature: "hardy",
        evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 } };
}
let errors = 0, ended = 0, turns = 0;
const total = parseInt(N || "20", 10);
for (let b = 0; b < total; b++) {
    const id = "b" + b, doubles = b % 3 === 2;
    const fmt = doubles ? "ragnamondoubles" : "ragnamonsingles";
    host.create(id);
    const team = (k) => JSON.stringify(Array.from({ length: k }, () => randomSet(20 + rnd(60))));
    host.write(id, `>start {"formatid":"${fmt}","seed":[${b},2,3,4]}`);
    host.setAi(id, "p1", JSON.stringify({ seed: [b, 1, 1, 1] }));
    host.setAi(id, "p2", JSON.stringify({ seed: [b, 2, 2, 2] }));
    host.write(id, `>player p1 {"name":"A","team":${team(3)}}\n>player p2 {"name":"B","team":${team(3)}}`);
    let done = false;
    for (let i = 0; i < 2000 && !done; i++) {
        host.pump(id);
        for (const o of JSON.parse(host.drain())) {
            if (o.type === "error") { errors++; console.log("ERROR", id, o.data.split("\n").slice(0, 4).join(" | ")); }
            if (o.type === "sideupdate" && /^\|error\|/.test(o.data)) { errors++; console.log("CHOICE", id, o.data.slice(0, 200)); }
            if (o.type === "end") { done = true; ended++; turns += JSON.parse(o.data).turns; }
            if (o.type === "update" && /\|error\|/.test(o.omniscient)) { errors++; console.log("PROTO", id, o.omniscient.match(/\|error\|.*/)[0]); }
        }
        if (host.aiPending(id) === 0 && !done) { const info = JSON.parse(host.info(id)); if (info.ended) done = true; }
    }
    if (!done) console.log("NOT ENDED", id, host.info(id).slice(0, 300));
    host.destroy(id);
}
console.log(`battles ${total}, ended ${ended}, turns ${turns}, errors ${errors}`);
process.exit(errors ? 1 : 0);
