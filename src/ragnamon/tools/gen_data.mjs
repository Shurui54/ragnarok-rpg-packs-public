// RagnaMon data generator.
// Reads a Cobblemon source checkout (and the Pokemon Showdown bundle Cobblemon ships in data/cobblemon/showdown.zip,
// unzipped) and writes the RagnaMon addon's data files:
//   addon/ragnamon/data/ragnamon/species.json   species, stats, learnsets, evolutions, models
//   addon/ragnamon/data/ragnamon/moves.json     every move (Showdown data, Cobblemon's move ids)
//   addon/ragnamon/data/ragnamon/spawns.json    Cobblemon's world spawn pool
//   addon/ragnamon/data/ragnamon/items.json     names of evolution items used by species
//   addon/ragnamon/datapack/data/ragnamon/tags/worldgen/biome/*.json   Cobblemon's biome tags (every entry optional)
//
// usage: node gen_data.mjs <cobblemon checkout> <unzipped showdown dir> <output addon dir>
import fs from "fs";
import path from "path";
import { createRequire } from "module";

const [COB, SD, OUT] = process.argv.slice(2);
if (!COB || !SD || !OUT) { console.error("usage: node gen_data.mjs <cobblemon> <showdown> <addon dir>"); process.exit(1); }
const require = createRequire(import.meta.url);
const RES = path.join(COB, "common/src/main/resources");
const DATA = path.join(RES, "data/cobblemon");
const ASSETS = path.join(RES, "assets/cobblemon");

const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
function walk(dir, out = []) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p, out); else out.push(p);
    }
    return out;
}
const lang = readJson(path.join(ASSETS, "lang/en_us.json"));
const STAT_KEYS = ["hp", "attack", "defence", "special_attack", "special_defence", "speed"];

// ---------------- models: resolvers, posers, geo files, animation files ----------------
const geoFiles = {};      // "bulbasaur_male" -> "0001_bulbasaur/bulbasaur_male.geo.json"
for (const f of walk(path.join(ASSETS, "bedrock/pokemon/models"))) {
    if (f.endsWith(".geo.json")) geoFiles[path.basename(f, ".geo.json")] = path.relative(path.join(ASSETS, "bedrock/pokemon/models"), f).split(path.sep).join("/");
}
const animFiles = {};     // anim group "bulbasaur" -> "0001_bulbasaur/bulbasaur.animation.json"
const animNames = {};     // group -> Set of clip names
for (const f of walk(path.join(ASSETS, "bedrock/pokemon/animations"))) {
    if (!f.endsWith(".json")) continue;
    let d; try { d = readJson(f); } catch (e) { continue; }
    const rel = path.relative(path.join(ASSETS, "bedrock/pokemon/animations"), f).split(path.sep).join("/");
    for (const k of Object.keys(d.animations || {})) {
        const m = /^animation\.([^.]+)\.(.+)$/.exec(k);
        if (!m) continue;
        if (!animFiles[m[1]]) animFiles[m[1]] = rel;
        (animNames[m[1]] = animNames[m[1]] || new Set()).add(m[2]);
    }
}
const posers = {};        // "bulbasaur" -> poser json
for (const f of walk(path.join(ASSETS, "bedrock/pokemon/posers"))) {
    if (f.endsWith(".json")) { try { posers[path.basename(f, ".json")] = readJson(f); } catch (e) {} }
}
const resolvers = {};     // species -> [resolver json] by order
for (const f of walk(path.join(ASSETS, "bedrock/pokemon/resolvers"))) {
    if (!f.endsWith(".json")) continue;
    const d = readJson(f);
    const sp = String(d.species).split(":")[1];
    (resolvers[sp] = resolvers[sp] || []).push(d);
}
for (const k of Object.keys(resolvers)) resolvers[k].sort((a, b) => (a.order || 0) - (b.order || 0));

function bedrockRef(expr) {
    const m = /q\.bedrock(?:_primary|_stateful)?\(\s*'([^']+)'\s*,\s*'([^']+)'/.exec(expr || "");
    return m ? { group: m[1], clip: m[2] } : null;
}
function poseClip(poser, types, battle) {
    if (!poser) return null;
    for (const p of Object.values(poser.poses || {})) {
        if (!!p.isBattle !== !!battle) continue;
        if (!(p.poseTypes || []).some((t) => types.includes(t))) continue;
        for (const a of p.animations || []) { const r = bedrockRef(a); if (r) return r; }
    }
    return null;
}
function texPath(t) {
    if (t && typeof t === "object") t = (t.frames || [])[0];
    if (!t) return null;
    t = String(t);
    return (t.includes(":") ? t.split(":")[1] : t).replace(/^textures\/pokemon\//, "");
}
function modelFor(sp) {
    const list = resolvers[sp];
    if (!list) return null;
    let base = null, shiny = null;
    for (const r of list) {
        for (const v of r.variations || []) {
            const asp = v.aspects || [];
            if (!base && asp.length === 0) base = Object.assign({}, v);
            else if (!shiny && asp.length === 1 && asp[0] === "shiny") shiny = v;
            else if (asp.length === 1 && asp[0] === "shiny" && shiny && !shiny.layers && v.layers) shiny = Object.assign({}, shiny, { layers: v.layers });
        }
        if (base) break;
    }
    if (!base || !base.model || !texPath(base.texture)) return null;
    const geoName = String(base.model).split(":")[1].replace(/\.geo$/, "");
    const geo = geoFiles[geoName];
    if (!geo) return null;
    const poserName = String(base.poser || "").split(":")[1];
    const poser = posers[poserName];
    let idle = poseClip(poser, ["STAND", "NONE"], false), walk = poseClip(poser, ["WALK"], false);
    let swim = poseClip(poser, ["SWIM", "FLOAT"], false), fly = poseClip(poser, ["FLY", "HOVER"], false);
    let battle = poseClip(poser, ["STAND"], true);
    let sleep = poseClip(poser, ["SLEEP"], false);
    let group = (idle || walk || battle || {}).group || (poser && poser.rootBone);
    if (!group || !animFiles[group]) group = animFiles[poserName] ? poserName : animFiles[sp] ? sp : group;
    // posers written in Kotlin (no JSON): Cobblemon's clip naming convention
    const conv = (...names) => { for (const n of names) if (group && animNames[group] && animNames[group].has(n)) return { group: group, clip: n }; return null; };
    if (!idle) idle = conv("ground_idle", "air_idle", "water_idle");
    if (!walk) walk = conv("ground_walk", "air_fly", "water_swim");
    if (!swim) swim = conv("water_swim", "water_idle", "surfacewater_swim");
    if (!fly) fly = conv("air_fly", "air_idle");
    if (!battle) battle = conv("battle_idle");
    if (!sleep) sleep = conv("sleep");
    const clipId = (r) => r ? "animation." + r.group + "." + r.clip : undefined;
    const has = (g, c) => animNames[g] && animNames[g].has(c);
    const m = {
        geo: geo,
        tex: texPath(base.texture),
        shiny: shiny ? texPath(shiny.texture) || undefined : undefined,
        // overlay layers (flames, glows) baked onto the texture by the art pack builder
        layers: (base.layers || []).filter((l) => l.name !== "alpha_eyes" && texPath(l.texture)).map((l) => texPath(l.texture)),
        shinyLayers: ((shiny && shiny.layers) || []).filter((l) => l.name !== "alpha_eyes" && texPath(l.texture)).map((l) => texPath(l.texture)),
        anim: group && animFiles[group] ? animFiles[group] : undefined,
        idle: clipId(idle), walk: clipId(walk), swim: clipId(swim), fly: clipId(fly), battle: clipId(battle), sleep: clipId(sleep),
        faint: group && has(group, "faint") ? "animation." + group + ".faint" : undefined,
        cry: group && has(group, "cry") ? "animation." + group + ".cry" : undefined,
        hurt: group && has(group, "recoil") ? "animation." + group + ".recoil" : undefined,
        attack: group && has(group, "physical") ? "animation." + group + ".physical" : undefined,
        special: group && has(group, "special") ? "animation." + group + ".special" : undefined,
        portrait: poser ? [poser.portraitScale || 1, ...(poser.portraitTranslation || [0, 0, 0])] : undefined
    };
    for (const k of Object.keys(m)) if (m[k] === undefined || Array.isArray(m[k]) && !m[k].length) delete m[k];
    return m;
}

// ---------------- moves (Showdown data) ----------------
const SDMoves = require(path.join(path.resolve(SD), "data/moves.js")).Moves;
const STATUS_IDS = { brn: 1, par: 1, psn: 1, tox: 1, slp: 1, frz: 1 };
const moves = {};
for (const [id, m] of Object.entries(SDMoves)) {
    if (m.isNonstandard === "CAP" || m.isNonstandard === "LGPE" && !lang["cobblemon.move." + id]) continue;
    if (m.isZ || m.isMax) continue;
    const o = {
        n: lang["cobblemon.move." + id] || m.name, t: m.type.toLowerCase(),
        c: m.category === "Physical" ? "P" : m.category === "Special" ? "S" : "X",
        bp: m.basePower || 0, acc: m.accuracy === true ? 0 : m.accuracy, pp: m.pp, pri: m.priority || 0,
        tg: m.target
    };
    if (m.critRatio && m.critRatio > 1) o.crit = m.critRatio;
    if (m.willCrit) o.crit = 9;
    if (m.flags && m.flags.contact) o.ct = 1;
    if (m.flags && m.flags.sound) o.snd = 1;
    if (m.flags && m.flags.punch) o.pun = 1;
    if (m.flags && m.flags.bite) o.bite = 1;
    if (m.flags && m.flags.charge) o.charge = 1;
    if (m.flags && m.flags.recharge) o.recharge = 1;
    if (m.status && STATUS_IDS[m.status]) o.st = m.status;
    if (m.volatileStatus) o.vol = m.volatileStatus;
    if (m.boosts) o.bo = m.boosts;
    if (m.self && m.self.boosts) o.sbo = m.self.boosts;
    if (m.selfBoost && m.selfBoost.boosts) o.sbo = m.selfBoost.boosts;
    if (m.self && m.self.volatileStatus) o.svol = m.self.volatileStatus;
    const secs = m.secondaries || (m.secondary ? [m.secondary] : []);
    const sec = [];
    for (const s of secs) {
        if (!s) continue;
        const e = { ch: s.chance || 100 };
        if (s.status && STATUS_IDS[s.status]) e.st = s.status;
        if (s.volatileStatus) e.vol = s.volatileStatus;
        if (s.boosts) e.bo = s.boosts;
        if (s.self && s.self.boosts) e.sbo = s.self.boosts;
        if (Object.keys(e).length > 1) sec.push(e);
    }
    if (sec.length) o.sec = sec;
    if (m.drain) o.drain = m.drain[0] / m.drain[1];
    if (m.recoil) o.recoil = m.recoil[0] / m.recoil[1];
    if (m.mindBlownRecoil) o.recoilHalfMax = 1;
    if (m.heal) o.heal = m.heal[0] / m.heal[1];
    if (m.multihit) o.hits = m.multihit;
    if (m.ohko) o.ohko = 1;
    if (typeof m.damage === "number") o.fixed = m.damage;
    if (m.damage === "level") o.fixed = "level";
    if (m.selfdestruct) o.selfKO = 1;
    if (m.forceSwitch) o.force = 1;
    if (m.selfSwitch) o.pivot = 1;
    if (m.weather) o.weather = m.weather.toLowerCase();
    if (m.ignoreImmunity) o.noImm = 1;
    if (m.breaksProtect) o.breaksProtect = 1;
    if (m.stallingMove) o.protect = 1;
    if (m.flags && m.flags.protect) o.pr = 1;
    if (m.thawsTarget) o.thaw = 1;
    if (m.sleepUsable) o.sleepUse = 1;
    if (m.overrideOffensiveStat) o.offStat = m.overrideOffensiveStat;
    if (m.overrideOffensivePokemon) o.offMon = m.overrideOffensivePokemon;
    if (m.overrideDefensiveStat) o.defStat = m.overrideDefensiveStat;
    // a few move-specific behaviours Showdown writes as code, kept as flags the battle engine knows
    const special = { rest: 1, painsplit: 1, haze: 1, superfang: 1, ruination: 1, naturesmadness: 1, endeavor: 1, counter: 1,
        mirrorcoat: 1, metalburst: 1, psywave: 1, bide: 1, struggle: 1, splash: 1, celebrate: 1, transform: 1, substitute: 1,
        leechseed: 1, curse: 1, bellydrum: 1, focusenergy: 1, refresh: 1, healbell: 1, aromatherapy: 1, roost: 1, synthesis: 1,
        morningsun: 1, moonlight: 1, rapidspin: 1, defog: 1, stealthrock: 0, reflect: 1, lightscreen: 1, auroraveil: 1,
        safeguard: 1, mist: 1, gyroball: 1, electroball: 1, heavyslam: 1, heatcrash: 1, lowkick: 1, grassknot: 1,
        flail: 1, reversal: 1, eruption: 1, waterspout: 1, return: 1, frustration: 1, facade: 1, hex: 1, venoshock: 1,
        acrobatics: 1, knockoff: 1, brine: 1, wakeupslap: 1, smellingsalts: 1, payback: 1, revenge: 1, avalanche: 1,
        assurance: 1, storedpower: 1, powertrip: 1, punishment: 1, weatherball: 1, solarbeam: 1, solarblade: 1,
        hyperbeam: 1, gigaimpact: 1, skyattack: 1, skullbash: 1, razorwind: 1, fly: 1, dig: 1, dive: 1, bounce: 1,
        phantomforce: 1, shadowforce: 1, outrage: 1, thrash: 1, petaldance: 1, uproar: 0, rollout: 1, iceball: 1,
        furycutter: 1, triplekick: 1, tripleaxel: 1, beatup: 0, present: 1, magnitude: 1, spitup: 0, swallow: 0,
        dreameater: 1, nightmare: 0, snore: 1, sleeptalk: 1, focuspunch: 1, suckerpunch: 1, fakeout: 1, firstimpression: 1,
        lastresort: 0, trumpcard: 0, crushgrip: 1, wringout: 1, hardpress: 1, terablast: 0, seismictoss: 0, nightshade: 0,
        dragonrage: 0, sonicboom: 0, finalgambit: 1, memento: 1, healingwish: 1, lunardance: 1, destinybond: 1, perishsong: 1,
        wish: 1, ingrain: 1, aquaring: 1, yawn: 1, encore: 0, taunt: 1, torment: 0, disable: 1, spite: 0, toxicspikes: 0,
        spikes: 0, stickyweb: 0, trickroom: 0, tailwind: 0, gravity: 0, psychup: 1, topsyturvy: 1, guardswap: 0,
        powerswap: 0, heartswap: 0, payday: 1, thief: 0, covet: 0, trick: 0, switcheroo: 0, bestow: 0, recycle: 0,
        rage: 0, conversion: 0, mimic: 0, sketch: 0, metronome: 1, mirrormove: 0, copycat: 0, assist: 0, naturepower: 0,
        teleport: 1, roar: 1, whirlwind: 1, block: 1, meanlook: 1, spiderweb: 1, protect: 1, detect: 1, endure: 1,
        kingsshield: 1, spikyshield: 1, banefulbunker: 1, obstruct: 1, silktrap: 1, burningbulwark: 1, quickguard: 0,
        wideguard: 0, matblock: 0, craftyshield: 0 };
    if (special[id]) o.fx = id;
    if (m.isNonstandard) o.ns = 1;
    moves[id] = o;
}

// ---------------- species ----------------
const EVO_ITEMS = {};
const species = {};
const speciesFiles = walk(path.join(DATA, "species")).filter((f) => f.endsWith(".json"));
const allSpecies = {};
for (const f of speciesFiles) allSpecies[path.basename(f, ".json")] = readJson(f);
let skippedModel = [];
for (const [id, d] of Object.entries(allSpecies)) {
    if (!d.implemented) continue;
    const model = modelFor(id);
    if (!model) { skippedModel.push(id); continue; }
    const lv = [];
    const other = { tm: [], egg: [], tutor: [] };
    for (const mv of d.moves || []) {
        const [k, name] = String(mv).split(":");
        if (!moves[name]) continue;
        if (/^\d+$/.test(k)) lv.push([parseInt(k, 10), name]);
        else if (k === "tm" || k === "egg" || k === "tutor") other[k].push(name);
    }
    lv.sort((a, b) => a[0] - b[0]);
    const evo = [];
    for (const e of d.evolutions || []) {
        const result = String(e.result || "");
        if (!result || /\s/.test(result)) continue;          // regional / aspect forms come later
        const o = { to: result.toLowerCase(), k: e.variant === "level_up" ? "level" : e.variant === "item_interact" ? "item" : "trade" };
        if (e.requiredContext) { o.item = String(e.requiredContext).replace(/^cobblemon:/, "").replace(/^minecraft:/, "mc:"); EVO_ITEMS[o.item] = 1; }
        if (e.consumeHeldItem) o.consume = 1;
        if (e.learnableMoves && e.learnableMoves.length) o.learn = e.learnableMoves.filter((m) => moves[m]);
        const req = [];
        for (const r of e.requirements || []) {
            const v = r.variant;
            if (v === "level") req.push({ k: "level", min: r.minLevel || 1, max: r.maxLevel });
            else if (v === "friendship") req.push({ k: "friendship", min: r.amount || 160 });
            else if (v === "time_range") req.push({ k: "time", range: r.range });
            else if (v === "held_item") { const it = String(r.itemCondition || "").replace(/^cobblemon:/, "").replace(/^minecraft:/, "mc:"); req.push({ k: "held", item: it }); EVO_ITEMS[it] = 1; }
            else if (v === "has_move") req.push({ k: "move", move: r.move });
            else if (v === "has_move_type") req.push({ k: "moveType", type: String(r.type).toLowerCase() });
            else if (v === "properties") req.push({ k: "props", target: r.target });
            else if (v === "biome") req.push({ k: "biome", biomes: [].concat(r.biomeCondition || []).map((b) => String(b).replace("#cobblemon:", "#ragnamon:")) });
            else if (v === "weather") req.push({ k: "weather", rain: !!r.isRaining, thunder: !!r.isThundering });
            else if (v === "party_member") req.push({ k: "party", target: r.target, contains: r.contains !== false });
            else if (v === "stat_compare") req.push({ k: "statCompare", high: r.highStat, low: r.lowStat });
            else if (v === "stat_equal") req.push({ k: "statEqual", a: r.statOne, b: r.statTwo });
            else if (v === "moon_phase") req.push({ k: "moon", phase: r.moonPhase });
            else if (v === "property_range") req.push({ k: "propRange", feature: r.feature, range: r.range });
            else if (v === "negate") req.push({ k: "not", req: r.requirement });
            else req.push({ k: "other", what: v });
        }
        if (req.length) o.req = req;
        evo.push(o);
    }
    const bs = STAT_KEYS.map((k) => (d.baseStats || {})[k] || 1);
    const ev = STAT_KEYS.map((k) => (d.evYield || {})[k] || 0);
    const types = [d.primaryType, d.secondaryType].filter(Boolean).map((t) => t.toLowerCase());
    const hb = d.hitbox || { width: 1, height: 1 };
    species[id] = {
        n: lang["cobblemon.species." + id + ".name"] || d.name, dex: d.nationalPokedexNumber, t: types,
        bs: bs, ev: ev, xp: d.baseExperienceYield || 50, g: d.experienceGroup || "medium_fast", cr: d.catchRate == null ? 45 : d.catchRate,
        mr: d.maleRatio == null ? 0.5 : d.maleRatio, ab: (d.abilities || []).map(String), fr: d.baseFriendship == null ? 50 : d.baseFriendship,
        hb: [hb.width || 1, hb.height || 1], sc: d.baseScale || 1, eh: d.standingEyeHeight, lab: d.labels || [],
        egg: d.eggGroups || [], ec: d.eggCycles || 20, ht: d.height, wt: d.weight,
        lv: lv, tm: other.tm, eggm: other.egg, tut: other.tutor,
        evo: evo, m: model
    };
    if (d.behaviour) {
        const b = d.behaviour, mv = b.moving || {};
        const beh = {};
        if (mv.fly && mv.fly.canFly || b.moving && b.moving.canFly) beh.fly = 1;
        if (mv.swim && (mv.swim.canSwimInWater || mv.swim.canBreatheUnderwater)) beh.swim = 1;
        if (mv.swim && mv.swim.avoidsWater) beh.avoidWater = 1;
        if (mv.walk && mv.walk.canWalk === false) beh.noWalk = 1;
        if (mv.walk && mv.walk.walkSpeed) beh.ws = mv.walk.walkSpeed;
        if (Object.keys(beh).length) species[id].beh = beh;
    }
    if (d.drops && d.drops.entries) {
        species[id].drops = { n: d.drops.amount || 1, e: d.drops.entries.map((x) => ({ i: String(x.item).replace(/^cobblemon:/, "ragnamon:"), q: x.quantityRange, p: x.percentage })) };
    }
}
// species that evolve into a missing species lose that evolution
for (const s of Object.values(species)) s.evo = s.evo.filter((e) => species[e.to]);
// pre-evolution links (for breeding / dex later)
for (const [id, s] of Object.entries(species)) for (const e of s.evo) species[e.to].pre = species[e.to].pre || id;

// ---------------- spawns ----------------
const spawns = [];
const biomeSets = [], biomeSetIndex = {};
function setIndex(list) {
    const key = JSON.stringify(list);
    if (!(key in biomeSetIndex)) { biomeSetIndex[key] = biomeSets.length; biomeSets.push(list); }
    return biomeSetIndex[key];
}
const fixBiome = (b) => String(b).replace(/^#cobblemon:/, "#ragnamon:");
const presets = {};
for (const f of walk(path.join(DATA, "spawn_detail_presets"))) if (f.endsWith(".json")) presets[path.basename(f, ".json")] = readJson(f);
function mergeCond(a, b) {
    const o = Object.assign({}, a || {});
    for (const [k, v] of Object.entries(b || {})) {
        if (Array.isArray(v) && Array.isArray(o[k])) o[k] = o[k].concat(v); else if (o[k] === undefined) o[k] = v;
    }
    return o;
}
for (const f of walk(path.join(DATA, "spawn_pool_world"))) {
    if (!f.endsWith(".json")) continue;
    const d = readJson(f);
    if (d.enabled === false || (d.neededInstalledMods || []).length) continue;
    for (const s of d.spawns || []) {
        if (s.type !== "pokemon") continue;
        const name = String(s.pokemon || "");
        if (/\s/.test(name) || !species[name]) continue;
        let c = s.condition || {}, ac = s.anticondition || {};
        for (const pr of s.presets || []) { const P0 = presets[pr]; if (P0) { c = mergeCond(c, P0.condition); ac = mergeCond(ac, P0.anticondition); } }
        if (c.isPokeSnack || c.structures || c.minLureLevel || c.rodType || c.bait || c.isSlimeChunk) continue;
        const pos = s.spawnablePositionType;
        const P = { grounded: "g", submerged: "w", surface: "s", seafloor: "f", fishing: "fish", lavafloor: "l" }[pos];
        if (!P) continue;
        const lvl = String(s.level || "1-100").split("-").map((x) => parseInt(x, 10));
        const e = { s: name, b: s.bucket || "common", w: s.weight || 1, l: [lvl[0], lvl[1] || lvl[0]], p: P };
        if (c.biomes && c.biomes.length) e.bi = setIndex(c.biomes.map(fixBiome));
        if (ac.biomes && ac.biomes.length) e.nbi = setIndex(ac.biomes.map(fixBiome));
        if (c.timeRange) e.time = c.timeRange;
        if (c.minSkyLight != null) e.sky = [c.minSkyLight, c.maxSkyLight == null ? 15 : c.maxSkyLight];
        if (c.maxLight != null || c.minLight != null) e.light = [c.minLight || 0, c.maxLight == null ? 15 : c.maxLight];
        if (c.canSeeSky != null) e.see = c.canSeeSky ? 1 : 0;
        if (c.minY != null) e.minY = c.minY;
        if (c.maxY != null) e.maxY = c.maxY;
        if (c.isRaining != null) e.rain = c.isRaining ? 1 : 0;
        if (c.isThundering != null) e.thunder = c.isThundering ? 1 : 0;
        if (c.moonPhase != null) e.moon = c.moonPhase;
        if (c.dimensions) e.dim = c.dimensions;
        if (c.neededNearbyBlocks) e.near = c.neededNearbyBlocks.map((b) => String(b).replace(/^#cobblemon:/, "#ragnamon:"));
        if (c.neededBaseBlocks) e.base = c.neededBaseBlocks.map((b) => String(b).replace(/^#cobblemon:/, "#ragnamon:"));
        if (ac.canSeeSky != null) e.nsee = ac.canSeeSky ? 1 : 0;
        if (ac.neededBaseBlocks) e.nbase = ac.neededBaseBlocks.map((b) => String(b).replace(/^#cobblemon:/, "#ragnamon:"));
        if (ac.neededNearbyBlocks) e.nnear = ac.neededNearbyBlocks.map((b) => String(b).replace(/^#cobblemon:/, "#ragnamon:"));
        if (s.weightMultiplier) e.wm = s.weightMultiplier;
        if (s.weightMultipliers) e.wms = s.weightMultipliers;
        spawns.push(e);
    }
}

// ---------------- biome and block tags: copied into the addon's data pack, every entry optional ----------------
const tagOut = path.join(OUT, "datapack/data/ragnamon/tags");
fs.rmSync(tagOut, { recursive: true, force: true });
let tagCount = 0;
for (const kind of ["worldgen/biome", "block"]) {
    const src = path.join(DATA, "tags", kind);
    if (!fs.existsSync(src)) continue;
    for (const f of walk(src)) {
        if (!f.endsWith(".json")) continue;
        const d = readJson(f);
        const values = (d.values || []).map((v) => {
            const id = typeof v === "string" ? v : v.id;
            return { id: String(id).replace(/^#cobblemon:/, "#ragnamon:").replace(/^cobblemon:/, "ragnamon:"), required: false };
        });
        const rel = path.relative(src, f);
        const dst = path.join(tagOut, kind, rel);
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.writeFileSync(dst, JSON.stringify({ replace: false, values }, null, 2));
        tagCount++;
    }
}

// ---------------- items: catalog (name, tooltip, model) and the recipes that make them ----------------
const ITEM_TEX = path.join(ASSETS, "textures/item");
const catalog = {};
const nice = (id) => lang["item.cobblemon." + id] || id.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
function addItem(id, cat, rel) {
    if (catalog[id]) return;
    const o = { n: nice(id), c: cat, m: "ragnamon:rpg/item/" + rel };
    const tip = lang["item.cobblemon." + id + ".tooltip"] || lang["item.cobblemon." + id + ".desc"];
    if (tip) o.tip = tip;
    catalog[id] = o;
}
for (const [folder, cat, filter] of [["poke_balls", "ball", null], ["medicine", "medicine", null], ["experience_candy", "candy", null],
    ["evolution", "evolution", null], ["held_items", "held", null], ["mints", "mint", (f) => /_mint$/.test(f)], ["berries", "berry", (f) => /_berry$/.test(f)]]) {
    const dir = path.join(ITEM_TEX, folder);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith(".png")) continue;
        const id = f.slice(0, -4);
        if (filter && !filter(id)) continue;
        addItem(id, cat, folder + "/" + id);
    }
}
for (const f of fs.readdirSync(ITEM_TEX)) {
    if (!f.endsWith(".png")) continue;
    const id = f.slice(0, -4);
    if (/_apricorn$/.test(id)) addItem(id, "apricorn", id);
    else if (/tumblestone$/.test(id) || ["ability_capsule", "ability_patch", "relic_coin", "revival_herb", "pep_up_flower"].includes(id)) addItem(id, "misc", id);
}
for (const it of Object.keys(EVO_ITEMS)) if (!it.startsWith("mc:") && !catalog[it]) {
    // evolution items without their own texture under evolution/ (karrablast and shelmet are species)
    if (!species[it]) addItem(it, "evolution", "evolution/" + it);
}
// blocks RagnaMon makes itself (script blocks with Cobblemon's block models)
catalog.healing_machine = { n: nice("healing_machine"), c: "block", m: "ragnamon:rpg/block/healing_machine_0", tip: lang["block.cobblemon.healing_machine.tooltip"] };
catalog.pc = { n: lang["block.cobblemon.pc"] || "PC", c: "block", m: "ragnamon:rpg/block/rm_pc" };
catalog.healing_machine.n = lang["block.cobblemon.healing_machine"] || "Healing Machine";

// item tags, flattened: cobblemon items as "rm:<id>", c: tags kept (the addon maps them at load)
const itemTags = {};
const tagSrc = path.join(DATA, "tags/item");
function readTag(name, seen) {
    if (seen[name]) return [];
    seen[name] = 1;
    const f = path.join(tagSrc, name + ".json");
    if (!fs.existsSync(f)) return null;
    let out = [];
    for (const v of readJson(f).values || []) {
        const id = String(typeof v === "string" ? v : v.id);
        if (id.startsWith("#cobblemon:")) { const sub = readTag(id.slice(11), seen); if (sub) out = out.concat(sub); }
        else if (id.startsWith("#")) out.push(id);
        else if (id.startsWith("cobblemon:")) { if (catalog[id.slice(10)]) out.push("rm:" + id.slice(10)); }
        else out.push(id);
    }
    return out;
}
function ingredient(ing) {
    if (Array.isArray(ing)) { const list = ing.map(ingredient).filter(Boolean); return list.length === 1 ? list[0] : list.length ? { any: list } : null; }
    if (!ing) return null;
    if (ing.item) {
        const id = String(ing.item);
        if (id.startsWith("cobblemon:")) return catalog[id.slice(10)] ? "rm:" + id.slice(10) : null;
        return id;
    }
    if (ing.tag) {
        const t = String(ing.tag);
        if (t.startsWith("cobblemon:")) {
            const name = t.slice(10);
            if (!itemTags[name]) { const v = readTag(name, {}); if (!v || !v.length) return null; itemTags[name] = v; }
            return "#rm:" + name;
        }
        return "#" + t;
    }
    return null;
}
const recipes = [];
function result(r) { const id = String(r.id || r.item || ""); if (!id.startsWith("cobblemon:") || !catalog[id.slice(10)]) return null; return { id: "rm:" + id.slice(10), count: r.count || 1 }; }
for (const f of walk(path.join(DATA, "recipe"))) {
    if (!f.endsWith(".json")) continue;
    const d = readJson(f), name = path.basename(f, ".json");
    const res = d.result ? result(d.result) : null;
    if (!res) continue;
    if (d.type === "minecraft:crafting_shaped") {
        const keys = {}; let ok = true;
        for (const [k, v] of Object.entries(d.key || {})) { const i = ingredient(v); if (!i) { ok = false; break; } keys[k] = i; }
        if (ok) recipes.push({ k: "shaped", id: name, p: d.pattern, keys: keys, r: res });
    } else if (d.type === "minecraft:crafting_shapeless") {
        const ings = (d.ingredients || []).map(ingredient);
        if (ings.every(Boolean)) recipes.push({ k: "shapeless", id: name, i: ings, r: res });
    } else if (d.type === "minecraft:smelting" || d.type === "minecraft:blasting" || d.type === "minecraft:smoking" || d.type === "minecraft:campfire_cooking") {
        const i = ingredient(d.ingredient);
        if (i) recipes.push({ k: d.type.split(":")[1], id: name, i: i, r: res, xp: d.experience || 0, t: d.cookingtime || 200 });
    } else if (d.type === "cobblemon:brewing_stand") {
        const i = ingredient(d.input), b = ingredient(d.bottle);
        if (i && b) recipes.push({ k: "brewing", id: name, i: i, b: b, r: res });
    }
}
const items = catalog;

// ---------------- type chart (Showdown: damageTaken 0 normal, 1 weak, 2 resist, 3 immune) ----------------
const TC = require(path.join(path.resolve(SD), "data/typechart.js")).TypeChart;
const types = {};
const TYPES = ["normal", "fire", "water", "grass", "electric", "ice", "fighting", "poison", "ground", "flying", "psychic", "bug", "rock", "ghost", "dragon", "dark", "steel", "fairy"];
for (const att of TYPES) {
    types[att] = {};
    for (const def of TYPES) {
        const code = ((TC[def] || {}).damageTaken || {})[att.charAt(0).toUpperCase() + att.slice(1)] || 0;
        const mult = code === 1 ? 2 : code === 2 ? 0.5 : code === 3 ? 0 : 1;
        if (mult !== 1) types[att][def] = mult;
    }
}
// status immunities by type (Showdown damageTaken keys for statuses): brn fire, par electric, psn/tox poison+steel, frz ice
const statusImm = {};
for (const def of TYPES) {
    const dt = (TC[def] || {}).damageTaken || {};
    for (const st of ["brn", "par", "psn", "tox", "frz", "sandstorm", "hail", "powder", "prankster", "trapped"]) if (dt[st] === 3) (statusImm[def] = statusImm[def] || []).push(st);
}

// ---------------- write ----------------
const dataDir = path.join(OUT, "data/ragnamon");
fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, "species.json"), JSON.stringify(species));
fs.writeFileSync(path.join(dataDir, "moves.json"), JSON.stringify(moves));
fs.writeFileSync(path.join(dataDir, "spawns.json"), JSON.stringify({ biomeSets, spawns }));
fs.writeFileSync(path.join(dataDir, "items.json"), JSON.stringify({ items: items, tags: itemTags, recipes: recipes }));
const abilities = {};
for (const [k, v] of Object.entries(lang)) { const m = /^cobblemon\.ability\.([a-z0-9]+)$/.exec(k); if (m) abilities[m[1]] = { n: v, d: lang[k + ".desc"] || "" }; }
fs.writeFileSync(path.join(dataDir, "abilities.json"), JSON.stringify(abilities));
fs.writeFileSync(path.join(dataDir, "types.json"), JSON.stringify({ order: TYPES, chart: types, statusImmune: statusImm }));
console.log("species", Object.keys(species).length, "(no model:", skippedModel.length + ")", "moves", Object.keys(moves).length,
    "spawns", spawns.length, "biome sets", biomeSets.length, "tags", tagCount, "items", Object.keys(items).length, "recipes", recipes.length, "item tags", Object.keys(itemTags).length);
for (const f of ["species.json", "moves.json", "spawns.json"]) console.log(f, Math.round(fs.statSync(path.join(dataDir, f)).size / 1024), "KB");
