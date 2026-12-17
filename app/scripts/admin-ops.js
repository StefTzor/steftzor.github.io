import { api, profile } from "./shell.js";
import { el, say } from "./admin-status.js";
import { layout, touches, protectionTone, weakAccess, healthOf, safeUrl, quickLinks } from "./ops-state.js";

/**
 * Admin -> Ops: every machine, what it is for, how it is doing, and what it takes to get in.
 *
 * Everything comes from /admin/ops on the private API, which holds the inventory: this public file
 * names no machine. Entities (what a service is for) colour the service chips; picking one dims
 * everything that does not serve it. A card opens a sheet with the services, the last hour, the
 * ways in with the KeePass entry for each, and the backups.
 * createElement throughout: every label is text from elsewhere.
 */

const REFRESH_MS = 60 * 1000;
const SVG = "http://www.w3.org/2000/svg";

// Spelled out in full so Tailwind keeps them. Entities are coloured by their position in the
// API's list, so this file never needs to know what they are called.
const ENT = ["ops-ent--0", "ops-ent--1", "ops-ent--2", "ops-ent--3", "ops-ent--4", "ops-ent--5"];
const PILL = { ok: "status-pill--up", warn: "status-pill--warn", bad: "status-pill--down", unknown: "status-pill--unknown", paused: "status-pill--unknown" };
const EDGE = { ok: "hc-edge--ok", warn: "hc-edge--warn", bad: "hc-edge--bad", unknown: "hc-edge--unknown", paused: "hc-edge--unknown" };
const DOT = { ok: "hc-bg-ok", warn: "hc-bg-warn", bad: "hc-bg-bad", unknown: "hc-bg-unknown", paused: "hc-bg-unknown" };
const WORD = { ok: "Up", warn: "Check", bad: "Down", unknown: "No data", paused: "Paused" };
const SERVICE = { up: "ok", down: "bad", pending: "warn", maintenance: "warn", unknown: "unknown" };
const VIA = { ssh: "SSH", web: "Web", pct: "Shell", secret: "Secret", api: "API", device: "Device" };
const GUARD = { passphrase: "Passphrase", "2fa": "2FA", tailnet: "Tailnet only", none: "None", unknown: "Unknown" };
const KIND = { host: "Host", vm: "VM", lxc: "LXC", saas: "Hosted", device: "Device" };

const state = { data: null, entity: null, openId: null };

// --- small builders -------------------------------------------------------------------------

function node(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  return n;
}

function svgNode(tag, attrs) {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const pill = (tone, word) => node("span", `status-pill ${PILL[tone] || PILL.unknown}`, word);
/** A link that opens in a new tab and says so to a screen reader. `href` must come from safeUrl. */
function outLink(href, className, ...children) {
  const a = node("a", className);
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  children.forEach((c) => a.appendChild(c));
  // Drawn, not typed: fonts that only carry the emoji form of U+2197 show it as a coloured box.
  const arrow = svgNode("svg", { viewBox: "0 0 12 12", class: "ops-arrow", "aria-hidden": "true" });
  arrow.appendChild(svgNode("path", { d: "M3.5 8.5 8.5 3.5M4.5 3.5h4v4" }));
  a.append(arrow, node("span", "sr-only", " (opens in a new tab)"));
  return a;
}

const entClass = (id) => {
  const i = ((state.data && state.data.entities) || []).findIndex((e) => e.id === id);
  return ENT[i] || "ops-ent--x";
};

function ago(iso) {
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (!Number.isFinite(s)) return "";
  return s < 60 ? `updated ${s}s ago` : `updated ${Math.round(s / 60)} min ago`;
}

function uptime(sec) {
  if (!isNum(sec) || sec <= 0) return null;
  const h = Math.floor(sec / 3600);
  return h >= 48 ? `${Math.floor(h / 24)} d` : `${h} h`;
}

/** A labelled bar, 0-100. Nothing is drawn for a missing number. */
function meter(label, value) {
  if (!isNum(value)) return null;
  const tone = value > 90 ? "bad" : value > 80 ? "warn" : "ok";
  const row = node("div", "ops-meter");
  const track = node("span", "ops-meter__track");
  const fill = node("span", `ops-meter__fill ${DOT[tone]}`);
  fill.style.width = `${Math.max(2, Math.min(100, value))}%`;
  track.appendChild(fill);
  row.append(node("span", "ops-meter__label", label), track, node("span", "ops-meter__value", `${Math.round(value)}%`));
  return row;
}

function meters(live) {
  const box = node("div", "ops-meters");
  [meter("CPU", live.cpu), meter("RAM", live.mem), meter("Disk", live.disk)].forEach((m) => m && box.appendChild(m));
  return box.childNodes.length ? box : null;
}

/** A service: its entity's colour as the chip, its monitor's state as the dot (hollow: unwatched). */
function serviceChip(s) {
  const dim = state.entity && s.entity !== state.entity;
  const cls = `ops-chip ${entClass(s.entity)}${dim ? " ops-dim" : ""}`;
  const tone = s.status ? SERVICE[s.status] || "unknown" : null;
  const dot = node("span", tone ? `hc-dot ${DOT[tone]}` : "ops-dot--none");
  dot.setAttribute("aria-hidden", "true");
  const parts = [dot, node("span", "", s.name)];
  if (tone && tone !== "ok") parts.push(node("span", "sr-only", `, ${WORD[tone].toLowerCase()}`));
  const href = safeUrl(s.url);
  if (!href) {
    const chip = node("span", cls);
    parts.forEach((p) => chip.appendChild(p));
    return chip;
  }
  // A chip with a link opens the service; the card behind it must not open its sheet as well.
  const a = outLink(href, `${cls} ops-chip--link`, ...parts);
  a.addEventListener("click", (e) => e.stopPropagation());
  return a;
}

/** One line for a guest inside its host's card. */
function guestRow(g) {
  const tone = healthOf(g);
  const b = node("button", `ops-guest${touches(g, state.entity) ? "" : " ops-dim"}`);
  b.type = "button";
  b.addEventListener("click", (e) => { e.stopPropagation(); openSheet(g.id); });
  const dot = node("span", `hc-dot ${DOT[tone]}`);
  dot.setAttribute("aria-hidden", "true");
  const name = node("span", "ops-guest__name", g.name);
  const kind = node("span", "ops-guest__kind", `${KIND[g.kind] || ""}`);
  const cpu = node("span", "ops-guest__num", isNum(g.live && g.live.cpu) ? `${Math.round(g.live.cpu)}%` : "");
  const mem = node("span", "ops-guest__num", isNum(g.live && g.live.mem) ? `${Math.round(g.live.mem)}%` : "");
  cpu.title = "CPU";
  mem.title = "RAM";
  b.append(dot, name, kind, cpu, mem, node("span", "sr-only", `, ${WORD[tone].toLowerCase()}`));
  return b;
}

function card(m) {
  const tone = healthOf(m);
  const wide = m.children && m.children.length ? " ops-card--host" : "";
  const c = node("article", `card ops-card${wide} ${EDGE[tone]}${touches(m, state.entity) ? "" : " ops-dim"}`);
  // The name is the button, for keyboards and screen readers; a click anywhere else on the card
  // opens it too, for the mouse. Guests are their own buttons, so the card itself cannot be one.
  c.addEventListener("click", () => openSheet(m.id));

  const head = node("div", "hc-card__head");
  const title = node("div");
  const h = node("h3", "font-semibold text-brand-text");
  const open = node("button", "ops-card__open", m.name);
  open.type = "button";
  open.addEventListener("click", (e) => { e.stopPropagation(); openSheet(m.id); });
  h.appendChild(open);
  title.append(h, node("p", "text-sm text-brand-muted", m.role));
  head.append(title, pill(tone, WORD[tone]));
  c.appendChild(head);

  const bars = meters(m.live || {});
  if (bars) c.appendChild(bars);

  if (m.services.length) {
    const chips = node("div", "ops-chips");
    m.services.forEach((s) => chips.appendChild(serviceChip(s)));
    c.appendChild(chips);
  }

  if (m.children && m.children.length) {
    const list = node("div", "ops-guests");
    const legend = node("div", "ops-guest ops-guest--legend");
    legend.setAttribute("aria-hidden", "true");
    legend.append(node("span"), node("span", "ops-guest__name", "Guest"), node("span", "ops-guest__kind"), node("span", "ops-guest__num", "CPU"), node("span", "ops-guest__num", "RAM"));
    list.appendChild(legend);
    m.children.forEach((g) => list.appendChild(guestRow(g)));
    c.appendChild(list);
  }

  const foot = node("div", "hc-foot");
  const weak = weakAccess(m);
  const ways = (m.access || []).length;
  if (ways) foot.appendChild(node("span", weak ? "ops-weak" : "", weak ? `${weak} of ${ways} logins weak` : `${ways} login${ways === 1 ? "" : "s"}`));
  const up = uptime(m.live && m.live.uptimeSec);
  if (up) foot.appendChild(node("span", "", `up ${up}`));
  if (foot.childNodes.length) c.appendChild(foot);
  return c;
}

// --- the page -------------------------------------------------------------------------------

function renderSummary() {
  const box = el("summary");
  box.textContent = "";
  const d = state.data;
  if (!d) { box.appendChild(node("span", "hc-chip", "Unavailable")); return; }
  const tones = d.machines.map(healthOf);
  const count = (t) => tones.filter((x) => x === t).length;
  const chip = (tone, text) => {
    const c = node("span", "hc-chip");
    const dot = node("span", `hc-dot ${DOT[tone]}`);
    dot.setAttribute("aria-hidden", "true");
    c.append(dot, node("span", "tabular-nums", text));
    box.appendChild(c);
  };
  if (count("bad")) chip("bad", `${count("bad")} down`);
  if (count("warn")) chip("warn", `${count("warn")} to check`);
  chip("ok", `${count("ok")} up`);
  if (count("unknown")) chip("unknown", `${count("unknown")} no data`);
  if (count("paused")) chip("paused", `${count("paused")} paused`);
  const weak = d.machines.reduce((n, m) => n + weakAccess(m), 0);
  if (weak) chip("warn", `${weak} weak logins`);
  const off = Object.entries(d.sources || {}).filter(([, v]) => v !== "ok").map(([k]) => k);
  if (off.length) chip("unknown", `no ${off.join(", ")}`);
}

function renderFilter() {
  const box = el("entities");
  box.textContent = "";
  const button = (id, label) => {
    const b = node("button", `ops-filter__btn${id ? " " + entClass(id) : ""}`);
    b.type = "button";
    b.setAttribute("aria-pressed", String(state.entity === id));
    if (id) { const s = node("span", "ops-swatch"); s.setAttribute("aria-hidden", "true"); b.appendChild(s); }
    b.appendChild(node("span", "", label));
    b.addEventListener("click", () => { state.entity = state.entity === id ? null : id; render(); });
    box.appendChild(b);
  };
  button(null, "All");
  (state.data.entities || []).forEach((e) => button(e.id, e.name));
}

function renderLinks() {
  const box = el("links");
  box.textContent = "";
  const links = quickLinks(state.data, state.entity);
  if (!links.length) return;
  box.appendChild(node("h2", "ops-group__title", "Quick open"));
  const row = node("div", "ops-links__row");
  for (const l of links) {
    // A dot only where a monitor says something; a console or unwatched link has none.
    const tone = l.status ? SERVICE[l.status] || "unknown" : null;
    const parts = [node("span", "", l.name)];
    if (tone) {
      const dot = node("span", `hc-dot ${DOT[tone]}`);
      dot.setAttribute("aria-hidden", "true");
      parts.unshift(dot);
    }
    row.appendChild(outLink(l.url, `ops-link${l.lit ? "" : " ops-dim"}`, ...parts));
  }
  box.appendChild(row);
}

function renderGroups() {
  const host = el("groups");
  host.textContent = "";
  for (const g of layout(state.data)) {
    const sec = node("section", "ops-group");
    const h = node("h2", "ops-group__title", g.name);
    sec.appendChild(h);
    const grid = node("div", "ops-grid");
    g.machines.forEach((m) => grid.appendChild(card(m)));
    sec.appendChild(grid);
    host.appendChild(sec);
  }
}

function render() {
  if (!state.data) return;
  renderSummary();
  renderFilter();
  renderLinks();
  renderGroups();
  el("opsAge").textContent = ago(state.data.fetchedAt);
  if (state.openId && el("sheet").open) fillSheet(state.openId);
}

// --- the sheet ------------------------------------------------------------------------------

function spark(history) {
  const pts = (history || []).filter((p) => isNum(p.cpu));
  if (pts.length < 2) return null;
  const max = Math.max(10, ...pts.map((p) => p.cpu));
  const svg = svgNode("svg", { viewBox: "0 0 100 24", preserveAspectRatio: "none", class: "ops-spark", "aria-hidden": "true" });
  const d = pts.map((p, i) => `${(i / (pts.length - 1)) * 100},${24 - (p.cpu / max) * 22}`).join(" ");
  svg.appendChild(svgNode("polyline", { points: d, class: "hc-spark__line" }));
  return svg;
}

function section(title, ...children) {
  const s = node("section", "ops-sheet__section");
  s.appendChild(node("h3", "hc-h4", title));
  children.filter(Boolean).forEach((c) => s.appendChild(c));
  return s;
}

function accessRow(a) {
  const tone = protectionTone(a.protection);
  const row = node("li", "ops-access");
  const top = node("div", "ops-access__top");
  top.append(node("span", "ops-via", VIA[a.via] || a.via), node("span", "ops-access__what", a.what), pill(tone, GUARD[a.protection] || "Unknown"));
  row.appendChild(top);
  if (a.keepass) {
    const path = node("div", "ops-keepass");
    const code = node("code", "", a.keepass);
    const copy = node("button", "ops-copy", "Copy");
    copy.type = "button";
    copy.setAttribute("aria-label", `Copy KeePass path for ${a.what}`);
    copy.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(a.keepass); copy.textContent = "Copied"; } catch { copy.textContent = "Select it"; }
      setTimeout(() => { copy.textContent = "Copy"; }, 1500);
    });
    path.append(code, copy);
    row.appendChild(path);
  } else {
    row.appendChild(node("p", "ops-keepass ops-keepass--none", "No KeePass entry"));
  }
  return row;
}

function fillSheet(id) {
  const m = state.data.machines.find((x) => x.id === id);
  if (!m) return;
  const tone = healthOf(m);
  el("sheetTitle").textContent = m.name;
  el("sheetRole").textContent = [KIND[m.kind], m.role].filter(Boolean).join(" · ");
  const body = el("sheetBody");
  body.textContent = "";

  const status = node("div", "ops-sheet__status");
  status.appendChild(pill(tone, WORD[tone]));
  const up = uptime(m.live && m.live.uptimeSec);
  if (up) status.appendChild(node("span", "text-sm text-brand-muted tabular-nums", `up ${up}`));
  const consoleUrl = m.console && safeUrl(m.console.url);
  if (consoleUrl) status.appendChild(outLink(consoleUrl, "ops-open", node("span", "", `Open ${m.console.name}`)));
  body.appendChild(status);
  const bars = meters(m.live || {});
  const line = spark(m.live && m.live.history);
  if (bars || line) body.appendChild(section("Last hour", bars, line));

  if (m.services.length) {
    const list = node("ul", "ops-list");
    m.services.forEach((s) => {
      const li = node("li", "ops-list__row");
      const t = s.status ? SERVICE[s.status] || "unknown" : null;
      li.append(serviceChip(s), t ? pill(t, WORD[t]) : node("span", "text-xs text-brand-muted", "not watched"));
      list.appendChild(li);
    });
    body.appendChild(section("Services", list));
  }

  if ((m.access || []).length) {
    const list = node("ul", "ops-list");
    m.access.forEach((a) => list.appendChild(accessRow(a)));
    body.appendChild(section("Access", list));
  }

  const backups = m.backups || [];
  const list = node("ul", "ops-list");
  backups.forEach((b) => {
    const li = node("li", "ops-list__row");
    li.append(node("span", "text-brand-text", b.what), node("span", "text-sm text-brand-muted", `${b.where} · ${b.every}`));
    list.appendChild(li);
  });
  if (!backups.length) list.appendChild(node("li", "text-sm text-brand-muted", "None"));
  body.appendChild(section("Backups", list));
}

function openSheet(id) {
  state.openId = id;
  fillSheet(id);
  const d = el("sheet");
  d.classList.remove("is-closing");
  if (!d.open) d.showModal();
}

function closeSheet() {
  const d = el("sheet");
  if (!d.open) return;
  // Leave the way it came. Reduced motion skips the slide; the dialog just goes.
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { d.close(); return; }
  d.classList.add("is-closing");
  d.addEventListener("animationend", () => { d.classList.remove("is-closing"); d.close(); }, { once: true });
}

el("sheetClose").addEventListener("click", closeSheet);
el("sheet").addEventListener("cancel", (e) => { e.preventDefault(); closeSheet(); });
el("sheet").addEventListener("click", (e) => { if (e.target === e.currentTarget) closeSheet(); });

// --- loading --------------------------------------------------------------------------------

async function load() {
  try {
    state.data = await api("/admin/ops");
    say("");
    render();
  } catch (err) {
    console.error("ops:", err.status, err.code);
    if (!state.data) {
      el("groups").textContent = "";
      renderSummary();
    }
    say(state.data ? "Could not refresh; showing the last answer." : "Ops data could not be loaded.", "error");
  }
}

profile.then(() => {
  load();
  setInterval(() => { if (document.visibilityState === "visible") load(); }, REFRESH_MS);
  setInterval(() => { if (state.data) el("opsAge").textContent = ago(state.data.fetchedAt); }, 10 * 1000);
});
