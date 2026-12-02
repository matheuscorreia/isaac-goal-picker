// UI for the goal picker. Uses parseSave/buildGoals/pickGoal from engine.js (inlined before this).
const KB = JSON.parse(document.getElementById("kb").textContent);
const $ = (id) => document.getElementById(id);
const STORE = "isaac-goal-picker:v1";

const store = {
  load() { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } },
  save(s) { try { localStorage.setItem(STORE, JSON.stringify(s)); } catch { /* storage unavailable */ } },
};

const state = Object.assign(
  { order: DEFAULT_ORDER.slice(), variety: 0.6, hardMarks: true, includeDaily: true, includeOnline: false,
    allowGrind: false, saveB64: null, saveName: null, savedAt: null, currentId: null, watchIds: [] },
  store.load(),
);
// keep order valid if tiers change between versions
state.order = state.order.filter((t) => t in TIERS);
for (const t of DEFAULT_ORDER) if (!state.order.includes(t)) state.order.push(t);

let save = null;
let goals = null;
const achById = new Map(KB.achievements.map((a) => [a.id, a]));

const persist = () => store.save(state);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const wiki = (page) => "https://bindingofisaacrebirth.wiki.gg/wiki/" + encodeURIComponent(String(page).replace(/ /g, "_"));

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

// ------------------------------------------------------------------ loading
async function loadFile(file) {
  $("error").classList.add("hidden");
  try {
    const buf = await file.arrayBuffer();
    save = parseSave(buf);
    state.saveB64 = b64FromBuf(buf);
    state.saveName = file.name;
    state.savedAt = new Date().toISOString();
    state.currentId = null;
    persist();
    show();
  } catch (e) {
    $("error").textContent = e instanceof SaveError ? e.message : "Couldn't read that file: " + e.message;
    $("error").classList.remove("hidden");
    $("empty").classList.remove("hidden");
    $("loaded").classList.add("hidden");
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
  recompute();
  let g = state.currentId && goals.get(state.currentId);
  if (!g || !g.feasible || !isMainEligible(g, state.allowGrind)) g = roll();
  renderGoal(g, false);
  renderWatch();
  renderStats();
  renderSettings();
  renderPool();
  $("loadedinfo").textContent = state.saveName
    ? `${state.saveName} · loaded ${new Date(state.savedAt).toLocaleString()}` : "";
}

function roll(exclude = null) {
  const g = pickGoal(goals, { variety: state.variety, exclude, allowGrind: state.allowGrind });
  state.currentId = g ? g.id : null;
  state.watchIds = pickWatch(goals, { allowGrind: state.allowGrind }).map((w) => w.id);
  persist();
  return g;
}

function currentWatch() {
  const list = (state.watchIds || []).map((id) => goals.get(id))
    .filter((w) => w && w.feasible && !isMainEligible(w, state.allowGrind));
  if (list.length) return list;
  state.watchIds = pickWatch(goals, { allowGrind: state.allowGrind }).map((w) => w.id);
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
      ${needed ? `<div class="wneed">Needed for ${esc(needed.title)}</div>` : ""}</li>`;
  }).join("");
}

// ------------------------------------------------------------------ rendering
function renderGoal(g, animate = true) {
  const card = $("card");
  if (!g) {
    card.innerHTML = `<p class="goal-title">Nothing left to pick.</p><p class="goal-detail">Either you're done, or everything open is filtered out in the settings.</p>`;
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
  card.innerHTML = `
    <span class="chip ${promoted ? "promoted" : ""}">${esc(tierLabel)}</span>
    <div class="goal-title">${esc(g.title)}</div>
    ${g.detail ? `<p class="goal-detail">${esc(g.detail)}</p>` : ""}
    ${why}
    ${unlockBlock}
    <div class="card-actions">
      <button class="primary" id="reroll">Reroll</button>
      <span class="spacer"></span>
      <a class="small" href="${wiki(g.wiki)}" target="_blank" rel="noopener">Wiki ↗</a>
    </div>`;
  $("reroll").onclick = () => { renderGoal(roll(g.id)); renderWatch(); };
  if (animate) { card.classList.remove("flip"); void card.offsetWidth; card.classList.add("flip"); }
}

function renderStats() {
  const all = [...goals.values()];
  const feasible = all.filter((g) => g.feasible);
  const main = feasible.filter((g) => isMainEligible(g, state.allowGrind)).length;
  $("stats").innerHTML = `<span><b>${save.unlocked.size}</b> / 641 achievements</span>`
    + `<span><b>${main}</b> goals doable now</span>`
    + `<span><b>${feasible.length - main}</b> luck/grind side goals</span>`
    + `<span><b>${all.length - feasible.length}</b> locked behind something</span>`;
}

function tierCounts() {
  const counts = state.order.map(() => 0);
  for (const g of goals.values()) if (g.feasible && isMainEligible(g, state.allowGrind)) counts[g.effRank]++;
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
}

function renderPool() {
  const groups = state.order.map(() => []);
  for (const g of goals.values()) if (g.feasible && isMainEligible(g, state.allowGrind)) groups[g.effRank].push(g);
  $("pool").innerHTML = groups.map((list, i) => list.length ? `
    <h4>${esc(TIERS[state.order[i]])} (${list.length})</h4>
    <ul>${list.map((g) => `<li class="pick" data-id="${esc(g.id)}">${esc(g.title)}${g.effRank < g.ownRank ? " ↑" : ""}</li>`).join("")}</ul>` : "").join("")
    + `<p class="hint">↑ = pulled up because something higher needs it. Tap one to make it your goal.</p>`;
  $("pool").querySelectorAll("li.pick").forEach((li) => (li.onclick = () => {
    state.currentId = li.dataset.id; persist();
    renderGoal(goals.get(li.dataset.id));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }));
}

function changed(reorder = false) {
  persist();
  recompute();
  let g = state.currentId && goals.get(state.currentId);
  if (!g || !g.feasible || reorder || !isMainEligible(g, state.allowGrind)) g = roll();
  if (reorder || !(state.watchIds || []).length) state.watchIds = [];
  renderGoal(g);
  renderWatch();
  renderStats();
  renderSettings();
  renderPool();
}

// ------------------------------------------------------------------ wiring
$("choose").onclick = (e) => { e.preventDefault(); $("file").click(); };
$("file").onchange = (e) => e.target.files[0] && loadFile(e.target.files[0]);
$("reload").onclick = () => $("file2").click();
$("clear").onclick = () => {
  state.saveB64 = null; state.saveName = null; state.savedAt = null; state.currentId = null;
  persist();
  save = null; goals = null;
  $("file").value = ""; $("file2").value = "";
  $("error").classList.add("hidden");
  $("loaded").classList.add("hidden");
  $("empty").classList.remove("hidden");
};
$("file2").onchange = (e) => e.target.files[0] && loadFile(e.target.files[0]);
const drop = $("drop");
["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", (e) => e.dataTransfer.files[0] && loadFile(e.dataTransfer.files[0]));
// drag a newer save anywhere once loaded
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => { e.preventDefault(); if (e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]); });

$("variety").oninput = (e) => { state.variety = +e.target.value; persist(); };
$("hard").onchange = (e) => { state.hardMarks = e.target.checked; changed(); };
$("daily").onchange = (e) => { state.includeDaily = e.target.checked; changed(); };
$("online").onchange = (e) => { state.includeOnline = e.target.checked; changed(); };
$("grind").onchange = (e) => { state.allowGrind = e.target.checked; state.watchIds = []; changed(); };

if (state.saveB64) {
  try { save = parseSave(bufFromB64(state.saveB64)); show(); } catch { state.saveB64 = null; persist(); }
}
