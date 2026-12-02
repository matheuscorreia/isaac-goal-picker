#!/usr/bin/env python3
"""Builds src/kb.json: achievements, characters, bosses, challenges and the
prerequisite rules the picker uses.

Sources (GPL-3.0, see README):
  vendor/tracker-achievements.json  - reiassezbeau/isaac-completion-tracker
  vendor/viewer-marks.json          - PeruManterola/isaac-save-viewer (mark counter indices)
  vendor/viewer-achievements.json   - same (wiki link names)

Requirement syntax used in kb.json (resolved by the page):
  {"a": id}            achievement unlocked
  {"m": [char, boss]}  completion mark done (any difficulty)
  {"char": char}       character available
  {"boss": boss}       boss/area reachable
  {"any": [req, ...]}  at least one of
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
V = ROOT / "vendor"

trk = {e["id"]: e for e in json.loads((V / "tracker-achievements.json").read_text())["achievements"]}
tchars = json.loads((V / "tracker-characters.json").read_text())
vmarks = json.loads((V / "viewer-marks.json").read_text())
vach = json.loads((V / "viewer-achievements.json").read_text())

A = lambda i: {"a": i}
BOSS = lambda b: {"boss": b}
M = lambda c, b: {"m": [c, b]}

# ---------------------------------------------------------------- bosses
VIEWER_MARK_TO_BOSS = {
    "momsHeart": "moms_heart", "isaac": "isaac", "satan": "satan", "blueBaby": "blue_baby",
    "lamb": "lamb", "bossRush": "boss_rush", "hush": "hush", "megaSatan": "mega_satan",
    "delirium": "delirium", "mother": "mother", "beast": "beast", "ultraGreedier": "greed",
}
BOSSES = [
    # id, display name, requirements to reach it at all
    ("moms_heart", "Mom's Heart / It Lives!", [A(4)]),
    ("isaac", "Isaac (Cathedral)", [A(4)]),
    ("satan", "Satan (Sheol)", [A(4)]),
    ("blue_baby", "??? (The Chest)", [A(57)]),
    ("lamb", "The Lamb (Dark Room)", [A(78)]),
    ("boss_rush", "Boss Rush", [A(4)]),
    ("hush", "Hush", [A(234)]),
    ("mega_satan", "Mega Satan", [A(155), {"any": [A(57), A(78)]}]),
    ("delirium", "Delirium", [A(320)]),
    ("mother", "Mother", [A(407)]),
    ("beast", "The Beast", [A(635)]),
    ("greed", "Ultra Greed", [A(4)]),
]
# Extra requirement for the Hard version of a mark (only Greed has one: Greedier mode).
HARD_EXTRA = {"greed": [A(341)]}
HARD_NAME = {"greed": "Ultra Greedier"}
BOSS_TEXT = {  # regex on unlock text -> boss
    "moms_heart": r"Mom's Heart|It Lives",
    "isaac": r"Defeat Isaac|Chapter [56]",
    "satan": r"Defeat Satan",
    "blue_baby": r"Defeat \?\?\?",
    "lamb": r"The Lamb|Victory Lap|Dark Room",
    "boss_rush": r"Boss Rush",
    "hush": r"Hush",
    "mega_satan": r"Mega Satan",
    "delirium": r"Delirium",
    "mother": r"Mother(?!'s)|Downpour|Mines|Mausoleum|Corpse|Siren|Hornfel",
    "beast": r"Beast|in Home",
    "greed": r"Greed Donation|Ultra Greed",
}

# ---------------------------------------------------------------- characters
CHAR_UNLOCK = {
    "isaac": None, "magdalene": 1, "cain": 2, "judas": 3, "blue_baby": 32, "eve": 42,
    "samson": 67, "azazel": 79, "lazarus": 80, "eden": 81, "the_lost": 82, "lilith": 199,
    "keeper": 251, "apollyon": 340, "the_forgotten": 390, "bethany": 404, "jacob_esau": 405,
}
TAINTED_BASE = [
    "isaac", "magdalene", "cain", "judas", "blue_baby", "eve", "samson", "azazel", "lazarus",
    "eden", "the_lost", "lilith", "keeper", "apollyon", "the_forgotten", "bethany", "jacob_esau",
]
characters = []
for tc, vc in zip(tchars, vmarks["characters"]):
    assert tc["type"] == ("tainted" if vc["tainted"] else "regular"), (tc, vc)
    cid = tc["id"]
    if vc["tainted"]:
        i = len([c for c in characters if c["tainted"]])
        base = TAINTED_BASE[i]
        unlock = 474 + i
        name = "Tainted " + {"the_lost": "Lost", "the_forgotten": "Forgotten",
                             "jacob_esau": "Jacob"}.get(base, next(c["name"] for c in characters if c["id"] == base))
    else:
        base, unlock = None, CHAR_UNLOCK[cid]
        name = {"blue_baby": "???", "jacob_esau": "Jacob & Esau"}.get(cid, tc["name"])
    characters.append({
        "id": cid, "name": name, "tainted": vc["tainted"], "unlock": unlock,
        "counters": {VIEWER_MARK_TO_BOSS[k]: v for k, v in vc["counters"].items()},
    })
CHAR_BY_NAME = {}
for c in characters:
    CHAR_BY_NAME[c["name"].lower()] = c["id"]
CHAR_BY_NAME.update({"jacob and esau": "jacob_esau", "tainted jacob": "tainted_jacob",
                     "tainted lost": "tainted_lost", "tainted forgotten": "tainted_forgotten",
                     "maggy": "magdalene"})

# ---------------------------------------------------------------- challenges
chal_names = {}
for e in trk.values():
    for m in re.finditer(r"Complete ([^()]+?) \(challenge #(\d+)\)", e["unlock"]["text"]):
        chal_names.setdefault(int(m.group(2)), m.group(1).strip())
assert len(chal_names) == 45
DEFAULT_CHALLENGES = {1, 2, 3, 12, 13, 14, 15, 16, 17, 18, 36}
CHALLENGE_UNLOCK = {4: 157, 5: 158, 6: 159, 7: 160, 8: 161, 9: 162, 10: 163, 11: 164, 19: 165,
                    20: 166, 21: 265, 22: 266, 23: 267, 24: 268, 25: 269, 26: 270, 27: 271,
                    28: 272, 29: 273, 30: 274, 31: 277, 32: 278, 33: 279, 34: 280, 35: 281,
                    37: 508, 38: 509, 39: 510, 40: 511, 41: 512, 42: 513, 43: 514, 44: 515,
                    45: 516}
norm = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())
challenges = []
chal_unlock_ids = set()
for n, name in sorted(chal_names.items()):
    unlock = None
    if n not in DEFAULT_CHALLENGES:
        unlock = CHALLENGE_UNLOCK[n]
        assert norm(trk[unlock]["name"]) == norm(name), (n, name, trk[unlock]["name"])
        chal_unlock_ids.add(unlock)
    rewards = []
    for e in trk.values():
        m = re.search(r"\(challenge #(\d+)\)", e["unlock"]["text"])  # first one counts
        if (e["unlock"]["type"] == "challenge" and m and int(m.group(1)) == n
                and e["id"] not in CHALLENGE_UNLOCK.values()):
            rewards.append(e["id"])
    challenges.append({"n": n, "name": name, "unlock": unlock, "rewards": rewards})
assert all(c["rewards"] for c in challenges), [c for c in challenges if not c["rewards"]]

# ---------------------------------------------------------------- achievement rules
# Explicit prerequisites. Anything not listed falls back to text matching.
OVERRIDES = {
    # character unlocks
    3: [BOSS("satan")], 32: [BOSS("moms_heart")], 81: [A(4)], 251: [BOSS("greed")],
    340: [BOSS("mega_satan")], 405: [BOSS("mother")], 82: [], 390: [], 391: [],
    404: [{"char": "lazarus"}, BOSS("moms_heart")],
    # challenge unlocks
    157: [A(34), {"char": "eve"}, M("eve", "blue_baby")],
    159: [BOSS("moms_heart")], 160: [A(34), {"char": "lazarus"}], 162: [BOSS("moms_heart")],
    164: [A(62), A(15), {"char": "judas"}, A(34)], 165: [A(155), A(34)],
    267: [A(28), A(34)], 268: [{"char": "cain"}, M("cain", "isaac"), A(28)],
    270: [M("isaac", "satan"), A(348), A(340)],
    271: [BOSS("isaac")], 273: [{"char": "judas"}, A(34)],
    277: [A(348), A(340)], 279: [A(34)], 280: [A(348), A(340), A(78)], 281: [BOSS("isaac")],
    508: [{"char": "bethany"}, A(147), A(34)],
    509: [{"char": "bethany"}, M("bethany", "satan"), A(34), A(71)],
    510: [BOSS("mother")], 511: [BOSS("mother")], 512: [A(34), A(386)],
    513: [{"char": "tainted_forgotten"}], 514: [{"char": "tainted_cain"}],
    515: [{"char": "tainted_jacob"}], 516: [{"char": "tainted_eden"}],
    # misc
    7: [A(5)], 372: [A(5)], 143: [A(142)], 58: [A(155)], 370: [A(155)], 373: [A(155)],
    415: [BOSS("beast")], 411: [BOSS("mother")], 366: [BOSS("lamb")], 41: [BOSS("blue_baby"), BOSS("lamb")],
    155: [BOSS("isaac")], 83: [BOSS("isaac")], 40: [A(4)], 374: [A(4)],
    341: [BOSS("greed")], 320: [BOSS("hush")], 338: [BOSS("delirium")], 357: [BOSS("delirium")],
    348: [BOSS("lamb")], 635: [BOSS("mother")], 407: [BOSS("hush")], 234: [BOSS("moms_heart")],
    57: [BOSS("isaac")], 78: [BOSS("satan")], 34: [BOSS("moms_heart")],
    346: [BOSS("blue_baby")], 347: [BOSS("blue_baby")],
    77: [{"any": [M("judas", "blue_baby"), A(5)]}],
}
for i in range(17):  # tainted unlocks: base character + Red Key, done at Home
    OVERRIDES[474 + i] = [{"char": TAINTED_BASE[i]}, A(415)]

# How a goal is reached. Default is "act": something you can decide to go do.
#   luck  - needs specific items/rooms/bosses to show up
#   grind - a big counter that fills over many runs
LUCK = {15, 19, 23, 24, 25, 27, 31, 35, 36, 65, 82, 143, 144, 146, 161, 258, 363, 366, 367,
        377, 381, 382, 384, 386, 387, 389, 406, 408, 410, 523, 546}
GRIND = {12, 16, 17, 18, 22, 26, 28, 30, 61, 64, 66, 85, 86, 87, 88, 142, 145, 147, 148, 343,
         344, 345, 349, 350, 353, 356, 358, 362, 364, 371, 372, 373, 375, 376, 380, 383, 385,
         409, 412, 413, 414, 545}

# ---- counters for count-based achievements (REPENTOGON EventCounter indices)
# achievement id -> (counter index, target)
C = dict(MOM=1, ROCKS=2, TINTED=3, POOP=5, DEATHCARD=7, ARCADES=9, DEATHS=10, ISAAC=11, SHOPKEEPER=12,
         SATAN=13, SHELL=14, ANGEL=15, DEVIL=16, BLOODDON=17, SLOTS=18, DONATE=20, STREAK=22, BEST_STREAK=23,
         GREED_DONATE=115, HUSH=158, DAILY_PLAYED=190, DAILY_STREAK=192, DAILY_WON=193, RAINBOW=194,
         BATTERIES=195, CARDS=196, SHOPBUY=197, CHESTS=198, WALLS=199, CLOT=200, CEMENT=201, BEDS=202,
         PLUM=493, BUMKILL=494, BUMPAY=495)
P = {}
for a, n in {8: 3, 10: 8, 11: 9, 32: 10, 33: 5, 34: 11, 139: 4, 140: 6, 141: 7, 150: 2, 234: 10, 342: 11,
             343: 16, 344: 21, 345: 30, 159: 3, 162: 9, 279: 11}.items(): P[a] = ("MOM", n)
P.update({85: ("ROCKS", 100), 350: ("ROCKS", 500), 12: ("TINTED", 100), 28: ("TINTED", 10),
          145: ("POOP", 100), 36: ("DEATHCARD", 4), 26: ("ARCADES", 10), 30: ("DEATHS", 100),
          57: ("ISAAC", 5), 68: ("ISAAC", 10), 271: ("ISAAC", 5), 281: ("ISAAC", 5), 61: ("SHOPKEEPER", 20),
          78: ("SATAN", 5), 64: ("SHELL", 100), 66: ("ANGEL", 10), 380: ("ANGEL", 25), 142: ("DEVIL", 20),
          376: ("DEVIL", 25), 383: ("DEVIL", 50), 147: ("BLOODDON", 30), 148: ("SLOTS", 30),
          134: ("DONATE", 10), 135: ("DONATE", 50), 136: ("DONATE", 150), 137: ("DONATE", 400),
          138: ("DONATE", 999), 59: ("DONATE", 900), 151: ("DONATE", 20), 152: ("DONATE", 100),
          153: ("DONATE", 200), 154: ("DONATE", 600), 322: ("BEST_STREAK", 3),
          242: ("GREED_DONATE", 2), 243: ("GREED_DONATE", 14), 244: ("GREED_DONATE", 33),
          245: ("GREED_DONATE", 68), 246: ("GREED_DONATE", 111), 247: ("GREED_DONATE", 234),
          248: ("GREED_DONATE", 439), 249: ("GREED_DONATE", 666), 250: ("GREED_DONATE", 879),
          251: ("GREED_DONATE", 1000), 275: ("GREED_DONATE", 999), 341: ("GREED_DONATE", 500),
          407: ("HUSH", 3), 325: ("DAILY_PLAYED", 31), 354: ("DAILY_WON", 7), 336: ("DAILY_STREAK", 5),
          353: ("RAINBOW", 5), 358: ("BATTERIES", 20), 362: ("CARDS", 20), 364: ("SHOPBUY", 50),
          371: ("CHESTS", 20), 375: ("WALLS", 50), 377: ("CLOT", 10), 382: ("CEMENT", 5),
          385: ("BEDS", 10), 409: ("PLUM", 10), 545: ("BUMKILL", 10), 523: ("BUMPAY", 5)})

# Never offered as goals: they complete themselves as a consequence of other goals.
AGGREGATE = {69, 84, 235, 339, 637, 547, 636, 276, 156, 324}
ONLINE = {638, 639, 640}
# Mark-type achievements with extra conditions: handled as standalone goals.
SPECIAL_MARK = {157, 268, 270, 404, 509}

TARGET_WORDS = [
    ("moms_heart", r"Mom's Heart|It Lives"), ("isaac", r"\bIsaac\b"), ("satan", r"(?<!Mega )Satan"),
    ("blue_baby", r"\?\?\?"), ("lamb", r"The Lamb"), ("boss_rush", r"Boss Rush"), ("hush", r"Hush"),
    ("mega_satan", r"Mega Satan"), ("delirium", r"Delirium"), ("mother", r"Mother"),
    ("beast", r"Beast"), ("greed", r"Greed"),
]


def mark_targets(text):
    """'Defeat Isaac, ???, Satan, and The Lamb as Tainted Eve' -> (char, [bosses], hard)."""
    m = re.match(r"^(?:Defeat|Complete|Earn)\s+(?:the\s+)?(.+?)\s+(?:on [Hh]ard mode\s+)?as\s+(.+?)(?:\s+on [Hh]ard mode)?$", text)
    if not m:
        return None
    what, who = m.group(1), m.group(2).strip()
    cid = CHAR_BY_NAME.get(who.lower())
    if not cid:
        return None
    bosses = [b for b, rx in TARGET_WORDS if re.search(rx, what)]
    if "Mega Satan" in what:
        bosses = [b for b in bosses if b != "satan"]
    hard = bool(re.search(r"[Hh]ard mode|Greedier", text))
    return cid, bosses, hard


def text_prereqs(text):
    reqs = []
    for b, rx in BOSS_TEXT.items():
        if re.search(rx, text):
            reqs.append(BOSS(b))
    if re.search(r"Harbinger", text):
        reqs.append(A(5))
    if re.search(r"Chapter 4", text):
        reqs.append(A(4))
    if re.search(r"Angel(?! Room)s?\b(?! Room)", text) and "Angel Room" not in text:
        reqs.append(A(155))
    return reqs


link_by_id = {int(k): v.get("link") for k, v in vach.items() if isinstance(v, dict) and k.isdigit()}

achievements = []
problems = []
for i in sorted(trk):
    e = trk[i]
    u = e["unlock"]
    text = u["text"]
    entry = {"id": i, "name": e["name"], "reward": e.get("reward") or e["description"],
             "text": text, "link": link_by_id.get(i) or e["name"]}

    if i in AGGREGATE or re.search(r"Earn all|Collect every|Unlock all", text):
        entry["kind"] = "aggregate"
    elif u["type"] == "challenge" and i not in chal_unlock_ids:
        entry["kind"] = "challengeReward"
    elif u["type"] == "character_completion" and i not in SPECIAL_MARK:
        entry["kind"] = "mark"
        parsed = mark_targets(text)
        if parsed is None:
            # fall back on the tracker's structured fields
            parsed = (u["character"], [u["target"]], False)
            if not re.match(r"^(Defeat|Complete)", text):
                problems.append((i, text))
        cid, bosses, hard = parsed
        if not bosses:
            bosses = [u["target"]]
        entry["marks"] = [[cid, b] for b in bosses]
        entry["hard"] = hard
        if i == 199:
            entry["tier"] = "character"
    else:
        entry["kind"] = "goal"
        if i in chal_unlock_ids:
            entry["tier"] = "challengeUnlock"
        elif e["category"] == "character" or i in CHAR_UNLOCK.values() or 474 <= i <= 490:
            entry["tier"] = "character"
        elif i in ONLINE:
            entry["tier"] = "other"
            entry["online"] = True
        elif re.search(r"Daily", text):
            entry["tier"] = "other"
            entry["daily"] = True
        elif re.search(r"Donation Machine", text):
            entry["tier"] = "other"
        else:
            entry["tier"] = "misc"
        entry["reqs"] = OVERRIDES[i] if i in OVERRIDES else text_prereqs(text)
        entry["style"] = "luck" if i in LUCK else "grind" if i in GRIND else "act"
    if i in P:
        entry["progress"] = [C[P[i][0]], P[i][1]]
        if P[i][0] == "GREED_DONATE":
            entry["greed"] = True
    achievements.append(entry)

kb = {
    "source": "Achievement data: reiassezbeau/isaac-completion-tracker (GPL-3.0), compiled from bindingofisaacrebirth.wiki.gg. Mark counter indices: PeruManterola/isaac-save-viewer (GPL-3.0).",
    "bosses": [{"id": b, "name": n, "reqs": r, "hardExtra": HARD_EXTRA.get(b, []),
                "hardName": HARD_NAME.get(b)} for b, n, r in BOSSES],
    "characters": characters,
    "challenges": challenges,
    "achievements": achievements,
}
(ROOT / "src" / "kb.json").write_text(json.dumps(kb, separators=(",", ":")))

assert not (LUCK & GRIND)
for i in LUCK | GRIND:
    assert trk[i] and next(a for a in achievements if a["id"] == i)["kind"] == "goal", i
import collections
print("kinds:", collections.Counter(a["kind"] for a in achievements))
print("tiers:", collections.Counter(a.get("tier") for a in achievements if a["kind"] == "goal"))
print("mark parse fallbacks:", problems)
print("styles:", collections.Counter(a.get("style") for a in achievements if a["kind"] == "goal"))
