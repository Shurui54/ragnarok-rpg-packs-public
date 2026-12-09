// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon (client) - battle visuals (Cobblemon's move animations, made with the toolkit's effects)
// =====================================================================================
//  The server sends "rm_vfx" to everyone near a battle: a move (with its type, category, contact
//  and sound flags and its targets), a hit, a status, a stat change, healing, a faint, a send-out
//  or recall, a capture, Mega Evolution, Terastallization, and weather and terrain starting or
//  ending. Every move gets a visual from its type and category (an impact for contact moves, a
//  projectile, beam, stream, bolt, shockwave, falling rocks, leaves, wind, ripples, sound rings, an
//  aura for moves on the user); the most common moves have their own (HAND below).
//
//  Drawn with vanilla particle sprites (tinted, additive where they glow) and RPG.world3d lines,
//  billboards, bolts and text, so nothing extra is needed from the art pack. A budget caps the
//  sprites made per tick and shrinks with the number of battles going on around you.
// =====================================================================================
(function () {
    const V = { list: [], seq: 0, spent: 0, battles: {}, weather: {}, fields: {} };
    RMC.vfx = V;
    V.errors = 0; V.total = 0;
    const MAX_FX = 40;
    const keys = RPG.platform && RPG.platform.has && RPG.platform.has("particleKeys");
    const N = (base, n) => { let a = []; for (let i = 0; i < n; i++) a.push("minecraft:" + base + "_" + i); return a; };
    const TX = { gen: N("generic", 8), spark: N("spark", 8), smoke: N("big_smoke", 12), glitter: N("glitter", 8), sweep: N("sweep", 8),
        cherry: N("cherry", 12), soul: N("soul", 11), explo: N("explosion", 16), effect: N("effect", 8), spell: N("spell", 8), splash: N("splash", 4),
        sonic: N("sonic_boom", 16), pop: N("bubble_pop", 5), flame: "minecraft:flame", sflame: "minecraft:soul_fire_flame", glow: "minecraft:glow",
        glint: "minecraft:glint", bubble: "minecraft:bubble", flash: "minecraft:flash", crit: "minecraft:critical_hit", ench: "minecraft:enchanted_hit",
        note: "minecraft:note", heart: "minecraft:heart", drip: "minecraft:drip_fall", lava: "minecraft:lava" };
    const GLOW_PNG = "minecraft:textures/particle/glow.png";
    // per type: colours light to dark, sprites, whether they glow (additive) or are solid bits (opaque), whether they take a tint
    const TY = {
        normal: { c: ["#FFFFFF", "#E8E8DA", "#A8A898"], tex: TX.gen, hit: [TX.crit] },
        fire: { c: ["#FFF3A0", "#FF9A2E", "#E0421A"], tex: [TX.flame], add: true, raw: true, hit: [TX.flame], smoke: true },
        water: { c: ["#E0F6FF", "#3FA5FF", "#2060D0"], tex: [TX.bubble].concat(TX.splash), raw: true, hit: TX.splash },
        grass: { c: ["#D8FFB0", "#62D14F", "#2E8A30"], tex: TX.cherry, hit: TX.cherry },
        electric: { c: ["#FFFFE8", "#FFE24A", "#FFB800"], tex: TX.spark, add: true, hit: TX.spark },
        ice: { c: ["#FFFFFF", "#A8F4FF", "#54C8F2"], tex: TX.glitter, add: true, hit: TX.glitter },
        fighting: { c: ["#FFE8D0", "#EF565D", "#A02028"], tex: TX.gen, hit: TX.sweep },
        poison: { c: ["#F4D0FF", "#C050F0", "#702090"], tex: TX.spell, hit: TX.spell },
        ground: { c: ["#F8E0B0", "#D8A050", "#8A6030"], tex: TX.smoke, hit: TX.smoke },
        flying: { c: ["#FFFFFF", "#D0D8FF", "#A0A8F0"], tex: TX.sweep, hit: TX.sweep },
        psychic: { c: ["#FFE0F0", "#FF5E9E", "#C02870"], tex: [TX.glint, TX.ench], add: true, hit: [TX.ench] },
        bug: { c: ["#F4FFA0", "#C0D020", "#708010"], tex: TX.gen, hit: TX.gen },
        rock: { c: ["#E8D8B0", "#B7A16E", "#6E5E40"], tex: TX.gen, opaque: true, hit: TX.gen },
        ghost: { c: ["#E8E0FF", "#9C80F7", "#402870"], tex: TX.soul, add: true, hit: TX.soul },
        dragon: { c: ["#E8ECFF", "#7580FF", "#5030C0"], tex: TX.spell, add: true, hit: TX.spell },
        dark: { c: ["#B8C0D0", "#4A5060", "#141420"], tex: TX.smoke, hit: TX.smoke },
        steel: { c: ["#FFFFFF", "#C8D8E8", "#8098B0"], tex: TX.spark, add: true, hit: [TX.crit] },
        fairy: { c: ["#FFF4FC", "#FF9FE5", "#E060C0"], tex: [TX.glint, TX.glint, TX.heart], add: true, hit: [TX.glint] }
    };
    const STAT_COLOR = { atk: "#FF6040", def: "#FFB030", spa: "#C060FF", spd: "#50D070", spe: "#FF70C0", accuracy: "#FFFFFF", evasion: "#E0E0FF" };
    const BALL_COLOR = { poke_ball: "#FF4040", great_ball: "#4080FF", ultra_ball: "#FFD030", master_ball: "#B050FF", safari_ball: "#60B040",
        dive_ball: "#40B0FF", net_ball: "#40C8C0", nest_ball: "#A0D040", luxury_ball: "#404040", premier_ball: "#FFFFFF", quick_ball: "#40A0FF",
        dusk_ball: "#40C040", heal_ball: "#FF80C0", timer_ball: "#FF6040", repeat_ball: "#FF8020", love_ball: "#FF60A0", moon_ball: "#6080C0",
        friend_ball: "#40C040", lure_ball: "#4060FF", level_ball: "#FFC020", heavy_ball: "#808890", fast_ball: "#FF9020", beast_ball: "#4090FF",
        dream_ball: "#FF80D0", sport_ball: "#FF8020", park_ball: "#FFD040", cherish_ball: "#E02030" };

    // ---------------------------------------------------------------------------------------------
    //  budget and helpers
    // ---------------------------------------------------------------------------------------------
    /** Sprites allowed this tick: 240 shared out between the battles near you (at least 40 each). */
    function budget() {
        let now = RPG.nowMs(), n = 0;
        Object.keys(V.battles).forEach((b) => { if (now - V.battles[b].at < 8000) n++; else delete V.battles[b]; });
        return Math.max(40, Math.floor(240 / Math.max(1, n)));
    }
    let cap = 240;
    function spr(o) {
        if (V.spent >= cap) return false;
        V.spent++;
        try { V.total++; return RPG.particles.sprite(o); } catch (e) { V.errors++; if (V.strict) throw e; return false; }
    }
    function pick(a) { return Array.isArray(a) ? a[Math.floor(Math.random() * a.length)] : a; }
    function rnd(a, b) { return a + Math.random() * (b - a); }
    function ent(id) { try { return id === null || id === undefined ? null : RPG.world.entity(id); } catch (e) { return null; } }
    function mid(e, f) { return { x: e.x, y: e.y + e.height * (f === undefined ? 0.55 : f), z: e.z }; }
    function lerp(a, b, t) { return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }; }
    function dist(a, b) { return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y) + (a.z - b.z) * (a.z - b.z)); }
    function id() { return "rmvfx_" + (++V.seq); }
    function rgb(hex) { let h = String(hex).replace("#", ""); if (h.length === 8) h = h.slice(2); return [parseInt(h.substr(0, 2), 16), parseInt(h.substr(2, 2), 16), parseInt(h.substr(4, 2), 16)]; }
    function fadeTo(hex) { return "#00" + String(hex).replace("#", "").slice(-6); }
    /** One tinted sprite with a type's look: colour light to dark, fading out. */
    function typed(st, o) {
        let tex = o.texture || pick(st.tex);
        let s = { texture: tex, x: o.x, y: o.y, z: o.z, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, size: o.size || 0.2, life: o.life || 14,
            gravity: o.gravity || 0, friction: o.friction === undefined ? 0.92 : o.friction, collide: false, fullbright: !st.opaque,
            blend: st.opaque ? "opaque" : st.add ? "additive" : "translucent", roll: [0, 6.28], rollSpeed: o.rollSpeed || 0, animate: !!o.animate };
        let c0 = o.color || (st.raw ? "#FFFFFF" : st.c[Math.floor(Math.random() * 2)]);
        if (keys && !st.opaque) { s.colors = [c0, st.raw ? "#FFFFFF" : st.c[2], fadeTo(st.raw ? "#FFFFFF" : st.c[2])]; s.sizes = o.sizes || [1, 1, 0.4]; }
        else { s.color = c0; s.fade = st.opaque ? 4 : "life"; }
        return spr(s);
    }
    function burst(p, st, n, speed, size, life) {
        for (let i = 0; i < n; i++) {
            let a = Math.random() * 6.283, b = Math.acos(rnd(-1, 1)), v = speed * rnd(0.4, 1);
            typed(st, { x: p.x, y: p.y, z: p.z, vx: Math.sin(b) * Math.cos(a) * v, vy: Math.cos(b) * v, vz: Math.sin(b) * Math.sin(a) * v,
                size: size * rnd(0.7, 1.3), life: life * rnd(0.7, 1.2), friction: 0.85, gravity: st.opaque ? 0.8 : 0 });
        }
    }
    function flash(p, color, size) {
        spr({ texture: TX.flash, x: p.x, y: p.y, z: p.z, size: size || 1.2, life: 4, color: color || "#FFFFFF", blend: "additive", fullbright: true, collide: false,
            fade: "life", grow: 0.2 });
    }
    function ringAt(p, st, r, n, vy) {
        for (let i = 0; i < n; i++) {
            let a = i / n * 6.283;
            typed(st, { x: p.x + Math.cos(a) * r * 0.2, y: p.y, z: p.z + Math.sin(a) * r * 0.2, vx: Math.cos(a) * r * 0.12, vy: vy || 0, vz: Math.sin(a) * r * 0.12,
                size: 0.22, life: 12, friction: 0.88 });
        }
    }
    function add(fx) {
        if (V.list.length >= MAX_FX) { let old = V.list.shift(); if (old.done) try { old.done(); } catch (e) {} }
        fx.age = 0;
        V.list.push(fx);
        return fx;
    }

    // ---------------------------------------------------------------------------------------------
    //  the pieces moves are made of
    // ---------------------------------------------------------------------------------------------
    /** A hit on a target: a flash, sprites flying off, a slash for cutting and fighting moves, a crit star. */
    function impact(tgt, st, power, extra) {
        let p = mid(tgt);
        flash(p, st.c[0], 0.6 + power * 0.6);
        burst(p, st, Math.round(8 + 10 * power), 0.25 + 0.2 * power, 0.22, 12);
        if (st.hit) for (let i = 0; i < 2 + Math.round(power * 2); i++) typed(st, { texture: pick(st.hit), x: p.x + rnd(-0.3, 0.3) * tgt.width, y: p.y + rnd(-0.3, 0.3) * tgt.height, z: p.z + rnd(-0.3, 0.3) * tgt.width, size: 0.45, life: 8, animate: st.hit === TX.sweep || st.hit === TX.spark });
        if (extra === "slash") spr({ texture: TX.sweep, animate: true, x: p.x, y: p.y, z: p.z, size: 1 + tgt.width * 0.6, life: 8, color: st.c[0], blend: "additive", fullbright: true, collide: false });
        if (st.smoke) for (let i = 0; i < 4; i++) spr({ texture: pick(TX.smoke), x: p.x, y: p.y, z: p.z, vy: 0.04, vx: rnd(-0.05, 0.05), vz: rnd(-0.05, 0.05), size: 0.5, life: 20, color: "#404040", alpha: 0.6, fade: "life", collide: false });
    }
    /** An orb (a glowing billboard with a trail) from the user to the target, then the hit. arc: height of a lob. */
    function projectile(src, tgt, st, o) {
        o = o || {};
        let a = mid(src), b = mid(tgt), ticks = o.ticks || Math.round(Math.max(6, Math.min(16, dist(a, b) * 1.6))), bid = id(), size = o.size || 0.55;
        add({ life: ticks, step: function (age) {
            let t = age / ticks, p = lerp(a, b = mid(tgt), t);
            p.y += (o.arc || 0) * Math.sin(t * Math.PI);
            try { RPG.world3d.billboard(bid, { x: p.x, y: p.y, z: p.z, size: size * (o.grow ? 0.5 + t : 1), texture: GLOW_PNG, color: st.c[1], blend: "additive", ticks: 3 }); } catch (e) {}
            for (let i = 0; i < (o.trail || 2); i++) typed(st, { x: p.x + rnd(-0.1, 0.1), y: p.y + rnd(-0.1, 0.1), z: p.z + rnd(-0.1, 0.1), size: size * 0.45, life: 10, friction: 0.8 });
        }, end: function () { try { RPG.world3d.remove(bid); } catch (e) {} if (!o.miss) impact(tgt, st, o.power || 0.6); } });
    }
    /** A beam: an additive ribbon with a white core from the user to the target for a while, sparks along it. */
    function beam(src, tgt, st, o) {
        o = o || {};
        let ticks = o.ticks || 14, w = o.width || 0.32, l1 = id(), l2 = id();
        add({ life: ticks, step: function (age) {
            let a = mid(src), b = mid(tgt), grow = Math.min(1, (age + 1) / 4), fade = age > ticks - 4 ? (ticks - age) / 4 : 1;
            let e = lerp(a, b, grow);
            try {
                RPG.world3d.line(l1, { from: [a.x, a.y, a.z], to: [e.x, e.y, e.z], width: w * fade, color: st.c[1], alpha: 0.85, blend: "additive", ticks: 3 });
                RPG.world3d.line(l2, { from: [a.x, a.y, a.z], to: [e.x, e.y, e.z], width: w * 0.35 * fade, color: "#FFFFFF", alpha: 0.95, blend: "additive", ticks: 3 });
            } catch (ex) {}
            for (let i = 0; i < 3; i++) { let p = lerp(a, e, Math.random()); typed(st, { x: p.x, y: p.y, z: p.z, vx: rnd(-0.03, 0.03), vy: rnd(-0.03, 0.03), vz: rnd(-0.03, 0.03), size: w * 0.6, life: 8 }); }
            if (grow >= 1 && age % 3 === 0 && !o.miss) burst(b, st, 4, 0.2, 0.25, 8);
        }, end: function () { try { RPG.world3d.remove(l1); RPG.world3d.remove(l2); } catch (e) {} if (!o.miss) impact(tgt, st, o.power || 0.8); } });
    }
    function zigzag(a, b, n, amp) {
        let pts = [];
        for (let i = 0; i <= n; i++) {
            let p = lerp(a, b, i / n), k = i === 0 || i === n ? 0 : amp;
            pts.push(p.x + rnd(-k, k), p.y + rnd(-k, k), p.z + rnd(-k, k));
        }
        return pts;
    }
    /** Lightning between two points (or from the sky), rebuilt every tick. */
    function bolt(src, tgt, st, o) {
        o = o || {};
        let ticks = o.ticks || 10, bid = id();
        add({ life: ticks, step: function (age) {
            let b = mid(tgt), a = o.sky ? { x: b.x + rnd(-0.5, 0.5), y: b.y + 8, z: b.z + rnd(-0.5, 0.5) } : mid(src);
            let n = Math.max(4, Math.round(dist(a, b) * 2));
            try { RPG.world3d.bolt(bid, { paths: [{ points: zigzag(a, b, n, 0.35), width: 0.09 }, { points: zigzag(a, b, n, 0.5), width: 0.04, alpha: 0.7 }], color: st.c[1], glow: 1.2, ticks: 2 }); } catch (e) {}
            if (age % 2 === 0) burst(b, st, 3, 0.25, 0.2, 6);
        }, end: function () { try { RPG.world3d.remove(bid); } catch (e) {} if (!o.miss) impact(tgt, st, o.power || 0.8); } });
    }
    /** A stream of sprites poured from the user at the target (Flamethrower, Water Gun, Hydro Pump). */
    function stream(src, tgt, st, o) {
        o = o || {};
        let ticks = o.ticks || 14, per = o.per || 5, speed = o.speed || 0.7;
        add({ life: ticks, step: function (age) {
            let a = mid(src), b = mid(tgt), d = dist(a, b) || 1, life = Math.max(4, Math.round(d / speed));
            for (let i = 0; i < per; i++) {
                let j = o.spread || 0.05;
                typed(st, { x: a.x, y: a.y, z: a.z, vx: (b.x - a.x) / d * speed + rnd(-j, j), vy: (b.y - a.y) / d * speed + rnd(-j, j), vz: (b.z - a.z) / d * speed + rnd(-j, j),
                    size: (o.size || 0.3) * rnd(0.7, 1.2), life: life, friction: 1, sizes: [0.6, 1.2, 1.6] });
            }
            if (age > life && age % 3 === 0 && !o.miss) burst(b, st, 4, 0.18, 0.3, 8);
        }, end: function () { if (!o.miss) impact(tgt, st, o.power || 0.7); } });
    }
    /** A shockwave along the ground (Earthquake, Bulldoze) with dust, felt by every target. */
    function shock(src, targets, st, o) {
        o = o || {};
        let c = src ? { x: src.x, y: src.y + 0.1, z: src.z } : mid(targets[0], 0.05), ticks = 12;
        add({ life: ticks, step: function (age) {
            let r = 0.6 + age * 0.45, n = 10 + age;
            for (let i = 0; i < n; i++) {
                let a = Math.random() * 6.283;
                typed(st, { x: c.x + Math.cos(a) * r, y: c.y + 0.05, z: c.z + Math.sin(a) * r, vy: rnd(0.05, 0.18), vx: Math.cos(a) * 0.06, vz: Math.sin(a) * 0.06, size: 0.45, life: 14, gravity: 0.3 });
            }
        }, end: function () { targets.forEach((t) => { if (!o.miss) impact(t, st, 0.8); }); } });
    }
    /** Bits falling on the target from above (Rock Slide, Stone Edge, Meteor Mash's stars). */
    function rain(tgt, st, o) {
        o = o || {};
        let ticks = o.ticks || 12;
        add({ life: ticks, step: function (age) {
            let b = mid(tgt, 0);
            for (let i = 0; i < 3; i++) typed(st, { x: b.x + rnd(-1, 1) * (tgt.width + 0.5), y: b.y + tgt.height + rnd(2.5, 4), z: b.z + rnd(-1, 1) * (tgt.width + 0.5),
                vy: -0.35, size: rnd(0.25, 0.45), life: 14, friction: 1, gravity: 0.6, rollSpeed: 0.2 });
        }, end: function () { if (!o.miss) impact(tgt, st, o.power || 0.8); } });
    }
    /** Leaves, petals or feathers swirling from the user into the target. */
    function swirl(src, tgt, st, o) {
        o = o || {};
        let ticks = o.ticks || 14;
        add({ life: ticks, step: function (age) {
            let a = mid(src), b = mid(tgt), t = Math.min(1, age / (ticks * 0.7));
            for (let i = 0; i < 4; i++) {
                let s = Math.random() * t, p = lerp(a, b, s), ang = age * 0.6 + i * 1.57, r = 0.45 * (1 - s * 0.5);
                typed(st, { x: p.x + Math.cos(ang) * r, y: p.y + Math.sin(ang) * r, z: p.z + Math.sin(ang) * r * 0.6, size: 0.25, life: 10, rollSpeed: 0.3 });
            }
        }, end: function () { if (!o.miss) impact(tgt, st, o.power || 0.6, "slash"); } });
    }
    /** Air slicing round the target (Gust, Air Slash, Hurricane). */
    function wind(tgt, st, o) {
        o = o || {};
        let ticks = o.ticks || 12;
        add({ life: ticks, step: function (age) {
            let b = mid(tgt, 0);
            for (let i = 0; i < 3; i++) {
                let ang = age * 0.7 + i * 2.09, r = tgt.width * 0.7 + 0.4;
                spr({ texture: pick(TX.sweep), animate: true, x: b.x + Math.cos(ang) * r, y: b.y + age / ticks * tgt.height * 1.2, z: b.z + Math.sin(ang) * r, size: 0.7, life: 7,
                    color: st.c[0], alpha: 0.85, blend: "translucent", collide: false, fullbright: true });
            }
        }, end: function () { if (!o.miss) impact(tgt, st, o.power || 0.6, "slash"); } });
    }
    /** Rings rippling round the target (Psychic, Confusion, Extrasensory). */
    function ripple(src, tgt, st, o) {
        o = o || {};
        let ticks = o.ticks || 14;
        add({ life: ticks, step: function (age) {
            if (age % 3 !== 0) return;
            ringAt(mid(tgt), st, 1 + tgt.width, 14, 0);
            ringAt(mid(src), st, 0.6, 6, 0.02);
        }, end: function () { if (!o.miss) impact(tgt, st, o.power || 0.6); } });
    }
    /** Sound: rings travelling from the user to the target (Hyper Voice, Bug Buzz, Growl, Roar). */
    function sound(src, tgt, st, o) {
        o = o || {};
        let ticks = o.ticks || 14;
        add({ life: ticks, step: function (age) {
            if (age % 3 !== 0) return;
            let a = mid(src), b = tgt ? mid(tgt) : { x: a.x + 2, y: a.y, z: a.z };
            spr({ texture: pick(TX.sonic), animate: true, x: a.x + (b.x - a.x) * 0.15, y: a.y, z: a.z + (b.z - a.z) * 0.15, vx: (b.x - a.x) * 0.06, vy: (b.y - a.y) * 0.06, vz: (b.z - a.z) * 0.06,
                size: 0.8, life: 14, color: st.c[1], blend: "additive", fullbright: true, collide: false, friction: 1, grow: 0.05 });
            if (age % 6 === 0) spr({ texture: TX.note, x: a.x, y: a.y + 0.4, z: a.z, vy: 0.05, size: 0.25, life: 16, color: st.c[1], fade: "life", collide: false });
        }, end: function () { if (tgt && !o.miss && o.hit) impact(tgt, st, 0.5); } });
    }
    /** An aura round the user (Swords Dance, Calm Mind, Dragon Dance): sprites spiralling up, a ring at the feet. */
    function aura(src, st, o) {
        o = o || {};
        let ticks = o.ticks || 16;
        add({ life: ticks, step: function (age) {
            let b = mid(src, 0), r = src.width * 0.6 + 0.35;
            for (let i = 0; i < 3; i++) {
                let ang = age * 0.5 + i * 2.09;
                typed(st, { x: b.x + Math.cos(ang) * r, y: b.y + age / ticks * src.height, z: b.z + Math.sin(ang) * r, vy: 0.04, size: 0.25, life: 12 });
            }
            if (age === 0) ringAt({ x: b.x, y: b.y + 0.1, z: b.z }, st, 1.2, 16, 0);
        } });
    }
    /** A shield bubble round the user (Protect, Detect, Reflect...). */
    function shield(src, st) {
        let ticks = 14, b = id();
        add({ life: ticks, step: function (age) {
            let p = mid(src, 0.5), r = Math.max(src.width, src.height) * 0.75 + 0.3;
            try { RPG.world3d.billboard(b, { x: p.x, y: p.y, z: p.z, size: r * 2, texture: GLOW_PNG, color: st.c[1], alpha: 0.35 * (1 - age / ticks), blend: "additive", ticks: 3 }); } catch (e) {}
            for (let i = 0; i < 4; i++) {
                let u = Math.random() * 6.283, v = Math.acos(rnd(-1, 1));
                typed(st, { x: p.x + Math.sin(v) * Math.cos(u) * r, y: p.y + Math.cos(v) * r, z: p.z + Math.sin(v) * Math.sin(u) * r, size: 0.15, life: 6 });
            }
        }, end: function () { try { RPG.world3d.remove(b); } catch (e) {} } });
    }
    /** A cloud of powder settling on the target (Sleep Powder, Stun Spore, Poison Powder, Spore). */
    function powder(tgt, st, color) {
        let ticks = 14;
        add({ life: ticks, step: function () {
            let b = mid(tgt, 1);
            for (let i = 0; i < 4; i++) spr({ texture: pick(TX.gen), x: b.x + rnd(-1, 1) * tgt.width, y: b.y + rnd(0, 0.6), z: b.z + rnd(-1, 1) * tgt.width,
                vy: -0.03, size: 0.18, life: 20, color: color, fade: "life", collide: false, fullbright: true });
        } });
    }

    // ---------------------------------------------------------------------------------------------
    //  moves: hand-tuned ones first, then a visual from the type and category
    // ---------------------------------------------------------------------------------------------
    const HAND = {
        thunderbolt: "bolt", thundershock: "bolt", discharge: "bolt", zapcannon: "bolt", thunder: "skybolt", boltstrike: "bolt", electroball: "orb",
        thunderwave: "spark", nuzzle: "impact", spark: "impact", wildcharge: "impact", voltswitch: "orb", chargebeam: "beam", risingvoltage: "bolt",
        flamethrower: "stream", fireblast: "stream", ember: "orbs", firespin: "stream", heatwave: "stream", overheat: "stream", inferno: "stream",
        willowisp: "orbs", mysticalfire: "orb", flareblitz: "impact", flamecharge: "impact", firepunch: "impact", lavaplume: "shock", eruption: "rain",
        watergun: "stream", hydropump: "stream", bubblebeam: "stream", bubble: "orbs", scald: "stream", surf: "wave", muddywater: "wave", waterpulse: "orb",
        aquajet: "impact", waterfall: "impact", liquidation: "impact", whirlpool: "stream", brine: "stream", snipeshot: "orb",
        razorleaf: "leaves", magicalleaf: "leaves", leafstorm: "leaves", petalblizzard: "leaves", petaldance: "leaves", energyball: "orb", solarbeam: "beam",
        gigadrain: "drain", megadrain: "drain", absorb: "drain", leechlife: "drain", drainpunch: "drain", hornleech: "drain", leechseed: "orbs", bulletseed: "orbs",
        sleeppowder: "powder", stunspore: "powder", poisonpowder: "powder", spore: "powder", synthesis: "heal", ingrain: "aura",
        icebeam: "beam", aurorabeam: "beam", blizzard: "wind", icywind: "wind", powdersnow: "wind", iceshard: "orbs", freezedry: "beam", frostbreath: "stream",
        psychic: "ripple", confusion: "ripple", extrasensory: "ripple", psybeam: "beam", psyshock: "orbs", futuresight: "skyorb", zenheadbutt: "impact",
        shadowball: "orb", nightshade: "beam", hex: "ripple", shadowclaw: "slash", phantomforce: "impact", lick: "impact", confuseray: "orb",
        dragonpulse: "orb", dragonbreath: "stream", dracometeor: "rain", outrage: "impact", dragonclaw: "slash", dragondance: "aura",
        darkpulse: "ripple", crunch: "bite", bite: "bite", suckerpunch: "impact", nightslash: "slash", foulplay: "impact", knockoff: "impact",
        sludgebomb: "orb", sludgewave: "shock", gunkshot: "orb", toxic: "orb", poisonjab: "impact", acid: "orbs", acidspray: "orb", venoshock: "orb",
        earthquake: "shock", bulldoze: "shock", magnitude: "shock", earthpower: "shock", mudslap: "orbs", mudshot: "orbs", dig: "impact", sandattack: "powder",
        rockslide: "rain", stoneedge: "rain", rockthrow: "rain", rocktomb: "rain", ancientpower: "orbs", powergem: "orb", stealthrock: "hazard", rockblast: "orbs",
        gust: "wind", airslash: "wind", hurricane: "wind", aircutter: "wind", aerialace: "slash", bravebird: "impact", wingattack: "slash", peck: "impact", drillpeck: "impact",
        fly: "impact", roost: "heal", tailwind: "wind", defog: "wind", whirlwind: "wind",
        bugbuzz: "sound", signalbeam: "beam", xscissor: "slash", uturn: "impact", stringshot: "stream", pinmissile: "orbs",
        aurasphere: "orb", focusblast: "orb", closecombat: "impact", vacuumwave: "orb", bulkup: "aura",
        flashcannon: "beam", meteormash: "impact", ironhead: "impact", bulletpunch: "impact", irondefense: "aura", steelwing: "slash",
        moonblast: "orb", dazzlinggleam: "burst", drainingkiss: "drain", playrough: "impact", charm: "spark", fairywind: "wind", sweetkiss: "spark",
        hyperbeam: "beam", gigaimpact: "impact", swift: "orbs", triattack: "orbs", hypervoice: "sound", boomburst: "sound", roar: "sound", growl: "sound",
        screech: "sound", sing: "sound", supersonic: "sound", perishsong: "sound", round: "sound", echoedvoice: "sound", snore: "sound", uproar: "sound",
        quickattack: "dash", extremespeed: "dash", tackle: "impact", bodyslam: "impact", doubleedge: "impact", slash: "slash", cut: "slash", scratch: "slash", furyswipes: "slash",
        swordsdance: "aura", nastyplot: "aura", calmmind: "aura", agility: "aura", growth: "aura", workup: "aura", shellsmash: "aura", coil: "aura", quiverdance: "aura",
        protect: "shield", detect: "shield", kingsshield: "shield", spikyshield: "shield", banefulbunker: "shield", reflect: "shield", lightscreen: "shield", auroraveil: "shield",
        substitute: "aura", recover: "heal", softboiled: "heal", moonlight: "heal", morningsun: "heal", rest: "heal", wish: "heal", healpulse: "heal", milkdrink: "heal", slackoff: "heal",
        spikes: "hazard", toxicspikes: "hazard", stickyweb: "hazard", explosion: "explode", selfdestruct: "explode", mistyexplosion: "explode",
        selfdestructbomb: "explode", splash: "aura", celebrate: "aura", teleport: "aura", haze: "powder", mist: "powder", smokescreen: "powder"
    };
    function hurtTargets(d, src, tgts, st) { tgts.forEach((t) => { if (!d.miss) impact(t, st, 0.7); }); }
    function playMove(d) {
        let src = ent(d.e), st = TY[d.t] || TY.normal;
        if (!src) return;
        let tgts = (d.to || []).map(ent).filter((t) => t && t.id !== src.id);
        let miss = !!d.miss, kind = HAND[d.m];
        let tg = d.tg || "normal";
        let self = tg === "self" || tg === "adjacentAllyOrSelf" || tg === "allySide" || tg === "allies" || tg === "allyTeam";
        if (!kind) {
            if (d.c === "X") kind = self ? "aura" : tg === "foeSide" ? "hazard" : tg === "all" ? "field" : d.snd ? "sound" : "spark";
            else if (d.snd) kind = "sound";
            else if (d.c === "P") kind = d.ct ? (d.t === "dark" || d.t === "steel" || d.t === "bug" || d.t === "grass" ? "slash" : "impact")
                : d.t === "ground" ? "shock" : d.t === "rock" ? "rain" : d.t === "flying" ? "wind" : d.t === "grass" ? "leaves" : "orbs";
            else {
                let name = String(d.m);
                if (/beam|ray$/.test(name)) kind = "beam";
                else kind = { electric: "bolt", fire: "stream", water: "stream", grass: "leaves", ice: "beam", psychic: "ripple", ground: "shock", rock: "rain",
                    flying: "wind", ghost: "orb", dark: "ripple", dragon: "orb", fairy: "orb", poison: "orb", fighting: "orb", bug: "orbs", steel: "beam", normal: "orb" }[d.t] || "orb";
            }
        }
        if (!tgts.length && kind !== "aura" && kind !== "shield" && kind !== "heal" && kind !== "field" && kind !== "explode" && kind !== "hazard") kind = "aura";
        let t0 = tgts[0];
        switch (kind) {
            case "impact": case "dash": case "bite": case "slash":
                if (kind === "dash") try { RPG.trails.set(id(), { entity: src.id, life: 8, width: 0.4, color: st.c[0], alpha: 0.7, blend: "additive", samples: 10 }); } catch (e) {}
                // the server moves the attacker; the hit lands as it arrives
                add({ life: d.ct ? 4 : 1, step: function () {}, end: function () { tgts.forEach((t) => { if (!miss) impact(t, st, kind === "dash" ? 0.6 : 0.9, kind === "slash" || kind === "bite" ? "slash" : null); }); } });
                break;
            case "orb": tgts.forEach((t) => projectile(src, t, st, { miss: miss, power: 0.8 })); break;
            case "orbs":
                // a volley of three small shots
                tgts.forEach((t) => [0, 3, 6].forEach((delay) => add({ life: delay + 1, step() {}, end() { projectile(src, t, st, { miss: miss, size: 0.3, ticks: 7, trail: 1, power: 0.4 }); } })));
                break;
            case "skyorb": tgts.forEach((t) => rain(t, st, { miss: miss, ticks: 8 })); break;
            case "beam": tgts.forEach((t) => beam(src, t, st, { miss: miss, width: d.m === "hyperbeam" || d.m === "solarbeam" ? 0.6 : 0.32, ticks: d.m === "hyperbeam" ? 20 : 14 })); break;
            case "bolt": tgts.forEach((t) => bolt(src, t, st, { miss: miss })); break;
            case "skybolt": tgts.forEach((t) => bolt(src, t, st, { miss: miss, sky: true, ticks: 12, power: 1 })); break;
            case "stream": tgts.forEach((t) => stream(src, t, st, { miss: miss, size: d.m === "hydropump" || d.m === "fireblast" || d.m === "overheat" ? 0.45 : 0.3, per: d.m === "ember" ? 2 : 5 })); break;
            case "wave": tgts.forEach((t) => stream(src, t, st, { miss: miss, size: 0.6, per: 8, spread: 0.25, speed: 0.5, ticks: 16 })); break;
            case "shock": shock(src, tgts, st, { miss: miss }); break;
            case "rain": tgts.forEach((t) => rain(t, st, { miss: miss, ticks: d.m === "dracometeor" || d.m === "eruption" ? 16 : 12, power: 0.9 })); break;
            case "leaves": tgts.forEach((t) => swirl(src, t, st, { miss: miss })); break;
            case "wind": tgts.forEach((t) => wind(t, st, { miss: miss })); break;
            case "ripple": tgts.forEach((t) => ripple(src, t, st, { miss: miss })); break;
            case "sound": if (tgts.length) tgts.forEach((t) => sound(src, t, st, { miss: miss, hit: d.c !== "X" })); else sound(src, null, st, {}); break;
            case "drain": tgts.forEach((t) => { projectile(src, t, st, { miss: miss, size: 0.35, power: 0.5 }); if (!miss) add({ life: 10, step() {}, end() { projectile(t, src, TY.grass, { miss: true, size: 0.3, ticks: 10 }); healFx(src); } }); }); break;
            case "powder": tgts.forEach((t) => powder(t, st, { sleeppowder: "#80E070", stunspore: "#F0E040", poisonpowder: "#C060F0", spore: "#A0C060" }[d.m] || st.c[1])); break;
            case "spark": tgts.forEach((t) => projectile(src, t, st, { miss: true, size: 0.3, ticks: 8 })); if (t0 && !miss) add({ life: 8, step() {}, end() { burst(mid(t0), st, 10, 0.15, 0.2, 14); } }); break;
            case "burst": burst(mid(src), st, 30, 0.5, 0.25, 14); tgts.forEach((t) => { if (!miss) add({ life: 5, step() {}, end() { impact(t, st, 0.6); } }); }); break;
            case "explode": flash(mid(src), "#FFF0C0", 3); for (let i = 0; i < 6; i++) spr({ texture: TX.explo, animate: true, x: src.x + rnd(-1, 1), y: src.y + rnd(0, src.height), z: src.z + rnd(-1, 1), size: 1.4, life: 12, collide: false, fullbright: true }); hurtTargets(d, src, tgts, st); break;
            case "hazard": tgts.forEach((t) => { for (let i = 0; i < 8; i++) typed(st, { x: t.x + rnd(-1.2, 1.2), y: t.y + 0.15, z: t.z + rnd(-1.2, 1.2), vy: 0.15, size: 0.25, life: 20, gravity: 0.5 }); }); if (!tgts.length) aura(src, st, {}); break;
            case "heal": healFx(src); break;
            case "shield": shield(src, st); break;
            case "field": burst(mid(src), st, 20, 0.4, 0.25, 16); break;
            default: aura(src, st, {}); break;
        }
    }

    // ---------------------------------------------------------------------------------------------
    //  everything else a battle shows
    // ---------------------------------------------------------------------------------------------
    function healFx(e) {
        add({ life: 14, step: function (age) {
            let b = mid(e, 0);
            for (let i = 0; i < 2; i++) spr({ texture: pick(TX.glitter), x: b.x + rnd(-0.6, 0.6) * e.width, y: b.y + rnd(0, e.height), z: b.z + rnd(-0.6, 0.6) * e.width,
                vy: 0.06, size: 0.18, life: 16, color: "#80FF90", blend: "additive", fullbright: true, fade: "life", collide: false });
            if (age % 5 === 0) spr({ texture: TX.heart, x: b.x + rnd(-0.4, 0.4), y: b.y + e.height + 0.1, z: b.z + rnd(-0.4, 0.4), vy: 0.04, size: 0.2, life: 16, fade: 6, collide: false });
        } });
    }
    function statusFx(e, s) {
        if (s === "slp") {
            [0, 8, 16].forEach((delay, i) => add({ life: delay + 1, step() {}, end() {
                let tid = id(), t0 = RPG.nowMs();
                try { RPG.world3d.text(tid, { x: e.x + 0.2 * i, y: e.y + e.height + 0.3 + i * 0.25, z: e.z, text: "&f&lZ", scale: 1.2 + i * 0.4, ticks: 20 }); } catch (ex) {}
            } }));
            return;
        }
        let look = { brn: [TY.fire, 18], par: [TY.electric, 14], psn: [TY.poison, 18], tox: [TY.poison, 22], frz: [TY.ice, 16] }[s];
        if (!look) return;
        add({ life: look[1], step: function (age) {
            let b = mid(e, 0);
            for (let i = 0; i < 3; i++) typed(look[0], { x: b.x + rnd(-0.5, 0.5) * e.width, y: b.y + rnd(0.1, 1) * e.height, z: b.z + rnd(-0.5, 0.5) * e.width, vy: s === "frz" ? 0 : 0.05, size: 0.25, life: 12 });
            if (s === "par" && age % 5 === 0) bolt(e, e, TY.electric, { ticks: 3, miss: true });
            if (s === "frz" && age === 0) flash(mid(e), "#C8F8FF", 1.5);
        } });
    }
    function statFx(e, stat, up, n) {
        let c = STAT_COLOR[stat] || "#FFFFFF", ticks = 10 + 4 * Math.min(3, n || 1);
        add({ life: ticks, step: function () {
            let b = mid(e, up ? 0 : 1);
            for (let i = 0; i < 3; i++) spr({ texture: pick(TX.spark), x: b.x + rnd(-0.6, 0.6) * e.width, y: b.y + rnd(0, 0.4) * e.height, z: b.z + rnd(-0.6, 0.6) * e.width,
                vy: up ? 0.12 : -0.1, size: 0.22, life: 12, color: up ? c : "#6080FF", blend: "additive", fullbright: true, fade: "life", collide: false, friction: 1 });
        } });
    }
    function sendOutFx(d) {
        let e = ent(d.e), from = ent(d.from);
        if (!e) return;
        let p = mid(e, 0.5), col = BALL_COLOR[d.ball] || "#FFFFFF";
        if (from) {
            let l = id(), a = mid(from, 0.7);
            try { RPG.world3d.line(l, { from: [a.x, a.y, a.z], to: [p.x, p.y, p.z], width: 0.12, color: "#FFFFFF", alpha: 0.8, blend: "additive", ticks: 5 }); } catch (ex) {}
        }
        flash(p, "#FFFFFF", 1.5 + e.height * 0.5);
        burst(p, { c: [col, "#FFFFFF", col], tex: TX.glitter, add: true }, 18, 0.35, 0.2, 12);
        ringAt({ x: e.x, y: e.y + 0.1, z: e.z }, { c: ["#FFFFFF", col, col], tex: TX.gen, add: true }, 1.4, 18, 0);
        if (d.sh) for (let i = 0; i < 8; i++) spr({ texture: TX.glint, x: p.x + rnd(-1, 1) * e.width, y: p.y + rnd(-0.5, 0.8) * e.height, z: p.z + rnd(-1, 1) * e.width,
            size: 0.3, life: 18, color: "#FFE060", blend: "additive", fullbright: true, fade: 8, collide: false });
    }
    function recallFx(d) {
        let p = { x: d.x, y: d.y, z: d.z }, to = ent(d.to);
        flash(p, "#FF5050", 1 + (d.h || 1) * 0.5);
        burst(p, { c: ["#FFB0B0", "#FF4040", "#C02020"], tex: TX.glitter, add: true }, 14, 0.2, 0.2, 10);
        if (to) {
            let l = id(), a = mid(to, 0.7);
            try { RPG.world3d.line(l, { from: [p.x, p.y, p.z], to: [a.x, a.y, a.z], width: 0.18, color: "#FF4040", alpha: 0.85, blend: "additive", ticks: 6 }); } catch (ex) {}
        }
    }
    function faintFx(e) {
        add({ life: 16, step: function () {
            let b = mid(e, 0.3);
            spr({ texture: pick(TX.soul), animate: true, x: b.x + rnd(-0.4, 0.4) * e.width, y: b.y, z: b.z + rnd(-0.4, 0.4) * e.width, vy: 0.05, size: 0.3, life: 18,
                color: "#C8C8D8", alpha: 0.8, fade: "life", collide: false });
        } });
    }
    function caughtFx(e) {
        let p = mid(e, 0.5);
        for (let i = 0; i < 12; i++) spr({ texture: TX.glint, x: p.x, y: p.y, z: p.z, vx: rnd(-0.2, 0.2), vy: rnd(0.05, 0.25), vz: rnd(-0.2, 0.2), size: 0.3, life: 20,
            color: "#FFE060", blend: "additive", fullbright: true, fade: 8, gravity: 0.2, collide: false });
    }
    function megaFx(e, color) {
        add({ life: 20, step: function (age) {
            let b = mid(e, 0), r = e.width + 0.6 - age * 0.02;
            for (let i = 0; i < 4; i++) {
                let ang = age * 0.4 + i * 1.57, c = color || ["#FF5050", "#FFD030", "#50E070", "#50A0FF", "#C060FF"][(age + i) % 5];
                spr({ texture: TX.glint, x: b.x + Math.cos(ang) * r, y: b.y + age / 20 * e.height * 1.3, z: b.z + Math.sin(ang) * r, size: 0.25, life: 10, color: c, blend: "additive", fullbright: true, fade: "life", collide: false });
            }
            if (age === 19) flash(mid(e), color || "#FFFFFF", 2 + e.height);
        } });
    }

    // weather and terrain: drawn round the battle until the server says they ended (or 2 minutes of silence)
    const WEATHER = {
        rain: (c) => { for (let i = 0; i < 6; i++) spr({ texture: TX.drip, x: c.x + rnd(-5, 5), y: c.y + rnd(4, 6), z: c.z + rnd(-5, 5), vy: -0.6, size: 0.12, life: 12, color: "#80B0FF", gravity: 0.5, collide: true, fade: 3 }); },
        sun: (c) => { if (Math.random() < 0.6) spr({ texture: TX.glow, x: c.x + rnd(-4, 4), y: c.y + rnd(0.5, 3), z: c.z + rnd(-4, 4), vy: 0.02, size: 0.25, life: 30, color: "#FFE080", blend: "additive", fullbright: true, fade: "life", collide: false }); },
        sand: (c) => { for (let i = 0; i < 4; i++) spr({ texture: pick(TX.smoke), x: c.x - 5, y: c.y + rnd(0.2, 3), z: c.z + rnd(-5, 5), vx: rnd(0.3, 0.5), vz: rnd(-0.05, 0.05), size: 0.5, life: 24, color: "#D8B070", alpha: 0.5, fade: "life", collide: false, friction: 1 }); },
        snow: (c) => { for (let i = 0; i < 4; i++) spr({ texture: pick(TX.glitter), x: c.x + rnd(-5, 5), y: c.y + rnd(3, 5), z: c.z + rnd(-5, 5), vx: 0.02, vy: -0.08, size: 0.15, life: 50, color: "#FFFFFF", fade: 10, collide: true, friction: 1 }); }
    };
    const FIELD = { electricterrain: TY.electric, grassyterrain: TY.grass, mistyterrain: TY.fairy, psychicterrain: TY.psychic, trickroom: TY.psychic, gravity: TY.dark,
        magicroom: TY.psychic, wonderroom: TY.psychic };
    function centreOf(b) { return V.battles[b] && V.battles[b].c; }
    function note(d) {
        let b = d.b || "?", e = ent(d.e), now = RPG.nowMs();
        let rec = V.battles[b] || (V.battles[b] = { at: now, c: null });
        rec.at = now;
        if (e) rec.c = rec.c ? { x: (rec.c.x * 3 + e.x) / 4, y: Math.min(rec.c.y, e.y), z: (rec.c.z * 3 + e.z) / 4 } : { x: e.x, y: e.y, z: e.z };
    }

    RPG.net.on("rm_vfx", (d) => {
        if (!d) return;
        note(d);
        try {
            switch (d.fx) {
                case "move": playMove(d); break;
                case "hurt": { let e = ent(d.e); if (e) { let p = mid(e); flash(p, "#FFFFFF", 0.6); for (let i = 0; i < 3; i++) spr({ texture: TX.crit, x: p.x + rnd(-0.3, 0.3), y: p.y + rnd(-0.3, 0.3), z: p.z + rnd(-0.3, 0.3), size: 0.3, life: 6, collide: false, fullbright: true }); } break; }
                case "status": { let e = ent(d.e); if (e) statusFx(e, d.st); break; }
                case "boost": case "unboost": { let e = ent(d.e); if (e) statFx(e, d.stat, d.fx === "boost", d.n); break; }
                case "heal": { let e = ent(d.e); if (e) healFx(e); break; }
                case "faint": { let e = ent(d.e); if (e) faintFx(e); break; }
                case "sendout": sendOutFx(d); break;
                case "recall": recallFx(d); break;
                case "caught": { let e = ent(d.e); if (e) caughtFx(e); break; }
                case "breakfree": { let e = ent(d.e); if (e) { flash(mid(e), "#FFFFFF", 1.5); burst(mid(e), TY.normal, 12, 0.3, 0.2, 10); } break; }
                case "mega": { let e = ent(d.e); if (e) megaFx(e, null); break; }
                case "tera": { let e = ent(d.e); if (e) megaFx(e, (TY[d.type] || TY.normal).c[1]); break; }
                case "weather": if (d.w) V.weather[d.b] = { w: d.w, at: RPG.nowMs() }; else delete V.weather[d.b]; break;
                case "field": if (d.on && FIELD[d.f]) V.fields[d.b + ":" + d.f] = { b: d.b, st: FIELD[d.f], at: RPG.nowMs() }; else delete V.fields[d.b + ":" + d.f]; break;
            }
        } catch (e) { V.errors++; if (V.strict) throw e; /* a visual never breaks the battle */ }
    });

    RPG.on("tick", () => {
        V.spent = 0;
        cap = budget();
        for (let i = 0; i < V.list.length; i++) {
            let fx = V.list[i];
            try { if (fx.step) fx.step(fx.age); } catch (e) { V.errors++; if (V.strict) throw e; fx.age = fx.life; }
            fx.age++;
            if (fx.age >= fx.life) { V.list.splice(i, 1); i--; try { if (fx.end) fx.end(); } catch (e) { if (V.strict) throw e; } }
        }
        let now = RPG.nowMs();
        Object.keys(V.weather).forEach((b) => {
            let w = V.weather[b], c = centreOf(b);
            if (now - w.at > 120000 || !V.battles[b]) { delete V.weather[b]; return; }
            if (c && WEATHER[w.w] && V.spent < cap * 0.7) WEATHER[w.w](c);
        });
        Object.keys(V.fields).forEach((k) => {
            let f = V.fields[k], c = centreOf(f.b);
            if (now - f.at > 120000 || !V.battles[f.b]) { delete V.fields[k]; return; }
            if (c && V.spent < cap * 0.7) for (let i = 0; i < 2; i++) {
                let a = Math.random() * 6.283, r = rnd(0.5, 4.5);
                typed(f.st, { x: c.x + Math.cos(a) * r, y: c.y + 0.1, z: c.z + Math.sin(a) * r, vy: 0.03, size: 0.2, life: 20 });
            }
        });
    });
    RPG.on("unload", () => { try { RPG.world3d.removePrefix("rmvfx_"); } catch (e) {} });
    /** For tests: what is playing. */
    RMC.vfxDebug = () => ({ errors: V.errors, spawned: V.total, fx: V.list.length, spent: V.spent, cap: cap, weather: Object.keys(V.weather).length, fields: Object.keys(V.fields).length, battles: Object.keys(V.battles).length });
})();
