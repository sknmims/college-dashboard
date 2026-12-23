// node tools/check.mjs [SAP attendance .pdf]
import assert from "assert"; import fs from "fs";
import { times, parseAttendance, parseTimetable, mergePeople, readFile, findCourse, cleanFeed } from "../lib/parse.js";
import { term, follow, moveDue, attendance, freeSlots, target, fileSessions, week, ics, fromFeed } from "../lib/plan.js";
import * as P from "../lib/plan.js";
import { labelOf } from "../lib/folders.js";

// Times as the college writes them
assert.deepEqual(times("8.30am to 9.50am"), ["08:30", "09:50"]);
assert.deepEqual(times("11.50am to 1.10pm"), ["11:50", "13:10"]);
assert.deepEqual(times("2pm to 3.20pm"), ["14:00", "15:20"]);
assert.equal(times("Lunch Break"), null);

// 80% rule: 20 sessions allow 4 misses, 10 allow 2
const R = s => s.split(" ").map(status => ({ status }));
assert.equal(attendance([], { planned: 20 }).canMiss, 4);
assert.equal(attendance(R("P P A"), { planned: 10 }).canMiss, 1);
assert.equal(attendance(R("P A A A"), { planned: 10 }).canMiss, -1);
assert.equal(attendance(R("P P P A NU NU E"), {}).pct, 75);          // NU and E don't count
assert.equal(attendance(R("P P P A"), {}).need, 1);                  // 4/5 = 80%
assert.equal(attendance(R("P P P P A"), {}).need, 0);

// File names to session numbers
assert.deepEqual(fileSessions("11-12  Phuket Beach Hotel.pdf"), [11, 12]);
assert.deepEqual(fileSessions("9-1 CAPITAL BUDGETING.pdf"), [9]);
assert.deepEqual(fileSessions("Session 1- Preread- Cotton.pdf"), [1]);
assert.deepEqual(fileSessions("Session_7 Made-up Case 7-12-26.pdf"), [7]);
assert.deepEqual(fileSessions("HRs new role.pdf"), []);
assert.deepEqual(fileSessions("2026 report.pdf"), []);

// SAP cuts names short
const courses = [{ id: "icla", name: "Industry and Competitive Landscape Analysis" }, { id: "cf", name: "Corporate Finance", aliases: ["CF"] }, { id: "cs", name: "Corporate Sustainability" }];
assert.equal(findCourse(courses, "Industry and Competitive").id, "icla");
assert.equal(findCourse(courses, "CF").id, "cf");
assert.equal(findCourse(courses, "Marketing"), null);

// Breaks, cancelled classes, SAP overriding own marks
const b = { term: { start: "2026-12-14", classesEnd: "2027-01-08" }, calendar: [{ from: "2026-12-25", to: "2027-01-01", noClass: true }], courses, electives: [{ course: "cs", group: "A", day: 1, start: "08:30", end: "09:50", room: "1", faculty: "" }], grids: { H: { room: "608", cells: [[2, "11:50", "13:10", "cf", "Dr. X"], [4, "11:50", "13:10", "cf", "Dr. X"]] }, A: { room: "502", cells: [[2, "08:30", "09:50", "cf", ""]] } } };
const me = { div: "H", el: ["cs", "A"], roll: "H001" };
assert.equal(week(b, me).length, 3);
let t = term(b, me).filter(x => x.course === "cf");
assert.deepEqual(t.map(x => x.date), ["2026-12-15", "2026-12-17", "2026-12-22", "2026-12-24", "2027-01-05", "2027-01-07"]);
assert.deepEqual(t.map(x => x.n), [1, 2, 3, 4, 5, 6]);
const key = t[0].key;
t = term(b, me, { marks: { [key]: "X" } }).filter(x => x.course === "cf"); assert.equal(t[1].n, 1);
t = term(b, me, { marks: { [key]: "P" }, sap: { rows: [{ course: "Corporate Finance", date: "2026-12-15", start: "11:50", status: "A" }, { course: "Corporate Finance", date: "2026-12-19", start: "10:10", status: "P" }] } }).filter(x => x.course === "cf");
assert.equal(t[0].status, "A"); assert.equal(t[0].conflict, true); assert.equal(t.length, 7); assert.equal(t[2].extra, true);
assert.match(ics(t, [{ id: "cf", name: "Corporate Finance", sessions: [] }], me), /BEGIN:VEVENT/);

// Mail feed: bad fields are dropped, extra and cancelled classes land on the plan, own marks win
const feed = cleanFeed({ at: "2026-12-15T10:00:00Z", items: [
  { key: "cf|x", type: "class", course: "CF", title: "Extra class", date: "2026-12-19", start: "11:50", end: "13:10" },
  { key: "cf|c", type: "cancelled", course: "Corporate Finance", title: "No class", date: "2026-12-17" },
  { key: "q", type: "quiz", course: "CF", title: "<b>Quiz</b>", date: "2027-13-45", start: "25:00", link: "javascript:alert(1)", max: "20" }, { key: "bad", type: "script" }, null] });
assert.equal(feed.items.length, 3); assert.equal(feed.items[2].date + feed.items[2].start + feed.items[2].link, ""); assert.equal(feed.items[2].max, 20);
const ff = fromFeed(b, me, feed.items); assert.deepEqual(ff.marks, { "2026-12-17|11:50|cf": "X" }); assert.equal(ff.extras.length, 1);
t = term(b, me, { marks: { ...ff.marks }, extras: ff.extras }).filter(x => x.course === "cf");
assert.deepEqual(t.slice(0, 3).map(x => [x.date, x.n]), [["2026-12-15", 1], ["2026-12-17", undefined], ["2026-12-19", 2]]);
assert.equal(fromFeed(b, me, feed.items, [{ date: "2026-12-19", course: "cf" }]).extras.length, 0);

const f = freeSlots(b, [me, { div: "A" }]), tue = f.days[1].cells;
assert.deepEqual(tue.map(c => c.length), f.slots.map(s => ["08:30", "11:50"].includes(s[0]) ? 1 : 0));

assert.equal(target([["Quiz", 20], ["Mid", 30], ["Final", 50]], { Quiz: 15, Mid: 20 }, 70).need, 35);

// Name and division decide who someone is; a wrong SAP ID or email gets corrected from the rest of the list
const notes = [], S = rows => ({ name: "s", rows: [["SAP ID", "Roll No", "Name", "Email", "Program"], ...rows] });
const m = mergePeople([], [S([["81001", "F020", "ASHA RAO", "asha.rao001@x.in", "Core"], ["81001", "F020", "ASHA RAO", "meera.jain001@x.in", "HR"], ["82002", "", "RAVI SEN", "ravi.sen002@x.in", "HR"], ["82003", "", "TARA LAL", "tara.lal003@x.in", "HR"], ["81004", "H034", "OM PAL", "om.pal006@x.in", "Core"], ["81006", "D059", "IRA DAS", "ira.das006@x.in", "Core"],
  ...Array.from({ length: 12 }, (_, i) => [String(81100 + i), `A0${10 + i}`, `P${"abcdefghijkl"[i]}x Q`, `p${"abcdefghijkl"[i]}x.q${100 + i}@x.in`, "Core"])]), S([["81001", "", "MEERA JAIN", "meera.jain001@x.in", "HR"]])], notes);
const pick = n => m.people.find(p => p.name === n);
assert.equal(m.people.length, 18); assert.equal(pick("Asha Rao").email, "asha.rao001@x.in"); assert.equal(pick("Meera Jain").sap, "82001"); assert.equal(pick("Meera Jain").roll, "");
assert.equal(notes.length, 2); assert.match(notes.join(), /Om Pal: the email doesn't match/);
// A later sheet corrects an email, fills a roll number and adds columns, without adding anyone
const m2 = mergePeople(m.people, [{ name: "x", rows: [["Roll No", "Name", "Email", "Club"], ["H034", "Mr. Om Kumar Pal", "om.pal004@x.in", ""], ["HR-A037", "Ms. Meera Jain", "meera.jain001@x.in", ""], ["F020", "", "", "Drama"]] }]), p2 = n => m2.people.find(p => p.name === n);
assert.equal(m2.added, 0); assert.equal(m2.updated, 3); assert.equal(p2("Om Pal").email, "om.pal004@x.in"); assert.deepEqual([p2("Meera Jain").roll, p2("Meera Jain").div], ["HR-A037", "HR-A"]); assert.equal(p2("Asha Rao").extra.Club, "Drama");
// Same name in two divisions stays two people
assert.equal(mergePeople([], [S([["1", "A001", "Asha Rao", "", ""], ["2", "B001", "Asha Rao", "", ""]])]).people.length, 2);

if (process.argv[2]) {
  const r = await readFile("a.pdf", new Uint8Array(fs.readFileSync(process.argv[2]))), a = r.data, by = {}, c = {};
  for (const x of a.rows) { (by[x.course] ||= []).push(x); c[x.status] = (c[x.status] || 0) + 1; }
  console.log(a.session, a.roll, a.rows.length, "rows, missing", a.missing, c);
  for (const [k, v] of Object.entries(by)) { const s = attendance(v); console.log(k.padEnd(36), s.present + "/" + s.held, s.pct?.toFixed(1) + "%", "not updated", s.pending, "can miss", s.canMiss); }
  assert.equal(a.missing, 0);
}
{ // outlines added after the timetable
  const { useCourses } = await import("../lib/parse.js"), b = { courses: [{ id: "cf-17", name: "Corporate Finance" }, { id: "yoga-4", name: "Yoga" }], grids: { H: { cells: [[1, "08:30", "09:50", "cf-17", ""], [2, "08:30", "09:50", "yoga-4", ""]] } }, electives: [], people: [{ el: ["cf-17", "A"] }] };
  const id = useCourses(b, [{ id: "cf", name: "Corporate Finance" }]);
  assert.deepEqual([b.grids.H.cells[0][3], b.grids.H.cells[1][3], b.people[0].el[0], id("cf-17"), b.courses.map(c => c.id).join()], ["cf", "yoga-4", "cf", "cf", "cf,yoga-4"]);
}
{ // phone and PC sync: combining two devices, and locking
  const { merge, mergeAll, lock, unlock, nameOf, cleanSync, same } = await import("../lib/sync.js"), base = { marks: { a: "P", b: "P" }, hide: ["x"], tasks: [{ title: "old" }], me: { min: 80, links: [] }, sap: { rows: [1] }, feed: { at: "1" }, docs: [{ p: "1" }] };
  const pc = { ...base, marks: { a: "A", b: "P", c: "P" }, hide: ["x", "pc"], tasks: [], feed: { at: "3" }, docs: [{ p: "1" }, { p: "2" }] }, ph = { ...base, marks: { a: "P", d: "E" }, hide: ["x", "ph"], tasks: [{ title: "old" }, { title: "new" }], me: { min: 75, links: [] }, sap: { rows: [1, 2] }, feed: { at: "2" } };
  const want = { marks: { a: "A", c: "P", d: "E" }, hide: ["pc", "ph", "x"], tasks: [{ title: "new" }], me: { min: 75, links: [] }, sap: { rows: [1, 2] }, feed: { at: "3" }, docs: [{ p: "1" }, { p: "2" }] };
  for (const [m, t] of [[pc, ph], [ph, pc]]) { const o = mergeAll(base, m, t); o.hide.sort(); for (const k in want) assert.deepEqual(o[k], want[k], k); } // both orders agree, nothing is lost, deletes stay deleted
  const empty = { me: {}, marks: {}, extras: [], tasks: [], got: {}, sap: null, feed: null, hide: [] }, first = mergeAll(undefined, empty, pc); for (const k in pc) assert(same(first[k], pc[k]), "an empty new device takes everything and wipes nothing: " + k);
  { // a phone with the timetable from before the outlines: it takes the PC's courses, and its marks, marks to come and own entry move along
    const { planOf, takePlan } = await import("../lib/sync.js"), P = (id, more) => ({ v: 1, term: { start: "x" }, calendar: [], electives: [], grids: { H: { cells: [[1, "08:30", "09:50", id, ""]] } }, courses: [{ id, name: "Corporate Finance", ...more }], people: [{ name: "Me", div: "H", el: [id, "A"] }, { name: "Other", div: "B", el: [id, "B"] }] });
    const side = (b, mark) => ({ me: { who: "me|H" }, marks: mark, extras: [], tasks: [], got: {}, sap: null, feed: null, hide: [], plan: planOf(b), self: b.people[0] }), old = P("cf-17"), neu = P("cf", { evaluation: [1, 2, 3] });
    const A = side(neu, { "d|1|cf": "P" }), Z = side(old, { "d|2|cf-17": "A" });
    for (const o of [mergeAll(undefined, A, Z), mergeAll(undefined, Z, A), mergeAll(Z, { ...Z, marks: { ...Z.marks, "d|1|cf-17": "P" } }, side(neu, { "d|2|cf": "A" }))]) { assert.deepEqual(Object.fromEntries(Object.entries(o.marks).sort()), { "d|1|cf": "P", "d|2|cf": "A" }); assert.equal(o.plan.courses[0].id, "cf"); assert.deepEqual(o.self.el, ["cf", "A"]); }
    const b = takePlan(old, old.people[0], mergeAll(undefined, Z, A)); assert.deepEqual([b.grids.H.cells[0][3], b.people[1].el[0], b.people[0].el[0], b.people.length, b.v], ["cf", "cf", "cf", 2, 1]);
    assert(!JSON.stringify(mergeAll(undefined, A, Z)).includes("Other"), "other people never leave the device");
    const moved = mergeAll(A, { ...A }, { ...A, me: { who: "me|B" }, self: { ...A.self, div: "B" } }), nb = takePlan(neu, neu.people[0], moved); assert.equal(moved.me.who, "me|B"); assert.deepEqual(nb.people.map(p => p.div), ["B", "B"]); // a changed division follows too
  }
  assert.equal(merge({ a: 1 }, {}, { a: 2 }).a, 2); assert.equal(merge({ a: 1 }, { a: 2 }, {}).a, 2); assert.equal(merge(1, 2, 3), 2); // changed beats deleted; a clash keeps this device
  assert(same({ a: 1, b: undefined }, { a: 1 }) && same({ a: 1, b: 2 }, { b: 2, a: 1 }) && same(null, undefined));
  const s = "s".repeat(43), t = await lock(s, "Ünï ✓"); assert.equal(await unlock(s, t), "Ünï ✓"); await assert.rejects(unlock("t".repeat(43), t)); assert.match(await nameOf(s), /^[0-9a-f]{64}$/);
  const ok = { url: "https://abc.supabase.co", key: "sb_publishable_abcdefgh", secret: s }; assert.deepEqual(cleanSync({ kind: "sync", ...ok }), ok); for (const bad of [{ url: "https://evil.example" }, { secret: "short" }, { key: "" }]) assert.throws(() => cleanSync({ ...ok, ...bad }));
}
// Your marks checked against SAP, with the pattern real reports show: a class left out and held on a Saturday instead
{
  const tb = { term: { start: "2026-12-14", classesEnd: "2026-12-31" }, calendar: [], courses: [{ id: "a", name: "Alpha Studies", sessions: [] }], electives: [], grids: { Z: { cells: [[1, "08:30", "09:50", "a", ""], [3, "08:30", "09:50", "a", ""]] } } }, r = (date, status, start = "08:30") => ({ course: "Alpha Studies", date, start, status });
  const list = term(tb, { div: "Z" }, { marks: { "2026-12-14|08:30|a": "P", "2026-12-16|08:30|a": "P", "2026-12-23|08:30|a": "X" }, sap: { rows: [r("2026-09-14", "P"), r("2026-12-14", "P"), r("2026-12-19", "P", "11:50"), r("2026-12-21", "A"), r("2026-12-21", "P", "14:00"), r("2026-12-23", "A"), r("2026-12-28", "NU")] } }), v = P.verify(list, x => x.date < "2026-12-30"), d = k => v[k].map(x => x.date.slice(8) + " " + x.start);
  assert.deepEqual(["ok", "diff", "ask", "sap", "skip", "wait", "extra"].map(d), [["14 08:30"], ["23 08:30"], ["21 08:30"], ["19 11:50", "21 14:00"], ["16 08:30"], ["28 08:30"], ["19 11:50", "21 14:00"]]);
  assert.equal(v.skip[0].moved.date, "2026-12-19"); assert.equal(v.last.a, "2026-12-23");
}
// Files matched to the outline's readings
{
  const c = { id: "x", name: "Strategy Basics", book: "Hill, Strategy, 13th ed.", sessions: [[1, "Intro", "Case 1: Roku 2021. Textbook pp. 10-17"], [2, "Maps", "Strategy Maps. Case: Acme Inc. in Pune"], [3, "More", "Case 1: Roku 2021"]], evaluation: [] };
  assert.deepEqual(P.readings(c).map(r => [r.n, r.t, r.book]), [[1, "Case 1: Roku 2021", false], [1, "Textbook pp. 10-17", true], [2, "Strategy Maps", false], [2, "Case: Acme Inc. in Pune", false], [3, "Case 1: Roku 2021", false]]);
  const f = (p, pins) => { const r = P.fileReads(c, p, pins); return [r.book ? "book" : r.sessions.join(), r.reads[0]?.t || ""]; };
  assert.deepEqual([f("S/Roku-2021.pdf"), f("S/Session 2 slides.ppt"), f("S/Hill Strategy 13e.pdf"), f("S/Course outline.pdf"), f("S/PPTs/Session 2 Strategy maps.pptx")], [["1,3", "Case 1: Roku 2021"], ["2", ""], ["book", ""], ["", ""], ["2", "Strategy Maps"]]);
  const p = "S/PPTs/Session 2 Strategy maps.pptx", pin = v => ({ [P.pinKey(p)]: { c: "x", ...v } });
  assert.deepEqual([f(p, pin({ n: "", t: "" })), f(p, pin({ n: 1, t: "Case 1: Roku 2021" })), f(p, pin({ n: "book" }))], [["2", ""], ["1,3", "Case 1: Roku 2021"], ["book", ""]]);
  assert.notEqual(P.pinKey("A/Session 1.ppt"), P.pinKey("B/Session 1.ppt")); assert.equal(P.pinKey("A/x.ppt"), P.pinKey("A/PPTs/x.ppt")); // one subject's file never moves another's
  const l = (name, pin) => { const r = P.linkReads(c, { name, link: "https://h.example/1" }, pin); return [r.sessions.join(), r.reads[0]?.t || ""]; }; // links find their reading too
  assert.deepEqual([l("Pre-read for Session 2 (4cf5)"), l("Roku 2021"), l("A/B list (77)"), l("Roku 2021", { c: "x", n: 2, t: "Strategy Maps" })], [["2", ""], ["1,3", "Case 1: Roku 2021"], ["", ""], ["2", "Strategy Maps"]]);
  assert.equal(P.linkKey({ link: "https://h.example/1", name: "a" }), P.linkKey({ link: "https://h.example/1", name: "b" })); assert.notEqual(P.linkKey({ link: "https://outlook.office365.com/owa/?x", name: "a" }), P.linkKey({ link: "https://outlook.office365.com/owa/?x", name: "b" }));
  { const ed = { [P.readsKey(c, 2)]: { c: "x", r: ["Case: Zeta", "Strategy Maps"] } }; // readings you corrected replace that session's, and only that one
    assert.deepEqual(P.readings(c, ed).filter(r => r.n !== 1).map(r => r.t), ["Case: Zeta", "Strategy Maps", "Case 1: Roku 2021"]); assert.deepEqual(P.fileReads(c, "S/Zeta case.pdf", ed).reads.map(r => r.t), ["Case: Zeta"]); }
  { const v = P.addRead(c, {}, 2, "Case: Zeta"); assert.equal(P.addRead(c, { [P.readsKey(c, 2)]: v }, 2, "Case: Zeta"), null); assert.deepEqual(P.readings(c, { [P.readsKey(c, 2)]: v }).filter(r => r.n === 2).map(r => r.t).at(-1), "Case: Zeta"); } // a reading typed in Add files joins its session once
  assert.deepEqual(["Course Outlines/Strategy.pdf", "S/POMS Course Outline.pdf", "S/CF_CO_2026-27.pdf", "S/Final CO- Strategy.pdf", "S/Corporate finance.pdf", "S/Cooperation.pdf"].map(P.isOutline), [true, true, true, true, false, false]);
  assert.equal(P.fileReads(c, "S/CF_CO_2026.pdf").outline, true); assert.equal(P.fileReads(c, "S/Roku-2021.pdf", { [P.pinKey("S/Roku-2021.pdf")]: { c: "x", n: "co", t: "" } }).outline, true); assert.equal(P.fileReads(c, "S/Course outline.pdf", { [P.pinKey("S/Course outline.pdf")]: { c: "x", n: 1, t: "Case 1: Roku 2021" } }).outline, undefined);
  assert.equal(P.fileCourse([c], "General/Strategy Basics.pdf"), null); assert.equal(P.fileCourse([c], "Strategy Basics/PPTs/a.ppt"), c);
  const { mergeAll } = await import("../lib/sync.js"), old = mergeAll({ bin: [{ id: "1" }], pins: { k: { c: "x" } } }, { bin: [{ id: "1" }], pins: { k: { c: "x" } } }, { tasks: [] }); assert.deepEqual([old.bin, old.pins], [[{ id: "1" }], { k: { c: "x" } }]); // an older copy of the app doesn't empty the bin
}
// The bell: what shows, what expires, and that clearing one thing clears only that
{
  const T = "2026-12-16", at = "2026-12-16T05:00:00.000Z", base = { today: T, now: 600, since: "2026-12-15T00:00:00Z" }, kinds = (x, o) => { const u = P.updates({ ...base, ...o }); return u[x].map(y => y.kind); };
  const docs = [{ p: "A/new.pdf", course: "a", t: 1 }, { p: "A/old.pdf", course: "a", t: 1 }], seen = { "A/new.pdf": Date.parse(at), "A/old.pdf": Date.parse("2026-12-14T00:00:00Z") };
  const u = P.updates({ ...base, docs, seen }); assert.deepEqual(u.news.map(x => x.p), ["A/new.pdf"]);
  { const l = (url, seen) => ({ url, name: url, course: "X", seen }), n = P.updates({ ...base, links: [l("https://a/new", "2026-12-16T04:00:00.000+00:00"), l("https://a/old", "2026-12-14T04:00:00.000+00:00")] }).news; assert.deepEqual(n.map(x => [x.kind, x.link]), [["link", "https://a/new"]], "a link the flow sent after setup rings the bell once"); }
  assert.deepEqual(kinds("news", { docs, seen, cleared: [u.news[0].key] }), []); assert.deepEqual(kinds("news", { docs, seen: { ...seen, "A/new.pdf": Date.parse(at) + 1 }, cleared: [u.news[0].key] }), ["file"]); // a newer copy shows again
  assert.deepEqual(kinds("news", { docs, seen, since: "" }), []); // the first visit doesn't list everything you already have
  const d = (date, start = "", kind = "deadline") => ({ title: "x", date, start, kind });
  assert.equal(kinds("todo", { dated: [d("2026-12-16", "09:00"), d("2026-12-16", "11:00"), d("2026-12-15"), d("2026-12-23"), d("2026-12-24"), d("", "", "event"), d("2026-12-17", "", "event")] }).length, 3);
  const L = "https://outlook.office365.com/owa/?ItemID=1", i = n => ({ key: n, type: "deadline", date: "2026-12-20", start: "", link: L, at }), m = { id: "1", title: "Schedule", due: "2026-12-20", act: true, loose: 0, link: L + "&exvsurl=1", at };
  assert.deepEqual([kinds("news", { items: [i("a"), i("b")], mails: [m] }), kinds("todo", { items: [i("a")], mails: [m] })], [["items"], []]); // one line a mail, and no repeat of it
  assert.deepEqual([kinds("todo", { mails: [m] }), kinds("todo", { mails: [{ ...m, due: "2026-12-15" }] }), kinds("todo", { mails: [{ ...m, act: false, loose: 2 }] }), kinds("news", { mails: [{ ...m, act: false }] })], [["mail"], [], ["sort"], ["mail"]]);
  assert.deepEqual(cleanFeed({ mails: [{ id: "1", title: "<b>", due: "soon", act: "yes", loose: -2, link: "javascript:1" }, {}, null] }).mails, [{ id: "1", title: "<b>", why: "", course: "", due: "", time: "", act: false, loose: 0, from: "", link: "", at: "" }]);
}
// The mark a file shows: its folder, the first four letters of a folder made by hand, or none at the top of a course
assert.deepEqual(["A/Lectures/x.pptx", "A/readings/x.pdf", "A/Course docs/x.pdf", "A/x.pdf", "General/x.pdf", "A/PPTs/x.ppt"].map(p => labelOf(p)), ["Lectures", "Readings", "COUR", "", "General", "PPTS"]);
assert.equal(labelOf("A/Stevenson.pdf", true), "Textbook");
// What each class teaches: the outline's order by default; "still on 2" makes the next class carry on with 2, then 3 after it
{ const cls = d => ({ course: "a", key: d, status: "" }), ks = m => follow(["1", "2", "3", "4", "5"].map(cls), m).map(x => [x.k, x.cont]);
  assert.deepEqual(ks({}), [[1, false], [2, false], [3, false], [4, false], [5, false]]);
  assert.deepEqual(ks({ "2|cov": "2~" }), [[1, false], [2, false], [2, true], [3, false], [4, false]]);
  assert.deepEqual(ks({ "2|cov": "2~", "3|cov": "4" }), [[1, false], [2, false], [4, false], [5, false], [6, false]]); }
{ const cls = (d, ses) => ({ course: "a", key: d, status: "", n: +d, ses }), run = (m, xs) => follow(xs, m).map(x => [x.k, x.moved, x.plan]);
  assert.deepEqual(run({ "2|cov": "2~" }, ["1", "2", "3"].map(d => cls(d))), [[1, false, 1], [2, false, 2], [2, true, 2]]); // the class after it shows a change
  assert.deepEqual(run({}, [cls("1"), cls("2", "4"), cls("3")]), [[1, false, 1], [4, false, 2], [5, true, 5]]); // an added class that covers session 4
  assert.deepEqual(run({ "2|cov": "3" }, [cls("1"), cls("2", "4"), cls("3")]), [[1, false, 1], [3, false, 2], [4, true, 4]]); } // the pencil wins over the added class's own
// A deadline you moved keeps its new date only while the source still has the old one
{ const xs = () => [{ edit: "due:a:Quiz", date: "2027-01-10" }, { edit: "feed:k", date: "" }, { edit: "task:0", date: "2027-01-05" }];
  const moved = { "due:a:Quiz": { from: "2027-01-10", date: "2027-01-14", start: "10:00" }, "feed:k": { from: "", date: "2027-01-20" }, "task:0": { from: "2027-01-05", date: "2027-02-01" } };
  assert.deepEqual(moveDue(xs(), moved).map(x => [x.date, x.was, x.start]), [["2027-01-14", "2027-01-10", "10:00"], ["2027-01-20", "", undefined], ["2027-01-05", undefined, undefined]]);
  assert.equal(moveDue([{ edit: "feed:k", date: "2027-01-25" }], moved)[0].date, "2027-01-25"); // mail gave a new date: it wins
  assert.equal(moveDue([{ edit: "due:a:Quiz", date: "2027-01-12" }], moved)[0].date, "2027-01-14"); } // an added class shifted the outline date: your move stays
console.log("All checks passed");
