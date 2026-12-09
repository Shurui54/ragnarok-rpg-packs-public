// Runs the RagnaMon server scripts against a mock of the toolkit's RPG API in Node and plays a few scenarios
// (starter, spawning, a wild battle to the end, catching, items, evolution, PvP, NPC). Not shipped: a smoke test
// that catches script errors and logic slips before an in-game test.
// usage: node test_harness.js <addon dir> <toolkit checkout>
// The battles run on the toolkit's real battle sandbox (showdown-sim.js + sim-host.js from the engine's resources),
// driven through a small stand-in for the engine's RPG.battles (events delivered at the end of a tick, like the engine).
const fs = require("fs"), path = require("path"), vm = require("vm");
const ADDON = process.argv[2], TOOLKIT = process.argv[3];
let errors = 0;
const log = (...a) => console.log(...a);

// ---------- mock engine ----------
const handlers = {}, net = {}, timers = [], sent = [], BLK = {}, BDATA = {};
let gameTime = 0;
function makeConfig(schema) {
    const defaults = {};
    (function walk(o, prefix) { for (const k of Object.keys(o)) { const v = o[k]; if (v && typeof v === "object" && "default" in v) defaults[prefix + k] = v.default; else if (v && typeof v === "object") walk(v, prefix + k + "."); } })(schema, "");
    return { get: (k) => defaults[k], set: (k, v) => { defaults[k] = v; } };
}
let entSeq = 0;
const ENTS = {};
function makeEntity(type, rpgId, dim, x, y, z) {
    const e = { uuid: "e" + (++entSeq), type, rpgId: rpgId || "", dimension: dim, x, y, z, yaw: 0, height: 1, width: 0.7, living: true, health: 20, maxHealth: 20,
        vars: {}, tags: new Set(), customName: "", invulnerable: false, persistent: false, alive: true, entityId: entSeq, eyeY: y + 1, underWater: false,
        getVar(k, f) { return k in this.vars ? JSON.parse(JSON.stringify(this.vars[k])) : (f === undefined ? null : f); },
        setVar(k, v) { if (v === null) delete this.vars[k]; else this.vars[k] = JSON.parse(JSON.stringify(v)); },
        hasTag(t) { return this.tags.has(t); }, addTag(t) { this.tags.add(t); }, removeTag(t) { this.tags.delete(t); },
        setCustomName(n) { this.customName = n; }, setNameVisible() {}, setScale() {}, setMaxHealth(v) { this.maxHealth = v; }, setHealth(v) { this.health = v; },
        setAI() {}, lookAt() {}, playAnimation() {}, stopAnimation() {}, remove() { this.alive = false; delete ENTS[this.uuid]; }, isAlive() { return this.alive; },
        isPlayer() { return false; }, asPlayer() { return null; }, distanceTo(o) { return Math.hypot(this.x - o.x, this.z - o.z); }, setInvisible() {}, setNoGravity() {},
        clearGoals() {}, addGoal() { return 1; }, teleport(x, y, z) { this.x = x; this.y = y; this.z = z; }, moveTo() {}, isMoving() { return false; }, stopMoving() {},
        setVelocity() {}, mergeNbt() { return true; }, passengers: [], isSneaking() { return !!this.sneak; }, setRotation(y) { this.yaw = y; },
        get rideable() { const d = RPG.mobs._defs[this.rpgId]; return !!(d && d.ride); },
        mount(v) { if (!v.rideable && v.type !== "vehicle") return false; v.passengers.push(this); this.vehicle = v; return true; }, nearby() { return Object.values(ENTS).filter((x) => x !== this); }, raycast() { return { hit: "none" }; } };
    ENTS[e.uuid] = e;
    return e;
}
function makePlayer(name) {
    const p = makeEntity("minecraft:player", "", "minecraft:overworld", 0, 64, 0);
    Object.assign(p, { name, uuid: "u-" + name, inv: {}, mode: "survival", money: 0, chat: [],
        isPlayer() { return true; }, asPlayer() { return this; }, tell(m) { this.chat.push(m); }, tellRich(m) { this.chat.push(JSON.stringify(m)); }, actionbar(m) { this.chat.push("[AB]" + m); },
        playSound() {}, music: [], playMusic(id) { this.music.push(String(id)); }, stopMusic() { this.music.push(""); }, toast(t) { this.chat.push("[TOAST]" + t.title); }, getGameMode() { return this.mode; }, giveItem(i, n) { this.inv[i] = (this.inv[i] || 0) + n; },
        countItem(i) { return this.inv[i] || 0; }, takeItem(i, n) { if ((this.inv[i] || 0) < n) return false; this.inv[i] -= n; return true; }, getHeldItem() { return this.held || "minecraft:air"; },
        addMoney(n) { this.money += n; }, isOp() { return true; }, raycast() { return this._ray || { hit: "none" }; },
        slots: [], getStack(i) { return this.slots[i] ? JSON.parse(JSON.stringify(this.slots[i])) : null; }, setStack(i, st) { this.slots[i] = st ? JSON.parse(JSON.stringify(st)) : null; },
        giveStack(st) { for (let i = 0; i < 36; i++) if (!this.slots[i]) { this.setStack(i, typeof st === "string" ? { id: st, count: 1 } : st); return; } },
        findStack(fn) { for (let i = 0; i < 36; i++) if (this.slots[i] && fn(this.getStack(i))) return i; return -1; } });
    delete ENTS[p.uuid];
    return p;
}
const players = [];
// ---------- RPG.battles on the real simulator ----------
const simCtx = vm.createContext({ console });
const SIMDIR = path.join(TOOLKIT, "common/src/main/resources/ragnarok_rpg/battle");
vm.runInContext(fs.readFileSync(path.join(SIMDIR, "showdown-sim.js"), "utf8") + "\nglobalThis.Sim = Sim;", simCtx, { filename: "showdown-sim.js" });
vm.runInContext(fs.readFileSync(path.join(SIMDIR, "sim-host.js"), "utf8"), simCtx, { filename: "sim-host.js" });
const host = vm.runInContext("__rrt", simCtx);
const BATTLES = {};
let battleSeq = 0, dexLoaded = false, simErrors = 0;
function loadDex(folder, addon) {
    if (dexLoaded) return;
    const NAMES = { species: ["pokedex", "Pokedex"], moves: ["moves", "Moves"], abilities: ["abilities", "Abilities"], items: ["items", "Items"],
        learnsets: ["learnsets", "Learnsets"], types: ["typechart", "TypeChart"], conditions: ["conditions", "Conditions"], rulesets: ["rulesets", "Rulesets"],
        natures: ["natures", "Natures"], tiers: ["formats-data", "FormatsData"], scripts: ["scripts", "Scripts"], aliases: ["aliases", "*"], tags: ["tags", "Tags"], bagitems: ["bagitems", "BagItems"] };
    (function load(dir, rel) {
        for (const f of fs.readdirSync(dir).sort()) {
            const p = path.join(dir, f);
            if (fs.statSync(p).isDirectory()) { load(p, rel + f + "/"); continue; }
            const base = f.replace(/\.(js|json)$/, "");
            const simDir = rel ? "data/" + rel.replace(/\/$/, "") : base === "formats" ? "config" : "data";
            const t = base === "formats" && !rel ? ["formats", "Formats"] : NAMES[base];
            const text = fs.readFileSync(p, "utf8");
            if (f.endsWith(".json")) host.defineJson(simDir + "/" + t[0], t[1], text);
            else host.defineModule(simDir + "/" + t[0], vm.runInContext("(function (exports, module, require) {" + text + "\n})", simCtx, { filename: rel + f }));
        }
    })(path.join(ADDON, "data", folder), "");
    host.finish();
    dexLoaded = true;
}
function makeBattle(spec) {
    const id = "mb" + (++battleSeq);
    host.create(id);
    const b = { id, dex: spec.dex, ended: false, state: "active", winner: "", turn: 0, _h: {}, _side: {}, _req: {}, _ai: {}, _q: [],
        on(t, fn) { (this._h[t] = this._h[t] || []).push(fn); return this; },
        _emit(t, ev) { ev.type = t; ev.battle = this; (this._h[t] || []).concat(this._h["*"] || []).forEach((fn) => { try { fn(ev); } catch (e) { errors++; log("BATTLE HANDLER ERROR", t, e.stack.split("\n").slice(0, 4).join(" | ")); } }); },
        write(text) { this._q.push(text); return this; },
        choose(side, c) { return this.write(">" + side + " " + c); },
        forfeit(side) { return this.write(">forcelose " + side); },
        forceWin(side) { return this.write(side ? ">forcewin " + side : ">forcetie"); },
        capture(t, th) { return this.write(">capture " + t + (th ? " " + th : "")); },
        captureFail(t, th, sh) { return this.write(">capturefail " + t + " " + (th || "-") + " " + (sh || 0)); },
        useItem(side, target, item, data) { return this.choose(side, "useitem " + target + " " + item + (data ? " " + [].concat(data).join(" ") : "")); },
        timer() { return this; }, scriptAi(side, fn) { this._ai[side] = fn; return this; },
        request(side) { return this._req[side] || null; },
        sideState(side) { return this._side[side] || null; },
        end() { if (this.state === "closed") return; this.state = "closed"; host.destroy(id); delete BATTLES[id]; this._emit("closed", {}); } };
    BATTLES[id] = b;
    const seed = spec.seed || [battleSeq, 7, 7, 7];
    host.write(id, ">start " + JSON.stringify({ formatid: spec.format, seed, captureUsesTurn: spec.captureUsesTurn, itemUsesTurn: spec.itemUsesTurn }));
    spec.players.forEach((pl, i) => {
        const side = "p" + (i + 1);
        if (typeof pl.ai === "function") b._ai[side] = pl.ai;
        else if (pl.ai) host.setAi(id, side, JSON.stringify(pl.ai === true ? {} : pl.ai));
    });
    host.write(id, spec.players.map((pl, i) => ">player p" + (i + 1) + " " + JSON.stringify({ name: pl.name, team: pl.team })).join("\n"));
    return b;
}
/** One engine tick for every battle: queued writes go in, the simulator's output comes back as events. */
function pumpBattles() {
    Object.values(BATTLES).forEach((b) => {
        const q = b._q; b._q = [];
        q.forEach((t) => { try { host.write(b.id, t); } catch (e) { b._emit("error", { side: "", message: String(e) }); } });
        for (let i = 0; i < 50 && host.pump(b.id) > 0; i++);
        const outs = JSON.parse(host.drain());
        outs.forEach((o) => {
            if (o.type === "update") { const ls = o.omniscient.split("\n").filter(Boolean); b._log = (b._log || []).concat(ls).slice(-4000); b._emit("update", { omniscient: ls }); }
            else if (o.type === "sideupdate") {
                if (o.data.startsWith("|request|")) {
                    const r = JSON.parse(o.data.slice(9));
                    b._req[o.side] = r;
                    if (b._ai[o.side]) { if (!r.wait) { const c = b._ai[o.side](r, b); b.choose(o.side, c || "default"); } }
                    else b._emit("request", { side: o.side, request: r, wait: !!r.wait });
                } else if (o.data.startsWith("|error|")) { if (b._ai[o.side]) { simErrors++; log("AI CHOICE ERROR", o.data.slice(0, 200)); } b._emit("error", { side: o.side, message: o.data.slice(7) }); }
            } else if (o.type === "sidestate") b._side = JSON.parse(o.data);
            else if (o.type === "end") { const d = JSON.parse(o.data); b.ended = true; b.state = "ended"; b.winner = d.winner || ""; b._emit("end", { winner: b.winner, data: d }); }
            else if (o.type === "error") { simErrors++; log("SIM ERROR", String(o.data).split("\n").slice(0, 3).join(" | ")); b._emit("error", { side: "", message: o.data, fatal: true }); }
        });
    });
}
const RPG = {
    battles: { available: () => true, defineDex(id, spec) { loadDex(spec.folder || spec, spec.addon); return id; }, create: (spec) => makeBattle(spec), get: (id) => BATTLES[id] || null, list: () => Object.values(BATTLES) },
    apiLevel: 5, log: (m) => log("[RPG.log]", m), platform: { has: (n) => n === "rideableMobs" },
    config: { define: (n, s) => makeConfig(s) },
    perms: { group() {}, has: () => true },
    files: { readFrom: (a, n) => JSON.parse(fs.readFileSync(path.join(ADDON, "data", n), "utf8")), read: () => null },
    project: { configure() {} },
    mobs: { _defs: {}, define(id, d) { this._defs[id] = d; return id; } },
    npcs: { _defs: {}, define(id, d) { this._defs[id] = d; return id; } },
    items: { _n: 0, _ids: {}, define(n, d) { this._ids[n] = "item_" + (++this._n); this._ids[n + "#def"] = d; return this._ids[n]; }, throwable(n, d, p) { const r = this.define(n, d); this._ids[n + "#proj"] = p; return r; }, id(n) { return this._ids[n] || null; }, name: (i) => i },
    blocks: { _d: {}, _be: {}, define(n, d) { this._d[n] = d; return "block_1"; }, id: (n) => "ragnarok_rpg:block_" + n,
        entityAt(d, x, y, z) {
            const k = x + "," + y + "," + z, b = BLK[k];
            if (!b) return null;
            const name = b.split("[")[0].replace("ragnarok_rpg:block_", "");
            const def = this._d[name];
            if (!def || !def.blockEntity) return null;
            if (!this._be[k]) { const be = { dimension: d, x, y, z, valid: true, _data: {}, save() {} };
                Object.defineProperty(be, "data", { get() { return this._data; }, set(v) { this._data = JSON.parse(JSON.stringify(v)); } }); this._be[k] = be; }
            return this._be[k];
        } },
    tags: { add() {}, has: (k, id, t) => ((t === "ragnamon:natural" || t === "minecraft:dirt" || t === "ragnamon:berry_wild_soil") && id === "minecraft:grass_block")
        || (t === "ragnamon:berry_soil" && id === "minecraft:farmland") || (t === "ragnamon:berry_replaceable" && id === "minecraft:air") },
    loot: { _r: [], modify(t, r) { this._r.push([t, r]); return "r" + this._r.length; } },
    recipes: { _n: 0, addShaped() { this._n++; }, addShapeless() { this._n++; }, addSmelting() { this._n++; }, addBlasting() {}, addSmoking() {}, addCampfire() {}, addBrewing() { this._n++; } },
    on(name, fn) { (handlers[name] = handlers[name] || []).push(fn); return fn; },
    net: { on(c, fn) { net[c] = fn; }, send(p, c, d) { sent.push({ p: p.name, c, d }); } },
    schedule(n, fn) { timers.push({ at: gameTime + Math.max(1, n), fn }); return timers.length; },
    keys: { _k: {}, define(id, d) { this._k[id] = d; } },
    commands: { _c: {}, register(n, d) { this._c[n] = d; } },
    server: { players: () => players, player: (n) => players.find((p) => p.name === n) || null, runCommand() {} },
    world: {
        spawnNpc(dim, id, x, y, z) { if (!RPG.npcs._defs[id]) throw new Error("no npc " + id); return makeEntity("ragnarok_rpg:npc", id, dim, x, y, z); },
        spawnMob(dim, id, x, y, z) { if (!RPG.mobs._defs[id]) throw new Error("no mob " + id); return makeEntity("ragnarok_rpg:mob", id, dim, x, y, z); },
        entityByUuid: (u) => ENTS[u] || null, entityAny: (u) => ENTS[u] || null, spawnEntity: () => "disp1", removeEntity: () => "x",
        gameTime: () => gameTime, timeOfDay: () => 6000, getTime: () => 6000, isDay: () => true, moonPhase: () => 0,
        biomeAt: () => "minecraft:plains", biomeIs: (d, x, y, z, list) => [].concat(list).some((b) => /plains|forest|overworld|temperate|grassland|apricorns_dense/.test(b)),
        generatedHeight: () => 63, heightRange: () => ({ min: -64, max: 320 }),
        getBlock: (d, x, y, z) => { const b = BLK[x + "," + y + "," + z]; return b !== undefined ? b.split("[")[0] : y <= 63 ? "minecraft:grass_block" : "minecraft:air"; },
        getBlockState: (d, x, y, z) => { const b = BLK[x + "," + y + "," + z]; return b !== undefined ? b : y <= 63 ? "minecraft:grass_block" : "minecraft:air"; },
        setBlock(d, x, y, z, id) { BLK[x + "," + y + "," + z] = id; delete BDATA[x + "," + y + "," + z]; }, surfaceY: () => 64,
        isReplaceable: (d, x, y, z) => y > 63, light: () => ({ block: 0, sky: 15, combined: 15 }), canSeeSky: () => true, weather: () => ({ raining: false, thundering: false }),
        entityIdsNear: () => [], particle() {}, particleLine() {}, sound() {}, dropItem() {}, getBlockData: (d, x, y, z) => BDATA[x + "," + y + "," + z] || null, setBlockData(d, x, y, z, v) { BDATA[x + "," + y + "," + z] = v; }, gameRule: () => true
    }
};
const ctx = vm.createContext({ RPG, console, Math, JSON, Date });
function run(f) {
    try { vm.runInContext(fs.readFileSync(f, "utf8"), ctx, { filename: f }); }
    catch (e) { errors++; log("LOAD ERROR", f, e.stack.split("\n").slice(0, 3).join(" | ")); }
}
for (const dir of ["shared", "scripts"]) {
    const d = path.join(ADDON, dir);
    if (fs.existsSync(d)) fs.readdirSync(d).filter((f) => f.endsWith(".js")).sort().forEach((f) => run(path.join(d, f)));
}
function fire(name, ...args) { let out; (handlers[name] || []).forEach((fn) => { try { const r = fn(...args); if (r !== undefined) out = r; } catch (e) { errors++; log("HANDLER ERROR", name, e.stack.split("\n").slice(0, 4).join(" | ")); } }); return out; }
function advance(n) {
    for (let i = 0; i < n; i++) {
        gameTime++;
        pumpBattles();
        const due = timers.filter((t) => t.at <= gameTime);
        due.forEach((t) => { timers.splice(timers.indexOf(t), 1); try { t.fn(); } catch (e) { errors++; log("TIMER ERROR", e.stack.split("\n").slice(0, 4).join(" | ")); } });
        if (gameTime % 20 === 0) fire("serverTick");
        if (gameTime % 2 === 0) (handlers.serverTick || []).length;
    }
}
function msg(p, c, d) { try { net[c](p, d); } catch (e) { errors++; log("NET ERROR", c, e.stack.split("\n").slice(0, 4).join(" | ")); } }
const RM = ctx.RM;

// ---------- scenarios ----------
log("mobs defined:", Object.keys(RPG.mobs._defs).length, " items:", RPG.items._n, " recipes:", RPG.recipes._n, " keys:", Object.keys(RPG.keys._k).join(","));
const A = makePlayer("Ash"), G = makePlayer("Gary");
players.push(A, G);
fire("playerJoin", A); fire("playerJoin", G);
advance(80);
log("starter screen sent:", sent.some((s) => s.c === "rm_open" && s.d.screen === "starter"));
msg(A, "rm_starter", { sp: "charmander" });
msg(G, "rm_starter", { sp: "squirtle" });
advance(20);
log("Ash party:", RM.store.party(A).map((m) => m.sp + " L" + m.lv + " " + m.mv.map((x) => x.id).join("/")).join(", "));

// spawning
let spawned = 0;
for (let i = 0; i < 60; i++) if (RM.spawn.trySpawn(A)) spawned++;
log("spawn attempts 60 -> spawned", spawned, Object.values(ENTS).filter((e) => e.tags.has("rm_wild")).slice(0, 6).map((e) => e.rpgId + ":" + e.getVar("rm").lv).join(" "));

// a wild battle to the end
/** The last battle screen state a player was sent. */
function lastState(p) {
    for (let i = sent.length - 1; i >= 0; i--) {
        const x = sent[i];
        if (x.p !== p.name) continue;
        if (x.c === "rm_battle") return x.d;
        if (x.c === "rm_battle_ev") return x.d.state;
    }
    return null;
}
/** Answers every open request like a player clicking on the battle screen (random moves and targets, first switch). */
function answer(q, st, chooser) {
    if (!st || !st.need || st.waiting || st.over) return false;
    let did = false;
    st.slots.forEach((sl, i) => {
        if (!sl.need || sl.done) return;
        if (st.need === "switch") {
            const used = {};
            const m = st.me.team.find((x) => x.hp > 0 && !st.me.actives.some((a) => a && a.u === x.u) && !used[x.u]);
            msg(q, "rm_battle", m ? { a: "switch", slot: i, u: m.u } : { a: "pass", slot: i });
        } else {
            const c = chooser ? chooser(q, st, sl, i) : null;
            if (c) { c.slot = i; msg(q, "rm_battle", c); }
            else {
                const ok = sl.moves.filter((m) => m.ok);
                const mv = ok[Math.floor(Math.random() * ok.length)] || sl.moves[0];
                const t = mv.tg && mv.tg.length ? mv.tg[Math.floor(Math.random() * mv.tg.length)].loc : undefined;
                msg(q, "rm_battle", { a: "move", slot: i, i: mv.i, target: t });
            }
        }
        did = true;
    });
    return did;
}
function battleUntilOver(p, maxTurns, chooser) {
    let B = RM.battle.of(p), turns = 0, loops = 0;
    while (B && !B.over && turns < maxTurns && loops++ < maxTurns * 20) {
        advance(40);
        B = RM.battle.of(p);
        if (!B || B.over) break;
        B.sides.forEach((S) => {
            if (S.kind !== "player") return;
            const q = players.find((x) => x.uuid === S.uuid);
            const st = RM.battle.stateFor(B, q);
            if (answer(q, st, chooser)) turns++;
        });
        if (B.turn > maxTurns) break;
    }
    advance(600);
    return B ? B.turn : 0;
}
let wild = RM.world.spawn("minecraft:overworld", 5, 64, 5, RM.mon.create("pidgey", 4, {}), null);
A.inv.rm_poke_ball = 10;
let B = RM.battle.startWild(A, wild, null);
log("wild battle started:", !!B, B && B.sides.map((S) => S.kind + ":" + S.mons.map((m) => m.sp).join("/")).join(" vs "));
let t = battleUntilOver(A, 40);
log("battle turns:", t, "battle still on:", !!RM.battle.of(A), "Ash charmander:", JSON.stringify(RM.store.party(A).map((m) => ({ sp: m.sp, lv: m.lv, xp: m.xp, hp: m.hp, ev: m.ev }))));
const evs = sent.filter((s) => s.c === "rm_battle_ev" && s.p === "Ash").flatMap((s) => s.d.events.filter((e) => e.k === "log").map((e) => e.text));
log("log sample:", evs.slice(0, 14).join(" | "));

// catching in battle
wild = RM.world.spawn("minecraft:overworld", 5, 64, 5, RM.mon.create("rattata", 3, {}), null);
B = RM.battle.startWild(A, wild, null);
advance(60);
msg(A, "rm_battle", { a: "item", slot: 0, item: "master_ball" });
A.inv.rm_master_ball = 1;
msg(A, "rm_battle", { a: "item", slot: 0, item: "master_ball" });
advance(800);
log("after master ball: party", RM.store.party(A).map((m) => m.sp + " ball:" + m.ball).join(", "), "in battle:", !!RM.battle.of(A));

// catching out of battle by throwing
wild = RM.world.spawn("minecraft:overworld", 5, 64, 5, RM.mon.create("caterpie", 2, {}), null);
let sentMark = sent.length;
RM.capture.onBallHit(A, wild, "ultra_ball", 5, 64, 5, { dimension: "minecraft:overworld" });
advance(300);
{
    const cues = sent.slice(sentMark).filter((m) => m.c === "rm_vfx").map((m) => m.d.fx);
    log("capture cues:", cues.join(","));
}
log("after thrown ultra ball:", RM.store.party(A).map((m) => m.sp).join(","), A.chat.slice(-2).join(" / "));

{ const held = Object.keys(RM.ITEM_IDS).filter((k) => { const d = RPG.items._ids["rm_" + k + "#def"]; return d && d.type === "consumable" && d.useTime !== 0 && !d.food; }); log("consumables held in use (none expected without moreUseAnims):", held.join(",") || "none"); if (held.length) errors++; }
// items, candy, evolution
const ch = RM.store.party(A)[0];
A.inv.rm_rare_candy = 20; A.inv.rm_potion = 3;
for (let i = 0; i < 12; i++) msg(A, "rm_pick", { item: "rare_candy", u: ch.u });
let c2 = RM.store.find(A, ch.u).mon;
log("charmander after candies: L" + c2.lv, "pevo:", c2.pevo, "plearn:", c2.plearn);
msg(A, "rm_evolve", { u: ch.u });
c2 = RM.store.find(A, ch.u).mon;
log("after evolve:", c2.sp, "L" + c2.lv, "hp", c2.hp + "/" + RM.mon.maxHp(c2));
// item evolution
const ev = RM.mon.create("eevee", 20, {}); RM.store.add(A, ev); A.inv.rm_water_stone = 1;
msg(A, "rm_pick", { item: "water_stone", u: ev.u });
log("eevee + water stone ->", RM.store.find(A, ev.u).mon.sp);

// send out / recall
RM.store.select(A, 0);
log("party0", JSON.stringify(RM.store.party(A)[0]).slice(0,120), A.chat.slice(-3));
const so = RM.out.sendOut; RM.out.sendOut = function () { log("sendOut called", arguments[1]); const r = so.apply(null, arguments); log("->", !!r); return r; };
log("battle?", !!RM.battle.of(A), "sel", RM.store.selected(A));
RPG.keys._k.rm_throw.onPress(A);
RM.out.sendOut = so;
log("chat after throw", A.chat.slice(-2)); try { const r = RM.out.sendOut(A, RM.store.party(A)[0].u, false); log("direct sendOut", !!r, RM.out.uidOf(A)); } catch (e) { log("sendOut threw", e.stack); }
log("sent out:", RM.out.uidOf(A) === RM.store.party(A)[0].u);
RPG.keys._k.rm_throw.onPress(A);
log("recalled:", RM.out.uidOf(A) === null);

// PvP
RM.battle.challenge(A, G);
msg(G, "rm_battle", {});
RPG.commands._c.pokebattle.run(G, ["accept"]);
log("pvp started:", !!RM.battle.of(A) && RM.battle.of(A) === RM.battle.of(G));
battleUntilOver(A, 60);
log("pvp over:", !RM.battle.of(A));

// NPC trainer
RM.store.party(A).forEach((m) => RM.mon.healFull(m));
const party = RM.store.party(A); party.forEach((m) => RM.mon.healFull(m)); RM.store.setParty(A, party);
let res = null;
ctx.RAGNAMON.battleNpc(A, { name: "Brock", team: [ctx.RAGNAMON.create("geodude", 8), ctx.RAGNAMON.create("onix", 10)], onEnd: (b, w) => { res = w; } });
battleUntilOver(A, 80);
log("npc battle result:", res);

// doubles PvP and an NPC triple battle, with targets
function fresh(p, list) { RM.store.setParty(p, list.map((x) => { const m = RM.mon.create(x[0], x[1], {}); return m; })); }
fresh(A, [["pikachu", 30], ["bulbasaur", 30], ["geodude", 30], ["pidgey", 30]]);
fresh(G, [["squirtle", 30], ["oddish", 30], ["machop", 30]]);
RM.battle.challenge(A, G, "doubles");
RPG.commands._c.pokebattle.run(G, ["accept"]);
B = RM.battle.of(A);
log("doubles pvp started:", !!B && B.n === 2);
advance(40);
const dst = RM.battle.stateFor(B, A);
log("doubles slots:", dst.slots.length, "targets of move 1:", JSON.stringify(dst.slots[0].moves[0].tg));
battleUntilOver(A, 200);
if (RM.battle.of(A)) { const bb = RM.battle.of(A); log("DOUBLES STUCK turn", bb.turn, bb.sides.map((S) => S.name + " req " + !!S.req + " sent " + S.sent + " pending " + JSON.stringify(S.pending) + " act " + S.act.join(",")).join(" || "));
    [A, G].forEach((q) => log("  state", q.name, JSON.stringify(RM.battle.stateFor(bb, q)).slice(0, 700)));
    log("  last lines", bb.lines.slice(-12).join(" ")); }
log("doubles pvp over:", !RM.battle.of(A), "Ash party hp:", RM.store.party(A).map((m) => m.sp + ":" + m.hp + " xp " + m.xp).join(", "));
const dlog = sent.filter((s) => s.c === "rm_battle_ev" && s.p === "Gary").flatMap((s) => s.d.events.filter((e) => e.k === "log").map((e) => e.text));
log("doubles log (Gary's view):", dlog.slice(0, 10).join(" | "));
fresh(A, [["pikachu", 40], ["bulbasaur", 40], ["geodude", 40], ["pidgey", 40]]);
res = null;
ctx.RAGNAMON.battleNpc(A, { name: "Ace Trainer", format: "triples", team: [ctx.RAGNAMON.create("onix", 30), ctx.RAGNAMON.create("zubat", 30), ctx.RAGNAMON.create("vulpix", 30), ctx.RAGNAMON.create("psyduck", 30)], onEnd: (b, w) => { res = w; } });
log("triples started:", !!RM.battle.of(A) && RM.battle.of(A).n === 3);
battleUntilOver(A, 120);
log("npc triples result:", res);

// bag items in a battle: a potion on a hurt Pokemon, a revive in doubles, refused when it would do nothing
fresh(A, [["machop", 20], ["abra", 20]]);
let pa = RM.store.party(A); pa[0].hp = 5; pa[1].hp = 0; RM.store.setParty(A, pa);
A.inv.rm_potion = 2; A.inv.rm_revive = 1;
wild = RM.world.spawn("minecraft:overworld", 5, 64, 5, RM.mon.create("magikarp", 5, {}), null);
B = RM.battle.startWild(A, wild, null);
advance(60);
msg(A, "rm_battle", { a: "item", slot: 0, item: "revive", u: pa[0].u });
log("revive on a standing Pokemon refused:", A.inv.rm_revive === 1);
msg(A, "rm_battle", { a: "item", slot: 0, item: "potion", u: pa[0].u });
advance(80);
log("potion used:", A.inv.rm_potion === 1, "machop hp after:", (B.sides[0].mons.find((m) => m.sp === "machop") || {}).hp);
msg(A, "rm_battle", { a: "item", slot: 0, item: "revive", u: pa[1].u });
advance(80);
log("revive used:", A.inv.rm_revive === 0, "abra hp after:", (B.sides[0].mons.find((m) => m.sp === "abra") || {}).hp);
msg(A, "rm_battle", { a: "run" });
advance(200);
log("ran away:", !RM.battle.of(A), "wild still there and healed:", !!RPG.world.entityByUuid(wild.uuid), wild.getVar("rm").hp === RM.mon.maxHp(wild.getVar("rm")));
log("party written back:", RM.store.party(A).map((m) => m.sp + ":" + m.hp).join(", "));

// a ball thrown in the world during a battle (Cobblemon: it is that turn's action)
fresh(A, [["charmander", 10]]);
wild = RM.world.spawn("minecraft:overworld", 5, 64, 5, RM.mon.create("weedle", 3, {}), null);
B = RM.battle.startWild(A, wild, null);
advance(60);
RM.capture.onBallHit(A, wild, "master_ball", 5, 64, 5, { dimension: "minecraft:overworld" });
advance(400);
log("caught with a thrown ball in battle:", RM.store.party(A).some((m) => m.sp === "weedle"), "in battle:", !!RM.battle.of(A));

// Terastallization needs the Tera Orb key item (Cobblemon's key items)
fresh(A, [["charmander", 30]]);
wild = RM.world.spawn("minecraft:overworld", 5, 64, 5, RM.mon.create("bulbasaur", 30, {}), null);
B = RM.battle.startWild(A, wild, null);
advance(60);
log("can tera without the orb:", !!RM.battle.stateFor(B, A).slots[0].canTera);
RM.battle.end(B, -1, "cancelled"); advance(400);
A.setVar("rm.keyItems", ["tera_orb"]);
wild = RM.world.spawn("minecraft:overworld", 5, 64, 5, RM.mon.create("bulbasaur", 30, {}), null);
B = RM.battle.startWild(A, wild, null);
advance(60);
log("can tera with the orb:", RM.battle.stateFor(B, A).slots[0].canTera);
msg(A, "rm_battle", { a: "move", slot: 0, i: 1, gimmick: "terastal" });
advance(80);
const tlog = sent.filter((s) => s.c === "rm_battle_ev" && s.p === "Ash").slice(-3).flatMap((s) => s.d.events.filter((e) => e.k === "log").map((e) => e.text));
log("tera log:", tlog.filter((t) => /Terastallized/.test(t)).join(" | "));
msg(A, "rm_battle", { a: "forfeit" });
advance(300);
log("forfeit ended it:", !RM.battle.of(A));

// PC moves and storage
for (let i = 0; i < 8; i++) RM.store.add(A, RM.mon.create("magikarp", 5, {}));
log("party size", RM.store.party(A).length, "box0 used", RM.store.box(A, 0).filter(Boolean).length);
msg(A, "rm_ui", { a: "pcmove", from: { where: "pc", box: 0, idx: 0 }, to: { where: "pc", box: 0, idx: 5 } });
log("pc move ok:", !!RM.store.box(A, 0)[5]);

// forms (Cobblemon's regional and cosmetic forms)
function expect(ok, label) { log((ok ? "ok   " : "FAIL ") + label); if (!ok) errors++; }
{
    const v = RM.mon.create("vulpix", 20, { form: "alolan" });
    expect(v && v.fm === "alola" && RM.mon.types(v).join() === "ice", "alolan vulpix is ice type: " + (v && RM.mon.types(v).join()));
    expect(/vulpix_alolan/.test(RM.modelOf(v).geo.model), "alolan vulpix uses its own model: " + RM.modelOf(v).geo.model);
    expect(RM.world.mobId(v) === "rm_vulpix_f_alola", "alolan vulpix mob id " + RM.world.mobId(v));
    expect(!!RPG.mobs._defs[RM.world.mobId(v)], "form mob is defined");
    expect(["snowcloak", "snowwarning"].indexOf(v.ab) >= 0, "alolan ability " + v.ab);
    expect(RM.mon.create("venusaur", 50, { form: "mega" }).fm === undefined, "battle-only forms are refused at creation");
    const party0 = RM.store.party(A);
    RM.store.setParty(A, [v]); A.inv.rm_ice_stone = 1;
    msg(A, "rm_pick", { item: "ice_stone", u: v.u });
    const nv = RM.store.find(A, v.u).mon;
    expect(nv.sp === "ninetales" && nv.fm === "alola", "alolan vulpix + ice stone -> " + nv.sp + "/" + nv.fm);
    // a wild battle with a form on each side: the simulator gets the form's species
    RM.store.setParty(A, [RM.mon.create("meowth", 30, { form: "galar" })]);
    const w = RM.world.spawn("minecraft:overworld", 5, 64, 5, RM.mon.create("sandshrew", 25, { form: "alola" }), null);
    const fb = RM.battle.startWild(A, w, null);
    advance(40);
    const blog = fb && fb.b ? fb.b._log || [] : [];
    expect(blog.some((l) => /\|switch\|p1a: .*\|Meowth-Galar/.test(l)) && blog.some((l) => /\|switch\|p2a: .*\|Sandshrew-Alola/.test(l)), "battle sends form species to the simulator");
    // spectating
    const sp0 = sent.length;
    expect(RM.battle.spectate(G, A) === true, "Gary spectates Ash's battle");
    battleUntilOver(A, 40);
    const gev = sent.slice(sp0).filter((x) => x.p === "Gary" && x.c === "rm_battle_ev");
    expect(gev.length > 0 && gev.every((x) => x.d.state.spectator && !x.d.state.need), "spectator gets events with nothing to choose (" + gev.length + ")");
    expect(gev.every((x) => x.d.events.every((e) => e.k !== "hp" || e.pct)), "spectator sees HP in percent");
    advance(400);
    expect(sent.slice(sp0).some((x) => x.p === "Gary" && x.c === "rm_battle" && x.d.closed), "spectator screen closes at the end");
    RM.store.setParty(A, party0);
    // property strings
    const before = RM.store.party(A).length + RM.store.box(A, 0).filter(Boolean).length;
    RPG.commands._c.pokegive.run(A, ["raichu", "level=30", "alolan", "shiny", "nature=modest"]);
    const all = RM.store.party(A).concat(RM.store.box(A, 0).filter(Boolean));
    const r = all.find((m) => m.sp === "raichu");
    expect(r && r.fm === "alola" && r.lv === 30 && r.sh && r.nat === "modest", "/pokegive raichu level=30 alolan shiny nature=modest");
    expect(all.length === before + 1, "one Pokemon given");
    RPG.commands._c.pokespawn.run(A, ["rattata", "alolan", "level=7"]);
    expect(Object.values(ENTS).some((e) => e.rpgId === "rm_rattata_f_alola" && e.getVar("rm").lv === 7), "/pokespawn rattata alolan level=7");
    // /querylearnset, /checkspawn, /clearpc
    {
        const c0 = A.chat.length, slot = String(RM.store.party(A).length);
        const lead = RM.speciesOf(RM.store.party(A)[RM.store.party(A).length - 1]);
        RPG.commands._c.querylearnset.run(A, ["Ash", slot, lead.lv[0][1]]);
        RPG.commands._c.querylearnset.run(A, ["Ash", slot, "vcreate"]);
        const q = A.chat.slice(c0);
        expect(/can learn .*level/.test(q[0] || "") && /can't learn/.test(q[1] || ""), "/querylearnset answers yes with the way, and no (" + q.join(" / ") + ")");
        const r = RM.spawn.check(A, null);
        expect(r && Array.isArray(r.list) && r.list.every((e) => e.chance > 0 && e.chance <= 1), "checkspawn lists chances (" + r.list.length + " at " + r.position + ")");
        expect(r.list.length === 0 || Math.abs(r.list.reduce((a, e) => a + e.chance, 0) - 1) < 1e-6, "checkspawn chances add up to one");
        RPG.commands._c.checkspawn.run(A, []);
        const pcBefore = RM.store.box(A, 0).filter(Boolean).length;
        RPG.commands._c.clearpc.run(A, ["Ash"]);
        expect(pcBefore > 0 && RM.store.box(A, 0).filter(Boolean).length === 0, "/clearpc empties the PC (" + pcBefore + " before)");
    }
    // form spawns from Cobblemon's pool
    expect(RM.SPAWNS.spawns.some((e) => e.s === "vulpix" && e.f === "alola"), "spawn pool has alolan vulpix");
}
// battle visuals reach the players near the battle
{
    const kinds = {};
    sent.filter((x) => x.c === "rm_vfx").forEach((x) => { kinds[x.d.fx] = (kinds[x.d.fx] || 0) + 1; });
    log("visuals sent:", JSON.stringify(kinds));
    expect(kinds.move > 0 && kinds.hurt > 0 && kinds.sendout > 0, "move, hit and send-out visuals were sent");
    expect(sent.filter((x) => x.c === "rm_vfx" && x.d.fx === "move").every((x) => typeof x.d.e === "number" && Array.isArray(x.d.to) && x.d.t), "move visuals carry the user, targets and type");
}
// Pokedex screen
{
    A.setVar("rm.dex", { bulbasaur: 1, vulpix: 2 });
    RM.store.catch(A, "ninetales");
    expect(RM.store.dex(A).ninetales === 2 && RM.store.dex(A).vulpix === 2, "catching marks the species caught, pre-evolutions kept");
    RM.store.catch(A, "venusaur");
    expect(RM.store.dex(A).ivysaur === 1, "catching marks unseen pre-evolutions seen");
    const d0 = sent.length;
    RPG.commands._c.pokedex.run(A, []);
    const parts = sent.slice(d0).filter((x) => x.p === "Ash" && x.c === "rm_dex");
    const rows = parts.flatMap((x) => x.d.rows.split("\n"));
    expect(parts.length >= 2 && parts.every((x) => x.d.of === parts.length) && JSON.stringify(parts).length < parts.length * 30000, "/pokedex sends the list in pieces under the size cap (" + parts.length + ")");
    expect(rows.length === Object.keys(RM.SPECIES).filter((k) => RM.SPECIES[k].dex > 0).length, "every numbered species is listed (" + rows.length + ")");
    expect(rows[0].split("|")[2] === "1" && rows.some((r) => /^vulpix\|Vulpix\|37\|fire\|2$/.test(r)) && rows.some((r) => /^charmander\|\|4\|\|0$/.test(r)), "list carries number, name and types only as far as known");
    msg(A, "rm_ui", { a: "dexinfo", id: "vulpix", fm: "alola" });
    let info = sent[sent.length - 1].d;
    expect(info.k === 2 && info.fm === "alola" && info.t.join() === "ice" && /vulpix_alolan/.test(info.model.geo.model) && info.desc && info.ab.length === 2 && info.bs.length === 6, "caught entry has the form's types, model, entry and abilities");
    expect(info.evo.some((e) => /Ninetales \(Alola\): Ice Stone/.test(e)), "alolan vulpix evolution reads " + info.evo.join(" / "));
    msg(A, "rm_ui", { a: "dexinfo", id: "bulbasaur" });
    info = sent[sent.length - 1].d;
    expect(info.k === 1 && info.model && !info.desc && !info.t && info.ht > 0, "seen entry shows model and size only");
    msg(A, "rm_ui", { a: "dexinfo", id: "ivysaur" });
    expect(sent[sent.length - 1].d.evo === undefined, "seen-only entries hide evolutions");
    msg(A, "rm_ui", { a: "dexinfo", id: "charmander" });
    info = sent[sent.length - 1].d;
    expect(info.k === 0 && info.n === "???" && !info.model, "unknown entry shows only its number");
    msg(A, "rm_ui", { a: "dexinfo", id: "venusaur" });
    expect(sent[sent.length - 1].d.pre === "Ivysaur", "evolves-from is listed");
    msg(A, "rm_ui", { a: "dexmodels", ids: ["vulpix", "charmander", "bulbasaur"] });
    const ms = sent[sent.length - 1].d.models;
    expect(ms.vulpix && ms.bulbasaur && !ms.charmander, "slot models only for seen species");
    ["eevee", "gloom", "slowpoke", "tyrogue", "inkay", "wurmple", "applin"].forEach((id) => (RM.species(id).evo || []).forEach((e) => log("   evo text", id, "->", e.to, ":", RM.ui.evoText(e))));
}
// apricorn trees
{
    const AP = RM.apricorns, defs = RPG.blocks._d;
    expect(defs.rm_apricorn_log && defs.rm_apricorn_leaves && AP.COLORS.every((c) => defs["rm_" + c + "_apricorn_sapling"] && [0, 1, 2, 3].every((a) => defs["rm_" + c + "_apricorn_" + a])), "log, leaves, 7 saplings and 28 apricorn stages defined");
    const sap = AP.ids.rm_red_apricorn_sapling;
    RPG.world.setBlock("minecraft:overworld", 100, 64, 100, sap);
    let grew = false;
    for (let i = 0; i < 400 && !grew; i++) { defs.rm_red_apricorn_sapling.onRandomTick("minecraft:overworld", 100, 64, 100); grew = RPG.world.getBlock("o", 100, 64, 100) === AP.ids.rm_apricorn_log; }
    expect(grew, "a sapling grows into a tree on random ticks");
    const logs = [0, 1, 2, 3, 4].every((dy) => RPG.world.getBlock("o", 100, 64 + dy, 100) === AP.ids.rm_apricorn_log);
    const leaves = Object.keys(BLK).filter((k) => BLK[k] === AP.ids.rm_apricorn_leaves).length;
    const fruit = Object.keys(BLK).filter((k) => /\[facing=/.test(BLK[k])).map((k) => [k.split(",").map(Number), AP.at("o", ...k.split(",").map(Number))]);
    expect(logs && leaves > 40, "five-log trunk in leaves (" + leaves + " leaves)");
    expect(fruit.length >= 4 && fruit.length <= 8 && fruit.every((f) => f[1].color === "red" && f[1].age === 0), "4 to 8 unripe red apricorns hang off it (" + fruit.length + ")");
    const DIR = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }, OPP = { north: "south", south: "north", east: "west", west: "east" };
    expect(fruit.every((f) => { const d = DIR[OPP[f[1].facing]]; return RPG.world.getBlock("o", f[0][0] + d[0], f[0][1], f[0][2] + d[1]) === AP.ids.rm_apricorn_leaves; }), "every apricorn's model side touches leaves");
    // ripen one fully, then pick it
    const [pos] = fruit[0];
    for (let i = 0; i < 200; i++) { const b = AP.at("o", ...pos); if (b.age >= 3) break; defs["rm_red_apricorn_" + b.age].onRandomTick("o", ...pos); }
    expect(AP.at("o", ...pos).age === 3, "random ticks ripen an apricorn to stage 3");
    const drops = []; const dropFn = RPG.world.dropItem; RPG.world.dropItem = (d, x, y, z, item, n) => drops.push(item);
    defs.rm_red_apricorn_3.onUse(A, ...pos);
    RPG.world.dropItem = dropFn;
    expect(drops[0] === "rm_red_apricorn" && AP.at("o", ...pos).age === 0 && AP.at("o", ...pos).facing === fruit[0][1].facing, "picking a ripe apricorn gives it and resets the stage, facing kept");
    // breaking the leaves it hangs from drops it
    const f2 = fruit[1], d2 = DIR[OPP[f2[1].facing]], lp = [f2[0][0] + d2[0], f2[0][1], f2[0][2] + d2[1]];
    RPG.world.setBlock("o", ...lp, "minecraft:air");
    AP.dropLoose("o", ...lp);
    expect(RPG.world.getBlock("o", ...f2[0]) === "minecraft:air", "an apricorn falls when its leaves go");
    // picking sometimes gives the seed, which plants a sapling on grass
    const d3 = []; const dropFn2 = RPG.world.dropItem; RPG.world.dropItem = (d, x, y, z, item, n) => d3.push(item);
    const rnd0 = Math.random; Math.random = () => 0;
    for (let i = 0; i < 4; i++) { const b = AP.at("o", ...pos); if (b.age < 3) defs["rm_red_apricorn_" + b.age].onRandomTick("o", ...pos); }
    defs.rm_red_apricorn_3.onUse(A, ...pos);
    Math.random = rnd0; RPG.world.dropItem = dropFn2;
    expect(d3.indexOf(AP.seedIds.red) >= 0, "a lucky pick drops a Red Apricorn Seed: " + d3.join(","));
    expect(JSON.stringify(defs.rm_red_apricorn_sapling.drops).indexOf("rm_red_apricorn_seed") >= 0, "the sapling block drops its seed");
    RPG.world.setBlock("o", 140, 63, 140, "minecraft:grass_block"); RPG.world.setBlock("o", 140, 64, 140, "minecraft:air");
    A.inv.rm_red_apricorn_seed = 2;
    const sd = RPG.items._ids["rm_red_apricorn_seed#def"];
    expect(sd && sd.onUseOnBlock(A, 140, 63, 140, "up") === true && RPG.world.getBlock("o", 140, 64, 140) === sap && A.inv.rm_red_apricorn_seed === 1, "the seed plants a sapling on grass");
    expect(sd.onUseOnBlock(A, 140, 63, 140, "north") === false, "only on top of a block");
    // leaves far from a log decay, player-placed ones never
    RPG.world.setBlock("o", 160, 70, 160, AP.ids.rm_apricorn_leaves);
    RPG.world.setBlock("o", 162, 70, 160, AP.ids.rm_apricorn_leaves);
    defs.rm_apricorn_leaves.onPlace(A, 162, 70, 160);
    defs.rm_apricorn_leaves.onRandomTick("o", 160, 70, 160);
    defs.rm_apricorn_leaves.onRandomTick("o", 162, 70, 160);
    expect(RPG.world.getBlock("o", 160, 70, 160) === "minecraft:air" && RPG.world.getBlock("o", 162, 70, 160) === AP.ids.rm_apricorn_leaves, "lone leaves decay; placed leaves stay");
    const lf = Object.keys(BLK).find((k) => BLK[k] === AP.ids.rm_apricorn_leaves && Math.abs(+k.split(",")[0] - 100) <= 2 && Math.abs(+k.split(",")[2] - 100) <= 2);
    defs.rm_apricorn_leaves.onRandomTick("o", ...lf.split(",").map(Number));
    expect(BLK[lf] === AP.ids.rm_apricorn_leaves, "leaves by the trunk stay");
    // no room, no tree
    RPG.world.setBlock("o", 120, 64, 120, sap); RPG.world.setBlock("o", 120, 67, 120, "minecraft:stone");
    expect(AP.growTree("o", 120, 64, 120, "blue", false) === false, "no tree without room");
    // world generation in a new chunk of an apricorn biome
    const before = Object.keys(BLK).length, rand = Math.random, bget = RM.CFG_BERRY.get; Math.random = () => 0.01;
    RM.CFG_BERRY.get = (k) => (k === "generateGroves" ? false : bget.call(RM.CFG_BERRY, k));   // the tree alone
    fire("chunkLoad", "minecraft:overworld", 20, 20, true);
    Math.random = rand; RM.CFG_BERRY.get = bget;
    const gen = Object.keys(BLK).slice(before).map((k) => k.split(",").map(Number));
    expect(gen.length > 40 && gen.every((p) => p[0] >= 320 && p[0] < 336 && p[2] >= 320 && p[2] < 336), "a new chunk grows a tree, inside the chunk (" + gen.length + " blocks)");
}
// pasture, breeding and eggs
{
    const PA = RM.pasture, BR = RM.breed;
    const f1 = RM.mon.create("charmander", 20, { gender: "F", nature: "modest" }), m1 = RM.mon.create("charmander", 22, { gender: "M", nature: "adamant" });
    f1.ot = m1.ot = A.uuid; m1.held = "everstone"; f1.held = "destiny_knot";
    m1.mv = [{ id: "dragonrush", pp: 10, ups: 0 }, { id: "scratch", pp: 35, ups: 0 }];
    const c = BR.compatible(f1, m1);
    expect(c.ok && c.mother === f1 && c.chance === 0.5, "two charmanders of one trainer can breed (50%)");
    expect(!BR.compatible(f1, RM.mon.create("charmander", 5, { gender: "F" })).ok, "two females can't");
    expect(!BR.compatible(f1, RM.mon.create("pikachu", 5, { gender: "M" })).ok, "no shared egg group, no egg");
    expect(BR.compatible(RM.mon.create("ditto", 30, {}), m1).ok, "a Ditto breeds with a male");
    expect(!BR.compatible(RM.mon.create("ditto", 30, {}), RM.mon.create("ditto", 30, {})).ok, "two Dittos can't");
    expect(!BR.compatible(RM.mon.create("pichu", 5, { gender: "F" }), RM.mon.create("pichu", 5, { gender: "M" })).ok, "undiscovered can't");
    let natures = 0, knot = 0, moves = 0, n = 40;
    for (let i = 0; i < n; i++) {
        const e = BR.makeEgg(f1, m1);
        if (e.nat === "adamant") natures++;
        const same = e.iv.filter((v, k) => v === f1.iv[k] || v === m1.iv[k]).length;
        if (same >= 5) knot++;
        if (e.mv.some((x) => x.id === "dragonrush")) moves++;
        if (i === 0) expect(e.sp === "charmander" && e.lv === 1 && e.ball, "the egg holds a level 1 charmander");
    }
    expect(natures === n, "an Everstone passes the nature every time");
    expect(knot === n, "a Destiny Knot passes 5 IVs");
    expect(moves === n, "a parent's egg move is inherited");
    const pika = BR.makeEgg(RM.mon.create("raichu", 30, { gender: "F" }), RM.mon.create("raichu", 30, { gender: "M" }));
    expect(pika.sp === "pichu", "a Raichu pair lays a Pichu (" + pika.sp + ")");
    const marill = BR.makeEgg(RM.mon.create("marill", 30, { gender: "F" }), RM.mon.create("marill", 30, { gender: "M" }));
    expect(marill.sp === "marill", "no incense: Marill, not Azurill (" + marill.sp + ")");
    const alolan = BR.makeEgg(RM.mon.create("vulpix", 30, { gender: "F", form: "alolan" }), RM.mon.create("vulpix", 30, { gender: "M" }));
    expect(alolan.fm === "alola", "the mother's form passes on");
    // a pasture: tether two boxed Pokemon, roll an egg, collect it, walk it to hatching
    const pid = PA.ID, bx = 40, by = 64, bz = 40;
    RPG.world.setBlock("minecraft:overworld", bx, by, bz, pid);
    RM.store.setBox(A, 0, [f1, m1].concat(new Array(28).fill(null)));
    A.x = bx + 2.5; A.z = bz - 2.5;
    PA.open(A, "minecraft:overworld", bx, by, bz);
    const pcOpen = sent.filter((x) => x.c === "rm_open" && x.d.screen === "pc").pop();
    expect(pcOpen && pcOpen.d.pasture && pcOpen.d.pasture.max === 16, "the pasture opens the PC with its panel");
    msg(A, "rm_ui", { screen: "pc", a: "pasture", u: f1.u });
    msg(A, "rm_ui", { screen: "pc", a: "pasture", u: m1.u });
    const be = RPG.blocks.entityAt("minecraft:overworld", bx, by, bz);
    expect(be.data.list.length === 2, "two Pokemon roam the pasture");
    expect(Object.values(ENTS).filter((e) => e.hasTag("rm_pasture")).length === 2, "with two bodies in the world");
    expect(RM.store.find(A, f1.u).mon.pas, "the boxed Pokemon is marked as pastured");
    const egg = PA.rollEgg(be.data, true);
    expect(egg && egg.o === A.uuid && egg.mon.sp === "charmander", "a roll lays an egg for the trainer");
    be.data = be.data;
    PA.tick(be);
    msg(A, "rm_ui", { screen: "pc", a: "eggs" });
    const slot = A.findStack((st) => RM.eggs.isEgg(st));
    expect(slot >= 0 && be.data.eggs.length === 0, "collecting gives the egg item");
    const before = RM.store.party(A).length + RM.store.box(A, 0).filter(Boolean).length;
    RM.eggs.walk(A, 100);
    expect(A.getStack(slot).data.steps === RM.breed.steps(egg.mon) - 100, "walking counts down the steps");
    RM.eggs.walk(A, 100000);
    expect(A.findStack((st) => RM.eggs.isEgg(st)) < 0 && RM.store.party(A).length + RM.store.box(A, 0).filter(Boolean).length === before + 1, "the egg hatches into the party or PC");
    // moving a pastured Pokemon into the party brings it back
    msg(A, "rm_ui", { screen: "pc", a: "pcmove", from: { where: "pc", box: 0, idx: 0 }, to: { where: "party", idx: RM.store.party(A).length } });
    expect(be.data.list.length === 1 && !RM.store.find(A, f1.u).mon.pas, "into the party: off the pasture");
    msg(A, "rm_ui", { screen: "pc", a: "unpasture", u: m1.u });
    expect(be.data.list.length === 0 && Object.values(ENTS).filter((e) => e.hasTag("rm_pasture")).length === 0, "recalling removes the body");
}
// riding (Cobblemon's riding data to the engine's ride settings)
{
    const W = RM.world, cz = W.rideSettings(RM.species("charizard")), lp = W.rideSettings(RM.species("lapras")), gy = W.rideSettings(RM.species("gyarados"));
    expect(cz && cz.fly > 0.3 && cz.speed > 0.1 && cz.seats.length === 1, "Charizard walks and flies (" + JSON.stringify(cz) + ")");
    expect(lp && lp.swim > 0 && !lp.dive && !lp.fly, "Lapras swims at the surface like a boat");
    expect(gy && gy.swim > 0 && gy.dive && gy.fly > 0, "Gyarados dives like a dolphin and flies");
    expect(!W.rideSettings(RM.species("onix")) && !W.rideSettings(RM.species("pikachu")), "no seats, no ride (Onix, Pikachu)");
    expect(RPG.mobs._defs.rm_charizard.ride && !RPG.mobs._defs.rm_pikachu.ride, "the mob definitions carry it");
    const mon = RM.mon.create("charizard", 40, {});
    RM.store.setParty(A, [mon]);
    RM.store.select(A, 0);
    const e = RM.out.sendOut(A, mon.u, true);
    fire("entityInteract", A, e);
    expect(e.passengers.length === 1 && e.passengers[0] === A, "right-clicking your own Charizard gets on");
    A.sneak = true; e.passengers = [];
    fire("entityInteract", A, e);
    A.sneak = false;
    expect(e.passengers.length === 0, "sneak-right-click opens the summary instead");
    RM.out.recall(A, true);
}
// berry plants (Cobblemon's growth, yield, mutation, mulch, harvest and groves)
{
    const B = RM.berries, dim = "minecraft:overworld", x = 300, y = 64, z = 300;
    RPG.world.setBlock(dim, x, y - 1, z, "minecraft:farmland");
    expect(Object.keys(B.DATA).length === 70 && B.ids.length === 6, "70 berries, six stage blocks");
    expect(B.plant(A, "oran_berry", x, y - 1, z, "up") && B.at(dim, x, y, z).age === 0, "an Oran Berry planted on farmland");
    expect(!B.plant(A, "oran_berry", x + 5, y - 1, z, "up"), "not on grass");
    let s = B.at(dim, x, y, z);
    expect(s.d.st + s.d.g >= Math.floor(36 * 14 / 10) * 1200 && s.d.st + s.d.g <= Math.floor(44 * 14 / 10) * 1200, "growth time 36-44 min x 1.4 (" + (s.d.st + s.d.g) + ")");
    s.d.st = 5; s.d.lt = RPG.world.gameTime(dim) - 100; RPG.world.setBlockData(dim, x, y, z, s.d);
    B.randomTick(dim, x, y, z);
    expect(B.at(dim, x, y, z).age === 1, "a random tick past the timer grows a stage");
    expect(B.applyMulch(A, x, y, z, "rich") && B.at(dim, x, y, z).d.m === "rich", "Rich Mulch");
    B.grow(dim, x, y, z); B.grow(dim, x, y, z);
    B.place(dim, x + 1, y, z, "cheri_berry", 3, false);
    let d = B.at(dim, x, y, z).d, got = null;
    for (let i = 0; i < 400 && !got; i++) { d.y = ["oran_berry", "oran_berry"]; got = B._mutation(dim, x, y, z, d); }
    expect(got === "lum_berry", "Oran next to Cheri mutates into Lum (" + got + ")");
    B.grow(dim, x, y, z);
    let f = B.at(dim, x, y, z);
    expect(f.age === 4 && f.d.y.length >= 3 && f.d.y.length <= 6 && f.d.md === 4, "flowering with a yield of " + f.d.y.length + ", mulch " + f.d.md);
    B.grow(dim, x, y, z);
    const drops = B.harvest(dim, x, y, z, A);
    expect(drops.length && B.at(dim, x, y, z).age === 3, "picked " + JSON.stringify(drops) + ", back to mature");
    for (let k = 0; k < 40 && B.at(dim, x, y, z).age < 5; k++) B.grow(dim, x, y, z, true);
    expect(B.at(dim, x, y, z).age === 5, "bone meal grows it");
    expect(B.grove(dim, x + 10, y, z + 10, { berry: "pecha_berry", size: 4, w: 1 }) === 4, "a grove of four");
    expect(B.grovesAt(dim, x, y, z).length > 5, "berries for this biome: " + B.grovesAt(dim, x, y, z).length);
}
// fossils: the three-block machine, a fossil, natural materials, 12 minutes, a Poke Ball
{
    const F = RM.fossils, d0 = "minecraft:overworld", x = 400, y = 64, z = 400;
    expect(F.KINDS.length === 15 && Object.keys(F.RECIPES).length === 15, "15 fossils, 15 results");
    expect(F.result(["fossilized_drake", "fossilized_bird"]) === "dracozolt" && F.result(["helix_fossil"]) === "omanyte" && !F.result(["helix_fossil", "dome_fossil"]), "fossil recipes");
    RPG.world.setBlock(d0, x, y, z, F.ids.analyzer);
    expect(!F.structure(d0, x, y, z), "an analyzer alone is not a machine");
    RPG.world.setBlock(d0, x, y + 1, z, F.ids.monitor);
    RPG.world.setBlock(d0, x + 1, y, z, F.ids.tank);
    expect(F.structure(d0, x + 1, y, z) && F.structure(d0, x, y + 1, z), "monitor on the analyzer, tank beside it");
    const mode = A.mode; A.mode = "survival";
    A.inv[F.ITEMS.helix_fossil] = 0; A.giveItem("rm_helix_fossil", 1); A.held = F.ITEMS.helix_fossil;
    F.use(A, x, y, z);
    let st = F.state(d0, x, y, z);
    expect(st.d.f.join() === "helix_fossil" && st.d.r === "omanyte" && A.countItem("rm_helix_fossil") === 0, "the Helix Fossil goes in: Omanyte");
    A.held = "minecraft:bread"; A.giveItem("minecraft:bread", 40);
    for (let i = 0; i < 40; i++) F.use(A, x + 1, y, z);
    st = F.state(d0, x, y, z);
    expect(st.d.om === 128 && A.countItem("minecraft:bread") === 8, "bread fills the tank to 128 (4 each): " + st.d.om);
    F.tick(st.be);
    expect(F.state(d0, x, y, z).d.t > 0, "the machine starts");
    F.advance(d0, x, y, z, F.TIME_TO_TAKE / 2);
    expect(RPG.world.getBlock(d0, x, y + 1, z) === F.ids.screens[4], "the monitor shows the progress (stage 4 of 8 half way)");
    F.advance(d0, x, y, z, F.TIME_TO_TAKE / 2);
    st = F.state(d0, x, y, z);
    expect(st.d.c && st.d.pt > 0 && st.d.f.length === 0, "revived, protected for its trainer");
    const before = RM.store.party(A).length + RM.store.box(A, 0).filter(Boolean).length;
    A.held = RM.ITEM_IDS.poke_ball; A.giveItem("rm_poke_ball", 1);
    F.use(A, x, y, z);
    const got = RM.store.party(A).concat(RM.store.box(A, 0).filter(Boolean)).filter((m) => m.sp === "omanyte" && m.met && m.met.fossil)[0];
    expect(got && got.lv === 1 && got.ball === "poke_ball" && RM.store.party(A).length + RM.store.box(A, 0).filter(Boolean).length === before + 1, "an Omanyte, level 1, in a Poke Ball");
    expect(!F.state(d0, x, y, z).d.c, "the machine is empty again");
    A.held = null; A.mode = mode;
}

// MoLang subset (Cobblemon's dialogue and NPC data)
{
    const M = RM.molang, env = { q: { a: 2, f: (x) => x * 3, s: { name: () => "Bob" } }, v: {} };
    expect(M.run("q.a + 3 * 2", env) === 8, "MoLang arithmetic");
    expect(M.run("'Hi ' + q.s.name + '!'", env) === "Hi Bob!", "strings and a query read as a call");
    expect(M.run("v.x = 4; v.x > 3 ? 'big' : 'small'", env) === "big" && env.v.x === 4, "assignment and ternary");
    expect(M.run(["v.y = 'it\\'s';", "return v.y;"], env) === "it's", "statement lists, escapes and return");
    expect(M.run("q.f(2) == 6 && !(1 > 2)", env) === 1 && M.run("false ? 5", env) === 0, "calls, logic and the binary conditional");
    expect(M.run("query.a == 2 ? v.z = 'yes'", env) === "yes" && env.v.z === "yes", "query. alias");
}
// NPCs and dialogues: Cobblemon's NPC classes, party providers, dialogue pages and inputs, trainer battles
{
    const dim = "minecraft:overworld";
    /** The last dialogue page a player was sent. */
    const lastDlg = (p) => { for (let i = sent.length - 1; i >= 0; i--) if (sent[i].p === p.name && sent[i].c === "rm_dialogue") return sent[i].d; return null; };
    expect(RM.npcs.classes().length >= 8 && RM.dialogue.get("cobblemon:npc-example") && RM.dialogue.get("ragnamon:trainer"), "NPC classes and dialogues load (" + RM.npcs.classes().join(",") + ")");
    const std = RM.npcs.spawn("cobblemon:standard", dim, A.x + 3, A.y, A.z, 1);
    const sd = RM.npcs.data(std);
    expect(std && sd.party.length === 6 && sd.party[0].sp === "spiritomb" && sd.party[0].lv === 100 && sd.party[0].ball === "master_ball" && sd.party[0].held === "sitrus_berry" && sd.party[0].iv[5] === 31 && sd.party[0].ev[3] === 252, "Cobblemon's standard NPC: its simple party from property strings");
    expect(["Red", "Green", "Blue", "Yellow"].indexOf(sd.name) >= 0 && sd.aspects.length === 2, "a name from the class and aspects from its variations (" + sd.name + ", " + sd.aspects + ")");
    std.remove();
    // a youngster: pool party at its level, the trainer dialogue, a battle
    const y = RM.npcs.spawn("youngster", dim, A.x + 3, A.y, A.z, 12), yd = RM.npcs.data(y);
    expect(y && yd.party.length >= 2 && yd.party.length <= 3 && yd.party.every((m) => m.lv >= 12 && m.lv <= 14 && ["rattata", "pidgey", "sentret", "zigzagoon", "bidoof", "starly"].indexOf(m.sp) >= 0), "a pool party at level 12: " + yd.party.map((m) => m.sp + m.lv).join(","));
    RM.store.party(A).forEach((m) => RM.mon.healFull(m));
    const pty = RM.store.party(A); pty.forEach((m) => RM.mon.healFull(m)); RM.store.setParty(A, pty);
    RPG.npcs._defs[y.rpgId].onInteract(A, y);
    let pg = lastDlg(A);
    expect(pg && pg.page === 0 && pg.name === yd.name && /trainer/.test(pg.lines[0]) && pg.input.kind === "option" && pg.input.options.length === 2 && pg.face && pg.face.face === "npc", "talking opens the trainer dialogue: " + JSON.stringify(pg).slice(0, 200));
    msg(A, "rm_dialogue", { a: "option", value: "battle", page: 0 });
    pg = lastDlg(A);
    expect(pg.page === 1 && pg.lines[0] === "Great! Let's battle!", "Battle! turns to the accept page");
    msg(A, "rm_dialogue", { a: "next", page: 1 });
    let nb = RM.battle.of(A);
    expect(nb && nb.kind === "npc" && nb.sides[1].npc === y.uuid && nb.sides[1].mons.length === yd.party.length && lastDlg(A).close, "clicking on starts the battle and closes the dialogue");
    battleUntilOver(A, 80);
    let after = RM.npcs.data(y);
    expect(!RM.battle.of(A) && after.last[A.uuid] !== undefined, "the battle ended and the NPC remembers it");
    expect(RM.npcs.challengeBlock(y, A) === "" || RM.npcs.challengeBlock(y, A) === "cooldown", "rechallenging allowed after the cooldown");
    // can_rechallenge false: a player who won can't battle again
    after.cfg = { can_rechallenge: "false" }; after.wins = {}; after.wins[A.uuid] = 1; RM.npcs.save(y, after);
    expect(RM.npcs.challengeBlock(y, A) === "beaten", "with Rechallenging off, a winner can't battle it again");
    RPG.npcs._defs[y.rpgId].onInteract(A, y);
    msg(A, "rm_dialogue", { a: "option", value: "battle", page: 0 });
    pg = lastDlg(A);
    expect(pg.page === 4 && /already beat/.test(pg.lines[0]) && !RM.battle.of(A), "the dialogue says so instead");
    msg(A, "rm_dialogue", { a: "next", page: 4 });
    expect(lastDlg(A).close, "and closes");
    // the editor
    RM.npcs.saveEditor(A, { u: y.uuid, name: "Joey Two", lv: 40, cls: "ragnamon:youngster", cfg: { intro_text: "Yo!" }, aspects: "a, b" });
    let ed = RM.npcs.data(y);
    expect(ed.name === "Joey Two" && y.customName === "Joey Two" && ed.lv === 40 && ed.cfg.intro_text === "Yo!" && ed.aspects.join() === "a,b" && ed.party.every((m) => m.lv >= 40), "the NPC editor saves name, level (a new party), config and aspects");
    expect(RM.npcs.struct(y, A).config.intro_text === "Yo!" && RM.npcs.struct(y, A).has_aspect("b") === 1, "q.npc.config and has_aspect read them");
    // Cobblemon's example dialogue through /opendialogue: expressions, hidden options, variables, text input
    RPG.commands._c.opendialogue.run(A, ["cobblemon:example"]);
    pg = lastDlg(A);
    expect(pg.lines[0] === "Hello, I'm Ash!" && pg.name === "Ash" && pg.face.face === "player", "page 1: " + pg.lines[0]);
    msg(A, "rm_dialogue", { a: "next", page: 0 });
    msg(A, "rm_dialogue", { a: "next", page: 1 });
    pg = lastDlg(A);
    expect(pg.page === 2 && pg.input.options.map((o) => o.value).join() === "yes,no" && pg.face.face === "mon", "the options a player without an iron sword sees, the Pikachu portrait");
    msg(A, "rm_dialogue", { a: "option", value: "no", page: 2 });
    pg = lastDlg(A);
    expect(pg.lines[0] === "No, I really don't care." && pg.name === "Ash", "variables carry the answer to the next page");
    msg(A, "rm_dialogue", { a: "next", page: pg.page });
    pg = lastDlg(A);
    expect(pg.lines[0] === "Fine. Be that way.", "and set_page(v.next_page) follows it");
    msg(A, "rm_dialogue", { a: "escape", page: pg.page });
    expect(lastDlg(A).close && !RM.dialogue.active(A), "escape runs the page's escape action (close)");
    // commands
    A._ray = { hit: "entity", entity: y };
    RPG.commands._c.npcdelete.run(A, []);
    expect(!y.isAlive(), "/npcdelete removes the NPC you look at");
    A._ray = null;
    RPG.commands._c.spawnnpc.run(A, ["hiker", "30"]);
    const hk = Object.values(ENTS).find((e) => e.rpgId && e.rpgId.indexOf("rm_npc_") === 0 && RM.npcs.data(e) && RM.npcs.data(e).cls === "ragnamon:hiker");
    expect(hk && RM.npcs.data(hk).lv === 30 && RM.npcs.data(hk).party.every((m) => m.lv >= 30), "/spawnnpc hiker 30");
    if (hk) hk.remove();
}
// multi battles (2v2): two player teams, then a player and a trainer partner against two trainers
{
    const M1 = makePlayer("Misty"), M2 = makePlayer("Brock2");
    players.push(M1, M2); fire("playerJoin", M1); fire("playerJoin", M2); advance(5);
    fresh(A, [["pikachu", 30], ["bulbasaur", 30]]); fresh(G, [["squirtle", 30], ["oddish", 30]]);
    fresh(M1, [["staryu", 30], ["psyduck", 30]]); fresh(M2, [["geodude", 30], ["onix", 30]]);
    RPG.commands._c.pokebattle.run(A, ["team", "Misty"]);
    RPG.commands._c.pokebattle.run(M1, ["team", "accept"]);
    expect(RM.battle.partner(A) === M1 && RM.battle.partner(M1) === A, "team up with /pokebattle team");
    RPG.commands._c.pokebattle.run(A, ["Gary", "multi"]);
    expect(!RM.battle.of(A) && A.chat.some((c) => /has no partner/.test(c)), "multi challenge refused while the other player has no partner");
    [A, G, M1, M2].forEach((q, i) => { q.x = i; q.y = 64; q.z = 0; q.dimension = "minecraft:overworld"; });
    RPG.commands._c.pokebattle.run(G, ["team", "Brock2"]);
    RPG.commands._c.pokebattle.run(M2, ["team", "accept"]);
    RPG.commands._c.pokebattle.run(A, ["Gary", "multi"]);
    RPG.commands._c.pokebattle.run(G, ["accept"]);
    let MB = RM.battle.of(A); if (!MB) log("multi chat:", A.chat.slice(-3).join(" / "), "//", G.chat.slice(-3).join(" / "));
    expect(!!MB && MB.multi && MB.sides.length === 4 && RM.battle.of(M2) === MB, "multi battle starts with four players");
    advance(40);
    const ms = MB ? RM.battle.stateFor(MB, M1) : null;
    expect(ms && ms.multi && ms.n === 2 && ms.slots.length === 2 && !ms.slots[0].need && ms.slots[1].need, "partner's screen: a doubles field, only their own place asks");
    const tg = ms && ms.slots[1].moves ? ms.slots[1].moves.find((m) => m.tg && m.tg.length > 1) : null;
    expect(!tg || tg.tg.every((t) => t.s === 0 || t.s === 1), "multi move targets map to the two teams");
    expect(ms && /Ash/.test(ms.me.name) && /Misty/.test(ms.me.name) && /Gary/.test(ms.foe.name) && /Brock2/.test(ms.foe.name), "team names on the screen");
    battleUntilOver(A, 150);
    expect(MB && MB.over && (MB.winTeam === 0 || MB.winTeam === 1), "multi pvp ends with a winning team (" + (MB && MB.winTeam) + ")");
    const mlog = sent.filter((s) => s.c === "rm_battle_ev" && s.p === "Misty").flatMap((s) => s.d.events.filter((e) => e.k === "log").map((e) => e.text));
    log("multi log (Misty):", mlog.slice(0, 8).join(" | "), "...", mlog.slice(-3).join(" | "));
    // player + trainer partner against two trainers, through the addon API
    fresh(A, [["pikachu", 50], ["charmander", 50]]);
    let r1 = null, r2 = null, rp = null;
    MB = ctx.RAGNAMON.battleMulti([{ player: A }, { name: "Rival A", team: [ctx.RAGNAMON.create("rattata", 20)], onEnd: (b, w) => { r1 = w; } },
        { name: "Partner", team: [ctx.RAGNAMON.create("blastoise", 60)], onEnd: (b, w) => { rp = w; } }, { name: "Rival B", team: [ctx.RAGNAMON.create("pidgey", 20)], onEnd: (b, w) => { r2 = w; } }]);
    expect(!!MB && MB.multi && MB.kind === "npc", "player + trainer partner multi battle starts");
    battleUntilOver(A, 120);
    expect(rp === "npc" && r1 === "player" && r2 === "player", "multi vs trainers: partner wins, both rivals lose (" + rp + "/" + r1 + "/" + r2 + ")");
    RPG.commands._c.pokebattle.run(A, ["team", "leave"]);
    expect(!RM.battle.partner(M1), "team leave");
    RPG.commands._c.pokebattle.run(G, ["team", "leave"]);
}
// battle gimmicks: key items as items, Mega Stones and Z-Crystals as held items, Z-Moves, Dynamax on the Gen 8 rules
{
    expect(["key_stone", "tera_orb", "z_ring", "dynamax_band"].every((k) => RPG.items.id("rm_" + k)), "the four key items are items");
    expect(RPG.items.id("rm_charizardite_x") && RPG.items.id("rm_electrium_z") && RPG.items.id("rm_aloraichium_z"), "Mega Stones and Z-Crystals are items (" + Object.keys(RM.gimmicks.MEGA).length + " + " + Object.keys(RM.gimmicks.Z).length + ")");
    expect(RM.RECIPES.some((r) => r.id === "z_ring") && RM.RECIPES.some((r) => r.id === "dynamax_band"), "key item recipes");
    const lr = RPG.loot._r.find((x) => x[0] === "#chests");
    expect(!!lr, "Mega Stones and Z-Crystals in chest loot");
    if (lr) { const old = Math.random; Math.random = () => 0; const out = lr[1].fn({ table: "minecraft:chests/simple_dungeon" }, [{ id: "minecraft:bread", count: 1 }]); Math.random = old; expect(out && out.length === 3, "a lucky chest gets one of each: " + JSON.stringify(out)); }
    A.setVar("rm.keyItems", null);
    expect(!RM.battle.hasKeyItem(A, "z_ring"), "no Z-Ring yet");
    A.inv.rm_z_ring = 1;
    expect(RM.battle.hasKeyItem(A, "z_ring"), "carrying the Z-Ring counts");
    A.inv.rm_z_ring = 0;
    RPG.items._ids["rm_key_stone#def"].onUse(A);
    expect(RM.battle.hasKeyItem(A, "key_stone") && (A.getVar("rm.keyItems") || []).indexOf("key_stone") >= 0, "using the Key Stone registers it");
    // a Z-Move
    const pk = RM.mon.create("pikachu", 50, {}); pk.held = "electrium_z"; pk.mv = [{ id: "thunderbolt", pp: 24 }, { id: "quickattack", pp: 48 }];
    RM.store.setParty(A, [pk]);
    A.inv.rm_z_ring = 1;
    let zb = ctx.RAGNAMON.battleNpc(A, { name: "Z Tester", team: [ctx.RAGNAMON.create("snorlax", 80)] });
    advance(40);
    let zs = zb ? RM.battle.stateFor(zb, A) : null;
    expect(zs && zs.slots[0].canZ && zs.slots[0].canZ[0] && zs.slots[0].canZ[0].n === "Gigavolt Havoc" && !zs.slots[0].canZ[1], "Thunderbolt with an Electrium Z offers Gigavolt Havoc: " + JSON.stringify(zs && zs.slots[0].canZ));
    msg(A, "rm_battle", { a: "move", slot: 0, i: 1, gimmick: "zmove" });
    advance(80);
    let zl = sent.filter((x) => x.c === "rm_battle_ev" && x.p === "Ash").slice(-6).flatMap((x) => x.d.events.filter((e) => e.k === "log").map((e) => e.text));
    expect(zl.some((l) => /Z-Power/.test(l)) && zl.some((l) => /Gigavolt Havoc/.test(l)), "the Z-Move is used: " + zl.filter((l) => /Z-Power|Gigavolt/.test(l)).join(" | "));
    zs = RM.battle.of(A) ? RM.battle.stateFor(RM.battle.of(A), A) : null;
    expect(!zs || !zs.slots.length || !zs.slots[0].canZ, "one Z-Move per battle");
    if (RM.battle.of(A)) RM.battle.end(RM.battle.of(A), -1, "test");
    advance(200);
    A.inv.rm_z_ring = 0;
    // Dynamax: refused in the normal rules, offered on the Dynamax rules with a Dynamax Band
    const ch = RM.mon.create("charizard", 50, {}); ch.mv = [{ id: "flamethrower", pp: 24 }, { id: "airslash", pp: 24 }];
    RM.store.setParty(A, [ch]);
    A.inv.rm_dynamax_band = 1;
    let db = ctx.RAGNAMON.battleNpc(A, { name: "Max Tester", team: [ctx.RAGNAMON.create("snorlax", 80)] });
    advance(40);
    expect(db && !db.dynamax && !RM.battle.stateFor(db, A).slots[0].canMax, "no Dynamax on the normal (Gen 9) rules" + (db ? JSON.stringify(RM.battle.stateFor(db, A).slots[0].canMax) : " (no battle: " + A.chat.slice(-2).join(" / ") + ")"));
    RM.battle.end(db, -1, "test"); advance(200);
    db = ctx.RAGNAMON.battleNpc(A, { name: "Max Tester", dynamax: true, team: [ctx.RAGNAMON.create("snorlax", 80)] });
    advance(40);
    let ds = db ? RM.battle.stateFor(db, A) : null;
    expect(db && db.dynamax && ds.slots[0].canMax && ds.slots[0].canMax[0].n === "Max Flare" && !ds.slots[0].canTera, "the Dynamax rules offer Max Flare: " + JSON.stringify(ds && ds.slots[0].canMax));
    msg(A, "rm_battle", { a: "move", slot: 0, i: 1, gimmick: "max" });
    advance(80);
    let dl = sent.filter((x) => x.c === "rm_battle_ev" && x.p === "Ash").slice(-6).flatMap((x) => x.d.events.filter((e) => e.k === "log").map((e) => e.text));
    expect(dl.some((l) => /Dynamaxed!/.test(l)) && dl.some((l) => /Max Flare/.test(l)), "Charizard Dynamaxes and uses Max Flare: " + dl.filter((l) => /Dynamax|Max Flare/.test(l)).join(" | "));
    if (RM.battle.of(A)) RM.battle.end(RM.battle.of(A), -1, "test");
    advance(200);
    A.inv.rm_dynamax_band = 0;
    // a Mega Stone given from the party works with the Key Stone
    const vs = RM.mon.create("venusaur", 50, {}); vs.held = "venusaurite";
    RM.store.setParty(A, [vs]);
    let mb = ctx.RAGNAMON.battleNpc(A, { name: "Mega Tester", team: [ctx.RAGNAMON.create("snorlax", 80)] });
    advance(40);
    expect(mb && RM.battle.stateFor(mb, A).slots[0].canMega, "Venusaurite + Key Stone: Mega Evolution offered");
    if (RM.battle.of(A)) RM.battle.end(RM.battle.of(A), -1, "test");
    advance(200);
    A.setVar("rm.keyItems", null);
}
// form change outside battle: Rotom and an appliance
{
    const rt = RM.mon.create("rotom", 20, {});
    RM.store.setParty(A, [rt]);
    const re = RM.out.sendOut(A, rt.u, true);
    A.held = "minecraft:furnace";
    const r1 = re ? fire("entityInteract", A, re) : null;
    expect(RM.store.party(A)[0].fm === "heat", "a furnace turns Rotom into Heat Rotom");
    A.held = "minecraft:redstone";
    if (re) fire("entityInteract", A, re);
    expect(!RM.store.party(A)[0].fm, "redstone sends it back out");
    A.held = null;
    RM.out.recall(A, true);
}
// the Pokedex item: open, and scan an aimed Pokemon
{
    const dx = RPG.items._ids["rm_pokedex_red#def"];
    expect(dx && RM.pokedexItem.COLORS.every((c) => RPG.items.id("rm_pokedex_" + c)) && RM.RECIPES.some((r) => r.id === "pokedex_red"), "seven Pokedex items with Cobblemon's recipe");
    let n0 = sent.length;
    A._ray = null;
    dx.onUse(A);
    expect(sent.slice(n0).some((x) => x.p === "Ash" && x.c === "rm_dex"), "right-click opens the Pokedex");
    const wl = RM.world.spawn("minecraft:overworld", 3, 64, 0, RM.mon.create("mareep", 5, {}), null);
    const dex = RM.store.dex(A); delete dex.mareep; A.setVar("rm.dex", dex);
    A._ray = { hit: "entity", entity: wl };
    n0 = sent.length;
    dx.onUse(A);
    advance(10);
    expect(!RM.store.dex(A).mareep, "not registered before the scan finishes");
    advance(20);
    expect(RM.store.dex(A).mareep === 1 && sent.slice(n0).some((x) => x.c === "rm_dex" && x.d.focus === "mareep"), "scanning registers it as seen and opens its entry");
    A._ray = null;
    wl.remove();
}
// /pokeedit and /spawnallpokemon
{
    RM.store.setParty(A, [RM.mon.create("vulpix", 10, {})]);
    RPG.commands._c.pokeedit.run(A, ["1", "level=40", "shiny", "nature=modest", "form=alolan", "held_item=charcoal"]);
    const v = RM.store.party(A)[0];
    expect(v.lv === 40 && v.sh && v.nat === "modest" && v.fm === "alola" && v.held === "charcoal", "/pokeedit 1 level=40 shiny nature=modest form=alolan held_item=charcoal: " + JSON.stringify({ lv: v.lv, sh: v.sh, nat: v.nat, fm: v.fm, held: v.held }));
    RPG.commands._c.pokeedit.run(A, ["Ash", "1", "shiny=false"]);
    expect(!RM.store.party(A)[0].sh, "/pokeedit Ash 1 shiny=false");
    const before = Object.values(ENTS).filter((e) => e.tags.has("rm_wild") && e.alive !== false).length;
    RPG.commands._c.spawnallpokemon.run(A, ["1", "9"]);
    const sp = Object.values(ENTS).filter((e) => e.tags.has("rm_wild") && e.alive !== false).length - before;
    expect(sp === 9, "/spawnallpokemon 1 9 spawned " + sp);
}
// battle music: Cobblemon's three empty events by battle kind, a trainer's or opponent's own theme, stopped at the end
{
    const lastMusic = (p) => p.music[p.music.length - 1];
    const heal = (p) => { const pt = RM.store.party(p); pt.forEach((m) => RM.mon.healFull(m)); RM.store.setParty(p, pt); };
    fresh(A, [["machop", 30], ["abra", 30]]);
    let w = RM.world.spawn("minecraft:overworld", 5, 64, 5, RM.mon.create("magikarp", 5, {}), null);
    RM.battle.startWild(A, w, null);
    expect(ctx.RAGNAMON.battleMusic(A) === "ragnamon:battle.pvw.default" && lastMusic(A) === "ragnamon:battle.pvw.default", "a wild battle plays battle.pvw.default: " + lastMusic(A));
    advance(60);
    msg(A, "rm_battle", { a: "run" });
    advance(200);
    expect(!RM.battle.of(A) && ctx.RAGNAMON.battleMusic(A) === null && lastMusic(A) === "", "fleeing stops it: " + JSON.stringify(A.music.slice(-2)));
    heal(A);
    ctx.RAGNAMON.battleNpc(A, { name: "Bug Catcher", team: [ctx.RAGNAMON.create("caterpie", 3)] });
    expect(lastMusic(A) === "ragnamon:battle.pvn.default", "an NPC trainer battle plays battle.pvn.default: " + lastMusic(A));
    advance(60); ctx.RAGNAMON.endBattle(A); advance(200);
    expect(!RM.battle.of(A) && lastMusic(A) === "", "ending the battle stops it");
    heal(A);
    ctx.RAGNAMON.battleNpc(A, { name: "Brock", team: [ctx.RAGNAMON.create("geodude", 3)], battleTheme: "cobblemon:battle.pvn.gym_leader" });
    expect(lastMusic(A) === "ragnamon:battle.pvn.gym_leader", "a trainer's battleTheme wins (cobblemon: read as ragnamon:): " + lastMusic(A));
    battleUntilOver(A, 40); advance(200);
    expect(!RM.battle.of(A) && lastMusic(A) === "", "winning stops it");
    heal(A);
    RM.npcs.defineClass("musictest:gym_leader", { names: ["Misty"], presets: ["ragnamon:trainer"], battleTheme: "ragnamon:battle.pvn.misty", party: { type: "simple", pokemon: ["staryu level=3"] } });
    const gl = RM.npcs.spawn("musictest:gym_leader", "minecraft:overworld", A.x + 3, A.y, A.z, 3);
    const gb = RM.npcs.startBattle(gl, A, "single");
    expect(gb && lastMusic(A) === "ragnamon:battle.pvn.misty", "an NPC class's battleTheme plays against that NPC: " + lastMusic(A));
    advance(60); ctx.RAGNAMON.endBattle(A); advance(200); gl.remove();
    heal(A); heal(G);
    RM.CFG.set("battle.music.pvp", "ragnamon:battle.pvp.server");
    RM.battle.challenge(A, G); RPG.commands._c.pokebattle.run(G, ["accept"]);
    expect(RM.battle.of(A) && lastMusic(A) === "ragnamon:battle.pvp.server" && lastMusic(G) === "ragnamon:battle.pvp.server", "the server config picks the PvP event for both players");
    ctx.RAGNAMON.endBattle(A); advance(200);
    expect(lastMusic(A) === "" && lastMusic(G) === "", "both players' music stops");
    RM.CFG.set("battle.music.pvp", "ragnamon:battle.pvp.default");
    heal(A); heal(G);
    ctx.RAGNAMON.setBattleTheme(G, "ragnamon:battle.pvp.champion");
    RM.battle.challenge(A, G); RPG.commands._c.pokebattle.run(G, ["accept"]);
    expect(lastMusic(A) === "ragnamon:battle.pvp.champion" && lastMusic(G) === "ragnamon:battle.pvp.default", "each player hears the opponent's battle theme: " + lastMusic(A) + " / " + lastMusic(G));
    ctx.RAGNAMON.endBattle(A); advance(200); ctx.RAGNAMON.setBattleTheme(G, "");
    heal(A);
    RM.CFG.set("battle.music.enabled", false);
    const n = A.music.length;
    w = RM.world.spawn("minecraft:overworld", 5, 64, 5, RM.mon.create("magikarp", 5, {}), null);
    RM.battle.startWild(A, w, null);
    expect(RM.battle.of(A) && A.music.length === n && ctx.RAGNAMON.battleMusic(A) === null, "battle.music.enabled false plays nothing");
    ctx.RAGNAMON.endBattle(A); advance(200);
    expect(A.music.length === n, "and stops nothing");
    RM.CFG.set("battle.music.enabled", true);
}
// healing machine
RM.machines.heal(A, 0, 64, 0);
// despawn + damage events
fire("damageAttempt", { target: wild, attacker: A, cancel() {}, amount: 2 });
advance(200);
// stress: many random battles between random species, levels and held items
const ids = RM.speciesIds(), held = ["leftovers", "life_orb", "choice_band", "focus_sash", "sitrus_berry", "lum_berry", "rocky_helmet", "charcoal", null];
let battles = 0, totalTurns = 0, stuck = 0;
for (let i = 0; i < 60; i++) {
    const lv = 5 + Math.floor(Math.random() * 90);
    const team = [0, 1, 2].map(() => { const m = RM.mon.create(ids[Math.floor(Math.random() * ids.length)], lv, {}); m.held = held[Math.floor(Math.random() * held.length)]; return m; });
    RM.store.setParty(A, team);
    const w = RM.world.spawn("minecraft:overworld", 5, 64, 5, RM.mon.create(ids[Math.floor(Math.random() * ids.length)], lv, {}), null);
    const b = RM.battle.startWild(A, w, null);
    if (!b) continue;
    battles++;
    totalTurns += battleUntilOver(A, 60);
    if (RM.battle.of(A)) { stuck++; const bb = RM.battle.of(A); log("STUCK", bb.sides.map((S) => S.mons.map((m) => m.sp + "(" + m.hp + ")").join(",")).join(" vs "), "state", JSON.stringify(RM.battle.stateFor(bb, A)).slice(0, 300), "turn", bb.turn);
        const ll = sent.filter((x) => x.c === "rm_battle_ev").slice(-2).flatMap((x) => x.d.events.filter((e) => e.k === "log").map((e) => e.text)); log("   last:", ll.slice(-6).join(" | ")); RM.battle.end(bb); advance(400); }
}
log("stress battles", battles, "avg turns", (totalTurns / Math.max(1, battles)).toFixed(1), "stuck", stuck);
log("simulator errors:", simErrors);
errors += simErrors;
log("errors:", errors);
process.exit(errors ? 1 : 0);
