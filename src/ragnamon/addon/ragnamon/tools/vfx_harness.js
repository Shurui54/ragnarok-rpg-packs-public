// Runs the RagnaMon client battle visuals (client/scripts/25_rm_vfx.js) against a mock of the client RPG API in Node:
// every move of the move table, and every other visual (status, stats, heal, faint, send-out, recall, capture, Mega,
// Tera, weather, terrain), then checks that nothing threw, that every sprite spec is well formed and uses a texture
// that exists in vanilla Minecraft 1.20.1 and 1.21.1, and that the per-tick budget held. Not shipped.
// usage: node vfx_harness.js <addon dir>
const fs = require("fs"), path = require("path"), vm = require("vm");
const ADDON = process.argv[2];
let errors = 0, sprites = 0, maxTick = 0, tickSprites = 0, w3d = 0;
const fail = (m) => { errors++; console.log("FAIL " + m); };
const TEX = new Set(["generic", "spark", "big_smoke", "glitter", "sweep", "cherry", "soul", "explosion", "effect", "spell", "splash", "sonic_boom",
    "bubble_pop", "flame", "soul_fire_flame", "glow", "glint", "bubble", "flash", "critical_hit", "enchanted_hit", "note", "heart", "drip_fall", "lava"]);
function checkTex(t) {
    [].concat(t).forEach((x) => { const m = /^minecraft:([a-z_]+?)(_\d+)?$/.exec(x); if (!m || !TEX.has(m[1]) && !TEX.has(m[1] + (m[2] || ""))) fail("unknown texture " + x); });
}
const ENTS = {};
for (let i = 1; i <= 6; i++) ENTS[i] = { id: i, x: i * 2, y: 64, z: i % 2 ? 0 : 4, height: 1 + i * 0.3, width: 0.6 + i * 0.1 };
const handlers = {}, ticks = [];
let now = 0;
const RPG = {
    platform: { has: (k) => k === "particleKeys" },
    nowMs: () => now,
    world: { entity: (id) => ENTS[id] || null },
    particles: { sprite(o) {
        sprites++; tickSprites++;
        checkTex(o.texture);
        for (const k of ["x", "y", "z"]) if (typeof o[k] !== "number" || !isFinite(o[k])) fail("sprite " + k + " " + o[k]);
        if (o.blend && !["translucent", "opaque", "additive"].includes(o.blend)) fail("blend " + o.blend);
        if (o.colors && o.colors.length > 16) fail("too many colour keys");
        return true;
    } },
    world3d: { billboard() { w3d++; }, line(i, s) { w3d++; if (!s.from || !s.to) fail("line ends"); }, bolt(i, s) { w3d++; if (!s.paths || !s.paths.length) fail("bolt paths"); }, text() { w3d++; }, remove() { return true; }, removePrefix() { return 0; } },
    trails: { set() {} },
    net: { on(c, fn) { handlers[c] = fn; } },
    on(e, fn) { if (e === "tick") ticks.push(fn); }
};
const ctx = vm.createContext({ RPG, console, RMC: {} });
vm.runInContext(fs.readFileSync(path.join(ADDON, "client/scripts/25_rm_vfx.js"), "utf8"), ctx, { filename: "25_rm_vfx.js" });
const V = ctx.RMC.vfx;
V.strict = true;
function tick(n) { for (let i = 0; i < n; i++) { now += 50; tickSprites = 0; try { ticks.forEach((f) => f()); } catch (e) { fail("tick: " + e.stack.split("\n").slice(0, 3).join(" | ")); } maxTick = Math.max(maxTick, tickSprites); } }
function send(d) { try { handlers.rm_vfx(d); } catch (e) { fail(JSON.stringify(d).slice(0, 80) + ": " + e.stack.split("\n").slice(0, 3).join(" | ")); } }
const moves = JSON.parse(fs.readFileSync(path.join(ADDON, "data/ragnamon/moves.json"), "utf8"));
let n = 0;
for (const [id, m] of Object.entries(moves)) {
    send({ fx: "move", b: "b1", m: id, t: m.t, c: m.c, ct: m.ct ? 1 : 0, snd: m.snd ? 1 : 0, tg: m.tg, e: 1, to: m.tg === "self" ? [] : [2, 4], miss: n % 7 === 0 ? 1 : 0 });
    tick(2); n++;
}
tick(40);
const perMove = sprites;
for (const st of ["brn", "par", "psn", "tox", "slp", "frz"]) send({ fx: "status", b: "b1", e: 2, st });
for (const stat of ["atk", "def", "spa", "spd", "spe", "accuracy", "evasion"]) { send({ fx: "boost", b: "b1", e: 1, stat, n: 2 }); send({ fx: "unboost", b: "b1", e: 2, stat, n: 1 }); }
["heal", "faint", "caught", "breakfree", "mega", "hurt"].forEach((fx) => send({ fx, b: "b1", e: 3 }));
send({ fx: "tera", b: "b1", e: 3, type: "fire" });
send({ fx: "sendout", b: "b1", e: 5, ball: "great_ball", sh: true, from: 6 });
send({ fx: "recall", b: "b1", x: 1, y: 64, z: 1, h: 1.2, to: 6 });
["rain", "sun", "sand", "snow"].forEach((w) => { send({ fx: "weather", b: "b1", w }); tick(10); });
send({ fx: "field", b: "b1", f: "electricterrain", on: true }); tick(10);
send({ fx: "weather", b: "b1", w: null }); send({ fx: "field", b: "b1", f: "electricterrain", on: false });
// a missing entity is skipped quietly
send({ fx: "move", b: "b1", m: "tackle", t: "normal", c: "P", ct: 1, tg: "normal", e: 99, to: [98] });
tick(60);
// many battles at once: the per-battle budget shrinks
for (let b = 0; b < 8; b++) for (let k = 0; k < 5; k++) send({ fx: "move", b: "m" + b, m: "flamethrower", t: "fire", c: "S", tg: "normal", e: 1, to: [2] });
let crowded = 0; for (let i = 0; i < 20; i++) { now += 50; tickSprites = 0; ticks.forEach((f) => f()); crowded = Math.max(crowded, tickSprites); }
tick(60);
console.log("moves", n, "sprites", sprites, "(moves:", perMove + ")", "world3d", w3d, "max sprites in a tick", maxTick, "crowded max", crowded, "fx left", V.list.length);
if (maxTick > 240) fail("budget exceeded: " + maxTick);
if (crowded > 60) fail("crowded budget not shared: " + crowded);
if (V.list.length) fail("effects left playing: " + V.list.length);
console.log("errors:", errors);
process.exit(errors ? 1 : 0);
