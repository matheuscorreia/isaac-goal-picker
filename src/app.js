// UI for the goal picker. Uses the engine.js functions (inlined before this).
const KB = JSON.parse(document.getElementById("kb").textContent);
const $ = (id) => document.getElementById(id);
const STORE = "isaac-goal-picker:v1";
const REPO = "https://github.com/matheuscorreia/isaac-goal-picker";

const store = {
  load() { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } },
  save(s) { try { localStorage.setItem(STORE, JSON.stringify(s)); } catch { /* storage unavailable */ } },
};

const state = Object.assign(
  { order: DEFAULT_ORDER.slice(), variety: 0.6, hardMarks: true, includeDaily: true, includeOnline: false,
    allowGrind: false, saveB64: null, saveName: null, savedAt: null, currentId: null, watchIds: [], pairId: null,
    snoozed: [], never: [], neverChars: [], snapshot: null, lastDiff: null },
  store.load(),
);
// keep order valid if tiers change between versions
state.order = state.order.filter((t) => t in TIERS);
for (const t of DEFAULT_ORDER) if (!state.order.includes(t)) state.order.push(t);

let save = null;
let goals = null;
const achById = new Map(KB.achievements.map((a) => [a.id, a]));
const charById = new Map(KB.characters.map((c) => [c.id, c]));
const bossById = new Map(KB.bosses.map((b) => [b.id, b]));

const persist = () => store.save(state);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const wiki = (page) => "https://bindingofisaacrebirth.wiki.gg/wiki/" + encodeURIComponent(String(page).replace(/ /g, "_"));
const skip = (g) => state.snoozed.includes(g.id) || state.never.includes(g.id) || (g.char && state.neverChars.includes(g.char));
const pickOpts = () => ({ variety: state.variety, allowGrind: state.allowGrind, skip });

function b64FromBuf(buf) {
  let s = ""; const b = new Uint8Array(buf);
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s);
}
function bufFromB64(b64) {
  const s = atob(b64); const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b.buffer;
}

// ------------------------------------------------------------------ snapshots & diff
function snapshotOf(sv) {
  let m = "";
  for (const c of KB.characters) for (const b of KB.bosses) m += markLevel(sv.counters[c.counters[b.id]] ?? 0);
  return { u: [...sv.unlocked], m };
}

function diffSnapshots(prev, next) {
  const before = new Set(prev.u);
  const ach = next.u.filter((id) => !before.has(id));
  const marks = [];
  let i = 0;
  for (const c of KB.characters) for (const b of KB.bosses) {
    const was = +prev.m[i], now = +next.m[i];
    if (now > was) marks.push([c.id, b.id, now]);
    i++;
  }
  return { ach, marks };
}

// ------------------------------------------------------------------ loading
async function loadFile(file) {
  $("error").classList.add("hidden");
  try {
    const buf = await file.arrayBuffer();
    const next = parseSave(buf);
    const prevGoalId = state.currentId;
    const prevGoal = goals && prevGoalId ? goals.get(prevGoalId) : null;
    const snap = snapshotOf(next);
    let diff = null;
    if (state.snapshot) {
      diff = diffSnapshots(state.snapshot, snap);
      diff.at = new Date().toISOString();
      diff.goalTitle = prevGoal ? prevGoal.title : null;
    }
    save = next;
    state.saveB64 = b64FromBuf(buf);
    state.saveName = file.name;
    state.savedAt = new Date().toISOString();
    state.snapshot = snap;
    if (diff && (diff.ach.length || diff.marks.length)) state.snoozed = []; // progress made: snoozes expire
    recompute();
    if (diff) {
      const still = prevGoalId && goals.get(prevGoalId);
      diff.goalDone = !!prevGoalId && (!still || (still.progress && prevGoal && prevGoal.progress
        && still.progress.have >= still.progress.need));
      diff.goalProgress = still && still.progress && prevGoal && prevGoal.progress
        && still.progress.have > prevGoal.progress.have ? [prevGoal.progress.have, still.progress.have, still.progress.need] : null;
      state.lastDiff = diff;
      if (diff.goalDone) state.currentId = null;
    } else {
      state.lastDiff = null;
      state.currentId = null;
    }
    persist();
    show();
  } catch (e) {
    $("error").textContent = e instanceof SaveError ? e.message : "Couldn't read that file: " + e.message;
    $("error").classList.remove("hidden");
    if (!save) {
      $("empty").classList.remove("hidden");
      $("loaded").classList.add("hidden");
    } else {
      $("loaded").prepend($("error"));
    }
  }
}

function recompute() {
  goals = buildGoals(KB, save, {
    order: state.order, hardMarks: state.hardMarks,
    includeDaily: state.includeDaily, includeOnline: state.includeOnline,
  });
}

function show() {
  $("empty").classList.add("hidden");
  $("loaded").classList.remove("hidden");
  if (!goals) recompute();
  let g = state.currentId && goals.get(state.currentId);
  if (!g || !g.feasible || !isMainEligible(g, state.allowGrind) || skip(g)) g = roll();
  renderAll(false);
  $("loadedinfo").textContent = state.saveName
    ? `${state.saveName} · loaded ${new Date(state.savedAt).toLocaleString()}` : "";
}

function roll(exclude = null) {
  const g = pickGoal(goals, { ...pickOpts(), exclude });
  state.currentId = g ? g.id : null;
  state.watchIds = pickWatch(goals, pickOpts()).map((w) => w.id);
  const p = pairFor(goals, g, { skip });
  state.pairId = p ? p.id : null;
  persist();
  return g;
}

function renderAll(animate = true) {
  renderDiff();
  renderGoal(goals.get(state.currentId), animate);
  renderWatch();
  renderStats();
  renderSettings();
  renderPool();
}

// ------------------------------------------------------------------ rendering
function progressBar(p) {
  if (!p) return "";
  const pct = Math.min(100, Math.round((p.have / p.need) * 100));
  return `<div class="prog"><div class="bar"><span style="width:${pct}%"></span></div><span class="num">${Math.min(p.have, p.need)} / ${p.need}</span></div>`;
}

function renderDiff() {
  const d = state.lastDiff;
  const box = $("diff");
  if (!d) { box.classList.add("hidden"); return; }
  const items = [
    ...d.ach.map((id) => achById.get(id)).filter(Boolean).map((a) => esc(a.name)),
    ...d.marks.map(([c, b, lvl]) => {
      const boss = bossById.get(b);
      const name = lvl === 2 && boss.hardName ? boss.hardName : boss.name.replace(/ \(.*\)$/, "");
      return `${esc(name)} as ${esc(charById.get(c).name)}${lvl === 2 ? " (Hard)" : ""}`;
    }),
  ];
  let head;
  if (d.goalDone) head = `<b>Goal done:</b> ${esc(d.goalTitle)} ✓ Here's a new one.`;
  else if (d.goalProgress) head = `<b>Progress on your goal:</b> ${esc(d.goalTitle)}: ${d.goalProgress[0]} → ${d.goalProgress[1]} of ${d.goalProgress[2]}.`;
  else if (d.goalTitle && items.length) head = `Your goal (${esc(d.goalTitle)}) isn't done yet.`;
  else head = "";
  const body = items.length
    ? `<b>New since last load (${items.length}):</b> ${items.slice(0, 12).join(", ")}${items.length > 12 ? `, and ${items.length - 12} more` : ""}.`
    : "Nothing new since the last load.";
  box.innerHTML = `${head ? `<div>${head}</div>` : ""}<div>${body}</div><button class="x" id="diffclose" aria-label="Dismiss">×</button>`;
  box.classList.remove("hidden");
  $("diffclose").onclick = () => { state.lastDiff = null; persist(); box.classList.add("hidden"); };
}

function reportUrl(g) {
  const reqs = JSON.stringify(g.reqs);
  const body = `**Goal:** ${g.title}\n**Id:** \`${g.id}\`\n**Tier:** ${TIERS[g.tier]} (shown as ${TIERS[state.order[g.effRank]]})\n**Kind:** ${g.style}\n**Requirements in data:** \`${reqs}\`\n\n**What's wrong:**\n`;
  return `${REPO}/issues/new?title=${encodeURIComponent("Wrong rule: " + g.title)}&body=${encodeURIComponent(body)}`;
}

function renderGoal(g, animate = true) {
  const card = $("card");
  if (!g) {
    card.innerHTML = `<p class="goal-title">Nothing left to pick.</p><p class="goal-detail">Either you're done, or everything open is filtered out or hidden in the settings.</p>`;
    return;
  }
  const promoted = g.effRank < g.ownRank;
  const tierLabel = TIERS[state.order[g.effRank]];
  let why = "";
  if (promoted) {
    const chain = promotionChain(goals, g);
    const target = chain[chain.length - 1];
    const via = chain.slice(0, -1);
    why = `<div class="why">Pulled up from <b>${esc(TIERS[g.tier])}</b>: it's needed for <b>${esc(target.title)}</b> (${esc(TIERS[target.tier])})`
      + (via.length ? `, by way of ${via.map((x) => esc(x.title)).join(" → ")}` : "") + ".</div>";
  }
  const unlocks = g.unlocks
    .filter((a) => g.type !== "ach" || a.reward !== a.name)
    .map((a) => {
      const extra = g.type === "mark" && a.marks && a.marks.length > 1
        ? ` <span class="r">(also needs ${a.marks.filter(([c, b]) => !(c === g.char && b === g.boss)).length} more mark${a.marks.length > 2 ? "s" : ""})</span>` : "";
      return `<li><a href="${wiki(a.link)}" target="_blank" rel="noopener">${esc(a.name)}</a> <span class="r">— ${esc(a.reward)}</span>${extra}</li>`;
    });
  const unlockBlock = g.type === "ach"
    ? `<p class="small">Unlocks: <a href="${wiki(g.wiki)}" target="_blank" rel="noopener">${esc(g.unlocks[0].reward)}</a></p>`
    : unlocks.length ? `<p class="small" style="margin-bottom:0"><b>Unlocks</b></p><ul class="unlocks">${unlocks.join("")}</ul>`
    : `<p class="small">No unlock tied to this one: it's for the completion mark itself.</p>`;
  const pair = state.pairId && goals.get(state.pairId);
  const pairBlock = pair && pair.feasible && !skip(pair)
    ? `<div class="pair"><b>Same run:</b> ${esc(pair.title)}${pair.type === "ach" ? ` <span class="r">(${esc(pair.detail)})</span>` : ""}
       ${progressBar(pair.progress)}<button class="link" id="pairnext">another</button></div>` : "";
  const charName = g.char ? charById.get(g.char).name : null;
  card.innerHTML = `
    <span class="chip ${promoted ? "promoted" : ""}">${esc(tierLabel)}</span>
    <div class="goal-title">${esc(g.title)}</div>
    ${g.detail ? `<p class="goal-detail">${esc(g.detail)}</p>` : ""}
    ${progressBar(g.progress)}
    ${why}
    ${unlockBlock}
    ${pairBlock}
    <div class="card-actions">
      <button class="primary" id="reroll">Reroll</button>
      <button id="snooze" title="Hide until your next save with new progress">Not now</button>
      <button id="never" title="Never pick this goal">Never</button>
      ${charName ? `<button id="neverchar" title="Never pick any goal for this character">Skip all ${esc(charName)}</button>` : ""}
      <span class="spacer"></span>
      <a class="small" href="${wiki(g.wiki)}" target="_blank" rel="noopener">Wiki ↗</a>
      <a class="small muted" href="${reportUrl(g)}" target="_blank" rel="noopener" title="Open a GitHub issue about this goal">Wrong?</a>
    </div>`;
  $("reroll").onclick = () => { roll(g.id); renderGoal(goals.get(state.currentId)); renderWatch(); };
  $("snooze").onclick = () => { state.snoozed.push(g.id); afterHide(g.id); };
  $("never").onclick = () => { state.never.push(g.id); afterHide(g.id); };
  if (charName) $("neverchar").onclick = () => { state.neverChars.push(g.char); afterHide(g.id); };
  if ($("pairnext")) $("pairnext").onclick = () => {
    const others = { skip: (x) => skip(x) || x.id === state.pairId };
    const p = pairFor(goals, g, others);
    if (p) { state.pairId = p.id; persist(); renderGoal(g, false); }
  };
  if (animate) { card.classList.remove("flip"); void card.offsetWidth; card.classList.add("flip"); }
}

function afterHide(id) {
  roll(id);
  persist();
  renderAll();
}

function currentWatch() {
  const list = (state.watchIds || []).map((id) => goals.get(id))
    .filter((w) => w && w.feasible && !isMainEligible(w, state.allowGrind) && !skip(w));
  if (list.length) return list;
  state.watchIds = pickWatch(goals, pickOpts()).map((w) => w.id);
  persist();
  return state.watchIds.map((id) => goals.get(id));
}

function renderWatch() {
  const list = currentWatch();
  $("watch").classList.toggle("hidden", !list.length);
  $("watchlist").innerHTML = list.map((w) => {
    const needed = w.effRank < w.ownRank ? goals.get(w.promotedFor) : null;
    return `<li><span class="wkind">${w.style === "luck" ? "if it shows up" : "builds up"}</span>
      <a href="${wiki(w.wiki)}" target="_blank" rel="noopener">${esc(w.title)}</a>: ${esc(w.detail)}
      ${progressBar(w.progress)}
      ${needed ? `<div class="wneed">Needed for ${esc(needed.title)}</div>` : ""}</li>`;
  }).join("");
}

function renderStats() {
  const all = [...goals.values()];
  const feasible = all.filter((g) => g.feasible && !skip(g));
  const main = feasible.filter((g) => isMainEligible(g, state.allowGrind)).length;
  $("stats").innerHTML = `<span><b>${save.unlocked.size}</b> / 641 achievements</span>`
    + `<span><b>${main}</b> goals doable now</span>`
    + `<span><b>${feasible.length - main}</b> luck/grind side goals</span>`
    + `<span><b>${all.filter((g) => !g.feasible).length}</b> locked behind something</span>`;
}

function tierCounts() {
  const counts = state.order.map(() => 0);
  for (const g of goals.values()) if (g.feasible && isMainEligible(g, state.allowGrind) && !skip(g)) counts[g.effRank]++;
  return counts;
}

function renderSettings() {
  const counts = tierCounts();
  $("order").innerHTML = state.order.map((t, i) => `
    <li><span class="n">${i + 1}</span><span class="label">${esc(TIERS[t])}</span>
    <span class="cnt">${counts[i]} doable</span>
    <button data-i="${i}" data-d="-1" ${i === 0 ? "disabled" : ""} aria-label="Move up">↑</button>
    <button data-i="${i}" data-d="1" ${i === state.order.length - 1 ? "disabled" : ""} aria-label="Move down">↓</button></li>`).join("");
  $("order").querySelectorAll("button").forEach((b) => (b.onclick = () => {
    const i = +b.dataset.i, j = i + +b.dataset.d;
    [state.order[i], state.order[j]] = [state.order[j], state.order[i]];
    changed(true);
  }));
  $("variety").value = state.variety;
  $("hard").checked = state.hardMarks;
  $("daily").checked = state.includeDaily;
  $("online").checked = state.includeOnline;
  $("grind").checked = state.allowGrind;

  const hidden = [
    ...state.neverChars.map((c) => ({ key: "c:" + c, label: `All goals for ${charById.get(c)?.name ?? c}`, kind: "never" })),
    ...state.never.map((id) => ({ key: "n:" + id, label: goals.get(id)?.title ?? id, kind: "never" })),
    ...state.snoozed.map((id) => ({ key: "s:" + id, label: goals.get(id)?.title ?? id, kind: "not now" })),
  ];
  $("hiddenbox").classList.toggle("hidden", !hidden.length);
  $("hiddenlist").innerHTML = hidden.map((h) => `<li><span class="label">${esc(h.label)}</span>
    <span class="cnt">${h.kind}</span><button data-k="${esc(h.key)}">Unhide</button></li>`).join("");
  $("hiddenlist").querySelectorAll("button").forEach((b) => (b.onclick = () => {
    const [t, ...rest] = b.dataset.k.split(":"); const v = rest.join(":");
    const list = t === "c" ? state.neverChars : t === "n" ? state.never : state.snoozed;
    list.splice(list.indexOf(v), 1);
    changed();
  }));
}

function renderPool() {
  const groups = state.order.map(() => []);
  for (const g of goals.values()) if (g.feasible && isMainEligible(g, state.allowGrind) && !skip(g)) groups[g.effRank].push(g);
  $("pool").innerHTML = groups.map((list, i) => list.length ? `
    <h4>${esc(TIERS[state.order[i]])} (${list.length})</h4>
    <ul>${list.map((g) => `<li class="pick" data-id="${esc(g.id)}">${esc(g.title)}${g.progress ? ` <span class="muted">${Math.min(g.progress.have, g.progress.need)}/${g.progress.need}</span>` : ""}${g.effRank < g.ownRank ? " ↑" : ""}</li>`).join("")}</ul>` : "").join("")
    + `<p class="hint">↑ = pulled up because something higher needs it. Tap one to make it your goal.</p>`;
  $("pool").querySelectorAll("li.pick").forEach((li) => (li.onclick = () => {
    state.currentId = li.dataset.id;
    const p = pairFor(goals, goals.get(li.dataset.id), { skip });
    state.pairId = p ? p.id : null;
    persist();
    renderGoal(goals.get(li.dataset.id));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }));
}

function changed(reorder = false) {
  persist();
  recompute();
  let g = state.currentId && goals.get(state.currentId);
  if (!g || !g.feasible || reorder || !isMainEligible(g, state.allowGrind) || skip(g)) roll();
  else if (!state.pairId || !goals.get(state.pairId)) { const p = pairFor(goals, g, { skip }); state.pairId = p ? p.id : null; }
  if (reorder) state.watchIds = [];
  persist();
  renderAll();
}

// ------------------------------------------------------------------ remembered file handle (Chrome/Edge)
const canRemember = "showOpenFilePicker" in window && "indexedDB" in window;
const idb = {
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open("isaac-goal-picker", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  },
  async get(k) {
    const db = await this.open();
    return new Promise((res, rej) => { const q = db.transaction("kv").objectStore("kv").get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  },
  async set(k, v) {
    const db = await this.open();
    return new Promise((res, rej) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); });
  },
  async del(k) {
    const db = await this.open();
    return new Promise((res) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").delete(k); t.oncomplete = res; t.onerror = res; });
  },
};

async function pickAndRemember() {
  let handle;
  try {
    [handle] = await window.showOpenFilePicker({ id: "isaac-save", types: [{ description: "Isaac save", accept: { "application/octet-stream": [".dat"] } }] });
  } catch (e) {
    if (e.name === "AbortError") return;
    showError(e.name === "SecurityError" || /system files/i.test(e.message)
      ? "Chrome won't let pages remember files inside Program Files (where the Steam Cloud save lives). Use tools/windows/sync-save.bat from the repo: it copies the save to Documents\\Isaac Goal Picker, then pick & remember that copy. Dragging the file onto the page also works for a one-off load."
      : "Couldn't open the file: " + e.message);
    return;
  }
  try { await idb.set("handle", handle); } catch { /* can't remember it, still load it */ }
  await loadFile(await handle.getFile());
  updateRefreshButton();
}

async function refreshFromHandle() {
  let handle;
  try { handle = await idb.get("handle"); } catch { handle = null; }
  if (!handle) return pickAndRemember();
  try {
    let perm = await handle.queryPermission({ mode: "read" });
    if (perm !== "granted") perm = await handle.requestPermission({ mode: "read" });
    if (perm !== "granted") { showError("Chrome needs permission to read the save again. Press Refresh and allow it."); return; }
    await loadFile(await handle.getFile());
  } catch (e) {
    showError(`Couldn't re-read ${handle.name}: ${e.message}. Pick it again.`);
    await idb.del("handle");
    updateRefreshButton();
  }
}

async function updateRefreshButton() {
  if (!canRemember) { $("refresh").classList.add("hidden"); $("pickremember").classList.add("hidden"); return; }
  let handle = null;
  try { handle = await idb.get("handle"); } catch { /* ignore */ }
  $("refresh").textContent = handle ? `Refresh (${handle.name})` : "Pick save & remember it";
  $("pickremember").classList.toggle("hidden", !!handle);
}

function showError(msg) {
  $("error").textContent = msg;
  $("error").classList.remove("hidden");
  if (save) $("loaded").prepend($("error"));
}

// ------------------------------------------------------------------ wiring
$("choose").onclick = (e) => { e.preventDefault(); $("file").click(); };
$("file").onchange = async (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) await loadFile(f); };
$("reload").onclick = () => $("file2").click();
$("refresh").onclick = () => refreshFromHandle();
$("pickremember").onclick = (e) => { e.preventDefault(); pickAndRemember(); };
$("clear").onclick = async () => {
  Object.assign(state, { saveB64: null, saveName: null, savedAt: null, currentId: null, pairId: null,
    watchIds: [], snapshot: null, lastDiff: null });
  persist();
  save = null; goals = null;
  $("error").classList.add("hidden");
  $("empty").append($("error"));
  $("loaded").classList.add("hidden");
  $("empty").classList.remove("hidden");
  try { await idb.del("handle"); } catch { /* ignore */ }
  updateRefreshButton();
};
$("file2").onchange = async (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) await loadFile(f); };

async function handleDrop(e) {
  e.preventDefault();
  const item = e.dataTransfer.items && e.dataTransfer.items[0];
  const file = e.dataTransfer.files[0];
  if (!file) return;
  // In Chrome, a dropped file can be remembered too, so Refresh works afterwards.
  if (item && item.getAsFileSystemHandle) {
    try {
      const h = await item.getAsFileSystemHandle();
      if (h && h.kind === "file") await idb.set("handle", h);
    } catch { /* not allowed for this folder; plain load still works */ }
  }
  await loadFile(file);
  updateRefreshButton();
}
const drop = $("drop");
["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove("over")));
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", handleDrop);

$("variety").oninput = (e) => { state.variety = +e.target.value; persist(); };
$("hard").onchange = (e) => { state.hardMarks = e.target.checked; changed(); };
$("daily").onchange = (e) => { state.includeDaily = e.target.checked; changed(); };
$("online").onchange = (e) => { state.includeOnline = e.target.checked; changed(); };
$("grind").onchange = (e) => { state.allowGrind = e.target.checked; state.watchIds = []; changed(); };

updateRefreshButton();
if (state.saveB64) {
  try {
    save = parseSave(bufFromB64(state.saveB64));
    if (!state.snapshot) state.snapshot = snapshotOf(save);
    show();
  } catch { state.saveB64 = null; persist(); }
}
