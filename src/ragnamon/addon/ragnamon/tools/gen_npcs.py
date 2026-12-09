# Builds data/ragnamon/npcs.json: Cobblemon's NPC data (MPL-2.0) plus RagnaMon's trainer classes. usage: python3 tools/gen_npcs.py <cobblemon checkout> data/ragnamon/npcs.json
import json, sys, copy
COB = sys.argv[1]; OUT = sys.argv[2]
def load(p): return json.load(open(COB + "/common/src/main/resources/data/cobblemon/" + p))
def ns(o):
    s = json.dumps(o).replace("cobblemon:", "ragnamon:")
    return json.loads(s)
dialogues = {
    "ragnamon:npc-example": ns(load("dialogues/npc-example.json")),
    "ragnamon:example": ns(load("dialogues/example.json")),
}
std = ns(load("npcs/standard.json"))
std["skin"] = "steve"
presets = {"ragnamon:battler_test": ns(load("npc_presets/battler_test.json"))}
CONFIG = [dict(v, defaultValue="Hello! I am a Pokemon trainer. Would you like to challenge me?") if v["variableName"] == "intro_text" else v for v in std["config"]] + [
    {"variableName": "battle_format", "displayName": "Battle Format", "description": "single, double or triple.", "type": "TEXT", "defaultValue": "single"},
    {"variableName": "defeat_text", "displayName": "Defeat Text", "description": "Said after the player wins.", "type": "TEXT", "defaultValue": "You're strong! I lost fair and square."},
    {"variableName": "victory_text", "displayName": "Victory Text", "description": "Said after the player loses.", "type": "TEXT", "defaultValue": "Better luck next time!"},
]
presets["ragnamon:trainer"] = {"interaction": {"type": "dialogue", "dialogue": "ragnamon:trainer"}, "battleConfiguration": {"canChallenge": True},
    "skill": 3, "autoHealParty": True, "config": CONFIG}
E = lambda x: {"type": "expression", "expression": x}
dialogues["ragnamon:trainer"] = {
    "initializationAction": "q.npc.is_in_battle_with(q.player) ? q.dialogue.close();",
    "speakers": {"npc": {"name": E("q.npc.name"), "face": "q.npc.face(false);"},
                 "player": {"name": E("q.player.username"), "face": "q.player.face();"}},
    "pages": [
        {"id": "intro", "speaker": "npc", "lines": [E("q.npc.config.intro_text")],
         "input": {"type": "option", "vertical": False, "options": [
             {"text": "Battle!", "value": "battle", "isSelectable": "q.npc.can_battle",
              "action": "v.block = q.npc.challenge_block(q.player); v.block == '' ? q.dialogue.set_page('accept') : q.dialogue.set_page(v.block == 'cooldown' ? 'cooldown' : 'unable');"},
             {"text": "Not now", "value": "no", "action": "q.dialogue.set_page('rejected');"}]}},
        {"id": "accept", "speaker": "npc", "lines": [E("q.npc.config.challenge_accepted_text")],
         "input": "q.npc.start_battle(q.player, q.npc.config.battle_format); q.dialogue.close();"},
        {"id": "rejected", "speaker": "npc", "lines": [E("q.npc.config.challenge_rejected_text")], "input": "q.dialogue.close();"},
        {"id": "cooldown", "speaker": "npc", "lines": [E("q.npc.config.challenge_cooldown_text")], "input": "q.dialogue.close();"},
        {"id": "unable", "speaker": "npc", "lines": [E("v.block == 'beaten' ? 'You already beat me! I have nothing left to show you.' : (v.block == 'busy' ? 'I\\'m in the middle of a battle!' : (v.block == 'party' ? 'My Pokemon need a rest first.' : 'I don\\'t battle.'))")],
         "input": "q.dialogue.close();"},
    ]}
def band(lo, hi, mons, w=10, times=2, var=2):
    return [{"pokemon": m, "weight": w, "npcLevels": "%d-%d" % (lo, hi), "selectableTimes": times, "levelVariation": var} for m in mons]
def trainer(names, skins, intro, pool, mn=2, mx=3, skill=3, extra=None):
    c = {"names": names, "presets": ["ragnamon:trainer"], "skin": skins, "party": {"type": "pool", "minPokemon": mn, "maxPokemon": mx, "isStatic": True, "pool": pool},
         "skill": skill, "config": [{"variableName": "intro_text", "displayName": "Intro Text", "description": "The text that displays on the first page of the dialogue.", "type": "TEXT", "defaultValue": intro}]}
    if extra: c.update(extra)
    return c
classes = {"ragnamon:standard": std}
classes["ragnamon:youngster"] = trainer(["Joey", "Ben", "Calvin", "Timmy", "Dan"], "kai", "Hey! You look like a trainer! Let's battle!",
    band(1, 15, ["rattata", "pidgey", "sentret", "zigzagoon", "bidoof", "starly"]) + band(16, 35, ["raticate", "pidgeotto", "furret", "linoone", "bibarel", "staravia"]) +
    band(36, 100, ["raticate", "pidgeot", "furret", "linoone", "staraptor", "bibarel"]))
classes["ragnamon:lass"] = trainer(["Robin", "Haley", "Crissy", "Anne", "Mia"], "alex:slim", "Oh, a trainer! My cute Pokemon would love to battle yours!",
    band(1, 15, ["jigglypuff", "clefairy", "oddish", "skitty", "marill", "eevee"]) + band(16, 35, ["jigglypuff", "clefairy", "gloom", "skitty", "azumarill", "eevee"]) +
    band(36, 100, ["wigglytuff", "clefable", "vileplume", "delcatty", "azumarill", "sylveon"]))
classes["ragnamon:bug_catcher"] = trainer(["Rick", "Doug", "Greg", "Wade", "Sammy"], "efe", "My net caught some great bugs today! Want to see them?",
    band(1, 8, ["weedle", "caterpie", "wurmple", "nincada", "scatterbug"]) + band(9, 20, ["kakuna", "metapod", "silcoon", "cascoon", "spewpa"]) +
    band(21, 100, ["beedrill", "butterfree", "beautifly", "dustox", "vivillon", "scyther"], times=1))
classes["ragnamon:hiker"] = trainer(["Marcos", "Clark", "Russell", "Anthony", "Gil"], "makena", "The mountains made my Pokemon tough as rock!",
    band(1, 20, ["geodude", "machop", "onix", "roggenrola", "rhyhorn", "nosepass"]) + band(21, 40, ["graveler", "machoke", "onix", "boldore", "rhydon", "probopass"]) +
    band(41, 100, ["golem", "machamp", "steelix", "gigalith", "rhyperior", "probopass"]), mx=4)
classes["ragnamon:fisherman"] = trainer(["Ralph", "Wade", "Andrew", "Barny", "Ned"], "noor", "Never mind the fish! I've hooked a trainer!",
    band(1, 20, ["magikarp", "tentacool", "goldeen", "horsea", "remoraid", "poliwag"]) + band(21, 100, ["gyarados", "tentacruel", "seaking", "seadra", "octillery", "poliwhirl"]), mx=4)
classes["ragnamon:ace_trainer"] = trainer(["Allen", "Lola", "Quinn", "Jake", "Shannon"], "sunny:slim", "I train every day. Let's see how strong you are!",
    band(1, 30, ["growlithe", "vulpix", "staryu", "abra", "houndour", "riolu", "gible"], times=1) +
    band(31, 54, ["arcanine", "ninetales", "starmie", "kadabra", "houndoom", "lucario", "gabite"], times=1) +
    band(55, 100, ["arcanine", "ninetales", "starmie", "alakazam", "houndoom", "lucario", "garchomp"], times=1), mn=3, mx=5, skill=5)
classes["ragnamon:veteran"] = trainer(["Kenji", "Maria", "Kendrick", "Olga", "Victor"], "zuri", "I have seen many battles. Show me yours.",
    band(1, 40, ["eevee", "growlithe", "dratini", "larvitar", "bagon", "beldum"], times=1, var=3) +
    band(41, 100, ["umbreon", "arcanine", "dragonite", "tyranitar", "salamence", "metagross", "garchomp", "gyarados"], times=1, var=3),
    mn=4, mx=6, skill=5, extra={"autoHealParty": True})
out = {"_notice": "classes.standard, presets.battler_test and dialogues npc-example and example are Cobblemon's (Copyright (C) 2023 Cobblemon Contributors, MPL-2.0), renamed into the ragnamon namespace; the rest is RagnaMon's own.",
       "classes": classes, "presets": presets, "dialogues": dialogues}
json.dump(out, open(OUT, "w"), indent=1)
print("classes", len(classes), "presets", len(presets), "dialogues", len(dialogues))
