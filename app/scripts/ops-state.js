/**
 * The ops page's judgements, kept apart from the drawing so they can be tested without a browser:
 * how machines nest under their host, what an entity filter lights, and which ways in are weak.
 * No imports and no DOM. The machine list itself comes from the API; nothing here names one.
 */

const COVERED = { passphrase: 1, "2fa": 1, tailnet: 1 };
const BUSY = 80; // matches the health page's first limit

/** Groups in the API's order, each with its top-level machines and their guests. None is dropped. */
export function layout(data) {
  const machines = (data && data.machines) || [];
  const ids = new Set(machines.map((m) => m.id));
  const known = new Set(((data && data.groups) || []).map((g) => g.id));
  const groups = [...((data && data.groups) || []), { id: "other", name: "Other" }];
  return groups
    .map((g) => ({
      ...g,
      machines: machines
        .filter((m) => !(m.parent && ids.has(m.parent)))
        .filter((m) => (known.has(m.group) ? m.group === g.id : g.id === "other"))
        .map((m) => ({ ...m, children: machines.filter((c) => c.parent === m.id) })),
    }))
    .filter((g) => g.machines.length);
}

/** True when the machine, or one of its guests, serves the entity. No entity lights everything. */
export function touches(machine, entity) {
  if (!entity) return true;
  const own = (machine.services || []).some((s) => s.entity === entity);
  return own || (machine.children || []).some((c) => touches(c, entity));
}

/** "ok" for a way in that is covered, "warn" for none, unknown, or a word this page does not know. */
export function protectionTone(p) {
  return COVERED[p] ? "ok" : "warn";
}

export function weakAccess(machine) {
  return (machine.access || []).filter((a) => protectionTone(a.protection) === "warn").length;
}

/** ok | warn | bad | paused | unknown: down anywhere is red, busy or pending is amber, parked is paused. */
export function healthOf(machine) {
  const live = machine.live || {};
  const services = (machine.services || []).map((s) => s.status);
  if (live.status === "down" || services.includes("down")) return "bad";
  if (live.status === "paused") return "paused";
  if (live.status !== "up") return "unknown";
  const busy = [live.cpu, live.mem, live.disk].some((v) => typeof v === "number" && v > BUSY);
  if (busy || services.includes("pending") || services.includes("unknown")) return "warn";
  return "ok";
}

/** The link itself, if it is an absolute http(s) URL; null for anything else (javascript:, data:, relative). */
export function safeUrl(u) {
  if (typeof u !== "string" || !/^https?:\/\//i.test(u)) return null;
  try { new URL(u); return u; } catch { return null; }
}

/**
 * Every link on the page, in the order the cards are drawn: each machine's console, then its
 * services, then its guests'. A console two machines share is listed once. `lit` is false for a
 * link that does not serve the chosen entity: the row dims it rather than hiding it, so nothing
 * jumps about when the filter changes.
 */
export function quickLinks(data, entity) {
  const out = [];
  const seen = new Set();
  const add = (name, url, status, lit) => {
    const safe = safeUrl(url);
    if (!safe || seen.has(safe)) return;
    seen.add(safe);
    out.push({ name, url: safe, status, lit });
  };
  const walk = (m) => {
    if (m.console) add(m.console.name, m.console.url, null, touches(m, entity));
    (m.services || []).forEach((s) => add(s.name, s.url, s.status || null, !entity || s.entity === entity));
    (m.children || []).forEach(walk);
  };
  layout(data).forEach((g) => g.machines.forEach(walk));
  return out;
}
