// Isaac Goal Picker engine: save parsing, goal graph, priority promotion, weighted pick.
// SPDX-License-Identifier: GPL-3.0-or-later

export const TIERS = {
  misc: "Miscellaneous achievements",
  challengeUnlock: "Challenge unlocks",
  challengeCompletion: "Challenge completions",
  character: "New characters",
  marks: "Completion marks",
  other: "Other (donations, dailies, online)",
};
export const DEFAULT_ORDER = ["misc", "challengeUnlock", "challengeCompletion", "character", "marks", "other"];

// ------------------------------------------------------------------ save parsing

const BYTE_CHUNKS = new Set([1, 4, 5, 6, 7, 10, 12]);
const INT_CHUNKS = new Set([2, 3, 8, 9]);

export class SaveError extends Error {}

/** Parses rep+persistentgamedataN.dat. Only reads what the picker needs. */
export function parseSave(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const header = new TextDecoder().decode(bytes.slice(0, 16)).replace(/\0/g, "").trim();
  if (header.startsWith("ISAACNG_GSR")) {
    throw new SaveError("That's a mid-run file (gamestate). Pick the persistentgamedata file instead.");
  }
  if (!/^ISAACNGSAVE(09|1\d)R$/.test(header)) {
    throw new SaveError("That doesn't look like a Repentance/Repentance+ save file.");
  }
  let p = 20; // 16-byte magic + 4-byte checksum
  const chunks = {};
  while (p + 12 <= bytes.length) {
    const type = view.getInt32(p, true);
    p += 8; // type + (unreliable) length
    if (BYTE_CHUNKS.has(type)) {
      const n = view.getInt32(p, true);
      chunks[type] = bytes.slice(p + 4, p + 4 + n);
      p += 4 + n;
    } else if (INT_CHUNKS.has(type)) {
      const n = view.getInt32(p, true);
      const arr = new Int32Array(n);
      for (let i = 0; i < n; i++) arr[i] = view.getInt32(p + 4 + i * 4, true);
      chunks[type] = arr;
      p += 4 + n * 4;
    } else if (type === 11) {
      const n = view.getUint32(p, true);
      p += 4;
      for (let i = 0; i < n; i++) {
        const count = view.getInt32(p + 4, true);
        p += 8 + count * 2; // count/4 entries of 8 bytes
      }
    } else {
      break; // unknown trailing data (newer versions); everything we need comes first
    }
  }
  const ach = chunks[1];
  const counters = chunks[2];
  if (!ach || !counters) throw new SaveError("Couldn't find the achievements/counters data in that file.");
  if (ach.length < 642) {
    throw new SaveError(`This save has ${ach.length - 1} achievements; it needs to be a Repentance+ save (641).`);
  }
  const unlocked = new Set();
  for (let i = 1; i < ach.length; i++) if (ach[i]) unlocked.add(i);
  return { header, unlocked, counters, challengesDone: chunks[7] ? Array.from(chunks[7]) : [] };
}

/** Mark level: 0 none, 1 normal, 2 hard. Best of offline (bits 0-1) and online (bits 2-3). */
export function markLevel(counterValue) {
  const lvl = (v) => (v >= 2 ? 2 : v);
  return Math.max(lvl(counterValue & 3), lvl((counterValue >> 2) & 3));
}

// ------------------------------------------------------------------ goal graph

export function buildGoals(kb, save, opts) {
  const { unlocked, counters } = save;
  const chars = new Map(kb.characters.map((c) => [c.id, c]));
  const bosses = new Map(kb.bosses.map((b) => [b.id, b]));
  const achs = new Map(kb.achievements.map((a) => [a.id, a]));
  const level = (c, b) => markLevel(counters[chars.get(c).counters[b]] ?? 0);
  const has = (id) => unlocked.has(id);

  // ---- requirement satisfaction
  const sat = (r) => {
    if (r.a !== undefined) return has(r.a);
    if (r.m) return level(r.m[0], r.m[1]) >= 1;
    if (r.char) return chars.get(r.char).unlock == null || has(chars.get(r.char).unlock);
    if (r.boss) return bosses.get(r.boss).reqs.every(sat);
    if (r.any) return r.any.some(sat);
    throw new Error("bad req " + JSON.stringify(r));
  };

  const goals = new Map();
  const add = (g) => goals.set(g.id, g);

  // ---- achievement goals
  for (const a of kb.achievements) {
    if (a.kind !== "goal" || has(a.id)) continue;
    if (a.online && !opts.includeOnline) continue;
    if (a.daily && !opts.includeDaily) continue;
    add({
      id: "A" + a.id, type: "ach", tier: a.tier, style: a.style, reqs: a.reqs, unlocks: [a],
      title: a.name, detail: cleanText(a.text), wiki: a.link, greed: !!a.greed,
      progress: a.progress ? { have: Math.max(0, counters[a.progress[0]] ?? 0), need: a.progress[1] } : null,
    });
  }

  // ---- mark goals (one per character x boss)
  const marksByCell = new Map();
  for (const a of kb.achievements) {
    if (a.kind !== "mark" || has(a.id)) continue;
    for (const [c, b] of a.marks) {
      const k = c + ":" + b;
      if (!marksByCell.has(k)) marksByCell.set(k, []);
      marksByCell.get(k).push(a);
    }
  }
  const greedier = has(341);
  for (const c of kb.characters) {
    for (const b of kb.bosses) {
      const lvl = level(c.id, b.id);
      const attached = marksByCell.get(c.id + ":" + b.id) ?? [];
      let need = opts.hardMarks ? 2 : 1;
      for (const a of attached) need = Math.max(need, a.hard ? 2 : 1);
      if (lvl >= need) continue;
      let hard = need === 2;
      // Greedier needs its own unlock; until then aim for a normal Greed mark if that's still missing.
      if (b.id === "greed" && hard && !greedier && lvl === 0) hard = false;
      const reqs = [{ char: c.id }, { boss: b.id }, ...(hard ? b.hardExtra : [])];
      const gives = attached.filter((a) => hard || !a.hard);
      let tier = "marks";
      for (const a of gives) if (a.tier && rank(opts.order, a.tier) < rank(opts.order, tier)) tier = a.tier;
      const bossName = hard && b.hardName ? b.hardName : b.name;
      add({
        id: `M:${c.id}:${b.id}`, type: "mark", tier, style: "act", reqs, unlocks: gives, char: c.id, boss: b.id, hard,
        title: `Beat ${bossName} as ${c.name}`,
        detail: hard ? (b.id === "greed" ? "Greedier mode." : "On Hard mode.") : (b.id === "greed" ? "Greed mode." : "Normal mode is enough."),
        wiki: c.tainted ? "Tainted_" + c.name.replace(/^Tainted /, "").replace(/ /g, "_") : c.name.replace(/ /g, "_"),
      });
    }
  }

  // ---- challenge goals
  for (const ch of kb.challenges) {
    const missing = ch.rewards.filter((id) => !has(id)).map((id) => achs.get(id));
    if (!missing.length) continue;
    add({
      id: "C" + ch.n, type: "challenge", tier: "challengeCompletion", style: "act",
      reqs: ch.unlock ? [{ a: ch.unlock }] : [], unlocks: missing,
      title: `Complete challenge #${ch.n}: ${ch.name}`, detail: "", wiki: ch.name,
    });
  }

  // ---- which goals would satisfy an unmet requirement
  const challengeOfReward = new Map();
  for (const ch of kb.challenges) for (const id of ch.rewards) challengeOfReward.set(id, "C" + ch.n);
  const unmetGoals = (r) => {
    if (sat(r)) return [];
    if (r.a !== undefined) {
      const a = achs.get(r.a);
      if (a.kind === "goal") return goals.has("A" + a.id) ? ["A" + a.id] : [];
      if (a.kind === "mark") return a.marks.map(([c, b]) => `M:${c}:${b}`).filter((id) => goals.has(id));
      if (a.kind === "challengeReward") return [challengeOfReward.get(a.id)].filter((id) => goals.has(id));
      return [];
    }
    if (r.m) return [`M:${r.m[0]}:${r.m[1]}`].filter((id) => goals.has(id));
    if (r.char) return unmetGoals({ a: chars.get(r.char).unlock });
    if (r.boss) return bosses.get(r.boss).reqs.flatMap(unmetGoals);
    if (r.any) return r.any.flatMap(unmetGoals);
    return [];
  };

  for (const g of goals.values()) {
    g.feasible = g.reqs.every(sat);
    g.blockers = [...new Set(g.reqs.flatMap(unmetGoals))].filter((id) => id !== g.id);
    g.ownRank = rank(opts.order, g.tier);
    g.effRank = g.ownRank;
    g.promotedFor = null;
  }

  // ---- priority promotion: a blocker inherits the best priority of anything it blocks
  let changed = true;
  while (changed) {
    changed = false;
    for (const g of goals.values()) {
      for (const bid of g.blockers) {
        const b = goals.get(bid);
        if (g.effRank < b.effRank) {
          b.effRank = g.effRank;
          b.promotedFor = g.promotedFor ?? g.id; // point at the original high-priority goal
          b.promotedVia = g.id;
          changed = true;
        }
      }
    }
  }
  return goals;
}

const rank = (order, tier) => {
  const i = order.indexOf(tier);
  return i < 0 ? order.length : i;
};

function cleanText(t) {
  return t
    .replace(/^It's complicated\s*/, "")
    .split(/(?<=[a-z0-9!.)])(?=[A-Z][a-z])/)[0] // wiki notes glued onto the condition
    .replace(/\s+/g, " ")
    .trim();
}

// ------------------------------------------------------------------ picking

/** Can this goal be the main pick? Luck goals never; grinds only if allowed. */
export const isMainEligible = (g, allowGrind = false) => g.style === "act" || (allowGrind && g.style === "grind");

/**
 * Picks one feasible goal. `variety` 0..1: 0 = always the top non-empty tier,
 * 1 = every tier equally likely. Promoted goals get double weight inside their tier.
 */
export function pickGoal(goals, { variety = 0.45, exclude = null, allowGrind = false, skip = () => false, rng = Math.random } = {}) {
  const byRank = new Map();
  for (const g of goals.values()) {
    if (!g.feasible || g.id === exclude || !isMainEligible(g, allowGrind) || skip(g)) continue;
    if (!byRank.has(g.effRank)) byRank.set(g.effRank, []);
    byRank.get(g.effRank).push(g);
  }
  const ranks = [...byRank.keys()].sort((a, b) => a - b);
  if (!ranks.length) return null;
  const v = Math.min(Math.max(variety, 0), 1);
  const tierWeights = ranks.map((_, i) => (i === 0 ? 1 : Math.pow(v, i)));
  const r = chooseWeighted(ranks, tierWeights, rng);
  const pool = byRank.get(r);
  return chooseWeighted(pool, pool.map((g) => (g.effRank < g.ownRank ? 2 : 1)), rng);
}

/**
 * Side list of luck (and, when they can't be main goals, grind) goals to keep an eye out for.
 * Highest effective priority first; random order within a priority level.
 */
export function pickWatch(goals, { n = 3, allowGrind = false, skip = () => false, rng = Math.random } = {}) {
  const pool = [...goals.values()].filter((g) => g.feasible && !isMainEligible(g, allowGrind) && !skip(g));
  const keyed = pool.map((g) => [g.effRank + rng() * 0.999, g]);
  keyed.sort((a, b) => a[0] - b[0]);
  return keyed.slice(0, n).map(([, g]) => g);
}

// ------------------------------------------------------------------ run plan pairing

// Which mark routes pass through a boss: a goal that needs boss X fits any run aimed at these.
const ROUTE_COVERS = {
  moms_heart: ["moms_heart", "isaac", "satan", "blue_baby", "lamb", "mega_satan", "hush", "delirium"],
  isaac: ["isaac", "blue_baby"], satan: ["satan", "lamb"], blue_baby: ["blue_baby"], lamb: ["lamb"],
  mega_satan: ["mega_satan"], hush: ["hush", "delirium"], delirium: ["delirium"], boss_rush: ["boss_rush"],
  mother: ["mother"], beast: ["beast"], greed: ["greed"],
};
const bossReqs = (g) => g.reqs.filter((r) => r.boss).map((r) => r.boss);
const needsChar = (g) => g.reqs.some((r) => r.char) || /streak|Reset/i.test(g.detail);

/** Can achievement goal `a` be done in the same run as a mark on `markBoss`? */
function fitsRun(a, markBoss) {
  if (a.greed) return markBoss === "greed";
  if (markBoss === "greed") return false;
  return bossReqs(a).every((b) => (ROUTE_COVERS[b] || []).includes(markBoss));
}

/**
 * Something to do in the same run as `g`: a mark for a character-free achievement goal,
 * or a character-free achievement for a mark goal. Best priority first, random within.
 */
export function pairFor(goals, g, { skip = () => false, rng = Math.random } = {}) {
  if (!g) return null;
  let pool;
  if (g.type === "ach" && g.style === "act" && !needsChar(g)) {
    pool = [...goals.values()].filter((m) => m.type === "mark" && m.feasible && !skip(m) && fitsRun(g, m.boss));
  } else if (g.type === "mark") {
    pool = [...goals.values()].filter((a) => a.type === "ach" && a.style === "act" && a.feasible && !skip(a)
      && !needsChar(a) && a.tier !== "other" && fitsRun(a, g.boss));
  } else return null;
  if (!pool.length) return null;
  const best = Math.min(...pool.map((x) => x.effRank));
  const top = pool.filter((x) => x.effRank === best);
  return top[Math.floor(rng() * top.length)];
}

function chooseWeighted(items, weights, rng) {
  const total = weights.reduce((s, w) => s + w, 0);
  let x = rng() * total;
  for (let i = 0; i < items.length; i++) {
    x -= weights[i];
    if (x < 0) return items[i];
  }
  return items[items.length - 1];
}

/** Chain explaining a promotion: [goal, via, ..., original]. */
export function promotionChain(goals, g) {
  const chain = [];
  let cur = g;
  const seen = new Set();
  while (cur && cur.promotedVia && !seen.has(cur.id)) {
    seen.add(cur.id);
    cur = goals.get(cur.promotedVia);
    chain.push(cur);
  }
  return chain;
}
