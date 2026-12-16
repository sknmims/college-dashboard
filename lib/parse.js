// Reads college files into plain data. Runs in the browser and in Node (tools/build-pack.mjs).
import { cleanSync } from "./sync.js";
const load = f => import(new URL("../vendor/" + f, import.meta.url)).catch(() => { throw Error("The file reader isn't on this device yet. Go online, reopen this page and add the file again."); });
const clean = s => String(s ?? "").replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();
export const norm = s => clean(s).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
export const pl = (n, w, ws = w + "s") => `${n} ${n === 1 ? w : ws}`;
export const two = n => String(n).padStart(2, "0");
const month = s => two("janfebmaraprmayjunjulaugsepoctnovdec".indexOf(s.slice(0, 3).toLowerCase()) / 3 + 1);
const blank = s => { const t = clean(s); return /^[-�]*$/.test(t) || /^hr \/ unassigned$/i.test(t) ? "" : t; };
const titleCase = s => clean(s).replace(/[\s.-]+$/, "").toLowerCase().replace(/(^|[\s.'-])([a-z])/g, (m, a, b) => a + b.toUpperCase());

/* ---------- courses ---------- */
// SAP cuts long course names short, so a prefix match either way counts.
export function findCourse(courses, text) {
  const t = norm(text); if (!t) return null;
  const names = c => [c.name, ...(c.aliases || [])].map(norm);
  return courses.find(c => names(c).includes(t))
    || courses.find(c => names(c).some(n => n.length > 4 && t.length > 4 && (t.startsWith(n) || n.startsWith(t)))) || null;
}
// Outlines can arrive after the timetable, which made up its own course ids by then. Moves everything to the outline's ids; returns old id -> new id.
export function useCourses(b, courses) {
  const old = b.courses; b.courses = [...courses];
  const id = k => { const o = old.find(c => c.id === k); if (!o) return k; const c = findCourse(b.courses, o.name); if (c) return c.id; b.courses.push(o); return k; };
  for (const g of Object.values(b.grids)) for (const c of g.cells) c[3] = id(c[3]);
  for (const e of b.electives) e.course = id(e.course);
  for (const p of b.people) if (p.el) p.el = [id(p.el[0]), p.el[1]];
  return id;
}
const slug = s => norm(s).split(" ").map(w => w[0]).join("").slice(0, 6) + "-" + norm(s).length;
function courseId(courses, name) {
  let c = findCourse(courses, name);
  if (!c) { c = { id: slug(name), name: clean(name), short: clean(name).split(" ").slice(0, 2).join(" "), kind: "core", aliases: [], evaluation: [], sessions: [] }; courses.push(c); }
  return c.id;
}

/* ---------- spreadsheets ---------- */
async function sheets(bytes) {
  const X = await load("xlsx.mjs");
  const wb = X.read(bytes, { type: "array" });
  return wb.SheetNames.map(name => ({ name, rows: X.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: "" }) }));
}

const COLS = { sap: /^(sap|student)\s*(id|no|number)/i, roll: /^roll/i, name: /^(student\s*)?name$/i, div: /^div/i, sg: /^study\s*group/i, cee: /^cee/i, email: /e-?mail/i, prog: /^program/i };
function table(rows) {
  const h = rows.findIndex(r => r.some(c => COLS.sap.test(clean(c)) || COLS.roll.test(clean(c)) || COLS.email.test(clean(c))) && r.filter(c => clean(c)).length > 1);
  if (h < 0) return null;
  const head = rows[h].map(clean), key = head.map(c => Object.keys(COLS).find(k => COLS[k].test(c)) || null);
  return rows.slice(h + 1).filter(r => r.some(c => clean(c))).map(r => {
    const o = { extra: {} };
    r.forEach((v, i) => { v = blank(v); if (!v || !head[i]) return; key[i] ? o[key[i]] = v : o.extra[head[i]] = v; });
    return o;
  });
}

// A person is their name plus division. SAP IDs and emails get mistyped in source sheets, so they never decide on their own who someone is.
export const uid = p => `${norm(p.name)}|${p.div || ""}`;
const top = list => { const n = {}; let best = ""; for (const x of list) if (x && (n[x] = (n[x] || 0) + 1) > (n[best] || 0)) best = x; return best; };
const letters = s => norm(s).replace(/[^a-z]/g, ""), tail = s => /(\d{2,})@/.exec(s || "")?.[1] || "";
const divOf = r => (r.div || /^(.*[A-Z])-?\d+$/i.exec(clean(r.roll))?.[1] || "").toUpperCase();
const akin = (a, b) => { const x = norm(a).split(" "); return norm(b).split(" ").some(w => w.length > 2 && x.includes(w)); };

// Any sheet with a SAP ID, roll number or email column adds to the batch list.
export function mergePeople(people, books, notes = []) {
  const rows = books.flatMap(b => table(b.rows) || []).map(r => ({ ...r, name: titleCase(clean(r.name).replace(/^(mr|ms|mrs|dr)\.?\s+/i, "")), roll: (r.roll || "").toUpperCase(), email: (r.email || "").toLowerCase(), div: divOf(r) }));
  const out = people.map(p => ({ ...p })), was = new Set(out), seen = new Set(); let added = 0;
  const owner = new Map(rows.filter(r => r.email && r.name).map(r => [r.email, r.name]));
  for (const r of rows) if (r.email && akin(r.email.replace(/[._\d]+/g, " "), r.name)) owner.set(r.email, r.name);
  const dom = top([...out, ...rows].map(x => x.email?.split("@")[1]));
  // How well an email fits a person: college address, spelt like the name, ending in the SAP ID's digits.
  const fit = (e, p) => (e.endsWith("@" + dom) ? 4 : 0) + (tail(e) && p.sap.endsWith(tail(e)) ? tail(e).length : 0) + (letters(e.split("@")[0]) === letters(p.name) ? 1 : 0);
  const idx = { id: new Map(), name: new Map(), roll: new Map(), sap: new Map(), email: new Map() };
  const index = p => { idx.id.set(uid(p), p); const n = norm(p.name); idx.name.set(n, idx.name.has(n) && idx.name.get(n) !== p ? null : p); for (const k of ["roll", "sap", "email"]) if (p[k]) idx[k].set(p[k], p); };
  out.forEach(index);
  const put = p => { out.push(p); added++; return p; };
  for (const r of rows) {
    // An email that belongs to someone else means the sheet glued two people into one row.
    const other = r.name && owner.get(r.email), glued = other && !akin(other, r.name);
    const by = k => { const p = idx[k].get(r[k]); return p && (!r.name || akin(p.name, r.name)) ? p : null; };
    let p = r.name && idx.id.get(uid(r)) || by("roll") || by("email") || by("sap");
    if (!p && r.name) { const q = idx.name.get(norm(r.name)); if (q && !(q.div && r.div && q.div !== r.div)) p = q; }
    if (!p && !r.name) continue;
    if (glued && p) continue;
    p ||= put({ sap: "", roll: "", name: r.name, div: "", sg: "", cee: "", email: "", prog: "" }); seen.add(p);
    const h = r.sap && idx.sap.get(r.sap), taken = h && h !== p;
    if (!p.sap && r.sap && !taken) p.sap = r.sap;
    else if (taken) p.bad = h;
    for (const k of ["roll", "div", "sg", "cee", "prog"]) if (!p[k] && r[k]) p[k] = clean(r[k]);
    if (r.email && !glued && r.email !== p.email) {
      if (p.email && fit(r.email, p) !== fit(p.email, p)) { const keep = fit(r.email, p) > fit(p.email, p) ? r.email : p.email; if (keep !== p.email) notes.push(`${p.name}: email corrected to ${keep}.`); p.email = keep; }
      p.email ||= r.email;
    }
    if (Object.keys(r.extra).length) p.extra = { ...p.extra, ...r.extra };
    index(p);
  }
  // Emails end in the SAP ID's last digits when most of the batch's do, which is enough to work out a missing ID.
  const both = out.filter(p => p.sap && tail(p.email)), sure = both.length > 1 && both.filter(p => p.sap.endsWith(tail(p.email))).length / both.length > .9, saps = new Set(out.map(p => p.sap));
  for (const p of out) {
    const t = tail(p.email), pre = t.length > 2 && !p.sap && sure && top(out.filter(q => q.prog === p.prog && q.sap).map(q => q.sap.slice(0, -t.length)));
    if (pre && !saps.has(pre + t)) { p.sap = pre + t; saps.add(p.sap); notes.push(`${p.name}: SAP ID worked out as ${p.sap}${p.bad ? `, because the sheet gave ${p.bad.name}'s` : ""}.`); }
    else if (p.bad) notes.push(`${p.name}: the sheet gave ${p.bad.name}'s SAP ID, so it is left out.`);
    else if (sure && p.sap && t && !p.sap.endsWith(t)) notes.push(`${p.name}: the email doesn't match SAP ID ${p.sap}. Check one of them.`);
    delete p.bad;
  }
  return { people: out, added, updated: [...seen].filter(p => was.has(p)).length };
}

/* ---------- timetable ---------- */
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
// "8.30am to 9.50am", "2pm to 3.20pm" -> ["08:30","09:50"]
export function times(s) {
  const m = [...clean(s).matchAll(/(\d{1,2})(?:[.:](\d{2}))?\s*(am|pm)?/gi)].filter(x => +x[1] <= 12); if (m.length < 2) return null;
  const f = (x, ap) => { let h = +x[1] % 12; if (/pm/i.test(x[3] || ap)) h += 12; return two(h) + ":" + (x[2] || "00"); };
  return [f(m[0], m[1][3]), f(m[1], "")];
}
const TITLE = /\s+((?:Dr|Prof|Pro|Mr|Ms|Mrs)\b\.?\s*.+)$/;
const prof = s => clean(s).replace(/^Pro\.\s*/, "Prof. ").replace(/^(Dr|Prof)\.?\s*/, "$1. ");
export function parseTimetable(books, courses) {
  const grids = {}, electives = [];
  let start = "", end = "";
  for (const { name, rows } of books) {
    const top = rows.slice(0, 8).map(r => r.map(clean).join(" ")).join(" ");
    const div = /Div\s*:\s*([A-Z])\b/i.exec(top)?.[1]?.toUpperCase() || /^DIV\s+([A-Z])$/i.exec(clean(name))?.[1]?.toUpperCase();
    const h = rows.findIndex(r => /^day$/i.test(clean(r[0])));
    if (div && h >= 0) {
      const slots = rows[h].map(times), cells = [];
      for (const r of rows.slice(h + 1)) {
        const d = DAYS.indexOf(clean(r[0]).toLowerCase()); if (d < 0) continue;
        r.forEach((v, i) => { v = clean(v); if (!i || !v || !slots[i]) return; const m = TITLE.exec(v); cells.push([d, ...slots[i], courseId(courses, m ? v.slice(0, m.index) : v), m ? prof(m[1]) : ""]); });
      }
      grids[div] = { room: /Room\s*No\s*:?\s*(\w+)/i.exec(top)?.[1] || "", cells };
      const e = /(\d{1,2})\w{0,2}\s+(\w+)\s+(\d{4})\s+to\s+(\d{1,2})\w{0,2}\s+(\w+)\s+(\d{4})/i.exec(top);
      if (e) { const iso = (d, m, y) => `${y}-${month(m)}-${two(d)}`; start = iso(e[1], e[2], e[3]); end = iso(e[4], e[5], e[6]); }
    }
    let heads = null;
    for (const r of rows) {
      const c = r.map(clean);
      if (/^course title$/i.test(c[1]) && c.slice(2).some(x => DAYS.includes(x.toLowerCase()))) { heads = c.map(x => DAYS.indexOf(x.toLowerCase())); continue; }
      if (heads && c[1]) c.forEach((v, i) => {
        const g = /\(Group\s+([A-Z])\)/i.exec(v), t = g && times(v.slice(g.index + g[0].length).replace(/\(.*$/, "")); if (!t) return;
        const id = courseId(courses, c[1]); courses.find(x => x.id === id).kind = "elective";
        electives.push({ course: id, group: g[1].toUpperCase(), day: heads[i], start: t[0], end: t[1], room: /Classroom\s*no\.?\s*(\w+)/i.exec(v)?.[1] || "", faculty: prof(v.slice(0, g.index)) });
      });
    }
  }
  return { grids, electives, start, end };
}

/* ---------- PDFs ---------- */
async function pdfRows(bytes) {
  const P = await load("pdf.mjs");
  if (typeof window !== "undefined") P.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdf.worker.mjs", import.meta.url).href;
  const doc = await P.getDocument({ data: bytes, verbosity: 0, isEvalSupported: false }).promise, rows = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const items = (await (await doc.getPage(n)).getTextContent()).items.filter(i => i.str.trim()).map(i => ({ x: i.transform[4], y: i.transform[5], s: i.str.trim() })).sort((a, b) => b.y - a.y || a.x - b.x);
    let row = null;
    for (const i of items) { if (!row || row.y - i.y > 4) rows.push(row = { y: i.y, c: [] }); row.c.push(i); }
  }
  return rows.map(r => r.c.sort((a, b) => a.x - b.x).map(i => i.s));
}

function parseElectives(rows) {
  const out = [];
  for (const r of rows) {
    const s = r.join(" "), m = /(\d{11})\s+([A-Z]\w{2,4})\s+Group\s+([A-Z])\s+(.+)$/i.exec(s);
    if (m) out.push({ sap: m[1], roll: m[2].toUpperCase(), group: m[3].toUpperCase(), course: clean(m[4]) });
  }
  return out;
}

export function parseAttendance(rows) {
  const text = rows.map(r => r.join(" ")).join("\n"), out = [];
  for (const r of rows) {
    const m = /^(\d+)\s+(.+?)\s+([A-Z][a-z]{2})\s+(\d{1,2}),\s+(\d{4})\s+(\d{1,2}):(\d{2}):\d{2}\s+(AM|PM)\s+.*\b(P|A|E|L|NU)$/.exec(r.join(" "));
    if (!m) continue;
    const h = +m[6] % 12 + (m[8] === "PM" ? 12 : 0);
    out.push({ n: +m[1], course: m[2].replace(/-\d+-T\d+-\w+$/, "").trim(), date: `${m[5]}-${month(m[3])}-${two(m[4])}`, start: `${two(h)}:${m[7]}`, status: m[9] });
  }
  const last = Math.max(0, ...out.map(r => r.n));
  return {
    sap: /Student Number\s+(\d+)/.exec(text)?.[1] || "", roll: /Roll No\.\s+(\w+)/.exec(text)?.[1] || "",
    session: /Academic Session\s+(.+)/.exec(text)?.[1]?.trim() || "", rows: out, missing: last - out.length
  };
}

/* ---------- what the Mail dashboard shares ---------- */
// mail-feed.json: {v:1, kind:"mail", at, items:[...], files:[...]}. It comes from other people's mail, so every field is checked.
const FEED_TYPES = ["quiz", "exam", "deadline", "class", "cancelled", "marks", "event"];
export function cleanFeed(j) {
  const str = (v, n) => typeof v === "string" || typeof v === "number" ? String(v).replace(/\s+/g, " ").trim().slice(0, n) : "";
  const iso = v => /^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(new Date(v + "T00:00")) ? v : "", hm = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : "", url = v => /^https:\/\/[^\s"'<>]+$/.test(v) ? v : "";
  const num = v => v !== "" && v != null && isFinite(v) ? +v : null, at = v => isNaN(Date.parse(v)) ? "" : new Date(v).toISOString();
  return {
    at: at(j.at), who: str(j.who, 20),
    items: (Array.isArray(j.items) ? j.items : []).filter(x => x && FEED_TYPES.includes(x.type) && str(x.key, 120)).map(x => ({
      key: str(x.key, 120), type: x.type, course: str(x.course, 80), title: str(x.title, 120) || "Untitled", date: iso(x.date), start: hm(x.start), end: hm(x.end), room: str(x.room, 30),
      max: num(x.max), score: num(x.score), syllabus: str(x.syllabus, 300), note: str(x.note, 300), from: str(x.from, 80), link: url(x.link), at: at(x.at), check: str(x.check, 160)
    })),
    mails: (Array.isArray(j.mails) ? j.mails : []).filter(x => x && str(x.id, 400)).slice(0, 60).map(x => ({ id: str(x.id, 400), title: str(x.title, 120) || "(no subject)", why: str(x.why, 200), course: str(x.course, 80), due: iso(x.due), time: hm(x.time), act: x.act === true, loose: Math.max(0, Math.floor(num(x.loose) || 0)), from: str(x.from, 80), link: url(x.link), at: at(x.at) })),
    files: (Array.isArray(j.files) ? j.files : []).filter(x => x && str(x.name, 200)).map(x => ({ name: str(x.name, 200), course: str(x.course, 80), link: url(x.link), at: at(x.at), from: str(x.from, 80) }))
  };
}

/* ---------- which file is this? ---------- */
export async function readFile(name, bytes) {
  if (/\.json$/i.test(name)) { const j = JSON.parse(new TextDecoder().decode(bytes)); if (j?.kind === "mail") return { type: "mail", data: cleanFeed(j) }; if (j?.kind === "sync") return { type: "sync", data: cleanSync(j) }; if (!["batch", "pack", "courses"].includes(j?.kind)) throw Error("This JSON file isn't a data pack."); return { type: j.kind, data: j }; }
  if (/\.(xlsx?|csv)$/i.test(name)) {
    const b = await sheets(bytes), text = b.slice(0, 3).flatMap(s => s.rows.slice(0, 8)).flat().map(clean).join(" ");
    if (b.some(s => s.rows.some(r => /^day$/i.test(clean(r[0])) && r.some(times) && s.rows.some(q => /Div\s*:\s*[A-Z]/i.test(q.join(" ")))))) return { type: "timetable", data: b };
    if (b.some(s => table(s.rows))) return { type: "people", data: b };
    throw Error(/time slots|faculty/i.test(text) ? "This sheet has no division-wise grid. Use the official Broad Timetable file." : "No SAP ID, roll number or email column found.");
  }
  if (/\.pdf$/i.test(name)) {
    const rows = await pdfRows(bytes), head = rows.slice(0, 14).map(r => r.join(" ")).join(" ");
    if (/Attendance Report/i.test(head)) return { type: "attendance", data: parseAttendance(rows) };
    if (/Elective offered/i.test(head)) return { type: "electives", data: parseElectives(rows) };
    if (/COURSE TEACHING PLAN/i.test(head)) throw Error("Course outlines need Claude to read them. Use “Set up with Claude” on this page.");
    throw Error("Not a file this dashboard can read. It takes the SAP attendance report and the elective group list as PDFs.");
  }
  throw Error("Use an Excel, PDF or data pack file.");
}

function applyElectives(people, list, courses) {
  const by = new Map(people.map(p => [p.sap, p])); let n = 0;
  for (const e of list) { const p = by.get(e.sap); if (p) { p.el = [courseId(courses, e.course), e.group]; n++; } }
  return n;
}

/* ---------- adding a file to the batch: the app and tools/build-pack.mjs both use this ---------- */
export const ORDER = ["pack", "batch", "courses", "people", "timetable", "electives", "attendance", "mail"];
export const emptyBatch = () => ({ v: 1, kind: "batch", term: null, calendar: [], courses: [], grids: {}, electives: [], people: [] });
export const newTerm = (start, end) => ({ name: "This trimester", start, classesEnd: end, end, minAttendance: 80 });
// Returns {said} or {bad} to show the person, and for outlines {id}, which turns old course ids into new ones.
export function addTo(b, { type, data: d }, notes) {
  if (type === "courses") { const id = d.courses && useCourses(b, d.courses); b.term = d.term || b.term; b.calendar = d.calendar || b.calendar; return { id, said: pl(b.courses.length, "course outline") }; }
  if (type === "people") { const m = mergePeople(b.people, d, notes); b.people = m.people; return { said: m.added ? pl(m.added, "person", "people") : `updates for ${pl(m.updated, "person", "people")}` }; }
  if (type === "timetable") { const t = parseTimetable(d, b.courses); Object.assign(b.grids, t.grids); if (t.electives.length) b.electives = t.electives; if (t.start && (!b.term || b.term.name === newTerm().name)) b.term = newTerm(t.start, t.end); return { said: `timetables for ${pl(Object.keys(t.grids).length, "division")}` }; }
  if (type === "electives") { const n = applyElectives(b.people, d, b.courses); return n ? { said: `electives for ${n} people${n < d.length ? `, ${d.length - n} more aren't in the batch list` : ""}` } : { bad: "add the batch list first, then this file" }; }
  return {};
}
