// Copyright (C) 2023 Cobblemon Contributors
// Copyright (C) 2026 Ragnarok Studios (RagnaMon port)
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// =====================================================================================
//  RagnaMon - Healing Machine and PC (Cobblemon's block models and recipes)
// =====================================================================================
//  Healing Machine: right-click to heal your party. It holds maxHealerCharge Pokemon worth of
//  charge and refills over secondsToChargeHealingMachine (Cobblemon's numbers).
//  PC: right-click to open your boxes.
// =====================================================================================

(function () {
    let hm = RPG.blocks.define("rm_healing_machine", {
        name: (RM.ITEMS.healing_machine || {}).n || "Healing Machine", model: "ragnamon:rpg/block/healing_machine_0", hardness: 2,
        shape: [0, 0, 0, 16, 10, 16], rotation: "horizontal", sound: "metal", light: 4,
        onUse: (p, x, y, z) => RM.machines.heal(p, x, y, z)
    });
    RM.ITEM_IDS.healing_machine = RPG.blocks.id("rm_healing_machine") || (String(hm).indexOf(":") >= 0 ? hm : "ragnarok_rpg:" + hm);
    let pc = RPG.blocks.define("rm_pc", {
        name: (RM.ITEMS.pc || {}).n || "PC", model: "ragnamon:rpg/block/rm_pc", hardness: 2,
        shape: [1, 0, 1, 15, 32, 14], rotation: "horizontal", sound: "metal", light: 3,
        onUse: (p) => { p.playSound("ragnamon:pc.on", 0.6, 1); p.setVar("rm.pcpasture", null); RM.ui.openPc(p, 0); }
    });
    RM.ITEM_IDS.pc = RPG.blocks.id("rm_pc") || (String(pc).indexOf(":") >= 0 ? pc : "ragnarok_rpg:" + pc);
    RM.addRecipes();
})();

RM.machines = {};
RM.machines.heal = function (p, x, y, z) {
    if (RM.battle.of(p)) { RM.msg(p, "&cYou can't heal during a battle."); return; }
    let party = RM.store.party(p);
    if (!party.length) { RM.msg(p, "&7You don't have any Pokemon to heal."); return; }
    let dim = p.dimension, d = RPG.world.getBlockData(dim, x, y, z) || {};
    let max = RM.cfg("healing.maxHealerCharge", 6), secs = RM.cfg("healing.secondsToChargeHealingMachine", 900);
    let infinite = RM.cfg("healing.infiniteHealerCharge", false);
    let charge = d.charge === undefined ? max : d.charge;
    if (!infinite && secs > 0) charge = Math.min(max, charge + (Date.now() - (d.at || Date.now())) / 1000 * max / secs);
    let need = 0;
    party.forEach((m) => { let mh = RM.mon.maxHp(m); need += m.hp <= 0 ? 1 : (mh - m.hp) / mh; if (m.st || m.mv.some((mv) => mv.pp < RM.mon.maxPp(mv))) need += 0.01; });
    if (need <= 0.001) { RM.msg(p, "&7Your Pokemon are already healthy."); return; }
    if (!infinite && charge < Math.min(need, 1)) { RM.msg(p, "&cThe Healing Machine needs to recharge."); return; }
    if (RM.fire("heal", p, null, "healing_machine") === false) return;
    RPG.world.sound(dim, "ragnamon:block.healing_machine.active", x + 0.5, y + 0.5, z + 0.5, 1, 1);
    RPG.world.particle(dim, "minecraft:heart", x + 0.5, y + 0.8, z + 0.5, 6, 0.3, 0.02);
    party.forEach((m) => RM.mon.healFull(m));
    RM.store.setParty(p, party);
    if (!infinite) RPG.world.setBlockData(dim, x, y, z, { charge: Math.max(0, charge - need), at: Date.now() });
    RM.msg(p, "&aYour Pokemon were fully healed!");
    if (RM.out) { let e = RM.out.entityOf(p); if (e) RPG.world.particle(e.dimension, "minecraft:heart", e.x, e.y + e.height, e.z, 4, 0.3, 0.02); }
};
