// Timetable and attendance maths. No DOM, so tools/check.mjs can test it.
import { findCourse, two } from "./parse.js";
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
  const m = /session\s*(\d{1,2})(?:\s*[-&]\s*(\d{1,2}))?/i.exec(name) || /^(\d{1,2})(?:-(\d{1,2}))?(?=[\s_-])/.exec(name);
  if (!m) return [];
  const a = +m[1], z = +m[2] > a ? +m[2] : a;
  return a && z - a < 4 ? Array.from({ length: z - a + 1 }, (_, i) => a + i) : [];
}
export function fileCourse(courses, path) {
  const seg = path.split("/"), stem = seg.at(-1).replace(/\.\w+$/, "").replace(/_/g, " ");
  return findCourse(courses, seg[0]) || findCourse(courses, stem) || null;
}

export function ics(list, courses, person) {
  const esc = s => String(s).replace(/[\\;,]/g, "\\$&").replace(/\n/g, "\\n"), utc = (d, t) => new Date(`${d}T${t}`).toISOString().replace(/[-:]|\.\d+/g, "");
  const ev = list.filter(x => x.status !== "X" && x.end !== x.start).map(x => { const c = courses.find(k => k.id === x.course), s = c.sessions.find(k => k[0] === x.n); return ["BEGIN:VEVENT", `UID:${x.key.replace(/\W/g, "-")}-${person.roll}@college-dashboard`, `DTSTAMP:${utc(x.date, x.start)}`, `DTSTART:${utc(x.date, x.start)}`, `DTEND:${utc(x.date, x.end)}`, `SUMMARY:${esc(c.name)}`, `LOCATION:${esc(x.room ? "Room " + x.room : "")}`, `DESCRIPTION:${esc([x.faculty, s && `Session ${x.n}: ${s[1]}`, s?.[2]].filter(Boolean).join("\n"))}`, "END:VEVENT"].join("\r\n"); });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//College Dashboard//EN", ...ev, "END:VCALENDAR"].join("\r\n");
}
