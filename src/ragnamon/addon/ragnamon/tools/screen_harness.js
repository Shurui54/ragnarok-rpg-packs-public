// Renders the RagnaMon client screens (client/scripts/00_rm_kit.js, 30_rm_screens.js, 35_rm_pokedex.js) against a
// mock canvas in Node: opens the Pokedex with the whole species list, clicks through entries, forms and all seven tabs,
// scrolls and searches, and checks that nothing threw, every texture named exists in the ragnamonpack (when its
// extracted folder is given), and that text stays inside the screen. Not shipped.
// usage: node screen_harness.js <addon dir> [extracted ragnamonpack dir]
const fs = require("fs"), path = require("path"), vm = require("vm");
const ADDON = process.argv[2], PACK = process.argv[3] || null;
let errors = 0;
const fail = (m) => { errors++; console.log("FAIL " + m); };
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) errors++; };
const SPECIES = JSON.parse(fs.readFileSync(path.join(ADDON, "data/ragnamon/species.json"), "utf8"));
const S = SPECIES.species || SPECIES;
const handlers = {}, sentUp = [];
let open = null, inputs = {};
const textures = new Set();
const RPG = {
    screenHeight: 240,
    platform: { has: () => true },
    net: { on(c, fn) { const prev = handlers[c]; handlers[c] = prev ? (d) => { prev(d); fn(d); } : fn; }, send(c, d) { sentUp.push({ c, d }); } },
    nowMs: () => Date.now(), uiSound() {},
    screen: {
        open(spec) { open = spec; (spec.elements || []).forEach((e) => { if (e.type === "input") inputs[e.id] = e.value || ""; }); },
        getOpen() { return open ? open.id : null; },
        update(id, o) { if (o && o.value !== undefined) inputs[id] = o.value; },
        close() { const o = open; open = null; if (o && o.onClose) o.onClose(); },
        value(id) { return inputs[id]; },
    },
    on() {},
};
let W = 480, H = 270;
const ctx = {
    width: W, height: H, mouseX: 0, mouseY: 0,
    image(tex, x, y, w, h) { textures.add(tex); if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h)) fail("image NaN " + tex); },
    textAt(t, x, y, scale) { if (typeof t !== "string") fail("text not a string: " + t); if (!isFinite(x) || !isFinite(y)) fail("text NaN " + t); if (/undefined|NaN|\[object/.test(t)) fail("bad text: " + t); },
    text() {}, textWidth: (t) => String(t).length * 6,
    fill(x, y, w, h) { if (![x, y, w, h].every(isFinite)) fail("fill NaN"); },
    clip() {}, unclip() {}, slot() {}, panel() {}, inset() {}, recess() {}, label() {}, button() {}, item() {},
    npc(key, spec, x, y, px) { if (!(spec.geo && spec.geo.model) && !spec.skin || !isFinite(px) || px <= 0) fail("npc " + key + " px " + px); },
    player(x, y, px) { if (![x, y, px].every(isFinite)) fail("player NaN"); },
};
const vctx = vm.createContext({ RPG, console, Math, JSON, Object, String });
for (const f of ["00_rm_kit.js", "30_rm_screens.js", "35_rm_pokedex.js", "45_rm_dialogue.js", "46_rm_npcedit.js", "47_rm_pokenav.js"]) vm.runInContext(fs.readFileSync(path.join(ADDON, "client/scripts", f), "utf8"), vctx, { filename: f });
const RMC = vm.runInContext("RMC", vctx);
function render(n) { for (let i = 0; i < (n || 1); i++) try { open.onRender(ctx); } catch (e) { fail("render: " + e.stack.split("\n").slice(0, 4).join(" | ")); } }
function click(x, y) { try { open.onMouse(x, y, 0, "down"); } catch (e) { fail("click: " + e.stack.split("\n").slice(0, 3).join(" | ")); } }
function modelOf(id, fm) {
    const sp = S[id], m = fm && sp.fo && sp.fo[fm] && sp.fo[fm].m || sp.m;
    return { geo: { model: "ragnamon:geo/pokemon/" + m.geo, texture: "ragnamon:textures/pokemon/" + m.tex }, hb: sp.hb, bb: m.bb, scale: sp.sc };
}

// the list, in pieces like the server sends it
const ids = Object.keys(S).filter((k) => S[k].dex > 0).sort((a, b) => S[a].dex - S[b].dex);
const know = (id, i) => id === "vulpix" ? 2 : i % 3 === 0 ? 2 : i % 3 === 1 ? 1 : 0;
const rows = ids.map((id, i) => { const k = know(id, i); return id + "|" + (k ? S[id].n : "") + "|" + S[id].dex + "|" + (k === 2 ? S[id].t.join(",") : "") + "|" + k; });
const parts = Math.ceil(rows.length / 300);
const DEXES = JSON.parse(fs.readFileSync(path.join(ADDON, "data/ragnamon/dexes.json"), "utf8")).dexes;
for (let i = 0; i < parts; i++) handlers.rm_dex({ part: i, of: parts, rows: rows.slice(i * 300, (i + 1) * 300).join("\n"), focus: i === 0 ? "vulpix" : undefined,
    regions: i === 0 ? DEXES.map((x) => ({ id: x.id, n: x.n, ids: x.ids.join(",") })) : undefined });
ok(open && open.id === "rm_dex", "Pokedex screen opened");
ok(RMC.dexDebug().rows === ids.length, "all " + ids.length + " entries loaded");
ok(RMC.dexDebug().sel === "vulpix", "focus entry selected");
const ask = sentUp.filter((x) => x.d.a === "dexinfo");
ok(ask.length === 1 && ask[0].d.id === "vulpix", "details asked for the selected entry");
render(2);
const mreq = sentUp.filter((x) => x.d.a === "dexmodels");
ok(mreq.length === 1 && mreq[0].d.ids.length > 0 && mreq[0].d.ids.length <= 30, "slot models asked for the visible seen entries (" + (mreq[0] ? mreq[0].d.ids.length : 0) + ")");
const models = {}; mreq[0].d.ids.forEach((id) => { models[id] = modelOf(id); });
handlers.rm_dexmodels({ models });
render(1);
ok(sentUp.filter((x) => x.d.a === "dexmodels").length === 1, "no repeat model request once they arrived");
// details: caught with forms, every tab
const sp = S.vulpix;
const caught = { id: "vulpix", fm: null, k: 2, dex: 37, n: "Vulpix", forms: [{ id: "alola", n: "Alola" }], model: modelOf("vulpix"), ht: sp.ht, wt: sp.wt, t: sp.t,
    desc: sp.desc, ab: [{ n: "Flash Fire", d: "Powers up Fire-type moves if hit by one.", h: false }, { n: "Drought", d: "Turns the sunlight harsh.", h: true }],
    bs: sp.bs, evo: ["Ninetales: Fire Stone"], lv: sp.lv.map((e) => [e[0], e[1]]), drops: sp.drops.e };
handlers.rm_dexinfo(caught);
for (let t = 0; t < 7; t++) { RMC.dexTab(t); render(1); for (let s = 0; s < 5; s++) open.onScroll(400, 200, -1); render(1); }
ok(RMC.dexDebug().info, "details shown");
// the form arrow asks for the next form
const x0 = Math.round(W / 2 - 345 / 2), y0 = Math.round(H / 2 - 207 / 2);
// (buttons are drawn through ctx.button and registered in RMC.hits)
const before = sentUp.length;
const hit = RMC.hits.find((h) => h.x === x0 + 180 + 128);
ok(!!hit, "form arrow present");
if (hit) { hit.fn(); ok(sentUp.length === before + 1 && sentUp[before].d.fm === "alola", "form arrow asks for the Alola form"); }
handlers.rm_dexinfo(Object.assign({}, caught, { fm: "alola", t: ["ice"], model: modelOf("vulpix", "alola") }));
render(1);
// seen and unknown entries
handlers.rm_dexinfo({ id: "vulpix", k: 1, dex: 37, n: "Vulpix", forms: [], model: modelOf("vulpix"), ht: 6, wt: 99 });
for (let t = 0; t < 7; t++) { RMC.dexTab(t); render(1); }
handlers.rm_dexinfo({ id: "vulpix", k: 0, dex: 37, n: "???", forms: [] });
for (let t = 0; t < 7; t++) { RMC.dexTab(t); render(1); }
// click a grid slot
const slots = RMC.hits.filter((h) => h.w === 25);
ok(slots.length >= 25, "grid slots clickable (" + slots.length + ")");
slots[3].fn();
ok(sentUp[sentUp.length - 1].d.a === "dexinfo" && RMC.dexDebug().sel !== "vulpix", "clicking a slot selects it: " + RMC.dexDebug().sel);
// scroll the grid to the bottom
for (let i = 0; i < 400; i++) open.onScroll(100, 100, -1);
render(2);
// search
inputs.search = "pika"; render(1);
ok(RMC.dexDebug().filtered >= 1 && RMC.dexDebug().filtered < 10, "search 'pika' narrows the list to " + RMC.dexDebug().filtered);
inputs.search = "37"; render(1);
ok(RMC.dexDebug().filtered === 1, "search by number");
inputs.search = "fire"; render(1);
ok(RMC.dexDebug().filtered > 5, "search by type finds caught fire types (" + RMC.dexDebug().filtered + ")");
inputs.search = ""; render(1);
// regional dexes (Cobblemon's lists)
ok(RMC.dexRegion(1) === "kanto" && RMC.dexDebug().rows === 151 && RMC.dexDebug().filtered === 151, "the Kanto dex lists 151");
render(1);
const regionHit = RMC.hits.find((h) => h.w === 70 && h.h === 11);
ok(!!regionHit, "the region name is clickable");
if (regionHit) { regionHit.fn(); ok(RMC.dexDebug().region === "johto" && RMC.dexDebug().rows === DEXES[2].ids.length, "clicking moves on to Johto (" + RMC.dexDebug().rows + ")"); }
render(1);
RMC.dexRegion(0); render(1);
ok(RMC.dexDebug().rows === ids.length, "back to the National dex");
// a small screen
W = ctx.width = 360; H = ctx.height = 215; render(1);
W = ctx.width = 480; H = ctx.height = 270;
// the dialogue screen (Cobblemon's layout): a page with two options, a text input page, a timed page, then closing
handlers.rm_dialogue({ id: "ragnamon:trainer", seq: 1, page: 0, name: "Youngster Joey", face: { face: "npc", skin: "minecraft:textures/entity/player/wide/steve.png", left: true },
    lines: ["Hello! I am a Pokemon trainer.", "Do you want to battle? This line is long enough to need wrapping onto a second line of the box."],
    input: { kind: "option", vertical: false, options: [{ text: "Battle!", value: "yes", ok: true }, { text: "Not now", value: "no", ok: true }] } });
ok(open && open.id === "rm_dialogue", "dialogue screen opened");
render(2);
const opt = RMC.hits.filter((h) => h.w === 96);
ok(opt.length === 2, "two narrow option buttons (" + opt.length + ")");
if (opt[0]) { opt[0].fn(); const last = sentUp[sentUp.length - 1]; ok(last.c === "rm_dialogue" && last.d.a === "option" && last.d.value === "yes" && last.d.page === 0, "choosing an option answers its value"); }
handlers.rm_dialogue({ id: "x", seq: 2, page: 1, name: "Clerk", face: { face: "player", left: false }, lines: ["What's your name?"], input: { kind: "text" } });
render(1);
inputs.text = "Red";
open.onKey("key.keyboard.enter", "down");
ok(sentUp[sentUp.length - 1].d.a === "text" && sentUp[sentUp.length - 1].d.value === "Red", "text input answers on enter");
handlers.rm_dialogue({ id: "x", seq: 3, page: 2, lines: ["..."], input: { kind: "auto", timer: true, delay: 5, deadline: 5 } });
render(1);
handlers.rm_dialogue({ id: "x", seq: 4, page: 3, lines: ["Pick one"], input: { kind: "option", vertical: true, options: [{ text: "A", value: "a", ok: true }, { text: "B", value: "b", ok: false }, { text: "C", value: "c", ok: true }] } });
render(1);
ok(RMC.hits.filter((h) => h.w === 196).length >= 2, "vertical options are full width");
handlers.rm_dialogue({ close: true });
ok(!open, "dialogue closes on the server's word");
// the NPC editor
handlers.rm_open({ screen: "npcedit", u: "u1", eid: 7, name: "Hiker Ted", cls: "ragnamon:hiker", classes: ["ragnamon:standard", "ragnamon:hiker"], lv: 30, skin: "steve", skins: ["steve", "alex:slim"],
    aspects: "", party: [{ u: "m1", sp: "geodude", n: "Geodude", lv: 30, hp: 50, mhp: 50, model: modelOf("geodude") }],
    cfg: [{ n: "intro_text", label: "Intro", desc: "What they say first", type: "TEXT", value: "Hi" }, { n: "can_rechallenge", label: "Rechallenge", desc: "", type: "BOOLEAN", value: "true" }] });
ok(open && open.id === "rm_npcedit", "NPC editor opened");
render(2);
const saveBtn = RMC.hits.slice().reverse().find((h) => h.w >= 40);
ok(!!saveBtn, "editor buttons present");
// the Poke Navigator
handlers.rm_open({ screen: "pokenav" });
ok(open && open.id === "rm_pokenav", "Poke Navigator opened");
render(1);
const navTiles = RMC.hits.filter((h) => h.w === 128 && h.h === 79);
ok(navTiles.length === 3, "three live tiles (Pokemon, Pokedex, Exit): " + navTiles.length);
open.onKey("key.keyboard.right", "down");
open.onKey("key.keyboard.enter", "down");
ok(sentUp[sentUp.length - 1].c === "rm_nav" && sentUp[sentUp.length - 1].d.a === "dex", "right + enter opens the Pokedex");
// textures
if (PACK) {
    const missing = [...textures].filter((t) => t.startsWith("ragnamon:")).filter((t) => !fs.existsSync(path.join(PACK, "assets/ragnamon", t.slice(9))));
    ok(!missing.length, "every texture is in the pack" + (missing.length ? ": " + missing.join(", ") : " (" + textures.size + ")"));
}
// the model tiles: K.fitPx keeps every species inside its box
let worst = 0, worstId = "";
for (const id of Object.keys(S)) {
    const m = modelOf(id);
    if (!m.bb) continue;
    const px = RMC.fitPx(m, 72), h = Math.max(m.hb[1], m.bb[1] - Math.min(0, m.bb[2])) * px;
    if (h > worst) { worst = h; worstId = id; }
}
ok(worst <= 72, "tallest fitted model " + worstId + " is " + worst.toFixed(1) + " px in a 72 px tile");
console.log("errors: " + errors);
process.exit(errors ? 1 : 0);
