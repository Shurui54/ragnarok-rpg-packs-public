// Cobblemon's bag item scripts (data/cobblemon/bag_items, Copyright (C) 2023 Cobblemon Contributors, MPL-2.0),
// as the engine's BagItems table. Used with the choice "useitem <target> <id> [data...]" (see scripts/40_rm_battle.js).
exports.BagItems = {
"clearboost": Object.assign({ name: "clear_boost" }, ({
    use(battle, pokemon, itemId, data) {
        const boosts = {};

        for (boost in pokemon.boosts) {
            boosts[boost] = 0;
        }

        pokemon.setBoost(boosts);

        battle.add('-clearboost', pokemon, '[from] bagitem: ' + itemId);
    }
})),
"curestatus": Object.assign({ name: "cure_status" }, ({
    use(battle, pokemon, itemId, data) {
        const curedVolatiles = [];
        var shouldCureNonvolatile = false;

        for (const status of data) {
            if (pokemon.status == status) {
                shouldCureNonvolatile = true;
            }
            else if (pokemon.volatiles[status]) {
                curedVolatiles.push(status);
            }
        }

        if (shouldCureNonvolatile) {
            pokemon.cureStatus(true);
        }
        if (curedVolatiles.length != 0) {
            for (const volatile of curedVolatiles) {
                pokemon.removeVolatile(volatile);
            }
        }
    }
})),
"direhit": Object.assign({ name: "dire_hit" }, ({
    /* dire_hit */
    use(battle, pokemon, itemId, data) {
        pokemon.addVolatile('focusenergy')
    }
})),
"elixir": Object.assign({ name: "elixir" }, ({
    /* elixir AMOUNT */
    /* elixir */
    use(battle, pokemon, itemId, data) {
        var amount = 999;
        if (data.length > 0) {
            amount = parseInt(data[0]);
        }

        pokemon.baseMoveSlots.forEach(move => {
            var newPP = move.pp + amount;
            if (newPP > move.maxpp) {
                newPP = move.maxpp;
            }

            move.pp = newPP;
        });

        for (const s of pokemon.baseMoveSlots) if (s.id === move.id) s.pp = move.pp;
    }
})),
"ether": Object.assign({ name: "ether" }, ({
    /* ether MOVE AMOUNT */
    /* ether MOVE */
    use(battle, pokemon, itemId, data) {
        const moveId = data[0];
        var amount = 999;
        if (data.length > 1) {
            amount = parseInt(data[1]);
        }

        const move = pokemon.getMoveData(moveId);
        if (move) {
            var newPP = move.pp + amount;
            if (newPP > move.maxpp) {
                newPP = move.maxpp;
            }

            move.pp = newPP;

            for (const s of pokemon.baseMoveSlots) if (s.id === move.id) s.pp = move.pp;
        }
    }
})),
"fullrestore": Object.assign({ name: "full_restore" }, ({
    use(battle, pokemon, itemId, data) {
        var amount = pokemon.heal(pokemon.maxhp - pokemon.hp);
        if (amount) {
            battle.add('-heal', pokemon, pokemon.getHealth, '[from] bagitem: ' + itemId);
        }
        pokemon.cureStatus(true);
        pokemon.removeVolatile('confusion');
    }
})),
"guardspec": Object.assign({ name: "guard_spec" }, ({
    /* guard_spec */
    use(battle, pokemon, itemId, data) {
        pokemon.addVolatile('mist')
    }
})),
"potion": Object.assign({ name: "potion" }, ({
    use(battle, pokemon, itemId, data) {
        var amount = pokemon.heal(parseInt(data[0]));
        if (amount) {
            battle.add('-heal', pokemon, pokemon.getHealth, '[from] bagitem: ' + itemId);
        }
    }
})),
"potionbyportion": Object.assign({ name: "potion_by_portion" }, ({
    use(battle, pokemon, itemId, data) {
        var ratio = parseFloat(data[0]);
        var causeConfusion = data[1];
        var amount = pokemon.heal(Math.floor(pokemon.maxhp * ratio));
        if (amount) {
            battle.add('-heal', pokemon, pokemon.getHealth, '[from] bagitempotion');
            if (causeConfusion) {
                pokemon.addVolatile('confusion');
            }
        }
    }
})),
"revive": Object.assign({ name: "revive" }, ({
    use(battle, pokemon, itemId, data) {
        var healthRatio = parseFloat(data[0]);
        if (pokemon.fainted) {
			if (pokemon.position < pokemon.side.active.length) {
				battle.queue.addChoice({
					choice: 'instaswitch',
					pokemon: pokemon,
					target: pokemon,
				});
			}
            pokemon.fainted = false;
            pokemon.side.pokemonLeft++;
            pokemon.faintQueued = false;
            pokemon.subFainted = false;
            pokemon.hp = 1;
            pokemon.cureStatus(true);
            pokemon.sethp(Math.floor(healthRatio * pokemon.maxhp));
            battle.add('-heal', pokemon, pokemon.getHealth, '[from] bagitem: ' + itemId);
        }
    }
})),
"xstat": Object.assign({ name: "x_stat" }, ({
    /* x_stat atk 2 */
    use(battle, pokemon, itemId, data) {
    console.log(data);
        var stat = data[0];
        var boosts = {};
        boosts[stat] = parseInt(data[1]);
        battle.boost(boosts, pokemon, null, { effectType: 'BagItem', name: itemId });
    }
}))
};
