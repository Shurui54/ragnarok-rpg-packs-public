// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - dialogues (Cobblemon's Dialogue, DialoguePage, ActiveDialogue and its inputs)
// =====================================================================================
//  A dialogue is Cobblemon's JSON: speakers (name and face), pages (id, speaker, lines, input),
//  an initializationAction and an escapeAction. Lines, names and every action are MoLang (the
//  subset in 61_rm_molang.js). A page's input is:
//    nothing           click to go to the next page (the last page closes)
//    "expression"      run when the player clicks on (usually q.dialogue.set_page('...'))
//    {type: "option", vertical, options: [{text, value, action, isVisible, isSelectable}]}
//    {type: "text", action}          a text field; v.input / the action's q.input hold the text
//    {type: "auto-continue", delay, allowSkip, showTimer}   moves on after delay seconds
//  Queries the data can use: q.player (username, uuid, level, data.<key>, main_held_item.is_of(id),
//  has_item(id), face(left)), q.npc (see 63_rm_npcs.js), q.dialogue (set_page(id or number),
//  next_page(), close(), current_page_number), v.* (this dialogue's variables).
//  The client draws Cobblemon's DialogueScreen layout (client/scripts/45_rm_dialogue.js).
//  Data: data/ragnamon/npcs.json "dialogues"; server addons add their own with RAGNAMON.dialogue(id, def).
// =====================================================================================

RM.dialogue = {};
(function () {
    const D = RM.dialogue;
    const DEFS = {};
    const ACTIVE = {};      // player uuid -> active dialogue
    D.DEFS = DEFS;
    D.ACTIVE = ACTIVE;

    /** Ids are "namespace:name"; Cobblemon's own ids ("cobblemon:npc-example") find RagnaMon's port of them. */
    function key(id) {
        let k = String(id || "").toLowerCase();
        if (k.indexOf(":") < 0) k = "ragnamon:" + k;
        return k.replace(/^cobblemon:/, "ragnamon:");
    }
    D.key = key;
    D.define = function (id, def) { DEFS[key(id)] = def; return key(id); };
    D.get = function (id) { return DEFS[key(id)] || null; };
    D.list = function () { return Object.keys(DEFS).sort(); };

    // ------------------------------------------------------------------ MoLang structs
    /** q.player: what Cobblemon's player struct gives the dialogue data. */
    D.playerStruct = function (p) {
        let data = p.getVar("rm.npcdata", null) || {};
        let dataProxy = {};
        Object.keys(data).forEach((k) => { dataProxy[k] = data[k]; });
        return {
            username: p.name, name: p.name, uuid: p.uuid, level: () => p.level || 0, is_player: 1,
            // Cobblemon's player data: q.player.data() (or q.player.data.key) and q.player.save_data()
            data: () => dataProxy,
            save_data: () => { let d = {}; Object.keys(dataProxy).forEach((k) => { let v = dataProxy[k]; if (typeof v !== "function" && typeof v !== "object") d[k] = v; }); p.setVar("rm.npcdata", d); return 1; },
            set_data: (k, v) => { dataProxy[String(k)] = v; let d = p.getVar("rm.npcdata", null) || {}; d[String(k)] = v; p.setVar("rm.npcdata", d); return 1; },
            main_held_item: () => {
                let id = String(p.getHeldItem() || "minecraft:air");
                return { id: id, is_of: (x) => (id === String(x) || id === String(x).replace(/^cobblemon:/, "ragnamon:") || id === "ragnarok_rpg:" + String(x).replace(/^.*:/, "rm_")) ? 1 : 0 };
            },
            has_item: (x) => (p.countItem(String(x)) > 0 ? 1 : 0),
            party_count: () => RM.store.party(p).length,
            in_battle: () => (RM.battle.of(p) ? 1 : 0),
            face: (left) => ({ face: "player", left: left === undefined ? 1 : left, id: p.entityId, name: p.name }),
            tell: (msg) => { p.tell(String(msg)); return 1; },
            run_command: (cmd) => { RPG.server.runCommand(String(cmd).replace(/\{player\}/g, p.name)); return 1; }
        };
    };

    function faceOf(A, sp, env) {
        if (!sp || sp.face === undefined || sp.face === null) return null;
        let f = sp.face;
        if (typeof f === "string") { let r = RM.molang.run(f, env); return r && typeof r === "object" ? r : null; }
        if (typeof f === "object" && (f.type === "artificial" || f.modelType)) {
            let id = String(f.identifier || "").replace(/^.*:/, "");
            if ((f.modelType || "pokemon") === "pokemon" && RM.species(id)) {
                let mon = RM.mon.create(id, 1, { shiny: (f.aspects || []).indexOf("shiny") >= 0 });
                return { face: "mon", left: f.isLeftSide === undefined ? 1 : (f.isLeftSide ? 1 : 0), model: RM.modelOf(mon) };
            }
            if (f.modelType === "npc" || f.skin) return { face: "npc", left: f.isLeftSide ? 1 : 0, skin: f.skin || RM.npcs.skinPath(id) };
        }
        return null;
    }
    function speakerName(sp, env) {
        if (!sp || sp.name === undefined || sp.name === null) return "";
        if (typeof sp.name === "string") return sp.name;
        if (sp.name.type === "expression") return RM.molang.text(sp.name.expression, env);
        return String(sp.name.text || "");
    }
    function lineText(l, env) {
        if (typeof l === "string") return l;
        if (l && l.type === "expression") return RM.molang.text(l.expression, env);
        return l && l.text ? String(l.text) : "";
    }

    function env(A, p) {
        let npc = A.npc ? RPG.world.entityByUuid(A.npc) : null;
        let q = { player: D.playerStruct(p), dialogue: dialogueStruct(A, p) };
        if (npc && RM.npcs) q.npc = RM.npcs.struct(npc, p);
        let e = { q: q, c: { player: q.player, npc: q.npc || 0, dialogue: q.dialogue }, v: A.v, t: {} };
        e.q.input = A.lastInput !== undefined ? A.lastInput : "";
        return e;
    }
    function dialogueStruct(A, p) {
        return {
            set_page: (x) => { setPage(A, p, x); return 1; },
            next_page: () => { setPage(A, p, A.page + 1); return 1; },
            close: () => { D.close(p); return 1; },
            input: (value) => { D.input(p, { a: "value", value: value === undefined ? "" : String(value) }); return 1; },
            current_page_number: () => A.page,
            id: A.id
        };
    }

    // ------------------------------------------------------------------ the flow
    /** Opens a dialogue for a player, as an NPC (an entity or null). False when the dialogue doesn't exist. */
    D.open = function (p, id, npc) {
        let def = typeof id === "object" && id ? id : D.get(id);
        if (!def || !def.pages || !def.pages.length) return false;
        D.close(p, true);
        let A = { id: typeof id === "object" ? "ragnamon:inline" : key(id), def: def, page: 0, npc: npc ? npc.uuid : null, v: {}, seq: 0, closed: false, sent: false };
        ACTIVE[p.uuid] = A;
        if (def.initializationAction) RM.molang.run(def.initializationAction, env(A, p));
        if (A.closed || ACTIVE[p.uuid] !== A) return true;
        A.sent = true;
        sendPage(A, p);
        RM.fire("dialogueOpen", p, A.id, npc || null);
        return true;
    };
    /** One page of an NPC (or nobody) saying something; clicking closes it. */
    D.say = function (p, npc, text) {
        return D.open(p, { speakers: { npc: { name: { type: "expression", expression: "q.npc.name" }, face: "q.npc.face(false);" } },
            pages: [{ id: "say", speaker: npc ? "npc" : "", lines: String(text).split("\n") }] }, npc);
    };
    D.active = function (p) { return ACTIVE[p.uuid] || null; };
    D.close = function (p, silent) {
        let A = ACTIVE[p.uuid];
        if (!A) return;
        A.closed = true;
        delete ACTIVE[p.uuid];
        if (!silent || A.sent) RPG.net.send(p, "rm_dialogue", { close: true, seq: ++A.seq });
    };
    function pageIndex(A, x) {
        let pages = A.def.pages;
        if (typeof x === "string" && !/^\d+$/.test(x)) return pages.findIndex((pg) => pg.id === x);
        return parseInt(x, 10);
    }
    function setPage(A, p, x) {
        if (A.closed) return;
        let i = pageIndex(A, x);
        if (i === A.def.pages.length) { D.close(p); return; }
        if (!(i >= 0 && i < A.def.pages.length)) { RPG.log("[RagnaMon] dialogue " + A.id + " has no page " + x); return; }
        A.page = i;
        A.lastInput = undefined;
        A.pageSeq = (A.pageSeq || 0) + 1;
        if (A.sent) sendPage(A, p);
    }
    function inputOf(pg) {
        let inp = pg.input;
        if (inp === undefined || inp === null) return { type: "none" };
        if (typeof inp === "string" || Array.isArray(inp)) return { type: "expression", action: inp };
        return inp;
    }
    function sendPage(A, p) {
        let pg = A.def.pages[A.page], e = env(A, p);
        let sp = (A.def.speakers || {})[pg.speaker] || null;
        let inp = inputOf(pg), out = { kind: "next" };
        if (inp.type === "option") {
            out = { kind: "option", vertical: !!inp.vertical, options: [] };
            (inp.options || []).forEach((o, i) => {
                if (o.isVisible !== undefined && !RM.molang.bool(o.isVisible, e, true)) return;
                out.options.push({ text: lineText(o.text, e), value: o.value !== undefined ? String(o.value) : String(i), ok: o.isSelectable === undefined ? true : RM.molang.bool(o.isSelectable, e, true) });
            });
        } else if (inp.type === "text") out = { kind: "text" };
        else if (inp.type === "auto-continue" || inp.type === "auto") out = { kind: "auto", delay: inp.delay || 5, skip: inp.allowSkip !== false, timer: !!inp.showTimer };
        let timeout = inp.timeout ? { duration: inp.timeout.duration || inp.timeout.delay || 0, action: inp.timeout.action || null } :
            out.kind === "auto" ? { duration: out.delay, action: inp.action || null, auto: true } : null;
        if (timeout && timeout.duration > 0) {
            let seq = A.pageSeq = (A.pageSeq || 0) + 1, page = A.page;
            out.deadline = timeout.duration;
            out.timer = out.kind !== "auto" || out.timer;
            RPG.schedule(Math.round(timeout.duration * 20), () => {
                if (ACTIVE[p.uuid] !== A || A.page !== page || A.pageSeq !== seq) return;
                if (timeout.action) RM.molang.run(timeout.action, env(A, p)); else if (timeout.auto) setPage(A, p, A.page + 1);
                else D.close(p);
            });
        }
        RPG.net.send(p, "rm_dialogue", { id: A.id, seq: ++A.seq, page: A.page, name: speakerName(sp, e), face: faceOf(A, sp, e),
            lines: (pg.lines || []).map((l) => lineText(l, e)), input: out,
            bg: pg.background ? String(pg.background).replace(/^cobblemon:/, "ragnamon:") : null, color: pg.textColor ? "#" + String(pg.textColor).replace(/^#/, "") : null });
    }
    /** What the client sent: {a: "next"} | {a: "option", value} | {a: "text", value} | {a: "escape"}. */
    D.input = function (p, d) {
        let A = ACTIVE[p.uuid];
        if (!A || !d) return;
        let pg = A.def.pages[A.page], inp = inputOf(pg), page = A.page, e;
        if (d.page !== undefined && (d.page | 0) !== page) return;
        if (d.a === "escape") {
            let esc = pg.escapeAction || A.def.escapeAction;
            if (esc) RM.molang.run(esc, env(A, p)); else D.close(p);
            // an escape action that neither closed nor turned the page keeps the dialogue open
            if (ACTIVE[p.uuid] === A && A.page === page) sendPage(A, p);
            return;
        }
        if (d.a === "value") d = { a: inp.type === "text" ? "text" : inp.type === "option" ? "option" : "next", value: d.value };
        if (d.a === "option" && inp.type === "option") {
            e = env(A, p);
            let opt = (inp.options || []).find((o, i) => (o.value !== undefined ? String(o.value) : String(i)) === String(d.value));
            if (!opt) return;
            if (opt.isVisible !== undefined && !RM.molang.bool(opt.isVisible, e, true)) return;
            if (opt.isSelectable !== undefined && !RM.molang.bool(opt.isSelectable, e, true)) return;
            A.lastInput = String(d.value);
            A.v.selected_option = A.lastInput;
            e.q.input = A.lastInput;
            if (opt.action !== undefined) RM.molang.run(opt.action, e);
            return;
        }
        if (d.a === "text" && inp.type === "text") {
            A.lastInput = String(d.value || "").slice(0, 256);
            A.v.input = A.lastInput;
            A.v.selected_option = A.lastInput;
            e = env(A, p);
            if (inp.action !== undefined) RM.molang.run(inp.action, e); else setPage(A, p, A.page + 1);
            return;
        }
        if (d.a === "next") {
            if (inp.type === "expression") { RM.molang.run(inp.action, env(A, p)); return; }
            if (inp.type === "none" || ((inp.type === "auto-continue" || inp.type === "auto") && inp.allowSkip !== false)) setPage(A, p, A.page + 1);
        }
    };
    RPG.net.on("rm_dialogue", (p, d) => D.input(p, d));
    RPG.on("playerLeave", (p) => { delete ACTIVE[p.uuid]; });

    // ------------------------------------------------------------------ data
    (function () {
        let data = null;
        try { data = RPG.files.readFrom("ragnamon", "ragnamon/npcs.json"); } catch (e) { data = null; }
        D.DATA = data || {};
        Object.keys((data && data.dialogues) || {}).forEach((id) => D.define(id, data.dialogues[id]));
    })();
})();
