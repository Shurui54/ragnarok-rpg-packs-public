// Runs the RagnaMon server scripts against a mock of the toolkit's RPG API in Node and plays a few scenarios
// (starter, spawning, a wild battle to the end, catching, items, evolution, PvP, NPC). Not shipped: a smoke test
// that catches script errors and logic slips before an in-game test.
// usage: node test_harness.js <addon dir>
const fs = require("fs"), path = require("path"), vm = require("vm");
const ADDON = process.argv[2];
let errors = 0;
const log = (...a) => console.log(...a);

// ---------- mock engine ----------
const handlers = {}, net = {}, timers = [], sent = [];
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
        setVelocity() {}, mergeNbt() { return true; }, nearby() { return Object.values(ENTS).filter((x) => x !== this); }, raycast() { return { hit: "none" }; } };
    ENTS[e.uuid] = e;
    return e;
}
function makePlayer(name) {
    const p = makeEntity("minecraft:player", "", "minecraft:overworld", 0, 64, 0);
    Object.assign(p, { name, uuid: "u-" + name, inv: {}, mode: "survival", money: 0, chat: [],
        isPlayer() { return true; }, asPlayer() { return this; }, tell(m) { this.chat.push(m); }, tellRich(m) { this.chat.push(JSON.stringify(m)); }, actionbar(m) { this.chat.push("[AB]" + m); },
        playSound() {}, toast(t) { this.chat.push("[TOAST]" + t.title); }, getGameMode() { return this.mode; }, giveItem(i, n) { this.inv[i] = (this.inv[i] || 0) + n; },
        countItem(i) { return this.inv[i] || 0; }, takeItem(i, n) { if ((this.inv[i] || 0) < n) return false; this.inv[i] -= n; return true; }, getHeldItem() { return "minecraft:air"; },
        addMoney(n) { this.money += n; }, isOp() { return true; }, raycast() { return this._ray || { hit: "none" }; } });
    delete ENTS[p.uuid];
    return p;
}
const players = [];
const RPG = {
    apiLevel: 2, log: (m) => log("[RPG.log]", m),
    config: { define: (n, s) => makeConfig(s) },
    perms: { group() {}, has: () => true },
    files: { readFrom: (a, n) => JSON.parse(fs.readFileSync(path.join(ADDON, "data", n), "utf8")), read: () => null },
    project: { configure() {} },
    mobs: { _defs: {}, define(id, d) { this._defs[id] = d; return id; } },
    items: { _n: 0, _ids: {}, define(n, d) { this._ids[n] = "item_" + (++this._n); this._ids[n + "#def"] = d; return this._ids[n]; }, throwable(n, d, p) { const r = this.define(n, d); this._ids[n + "#proj"] = p; return r; }, id(n) { return this._ids[n] || null; }, name: (i) => i },
    blocks: { _d: {}, define(n, d) { this._d[n] = d; return "block_1"; }, id: (n) => "ragnarok_rpg:block_" + n },
    tags: { add() {}, has: (k, id, t) => t === "ragnamon:natural" && id === "minecraft:grass_block" },
    recipes: { _n: 0, addShaped() { this._n++; }, addShapeless() { this._n++; }, addSmelting() { this._n++; }, addBlasting() {}, addSmoking() {}, addCampfire() {}, addBrewing() { this._n++; } },
    on(name, fn) { (handlers[name] = handlers[name] || []).push(fn); return fn; },
    net: { on(c, fn) { net[c] = fn; }, send(p, c, d) { sent.push({ p: p.name, c, d }); } },
    schedule(n, fn) { timers.push({ at: gameTime + Math.max(1, n), fn }); return timers.length; },
    keys: { _k: {}, define(id, d) { this._k[id] = d; } },
    commands: { _c: {}, register(n, d) { this._c[n] = d; } },
    server: { players: () => players, player: (n) => players.find((p) => p.name === n) || null },
    world: {
        spawnMob(dim, id, x, y, z) { if (!RPG.mobs._defs[id]) throw new Error("no mob " + id); return makeEntity("ragnarok_rpg:mob", id, dim, x, y, z); },
        entityByUuid: (u) => ENTS[u] || null, entityAny: (u) => ENTS[u] || null, spawnEntity: () => "disp1", removeEntity: () => "x",
        gameTime: () => gameTime, timeOfDay: () => 6000, getTime: () => 6000, isDay: () => true, moonPhase: () => 0,
        biomeAt: () => "minecraft:plains", biomeIs: (d, x, y, z, list) => [].concat(list).some((b) => /plains|forest|overworld|temperate|grassland/.test(b)),
        generatedHeight: () => 63, heightRange: () => ({ min: -64, max: 320 }), getBlock: (d, x, y, z) => y <= 63 ? "minecraft:grass_block" : "minecraft:air",
        isReplaceable: (d, x, y, z) => y > 63, light: () => ({ block: 0, sky: 15, combined: 15 }), canSeeSky: () => true, weather: () => ({ raining: false, thundering: false }),
        entityIdsNear: () => [], particle() {}, particleLine() {}, sound() {}, dropItem() {}, getBlockData: () => null, setBlockData() {}, gameRule: () => true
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
function battleUntilOver(p, maxTurns, chooser) {
    let B = RM.battle.of(p), turns = 0;
    while (B && !B.over && turns < maxTurns) {
        advance(400);
        B = RM.battle.of(p);
        if (!B || B.over) break;
        B.sides.forEach((S) => {
            if (S.kind !== "player") return;
            const q = players.find((x) => x.uuid === S.uuid);
            if (S.need === "switch") { const a = S.mons.find((m) => m.mon.hp > 0); if (a) msg(q, "rm_battle", { a: "switch", u: a.mon.u }); }
            else if (S.need === "move" && !S.choice) msg(q, "rm_battle", chooser ? chooser(q, B, S) : { a: "move", i: Math.floor(Math.random() * RM.battle.active(S).mon.mv.length) });
        });
        turns++;
    }
    advance(600);
    return turns;
}
let wild = RM.world.spawn("minecraft:overworld", 5, 64, 5, RM.mon.create("pidgey", 4, {}), null);
A.inv.rm_poke_ball = 10;
let B = RM.battle.startWild(A, wild, null);
log("wild battle started:", !!B, B && B.sides.map((S) => S.kind + ":" + S.mons.map((m) => m.mon.sp).join("/")).join(" vs "));
let t = battleUntilOver(A, 40);
log("battle turns:", t, "battle still on:", !!RM.battle.of(A), "Ash charmander:", JSON.stringify(RM.store.party(A).map((m) => ({ sp: m.sp, lv: m.lv, xp: m.xp, hp: m.hp, ev: m.ev }))));
const evs = sent.filter((s) => s.c === "rm_battle_ev" && s.p === "Ash").flatMap((s) => s.d.events.filter((e) => e.k === "log").map((e) => e.text));
log("log sample:", evs.slice(0, 14).join(" | "));

// catching in battle
wild = RM.world.spawn("minecraft:overworld", 5, 64, 5, RM.mon.create("rattata", 3, {}), null);
B = RM.battle.startWild(A, wild, null);
advance(200);
msg(A, "rm_battle", { a: "item", item: "master_ball" });
A.inv.rm_master_ball = 1;
msg(A, "rm_battle", { a: "item", item: "master_ball" });
advance(800);
log("after master ball: party", RM.store.party(A).map((m) => m.sp + " ball:" + m.ball).join(", "), "in battle:", !!RM.battle.of(A));

// catching out of battle by throwing
wild = RM.world.spawn("minecraft:overworld", 5, 64, 5, RM.mon.create("caterpie", 2, {}), null);
RM.capture.onBallHit(A, wild, "ultra_ball", 5, 64, 5, { dimension: "minecraft:overworld" });
advance(300);
log("after thrown ultra ball:", RM.store.party(A).map((m) => m.sp).join(","), A.chat.slice(-2).join(" / "));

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

// PC moves and storage
for (let i = 0; i < 8; i++) RM.store.add(A, RM.mon.create("magikarp", 5, {}));
log("party size", RM.store.party(A).length, "box0 used", RM.store.box(A, 0).filter(Boolean).length);
msg(A, "rm_ui", { a: "pcmove", from: { where: "pc", box: 0, idx: 0 }, to: { where: "pc", box: 0, idx: 5 } });
log("pc move ok:", !!RM.store.box(A, 0)[5]);

// healing machine
RM.machines.heal(A, 0, 64, 0);
// despawn + damage events
fire("damageAttempt", { target: wild, attacker: A, cancel() {}, amount: 2 });
advance(200);
// stress: many random battles between random species, levels and held items
const ids = RM.speciesIds(), held = ["leftovers", "life_orb", "choice_band", "focus_sash", "sitrus_berry", "lum_berry", "rocky_helmet", "charcoal", null];
let battles = 0, totalTurns = 0, stuck = 0;
for (let i = 0; i < 150; i++) {
    const lv = 5 + Math.floor(Math.random() * 90);
    const team = [0, 1, 2].map(() => { const m = RM.mon.create(ids[Math.floor(Math.random() * ids.length)], lv, {}); m.held = held[Math.floor(Math.random() * held.length)]; return m; });
    RM.store.setParty(A, team);
    const w = RM.world.spawn("minecraft:overworld", 5, 64, 5, RM.mon.create(ids[Math.floor(Math.random() * ids.length)], lv, {}), null);
    const b = RM.battle.startWild(A, w, null);
    if (!b) continue;
    battles++;
    totalTurns += battleUntilOver(A, 60);
    if (RM.battle.of(A)) { stuck++; const bb = RM.battle.of(A); log("STUCK", bb.sides.map((S) => S.mons.map((m) => m.mon.sp + "(" + m.mon.hp + ")" + m.mon.mv.map((x) => x.id + ":" + x.pp).join("/")).join(",")).join(" vs "), "need", bb.sides[0].need, "choice", JSON.stringify(bb.sides.map((S) => S.choice)), "turn", bb.turn);
        const ll = sent.filter((x) => x.c === "rm_battle_ev").slice(-2).flatMap((x) => x.d.events.filter((e) => e.k === "log").map((e) => e.text)); log("   last:", ll.slice(-6).join(" | ")); RM.battle.end(bb); advance(400); }
}
log("stress battles", battles, "avg turns", (totalTurns / Math.max(1, battles)).toFixed(1), "stuck", stuck);
log("errors:", errors);
process.exit(errors ? 1 : 0);
