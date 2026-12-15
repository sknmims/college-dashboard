// node tools/check.mjs [SAP attendance .pdf]
import assert from "assert"; import fs from "fs";
import { times, parseAttendance, parseTimetable, mergePeople, readFile, findCourse, cleanFeed } from "../lib/parse.js";
import { term, attendance, freeSlots, target, fileSessions, week, ics, fromFeed } from "../lib/plan.js";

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
console.log("All checks passed");
