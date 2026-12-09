// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - battles: wild, player vs player and NPC trainers, in singles, doubles, triples and multi
// =====================================================================================
//  Like Cobblemon, RagnaMon battles run on Pokemon Showdown: the toolkit's battle engine
//  (RPG.battles) runs Showdown's simulator, and this addon gives it the battle dex in
//  data/battle/ragnamon/ (Showdown's move, ability, item and condition data, Cobblemon's
//  "cobblemon" mod, held item and bag item scripts, and the species built from Cobblemon's
//  species files; see tools/gen_battle_dex.mjs and NOTICE.md).
//
//  This file keeps RagnaMon's side of a battle: building Showdown teams from party Pokemon,
//  turning the protocol into battle screen events and world animations, the choices players
//  make (moves with targets and gimmicks, switches, bag items, Poke Balls, running), the
//  trainer AI, and what happens afterwards: HP, status and PP go back to the party, consumed
//  held items are gone, and experience and EVs follow Cobblemon's end-of-battle rules.
// =====================================================================================

RM.battle = {};
(function () {
    const BT = RM.battle;
    const LIST = {};        // id -> battle
    const BY = {};          // player uuid -> battle id
    const SPECT = {};       // spectator uuid -> battle id
    const DEX = "ragnamon";
    const FORMATS = { singles: "ragnamonsingles", doubles: "ragnamondoubles", triples: "ragnamontriples", multi: "ragnamonmulti" };
    // Dynamax exists only in the simulator's Gen 8 rules: these formats run singles and doubles on them (battle.dynamax)
    const DYNAMAX_FORMATS = { singles: "ragnamondynamax", doubles: "ragnamondynamaxdoubles" };
    const SLOTS = { singles: 1, doubles: 2, triples: 3, multi: 1 };
    const SIDE_IDS = ["p1", "p2", "p3", "p4"];
    const LETTERS = "abc";
    BT.LIST = LIST;
    BT.FORMATS = FORMATS;

    let dexReady = false;
    function ensureDex() {
        if (dexReady) return true;
        if (!RPG.battles || !RPG.battles.available()) return false;
        try { RPG.battles.defineDex(DEX, { folder: "battle/ragnamon", addon: "ragnamon" }); dexReady = true; }
        catch (e) { RPG.log("[RagnaMon] battle dex: " + e); }
        return dexReady;
    }
    ensureDex();

    const toID = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const cap = (s) => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
    const STAT_NAMES = { atk: "Attack", def: "Defense", spa: "Sp. Atk", spd: "Sp. Def", spe: "Speed", accuracy: "accuracy", evasion: "evasiveness" };

    // ---------------------------------------------------------------------------------------------
    //  lookups
    // ---------------------------------------------------------------------------------------------
    BT.of = function (p) { let id = p && BY[p.uuid]; return id ? LIST[id] || null : null; };
    BT.byId = function (id) { return LIST[id] || null; };
    BT.isBusy = function (p) { return !!BT.of(p); };
    function players(B) { return B.sides.filter((S) => S.uuid).map((S) => RM.online(S.uuid)).filter(Boolean); }
    /** A battle's message to one of its players, unless that player is already in another battle (a late message of
     *  a battle that ended must not reach the next one's screen). */
    function sendTo(B, p, channel, data) {
        let cur = BY[p.uuid];
        if (cur && cur !== B.id) return;
        RPG.net.send(p, channel, data);
    }
    function sideOf(B, p) { return B.sides.find((S) => S.uuid === p.uuid) || null; }
    function monOf(S, u) { let i = S.byU[u]; return i === undefined ? null : S.mons[i]; }
    function activeMons(S) { return S.act.map((u) => (u ? monOf(S, u) : null)); }
    function alive(m) { return !!m && m.hp > 0; }
    function maxHpOf(S, m) { return S.mhp[m.u] || RM.mon.maxHp(m); }
    // ---- teams. Two sides face each other, except in multi battles (Showdown's "multi" game type): four sides,
    // p1 and p3 against p2 and p4, one active Pokemon each, so each team fills a doubles field (p1 / p2 in the left
    // place, p3 / p4 in the right one). Screens show a multi battle as that doubles field.
    function team(S) { return S.i % 2; }
    function pos(i) { return Math.floor(i / 2); }
    function foesOf(B, S) { return B.sides.filter((X) => team(X) !== team(S)); }
    function foeOf(B, S) { return B.multi ? foesOf(B, S)[0] : B.sides[1 - S.i]; }

    // ---------------------------------------------------------------------------------------------
    //  battle music (Cobblemon's battle themes): each player hears the foes' theme while the battle runs
    // ---------------------------------------------------------------------------------------------
    // Cobblemon's three sound events, empty in the ragnamonpack as in Cobblemon (no tracks ship): a resource pack
    // fills them. pvw: against a wild Pokemon, pvn: against an NPC trainer, pvp: against players.
    const MUSIC_DEFAULT = { wild: "ragnamon:battle.pvw.default", npc: "ragnamon:battle.pvn.default", pvp: "ragnamon:battle.pvp.default" };
    const MUSIC = {};       // player uuid -> the sound event their battle music plays
    BT.MUSIC_DEFAULT = MUSIC_DEFAULT;
    /** A theme id as given (an NPC class, an addon): "" or a sound event, Cobblemon's namespace read as RagnaMon's. */
    function themeId(t) { t = t ? String(t).trim() : ""; return t.replace(/^cobblemon:/, "ragnamon:"); }
    /** The music a player side hears: a foe's own theme (Cobblemon: the opponent's battleTheme), else the configured
     *  event for the kind of foe (battle.music.wild / npc / pvp). */
    function musicFor(B, S) {
        let foes = foesOf(B, S);
        let own = foes.map((F) => F.theme).find(Boolean);
        if (own) return own;
        let kind = foes.some((F) => F.kind === "wild") ? "wild" : foes.some((F) => F.kind === "npc") ? "npc" : "pvp";
        return themeId(RM.cfg("battle.music." + kind, MUSIC_DEFAULT[kind]));
    }
    function musicStart(B, S) {
        if (!S.uuid || !RM.cfg("battle.music.enabled", true)) return;
        let id = musicFor(B, S), p = RM.online(S.uuid);
        if (!id || !p) return;
        // the engine plays it on the MUSIC channel, looping, and keeps the game's own music quiet until it stops
        p.playMusic(id, RM.cfg("battle.music.volume", 1), true);
        MUSIC[S.uuid] = id;
    }
    function musicStop(uuid) {
        if (MUSIC[uuid] === undefined) return;
        delete MUSIC[uuid];
        let p = RM.online(uuid);
        if (p) p.stopMusic();
    }
    /** The battle music event playing for a player now, or null (none, or the battle has ended). */
    BT.musicOf = function (p) { return (p && MUSIC[p.uuid]) || null; };
    function allyOf(B, S) { return B.multi ? B.sides[S.i ^ 2] || null : null; }
    /** The sides of one team in field order (left place first). */
    function field(B, t) { return B.multi ? [B.sides[t], B.sides[t + 2]] : [B.sides[t]]; }
    function won(B, S) { return B.winTeam !== undefined && B.winTeam >= 0 && team(S) === B.winTeam; }
    /** A protocol position or name: "p2a: U" / "p1: U" -> {s, slot, u}. */
    function ref(B, text) {
        let m = /^p([1-4])([a-c]?):\s*(.*)$/.exec(String(text || ""));
        if (!m) return null;
        let s = parseInt(m[1], 10) - 1;
        if (!B.sides[s]) return null;
        return { s: s, slot: m[2] ? LETTERS.indexOf(m[2]) : -1, u: m[3].trim() };
    }
    function refMon(B, r) { return r ? monOf(B.sides[r.s], r.u) : null; }
    /** "45/120 par", "0 fnt" -> {hp, mhp, st}. */
    function cond(text) {
        let parts = String(text || "").split(" "), hp = parts[0].split("/");
        let st = parts[1] || null;
        return { hp: parseInt(hp[0], 10) || 0, mhp: hp[1] ? parseInt(hp[1], 10) : 0, st: st === "fnt" ? null : st, fnt: st === "fnt" };
    }
    function effName(e) { return String(e || "").replace(/^(item|ability|move|condition):\s*/, ""); }
    function moveName(id) { let mv = RM.move(toID(id)); return mv ? mv.n : effName(id); }
    /** "maxlightning" -> "Max Lightning", "gmaxwildfire" -> "G-Max Wildfire" (Max Moves are not in the move list). */
    function maxName(id) { let m = /^(g?max)(.+)$/.exec(String(id)); return m ? (m[1] === "gmax" ? "G-Max " : "Max ") + m[2].charAt(0).toUpperCase() + m[2].slice(1) : String(id); }
    function itemName(id) {
        let k = String(id || "").toLowerCase().replace(/[^a-z0-9]+/g, "_");
        return RM.ITEMS[k] ? RM.ITEMS[k].n : effName(id);
    }
    function typesOf(S, m) { return S.tera[m.u] ? [S.tera[m.u]] : RM.mon.types(m); }

    // ---------------------------------------------------------------------------------------------
    //  teams: party Pokemon as Showdown sets
    // ---------------------------------------------------------------------------------------------
    function toSet(m) {
        let st = {}, iv = {}, ev = {};
        RM.STATS.forEach((s, i) => { iv[s] = m.iv ? m.iv[i] || 0 : 31; ev[s] = m.ev ? m.ev[i] || 0 : 0; });
        let types = RM.mon.types(m);
        st = { hp: Math.max(0, m.hp | 0), status: m.st || "", statusTurns: m.slp || 0, pp: m.mv.map((x) => x.pp) };
        return { name: m.u, uuid: m.u, species: m.fm ? m.sp + m.fm : m.sp, level: m.lv, gender: m.g === "M" || m.g === "F" ? m.g : "",
            shiny: !!m.sh, happiness: m.fr === undefined ? 70 : m.fr, nature: m.mint || m.nat || "hardy", ability: m.ab || "",
            item: m.held || "", moves: m.mv.map((x) => x.id), evs: ev, ivs: iv, teraType: cap(m.tera || types[0] || "normal"), state: st };
    }

    // ---------------------------------------------------------------------------------------------
    //  starting a battle
    // ---------------------------------------------------------------------------------------------
    /**
     * opts: {kind: "wild" | "pvp" | "npc", format: "singles" | "doubles" | "triples", a: side spec, b: side spec,
     *        center: {dim, x, y, z}, rewards}
     * side spec: {player, lead} | {wild: entity} | {npc: entity or null, name, team: [pokemon], ai: "random" | "smart", onEnd,
     *            battleTheme: a sound event the players facing this trainer hear instead of battle.music.npc}
     */
    BT.start = function (opts) {
        if (!ensureDex()) { RPG.log("[RagnaMon] the battle engine is not available in this build"); return null; }
        let format = SLOTS[opts.format] ? opts.format : "singles";
        if (opts.kind === "wild") format = "singles";
        let specs = opts.sides && opts.sides.length === 4 ? opts.sides : [opts.a, opts.b];
        if (format === "multi" && specs.length !== 4) format = "doubles";
        if (format !== "multi" && specs.length !== 2) return null;
        let n = SLOTS[format];
        let B = { id: RM.uid(), kind: opts.kind, format: format, n: n, turn: 0, sides: [], over: false, how: null, winner: -1,
            center: opts.center, events: [], t: 0, busyUntil: 0, lastActivity: Date.now(), rewards: opts.rewards || null,
            weather: null, flushQueued: false, ending: null, lines: [], multi: format === "multi" };
        B.dynamax = !!DYNAMAX_FORMATS[format] && (opts.dynamax !== undefined ? !!opts.dynamax : !!RM.cfg("battle.dynamax", false));
        B.activeOf = function (pp) { return BT.activeOf(pp); };
        let ok = true;
        specs.forEach((spec, i) => {
            let S = { i: i, sid: SIDE_IDS[i], mons: [], byU: {}, act: [], mhp: {}, tera: {}, req: null, pending: {}, sent: false,
                entities: {}, faced: {}, faintedAt: {}, refund: [], fr: [] };
            for (let k = 0; k < n; k++) S.act.push(null);
            if (spec.player) {
                S.kind = "player"; S.uuid = spec.player.uuid; S.name = spec.player.name;
                S.theme = themeId(spec.player.getVar("rm.battleTheme", ""));
                let party = RM.store.party(spec.player).map((m) => JSON.parse(JSON.stringify(m)));
                let lead = spec.lead ? party.findIndex((m) => m.u === spec.lead && m.hp > 0) : -1;
                if (lead > 0) party.unshift(party.splice(lead, 1)[0]);
                S.mons = party;
            } else if (spec.wild) {
                S.kind = "wild"; S.wildEntity = spec.wild.uuid;
                S.theme = themeId(spec.wild.getVar("rm.battleTheme", ""));
                let mon = JSON.parse(JSON.stringify(spec.wild.getVar("rm", null)));
                S.name = "Wild " + RM.mon.name(mon);
                S.mons = [mon];
                S.entities[mon.u] = spec.wild.uuid;
            } else {
                S.kind = "npc"; S.npc = spec.npc ? spec.npc.uuid : null; S.name = spec.name || "Trainer"; S.ai = spec.ai || "smart";
                S.mons = (spec.team || []).filter(Boolean).map((m) => JSON.parse(JSON.stringify(m)));
                S.onEnd = spec.onEnd || null;
                S.at = spec.at || null;
                S.keep = !!spec.keepState;
                S.theme = themeId(spec.battleTheme);
            }
            S.mons.forEach((m, k) => { S.byU[m.u] = k; S.mhp[m.u] = RM.mon.maxHp(m); });
            if (!S.mons.some(alive)) ok = false;
            B.sides.push(S);
        });
        if (!ok) return null;
        B.sides.forEach((S, i) => { let k = 2; while (B.sides.some((X, j) => j < i && X.name === S.name)) S.name = S.name.replace(/ \d+$/, "") + " " + (k++); });
        let wildAi = { seed: [RM.randInt(0, 65535), RM.randInt(0, 65535), RM.randInt(0, 65535), RM.randInt(0, 65535)], mega: 0 };
        let spec = { dex: DEX, format: B.dynamax ? DYNAMAX_FORMATS[format] : FORMATS[format], captureUsesTurn: true, itemUsesTurn: true, players: B.sides.map((S) => {
            let pl = { name: S.name, team: S.mons.map(toSet) };
            if (S.kind === "wild") pl.ai = wildAi;
            else if (S.kind === "npc") pl.ai = (req) => aiChoice(B, S, req);
            return pl;
        }) };
        let b;
        try { b = RPG.battles.create(spec); } catch (e) { RPG.log("[RagnaMon] battle failed to start: " + e); return null; }
        B.b = b;
        LIST[B.id] = B;
        B.sides.forEach((S) => { if (S.uuid) BY[S.uuid] = B.id; });
        if (RM.fire("battleStart", B) === false) { B.how = "cancelled"; cleanup(B); return null; }
        B.sides.forEach((S) => { if (S.kind === "player") musicStart(B, S); });
        b.on("update", (ev) => { (ev.omniscient || []).forEach((l) => B.lines.push(l)); queueFlush(B); });
        b.on("request", (ev) => {
            let S = B.sides[SIDE_IDS.indexOf(ev.side)];
            if (!S || S.kind !== "player") return;
            S.req = ev.wait ? null : ev.request;
            S.pending = {}; S.sent = false;
            // the request knows the side's exact HP, status and the actives' PP: keep the copies in step
            let r = ev.request || {};
            ((r.side && r.side.pokemon) || []).forEach((pk, i) => {
                let rf = ref(B, pk.ident), m = rf ? monOf(S, rf.u) : null;
                if (!m) return;
                let c = cond(pk.condition);
                if (c.mhp) S.mhp[m.u] = c.mhp;
                m.hp = c.fnt ? 0 : c.hp; m.st = c.fnt ? null : c.st;
                let a = r.active && i < B.n ? r.active[i] : null;
                if (a && a.moves) a.moves.forEach((mv) => { let x = m.mv.find((y) => y.id === mv.id); if (x && mv.pp !== undefined) x.pp = Math.min(mv.pp, RM.mon.maxPp(x)); });
            });
            queueFlush(B);
        });
        b.on("error", (ev) => onError(B, ev));
        b.on("end", (ev) => { B.ending = ev; queueFlush(B); });
        let secs = RM.cfg("battle.turnSeconds", 0);
        if (B.kind === "pvp" && secs > 0) b.timer(Math.round(secs * 20) + 200, "default");
        // trainers recall their walking Pokemon; the battlers come out as the battle starts
        B.sides.forEach((S) => { if (S.kind === "player" && RM.out) { let p = RM.online(S.uuid); if (p) RM.out.recall(p, true); } });
        let wild = B.sides.find((S) => S.kind === "wild");
        if (wild) { let e = RPG.world.entityByUuid(wild.wildEntity); if (e) { e.setAI(false); e.addTag("rm_battle"); e.setVar("rm.battle", B.id); } }
        B.sides.forEach((S) => { if (S.uuid) { let p = RM.online(S.uuid); if (p) RM.store.dirty(p); } });
        return B;
    };

    function onError(B, ev) {
        // choices that reach a battle Showdown already ended are moot (and answering them again would loop)
        if (B.over || B.ending || (B.b && B.b.ended)) return;
        let S = B.sides[SIDE_IDS.indexOf(ev.side)];
        if (ev.fatal) {
            RPG.log("[RagnaMon] battle " + B.id + " stopped: " + ev.message);
            B.how = B.how || "cancelled";
            finish(B, null);
            return;
        }
        if (S && S.kind === "npc") { RPG.log("[RagnaMon] battle " + B.id + ": " + ev.message); B.b.choose(S.sid, "default"); return; }
        if (!S || S.kind !== "player") { RPG.log("[RagnaMon] battle " + B.id + ": " + ev.message); return; }
        // a rejected choice: give back an item it used and ask again
        let rp = RM.online(S.uuid);
        S.refund.forEach((id) => { if (rp && rp.getGameMode() !== "creative") rp.giveItem("rm_" + id, 1); });
        S.refund = []; S.fr = [];
        S.pending = {}; S.sent = false;
        let p = RM.online(S.uuid);
        if (p) { RM.msg(p, "&c" + String(ev.message || "").replace(/^\[[^\]]*\]\s*/, "")); sendTo(B, p, "rm_battle", stateFor(B, p)); }
    }

    // ---------------------------------------------------------------------------------------------
    //  events: the log and animation cues, replayed on clients and in the world
    // ---------------------------------------------------------------------------------------------
    /** text: a string or fn(viewerSide) -> string (names read differently for each side). */
    function log(B, text, ticks) { B.events.push({ k: "log", t: B.t, text: text }); B.t += ticks === undefined ? 14 : ticks; }
    function cue(B, ev, ticks) { ev.t = B.t; B.events.push(ev); B.t += ticks || 0; }
    /** A Pokemon's name as one side reads it: "Pikachu", "the wild Pikachu", "the opposing Pikachu". */
    function nm(B, r, v, upper) {
        let m = refMon(B, r);
        let base = m ? RM.mon.name(m) : "?";
        let out = !r || r.s === v || (B.multi && B.sides[v] && team(B.sides[r.s]) === team(B.sides[v])) ? base : (B.sides[r.s].kind === "wild" ? "the wild " : "the opposing ") + base;
        return upper ? cap(out) : out;
    }
    function hpCue(B, r) {
        let S = B.sides[r.s], m = monOf(S, r.u);
        if (m) cue(B, { k: "hp", s: r.s, slot: r.slot, u: r.u, hp: Math.max(0, m.hp), mhp: maxHpOf(S, m) });
    }
    function setHp(B, r, c) {
        let S = B.sides[r.s], m = monOf(S, r.u);
        if (!m) return;
        if (c.mhp) S.mhp[m.u] = c.mhp;
        m.hp = c.fnt ? 0 : c.hp;
        if (!c.fnt) m.st = c.st;
    }

    function queueFlush(B) {
        if (B.flushQueued) return;
        B.flushQueued = true;
        RPG.schedule(1, () => { B.flushQueued = false; if (LIST[B.id]) flush(B); });
    }
    function flush(B) {
        let lines = B.lines; B.lines = [];
        lines.forEach((l) => { try { line(B, l); } catch (e) { RPG.log("[RagnaMon] battle line " + l + ": " + e); } });
        if (B.ending && !B.over) { let ev = B.ending; B.ending = null; finish(B, ev); return; }
        if (B.over) return;
        sendEvents(B);
        B.lastActivity = Date.now();
    }
    /** Sends the queued events (with each player's view of names and HP) and plays the animations in the world. */
    function sendEvents(B) {
        let events = B.events, total = B.t;
        B.events = []; B.t = 0;
        events.forEach((ev) => {
            if (ev.k === "anim" || ev.k === "faint" || ev.k === "fx" || ev.k === "vfx" || ev.k === "afx" || ev.k === "enter" || ev.k === "leave") RPG.schedule(Math.max(1, ev.t), () => playCue(B, ev));
        });
        let screenEvents = events.filter((ev) => ev.k !== "anim" && ev.k !== "fx" && ev.k !== "vfx" && ev.k !== "afx" && ev.k !== "enter" && ev.k !== "leave");
        B.sides.forEach((S) => {
            if (!S.uuid) return;
            let p = RM.online(S.uuid);
            if (!p) return;
            sendTo(B, p, "rm_battle_ev", { id: B.id, events: screenEvents.map((ev) => viewEvent(B, ev, S.i)), state: stateFor(B, p) });
        });
        Object.keys(B.spect || {}).forEach((u) => {
            let p = RM.online(u), v = B.spect[u];
            if (!p || BY[u]) { delete B.spect[u]; return; }
            RPG.net.send(p, "rm_battle_ev", { id: B.id, events: screenEvents.map((ev) => viewEvent(B, ev, v, true)), state: spectatorState(B, v) });
        });
        if (B.center) B.busyUntil = RPG.world.gameTime(B.center.dim) + total;
    }
    /** An event as side v reads it; spectators (spec) see both sides' HP in percent, like the foe's. */
    function viewEvent(B, ev, v, spec) {
        let o = {};
        Object.keys(ev).forEach((k) => { o[k] = ev[k]; });
        if (typeof o.text === "function") o.text = o.text(v);
        if (o.k === "hp" && (o.s !== v || spec)) { o.hp = Math.ceil(Math.max(0, o.hp) / Math.max(1, o.mhp) * 100); o.mhp = 100; o.pct = true; }
        if (o.k === "switch" && (o.s !== v || spec) && o.mon) o.mon = foeView(o.mon);
        // a multi battle reads as a doubles field: the side becomes its team, the slot its place
        if (B.multi && o.s !== undefined && o.s !== null) { o.slot = pos(o.s); o.s = o.s % 2; }
        return o;
    }

    // ---------------------------------------------------------------------------------------------
    //  the protocol: one omniscient line at a time
    // ---------------------------------------------------------------------------------------------
    function line(B, l) {
        if (!l || l.charAt(0) !== "|") return;
        let parts = l.split("|").slice(1);
        let cmd = parts[0], args = [], kw = {};
        parts.slice(1).forEach((a) => {
            let m = /^\[(\w+)\]\s*(.*)$/.exec(a);
            if (m) kw[m[1]] = m[2] === "" ? true : m[2];
            else args.push(a);
        });
        let h = HANDLERS[cmd];
        if (h) h(B, args, kw);
    }

    const WEATHER_START = { RainDance: "It started to rain!", SunnyDay: "The sunlight turned harsh!", Sandstorm: "A sandstorm kicked up!",
        Snowscape: "It started to snow!", Snow: "It started to snow!", Hail: "It started to hail!", DesolateLand: "The sunlight turned extremely harsh!",
        PrimordialSea: "A heavy rain began to fall!", DeltaStream: "Mysterious strong winds are protecting Flying-type Pokemon!" };
    const WEATHER_UPKEEP = { RainDance: "Rain continues to fall.", SunnyDay: "The sunlight is strong.", Sandstorm: "The sandstorm is raging.",
        Snowscape: "Snow continues to fall.", Snow: "Snow continues to fall.", Hail: "The hail is crashing down." };
    const WEATHER_END = { RainDance: "The rain stopped.", SunnyDay: "The harsh sunlight faded.", Sandstorm: "The sandstorm subsided.",
        Snowscape: "The snow stopped.", Snow: "The snow stopped.", Hail: "The hail stopped.", DesolateLand: "The extremely harsh sunlight faded!",
        PrimordialSea: "The heavy rain has lifted!", DeltaStream: "The mysterious strong winds have dissipated!" };
    const WEATHER_KEY = { RainDance: "rain", SunnyDay: "sun", Sandstorm: "sand", Snowscape: "snow", Snow: "snow", Hail: "snow", DesolateLand: "sun", PrimordialSea: "rain" };
    const STATUS_START = { brn: " was burned!", par: " is paralyzed! It may be unable to move!", psn: " was poisoned!", tox: " was badly poisoned!", slp: " fell asleep!", frz: " was frozen solid!" };
    const STATUS_END = { brn: "'s burn was healed.", par: " was cured of paralysis.", psn: " was cured of its poisoning.", tox: " was cured of its poisoning.", slp: " woke up!", frz: " thawed out!" };
    const DAMAGE_FROM = { psn: " was hurt by poison!", tox: " was hurt by poison!", brn: " was hurt by its burn!", Recoil: " was damaged by the recoil!",
        confusion: " hurt itself in its confusion!", Sandstorm: " is buffeted by the sandstorm!", Hail: " is buffeted by the hail!",
        "Stealth Rock": "Pointed stones dug into ", Spikes: " is hurt by the spikes!", "Leech Seed": "'s health is sapped by Leech Seed!",
        Curse: " is afflicted by the curse!", Nightmare: " is locked in a nightmare!", "Salt Cure": " is being salt cured!",
        "Life Orb": " lost some of its HP!", "Black Sludge": " is hurt by its Black Sludge!", "Sticky Barb": " is hurt by its Sticky Barb!",
        "Solar Power": " lost some of its HP!", "Dry Skin": " lost some of its HP!", "Bad Dreams": " is tormented!", "Rocky Helmet": " was hurt by the Rocky Helmet!" };
    const CANT = { slp: " is fast asleep.", par: " is paralyzed! It can't move!", frz: " is frozen solid!", flinch: " flinched and couldn't move!",
        recharge: " must recharge!", Truant: " is loafing around!", nopp: " has no PP left for this move!", "Focus Punch": " lost its focus and couldn't move!" };
    const START = { confusion: " became confused!", Substitute: " put in a substitute!", "Leech Seed": " was seeded!", Encore: " must do an encore!",
        Taunt: " fell for the taunt!", Yawn: " grew drowsy!", "Focus Energy": " is getting pumped!", Torment: " was subjected to torment!",
        "Magnet Rise": " levitated with electromagnetism!", Charge: " began charging power!", Curse: " cut its own HP and put a curse on its target!",
        Ingrain: " planted its roots!", "Aqua Ring": " surrounded itself with a veil of water!", Nightmare: " began having a nightmare!",
        perish3: "'s perish count fell to 3.", perish2: "'s perish count fell to 2.", perish1: "'s perish count fell to 1.", perish0: "'s perish count fell to 0.",
        Stockpile: " stockpiled!", "Salt Cure": " is being salt cured!", Bide: " is storing energy!", Autotomize: " became nimble!",
        "Smack Down": " fell straight down!", "Heal Block": " was prevented from healing!", Embargo: " can't use items anymore!", "Slow Start": " can't get it going!" };
    const END = { confusion: " snapped out of its confusion!", Substitute: "'s substitute faded!", Encore: "'s encore ended!", Taunt: " shook off the taunt!",
        "Magnet Rise": "'s electromagnetism wore off!", "Leech Seed": " was freed from Leech Seed!", Disable: "'s move is no longer disabled!",
        "Heal Block": "'s Heal Block wore off!", Embargo: " can use items again!", "Slow Start": " finally got its act together!", "Salt Cure": " is no longer being salt cured." };
    const SIDE_START = { Reflect: "Reflect made {team} stronger against physical moves!", "Light Screen": "Light Screen made {team} stronger against special moves!",
        "Aurora Veil": "Aurora Veil made {team} stronger against physical and special moves!", Tailwind: "The Tailwind blew from behind {team}!",
        Spikes: "Spikes were scattered on the ground all around {team}!", "Toxic Spikes": "Poison spikes were scattered on the ground all around {team}!",
        "Stealth Rock": "Pointed stones float in the air around {team}!", "Sticky Web": "A sticky web has been laid out on the ground around {team}!",
        Safeguard: "{Team} cloaked itself in a mystical veil!", Mist: "{Team} became shrouded in mist!", "Lucky Chant": "Lucky Chant shielded {team} from critical hits!" };
    const SIDE_END = { Reflect: "{Team}'s Reflect wore off!", "Light Screen": "{Team}'s Light Screen wore off!", "Aurora Veil": "{Team}'s Aurora Veil wore off!",
        Tailwind: "{Team}'s Tailwind petered out!", Spikes: "The spikes disappeared from the ground around {team}!", "Toxic Spikes": "The poison spikes disappeared from the ground around {team}!",
        "Stealth Rock": "The pointed stones disappeared from around {team}!", "Sticky Web": "The sticky web has disappeared from the ground around {team}!",
        Safeguard: "{Team} is no longer protected by Safeguard!", Mist: "{Team} is no longer protected by mist!" };
    const FIELD_START = { "Electric Terrain": "An electric current ran across the battlefield!", "Grassy Terrain": "Grass grew to cover the battlefield!",
        "Misty Terrain": "Mist swirled around the battlefield!", "Psychic Terrain": "The battlefield got weird!", "Trick Room": "The dimensions were twisted!",
        Gravity: "Gravity intensified!", "Magic Room": "It created a bizarre area in which Pokemon's held items lose their effects!",
        "Wonder Room": "It created a bizarre area in which Defense and Sp. Def stats are swapped!", "Mud Sport": "Electricity's power was weakened!", "Water Sport": "Fire's power was weakened!" };
    const FIELD_END = { "Electric Terrain": "The electricity disappeared from the battlefield.", "Grassy Terrain": "The grass disappeared from the battlefield.",
        "Misty Terrain": "The mist disappeared from the battlefield.", "Psychic Terrain": "The weirdness disappeared from the battlefield!",
        "Trick Room": "The twisted dimensions returned to normal!", Gravity: "Gravity returned to normal!", "Magic Room": "Magic Room wore off, and held items' effects returned to normal!",
        "Wonder Room": "Wonder Room wore off, and Defense and Sp. Def stats returned to normal!" };
    const PREPARE = { "Solar Beam": " absorbed light!", "Solar Blade": " absorbed light!", Fly: " flew up high!", Dig: " burrowed its way under the ground!",
        Dive: " hid underwater!", Bounce: " sprang up!", "Phantom Force": " vanished instantly!", "Shadow Force": " vanished instantly!",
        "Skull Bash": " tucked in its head!", "Sky Attack": " became cloaked in a harsh light!", "Razor Wind": " whipped up a whirlwind!",
        "Freeze Shock": " became cloaked in a freezing light!", "Ice Burn": " became cloaked in freezing air!", "Meteor Beam": " is overflowing with space power!", "Electro Shot": " absorbed electricity!" };
    const SINGLETURN = { Protect: " protected itself!", Detect: " protected itself!", "King's Shield": " protected itself!", "Spiky Shield": " protected itself!",
        "Baneful Bunker": " protected itself!", "Silk Trap": " protected itself!", "Burning Bulwark": " protected itself!", Endure: " braced itself!",
        "Focus Punch": " is tightening its focus!", "Follow Me": " became the center of attention!", "Rage Powder": " became the center of attention!",
        "Magic Coat": " shrouded itself with Magic Coat!", Snatch: " waits for a target to make a move!", "Beak Blast": " started heating up its beak!",
        "Shell Trap": " set a shell trap!", Roost: " landed on the ground!" };

    function teamWord(B, s, v, upper) { let t = s === v || (B.multi && s % 2 === v % 2) ? "your team" : "the opposing team"; return upper ? cap(t) : t; }
    function sideFromText(B, text) { let m = /^p([1-4])/.exec(String(text || "")); return m ? parseInt(m[1], 10) - 1 : 0; }

    const HANDLERS = {
        "switch": (B, a) => switchIn(B, a, false),
        "drag": (B, a) => switchIn(B, a, true),
        "replace": (B, a) => switchIn(B, a, false),
        "move": (B, a, kw) => {
            let r = ref(B, a[0]), t = ref(B, a[2]);
            if (!r) return;
            let S = B.sides[r.s], m = monOf(S, r.u), id = toID(a[1]), mv = RM.move(id) || {};
            log(B, (v) => nm(B, r, v, true) + " used " + (mv.n || a[1]) + "!", 4);
            if (kw.still === undefined) {
                // every target of a spread move (Earthquake, Surf...) for the visuals
                let tl = (kw.spread && kw.spread !== true ? String(kw.spread).split(",").map((x) => ref(B, x)) : [t]).filter(Boolean);
                let ev = { k: "anim", s: r.s, u: r.u, a: mv.c === "P" ? "physical" : mv.c === "S" ? "special" : "status", type: mv.t, ts: t ? t.s : null, tu: t ? t.u : null,
                    move: id, tl: tl.map((x) => [x.s, x.u]), miss: !!kw.miss };
                let ticks = 14;
                if (afxOn()) {
                    // Cobblemon's timeline for the move; the battle goes on when it ends (41_rm_actionfx.js)
                    ev.afx = RM.afx.effectFor(id, m ? m.sp : null);
                    ev.hurt = []; ev.fnt = []; ev.hits = 1; ev.failed = false;
                    let stub = (i) => ({ entityId: -1 - i, onGround: true, isAlive: () => true });
                    let plan = RM.afx.plan(ev.afx, { users: [stub(0)], targets: tl.map((x, i) => stub(i + 1)), move: afxMove(id, mv),
                        missed: kw.miss ? tl.map((x, i) => -2 - i) : [], hurt: kw.miss ? [] : tl.map((x, i) => -2 - i), hitCount: 1 });
                    ticks = Math.max(4, RM.afx.ticks(plan.dur));
                }
                B.lastMove = ev;
                cue(B, ev, ticks);
            }
            if (kw.miss && t) log(B, (v) => nm(B, t, v, true) + " avoided the attack!");
            if (m) RM.fire("moveUsed", B, { mon: m, side: S }, id);
        },
        "-damage": (B, a, kw) => {
            let r = ref(B, a[0]);
            if (!r) return;
            setHp(B, r, cond(a[1]));
            if (!kw.from && afxOn()) {
                // the move's own timeline shows the hit (Cobblemon plays nothing more for move damage)
                if (B.lastMove && B.lastMove.hurt) B.lastMove.hurt.push([r.s, r.u]);
            } else if (!kw.from) cue(B, { k: "anim", s: r.s, u: r.u, a: "hurt" });
            if (kw.from && afxOn()) {
                // effect damage: the status's timeline, else damage_<effect>, else generic_damage (Cobblemon's DamageInstruction)
                let fid = toID(effName(kw.from)), m0 = refMon(B, r);
                let st = RM.afx.STATUS[fid === "psn" && m0 && m0.st === "tox" ? "tox" : fid];
                let id = st && RM.afx.has(st) ? st : RM.afx.has("damage_" + fid) ? "damage_" + fid : "generic_damage";
                afxCue(B, r, id);
            }
            hpCue(B, r);
            B.t += 10;
            let from = kw.from ? effName(kw.from) : null;
            if (!from) return;
            let of = kw.of ? ref(B, kw.of) : null;
            if (/^(ability|item):/.test(kw.from) && of && of.s !== r.s && DAMAGE_FROM[from] === undefined) {
                log(B, (v) => nm(B, r, v, true) + " was hurt by " + nm(B, of, v, false) + "'s " + from + "!");
            } else if (from === "Stealth Rock") log(B, (v) => "Pointed stones dug into " + nm(B, r, v, false) + "!");
            else if (DAMAGE_FROM[from]) log(B, (v) => nm(B, r, v, true) + DAMAGE_FROM[from]);
            else if (kw.from.indexOf("item:") === 0) log(B, (v) => nm(B, r, v, true) + " was hurt by its " + from + "!");
            else log(B, (v) => nm(B, r, v, true) + " was hurt by " + from + "!");
        },
        "-heal": (B, a, kw) => {
            let r = ref(B, a[0]);
            if (!r) return;
            setHp(B, r, cond(a[1]));
            cue(B, { k: "vfx", s: r.s, u: r.u, fx: "heal" });
            hpCue(B, r);
            B.t += 8;
            let from = kw.from ? effName(kw.from) : null;
            if (kw.silent || (kw.from && /bagitem/.test(kw.from))) return;
            if (from === "drain") { let of = kw.of ? ref(B, kw.of) : null; log(B, (v) => (of ? nm(B, of, v, true) : "The target") + " had its energy drained!"); }
            else if (kw.from && kw.from.indexOf("item:") === 0) log(B, (v) => nm(B, r, v, true) + " restored a little HP using its " + itemName(from) + "!");
            else if (kw.from && kw.from.indexOf("ability:") === 0) log(B, (v) => nm(B, r, v, true) + " restored HP using its " + from + "!");
            else if (from === "Ingrain") log(B, (v) => nm(B, r, v, true) + " absorbed nutrients with its roots!");
            else if (from === "Aqua Ring") log(B, (v) => "A veil of water restored " + nm(B, r, v, false) + "'s HP!");
            else if (from === "Grassy Terrain") log(B, (v) => nm(B, r, v, true) + "'s HP was restored.");
            else if (kw.wisher) log(B, (v) => kw.wisher + "'s wish came true!");
            else log(B, (v) => nm(B, r, v, true) + "'s HP was restored.");
        },
        "-sethp": (B, a) => { let r = ref(B, a[0]); if (r) { setHp(B, r, cond(a[1])); hpCue(B, r); B.t += 8; } },
        "faint": (B, a) => {
            let r = ref(B, a[0]);
            if (!r) return;
            let S = B.sides[r.s], m = monOf(S, r.u);
            if (m) { m.hp = 0; m.st = null; m.slp = 0; S.faintedAt[m.u] = B.turn; }
            if (B.lastMove && B.lastMove.fnt) B.lastMove.fnt.push([r.s, r.u]);
            log(B, (v) => nm(B, r, v, true) + " fainted!", 2);
            cue(B, { k: "faint", s: r.s, slot: r.slot, u: r.u }, 22);
            if (m) RM.fire("faint", B, { mon: m, side: S });
        },
        "-status": (B, a, kw) => {
            let r = ref(B, a[0]), m = refMon(B, r);
            if (!m) return;
            m.st = a[1];
            cue(B, { k: "status", s: r.s, slot: r.slot, u: r.u, st: a[1] });
            cue(B, { k: "vfx", s: r.s, u: r.u, fx: "status", st: a[1] });
            if (kw.from && kw.from.indexOf("item:") === 0) log(B, (v) => nm(B, r, v, true) + (STATUS_START[a[1]] || " is " + a[1] + "!").replace("!", "") + " by the " + effName(kw.from) + "!");
            else if (a[1] === "slp" && kw.from === "move: Rest") log(B, (v) => nm(B, r, v, true) + " slept and became healthy!");
            else log(B, (v) => nm(B, r, v, true) + (STATUS_START[a[1]] || " is now " + a[1] + "."));
        },
        "-curestatus": (B, a, kw) => {
            let r = ref(B, a[0]), m = refMon(B, r);
            if (!m) return;
            m.st = null; m.slp = 0;
            cue(B, { k: "status", s: r.s, slot: r.slot, u: r.u, st: null });
            if (kw.silent) return;
            if (kw.from && kw.from.indexOf("ability:") === 0) log(B, (v) => "[" + nm(B, r, v, true) + "'s " + effName(kw.from) + "]");
            log(B, (v) => nm(B, r, v, true) + (STATUS_END[a[1]] || " was cured."));
        },
        "-cureteam": (B, a) => { let s = sideFromText(B, a[0]); B.sides[s].mons.forEach((m) => { m.st = null; }); log(B, "The team was cured of its status problems."); },
        "-boost": (B, a, kw) => boostLine(B, a, kw, 1),
        "-unboost": (B, a, kw) => boostLine(B, a, kw, -1),
        "-setboost": (B, a, kw) => { let r = ref(B, a[0]); if (r && kw.from === "move: Belly Drum") log(B, (v) => nm(B, r, v, true) + " cut its own HP and maximized its Attack!"); },
        "-clearallboost": (B) => log(B, "All stat changes were eliminated!"),
        "-clearboost": (B, a) => { let r = ref(B, a[0]); if (r) log(B, (v) => nm(B, r, v, true) + "'s stat changes were removed!"); },
        "-clearnegativeboost": (B, a) => { let r = ref(B, a[0]); if (r) log(B, (v) => nm(B, r, v, true) + "'s lowered stats returned to normal!"); },
        "-invertboost": (B, a) => { let r = ref(B, a[0]); if (r) log(B, (v) => nm(B, r, v, true) + "'s stat changes were inverted!"); },
        "-weather": (B, a, kw) => {
            let w = a[0];
            if (w === "none") { if (B.weatherId && WEATHER_END[B.weatherId]) log(B, WEATHER_END[B.weatherId]); B.weather = null; B.weatherId = null; cue(B, { k: "vfx", fx: "weather", w: null }); return; }
            if (kw.upkeep) { if (WEATHER_UPKEEP[w]) log(B, WEATHER_UPKEEP[w], 10); return; }
            B.weather = WEATHER_KEY[w] || null; B.weatherId = w;
            cue(B, { k: "vfx", fx: "weather", w: B.weather });
            if (kw.from && kw.from.indexOf("ability:") === 0 && kw.of) { let of = ref(B, kw.of); log(B, (v) => "[" + nm(B, of, v, true) + "'s " + effName(kw.from) + "]", 6); }
            log(B, WEATHER_START[w] || "The weather changed.");
        },
        "-fieldstart": (B, a) => { let e = effName(a[0]); log(B, FIELD_START[e] || e + " started!"); cue(B, { k: "vfx", fx: "field", f: toID(e), on: true }); },
        "-fieldend": (B, a) => { let e = effName(a[0]); log(B, FIELD_END[e] || e + " ended."); cue(B, { k: "vfx", fx: "field", f: toID(e), on: false }); },
        "-sidestart": (B, a) => { let s = sideFromText(B, a[0]), e = effName(a[1]); log(B, (v) => fillTeam(SIDE_START[e] || e + " started on {team}!", B, s, v)); },
        "-sideend": (B, a) => { let s = sideFromText(B, a[0]), e = effName(a[1]); log(B, (v) => fillTeam(SIDE_END[e] || e + " ended on {team}!", B, s, v)); },
        "-crit": (B) => log(B, "A critical hit!", 10),
        "-supereffective": (B) => log(B, "It's super effective!", 10),
        "-resisted": (B) => log(B, "It's not very effective...", 10),
        "-immune": (B, a, kw) => {
            let r = ref(B, a[0]);
            if (!r) return;
            if (kw.from && kw.from.indexOf("ability:") === 0) log(B, (v) => "[" + nm(B, r, v, true) + "'s " + effName(kw.from) + "]", 6);
            if (kw.ohko) log(B, (v) => nm(B, r, v, true) + " is unaffected!");
            else log(B, (v) => "It doesn't affect " + nm(B, r, v, false) + "...");
        },
        "-miss": (B, a) => { let t = ref(B, a[1]); log(B, t ? (v) => nm(B, t, v, true) + " avoided the attack!" : "The attack missed!"); },
        "-fail": (B, a, kw) => {
            let r = ref(B, a[0]);
            if (B.lastMove) B.lastMove.failed = true;
            if (kw.from && kw.from.indexOf("ability:") === 0 && r) log(B, (v) => "[" + nm(B, r, v, true) + "'s " + effName(kw.from) + "]", 6);
            if (a[1] === "unboost" && r) log(B, (v) => nm(B, r, v, true) + "'s stats were not lowered!");
            else if (a[1] === "tox" || a[1] === "psn" || a[1] === "brn" || a[1] === "par" || a[1] === "slp" || a[1] === "frz") log(B, (v) => nm(B, r, v, true) + " is already " + ({ tox: "poisoned", psn: "poisoned", brn: "burned", par: "paralyzed", slp: "asleep", frz: "frozen" }[a[1]]) + "!");
            else log(B, "But it failed!");
        },
        "-notarget": (B) => log(B, "But there was no target..."),
        "-nothing": (B) => log(B, "But nothing happened!"),
        "-hitcount": (B, a) => (B.lastMove ? (B.lastMove.hits = parseInt(a[1], 10) || 1) : 0, log(B, a[1] === "1" ? "The Pokemon was hit 1 time!" : "The Pokemon was hit " + a[1] + " times!")),
        "-ohko": (B) => log(B, "It's a one-hit KO!"),
        "cant": (B, a) => {
            let r = ref(B, a[0]);
            if (!r) return;
            let why = effName(a[1]);
            if (afxOn()) { let st = RM.afx.STATUS[toID(why)]; if (st) afxCue(B, r, st); }
            if (CANT[why]) log(B, (v) => nm(B, r, v, true) + CANT[why]);
            else if (why === "Disable" || why === "Taunt" || why === "Imprison" || why === "Heal Block" || why === "Throat Chop" || why === "Gravity" || why === "Choice Lock")
                log(B, (v) => nm(B, r, v, true) + " can't use " + (a[2] ? moveName(a[2]) : "that move") + "!");
            else log(B, (v) => nm(B, r, v, true) + " can't move!");
        },
        "-start": (B, a, kw) => {
            let r = ref(B, a[0]);
            if (!r) return;
            let e = effName(a[1]);
            if (e === "Dynamax") { log(B, (v) => nm(B, r, v, true) + (a[2] === "Gmax" ? " Gigantamaxed!" : " Dynamaxed!"), 20); cue(B, { k: "vfx", s: r.s, u: r.u, fx: "mega" }); return; }
            if (e === "typechange") { log(B, (v) => nm(B, r, v, true) + " transformed into the " + a[2] + " type!"); return; }
            if (e === "Disable") { log(B, (v) => nm(B, r, v, true) + "'s " + moveName(a[2]) + " was disabled!"); return; }
            if (kw.fatigue) { log(B, (v) => nm(B, r, v, true) + " became confused due to fatigue!"); return; }
            if (/^perish/.test(e) && !kw.silent) { log(B, (v) => nm(B, r, v, true) + START[e]); return; }
            if (START[e] && !kw.silent) log(B, (v) => nm(B, r, v, true) + START[e]);
        },
        "-end": (B, a, kw) => { let r = ref(B, a[0]), e = effName(a[1]); if (r && e === "Dynamax") { log(B, (v) => nm(B, r, v, true) + " returned to its normal size!"); return; } if (r && END[e] && !kw.silent) log(B, (v) => nm(B, r, v, true) + END[e]); },
        "-ability": (B, a, kw) => {
            let r = ref(B, a[0]);
            if (!r || kw.silent) return;
            log(B, (v) => "[" + nm(B, r, v, true) + "'s " + effName(a[1]) + "]", 10);
            if (effName(a[1]) === "Pressure") log(B, (v) => nm(B, r, v, true) + " is exerting its pressure!");
            else if (effName(a[1]) === "Mold Breaker") log(B, (v) => nm(B, r, v, true) + " breaks the mold!");
        },
        "-item": (B, a, kw) => {
            let r = ref(B, a[0]);
            if (!r) return;
            let it = itemName(a[1]);
            if (kw.from && /Frisk/.test(kw.from) && kw.of) { let of = ref(B, kw.of); log(B, (v) => nm(B, of, v, true) + " frisked " + nm(B, r, v, false) + " and found its " + it + "!"); }
            else if (kw.from && /Trick|Switcheroo|Thief|Covet|Bestow|Magician|Pickpocket/.test(kw.from)) log(B, (v) => nm(B, r, v, true) + " obtained one " + it + ".");
            else if (it === "Air Balloon") log(B, (v) => nm(B, r, v, true) + " floats in the air with its Air Balloon!");
        },
        "-enditem": (B, a, kw) => {
            let r = ref(B, a[0]);
            if (!r || kw.silent) return;
            let it = itemName(a[1]);
            if (kw.eat) log(B, (v) => nm(B, r, v, true) + " ate its " + it + "!");
            else if (it === "Air Balloon") log(B, (v) => nm(B, r, v, true) + "'s Air Balloon popped!");
            else if (kw.weaken) log(B, (v) => "The " + it + " weakened the damage to " + nm(B, r, v, false) + "!");
            else if (kw.from && /Knock Off/.test(kw.from) && kw.of) { let of = ref(B, kw.of); log(B, (v) => nm(B, of, v, true) + " knocked off " + nm(B, r, v, false) + "'s " + it + "!"); }
            else if (kw.from && /stealeat|Bug Bite|Pluck/.test(kw.from) && kw.of) { let of = ref(B, kw.of); log(B, (v) => nm(B, of, v, true) + " stole and ate its target's " + it + "!"); }
            else if (it === "Focus Sash" || it === "Focus Band") log(B, (v) => nm(B, r, v, true) + " hung on using its " + it + "!");
            else if (/Herb$/.test(it)) log(B, (v) => nm(B, r, v, true) + " used its " + it + "!");
            else if (/Gem$/.test(it)) log(B, (v) => "The " + it + " strengthened " + nm(B, r, v, false) + "'s power!");
            else if (!kw.from) log(B, (v) => nm(B, r, v, true) + "'s " + it + " was used up.");
        },
        "-activate": (B, a, kw) => {
            let r = ref(B, a[0]), e = effName(a[1]);
            if (!r) return;
            if (afxOn()) { let st = RM.afx.STATUS[toID(e)]; afxCue(B, r, st || "activate_" + toID(e)); }
            if (e === "Protect" || e === "Detect" || e === "King's Shield" || e === "Spiky Shield" || e === "Baneful Bunker" || e === "Silk Trap" || e === "Burning Bulwark") log(B, (v) => nm(B, r, v, true) + " protected itself!");
            else if (e === "confusion") log(B, (v) => nm(B, r, v, true) + " is confused!", 10);
            else if (e === "Substitute") log(B, (v) => "The substitute took damage for " + nm(B, r, v, false) + "!");
            else if (e === "Endure" || e === "Sturdy") log(B, (v) => nm(B, r, v, true) + " endured the hit!");
            else if (e === "Destiny Bond") log(B, (v) => nm(B, r, v, true) + " took its attacker down with it!");
            else if (e === "Trick" || e === "Switcheroo") log(B, (v) => nm(B, r, v, true) + " switched items with its target!");
            else if (e === "Attract") log(B, (v) => nm(B, r, v, true) + " is in love!", 10);
            else if (e === "Mummy" || e === "Wandering Spirit" || e === "Lingering Aroma") { /* the -ability line names the change */ }
        },
        "-singleturn": (B, a) => { let r = ref(B, a[0]), e = effName(a[1]); if (r && SINGLETURN[e]) log(B, (v) => nm(B, r, v, true) + SINGLETURN[e]); },
        "-singlemove": (B, a) => {
            let r = ref(B, a[0]), e = effName(a[1]);
            if (!r) return;
            if (e === "Destiny Bond") log(B, (v) => nm(B, r, v, true) + " is hoping to take its attacker down with it!");
            else if (e === "Grudge") log(B, (v) => nm(B, r, v, true) + " wants its target to bear a grudge!");
        },
        "-prepare": (B, a) => { let r = ref(B, a[0]), e = effName(a[1]); if (r) log(B, (v) => nm(B, r, v, true) + (PREPARE[e] || " is preparing " + e + "!")); },
        "-transform": (B, a) => { let r = ref(B, a[0]), t = ref(B, a[1]); if (r && t) log(B, (v) => nm(B, r, v, true) + " transformed into " + nm(B, t, v, false) + "!"); },
        "-zpower": (B, a) => { let r = ref(B, a[0]); if (r) { log(B, (v) => nm(B, r, v, true) + " surrounded itself with its Z-Power!"); cue(B, { k: "vfx", s: r.s, u: r.u, fx: "mega" }); } },
        "-zbroken": (B, a) => { let r = ref(B, a[0]); if (r) log(B, (v) => nm(B, r, v, true) + " couldn't fully protect itself and got hurt!"); },
        "-mega": (B, a) => { let r = ref(B, a[0]); if (r) log(B, (v) => nm(B, r, v, true) + "'s " + itemName(a[2]) + " is reacting to the Key Stone!"); },
        "detailschange": (B, a) => { let r = ref(B, a[0]); if (r && /-Mega/.test(a[1])) { log(B, (v) => nm(B, r, v, true) + " has Mega Evolved into " + a[1].split(",")[0] + "!"); cue(B, { k: "vfx", s: r.s, u: r.u, fx: "mega" }); } },
        "-terastallize": (B, a) => {
            let r = ref(B, a[0]), m = refMon(B, r);
            if (!r) return;
            if (m) B.sides[r.s].tera[m.u] = toID(a[1]);
            cue(B, { k: "tera", s: r.s, slot: r.slot, u: r.u, type: toID(a[1]) });
            cue(B, { k: "vfx", s: r.s, u: r.u, fx: "tera", type: toID(a[1]) });
            log(B, (v) => nm(B, r, v, true) + " has Terastallized into the " + a[1] + " type!", 20);
        },
        "-message": (B, a) => log(B, a[0]),
        "message": (B, a) => log(B, a[0]),
        "turn": (B, a) => {
            B.turn = parseInt(a[0], 10) || B.turn + 1;
            // Cobblemon's facedOpponents: every standing active Pokemon has faced the standing foes at the start of a turn
            B.sides.forEach((S) => {
                activeMons(S).forEach((m) => {
                    if (!alive(m)) return;
                    let f = S.faced[m.u] || (S.faced[m.u] = {});
                    foesOf(B, S).forEach((foe) => activeMons(foe).forEach((o) => { if (alive(o)) f[o.u] = true; }));
                });
            });
            RM.fire("turnEnd", B);
            cue(B, { k: "turn", n: B.turn });
        },
        "capture": (B, a) => {
            let r = ref(B, a[0]);
            if (!r) return;
            cue(B, { k: "vfx", s: r.s, u: r.u, fx: "caught" });
            log(B, (v) => "Gotcha! " + nm(B, r, v, false).replace(/^the wild /, "") + " was caught!", 16);
        },
        "capturefail": (B, a) => {
            let shakes = parseInt(a[1], 10) || 0, cr = ref(B, a[0]);
            if (cr) cue(B, { k: "vfx", s: cr.s, u: cr.u, fx: "breakfree" });
            log(B, ["Oh no! The Pokemon broke free!", "Aww! It appeared to be caught!", "Argh! Almost had it!", "Gah! It was so close, too!"][Math.min(3, shakes)], 12);
        },
        "bagitem": (B, a) => {
            let r = ref(B, a[0]);
            if (!r) return;
            let S = B.sides[r.s], id = S.refund.length ? S.refund.shift() : null, it = id ? RM.items.name(id) : effName(a[1]);
            let fr = S.fr.length ? S.fr.shift() : null;
            if (fr && fr.d) { let fm = monOf(S, fr.u); if (fm) RM.mon.friendship(fm, fr.d); }
            log(B, (v) => (r.s === v ? "You" : S.name) + " used " + it + " on " + nm(B, r, v, false) + "!", 16);
        },
        "win": () => {},
        "tie": (B) => { if (B.how !== "fled") log(B, "The battle ended in a tie."); }
    };

    function fillTeam(t, B, s, v) { return t.replace("{team}", teamWord(B, s, v, false)).replace("{Team}", teamWord(B, s, v, true)); }
    function boostLine(B, a, kw, sign) {
        let r = ref(B, a[0]);
        if (!r || kw.silent) return;
        let amount = parseInt(a[2], 10) || 0, stat = STAT_NAMES[a[1]] || a[1];
        if (kw.from && kw.from.indexOf("item:") === 0) log(B, (v) => "The " + effName(kw.from) + " " + (sign > 0 ? "raised" : "lowered") + " " + nm(B, r, v, false) + "'s " + stat + "!");
        else if (amount === 0) log(B, (v) => nm(B, r, v, true) + "'s " + stat + " won't go any " + (sign > 0 ? "higher" : "lower") + "!");
        else log(B, (v) => nm(B, r, v, true) + "'s " + stat + " " + (sign > 0 ? ["rose!", "rose sharply!", "rose drastically!"] : ["fell!", "harshly fell!", "severely fell!"])[Math.min(2, amount - 1)]);
        cue(B, { k: "vfx", s: r.s, u: r.u, fx: sign > 0 ? "boost" : "unboost", stat: a[1], n: amount });
        if (amount !== 0 && afxOn()) afxCue(B, r, sign > 0 ? "boost" : "unboost");
    }
    /** Whether battles play Cobblemon's action effects (41_rm_actionfx.js) rather than the simple visuals alone. */
    function afxOn() { return !!(RM.afx && RM.afx.ready && RM.cfg("battle.actionEffects", true)); }
    /** Cobblemon's move fields for MoLang (q.move.name, type, damage_category). */
    function afxMove(id, mv) { return { name: id, type: mv.t || "normal", damage_category: mv.c === "P" ? "physical" : mv.c === "S" ? "special" : "status" }; }
    /** A timeline on one Pokemon (status, stat change, effect damage); the battle waits until it releases its hold. */
    function afxCue(B, r, id) {
        if (!RM.afx.has(id)) return;
        let plan = RM.afx.plan(id, { users: [{ entityId: -1, onGround: true, isAlive: () => true }], targets: [], move: {} });
        cue(B, { k: "afx", s: r.s, u: r.u, id: id }, RM.afx.ticks(plan.hold));
    }

    function switchIn(B, a, dragged) {
        let r = ref(B, a[0]);
        if (!r || r.slot < 0) return;
        let S = B.sides[r.s], m = monOf(S, r.u);
        if (!m) return;
        let c = cond(a[2]);
        setHp(B, r, c);
        let out = S.act[r.slot] ? monOf(S, S.act[r.slot]) : null;
        if (out && out.u !== m.u) {
            if (alive(out) && !dragged) log(B, (v) => (S.i === v ? RM.mon.name(out) + ", come back!" : S.name + " withdrew " + RM.mon.name(out) + "!"), 8);
            cue(B, { k: "leave", s: r.s, u: out.u }, 4);
        }
        S.act[r.slot] = m.u;
        if (S.kind === "wild" && B.turn === 0) B.events.unshift({ k: "log", t: 0, text: "A wild " + RM.mon.name(m) + " appeared!" });
        else if (S.kind === "wild") log(B, "A wild " + RM.mon.name(m) + " appeared!", 10);
        else if (dragged) log(B, (v) => nm(B, r, v, true) + " was dragged out!", 10);
        else log(B, (v) => (S.i === v ? "Go! " + RM.mon.name(m) + "!" : S.name + " sent out " + RM.mon.name(m) + "!"), 4);
        cue(B, { k: "enter", s: r.s, slot: r.slot, u: m.u });
        cue(B, { k: "switch", s: r.s, slot: r.slot, u: m.u, mon: monView(B, S, m, true) }, 18);
        // the trainers on the other side have now seen it
        B.sides.forEach((X) => { if (X.uuid && X !== S) { let p = RM.online(X.uuid); if (p) RM.store.see(p, m.sp); } });
    }

    // ---------------------------------------------------------------------------------------------
    //  the world: battlers stand in front of their trainers
    // ---------------------------------------------------------------------------------------------
    function anchorOf(B, S) {
        if (S.kind === "wild") return RPG.world.entityByUuid(S.wildEntity);
        if (S.uuid) return RM.online(S.uuid);
        if (S.npc) return RPG.world.entityByUuid(S.npc) || S.at;
        return S.at || null;
    }
    function standSpot(B, S, slot) {
        let c = B.center, other = foeOf(B, S);
        let me = anchorOf(B, S) || { x: c.x - 3, y: c.y, z: c.z };
        let foe = anchorOf(B, other) || { x: c.x + 3, y: c.y, z: c.z };
        let dx = foe.x - me.x, dz = foe.z - me.z, len = Math.max(0.01, Math.sqrt(dx * dx + dz * dz));
        let step = Math.min(len * (other.kind === "wild" ? 0.5 : 0.3), 4);
        let off = B.multi ? (pos(S.i) === 0 ? -0.8 : 0.8) : B.n === 1 ? 0 : B.n === 2 ? (slot === 0 ? -1 : 1) : (slot - 1) * 1.6;
        // slot a stands on the trainer's left
        let px = -dz / len, pz = dx / len;
        let x = me.x + dx / len * step + px * off, z = me.z + dz / len * step + pz * off;
        let y = me.y;
        let top = RPG.world.generatedHeight(c.dim, Math.floor(x), Math.floor(z));
        if (Math.abs(top - y) <= 3) y = top;
        return { x: x, y: y, z: z };
    }
    function entityOf(B, S, u) { let id = S.entities[u]; return id ? RPG.world.entityByUuid(id) : null; }
    function enter(B, S, slot, u) {
        if (S.kind === "wild" || entityOf(B, S, u)) return;
        let m = monOf(S, u);
        if (!m) return;
        let spot = standSpot(B, S, slot);
        let owner = S.uuid ? RM.online(S.uuid) : null;
        let e = RM.world.spawn(B.center.dim, spot.x, spot.y, spot.z, m, owner || { uuid: "npc:" + B.id });
        if (!e) return;
        e.setAI(false); e.addTag("rm_battle"); e.setVar("rm.battle", B.id);
        S.entities[u] = e.uuid;
        let from = anchorOf(B, S);
        // Cobblemon: the trainer (a player or an NPC) throws the ball to the spot and the Pokemon grows out of it
        if (RM.cfg("battle.moveEffects", true)) RM.capture.sendOutShow(e, m.ball || "poke_ball", { thrower: from && from.entityId !== undefined ? from : null, sh: !!m.sh, battle: true, b: B.id });
        else RPG.world.sound(B.center.dim, "ragnamon:poke_ball.send_out", spot.x, spot.y, spot.z, 0.8, 1);
        faceFoes(B);
    }
    function leave(B, S, u) {
        if (S.kind === "wild") return;
        let e = entityOf(B, S, u);
        if (e) {
            // Cobblemon: the trainer's red beam pulls it back in; it stops being a battler at once
            let to = anchorOf(B, S);
            e.removeTag("rm_battle"); e.setVar("rm.battle", null);
            RM.capture.recallShow(e, { to: to && to.entityId !== undefined ? to : null, quiet: !RM.cfg("battle.moveEffects", true) || !LIST[B.id], b: B.id });
        }
        delete S.entities[u];
    }
    function faceFoes(B) {
        B.sides.forEach((S) => {
            let target = null;
            foesOf(B, S).forEach((foe) => { if (!target) target = foe.act.map((u) => (u ? entityOf(B, foe, u) : null)).find(Boolean); });
            if (!target) return;
            S.act.forEach((u) => { let e = u ? entityOf(B, S, u) : null; if (e) e.lookAt(target.x, target.y + target.height / 2, target.z); });
        });
    }
    /**
     * Battle visuals go to the clients of every player near the battle (client/scripts/25_rm_vfx.js draws them:
     * projectiles, beams, impacts, status and stat effects, weather and terrain). Entities are sent by entity id.
     */
    function vfx(B, d) {
        if (!B.center || !RM.cfg("battle.moveEffects", true)) return;
        d.b = B.id;
        if (afxOn()) d.cob = 1;
        RPG.server.players().forEach((p) => {
            if (p.dimension !== B.center.dim || Math.hypot(p.x - B.center.x, p.z - B.center.z) > 64) return;
            RPG.net.send(p, "rm_vfx", d);
        });
    }
    function entityAt(B, s, u) {
        let S = B.sides[s];
        return S ? entityOf(B, S, u) : null;
    }
    /** A contact move's lunge: the attacker darts most of the way to its target and back (Cobblemon's contact moves). */
    function lunge(e, fe) {
        if (!e || !fe || e === fe) return;
        let x0 = e.x, y0 = e.y, z0 = e.z, dx = fe.x - x0, dz = fe.z - z0, len = Math.sqrt(dx * dx + dz * dz);
        if (len < 0.8) return;
        let reach = Math.max(0, len - (fe.width + e.width) * 0.5 - 0.2) / len;
        [0.35, 0.75, 1, 1, 0.7, 0.35, 0].forEach((f, i) => RPG.schedule(i + 1, () => {
            if (!e.isAlive()) return;
            e.teleport(x0 + dx * reach * f, y0, z0 + dz * reach * f);
            if (i === 6) e.lookAt(fe.x, fe.y + fe.height / 2, fe.z);
        }));
    }
    /**
     * The optional battle camera (battle.camera, off by default: Cobblemon has none): the battle's players and
     * spectators who have not turned it off (/pokecamera off) see the attacker and its target framed while the move plays.
     */
    function afxCamera(B, user, target, seconds) {
        if (!RM.cfg("battle.camera", false) || !user) return;
        let d = { fx: "afx", k: "cam", b: B.id, e: user.entityId, to: target ? target.entityId : undefined, s: Math.min(8, Math.max(1, seconds || 2)) };
        let uuids = B.sides.map((S) => S.uuid).filter(Boolean).concat(Object.keys(B.spect || {}));
        uuids.forEach((u) => { let p = RM.online(u); if (p && p.getVar("rm.camera", true) !== false) RPG.net.send(p, "rm_vfx", d); });
    }
    /** The species model of a battling Pokemon's entity (for the animations an action effect names). */
    function afxModel(B, ent) {
        let found = null;
        B.sides.forEach((S) => { if (!found) (S.act || []).forEach((u) => { if (!found && u) { let x = entityOf(B, S, u); if (x && x.entityId === ent.entityId) { let m = monOf(S, u); if (m) found = RM.speciesOf(m).m || null; } } }); });
        return found;
    }
    function playCue(B, ev) {
        if (!LIST[B.id]) return;
        if (ev.k === "vfx" && ev.s === undefined) { vfx(B, { fx: ev.fx, w: ev.w, f: ev.f, on: ev.on }); return; }
        let S = B.sides[ev.s];
        if (!S) return;
        if (ev.k === "enter") { enter(B, S, ev.slot, ev.u); return; }
        if (ev.k === "leave") { leave(B, S, ev.u); return; }
        let m = monOf(S, ev.u), e = entityOf(B, S, ev.u);
        if (!m || !e) return;
        let model = RM.speciesOf(m).m || {};
        if (ev.k === "anim" && ev.afx && afxOn()) {
            let targets = (ev.tl || []).map((x) => entityAt(B, x[0], x[1])).filter(Boolean);
            let ids = (list) => (list || []).map((x) => entityAt(B, x[0], x[1])).filter(Boolean).map((x) => x.entityId);
            let mv = RM.move(ev.move) || {};
            RM.afx.run(ev.afx, { users: [e], targets: targets, move: afxMove(ev.move, mv), missed: ev.miss ? targets.map((x) => x.entityId) : [],
                hurt: ids(ev.hurt), failed: !!ev.failed, hitCount: ev.hits || 1, targetFainted: (ev.fnt || []).length > 0,
                send: (d) => vfx(B, d), model: (x) => afxModel(B, x) });
            afxCamera(B, e, targets[0] || null, RM.afx.plan(ev.afx, { users: [e], targets: targets, move: afxMove(ev.move, mv), hurt: ids(ev.hurt) }).dur);
            // clients without the Bedrock particle runtime draw the simple visual instead (25_rm_vfx.js)
            vfx(B, { fx: "move", m: ev.move, t: mv.t || ev.type || "normal", c: mv.c || "X", ct: mv.ct ? 1 : 0, snd: mv.snd ? 1 : 0, tg: mv.tg || "normal",
                e: e.entityId, to: targets.map((x) => x.entityId), miss: ev.miss ? 1 : 0 });
        } else if (ev.k === "afx") {
            RM.afx.run(ev.id, { users: [e], targets: [], move: {}, send: (d) => vfx(B, d), model: (x) => afxModel(B, x) });
        } else if (ev.k === "anim") {
            let clip = ev.a === "physical" ? model.attack || model.cry : ev.a === "special" ? model.special || model.cry : ev.a === "hurt" ? model.hurt : ev.a === "status" ? model.cry : null;
            if (clip) e.playAnimation(clip);
            if (ev.a === "hurt") { vfx(B, { fx: "hurt", e: e.entityId }); return; }
            let mv = RM.move(ev.move) || {};
            let targets = (ev.tl || []).map((x) => entityAt(B, x[0], x[1])).filter(Boolean);
            if (mv.ct && !ev.miss && targets.length && targets[0] !== e) lunge(e, targets[0]);
            vfx(B, { fx: "move", m: ev.move, t: mv.t || ev.type || "normal", c: mv.c || "X", ct: mv.ct ? 1 : 0, snd: mv.snd ? 1 : 0, tg: mv.tg || "normal",
                e: e.entityId, to: targets.map((x) => x.entityId), miss: ev.miss ? 1 : 0 });
        } else if (ev.k === "faint") {
            if (model.faint) e.playAnimation(model.faint, "hold");
            RPG.world.sound(e.dimension, "ragnamon:pokemon." + m.sp + ".cry", e.x, e.y, e.z, 0.8, 0.8);
            vfx(B, { fx: "faint", e: e.entityId });
        } else if (ev.k === "vfx") {
            vfx(B, { fx: ev.fx, e: e.entityId, st: ev.st, stat: ev.stat, n: ev.n, type: ev.type });
        } else if (ev.k === "fx") {
            RPG.world.particle(e.dimension, ev.p || "minecraft:happy_villager", e.x, e.y + e.height * 0.6, e.z, 10, e.width * 0.5, 0.05);
        }
    }

    // ---------------------------------------------------------------------------------------------
    //  what a player's battle screen shows
    // ---------------------------------------------------------------------------------------------
    function monView(B, S, m, full) {
        let o = { u: m.u, n: RM.mon.name(m), sp: m.sp, lv: m.lv, g: m.g, sh: !!m.sh, st: m.st || null, t: typesOf(S, m),
            hp: Math.max(0, m.hp), mhp: maxHpOf(S, m), model: RM.modelOf(m), tera: S.tera[m.u] || null };
        if (full) {
            o.xp = m.xp; let sp = RM.species(m.sp); o.xpLv = RM.expForLevel(sp.g, m.lv); o.xpNext = RM.expForLevel(sp.g, m.lv + 1);
            o.moves = m.mv.map((x) => ({ id: x.id, n: (RM.move(x.id) || {}).n || x.id, pp: x.pp, mpp: RM.mon.maxPp(x) }));
        }
        return o;
    }
    function foeView(o) {
        let c = {};
        Object.keys(o).forEach((k) => { if (k !== "xp" && k !== "xpLv" && k !== "xpNext" && k !== "moves") c[k] = o[k]; });
        c.hp = Math.ceil(Math.max(0, o.hp) / Math.max(1, o.mhp) * 100); c.mhp = 100; c.pct = true;
        return c;
    }
    function hasKeyItem(p, id) {
        if (!p) return false;
        let def = RM.cfg("defaultKeyItems", []) || [];
        if (def.indexOf(id) >= 0 || def.indexOf("cobblemon:" + id) >= 0 || def.indexOf("ragnamon:" + id) >= 0) return true;
        let own = p.getVar("rm.keyItems", null) || [];
        if (own.indexOf(id) >= 0) return true;
        // carried in the inventory (07_rm_gimmicks.js registers the key items as rm_<id>)
        try { return RM.ITEMS[id] && RM.ITEMS[id].c === "key" && p.countItem("rm_" + id) > 0; } catch (e) { return false; }
    }
    BT.hasKeyItem = hasKeyItem;

    /** The targets a move may pick in doubles / triples (Showdown target locations), or null when it needs no pick. */
    function targetsFor(B, S, slot, target) {
        if (B.n === 1 && !B.multi) return null;
        let picks = ["normal", "any", "adjacentFoe", "adjacentAlly", "adjacentAllyOrSelf"];
        if (picks.indexOf(target) < 0) return null;
        if (B.multi) {
            // Showdown's getAtLoc in multi: 1 / 2 are the foes' left and right places, -1 / -2 your team's
            let out = [];
            if (target === "normal" || target === "any" || target === "adjacentFoe") {
                field(B, 1 - team(S)).forEach((F, pi) => { let u = F.act[0], m = u ? monOf(F, u) : null; if (alive(m)) out.push({ loc: pi + 1, s: F.i, slot: 0, u: u, n: RM.mon.name(m) }); });
                if (!out.length) field(B, 1 - team(S)).forEach((F, pi) => { if (!out.length) out.push({ loc: pi + 1, s: F.i, slot: 0, u: F.act[0], n: "" }); });
            }
            if (target !== "adjacentFoe") {
                field(B, team(S)).forEach((F, pi) => {
                    let u = F.act[0], m = u ? monOf(F, u) : null;
                    if (!alive(m) || (F === S && target !== "adjacentAllyOrSelf")) return;
                    out.push({ loc: -(pi + 1), s: F.i, slot: 0, u: u, n: RM.mon.name(m), ally: true });
                });
            }
            return out;
        }
        let foe = foeOf(B, S), out = [];
        let adj = (fi) => target === "any" || Math.abs(slot + fi + 1 - B.n) <= 1;
        if (target === "normal" || target === "any" || target === "adjacentFoe") {
            foe.act.forEach((u, fi) => { let m = u ? monOf(foe, u) : null; if (alive(m) && adj(fi)) out.push({ loc: fi + 1, s: foe.i, slot: fi, u: u, n: RM.mon.name(m) }); });
            // no standing foe in reach: an empty place in reach is still a valid pick (Showdown retargets it)
            if (!out.length) foe.act.forEach((u, fi) => { if (adj(fi) && !out.length) out.push({ loc: fi + 1, s: foe.i, slot: fi, u: u, n: u && monOf(foe, u) ? RM.mon.name(monOf(foe, u)) : "" }); });
        }
        if (target !== "adjacentFoe") {
            S.act.forEach((u, ai) => {
                let m = u ? monOf(S, u) : null;
                if (!alive(m)) return;
                if (ai === slot && target !== "adjacentAllyOrSelf") return;
                if (target !== "any" && ai !== slot && Math.abs(ai - slot) !== 1) return;
                out.push({ loc: -(ai + 1), s: S.i, slot: ai, u: u, n: RM.mon.name(m), ally: true });
            });
        }
        return out;
    }

    /** The open request of a player side, as screen data: need "move" | "switch" | null and one entry per active slot. */
    function slotsFor(B, S, p) {
        let req = S.req;
        if (!req || S.sent || B.over) return { need: null, slots: [] };
        let team = (req.side && req.side.pokemon) || [];
        let foe = foeOf(B, S);
        if (req.forceSwitch) {
            return { need: "switch", slots: req.forceSwitch.map((f, i) => ({ need: !!f, done: S.pending[i] !== undefined })) };
        }
        if (!req.active) return { need: null, slots: [] };
        let mega = hasKeyItem(p, "key_stone"), tera = hasKeyItem(p, "tera_orb"), zring = hasKeyItem(p, "z_ring"), band = hasKeyItem(p, "dynamax_band");
        return { need: "move", slots: req.active.map((a, i) => {
            let pk = team[i] || {}, fainted = /fnt$/.test(String(pk.condition || "")) || !!pk.commanding;
            let r = ref(B, pk.ident), m = r ? monOf(S, r.u) : null;
            let o = { need: !fainted, done: S.pending[i] !== undefined, u: m ? m.u : null, trapped: !!(a.trapped || a.maybeTrapped),
                canMega: !!a.canMegaEvo && mega, canTera: a.canTerastallize && tera ? toID(a.canTerastallize) : null,
                // Z-Moves: per move, the Z-Move's name and target (null where that move has none); Max Moves likewise
                canZ: a.canZMove && zring ? a.canZMove.map((z) => (z ? { n: z.move, target: z.target } : null)) : null,
                canMax: a.canDynamax && band && a.maxMoves ? a.maxMoves.maxMoves.map((x) => ({ n: (RM.move(x.move) || {}).n || maxName(x.move), target: x.target })) : null };
            o.moves = (a.moves || []).map((mv, j) => {
                let data = RM.move(mv.id) || {};
                let ok = !mv.disabled && (mv.pp === undefined || mv.pp > 0);
                let eff = null;
                if (B.n === 1 && data.c !== "X") { let fm = activeMons(foe)[0]; if (alive(fm)) eff = RM.effectiveness(data.t, typesOf(foe, fm)); }
                let mpp = m ? (m.mv.find((x) => x.id === mv.id) ? RM.mon.maxPp(m.mv.find((x) => x.id === mv.id)) : mv.maxpp) : mv.maxpp;
                return { i: j + 1, id: mv.id, n: data.n || mv.move, t: data.t || "normal", c: data.c || "X", pp: mv.pp === undefined ? 1 : mv.pp,
                    mpp: mpp || 1, ok: ok, eff: eff, bp: data.bp || 0, acc: data.acc, tg: targetsFor(B, S, i, mv.target), target: mv.target };
            });
            o.struggle = o.moves.length === 1 && o.moves[0].id === "struggle";
            return o;
        }) };
    }

    /** A multi battle's screen data: the two teams as a doubles field, your own place the one that asks. */
    function multiView(B, me, p, spectator) {
        let ss = spectator ? { need: null, slots: [] } : slotsFor(B, me, p), t = team(me);
        let mine = field(B, t), theirs = field(B, 1 - t);
        let viewTg = (tg) => (tg ? tg.map((x) => { let c = {}; Object.keys(x).forEach((k) => { c[k] = x[k]; }); c.si = x.s; c.s = x.s % 2; c.slot = pos(x.s); return c; }) : tg);
        let slots = mine.map((F) => {
            if (F !== me || !ss.slots[0]) return { need: false, done: false };
            let o = ss.slots[0], c = {};
            Object.keys(o).forEach((k) => { c[k] = o[k]; });
            if (c.moves) c.moves = c.moves.map((mv) => { let x = {}; Object.keys(mv).forEach((k) => { x[k] = mv[k]; }); x.tg = viewTg(mv.tg); return x; });
            return c;
        });
        let act = (F, own) => { let m = activeMons(F)[0]; return m ? (own ? monView(B, F, m, true) : foeView(monView(B, F, m, false))) : null; };
        let o = { id: B.id, side: t, kind: B.kind, format: B.format, n: 2, multi: true, turn: B.turn, need: ss.need, slots: slots, spectator: !!spectator,
            waiting: !spectator && !!me.req && me.sent && !B.over, over: B.over, weather: B.weather,
            me: { name: mine.map((F) => F.name).join(" & "), actives: mine.map((F) => act(F, F === me && !spectator)), team: spectator ? [] : me.mons.map((m) => monView(B, me, m, true)) },
            foe: { name: theirs.map((F) => F.name).join(" & "), kind: theirs[0].kind, actives: theirs.map((F) => act(F, false)),
                count: theirs.reduce((a, F) => a + F.mons.length, 0), left: theirs.reduce((a, F) => a + F.mons.filter(alive).length, 0) } };
        o.foe.owned = spectator ? [] : theirs.map((F) => { let m = activeMons(F)[0]; return !!m && RM.store.owns(p, m.sp); });
        o.me.active = o.me.actives[pos(me.i)] || null;
        o.foe.active = o.foe.actives[0] || null;
        if (ss.need === "move") { o.canRun = false; o.canCatch = false; o.bag = B.kind !== "pvp" ? bagFor(p, B) : []; }
        return o;
    }
    function stateFor(B, p) {
        let me = sideOf(B, p);
        if (!me) return { id: B.id, over: true, closed: true };
        if (B.multi) return multiView(B, me, p, false);
        let foe = B.sides[1 - me.i];
        let ss = slotsFor(B, me, p);
        let o = { id: B.id, side: me.i, kind: B.kind, format: B.format, n: B.n, turn: B.turn, need: ss.need, slots: ss.slots,
            waiting: !!me.req && me.sent && !B.over, over: B.over, weather: B.weather,
            me: { name: me.name, actives: activeMons(me).map((m) => (m ? monView(B, me, m, true) : null)), team: me.mons.map((m) => monView(B, me, m, true)) },
            foe: { name: foe.name, kind: foe.kind, actives: activeMons(foe).map((m) => (m ? foeView(monView(B, foe, m, false)) : null)),
                count: foe.mons.length, left: foe.mons.filter(alive).length } };
        o.foe.owned = activeMons(foe).map((m) => !!m && RM.store.owns(p, m.sp));
        o.me.active = o.me.actives[0] || null;
        o.foe.active = o.foe.actives[0] || null;
        if (ss.need === "move") {
            o.canRun = B.kind === "wild";
            o.canCatch = foe.kind === "wild" && B.n === 1;
            o.bag = B.kind !== "pvp" ? bagFor(p, B) : [];
        }
        return o;
    }
    /** What a spectator's battle screen shows: the watched side's view with nothing to choose and HP in percent. */
    function spectatorState(B, v) {
        if (B.multi) return multiView(B, B.sides[v], null, true);
        let me = B.sides[v], foe = B.sides[1 - v];
        let o = { id: B.id, side: v, kind: B.kind, format: B.format, n: B.n, turn: B.turn, need: null, slots: [], spectator: true,
            waiting: false, over: B.over, weather: B.weather,
            me: { name: me.name, actives: activeMons(me).map((m) => (m ? foeView(monView(B, me, m, false)) : null)), team: [] },
            foe: { name: foe.name, kind: foe.kind, actives: activeMons(foe).map((m) => (m ? foeView(monView(B, foe, m, false)) : null)),
                count: foe.mons.length, left: foe.mons.filter(alive).length, owned: [] } };
        o.me.active = o.me.actives[0] || null;
        o.foe.active = o.foe.actives[0] || null;
        return o;
    }
    function bagFor(p, B) {
        let out = [];
        Object.keys(RM.ITEMS).forEach((id) => {
            let it = RM.ITEMS[id];
            if (it.c === "ball") { if (B.kind !== "wild" || B.n !== 1) return; }
            else if (!BAG[id]) return;
            let n = p.getGameMode() === "creative" ? 99 : p.countItem("rm_" + id);
            if (n > 0) out.push({ id: id, n: it.n, c: it.c, count: n, model: it.m, pick: it.c === "ball" ? null : BAG[id].pick });
        });
        return out;
    }

    // ---------------------------------------------------------------------------------------------
    //  bag items: Cobblemon's in-battle item inputs (the "useitem" choice runs its bag item script)
    // ---------------------------------------------------------------------------------------------
    //  pick: "hurt" (a standing Pokemon below full HP), "fainted", "status" (one with a status the item cures), "move" (a move below full PP), "pp"
    const CURE = { antidote: ["psn", "tox"], paralyze_heal: ["par"], burn_heal: ["brn"], ice_heal: ["frz"], awakening: ["slp"],
        cheri_berry: ["par"], chesto_berry: ["slp"], pecha_berry: ["psn", "tox"], rawst_berry: ["brn"], aspear_berry: ["frz"] };
    const BAG = {
        potion: { pick: "hurt", input: () => "potion 20" }, super_potion: { pick: "hurt", input: () => "potion 60" },
        hyper_potion: { pick: "hurt", input: () => "potion 120" }, max_potion: { pick: "hurt", input: (m, S) => "potion " + Math.max(1, maxHpOf(S, m) - m.hp) },
        full_restore: { pick: "hurtOrStatus", input: () => "full_restore" }, revive: { pick: "fainted", input: () => "revive 0.5" },
        max_revive: { pick: "fainted", input: () => "revive 1" }, revival_herb: { pick: "fainted", input: () => "revive 0.25", fr: -15 },
        full_heal: { pick: "status", input: () => "cure_status par brn psn tox slp frz confusion" },
        heal_powder: { pick: "status", input: () => "cure_status par brn psn tox slp frz", fr: -5 },
        remedy: { pick: "hurt", input: () => "potion 20", fr: -5 }, fine_remedy: { pick: "hurt", input: () => "potion 60", fr: -5 },
        superb_remedy: { pick: "hurt", input: () => "potion 120", fr: -5 }, energy_root: { pick: "hurt", input: () => "potion 80", fr: -10 },
        ether: { pick: "move", input: (m, S, mv) => "ether " + mv + " 10" }, max_ether: { pick: "move", input: (m, S, mv) => "ether " + mv },
        leppa_berry: { pick: "move", input: (m, S, mv) => "ether " + mv + " 10" },
        elixir: { pick: "pp", input: () => "elixir 10" }, max_elixir: { pick: "pp", input: () => "elixir" },
        oran_berry: { pick: "hurt", input: () => "potion 10" }, sitrus_berry: { pick: "hurt", input: () => "potion_by_portion 0.25" },
        lum_berry: { pick: "status", input: () => "cure_status par brn psn tox slp frz confusion" },
        persim_berry: { pick: "any", input: () => "cure_status confusion" }
    };
    Object.keys(CURE).forEach((id) => { BAG[id] = { pick: "status", cures: CURE[id], input: () => "cure_status " + CURE[id].join(" ") }; });
    BT.BAG = BAG;

    function canUse(S, m, id, moveIdx) {
        let b = BAG[id];
        if (!b || !m) return false;
        let hurt = m.hp > 0 && m.hp < maxHpOf(S, m);
        let cures = b.cures || ["par", "brn", "psn", "tox", "slp", "frz"];
        if (b.pick === "hurt") return hurt;
        if (b.pick === "fainted") return m.hp <= 0;
        if (b.pick === "status") return m.hp > 0 && !!m.st && cures.indexOf(m.st) >= 0;
        if (b.pick === "hurtOrStatus") return m.hp > 0 && (hurt || !!m.st);
        if (b.pick === "move") { let mv = m.mv[moveIdx]; return m.hp > 0 && !!mv && mv.pp < RM.mon.maxPp(mv); }
        if (b.pick === "pp") return m.hp > 0 && m.mv.some((x) => x.pp < RM.mon.maxPp(x));
        return m.hp > 0;
    }

    // ---------------------------------------------------------------------------------------------
    //  choices from a player's battle screen (or a thrown ball)
    // ---------------------------------------------------------------------------------------------
    /**
     * d: {a: "move", slot, i (1-based), target (Showdown location), gimmick: "mega" | "terastal"}
     *    {a: "switch", slot, u} {a: "item", slot, item, u, move (index for ethers), thrown} {a: "pass", slot}
     *    {a: "undo"} {a: "run"} {a: "forfeit"}
     */
    BT.choose = function (p, d) {
        let B = BT.of(p);
        if (!B || B.over || !d) return;
        let S = sideOf(B, p);
        if (!S) return;
        let a = String(d.a || "");
        if (a === "forfeit") { B.how = "forfeit"; B.forfeitBy = S.i; B.b.forfeit(S.sid); return; }
        let ss = slotsFor(B, S, p);
        if (!ss.need) return;
        if (a === "undo") { refundPending(S, p); S.pending = {}; sendTo(B, p, "rm_battle", stateFor(B, p)); return; }
        if (a === "run") {
            if (B.kind !== "wild") { RM.msg(p, "&cYou can't run from a trainer battle."); return; }
            if (ss.slots.some((x) => x.trapped)) { RM.msg(p, "&cYou can't escape!"); return; }
            B.how = "fled";
            B.b.forceWin("");
            return;
        }
        let slot = d.slot | 0;
        if (B.multi) { if (d.slot !== undefined && slot !== pos(S.i)) return; slot = 0; }
        let info = ss.slots[slot];
        if (!info || !info.need || info.done) return;
        let req = S.req, team = req.side.pokemon;
        if (a === "switch") {
            let idx = team.findIndex((pk) => { let r = ref(B, pk.ident); return r && r.u === d.u; });
            if (idx < B.n || idx < 0) return;
            if (/fnt$/.test(team[idx].condition)) return;
            if (Object.keys(S.pending).some((k) => S.pending[k] === "switch " + (idx + 1))) return;
            if (ss.need === "move" && info.trapped) { RM.msg(p, "&cIt can't be switched out!"); return; }
            S.pending[slot] = "switch " + (idx + 1);
        } else if (a === "pass") {
            if (ss.need !== "switch") return;
            S.pending[slot] = "pass";
        } else if (ss.need !== "move") {
            return;
        } else if (a === "move") {
            let mv = info.moves[(d.i | 0) - 1];
            if (!mv || !mv.ok) return;
            let s = "move " + mv.i;
            if (mv.tg) {
                let t = mv.tg.find((x) => x.loc === (d.target | 0)) || (mv.tg.length === 1 ? mv.tg[0] : null);
                if (!t) return;
                s += " " + t.loc;
            }
            // a Z-Move or Max Move picks by its own target: no location for one that hits a side or the user
            let gz = d.gimmick === "zmove" && info.canZ && info.canZ[mv.i - 1] && !Object.keys(S.pending).some((k) => / zmove/.test(S.pending[k]));
            let gx = d.gimmick === "max" && info.canMax && !Object.keys(S.pending).some((k) => / dynamax/.test(S.pending[k]));
            if (gz || gx) {
                let tt = gz ? info.canZ[mv.i - 1].target : info.canMax[mv.i - 1].target;
                s = "move " + mv.i;
                if (B.n > 1 && ["normal", "any", "adjacentFoe", "adjacentAlly", "adjacentAllyOrSelf"].indexOf(tt) >= 0) {
                    let t = (mv.tg || []).find((x) => x.loc === (d.target | 0)) || (mv.tg || []).find((x) => x.loc > 0);
                    if (t) s += " " + t.loc; else if (B.n > 1) s += " 1";
                }
                s += gz ? " zmove" : " dynamax";
            }
            else if (d.gimmick === "mega" && info.canMega) s += " mega";
            else if (d.gimmick === "terastal" && info.canTera && !Object.keys(S.pending).some((k) => /terastallize/.test(S.pending[k]))) s += " terastallize";
            S.pending[slot] = s;
        } else if (a === "item") {
            let id = String(d.item || ""), it = RM.ITEMS[id];
            if (!it || B.kind === "pvp") return;
            if (it.c === "ball") { throwBall(B, S, p, id, !!d.thrown); return; }
            let m = monOf(S, String(d.u || "")) || monOf(S, info.u);
            let moveIdx = d.move === undefined ? -1 : d.move | 0;
            if (!BAG[id] || !m || !canUse(S, m, id, moveIdx)) { RM.msg(p, "&cIt won't have any effect."); return; }
            if (p.getGameMode() !== "creative" && !p.takeItem("rm_" + id, 1)) return;
            S.refund.push(id);
            S.fr.push({ u: m.u, d: BAG[id].fr || 0 });
            let mvId = moveIdx >= 0 && m.mv[moveIdx] ? m.mv[moveIdx].id : "";
            S.pending[slot] = "useitem " + m.u + " " + BAG[id].input(m, S, mvId);
        } else return;
        submitIfReady(B, S, p);
    };
    function refundPending(S, p) {
        S.refund.forEach((id) => { if (p && p.getGameMode() !== "creative") p.giveItem("rm_" + id, 1); });
        S.refund = []; S.fr = [];
    }
    BT.waitingFor = function (p) { let B = BT.of(p); if (!B) return false; let S = sideOf(B, p); return !!S && slotsFor(B, S, p).need === "move"; };

    function submitIfReady(B, S, p) {
        let ss = slotsFor(B, S, p);
        let parts = [];
        if (ss.need === "switch") {
            let need = ss.slots.map((x, i) => (x.need ? i : -1)).filter((i) => i >= 0);
            let team = S.req.side.pokemon, bench = team.filter((pk, i) => i >= B.n && !/fnt$/.test(pk.condition)).length;
            let chosen = need.filter((i) => S.pending[i] !== undefined && S.pending[i] !== "pass").length;
            let open = need.filter((i) => S.pending[i] === undefined);
            if (open.length && chosen < bench) { sendTo(B, p, "rm_battle", stateFor(B, p)); return; }
            ss.slots.forEach((x, i) => parts.push(x.need && S.pending[i] !== undefined ? S.pending[i] : "pass"));
        } else {
            if (ss.slots.some((x, i) => x.need && S.pending[i] === undefined)) { sendTo(B, p, "rm_battle", stateFor(B, p)); return; }
            ss.slots.forEach((x, i) => parts.push(x.need ? S.pending[i] : "pass"));
        }
        S.sent = true;
        B.b.choose(S.sid, parts.join(", "));
        sendTo(B, p, "rm_battle", stateFor(B, p));
    }

    /** A Poke Ball from the bag or thrown in the world: Cobblemon's catch roll, the shakes, then capture / capturefail in the battle. */
    function throwBall(B, S, p, ballId, thrown) {
        let foe = foeOf(B, S);
        if (foe.kind !== "wild" || B.n !== 1) return;
        let target = activeMons(foe)[0];
        let e = RPG.world.entityByUuid(foe.wildEntity);
        if (!alive(target) || !e) return;
        if (!thrown && p.getGameMode() !== "creative" && !p.takeItem("rm_" + ballId, 1)) return;
        S.sent = true;
        sendTo(B, p, "rm_battle", stateFor(B, p));
        let res = RM.capture.calculate(p, e, target, ballId, B);
        log(B, (v) => (v === S.i ? "You" : S.name) + " threw a " + RM.items.name(ballId) + "!", 4);
        sendEvents(B);
        // the ball thrown in the world hit where it hit; one from the bag arrives from the thrower's side
        let hit = thrown ? RM.capture.lastHit[p.uuid] : null;
        delete RM.capture.lastHit[p.uuid];
        RM.capture.playCapture(e, ballId, res, { from: hit ? { x: hit.x, y: hit.y, z: hit.z } : null, dir: hit ? hit.dir : null, thrower: p, battle: true }, (ok) => {
            if (B.over || !LIST[B.id]) return;
            if (ok) { B.how = "caught"; B.caught = { ball: ballId, u: target.u, mon: JSON.parse(JSON.stringify(target)) }; B.b.capture(foe.sid + "a", S.sid + "a"); }
            else { B.b.captureFail(foe.sid + "a", S.sid + "a", Math.min(3, res.shakes)); B.b.choose(S.sid, "pass"); }
        });
    }

    // ---------------------------------------------------------------------------------------------
    //  trainer AI: the best expected damage, a status move now and then, a switch when it can't hurt
    // ---------------------------------------------------------------------------------------------
    function aiChoice(B, S, req) {
        if (!req || req.wait) return;
        let team = (req.side && req.side.pokemon) || [];
        // every standing foe on the field, with its side (multi battles have two foe sides)
        let foes = [];
        foesOf(B, S).forEach((F) => activeMons(F).forEach((m) => { if (m) foes.push({ S: F, m: m }); }));
        let benchScore = (pk, taken) => {
            let r = ref(B, pk.ident), m = r ? monOf(S, r.u) : null;
            if (!m || /fnt$/.test(pk.condition) || taken[pk.ident]) return -1;
            let best = 0;
            m.mv.forEach((x) => { let mv = RM.move(x.id); if (mv && mv.c !== "X") foes.forEach((f) => { if (alive(f.m)) best = Math.max(best, (mv.bp || 0) * RM.effectiveness(mv.t, typesOf(f.S, f.m))); }); });
            return best + 1;
        };
        let pickBench = (taken) => {
            let best = -1, bi = -1;
            team.forEach((pk, i) => { if (i < B.n) return; let s = benchScore(pk, taken); if (s > best) { best = s; bi = i; } });
            return bi;
        };
        if (req.forceSwitch) {
            let taken = {};
            return req.forceSwitch.map((f) => {
                if (!f) return "pass";
                let bi = pickBench(taken);
                if (bi < 0) return "pass";
                taken[team[bi].ident] = true;
                return "switch " + (bi + 1);
            }).join(", ");
        }
        if (!req.active) return;
        let taken = {};
        return req.active.map((a, i) => {
            let pk = team[i] || {};
            if (/fnt$/.test(String(pk.condition || "")) || pk.commanding) return "pass";
            let r = ref(B, pk.ident), me = r ? monOf(S, r.u) : null;
            let usable = (a.moves || []).map((mv, j) => ({ mv: mv, j: j + 1 })).filter((x) => !x.mv.disabled && (x.mv.pp === undefined || x.mv.pp > 0));
            if (!usable.length) return "move 1";
            let best = null, bestScore = -1;
            usable.forEach((x) => {
                let data = RM.move(x.mv.id) || { bp: 40, t: "normal", c: "P", acc: 100 };
                let tg = targetsFor(B, S, i, x.mv.target);
                let options = tg ? tg.filter((t) => !t.ally || data.c === "X") : [null];
                if (!options.length) options = tg && tg.length ? [tg[0]] : [null];
                options.forEach((t) => {
                    let score;
                    if (S.ai === "random") score = Math.random();
                    else if (data.c === "X") score = (B.turn <= 1 && (data.bo || data.sbo || data.st) ? 45 : 10) * Math.random();
                    else {
                        let f = t && !t.ally ? foes.find((x) => x.S.i === t.s && x.m.u === t.u) : foes.find((x) => alive(x.m));
                        let eff = f ? RM.effectiveness(data.t, typesOf(f.S, f.m)) : 1;
                        let stab = me && typesOf(S, me).indexOf(data.t) >= 0 ? 1.5 : 1;
                        score = (data.bp || 60) * eff * stab * ((data.acc || 100) / 100) * (0.85 + Math.random() * 0.3);
                    }
                    if (score > bestScore) { bestScore = score; best = { j: x.j, t: t }; }
                });
            });
            if (S.ai !== "random" && bestScore < 1 && !a.trapped && !a.maybeTrapped) {
                let bi = pickBench(taken);
                if (bi >= 0 && benchScore(team[bi], {}) > 1) { taken[team[bi].ident] = true; return "switch " + (bi + 1); }
            }
            return "move " + best.j + (best.t ? " " + best.t.loc : "");
        }).join(", ");
    }

    // ---------------------------------------------------------------------------------------------
    //  ending: write back, experience and EVs (Cobblemon's PokemonBattle.end), cleanup
    // ---------------------------------------------------------------------------------------------
    const CONSUMED = {
        wild: (id) => /berry$/.test(id) || /herb$/.test(id) || /gem$/.test(id) || id === "snowball",
        npc: (id) => /berry$/.test(id) || /herb$/.test(id) || /gem$/.test(id) || id === "snowball" || /seed$/.test(id),
        pvp: (id) => /berry$/.test(id) || /gem$/.test(id) || /seed$/.test(id)
    };
    function writeBack(B, S, states) {
        S.mons.forEach((m, i) => {
            let st = states ? states[i] : null;
            if (st) {
                m.hp = st.fainted ? 0 : Math.max(0, st.hp | 0);
                m.st = st.fainted || !st.status || st.status === "fnt" ? null : st.status;
                m.slp = m.st === "slp" || m.st === "frz" ? (st.statusTurns || 0) : 0;
                (st.moves || []).forEach((x) => { let mv = m.mv.find((y) => y.id === x.id); if (mv) mv.pp = Math.max(0, Math.min(RM.mon.maxPp(mv), x.pp)); });
                if (m.held && !st.item && CONSUMED[B.kind] && CONSUMED[B.kind](String(m.held))) delete m.held;
            }
            m.hp = Math.min(m.hp, RM.mon.maxHp(m));
            if (m.hp <= 0) { m.hp = 0; m.st = null; m.slp = 0; }
        });
    }

    /** Cobblemon's StandardExperienceCalculator. */
    function expFor(S, m, foeMon, partMult) {
        let sp = RM.speciesOf(foeMon);
        let term1 = (sp.xp * foeMon.lv) / 5;
        let term3 = Math.pow((2 * foeMon.lv + 10) / (foeMon.lv + m.lv + 10), 2.5);
        let nonOt = m.ot && m.ot !== S.uuid ? 1.5 : 1;
        let lucky = m.held === "lucky_egg" ? RM.cfg("luckyEggMultiplier", 1.5) : 1;
        let evo = RM.evo && RM.evo.levelReady(m) ? 1.2 : 1;
        let aff = (m.fr || 0) >= 220 ? 1.2 : 1;
        return Math.round((term1 * partMult * term3 + 1) * nonOt * lucky * evo * aff * RM.cfg("experienceMultiplier", 2));
    }
    function awardExperience(B, S) {
        let p = RM.online(S.uuid);
        let foeSides = foesOf(B, S), foe = { mons: [], faintedAt: {} };
        foeSides.forEach((F) => { foe.mons = foe.mons.concat(F.mons); Object.keys(F.faintedAt).forEach((u) => { foe.faintedAt[u] = F.faintedAt[u]; }); });
        if (B.kind === "pvp" && !RM.cfg("allowExperienceFromPvP", true)) return;
        let toFainted = RM.cfg("awardExperienceToFaintedPokemon", false), onLoss = RM.cfg("awardExperienceOnBattleLoss", false);
        let fainted = foe.mons.filter((f) => f.hp <= 0 && !(B.caught && B.caught.u === f.u));
        let wiped = foe.mons.every((f) => f.hp <= 0);
        fainted.forEach((f) => {
            S.mons.forEach((m) => {
                if (!toFainted && m.hp <= 0) return;
                if (toFainted && S.faintedAt[m.u] !== undefined && foe.faintedAt[f.u] !== undefined && S.faintedAt[m.u] <= foe.faintedAt[f.u] && m.hp <= 0) return;
                let faced = !!(S.faced[m.u] && S.faced[m.u][f.u]);
                let mult = faced ? 1 : m.held === "exp_share" ? RM.cfg("experienceShareMultiplier", 0.5) : 0;
                if (!mult) return;
                let xp = expFor(S, m, f, mult);
                let hooked = RM.fire("experience", p, m, xp, f);
                if (typeof hooked === "number") xp = Math.round(hooked);
                if (xp > 0 && (wiped || onLoss) && m.lv < RM.cfg("maxPokemonLevel", 100)) {
                    let before = m.lv;
                    let r = RM.mon.gainXp(m, xp, p);
                    log(B, (v) => RM.mon.name(m) + " gained " + xp + " Exp. Points!", 10);
                    if (m.lv > before) {
                        log(B, RM.mon.name(m) + " grew to level " + m.lv + "!", 12);
                        cue(B, { k: "level", s: S.i, u: m.u, lv: m.lv });
                        r.learned.forEach((id) => log(B, RM.mon.name(m) + " learned " + ((RM.move(id) || {}).n || id) + "!"));
                        r.pending.forEach((id) => log(B, RM.mon.name(m) + " wants to learn " + ((RM.move(id) || {}).n || id) + "."));
                        S.levels = S.levels || {};
                        let lr = S.levels[m.u] || (S.levels[m.u] = { learned: [], pending: [], levels: 0 });
                        lr.levels += r.levels;
                    }
                    let sp = RM.species(m.sp);
                    cue(B, { k: "xp", s: S.i, u: m.u, xp: m.xp, lv: m.lv, xpLv: RM.expForLevel(sp.g, m.lv), xpNext: RM.expForLevel(sp.g, m.lv + 1) });
                }
                // EVs (Generation8EvCalculator: the species' yield, power items add 8, a Macho Brace doubles it)
                let ev = RM.speciesOf(f).ev.slice();
                let power = { power_weight: 0, power_bracer: 1, power_belt: 2, power_lens: 3, power_band: 4, power_anklet: 5 }[m.held];
                if (power !== undefined) ev[power] += 8;
                if (m.held === "macho_brace") ev = ev.map((x) => x * 2);
                RM.mon.addEvs(m, ev);
            });
        });
    }

    function savePlayer(B, S) {
        let p = RM.online(S.uuid);
        if (!p) return;
        let party = RM.store.party(p);
        S.mons.forEach((m) => {
            let i = party.findIndex((x) => x.u === m.u);
            if (i >= 0) party[i] = JSON.parse(JSON.stringify(m));
        });
        RM.store.setParty(p, party);
    }

    function finish(B, ev) {
        if (B.over) return;
        B.over = true;
        let winner = -1;
        // Showdown names the winning side, or both of a multi team ("A & B")
        if (ev && ev.winner) B.sides.forEach((S) => { if (winner < 0 && (S.name === ev.winner || String(ev.winner).split(" & ").indexOf(S.name) >= 0)) winner = S.i; });
        B.winner = winner;
        B.winTeam = winner >= 0 ? team(B.sides[winner]) : -1;
        let how = B.how || (winner >= 0 ? "won" : "tie");
        B.how = how;
        B.sides.forEach((S) => {
            let states = null;
            try { states = B.b ? B.b.sideState(S.sid) : null; } catch (e) { states = null; }
            if (S.kind === "player" || S.kind === "wild" || (S.kind === "npc" && S.keep)) writeBack(B, S, states);
            S.mons.forEach((m) => { if (m.hp <= 0 && S.kind === "player") { RM.mon.friendship(m, -1); m.ft = m.ft || Date.now(); } });
        });
        if (how === "fled") log(B, "Got away safely!", 16);
        if (how === "forfeit" && B.forfeitBy !== undefined) log(B, B.sides[B.forfeitBy].name.trim() + " forfeited.");
        B.sides.forEach((S) => {
            if (S.kind !== "player") return;
            let foes = foesOf(B, S), names = foes.map((F) => F.name.trim()).join(" and ");
            if (won(B, S) && foes[0].kind === "npc" && (!B.multi || S.i === winner)) log(B, "You defeated " + names + "!");
            else if (won(B, S) && foes[0].kind === "player" && (!B.multi || S.i === winner)) log(B, (v) => (v === S.i ? "You" : S.name) + (B.multi ? " and " + allyOf(B, S).name + " won the battle!" : " won the battle!"));
            if (winner >= 0 && !won(B, S) && how !== "forfeit") log(B, (v) => (v === S.i ? "You are" : S.name + " is") + " out of usable Pokemon!");
        });
        B.sides.forEach((S) => { if (S.kind === "player" && how !== "cancelled") awardExperience(B, S); });
        B.sides.forEach((S) => { if (S.kind === "player") savePlayer(B, S); });
        // caught: the Pokemon joins the party / PC
        if (how === "caught" && B.caught) {
            let S = B.sides.find((X) => X.kind === "player"), wild = B.sides.find((X) => X.kind === "wild");
            let p = S ? RM.online(S.uuid) : null, e = wild ? RPG.world.entityByUuid(wild.wildEntity) : null;
            let mon = B.caught.mon;
            if (p && mon) RPG.schedule(Math.max(1, B.t), () => RM.capture.finish(p, e, mon, B.caught.ball, true));
        }
        sendEvents(B);
        let wait = B.center ? Math.max(10, B.busyUntil - RPG.world.gameTime(B.center.dim) + 30) : 10;
        RPG.schedule(wait, () => cleanup(B));
        RM.fire("battleEnd", B, winner, how);
        B.sides.forEach((S) => {
            if (S.kind !== "npc" || !S.onEnd) return;
            try { S.onEnd(B, won(B, S) ? "npc" : winner >= 0 ? "player" : "none"); } catch (e) { RPG.log("[RagnaMon] npc battle end: " + e); }
        });
    }

    function cleanup(B) {
        if (!LIST[B.id]) return;
        B.over = true;
        B.sides.forEach((S) => {
            if (S.kind === "wild") {
                let e = RPG.world.entityByUuid(S.wildEntity);
                if (e && B.how !== "caught") {
                    let mon = S.mons[0];
                    if (mon.hp <= 0) {
                        e.removeTag("rm_battle"); e.setAI(true); e.invulnerable = false; e.setVar("rm", mon);
                        RM.world.rollDrops(mon).forEach((d) => RPG.world.dropItem(e.dimension, e.x, e.y + 0.3, e.z, d.item, d.count));
                        e.remove();
                    } else {
                        // Cobblemon heals a wild Pokemon that is still standing when its battle ends
                        RM.mon.healFull(mon);
                        e.setVar("rm", mon); e.removeTag("rm_battle"); e.setVar("rm.battle", null); e.setAI(true); e.setInvisible(false);
                        e.setHealth(e.maxHealth);
                    }
                }
            } else {
                Object.keys(S.entities).forEach((u) => { let e = RPG.world.entityByUuid(S.entities[u]); if (e) e.remove(); });
                S.entities = {};
            }
            Object.keys(B.spect || {}).forEach((u) => { let q = RM.online(u); if (q && !BY[u]) RPG.net.send(q, "rm_battle", { id: B.id, over: true, closed: true }); });
            B.spect = {};
            if (S.uuid) {
                delete BY[S.uuid];
                musicStop(S.uuid);
                let p = RM.online(S.uuid);
                if (p) {
                    sendTo(B, p, "rm_battle", { id: B.id, over: true, closed: true });
                    let lead = S.act.map((u) => (u ? monOf(S, u) : null)).find(alive);
                    if (lead && RM.out && RM.cfg("battle.sendOutAfterBattle", true)) RPG.schedule(5, () => RM.out.sendOut(p, lead.u, true));
                    RM.store.dirty(p);
                    if (S.levels && RM.evo) Object.keys(S.levels).forEach((u) => { let found = RM.store.find(p, u); if (found) { RM.evo.afterLevel(p, found.mon, S.levels[u]); RM.store.save(p, found.mon); } });
                }
            }
        });
        try { if (B.b && B.b.state !== "closed") B.b.end(); } catch (e) { /* already closed */ }
        delete LIST[B.id];
    }

    /**
     * Cobblemon's /spectatebattle: p watches the battle t is in, from t's side (HP in percent, no choices). Returns true,
     * or the reason it can't (p battles, t doesn't, too far: battle.maxSpectateDistance, default 64 blocks).
     */
    BT.spectate = function (p, t) {
        let B = BT.of(t);
        if (!B || B.over) return t.name + " is not in a battle.";
        if (BT.of(p)) return "You can't watch while you battle.";
        let max = RM.cfg("battle.maxSpectateDistance", 64);
        if (B.center && (p.dimension !== B.center.dim || Math.hypot(p.x - B.center.x, p.z - B.center.z) > max)) return "That battle is too far away (" + max + " blocks).";
        BT.unspectate(p);
        B.spect = B.spect || {};
        B.spect[p.uuid] = sideOf(B, t).i;
        SPECT[p.uuid] = B.id;
        RPG.net.send(p, "rm_battle", spectatorState(B, B.spect[p.uuid]));
        return true;
    };
    BT.unspectate = function (p) {
        let id = SPECT[p.uuid], B = id ? LIST[id] : null;
        delete SPECT[p.uuid];
        if (!B || !B.spect || B.spect[p.uuid] === undefined) return false;
        delete B.spect[p.uuid];
        RPG.net.send(p, "rm_battle", { id: B.id, over: true, closed: true });
        return true;
    };
    BT.spectators = function (B) { return Object.keys(B.spect || {}); };

    /** Ends a battle from outside: winner a side index or -1, how "left" | "cancelled" | "fled" | ... */
    BT.end = function (B, winner, how) {
        if (!B) return;
        // already decided and only waiting for its last animations: let the players go now
        if (B.over) { cleanup(B); return; }
        B.how = how || "cancelled";
        if (!B.b || B.b.ended || B.b.state === "error" || B.b.state === "closed") { finish(B, null); return; }
        if (winner === undefined || winner < 0) B.b.forceWin("");
        else B.b.forceWin(B.sides[winner].sid);
    };
    /** The first active Pokemon of a player's side, as {mon} (for the catch rate's level check). */
    BT.activeOf = function (p) {
        let B = BT.of(p); if (!B) return null;
        let S = sideOf(B, p); if (!S) return null;
        let m = activeMons(S).find(alive);
        return m ? { mon: m } : null;
    };
    BT.sideOf = sideOf;
    BT.active = function (S) { return activeMons(S)[0] || null; };
    BT.stateFor = stateFor;
    BT.flush = sendEvents;

    // ---------------------------------------------------------------------------------------------
    //  starting battles from the world
    // ---------------------------------------------------------------------------------------------
    /** A player throws (sends out) a party Pokemon at a wild one. */
    BT.startWild = function (p, wild, leadUid) {
        if (BT.of(p)) { RM.msg(p, "&cYou're already in a battle."); return null; }
        if (!RM.world.isWild(wild)) return null;
        if (wild.hasTag("rm_battle")) { RM.msg(p, "&cThat Pokemon is already battling."); return null; }
        if (p.distanceTo(wild) > RM.cfg("battle.wildMaxDistance", 12)) { RM.msg(p, "&cThat Pokemon is too far away."); return null; }
        if (!RM.store.firstAble(p)) { RM.msg(p, "&cYou don't have a Pokemon that can battle."); return null; }
        let mon = wild.getVar("rm", null);
        if (!mon || mon.hp <= 0) return null;
        RM.store.see(p, mon.sp);
        return BT.start({ kind: "wild", a: { player: p, lead: leadUid }, b: { wild: wild }, center: { dim: wild.dimension, x: (p.x + wild.x) / 2, y: (p.y + wild.y) / 2, z: (p.z + wild.z) / 2 } });
    };
    /** A trainer battle (server addons, NPCs): team is a list of Pokemon (RAGNAMON.create); format "singles" | "doubles" | "triples". */
    BT.startNpc = function (p, opts) {
        if (BT.of(p) || !RM.store.firstAble(p)) return null;
        let npc = opts.npc || null;
        // without an NPC entity the trainer "stands" 8 blocks in front of the player, so the battlers face each other
        let yaw = (p.yaw || 0) * Math.PI / 180;
        let at = npc ? null : { x: p.x - Math.sin(yaw) * 8, y: p.y, z: p.z + Math.cos(yaw) * 8 };
        let c = npc ? { dim: npc.dimension, x: (p.x + npc.x) / 2, y: p.y, z: (p.z + npc.z) / 2 } : { dim: p.dimension, x: (p.x + at.x) / 2, y: p.y, z: (p.z + at.z) / 2 };
        return BT.start({ kind: "npc", format: opts.format, dynamax: opts.dynamax, a: { player: p, lead: opts.lead }, b: { npc: npc, at: at, name: opts.name || (npc ? npc.customName || npc.name : "Trainer"), team: opts.team, ai: opts.ai, onEnd: opts.onEnd, keepState: opts.keepState, battleTheme: opts.battleTheme }, center: c, rewards: opts.rewards });
    };
    /**
     * A multi battle (2v2, Cobblemon's multi battles): four sides in Showdown's "multi" game type, sides 0 and 2
     * against 1 and 3, one Pokemon out per side. sides: [a, b, a2, b2] side specs (players or trainers, never wild).
     */
    BT.startMulti = function (sides, opts) {
        opts = opts || {};
        if (!sides || sides.length !== 4) return null;
        let players = sides.filter((x) => x && x.player).map((x) => x.player);
        if (players.some((p) => BT.of(p) || !RM.store.firstAble(p))) return null;
        let p0 = players[0];
        if (!p0) return null;
        let npcs = sides.filter((x) => x && x.npc).map((x) => x.npc);
        let pts = players.concat(npcs);
        let c = opts.center || { dim: p0.dimension, x: pts.reduce((a, e) => a + e.x, 0) / pts.length, y: p0.y, z: pts.reduce((a, e) => a + e.z, 0) / pts.length };
        // trainers without an entity stand 8 blocks in front of the first player, like startNpc
        let yaw = (p0.yaw || 0) * Math.PI / 180;
        let specs = sides.map((x, i) => {
            if (x.player) return { player: x.player, lead: x.lead };
            let at = x.npc ? null : { x: p0.x - Math.sin(yaw) * 8 + (i >= 2 ? 1.6 : 0), y: p0.y, z: p0.z + Math.cos(yaw) * 8 };
            return { npc: x.npc || null, at: at, name: x.name || (x.npc ? x.npc.customName || x.npc.name : "Trainer"), team: x.team, ai: x.ai, onEnd: x.onEnd, keepState: x.keepState, battleTheme: x.battleTheme };
        });
        let kind = specs.every((x) => x.player) ? "pvp" : "npc";
        return BT.start({ kind: kind, format: "multi", sides: specs, center: c, rewards: opts.rewards });
    };

    // multi battle teams: /pokebattle team <player> invites a partner, a team then challenges another team
    const TEAMS = {}, TEAM_INVITES = {};
    BT.partner = function (p) { let u = TEAMS[p.uuid]; let q = u ? RM.online(u) : null; if (!q && u) { delete TEAMS[p.uuid]; delete TEAMS[u]; } return q; };
    BT.teamInvite = function (p, q) {
        if (!q || q.uuid === p.uuid) { RM.msg(p, "&cNo such player."); return; }
        if (BT.partner(p)) { RM.msg(p, "&cYou already have a partner. /pokebattle team leave first."); return; }
        if (BT.partner(q)) { RM.msg(p, "&c" + q.name + " already has a partner."); return; }
        if (TEAM_INVITES[p.uuid] && TEAM_INVITES[p.uuid].from === q.uuid) { BT.teamAccept(p); return; }
        TEAM_INVITES[q.uuid] = { from: p.uuid, at: Date.now() };
        RM.msg(p, "&7Team invite sent to &f" + q.name + "&7.");
        q.tellRich([RM.cfg("prefix", ""), "&f" + p.name + " &ewants to team up for multi battles! ", { text: "&a[Accept]", command: "/pokebattle team accept", hover: "Team up" }]);
    };
    BT.teamAccept = function (p) {
        let c = TEAM_INVITES[p.uuid];
        delete TEAM_INVITES[p.uuid];
        let q = c && Date.now() - c.at < 60000 ? RM.online(c.from) : null;
        if (!q) { RM.msg(p, "&cYou have no team invite."); return; }
        if (BT.partner(p) || BT.partner(q)) { RM.msg(p, "&cOne of you already has a partner."); return; }
        TEAMS[p.uuid] = q.uuid; TEAMS[q.uuid] = p.uuid;
        RM.msg(p, "&aYou teamed up with &f" + q.name + "&a."); RM.msg(q, "&f" + p.name + " &ateamed up with you.");
    };
    BT.teamLeave = function (p) {
        let q = BT.partner(p);
        if (!q) { RM.msg(p, "&7You have no partner."); return; }
        delete TEAMS[p.uuid]; delete TEAMS[q.uuid];
        RM.msg(p, "&7You left the team."); RM.msg(q, "&7" + p.name + " left your team.");
    };

    const CHALLENGES = {};
    BT.challenge = function (p, q, format) {
        if (!q || q.uuid === p.uuid) return;
        if (format === "multi") {
            let pa = BT.partner(p), qa = q ? BT.partner(q) : null;
            if (!pa) { RM.msg(p, "&cTeam up first: /pokebattle team <player>."); return; }
            if (!qa) { RM.msg(p, "&c" + q.name + " has no partner."); return; }
            if (pa.uuid === q.uuid) { RM.msg(p, "&cThat's your partner."); return; }
        }
        format = SLOTS[format] ? format : "singles";
        if (BT.of(p) || BT.of(q)) { RM.msg(p, "&cOne of you is already battling."); return; }
        if (p.dimension !== q.dimension || p.distanceTo(q) > RM.cfg("battle.pvpMaxDistance", 32)) { RM.msg(p, "&c" + q.name + " is too far away."); return; }
        if (!RM.store.firstAble(p)) { RM.msg(p, "&cYou don't have a Pokemon that can battle."); return; }
        if (CHALLENGES[p.uuid] && CHALLENGES[p.uuid].from === q.uuid && Date.now() - CHALLENGES[p.uuid].at < 60000) { BT.accept(p); return; }
        CHALLENGES[q.uuid] = { from: p.uuid, at: Date.now(), format: format };
        RM.msg(p, "&7" + cap(format) + " battle challenge sent to &f" + q.name + "&7.");
        q.tellRich([RM.cfg("prefix", ""), "&f" + p.name + " &ewants to battle (" + format + ")! ", { text: "&a[Accept]", command: "/pokebattle accept", hover: "Accept the battle" }, " ", { text: "&c[Decline]", command: "/pokebattle deny", hover: "Decline" }]);
        q.playSound("minecraft:block.note_block.pling", 0.6, 1.4);
    };
    BT.accept = function (p) {
        let c = CHALLENGES[p.uuid];
        delete CHALLENGES[p.uuid];
        if (!c || Date.now() - c.at > 60000) { RM.msg(p, "&cYou have no battle challenge."); return; }
        let q = RM.online(c.from);
        if (!q) { RM.msg(p, "&cThat player left."); return; }
        if (!RM.store.firstAble(p)) { RM.msg(p, "&cYou don't have a Pokemon that can battle."); return; }
        if (c.format === "multi") {
            let qa = BT.partner(q), pa = BT.partner(p);
            if (!qa || !pa) { RM.msg(p, "&cBoth teams need two players."); return; }
            if (!BT.startMulti([{ player: q }, { player: p }, { player: qa }, { player: pa }])) RM.msg(p, "&cThe battle couldn't start (is everyone free, with a Pokemon that can battle?).");
            return;
        }
        if (!BT.start({ kind: "pvp", format: c.format, a: { player: q }, b: { player: p }, center: { dim: p.dimension, x: (p.x + q.x) / 2, y: p.y, z: (p.z + q.z) / 2 } })) RM.msg(p, "&cThe battle couldn't start.");
    };
    BT.deny = function (p) { let c = CHALLENGES[p.uuid]; delete CHALLENGES[p.uuid]; if (c) { let q = RM.online(c.from); if (q) RM.msg(q, "&c" + p.name + " declined the battle."); RM.msg(p, "&7Declined."); } };

    // ---------------------------------------------------------------------------------------------
    //  upkeep: distance, disconnects
    // ---------------------------------------------------------------------------------------------
    RPG.on("serverTick", () => {
        Object.keys(LIST).forEach((id) => {
            let B = LIST[id];
            if (B.over) return;
            let far = RM.cfg("battle.fleeDistance", 32);
            B.sides.forEach((S) => {
                if (!S.uuid || B.over) return;
                let p = RM.online(S.uuid);
                if (!p || !p.isAlive()) { BT.end(B, B.kind === "wild" ? -1 : foeOf(B, S).i, "left"); return; }
                if (p.dimension !== B.center.dim || Math.sqrt((p.x - B.center.x) * (p.x - B.center.x) + (p.z - B.center.z) * (p.z - B.center.z)) > far) {
                    if (B.kind === "wild") { RM.msg(p, "&7You left the battle."); BT.end(B, -1, "fled"); }
                    else { RM.msg(p, "&7You left the battle."); BT.end(B, foeOf(B, S).i, "left"); }
                }
            });
            let wild = B.sides.find((S) => S.kind === "wild");
            if (wild && !B.over && B.how !== "caught" && !RPG.world.entityByUuid(wild.wildEntity)) BT.end(B, -1, "cancelled");
        });
    });
    RPG.on("playerLeave", (p) => { let B = BT.of(p); if (B && !B.over) { let S = sideOf(B, p); BT.end(B, B.kind === "wild" ? -1 : foeOf(B, S).i, "left"); } });
    RPG.net.on("rm_battle", (p, d) => BT.choose(p, d));
})();
