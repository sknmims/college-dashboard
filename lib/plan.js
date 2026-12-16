// Timetable and attendance maths. No DOM, so tools/check.mjs can test it.
import { findCourse, norm, two } from "./parse.js";
export const ymd = d => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const day = s => new Date(s + "T00:00");
export const addDays = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return ymd(d); };
export const mins = t => +t.slice(0, 2) * 60 + +t.slice(3), clock = m => `${two(Math.floor(m / 60))}:${two(m % 60)}`;
export const eventsOn = (b, date) => b.calendar.filter(e => e.from <= date && date <= e.to);
export const noClass = (b, date) => date < b.term.start || date > b.term.classesEnd || eventsOn(b, date).some(e => e.noClass);

// A person's fixed week: division grid plus their elective.
export function week(b, p) {
  const g = b.grids[p?.div], out = (g?.cells || []).map(([d, start, end, course, faculty]) => ({ day: d, start, end, course, faculty, room: g.room }));
  const e = p?.el && b.electives.find(x => x.course === p.el[0] && x.group === p.el[1]);
  if (e) out.push({ ...e });
  return out.sort((a, c) => a.day - c.day || mins(a.start) - mins(c.start));
}

// Every class of the trimester, in order, each with its session number.
// marks: {"date|start|course": "P" | "A" | "X"}  X = not held. extras: [{date,start,end,course,room}]
export function term(b, p, { marks = {}, extras = [], sap = null } = {}) {
  const w = week(b, p), list = [];
  for (let d = b.term.start; d <= b.term.classesEnd; d = addDays(d, 1)) {
    if (noClass(b, d)) continue;
    const n = day(d).getDay();
    for (const c of w) if (c.day === n) list.push({ ...c, date: d });
  }
  for (const x of extras) list.push({ ...x, extra: true });
  if (sap) for (const r of sap.rows) {
    const c = findCourse(b.courses, r.course); if (!c) continue;
    let hit = list.find(x => x.date === r.date && x.course === c.id && (!x.sap || x.start === r.start));
    if (!hit) { const like = w.find(x => x.course === c.id); list.push(hit = { course: c.id, date: r.date, start: r.start, end: r.start, room: "", faculty: like?.faculty || "", extra: true }); }
    hit.sap = r.status;
  }
  list.sort((a, c) => a.date.localeCompare(c.date) || mins(a.start) - mins(c.start));
  const n = {};
  for (const x of list) {
    x.key = `${x.date}|${x.start}|${x.course}`; x.mark = marks[x.key] || "";
    x.status = x.sap && x.sap !== "NU" ? x.sap : x.mark;
    x.conflict = !!(x.mark && x.sap && x.sap !== "NU" && (x.mark === "P") !== (x.sap === "P"));
    if (x.status !== "X") x.n = n[x.course] = (n[x.course] || 0) + 1;
  }
  return list;
}

// Classes added or called off by mail. Only fills gaps: your own marks and added classes always win.
export function fromFeed(b, p, items, own = []) {
  const extras = [], marks = {}, w = week(b, p), later = t => clock(Math.min(mins(t) + 80, 1439));
  for (const i of items) {
    const c = i.date && findCourse(b.courses, i.course); if (!c) continue;
    if (i.type === "cancelled") for (const x of w) { if (x.day === day(i.date).getDay() && x.course === c.id && (!i.start || i.start === x.start)) marks[`${i.date}|${x.start}|${c.id}`] = "X"; }
    if (i.type === "class" && i.start && !own.some(x => x.date === i.date && x.course === c.id) && !(w.some(x => x.day === day(i.date).getDay() && x.course === c.id && x.start === i.start) && !noClass(b, i.date)))
      extras.push({ course: c.id, date: i.date, start: i.start, end: i.end || later(i.start), room: i.room, faculty: w.find(x => x.course === c.id)?.faculty || "", mail: i.key });
  }
  return { extras, marks };
}

// E (exempt) and NU (not updated) are left out of the percentage. L (late admission) too.
export function attendance(rows, { planned = 0, min = 80 } = {}) {
  const held = rows.filter(r => r.status === "P" || r.status === "A").length, present = rows.filter(r => r.status === "P").length, absent = held - present;
  const total = Math.max(planned, held), canMiss = Math.floor(total * (100 - min) / 100 + 1e-9) - absent;
  // Classes to attend in a row to climb back to the minimum, counting only what's been held.
  const need = held && present / held * 100 < min ? Math.ceil((min * held - 100 * present) / (100 - min) - 1e-9) : 0;
  return { held, present, pending: rows.filter(r => r.status === "NU").length, exempt: rows.filter(r => r.status === "E" || r.status === "L").length, pct: held ? present / held * 100 : null, canMiss, need, left: Math.max(0, total - held) };
}

// Slots when none of these people has a class. Returns {slots, days:[{day, cells:[[names busy]]}]}
export function freeSlots(b, people) {
  const slots = [...new Set(Object.values(b.grids).flatMap(g => g.cells.map(c => c[1] + "|" + c[2])).concat(b.electives.map(e => e.start + "|" + e.end), ["14:00|15:20", "15:40|17:00"]))].sort().map(s => s.split("|"));
  const weeks = people.map(p => [p, week(b, p)]);
  return { slots, days: [1, 2, 3, 4, 5, 6].map(d => ({ day: d, cells: slots.map(([s, e]) => weeks.filter(([, w]) => w.some(c => c.day === d && mins(c.start) < mins(e) && mins(c.end) > mins(s))).map(([p]) => p)) })) };
}

// Every weekly class across all divisions and elective groups, and the ones running at a weekday and time.
export const allClasses = b => [...Object.entries(b.grids).flatMap(([div, g]) => g.cells.map(([day, start, end, course, faculty]) => ({ who: "Div " + div, day, start, end, course, faculty, room: g.room }))), ...b.electives.map(e => ({ ...e, who: "Group " + e.group }))].sort((a, c) => a.day - c.day || mins(a.start) - mins(c.start) || a.room.localeCompare(c.room));
export const campus = (b, d, t) => allClasses(b).filter(c => c.day === d && mins(c.start) <= t && t < mins(c.end)).sort((a, c) => a.room.localeCompare(c.room));

// Marks still needed. got: {component: marks out of its weight}
export function target(evaluation, got, goal) {
  const total = evaluation.reduce((a, [, w]) => a + w, 0), done = evaluation.filter(([n]) => got[n] !== undefined && got[n] !== "");
  const have = done.reduce((a, [n]) => a + +got[n], 0), left = total - done.reduce((a, [, w]) => a + w, 0), need = goal / 100 * total - have;
  return { total, have, left, need, pct: left ? need / left * 100 : null };
}

// Session a file belongs to, from its name: "11-12 Phuket…", "9-1 CAPITAL…", "Session 1- Preread…"
export function fileSessions(name) {
  const m = /session[\s_]*(\d{1,2})(?:\s*[-&]\s*(\d{1,2}))?/i.exec(name) || /^(\d{1,2})(?:-(\d{1,2}))?(?=[\s_-])/.exec(name);
  if (!m) return [];
  const a = +m[1], z = +m[2] > a ? +m[2] : a;
  return a && z - a < 4 ? Array.from({ length: z - a + 1 }, (_, i) => a + i) : [];
}
export function fileCourse(courses, path) {
  const seg = path.split("/"), stem = seg.at(-1).replace(/\.\w+$/, "").replace(/_/g, " "); if (seg[1] && /^general$/i.test(seg[0])) return null; // files for no subject
  return findCourse(courses, seg[0]) || findCourse(courses, stem) || null;
}

/* ---------- which reading is this file? ---------- */
// One line of an outline can hold several readings: "Case: Amkit. BM ch. 31 (pp. 890-894)".
export function readings(c) {
  const key = [c?.bookAs, c?.book?.split(/[ ,]/)[0], "Textbook"].filter(Boolean).map(x => x.replace(/\W/g, "")).join("|"), isBook = new RegExp(`^(pre-reading: )?(${key})\\b`, "i");
  return (c?.sessions || []).flatMap(([n, , text]) => (text || "").split(/(?<!\b(?:[Cc]h|[Pp]p|al|vs|[Nn]o|[Dd]r|[Mm]r|[Ll]td|ed))\.\s+(?=[A-Z0-9])/).map(t => t.trim().replace(/(?<!\b(?:inc|ltd))\.$/i, "")).filter(Boolean).map(t => ({ n, t, book: !!c.book && isBook.test(t) })));
}
const DULL = new Set("a an and as at by for from in into is it its of on or the to with case caselet cases article reading readings essential additional preread pre read session lec lecture pdf eng xls final clean updated copy new problems problem exercises chapter company management course outline compendium group project".split(" "));
const keys = s => [...new Set(norm(s).split(" ").filter(w => w.length > 2 && !/^\d+$/.test(w) && !DULL.has(w)))], alike = (a, b) => a === b || Math.min(a.length, b.length) > 4 && (a.startsWith(b) || b.startsWith(a));
// By number if the name has one ("Session 4", "13-14"), and by the words it shares with a reading. "pins" are the ones you set yourself, and they win.
export function fileReads(c, path, pins = {}) {
  const name = path.split("/").at(-1), pin = pins[pinKey(path)], all = readings(c), sure = fileSessions(name);
  if (pin) return pin.n === "book" ? { book: true, sessions: [], reads: [] } : { sessions: pin.n ? [...new Set([pin.n, ...all.filter(r => r.t === pin.t).map(r => r.n)])] : sure, reads: pin.n ? all.filter(r => r.t === pin.t) : [] };
  const mine = keys(name.replace(/\.\w+$/, "").replace(/([a-z])([A-Z])/g, "$1 $2")), has = w => mine.some(x => alike(x, w));
  if (c?.book && !sure.length && has(norm(c.bookAs === "BM" ? "Brealey" : c.book.replace(/^U\. Dinesh /, "")).split(" ")[0])) return { book: true, sessions: [], reads: [] };
  const own = new Set(keys(c?.name || "")), rate = r => { const ks = keys(r.t).filter(w => !own.has(w)), hit = ks.filter(has); return hit.join("").length < 4 ? 0 : Math.max(hit.length / ks.length, mine.every(x => own.has(x) || ks.some(k => alike(k, x))) ? .6 : 0); };
  const near = all.filter(r => !r.book && (!sure.length || sure.includes(r.n))).map(r => [rate(r), r]), top = Math.max(0, ...near.map(x => x[0])), reads = top >= (sure.length ? .01 : .5) ? near.filter(x => x[0] === top).map(x => x[1]) : [];
  return { sessions: sure.length ? sure : [...new Set(reads.map(r => r.n))], reads };
}
export const pinKey = p => norm([...new Set([p.split("/")[0], p.split("/").at(-1)])].join(" ")); // "Session 1.ppt" can be in every subject's folder

export function ics(list, courses, person) {
  const esc = s => String(s).replace(/[\\;,]/g, "\\$&").replace(/\n/g, "\\n"), utc = (d, t) => new Date(`${d}T${t}`).toISOString().replace(/[-:]|\.\d+/g, "");
  const ev = list.filter(x => x.status !== "X" && x.end !== x.start).map(x => { const c = courses.find(k => k.id === x.course), s = c.sessions.find(k => k[0] === x.n); return ["BEGIN:VEVENT", `UID:${x.key.replace(/\W/g, "-")}-${person.roll}@college-dashboard`, `DTSTAMP:${utc(x.date, x.start)}`, `DTSTART:${utc(x.date, x.start)}`, `DTEND:${utc(x.date, x.end)}`, `SUMMARY:${esc(c.name)}`, `LOCATION:${esc(x.room ? "Room " + x.room : "")}`, `DESCRIPTION:${esc([x.faculty, s && `Session ${x.n}: ${s[1]}`, s?.[2]].filter(Boolean).join("\n"))}`, "END:VEVENT"].join("\r\n"); });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//College Dashboard//EN", ...ev, "END:VCALENDAR"].join("\r\n");
}
