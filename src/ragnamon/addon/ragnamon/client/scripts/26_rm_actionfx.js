// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon (client) - Cobblemon's action effects, drawn
// =====================================================================================
//  The server runs Cobblemon's action effect timelines (scripts/41_rm_actionfx.js) and sends "rm_vfx"
//  messages with fx "afx" at each step:
//    k "p"    a Bedrock particle effect from the art pack (ragnamon:<id>, Cobblemon's own files in
//             bedrock/particles/) at an entity's locators, aimed at a target's locators: drawn by the
//             engine's particle runtime (RPG.particles.effect, feature "bedrockParticles"), as Cobblemon's
//             SpawnSnowstormEntityParticleHandler does
//    k "g"    a generic whole-model animation (Tackle's lunge, Growl's shake, evolution's spin; data in
//             27_rm_afx_anims.js): the model's top bones moved, turned and scaled (RPG.models.setBones),
//             with the animation's own particles and sounds
//    k "cam"  the optional battle camera (the server's battle.camera, off by default: Cobblemon has none)
//  With the runtime and the art pack's effects present, the simple visuals of 25_rm_vfx.js stand down
//  for what Cobblemon draws itself (moves, stat changes); without them they play as before.
// =====================================================================================
(function () {
    const X = { anims: [], errors: 0, particles: 0, generic: 0, cams: 0, checkedAt: -1000, on: false };
    RMC.afx = X;
    let tickNo = 0;

    /** Whether Cobblemon's effects can be drawn here: the engine runtime and the art pack's particle files. */
    RMC.afxActive = function () {
        if (tickNo - X.checkedAt >= 100) {
            X.checkedAt = tickNo;
            try { X.on = !!(RPG.platform && RPG.platform.has && RPG.platform.has("bedrockParticles") && RPG.particles.effectExists("ragnamon:hit")); }
            catch (e) { X.on = false; }
        }
        return X.on;
    };

    function particle(id, entity, locs, target, tlocs) {
        try {
            let spec = { entity: entity, locators: locs && locs.length ? locs : ["root"] };
            if (target !== undefined && target !== null) { spec.target = target; spec.targetLocators = tlocs && tlocs.length ? tlocs : ["target"]; }
            let h = RPG.particles.effect(id, spec);
            if (h) X.particles++;
            return h;
        } catch (e) { X.errors++; if (X.strict) throw e; return 0; }
    }

    // ---- generic animations: keyframes linearly blended, as Cobblemon's Bedrock animations without easing ----
    function sample(keys, t) {
        if (!keys || !keys.length) return null;
        if (t <= keys[0][0]) return keys[0][1];
        for (let i = 1; i < keys.length; i++) {
            if (t <= keys[i][0]) {
                let a = keys[i - 1], b = keys[i], f = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
                return [a[1][0] + (b[1][0] - a[1][0]) * f, a[1][1] + (b[1][1] - a[1][1]) * f, a[1][2] + (b[1][2] - a[1][2]) * f];
            }
        }
        return keys[keys.length - 1][1];
    }
    function startGeneric(d) {
        let def = (RMC.AFX_ANIMS || {})[d.a];
        if (!def || !d.root || !d.root.length) return;
        X.anims = X.anims.filter((a) => a.e !== d.e);   // a new one on the same Pokemon replaces the old (one stateful animation each)
        X.anims.push({ e: d.e, def: def, root: d.root, start: RPG.nowMs(), fired: {} });
        X.generic++;
    }
    function stepGeneric() {
        let now = RPG.nowMs();
        for (let i = 0; i < X.anims.length; i++) {
            let a = X.anims[i], t = (now - a.start) / 1000, def = a.def;
            let ent = RPG.world.entity(a.e);
            if (!ent || t > (def.len || 0)) {
                try { RPG.models.setBones(a.e, null); } catch (e) {}
                X.anims.splice(i, 1); i--;
                continue;
            }
            // GeckoLib reads Bedrock positions and rotations with x (and the y turn) mirrored; the bone edits are in its frame
            let p = sample(def.p, t), r = sample(def.r, t), s = sample(def.s, t), edit = {};
            if (p) { edit.px = -p[0]; edit.py = p[1]; edit.pz = p[2]; }
            if (r) { edit.rx = -r[0]; edit.ry = -r[1]; edit.rz = r[2]; }
            if (s) { edit.sx = s[0]; edit.sy = s[1]; edit.sz = s[2]; }
            let edits = {};
            a.root.forEach((b) => { edits[b] = edit; });
            try { RPG.models.setBones(a.e, edits, 3); } catch (e) { X.errors++; }
            (def.fx || []).forEach((f, k) => {
                if (a.fired["p" + k] || t < f[0]) return;
                a.fired["p" + k] = 1;
                if (f[1] && f[1].effect) particle(f[1].effect, a.e, [f[1].locator || "root"]);
            });
            (def.snd || []).forEach((f, k) => {
                if (a.fired["s" + k] || t < f[0]) return;
                a.fired["s" + k] = 1;
                let id = f[1] && f[1].effect ? String(f[1].effect) : null;
                if (id) try { RPG.soundAt(id.indexOf(":") < 0 ? "ragnamon:" + id : id, ent.x, ent.y, ent.z, 1, 1); } catch (e) {}
            });
        }
    }

    // ---- the optional battle camera: the attacker and its target, side on, while the move plays ----
    let cam = null;
    function startCam(d) {
        let u = RPG.world.entity(d.e);
        if (!u) return;
        let mode = "third";
        try { mode = RPG.camera.currentMode(); } catch (e) {}
        if (cam) { cam.until = RPG.nowMs() + d.s * 1000; cam.e = d.e; cam.to = d.to; return; }
        cam = { e: d.e, to: d.to, until: RPG.nowMs() + d.s * 1000, mode: mode, side: 0 };
        try { if (mode !== "third") RPG.camera.mode("third"); } catch (e) {}
        X.cams++;
    }
    function stepCam() {
        if (!cam) return;
        let u = RPG.world.entity(cam.e), t = cam.to !== undefined ? RPG.world.entity(cam.to) : null;
        if (!u || RPG.nowMs() > cam.until) { endCam(); return; }
        let ax = u.x, az = u.z, bx = t ? t.x : u.x + Math.sin(-u.bodyYaw * Math.PI / 180) * 3, bz = t ? t.z : u.z + Math.cos(u.bodyYaw * Math.PI / 180) * 3;
        let mx = (ax + bx) / 2, mz = (az + bz) / 2, my = Math.min(u.y, t ? t.y : u.y) + Math.max(u.height, t ? t.height : 0) * 0.5;
        let dx = bx - ax, dz = bz - az, len = Math.max(0.01, Math.sqrt(dx * dx + dz * dz));
        let nx = -dz / len, nz = dx / len;
        if (!cam.side) {
            // stay on the side the player already watches from
            let me = RPG.player;
            cam.side = me && (me.x - mx) * nx + (me.z - mz) * nz < 0 ? -1 : 1;
        }
        let back = Math.max(4, len * 0.9 + 2.5);
        // a little toward the attacker, so it sits nearer the camera than its target
        let cx = mx + nx * back * cam.side - dx / len * len * 0.15, cz = mz + nz * back * cam.side - dz / len * len * 0.15;
        try { RPG.camera.shot(cx, my + 1.4 + len * 0.12, cz, mx, my, mz); } catch (e) { endCam(); }
    }
    function endCam() {
        if (!cam) return;
        try { RPG.camera.clearShot(); } catch (e) {}
        try { if (cam.mode && cam.mode !== "third") RPG.camera.mode(cam.mode); } catch (e) {}
        cam = null;
    }

    /** Called by 25_rm_vfx.js for every "rm_vfx" message with fx "afx". */
    RMC.afxHandle = function (d) {
        if (!d || !RMC.afxActive()) return;
        try {
            if (d.k === "p") particle(String(d.id), d.e, d.loc, d.to, d.tl);
            else if (d.k === "g") startGeneric(d);
            else if (d.k === "cam") startCam(d);
        } catch (e) { X.errors++; if (X.strict) throw e; }
    };

    RPG.on("tick", () => { tickNo++; stepGeneric(); });
    try { RPG.hud.onRender(() => { if (X.anims.length) stepGeneric(); if (cam) stepCam(); }); } catch (e) {}
    RPG.on("unload", () => { X.anims.forEach((a) => { try { RPG.models.setBones(a.e, null); } catch (e) {} }); X.anims = []; endCam(); });
    /** For tests: what was drawn. */
    RMC.afxDebug = () => ({ active: RMC.afxActive(), errors: X.errors, particles: X.particles, generic: X.generic, playing: X.anims.length, cams: X.cams,
        camera: !!cam, stats: (function () { try { return RPG.particles.effectStats(); } catch (e) { return null; } })() });
})();
