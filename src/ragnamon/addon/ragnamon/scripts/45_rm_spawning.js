// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - wild spawning (Cobblemon's world spawn pool, buckets and conditions)
// =====================================================================================
//  Every ticksBetweenSpawnAttempts ticks, each player gets up to maximumSpawnsPerPass attempts
//  16-64 blocks away. An attempt finds a spot (ground, water surface, underwater, sea floor),
//  reads its context (biome, light, sky, time, weather, moon, blocks around) and picks from the
//  spawn entries whose conditions hold: first a bucket (common 94, uncommon 5, rare 0.5,
//  ultra-rare 0.2), then an entry by weight. Fishing can hook Pokemon too (fishing entries).
//  Wild Pokemon despawn like Cobblemon's despawner: far from everyone, or old and not close.
// =====================================================================================

RM.spawn = {};
(function () {
    const SP = RM.spawn;
    const TRACK = {};        // wild entity uuid -> {owner player uuid, dim}
    const BIOME_OK = {};     // biome id + "|" + set index -> boolean
    const BY_POS = {};       // position type -> spawn entries
    SP.TRACK = TRACK;
    let entries = (RM.SPAWNS.spawns || []);
    entries.forEach((e) => { (BY_POS[e.p] = BY_POS[e.p] || []).push(e); });
    const SETS = RM.SPAWNS.biomeSets || [];
    const TIME = { any: [[0, 23999]], day: [[23460, 23999], [0, 12541]], night: [[12542, 23459]], morning: [[23000, 23999], [0, 4999]],
        noon: [[5000, 6999]], afternoon: [[7000, 12999]], evening: [[13000, 16999]], midnight: [[17000, 18999]], predawn: [[19000, 22999]],
        dawn: [[22300, 23999], [0, 166]], dusk: [[11834, 13701]], twilight: [[11834, 13701], [22300, 23999], [0, 166]] };

    function timeOk(range, t) {
        let r = TIME[range];
        if (!r) {
            // "167-11833,13702-22299" style ranges
            r = String(range).split(",").map((x) => x.split("-").map((n) => parseInt(n, 10))).filter((x) => x.length === 2);
            if (!r.length) return true;
        }
        return r.some((x) => t >= x[0] && t <= x[1]);
    }
    function biomeOk(dim, x, y, z, biome, idx) {
        let key = biome + "|" + idx;
        if (BIOME_OK[key] === undefined) {
            let list = SETS[idx] || [];
            BIOME_OK[key] = list.length ? RPG.world.biomeIs(dim, x, y, z, list) : true;
        }
        return BIOME_OK[key];
    }
    function blockMatches(block, list) {
        for (let i = 0; i < list.length; i++) {
            let b = list[i];
            if (b.charAt(0) === "#") { if (RPG.tags.has("block", block, b.substring(1))) return true; }
            else if (b === block) return true;
        }
        return false;
    }
    function solid(dim, x, y, z) { return !RPG.world.isReplaceable(dim, x, y, z) && RPG.world.getBlock(dim, x, y, z) !== "minecraft:air"; }
    function isWater(b) { return b === "minecraft:water" || b === "minecraft:bubble_column"; }
    function isLava(b) { return b === "minecraft:lava"; }

    /** Finds a spot of one kind in a column: {x, y, z, p (position type), base (block below)} or null. */
    function findSpot(p, dim) {
        let minD = RM.cfg("spawning.minimumDistanceFromPlayer", 16), maxD = RM.cfg("spawning.maximumDistanceFromPlayer", 64);
        let a = Math.random() * Math.PI * 2, d = minD + Math.random() * (maxD - minD);
        let x = Math.floor(p.x + Math.cos(a) * d), z = Math.floor(p.z + Math.sin(a) * d);
        let range = RPG.world.heightRange(dim) || { min: -64, max: 320 };
        // the surface, or a floor in the slice of the world around the player (caves, ceilings)
        let tops = [];
        let surface = RPG.world.generatedHeight(dim, x, z);
        if (surface !== null && surface !== undefined && !isNaN(surface)) tops.push(Math.floor(surface));
        let start = Math.min(range.max - 2, Math.floor(p.y) + 12);
        for (let y = start; y > Math.max(range.min + 1, Math.floor(p.y) - 20); y--) {
            if (solid(dim, x, y, z) && !solid(dim, x, y + 1, z) && !solid(dim, x, y + 2, z)) { tops.push(y); if (tops.length > 3) break; y -= 2; }
        }
        if (!tops.length) return null;
        let y = RM.pick(tops);
        // the top of a water column
        let at = RPG.world.getBlock(dim, x, y + 1, z), on = RPG.world.getBlock(dim, x, y, z);
        if (isWater(on) || isWater(at)) {
            let wy = isWater(at) ? y + 1 : y;
            while (isWater(RPG.world.getBlock(dim, x, wy + 1, z)) && wy < range.max) wy++;
            let floor = wy;
            while (isWater(RPG.world.getBlock(dim, x, floor - 1, z)) && floor > range.min) floor--;
            let r = Math.random();
            if (r < 0.34) return { x: x + 0.5, y: wy + 0.6, z: z + 0.5, p: "s", base: "minecraft:water", top: wy };
            if (r < 0.67 && wy - floor >= 2) return { x: x + 0.5, y: floor + 1 + Math.random() * (wy - floor - 1), z: z + 0.5, p: "w", base: "minecraft:water", top: wy };
            return { x: x + 0.5, y: floor, z: z + 0.5, p: wy - floor >= 1 ? "f" : "w", base: RPG.world.getBlock(dim, x, floor - 1, z), top: wy };
        }
        if (isLava(on)) return { x: x + 0.5, y: y + 1, z: z + 0.5, p: "l", base: on };
        if (!solid(dim, x, y, z) || solid(dim, x, y + 1, z)) return null;
        return { x: x + 0.5, y: y + 1, z: z + 0.5, p: "g", base: on };
    }

    function contextAt(dim, spot) {
        let bx = Math.floor(spot.x), by = Math.floor(spot.y), bz = Math.floor(spot.z);
        let l = RPG.world.light(dim, bx, by, bz) || { block: 0, sky: 15, combined: 15 };
        let w = RPG.world.weather(dim) || { raining: false, thundering: false };
        return { dim: dim, x: bx, y: by, z: bz, biome: RPG.world.biomeAt(dim, bx, by, bz), sky: l.sky, light: l.combined, block: l.block,
            see: RPG.world.canSeeSky(dim, bx, by, bz), time: RPG.world.timeOfDay(dim), rain: !!w.raining, thunder: !!w.thundering,
            moon: RPG.world.moonPhase ? RPG.world.moonPhase(dim) : 0, base: spot.base, near: null };
    }
    function nearBlocks(ctx) {
        if (ctx.near) return ctx.near;
        let set = {};
        for (let dx = -4; dx <= 4; dx += 2) for (let dy = -1; dy <= 1; dy++) for (let dz = -4; dz <= 4; dz += 2) set[RPG.world.getBlock(ctx.dim, ctx.x + dx, ctx.y + dy, ctx.z + dz)] = 1;
        ctx.near = Object.keys(set);
        return ctx.near;
    }

    /** Whether a spawn entry's conditions hold at a spot. */
    SP.fits = function (e, ctx) {
        if (e.dim && e.dim.indexOf(ctx.dim) < 0) return false;
        if (!e.dim && ctx.dim !== "minecraft:overworld" && e.bi === undefined) return false;
        if (e.bi !== undefined && !biomeOk(ctx.dim, ctx.x, ctx.y, ctx.z, ctx.biome, e.bi)) return false;
        if (e.nbi !== undefined && biomeOk(ctx.dim, ctx.x, ctx.y, ctx.z, ctx.biome, e.nbi)) return false;
        if (e.sky && (ctx.sky < e.sky[0] || ctx.sky > e.sky[1])) return false;
        if (e.light && (ctx.light < e.light[0] || ctx.light > e.light[1])) return false;
        if (e.see !== undefined && !!e.see !== ctx.see) return false;
        if (e.nsee !== undefined && !!e.nsee === ctx.see) return false;
        if (e.minY !== undefined && ctx.y < e.minY) return false;
        if (e.maxY !== undefined && ctx.y > e.maxY) return false;
        if (e.time && !timeOk(e.time, ctx.time)) return false;
        if (e.rain !== undefined && !!e.rain !== ctx.rain) return false;
        if (e.thunder !== undefined && !!e.thunder !== ctx.thunder) return false;
        if (e.moon !== undefined && e.moon !== ctx.moon) return false;
        if (e.base && !blockMatches(ctx.base, e.base)) return false;
        if (e.nbase && blockMatches(ctx.base, e.nbase)) return false;
        if (e.near && !nearBlocks(ctx).some((b) => blockMatches(b, e.near))) return false;
        if (e.nnear && nearBlocks(ctx).some((b) => blockMatches(b, e.nnear))) return false;
        return true;
    };

    function bucketWeight(b) {
        let k = b === "ultra-rare" ? "ultraRare" : b;
        return RM.cfg("spawning.buckets." + k, { common: 94, uncommon: 5, rare: 0.5, ultraRare: 0.2 }[k] || 0);
    }
    /** Picks an entry: a bucket first (by the bucket weights, among buckets with candidates), then by weight. */
    SP.choose = function (cands) {
        if (!cands.length) return null;
        let byB = {};
        cands.forEach((e) => { (byB[e.b] = byB[e.b] || []).push(e); });
        let buckets = Object.keys(byB), total = 0;
        buckets.forEach((b) => { total += bucketWeight(b); });
        if (total <= 0) return null;
        let r = Math.random() * total, bucket = buckets[buckets.length - 1];
        for (let i = 0; i < buckets.length; i++) { r -= bucketWeight(buckets[i]); if (r <= 0) { bucket = buckets[i]; break; } }
        let list = byB[bucket], wt = 0;
        list.forEach((e) => { wt += e.w; });
        let q = Math.random() * wt;
        for (let i = 0; i < list.length; i++) { q -= list[i].w; if (q <= 0) return list[i]; }
        return list[list.length - 1];
    };

    /**
     * What could spawn where a player stands (Cobblemon's /checkspawn): the entries whose conditions hold at the
     * player's feet, for that spot's position type, each with its chance of being picked. bucket narrows to one bucket.
     */
    SP.check = function (p, bucket) {
        let dim = p.dimension, x = Math.floor(p.x), y = Math.floor(p.y), z = Math.floor(p.z);
        let feet = RPG.world.getBlock(dim, x, y, z), below = RPG.world.getBlock(dim, x, y - 1, z);
        let pos = isWater(feet) ? (isWater(RPG.world.getBlock(dim, x, y + 1, z)) ? "w" : "s") : isLava(below) ? "l" : "g";
        let ctx = contextAt(dim, { x: x, y: y, z: z, base: pos === "s" || pos === "w" ? "minecraft:water" : below });
        let black = RM.cfg("spawning.blacklist", []) || [];
        let cands = (BY_POS[pos] || []).filter((e) => black.indexOf(e.s) < 0 && SP.fits(e, ctx));
        let byB = {}, total = 0;
        cands.forEach((e) => { (byB[e.b] = byB[e.b] || []).push(e); });
        Object.keys(byB).forEach((b) => { total += bucketWeight(b); });
        let out = [];
        Object.keys(byB).forEach((b) => {
            if (bucket && b !== bucket) return;
            let wt = 0; byB[b].forEach((e) => { wt += e.w; });
            let share = total > 0 ? bucketWeight(b) / total : 0, per = {};
            byB[b].forEach((e) => { per[e.s] = (per[e.s] || 0) + (wt > 0 ? share * e.w / wt : 0); });
            Object.keys(per).forEach((s) => out.push({ s: s, b: b, chance: per[s] }));
        });
        out.sort((a, b) => b.chance - a.chance);
        return { position: pos, biome: ctx.biome, list: out };
    };
    SP.trySpawn = function (p) {
        let dim = p.dimension;
        if ((RM.cfg("spawning.dimensions", []) || []).indexOf(dim) < 0) return null;
        let spot = findSpot(p, dim);
        if (!spot) return null;
        let pool = (BY_POS[spot.p] || []);
        if (!pool.length) return null;
        let minDist = RM.cfg("spawning.minimumDistanceBetweenEntities", 8);
        if (minDist > 0 && RPG.world.entityIdsNear(dim, spot.x, spot.y, spot.z, minDist, null, "rm_wild").length) return null;
        let ctx = contextAt(dim, spot);
        let black = RM.cfg("spawning.blacklist", []) || [];
        let cands = pool.filter((e) => black.indexOf(e.s) < 0 && SP.fits(e, ctx));
        let e = SP.choose(cands);
        if (!e) return null;
        let lv = RM.randInt(e.l[0], Math.max(e.l[0], e.l[1]));
        return SP.spawnAt(dim, spot.x, spot.y, spot.z, e.s, lv, p, e);
    };
    SP.spawnAt = function (dim, x, y, z, sp, lv, nearPlayer, entry) {
        // a spawn entry may name a form (Cobblemon's "vulpix alolan")
        let mon = RM.mon.create(sp, lv, entry && entry.f ? { form: entry.f } : {});
        if (!mon) return null;
        if (RM.fire("spawn", mon, dim, x, y, z, nearPlayer || null, entry || null) === false) return null;
        let e = RM.world.spawn(dim, x, y, z, mon, null);
        if (!e) return null;
        let s = RM.speciesOf(mon);
        if (s.beh && s.beh.fly && entry && entry.p !== "g") e.setNoGravity(true);
        TRACK[e.uuid] = { owner: nearPlayer ? nearPlayer.uuid : null, dim: dim };
        return e;
    };

    function countFor(p) { let n = 0; Object.keys(TRACK).forEach((u) => { if (TRACK[u].owner === p.uuid) n++; }); return n; }
    let clock = 0;
    RPG.on("serverTick", () => {
        if (!RM.cfg("spawning.enabled", true) || RPG.world.gameRule("doMobSpawning") === false) return;
        clock++;
        let every = RM.cfg("spawning.ticksBetweenSpawnAttempts", 20);
        if (clock % every !== 0) return;
        let maxPer = RM.cfg("spawning.maxPerPlayer", 24), perChunk = RM.cfg("spawning.pokemonPerChunk", 1);
        let maxD = RM.cfg("spawning.maximumDistanceFromPlayer", 64);
        RPG.server.players().forEach((p) => {
            if (!p.isAlive() || p.getGameMode() === "spectator") return;
            let chunks = Math.pow(Math.floor(maxD / 16) * 2 + 1, 2);
            let cap = Math.min(maxPer, Math.floor(perChunk * chunks));
            let have = p.nearby(maxD, { tag: "rm_wild" }).length;
            let tries = RM.cfg("spawning.maximumSpawnsPerPass", 8);
            for (let i = 0; i < tries && have < cap && countFor(p) < maxPer; i++) {
                try { if (SP.trySpawn(p)) have++; } catch (err) { RPG.log("[RagnaMon] spawn: " + err); break; }
            }
        });
    }, { interval: 1 });

    // despawner: Cobblemon's near / far distance and age rules
    RPG.on("serverTick", () => {
        let near = RM.cfg("spawning.despawnerNearDistance", 32), far = RM.cfg("spawning.despawnerFarDistance", 96);
        let minAge = RM.cfg("spawning.despawnerMinAgeTicks", 600), maxAge = RM.cfg("spawning.despawnerMaxAgeTicks", 3600);
        let players = RPG.server.players();
        Object.keys(TRACK).forEach((u) => {
            let e = RPG.world.entityByUuid(u);
            if (!e || !e.isAlive()) { delete TRACK[u]; return; }
            if (e.hasTag("rm_battle") || e.hasTag("rm_capturing") || e.persistent) return;
            let d = Infinity;
            players.forEach((p) => { if (p.dimension === e.dimension) d = Math.min(d, p.distanceTo(e)); });
            let age = RPG.world.gameTime(e.dimension) - (e.getVar("rm.born", 0) || 0);
            if (d > far || age > maxAge && d > near || age > minAge && d > near && Math.random() < 0.05) { e.remove(); delete TRACK[u]; }
        });
    }, { interval: 100 });
    RPG.on("entitySpawn", (e) => {
        // wild Pokemon loaded back from disk are looked after by the despawner too
        if (e.hasTag && e.hasTag("rm_wild") && !TRACK[e.uuid]) TRACK[e.uuid] = { owner: null, dim: e.dimension };
    });

    // fishing: a bite can be a Pokemon from the fishing entries
    RPG.on("fish", (p, drops) => {
        let pool = BY_POS.fish || [];
        if (!pool.length || Math.random() >= RM.cfg("spawning.fishingChance", 0.5)) return;
        let r = p.raycast(32, { blocks: true, fluids: true, entities: false });
        if (!r || r.hit !== "block") return;
        let spot = { x: r.x, y: r.y + 0.5, z: r.z, p: "fish", base: "minecraft:water" };
        let ctx = contextAt(p.dimension, spot);
        let e = SP.choose(pool.filter((x) => SP.fits(x, ctx)));
        if (!e) return;
        let w = SP.spawnAt(p.dimension, r.x, r.y + 0.6, r.z, e.s, RM.randInt(e.l[0], Math.max(e.l[0], e.l[1])), p, e);
        if (!w) return;
        w.addTag("rm_fished");
        let dx = p.x - w.x, dz = p.z - w.z, len = Math.max(1, Math.sqrt(dx * dx + dz * dz));
        w.setVelocity(dx / len * 0.6, 0.5, dz / len * 0.6);
        RM.msg(p, "&bA wild " + RM.mon.name(w.getVar("rm", {})) + " was hooked!");
        return [];
    });
})();
