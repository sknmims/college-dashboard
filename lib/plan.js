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
    const c = findCourse(b.courses, r.course); if (!c || r.date < b.term.start) continue;
    const free = list.filter(x => x.date === r.date && x.course === c.id && !x.sap); // same time first, then one that day whose time SAP doesn't list
    let hit = free.find(x => x.start === r.start) || free.find(x => !sap.rows.some(q => q.date === x.date && q.start === x.start && findCourse(b.courses, q.course) === c));
    if (!hit) { const like = w.find(x => x.course === c.id); list.push(hit = { course: c.id, date: r.date, start: r.start, end: r.start, room: "", faculty: like?.faculty || "", extra: true, sapOnly: true }); }
    hit.sap = r.status;
  }
  list.sort((a, c) => a.date.localeCompare(c.date) || mins(a.start) - mins(c.start));
  const n = {};
  for (const x of list) {
    x.key = `${x.date}|${x.start}|${x.course}`; x.mark = marks[x.key] || "";
    x.status = x.sap && x.sap !== "NU" ? x.sap : x.mark;
    x.conflict = "PA".includes(x.sap || "-") && "PAX".includes(x.mark || "-") && x.mark !== x.sap;
    if (x.status !== "X") x.n = n[x.course] = (n[x.course] || 0) + 1;
  }
  return follow(list, marks);
}
// The outline session each class teaches (k), for your own tracking only: deadlines, tests and the calendar keep to the outline's count (n).
// The outline session each class teaches (k). Classes keep to the outline's order, unless you said what one covered:
// marks["<class key>|cov"] = "4" (got through session 4) or "4~" (still on it); an added class can carry its own (x.ses), and the pencil's mark wins.
// Later classes carry on from there. plan = what it would teach if you hadn't said; cont = it carries on an unfinished one; moved = an earlier class changed it.
export function follow(list, marks = {}) {
  const at = {};
  for (const x of list) {
    if (x.status === "X") continue;
    const p = at[x.course] ||= { k: 1, cont: false }, rec = /^(\d+)(~?)$/.exec(marks[x.key + "|cov"] || x.ses || "");
    x.plan = p.k; x.k = rec ? +rec[1] : p.k; x.cont = p.cont && x.k === p.k; x.said = !!rec; x.moved = !rec && x.k !== x.n;
    p.cont = !!rec?.[2]; p.k = p.cont ? x.k : x.k + 1;
  }
  return list;
}
// Deadlines you moved by hand: moved[id] = {from, date, start}. A mail one is kept only while mail still says "from", so a newer date from mail takes over;
// an outline one ("due:") always sticks, since its date shifts with every added or called-off class.
export function moveDue(list, moved = {}) {
  for (const x of list) { const m = x.edit && !x.edit.startsWith("task:") && moved[x.edit]; if (m && (x.edit.startsWith("due:") || m.from === (x.date || "")) && /^\d{4}-\d\d-\d\d$/.test(m.date)) { x.was = x.date || ""; x.date = m.date; if (m.start) { x.start = m.start; delete x.end; } } }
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
// Readings you corrected for a session are kept with your pins, under readsKey, and replace the outline's.
export const readsKey = (c, n) => `reads ${norm(c?.name || "")}|${n}`;
export const splitReads = text => (text || "").split(/(?<!\b(?:[Cc]h|[Pp]p|al|vs|[Nn]o|[Dd]r|[Mm]r|[Ll]td|ed))\.\s+(?=[A-Z0-9])/).map(t => t.trim().replace(/(?<!\b(?:inc|ltd))\.$/i, "")).filter(Boolean);
// The course outline itself: its own folder, or a name like "POMS Course Outline" or "CF_CO_2026".
export const isOutline = path => /^Course Outlines\//i.test(path) || /course[\s_-]*outline/i.test(path.split("/").at(-1)) || /(^|[^A-Za-z])CO([^A-Za-z]|$)/.test(path.split("/").at(-1));
export function readings(c, pins = {}) {
  const key = [c?.bookAs, c?.book?.split(/[ ,]/)[0], "Textbook"].filter(Boolean).map(x => x.replace(/\W/g, "")).join("|"), isBook = new RegExp(`^(pre-reading: )?(${key})\\b`, "i");
  return (c?.sessions || []).flatMap(([n, , text]) => { const mine = pins[readsKey(c, n)]?.r; return (Array.isArray(mine) ? mine.map(x => String(x).trim()).filter(Boolean) : splitReads(text)).map(t => ({ n, t, book: !!c.book && isBook.test(t) })); });
}
const DULL = new Set("a an and as at by for from in into is it its of on or the to with case caselet cases article reading readings essential additional preread pre read session lec lecture pdf eng xls final clean updated copy new problems problem exercises chapter company management course outline compendium group project".split(" "));
const keys = s => [...new Set(norm(s).split(" ").filter(w => w.length > 2 && !/^\d+$/.test(w) && !DULL.has(w)))], alike = (a, b) => a === b || Math.min(a.length, b.length) > 4 && (a.startsWith(b) || b.startsWith(a));
// By number if the name has one ("Session 4", "13-14"), and by the words it shares with a reading. "pins" are the ones you set yourself, and they win.
export function fileReads(c, path, pins = {}, pin = pins[pinKey(path)]) {
  const name = path.split("/").at(-1), all = readings(c, pins), sure = fileSessions(name);
  if (pin?.n === "co" || !pin && isOutline(path)) return { outline: true, sessions: [], reads: [] };
  if (pin) return pin.n === "book" ? { book: true, sessions: [], reads: [] } : { sessions: pin.n ? [...new Set([pin.n, ...all.filter(r => r.t === pin.t).map(r => r.n)])] : sure, reads: pin.n ? all.filter(r => r.t === pin.t) : [] };
  const mine = keys(name.replace(/\.\w+$/, "").replace(/([a-z])([A-Z])/g, "$1 $2")), has = w => mine.some(x => alike(x, w));
  if (c?.book && !sure.length && has(norm(c.bookAs === "BM" ? "Brealey" : c.book.replace(/^U\. Dinesh /, "")).split(" ")[0])) return { book: true, sessions: [], reads: [] };
  const own = new Set(keys(c?.name || "")), rate = r => { const ks = keys(r.t).filter(w => !own.has(w)), hit = ks.filter(has); return hit.join("").length < 4 ? 0 : Math.max(hit.length / ks.length, mine.every(x => own.has(x) || ks.some(k => alike(k, x))) ? .6 : 0); };
  const near = all.filter(r => !r.book && (!sure.length || sure.includes(r.n))).map(r => [rate(r), r]), top = Math.max(0, ...near.map(x => x[0])), reads = top >= (sure.length ? .01 : .5) ? near.filter(x => x[0] === top).map(x => x[1]) : [];
  return { sessions: sure.length ? sure : [...new Set(reads.map(r => r.n))], reads };
}
// Your marks against SAP. Sets x.check: ok (SAP agrees), diff (it doesn't), ask (SAP says absent, you haven't marked it), sap (only SAP has it), skip (SAP left it out but has later ones), wait (not in SAP yet).
export function verify(list, held) {
  const last = {}, on = x => x.sap && x.sap !== "NU", out = { ok: [], diff: [], ask: [], sap: [], skip: [], wait: [], extra: [] };
  for (const x of list) if (on(x) && x.date > (last[x.course] || "")) last[x.course] = x.date;
  for (const x of list) {
    x.check = on(x) ? x.conflict ? "diff" : x.mark === x.sap ? "ok" : !x.mark && x.sap === "A" ? "ask" : "sap" : x.mark === "X" || !held(x) ? "" : !x.sap && x.date < last[x.course] ? "skip" : "wait";
    if (x.check) out[x.check].push(x); if (on(x) && x.extra) out.extra.push(x);
  }
  // A left-out class with an extra one nearby has usually been moved there
  const gap = (a, b) => Math.abs(day(a.date) - day(b.date)), spare = out.extra.filter(x => x.sapOnly);
  for (const s of out.skip) { const to = spare.filter(x => x.course === s.course).sort((a, b) => gap(a, s) - gap(b, s))[0]; if (to) { s.moved = to; spare.splice(spare.indexOf(to), 1); } }
  return { ...out, last };
}
// A link from your mail, or one you pasted, finds its reading the same way. Several files of one mail share the mail's address, so there the name counts too.
export const linkKey = f => "link " + f.link + (/^https:\/\/outlook\./i.test(f.link) ? "|" + f.name : "");
export const linkReads = (c, f, pin, pins = {}) => fileReads(c, f.name.replace(/\//g, " "), pins, pin || null);
// The bell on the home page. "todo" waits for you, "news" only tells you. A key changes when the thing itself changes, so a moved date asks again after you cleared the old one.
export function updates({ today, now, since, cleared = [], docs = [], seen = {}, items = [], mails = [], dated = [], list = [], low = [], ups = [], links = [], feedAt = "", mail = "", locked = false }) {
  const todo = [], news = [], gone = new Set(cleared), ago = n => addDays(today, -n), on = at => at ? ymd(new Date(at)) : "", far = addDays(today, 7), over = (d, t) => d < today || d === today && !!t && mins(t) < now;
  const tail = l => (l || "").replace(/&exvsurl.*/, "").slice(-60);
  for (const x of dated) if (["quiz", "exam", "deadline"].includes(x.kind) ? !x.date || x.date <= far && !over(x.date, x.end || x.start) : !x.date) todo.push({ key: `d|${x.key && !x.key.startsWith("task:") ? x.key : x.title}|${x.date}|${x.start || ""}`, kind: "due", title: x.title, date: x.date, start: x.start, sub: x.sub, note: x.check || (x.date ? "" : "No date yet. Check the mail."), seat: x.seat, link: x.link });
  // A mail whose dates are already listed above, or on the timetable, isn't repeated as a mail.
  const known = new Set(items.map(i => tail(i.link)).filter(Boolean));
  for (const m of mails) {
    const listed = m.link && known.has(tail(m.link)), act = m.act && !listed && !(m.due && over(m.due, m.time)), x = { title: m.title, from: m.from, course: m.course, link: m.link, at: m.at };
    if (act) todo.push({ ...x, key: `m|${m.id}|${m.due}`, kind: "mail", date: m.due, start: m.time, note: m.due ? "" : m.why });
    else if (!listed && !m.loose && on(m.at) >= ago(7)) news.push({ ...x, key: `m|${m.id}`, kind: "mail" });
    if (m.loose && on(m.at) >= ago(14)) todo.push({ ...x, key: `s|${m.id}`, kind: "sort", n: m.loose });
  }
  const open = list.filter(x => !x.status && x.date >= ago(7) && over(x.date, x.end)), clash = list.filter(x => x.conflict);
  if (open.length) todo.push({ key: `a|${open.at(-1).key}`, kind: "unmarked", n: open.length, date: "", day: open.at(-1).date });
  if (clash.length) todo.push({ key: `c|${clash.map(x => x.key).join()}`, kind: "clash", n: clash.length });
  for (const u of ups) if (u.st === "failed") todo.push({ key: `u|${u.id}`, kind: "upload", title: u.path.split("/").at(-1), note: u.why });
  if (locked) todo.push({ key: `l|${today}`, kind: "locked" });
  if (mail && feedAt && on(feedAt) < ago(3)) todo.push({ key: `o|${feedAt}`, kind: "stale", link: mail, at: feedAt });
  if (since) for (const d of docs) { const at = seen[d.p] || d.t; if (at > Date.parse(since) && on(at) >= ago(14)) news.push({ key: `f|${d.p}|${at}`, kind: "file", p: d.p, id: d.course, at: new Date(at).toISOString() }); }
  // Links in mail the flow sent to the store: new since you set up, from the last two weeks
  if (since) for (const l of links) if (Date.parse(l.seen) > Date.parse(since) && on(l.seen) >= ago(14)) news.push({ key: `k|${l.url}`, kind: "link", title: l.name, course: l.course, link: l.url, at: l.seen });
  // One mail can bring a whole schedule, so its dates share one line.
  const by = new Map(); for (const i of items) if (i.at && on(i.at) >= ago(7) && !(i.date && over(i.date, i.end || i.start))) { const k = i.at + "|" + (tail(i.link) || i.key); by.set(k, [...by.get(k) || [], i]); }
  for (const [k, xs] of by) news.push({ key: "i|" + k, kind: "items", items: xs, at: xs[0].at, link: xs[0].link });
  for (const s of low) news.push({ key: `w|${s.id}|${s.canMiss}`, kind: "low", ...s });
  const keep = a => a.filter(x => !gone.has(x.key));
  return { todo: keep(todo).sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999") || (a.start || "").localeCompare(b.start || "")), news: keep(news).sort((a, b) => (b.at || "9999").localeCompare(a.at || "9999")) };
}
// A reading typed in a form joins its session's list, as if added with the pencil. null if it's already there.
export function addRead(c, pins, k, t) { const r = readings(c, pins).filter(x => x.n === k).map(x => x.t); return r.includes(t) ? null : { c: c.id, r: [...r, t] }; }
export const pinKey = p => norm([...new Set([p.split("/")[0], p.split("/").at(-1)])].join(" ")); // "Session 1.ppt" can be in every subject's folder

export function ics(list, courses, person) {
  const esc = s => String(s).replace(/[\\;,]/g, "\\$&").replace(/\n/g, "\\n"), utc = (d, t) => new Date(`${d}T${t}`).toISOString().replace(/[-:]|\.\d+/g, "");
  const ev = list.filter(x => x.status !== "X" && x.end !== x.start).map(x => { const c = courses.find(k => k.id === x.course), s = c.sessions.find(k => k[0] === x.n); return ["BEGIN:VEVENT", `UID:${x.key.replace(/\W/g, "-")}-${person.roll}@college-dashboard`, `DTSTAMP:${utc(x.date, x.start)}`, `DTSTART:${utc(x.date, x.start)}`, `DTEND:${utc(x.date, x.end)}`, `SUMMARY:${esc(c.name)}`, `LOCATION:${esc(x.room ? "Room " + x.room : "")}`, `DESCRIPTION:${esc([x.faculty, s && `Session ${x.n}: ${s[1]}`, s?.[2]].filter(Boolean).join("\n"))}`, "END:VEVENT"].join("\r\n"); });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//College Dashboard//EN", ...ev, "END:VCALENDAR"].join("\r\n");
}
