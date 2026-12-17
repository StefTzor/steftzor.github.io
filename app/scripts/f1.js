import { api, profile } from "./shell.js";
import { remember } from "./rows.js";

/**
 * The next Formula 1 weekend, in the reader's own timezone.
 *
 * The API sends ISO instants and nothing else. Every time on this card is formatted here, by the
 * browser, because the browser is the only thing that knows where the reader is - and the whole
 * appeal of the card is that the times are the ones you would actually set an alarm for.
 *
 * Loads once. The calendar moves a few times a year, so polling it would be absurd; the
 * countdown ticks locally off a timestamp already in hand.
 */

const el = (id) => document.getElementById(id);

/** Which table on /f1/ shows a session's result. Sessions without one link to the round. */
const ANCHOR = { Qualifying: "qualifying", Sprint: "sprint", Race: "race" };

/** "Sat 14:00" for this week, "26 Sep, 13:00" beyond it - the reader's locale decides the words. */
function when(iso, raceWeek) {
  const d = new Date(iso);
  return d.toLocaleString(undefined, raceWeek
    ? { weekday: "short", hour: "2-digit", minute: "2-digit" }
    : { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** How long until then, in the largest unit that is still honest. */
function until(iso, now = Date.now()) {
  const ms = Date.parse(iso) - now;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `${mins} min`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

function render(data) {
  const race = data.next;
  if (!race) return;

  el("f1Name").textContent = race.name;
  el("f1Where").textContent = [race.locality, race.country].filter(Boolean).join(", ");
  el("f1Sprint").classList.toggle("hidden", !race.sprint);

  const soon = data.nextSession;
  const away = soon && until(soon.at);
  el("f1Countdown").textContent = soon
    ? (away ? `${soon.label} in ${away}` : `${soon.label} is under way`)
    : "The race is under way.";

  // Within a week, weekday names read faster than dates; beyond it they are ambiguous.
  const raceWeek = Date.parse(race.sessions[race.sessions.length - 1].at) - Date.now() < 7 * 864e5;

  const list = el("f1Sessions");
  list.textContent = "";
  list.removeAttribute("aria-busy");
  race.sessions.forEach((s) => {
    const li = document.createElement("li");
    li.className = "flex items-baseline justify-between gap-4 py-2 first:pt-0 last:pb-0";

    // A session that has started links to its round on /f1/: to its own table where it has one
    // (qualifying, sprint, race), and to the round otherwise, since practice has no result.
    const started = Date.parse(s.at) < Date.now();
    const label = document.createElement(started ? "a" : "span");
    if (started) {
      label.href = `/f1/?round=${encodeURIComponent(race.round)}#${ANCHOR[s.key] || "results"}`;
    }
    const isNext = soon && s.at === soon.at;
    // The next session is the one the card exists to answer, so it is the one that stands out.
    label.className = isNext
      ? "text-sm font-semibold text-brand-accent"
      : started ? "text-sm text-brand-text underline decoration-brand-border underline-offset-2 hover:decoration-brand-accent"
        : "text-sm text-brand-text";
    label.textContent = s.label;

    const time = document.createElement("time");
    time.dateTime = s.at;
    time.className = "shrink-0 text-sm tabular-nums " +
      (Date.parse(s.at) < Date.now() ? "text-brand-muted line-through" : "text-brand-muted");
    time.textContent = when(s.at, raceWeek);

    li.append(label, time);
    list.appendChild(li);
  });

  el("f1").dataset.card = "ready";
  remember("f1Sessions", race.sessions.length);
}

/**
 * No race left in the season. The card stays and says so, at the height it was holding: removing
 * it moved every card below after first paint (0.247 on a phone, smoke 2026-12-17), the same
 * reason the departures card keeps an empty board. remember() makes the next visit reserve no
 * session rows, so the card shrinks to its two lines without a shift.
 */
function seasonOver() {
  const list = el("f1Sessions");
  list.style.minHeight = `${list.offsetHeight}px`;
  list.textContent = "";
  list.removeAttribute("aria-busy");
  el("f1Where").textContent = "";
  el("f1Name").textContent = "Season over";
  el("f1Countdown").textContent = "The next race weekend shows here once the calendar is out.";
  el("f1").dataset.card = "ready";
  remember("f1Sessions", 0);
}

profile.then(async () => {
  if (!el("f1")) return;
  try {
    const data = await api("/f1/next");
    if (data.next) render(data);
    else seasonOver();
  } catch (err) {
    console.error("f1:", err.status, err.code);
    el("f1").dataset.card = "absent";
  }
});
