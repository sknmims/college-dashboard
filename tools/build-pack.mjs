// Turns college files into one data pack the dashboard can import.
// node tools/build-pack.mjs --roll A001 --out private/my.pack.json [--docs <trimester folder>] [--me me.json] [--feed mail-feed.json] <files...>
// Files: courses.json (written by Claude, see SETUP-WITH-CLAUDE.md), batch list .xlsx, Broad Timetable .xls, elective list .pdf
import fs from "fs"; import path from "path";
import { readFile, addTo, emptyBatch, ORDER, uid } from "../lib/parse.js";

const args = process.argv.slice(2), opt = {}, files = [];
while (args.length) { const a = args.shift(); a.startsWith("--") ? opt[a.slice(2)] = args.shift() : files.push(a); }
const b = emptyBatch(), notes = [], read = [];
for (const f of files) read.push({ f, ...await readFile(f, new Uint8Array(fs.readFileSync(f))) });
for (const r of read.sort((x, y) => ORDER.indexOf(x.type) - ORDER.indexOf(y.type))) { const x = addTo(b, r, notes); console.log(`${path.basename(r.f)}: ${x.said || x.bad || "not a batch file, skipped"}`); }
const me = opt.me ? JSON.parse(fs.readFileSync(opt.me, "utf8")) : {};
if (opt.roll) { const p = b.people.find(x => x.roll === opt.roll.toUpperCase()); if (!p) throw Error("No one has roll number " + opt.roll); me.who = uid(p); console.log("You:", p.name, p.roll, p.el?.join(" ")); }
if (opt.docs) me.docs = fs.readdirSync(opt.docs, { recursive: true, withFileTypes: true }).filter(e => e.isFile() && !/^(~\$|desktop\.ini)/i.test(e.name)).map(e => { const full = path.join(e.parentPath, e.name), s = fs.statSync(full); return { p: path.relative(opt.docs, full).replaceAll("\\", "/"), s: s.size, t: Math.round(s.mtimeMs) }; });
fs.writeFileSync(opt.out, JSON.stringify({ v: 1, kind: "pack", batch: b, me, state: opt.feed ? { feed: JSON.parse(fs.readFileSync(opt.feed, "utf8")) } : {} }));
console.log(`${b.people.length} people, ${b.courses.length} courses, ${me.docs?.length || 0} files -> ${opt.out}`); notes.forEach(n => console.log("Note:", n));
