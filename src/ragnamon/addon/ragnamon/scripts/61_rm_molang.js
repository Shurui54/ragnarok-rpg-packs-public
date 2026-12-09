// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - a MoLang subset for Cobblemon's NPC and dialogue data
// =====================================================================================
//  Cobblemon writes its dialogue actions, conditions and party pool numbers in MoLang
//  ("q.dialogue.set_page('battle')", "q.npc.can_battle", "v.next = 'quitter';"). This is a
//  small interpreter for the part of MoLang that data uses:
//    numbers, 'strings' (\' escapes), true / false, q. c. v. t. (query. context. variable.
//    temp.) paths, calls with arguments, ! - * / + - < <= > >= == != && ||, a ? b : c, the
//    binary conditional a ? b (b when a, else 0), parentheses, assignments (v.x = ...),
//    "return x", and statements separated by ";". A member that is a function is called when
//    it is read without parentheses (q.player.username), as in MoLang. Booleans are 1 and 0;
//    anything missing reads as 0.
//  RM.molang.run(src, env) runs statements and gives the last value (or the returned one);
//  env = {q: {...}, c: {...}, v: {...}, t: {...}} holds plain objects and functions.
// =====================================================================================

RM.molang = {};
(function () {
    const M = RM.molang;
    const CACHE = {};
    const ALIAS = { query: "q", context: "c", variable: "v", temp: "t", math: "math" };

    function tokenize(src) {
        let out = [], i = 0, s = String(src);
        while (i < s.length) {
            let ch = s.charAt(i);
            if (/\s/.test(ch)) { i++; continue; }
            if (ch === "'" || ch === "\"") {
                let q = ch, str = "";
                i++;
                while (i < s.length && s.charAt(i) !== q) {
                    if (s.charAt(i) === "\\" && i + 1 < s.length) { str += s.charAt(i + 1); i += 2; continue; }
                    str += s.charAt(i++);
                }
                i++;
                out.push({ k: "str", v: str });
                continue;
            }
            if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(s.charAt(i + 1)))) {
                let m = /^[0-9]*\.?[0-9]+(e[-+]?[0-9]+)?f?/i.exec(s.slice(i));
                out.push({ k: "num", v: parseFloat(m[0]) });
                i += m[0].length;
                continue;
            }
            if (/[A-Za-z_]/.test(ch)) {
                let m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i));
                out.push({ k: "id", v: m[0] });
                i += m[0].length;
                continue;
            }
            let two = s.substr(i, 2);
            if (["==", "!=", "<=", ">=", "&&", "||", "??", "->"].indexOf(two) >= 0) { out.push({ k: "op", v: two }); i += 2; continue; }
            if ("+-*/!<>?:()[],.;={}".indexOf(ch) >= 0) { out.push({ k: "op", v: ch }); i++; continue; }
            throw new Error("MoLang: unexpected '" + ch + "'");
        }
        return out;
    }

    // ------------------------------------------------------------------ parser (recursive descent)
    function parse(src) {
        let toks = tokenize(src), p = 0;
        const peek = (v) => toks[p] && toks[p].k === "op" && toks[p].v === v;
        const take = (v) => { if (peek(v)) { p++; return true; } return false; };
        const expect = (v) => { if (!take(v)) throw new Error("MoLang: expected '" + v + "' in " + src); };
        function statements(endBrace) {
            let list = [];
            while (p < toks.length && !(endBrace && peek("}"))) {
                if (take(";")) continue;
                list.push(statement());
            }
            return { t: "block", list: list };
        }
        function statement() {
            if (toks[p] && toks[p].k === "id" && toks[p].v === "return") { p++; return { t: "return", e: expr() }; }
            return assignable();
        }
        /** An expression that may be an assignment (statements and the branches of a ? b : c). */
        function assignable() {
            let e = expr();
            if (take("=")) return { t: "assign", target: e, e: assignable() };
            return e;
        }
        function expr() { return ternary(); }
        function ternary() {
            let c = nullish();
            if (take("?")) {
                let a = assignable();
                if (take(":")) return { t: "if", c: c, a: a, b: assignable() };
                return { t: "if", c: c, a: a, b: null };
            }
            return c;
        }
        function nullish() { let l = or(); while (take("??")) l = { t: "??", l: l, r: or() }; return l; }
        function or() { let l = and(); while (take("||")) l = { t: "||", l: l, r: and() }; return l; }
        function and() { let l = cmp(); while (take("&&")) l = { t: "&&", l: l, r: cmp() }; return l; }
        function cmp() {
            let l = add();
            for (;;) {
                let op = ["==", "!=", "<=", ">=", "<", ">"].find((o) => peek(o));
                if (!op) return l;
                p++;
                l = { t: "bin", op: op, l: l, r: add() };
            }
        }
        function add() {
            let l = mul();
            for (;;) { if (take("+")) l = { t: "bin", op: "+", l: l, r: mul() }; else if (take("-")) l = { t: "bin", op: "-", l: l, r: mul() }; else return l; }
        }
        function mul() {
            let l = unary();
            for (;;) { if (take("*")) l = { t: "bin", op: "*", l: l, r: unary() }; else if (take("/")) l = { t: "bin", op: "/", l: l, r: unary() }; else return l; }
        }
        function unary() {
            if (take("!")) return { t: "not", e: unary() };
            if (take("-")) return { t: "neg", e: unary() };
            return postfix(primary());
        }
        function primary() {
            let tk = toks[p++];
            if (!tk) throw new Error("MoLang: unexpected end of " + src);
            if (tk.k === "num") return { t: "lit", v: tk.v };
            if (tk.k === "str") return { t: "lit", v: tk.v };
            if (tk.k === "op" && tk.v === "(") { let e = expr(); expect(")"); return e; }
            if (tk.k === "op" && tk.v === "{") { let b = statements(true); expect("}"); return b; }
            if (tk.k === "id") {
                let v = tk.v.toLowerCase();
                if (v === "true") return { t: "lit", v: 1 };
                if (v === "false") return { t: "lit", v: 0 };
                return { t: "name", v: ALIAS[v] || v };
            }
            throw new Error("MoLang: unexpected '" + tk.v + "' in " + src);
        }
        function postfix(e) {
            for (;;) {
                if (take(".")) {
                    let tk = toks[p++];
                    if (!tk || tk.k !== "id") throw new Error("MoLang: a name must follow '.' in " + src);
                    e = { t: "get", o: e, k: tk.v };
                } else if (take("(")) {
                    let args = [];
                    if (!take(")")) { do { args.push(expr()); } while (take(",")); expect(")"); }
                    e = { t: "call", f: e, args: args };
                } else if (take("[")) {
                    let k = expr(); expect("]");
                    e = { t: "index", o: e, k: k };
                } else return e;
            }
        }
        return statements(false);
    }
    M.parse = function (src) {
        let k = String(src);
        if (!CACHE[k]) CACHE[k] = parse(k);
        return CACHE[k];
    };

    // ------------------------------------------------------------------ evaluation
    const RET = {};
    const num = (v) => (typeof v === "number" ? v : typeof v === "boolean" ? (v ? 1 : 0) : typeof v === "string" ? (v === "" ? 0 : 1) : v ? 1 : 0);
    const truthy = (v) => (typeof v === "string" ? v !== "" && v !== "0" && v !== "false" : num(v) !== 0);
    /** A value as read (a function read without parentheses is called, like MoLang's query functions). */
    function read(v) { return typeof v === "function" ? v() : v; }
    function member(o, k) {
        if (o === null || o === undefined) return 0;
        if (typeof o !== "object" && typeof o !== "function") return 0;
        let v = o[k];
        if (v === undefined) v = o[k.toLowerCase()];
        return v === undefined ? 0 : v;
    }
    function evalNode(n, env, raw) {
        switch (n.t) {
            case "lit": return n.v;
            case "block": {
                let last = 0;
                for (let i = 0; i < n.list.length; i++) {
                    let r = evalNode(n.list[i], env);
                    if (r === RET) return RET;
                    last = r;
                }
                return last;
            }
            case "return": env.__ret = read(evalNode(n.e, env)); return RET;
            case "name": { let v = n.v === "math" ? MATH : env[n.v]; if (v === undefined) v = 0; return raw ? v : read(v); }
            case "get": { let v = member(evalNode(n.o, env), n.k); return raw ? v : read(v); }
            case "index": { let o = evalNode(n.o, env), k = evalNode(n.k, env); let v = o && typeof o === "object" ? o[k] : 0; return v === undefined ? 0 : read(v); }
            case "call": {
                let f = evalNode(n.f, env, true);
                if (typeof f !== "function") return 0;
                let r = f.apply(null, n.args.map((a) => evalNode(a, env)));
                return r === undefined || r === null ? 0 : r === true ? 1 : r === false ? 0 : r;
            }
            case "assign": {
                let v = evalNode(n.e, env);
                if (n.target.t !== "get") return v;
                let o = evalNode(n.target.o, env, true);
                if (o && typeof o === "object") o[n.target.k] = v;
                return v;
            }
            case "not": return truthy(evalNode(n.e, env)) ? 0 : 1;
            case "neg": return -num(evalNode(n.e, env));
            case "&&": return truthy(evalNode(n.l, env)) && truthy(evalNode(n.r, env)) ? 1 : 0;
            case "||": return truthy(evalNode(n.l, env)) || truthy(evalNode(n.r, env)) ? 1 : 0;
            case "??": { let l = evalNode(n.l, env); return l === 0 || l === null || l === undefined ? evalNode(n.r, env) : l; }
            case "if": {
                if (truthy(evalNode(n.c, env))) return evalNode(n.a, env);
                return n.b ? evalNode(n.b, env) : 0;
            }
            case "bin": {
                let l = evalNode(n.l, env), r = evalNode(n.r, env);
                switch (n.op) {
                    case "+": return typeof l === "string" || typeof r === "string" ? str(l) + str(r) : num(l) + num(r);
                    case "-": return num(l) - num(r);
                    case "*": return num(l) * num(r);
                    case "/": return num(r) === 0 ? 0 : num(l) / num(r);
                    case "==": return eq(l, r) ? 1 : 0;
                    case "!=": return eq(l, r) ? 0 : 1;
                    case "<": return num(l) < num(r) ? 1 : 0;
                    case "<=": return num(l) <= num(r) ? 1 : 0;
                    case ">": return num(l) > num(r) ? 1 : 0;
                    case ">=": return num(l) >= num(r) ? 1 : 0;
                }
            }
        }
        return 0;
    }
    function str(v) {
        if (typeof v === "string") return v;
        if (typeof v === "number") return Math.round(v) === v ? String(v) : String(Math.round(v * 1000) / 1000);
        return v ? String(v) : "";
    }
    function eq(a, b) {
        if (typeof a === "string" || typeof b === "string") return str(a).toLowerCase() === str(b).toLowerCase();
        return num(a) === num(b);
    }
    const MATH = {
        abs: Math.abs, floor: Math.floor, ceil: Math.ceil, round: Math.round, sqrt: Math.sqrt, min: Math.min, max: Math.max, pow: Math.pow,
        clamp: (v, a, b) => Math.max(a, Math.min(b, v)), random: (a, b) => a + Math.random() * (b - a),
        random_integer: (a, b) => Math.floor(a + Math.random() * (b - a + 1)), die_roll: (n, a, b) => { let t = 0; for (let i = 0; i < n; i++) t += a + Math.random() * (b - a); return t; },
        sin: (d) => Math.sin(d * Math.PI / 180), cos: (d) => Math.cos(d * Math.PI / 180), mod: (a, b) => a % b, lerp: (a, b, t) => a + (b - a) * t, pi: () => Math.PI
    };

    /** Runs MoLang statements (a string, or a list of them: Cobblemon's action arrays) and gives the last value. */
    M.run = function (src, env) {
        if (src === undefined || src === null || src === "") return 0;
        if (typeof src === "number" || typeof src === "boolean") return num(src);
        env = env || {};
        ["q", "c", "v", "t"].forEach((k) => { if (!env[k]) env[k] = {}; });
        let list = Array.isArray(src) ? src : [src];
        let last = 0;
        for (let i = 0; i < list.length; i++) {
            let r;
            try { r = evalNode(M.parse(list[i]), env); }
            catch (e) { RPG.log("[RagnaMon] MoLang " + JSON.stringify(list[i]) + ": " + e.message); return 0; }
            if (r === RET) { let v = env.__ret; delete env.__ret; return v; }
            last = r;
        }
        return last;
    };
    M.bool = function (src, env, fallback) { if (src === undefined || src === null || src === "") return !!fallback; return truthy(M.run(src, env)); };
    M.number = function (src, env, fallback) { if (src === undefined || src === null || src === "") return fallback || 0; let v = num(M.run(src, env)); return isNaN(v) ? fallback || 0 : v; };
    M.text = function (src, env) { return str(M.run(src, env)); };
    M.truthy = truthy;
    M.str = str;
})();
