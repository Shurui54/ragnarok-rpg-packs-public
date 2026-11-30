// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - starter selection (Cobblemon's regions and starters)
// =====================================================================================
//  A player's first join opens the starter screen (until they pick). /pokestarter opens it again
//  for anyone who closed it without choosing. Server addons can change the list:
//  RM.STARTERS = [{ name: "Kanto", species: ["bulbasaur", "charmander", "squirtle"] }, ...]
// =====================================================================================

RM.STARTERS = [
    { name: "Kanto", species: ["bulbasaur", "charmander", "squirtle"] },
    { name: "Johto", species: ["chikorita", "cyndaquil", "totodile"] },
    { name: "Hoenn", species: ["treecko", "torchic", "mudkip"] },
    { name: "Sinnoh", species: ["turtwig", "chimchar", "piplup"] },
    { name: "Unova", species: ["snivy", "tepig", "oshawott"] },
    { name: "Kalos", species: ["chespin", "fennekin", "froakie"] },
    { name: "Alola", species: ["rowlet", "litten", "popplio"] },
    { name: "Galar", species: ["grookey", "scorbunny", "sobble"] },
    { name: "Paldea", species: ["sprigatito", "fuecoco", "quaxly"] }
];

RM.starter = {};
RM.starter.open = function (p) {
    if (p.getVar("rm.starter", false)) { RM.msg(p, "&7You already picked your starter."); return; }
    let lv = RM.cfg("starters.level", 5);
    RPG.net.send(p, "rm_open", { screen: "starter", regions: RM.STARTERS.map((r) => ({ name: r.name,
        species: r.species.filter((s) => RM.species(s)).map((s) => { let m = RM.mon.create(s, lv, { shiny: false }); let v = RM.mon.view(m, true); return v; }) })) });
};
RPG.net.on("rm_starter", (p, d) => {
    if (!d || p.getVar("rm.starter", false)) return;
    let sp = String(d.sp || "");
    let allowed = RM.STARTERS.some((r) => r.species.indexOf(sp) >= 0);
    if (!allowed || !RM.species(sp)) return;
    let mon = RM.mon.create(sp, RM.cfg("starters.level", 5), {});
    mon.ot = p.uuid; mon.otn = p.name; mon.ball = "poke_ball"; mon.met = { lv: mon.lv, dim: p.dimension, t: Date.now(), ball: "poke_ball" };
    if (RM.fire("starter", p, mon) === false) return;
    RM.store.add(p, mon);
    RM.store.catch(p, sp);
    p.setVar("rm.starter", true);
    RM.msg(p, "&aYou chose " + RM.mon.name(mon) + "! &7Press &fR &7to send it out and &fM &7to see your party.");
    p.playSound("ragnamon:poke_ball.send_out", 1, 1);
    RM.store.dirty(p);
    RPG.schedule(10, () => RM.out.sendOut(p, mon.u, true));
});
RPG.on("playerJoin", (p) => {
    RM.store.dirty(p);
    if (RM.cfg("starters.enabled", true) && !p.getVar("rm.starter", false) && !RM.store.party(p).length) RPG.schedule(60, () => { let q = RM.online(p.uuid); if (q) RM.starter.open(q); });
});
