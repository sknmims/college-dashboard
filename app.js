import { readFile, cleanFeed, findCourse, addTo, emptyBatch, newTerm, ORDER, norm, pl, uid } from "./lib/parse.js";
import * as P from "./lib/plan.js";
import { FOLDERS, kindOf, labelOf } from "./lib/folders.js";
import { SHARED, ask, lock, mergeAll, nameOf, planOf, renamed, same, takePlan, unlock } from "./lib/sync.js";

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const t12 = t => { const h = +t.slice(0, 2); if (look.v.clock === "24") return t; return `${h % 12 || 12}:${t.slice(3)} ${h < 12 ? "am" : "pm"}`; }, t12s = t => t12(t).replace(/ .m$/, "");
const fmt = (d, o) => P.day(d).toLocaleDateString("en-GB", o), long = d => fmt(d, { weekday: "long", day: "numeric", month: "long" }), short = d => fmt(d, { weekday: "short", day: "numeric", month: "short" });
const today = () => P.ymd(new Date()), nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const look = window.look;
const PAPERS = ["#ffd65c", "#8fe0a8", "#8ccbff", "#ffa95c", "#ffa3c4", "#c3b1ff", "#7fe3dc", "#d5d9e0", "#cfe76a", "#ff9c8a", "#b9d3c0", "#e9c3f0"];

/* ---------- storage: one key-value store on this device ---------- */
const idb = new Promise((ok, no) => { const r = indexedDB.open("college", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const tx = async (mode, f) => { const s = (await idb).transaction("kv", mode).objectStore("kv"), r = f(s); return new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };
const S = { batch: null, me: {}, marks: {}, extras: [], tasks: [], got: {}, sap: null, feed: null, hide: [], bin: [], pins: {}, ups: [], od: [], links: [], co: "", dir: null, step: 0, sync: null };
const put = (...ks) => { plan = null; return Promise.all(ks.map(k => tx("readwrite", s => s.put(S[k], k)))).catch(e => toast("Couldn't save on this device: " + e.message)); };
const save = (...ks) => { if (ks.some(k => k === "batch" || SHARED.includes(k))) syncSoon(); return put(...ks); };

/* ---------- what's true right now ---------- */
let plan = null, view = "today", sel = today(), week0 = null, weekOf = "me", docs = [], access = "";
const B = () => S.batch, byId = id => id && (B()?.people.find(p => uid(p) === id) || B()?.people.find(p => p.sap === id || p.email === id) || (x => x.length === 1 ? x[0] : null)(B()?.people.filter(p => norm(p.name) === id.split("|")[0]) || [])) || null, me = () => byId(S.me.who);
const course = id => B().courses.find(c => c.id === id) || { id, name: id, short: id, sessions: [], evaluation: [] };
const paper = id => PAPERS[Math.max(0, B().courses.findIndex(c => c.id === id)) % PAPERS.length];
const HTTPS = /^https:\/\/[^\s"'<>]+$/;
const mailFiles = () => {
  const fs = S.feed?.files || [], had = new Set(fs.map(f => f.link)), out = [...fs, ...S.links.filter(l => !had.has(l.url)).map(l => ({ name: l.name, course: l.course, link: l.url, at: l.at, from: "" }))]; for (const f of out) had.add(f.link);
  return [...out, ...Object.values(S.pins).filter(p => p?.u && HTTPS.test(p.u) && !had.has(p.u)).map(p => ({ name: String(p.nm || p.u), course: "", link: p.u, at: p.at || "", from: "Added by you", own: true }))];
};
// Every link with its subject and reading. What you set yourself wins over the name.
const linkList = () => mailFiles().filter(f => f.link).map(f => { const key = P.linkKey(f), pin = S.pins[key], c = B().courses.find(x => x.id === pin?.c) || findCourse(B().courses, f.course); return { ...f, key, pin, c: c?.id || "", ...(c ? P.linkReads(c, f, pin, S.pins) : { sessions: [], reads: [] }) }; });
const direct = l => !/^https:\/\/outlook\./i.test(l.link); // opens the file's page, not the mail
// Once you have the file itself, it takes the link's place. Remove the file and the link is back.
// A link you add while the file is already there ("keep") stays beside it.
const beaten = l => l.pin?.keep ? false : l.outline ? docs.some(d => d.outline && d.course === l.c) : l.book ? docs.some(d => d.book && d.course === l.c) : !!l.reads.length && l.reads.every(r => docs.some(d => d.course === l.c && d.reads.some(x => x.t === r.t)));
// The links to show under a subject: the ones you placed, and direct ones you haven't removed or already have as a file.
const linksOf = cid => { const have = new Set(docs.map(d => norm(docName(d.p)))); return linkList().filter(l => l.c === cid && !beaten(l) && (l.pin || direct(l) && !S.hide.includes("file " + l.link + l.name) && !have.has(norm(docName(l.name))))); };
const feedItems = () => (S.feed?.items || []).filter(i => !S.hide.includes(i.key));
function getPlan() {
  if (plan) return plan;
  const f = P.fromFeed(B(), me(), feedItems(), S.extras), list = P.term(B(), me(), { marks: { ...f.marks, ...S.marks }, extras: [...S.extras, ...f.extras], sap: S.sap }), on = {};
  for (const x of list) (on[x.date] ||= []).push(x);
  return plan = { list, on };
}
const mine = () => { const ids = new Set(P.week(B(), me()).map(c => c.course)); for (const c of B().courses) if (c.kind === "workshop") ids.add(c.id); for (const x of getPlan().list) ids.add(x.course); return B().courses.filter(c => ids.has(c.id)); };
const held = x => x.date < today() || (x.date === today() && P.mins(x.start) <= nowMin());
const statsOf = c => P.attendance(getPlan().list.filter(x => x.course === c.id), { planned: c.sessions.length || getPlan().list.filter(x => x.course === c.id && x.status !== "X").length, min: S.me.min || B().term.minAttendance || 80 });

// Everything with a date that isn't a class
function dated() {
  const out = [], C = t => findCourse(B().courses, t);
  // Classes and cancellations normally land in the timetable. If the course is unknown or the time is missing they show here instead, so no mail item gets lost.
  const placed = i => i.date && C(i.course) && (i.type === "cancelled" || i.type === "class" && i.start);
  for (const i of feedItems()) if (i.type !== "marks" && !placed(i)) out.push({ date: i.date, start: i.start, end: i.end, title: i.title, sub: [C(i.course)?.name || i.course, i.syllabus, i.max && pl(i.max, "mark"), i.note].filter(Boolean).join(". "), seat: i.room, link: i.link, check: i.check, key: "feed:" + i.key, edit: "feed:" + i.key, kind: i.type });
  for (const c of mine()) for (const d of c.due || []) { const x = getPlan().list.find(y => y.course === c.id && y.n === d.session); if (x) out.push({ date: P.addDays(x.date, d.offset), title: d.name, sub: `${c.name}, around session ${d.session}`, edit: `due:${c.id}:${d.name}`, kind: "deadline" }); }
  for (const e of B().calendar) out.push({ date: e.from, to: e.to, title: e.name, sub: e.to > e.from ? "Until " + short(e.to) : "", kind: e.type });
  S.tasks.forEach((t, i) => out.push({ date: t.date, start: t.start, title: t.title, sub: "Added by you", key: "task:" + i, edit: "task:" + i, kind: "deadline" }));
  return P.moveDue(out, S.me.moved).sort((a, b) => a.date.localeCompare(b.date) || (a.start || "").localeCompare(b.start || ""));
}

/* ---------- drawing bits ---------- */
// A bus ticket with two punched holes for eyes. Sibling of the Mail dashboard's stamp.
const ticketSvg = (mood = "idle", box = true) => `<svg viewBox="0 0 64 64" aria-hidden="true">${box ? '<rect width="64" height="64" rx="15"/>' : ""}<g transform="rotate(-8 32 32)"><path fill="#ffd65c" d="M13 17h38a4 4 0 0 1 4 4v6a5 5 0 0 0 0 10v6a4 4 0 0 1-4 4H13a4 4 0 0 1-4-4v-6a5 5 0 0 0 0-10v-6a4 4 0 0 1 4-4z"/><path d="M42 19v26" stroke="#000" stroke-width="2" stroke-dasharray="3 3"/>${[19.5, 31.5].map(x => `<g transform="translate(${x} 31)">${mood === "happy" ? '<path d="M-5 2Q0-6 5 2" fill="none" stroke="#000" stroke-width="3" stroke-linecap="round"/>' : '<rect x="-3" y="-7" width="6" height="14" rx="3"/>'}</g>`).join("")}</g></svg>`;
const I = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const ICON = {
  edit: I('<path d="M4 20l1-4.500L16.500 4 20 7.500 8.500 19z"/><path d="M14 6.500l3.500 3.500"/>'),
  today: I('<path d="M4 7h16v3.5a1.5 1.5 0 0 0 0 3V17H4v-3.5a1.5 1.5 0 0 0 0-3z"/><path d="M14.5 7v10" stroke-dasharray="2 2"/>'), week: I('<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 10h18M9 10v10M15 10v10"/>'),
  people: I('<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-4 2.5-6 6-6s6 2 6 6M16 5a3.5 3.5 0 0 1 0 6.5M18 14.5c2 .8 3 2.700 3 5.500"/>'), files: I('<path d="M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  attendance: I('<circle cx="12" cy="12" r="9"/><path d="M8 12.500l3 3 5-6"/>'), setup: I('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'), find: I('<circle cx="11" cy="11" r="6.500"/><path d="M16 16l4.500 4.500"/>'),
  mail: I('<path d="M4 4h16v16H4z" stroke-dasharray="2.500 2.500"/><path d="M9.500 10v4M14.500 10v4"/>'), free: I('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'), rooms: I('<path d="M5 21V4h10v17M15 8h4v13M3 21h18"/><path d="M11.500 12v1"/>'), marks: I('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  group: I('<circle cx="12" cy="12" r="4"/><path d="M16 8v5.500a2.500 2.500 0 0 0 5 0V12a9 9 0 1 0-3.500 7"/>'), ics: I('<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M8 3v4M16 3v4M12 11v6M9 14h6"/>'), share: I('<path d="M12 15V3M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>'), links: I('<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>'), add: I('<path d="M12 5v14M5 12h14"/>'),
  bell: I('<path d="M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15zM10 21h4"/>'), bin: I('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>'), retry: I('<path d="M20 12a8 8 0 1 1-2.300-5.600"/><path d="M20 4v4.500h-4.500"/>'), moved: I('<path d="M4 12h14M13 6l6 6-6 6"/>')
};
// Held here because an open sheet can contain it, and the next sheet wipes its contents.
const toastEl = $("#toast"); let toastT; function toast(m, undo) { const t = toastEl, d = $("#sheet"); (d.open ? d : document.body).append(t); t.textContent = m; if (undo) t.insertAdjacentHTML("beforeend", ` <button data-do="back" data-a="${esc(undo)}">Undo</button>`); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, undo ? 8000 : 4200); }
const copy = async (t, done) => { try { await navigator.clipboard.writeText(t); toast(done); } catch { toast("Your browser blocked copying. Allow clipboard access for this page."); } };
const download = (name, text, type = "application/json") => { const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2e4); };

/* ---------- files ---------- */
const docName = p => p.split("/").at(-1).replace(/\.\w+$/, "").replace(/_+/g, " ").replace(/\s+/g, " ").trim(), ext = p => /\.(\w+)$/.exec(p)?.[1].toLowerCase() || "";
const docsFor = (cid, n) => docs.filter(d => d.course === cid && d.sessions.includes(n));
const asDoc = d => { const cs = B()?.courses || [], pin = S.pins[P.pinKey(d.p)]?.c, c = pin === "-" ? null : cs.find(x => x.id === pin) || P.fileCourse(cs, d.p); return { ...d, course: c?.id || "", ...(c ? P.fileReads(c, d.p, S.pins) : { sessions: [], reads: [] }) }; };
function useDocs(list) {
  const all = access !== "granted" && S.od.length ? [] : [...(list || [])], cs = B()?.courses || [], there = new Set(all.map(d => d.p.toLowerCase()));
  // Without the folder open here, OneDrive's own list is used in place of the PC's last one. With it, this adds what the PC hasn't listed yet: seen there by the flow (od), or sent from here (ups). A day is enough for an upload to show up by itself.
  // With the folder open, anything older the PC doesn't have was moved or deleted since (the folder sync runs every 30 minutes). A file seen twice in one course with the same name and size is one file that moved, and its newest place counts; so is one at the very top that's now in a folder.
  const live = access === "granted", fresh = u => Date.now() - Date.parse(u.at) < 864e5, one = (p, s) => (x => `${x[0]}|${x.at(-1)}|${s}`)(p.toLowerCase().split("/")), bare = (p, s) => `${p.toLowerCase().split("/").at(-1)}|${s}`, seen = new Set(all.flatMap(d => [one(d.p, d.s), bare(d.p, d.s)]));
  for (const u of [...S.od.filter(u => !live || fresh(u)).sort((a, b) => String(b.at).localeCompare(a.at)), ...S.ups.filter(u => u.st === "done" && !u.del && !u.mv && (!live && !S.od.length || fresh(u)))]) { const k = u.path.toLowerCase(), n = one(u.path, +u.size), b = bare(u.path, +u.size); if (!there.has(k) && !seen.has(n) && !(!u.path.includes("/") && seen.has(b))) { there.add(k); seen.add(n); seen.add(b); all.push({ p: u.path, s: +u.size, t: Date.parse(u.at) }); } }
  docs = all.map(asDoc);
}
const FEED_DIR = "College dashboard", FEED_FILE = "mail-feed.json", SYNC_FILE = "College sync.json", COURSES_FILE = "College courses.json";
const canDir = "showDirectoryPicker" in window, phone = /Android/i.test(navigator.userAgent);
async function scan() {
  if (!S.dir) return; access = await S.dir.queryPermission({ mode: "read" }); if (access !== "granted") return;
  const out = [], walk = async (h, pre) => { for await (const [name, e] of h.entries()) { if (/^(\.|~\$|desktop\.ini$)/i.test(name) || !pre && name === FEED_DIR) continue; if (e.kind === "directory") await walk(e, pre + name + "/"); else { const f = await e.getFile(); out.push({ p: pre + name, s: f.size, t: f.lastModified }); } } };
  try { await walk(S.dir, ""); if (JSON.stringify(out) !== JSON.stringify(S.me.docs)) { S.me.docs = out; await save("me"); } } catch { access = "lost"; }
  try { const f = await (await (await S.dir.getDirectoryHandle(FEED_DIR)).getFileHandle(FEED_FILE)).getFile(); takeFeed(cleanFeed(JSON.parse(await f.text()))); } catch { /* no feed yet */ }
  try { // course details read from the outlines, put there by Claude
    const f = await (await (await S.dir.getDirectoryHandle(FEED_DIR)).getFileHandle(COURSES_FILE)).getFile(), id = f.size + " " + f.lastModified;
    if (S.batch && S.co !== id) { const g = await readFile(COURSES_FILE, new Uint8Array(await f.arrayBuffer())); if (g.type === "courses") { addCourses(g, []); S.co = id; await save("batch", "marks", "extras", "got", "pins", "co"); } }
  } catch { /* none */ }
  if (!S.sync) try { const f = await (await (await S.dir.getDirectoryHandle(FEED_DIR)).getFileHandle(SYNC_FILE)).getFile(), g = await readFile(SYNC_FILE, new Uint8Array(await f.arrayBuffer())); if (g.type === "sync") { S.sync = g.data; await put("sync"); } } catch { /* not set up */ }
  useDocs(S.me.docs);
}
function addCourses(g, notes) { const r = addTo(S.batch ||= emptyBatch(), g, notes); if (r.id) { const { marks, got, extras, pins } = renamed(S, r.id); Object.assign(S, { marks, got, extras, pins }); } return r; }
/* Phone and PC sync: get what the other device saved, combine it with what's here, send back the result. */
let syncing = false, syncT, syncErr = "";
const syncSoon = () => { clearTimeout(syncT); syncT = setTimeout(sync, 800); }, synced = () => !!S.sync?.at, fromPC = () => synced() && !S.dir;
const editing = () => $("#sheet").open || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName);
async function sync() {
  const c = S.sync; if (!c?.secret || syncing || setting()) return; syncing = true; let moved = false;
  try {
    const i = await nameOf(c.secret);
    for (let n = 1; ; n++) {
      const [got] = await ask(c, "sync_get", { i, seen: c.v || 0 }), v = got?.v ?? (c.v || 0), theirs = got ? JSON.parse(await unlock(c.secret, got.data)) : c.base || {};
      // Nothing waits between here and "base", so a tap in the meantime can't get lost.
      const live = access === "granted", { docs: own, ...mine } = S.me, self = me(), out = mergeAll(c.base, { ...S, plan: planOf(S.batch), self, me: mine, docs: live && !same(own, c.sent) ? own : c.base?.docs }, theirs);
      const text = JSON.stringify(out), next = { ...out, me: { ...out.me, docs: live ? own : out.docs ?? own } }, ks = SHARED.filter(k => !same(S[k], next[k]));
      if (!same(planOf(S.batch), out.plan) || !same(self, out.self)) { ks.push("batch"); next.batch = takePlan(S.batch, self, out); }
      if (ks.length && editing()) break; // don't swap things out under someone's fingers; the next round does it
      for (const k of ks) S[k] = next[k]; if (ks.length) { moved = true; await put(...ks); }
      let to = v; if (!same(JSON.parse(text), theirs)) { to = await ask(c, "sync_put", { i, was: v, d: await lock(c.secret, text) }); if (to == null) { if (n < 4) continue; throw Error("the store didn't take it"); } }
      Object.assign(c, { v: to, base: JSON.parse(text), at: Date.now() }, live && { sent: JSON.parse(JSON.stringify(own ?? null)) }); await put("sync"); break;
    }
    syncErr = "";
  } catch (e) { syncErr = !navigator.onLine ? "you're offline" : e.name === "TypeError" ? "the sync store can't be reached, and it may be paused" : e.message || e.name; }
  syncing = false; if (moved) { useDocs(S.me.docs); people(); render(); }
}
function takeFeed(f) {
  if (S.feed && f.at <= S.feed.at) return false;
  const had = new Set((S.feed?.items || []).map(i => i.key)); S.me.fresh = f.items.filter(i => !had.has(i.key)).length; S.feed = f; save("feed", "me"); return true;
}
async function openDoc(p) {
  const office = /^(docx?|xlsx?|pptx?)$/.test(ext(p)), web = S.me.odWeb && S.me.odWeb.split("/").map((x, i) => i < 3 ? x : encodeURIComponent(x)).join("/") + "/" + p.split("/").map(encodeURIComponent).join("/") + "?web=1";
  if (web && (office || access !== "granted")) return void open(web, "_blank", "noopener");
  if (S.dir && await S.dir.requestPermission({ mode: "read" }) === "granted") {
    const w = office ? null : open("", "_blank");
    try { access = "granted"; let h = S.dir; const seg = p.split("/"); for (const s of seg.slice(0, -1)) h = await h.getDirectoryHandle(s); const f = await (await h.getFileHandle(seg.at(-1))).getFile(); if (w) w.location = URL.createObjectURL(f); else download(f.name, f, f.type); }
    catch { if (w && web) return void (w.location = web); w?.close(); toast("That file has moved or been renamed."); } // it may be in OneDrive and not on this PC yet
    return;
  }
  toast("Connect your college folder in Settings to open files.");
}
const linkGo = l => `<a href="${esc(l.link)}" target="_blank" rel="noopener">${esc(l.name)} <small>${direct(l) ? "link" : "mail"}</small></a>`;
const linkChip = l => `<span class="lk">${linkGo(l)}<button data-do="setLink" data-a="${esc(l.key)}" aria-label="Edit ${esc(l.name)}" title="Edit">${ICON.edit}</button></span>`;
const fileChip = d => `<span class="lk">${docBtn(d).replace("<button", '<button class="go"')}<button data-do="setRead" data-a="${esc(d.p)}" aria-label="Edit ${esc(docName(d.p))}" title="Edit">${ICON.edit}</button></span>`;
const docBtn = d => `<button data-do="doc" data-a="${esc(d.p)}">${esc(docName(d.p).replace(/^session\s*\d+\s*[-:_]*\s*/i, ""))} <small>${esc(ext(d.p))}</small></button>`;

/* ---------- today ---------- */
const days = () => { const o = []; for (let d = B().term.start; d <= B().term.end; d = P.addDays(d, 1)) o.push(d); return o; };
function ticket(x, i) {
  const c = course(x.course), ses = c.sessions.find(s => s[0] === x.k), top = x.k !== x.n && c.sessions.find(s => s[0] === x.n), was = held(x), list = getPlan().list.filter(y => y.course === x.course && y.n), files = [...docsFor(x.course, x.k).map(docBtn), ...linksOf(x.course).filter(l => l.sessions.includes(x.k)).map(l => `<span class="lk">${linkGo(l)}</span>`)], said = x.k ? P.readings(c, S.pins).filter(r => r.n === x.k).map(r => r.t).join(". ") : "";
  const total = Math.max(c.sessions.length, list.length, 1), st = x.status === "P" ? "P" : x.status === "A" ? "A" : x.status === "X" ? "X" : "";
  return `<article class="ticket ${st}" data-key="${esc(x.key)}" style="--p:${paper(x.course)};--i:${i}">
  <div class="face"><div class="time">${t12s(x.start)}<small>${x.end > x.start ? "to " + t12(x.end) : ""}</small></div>
    <div>${x.mail ? '<span class="flag">Added from mail</span>' : x.extra ? '<span class="flag">Extra class</span>' : x.status === "X" && !S.marks[x.key] ? '<span class="flag">Called off by mail</span>' : ""}<h3><button data-do="course" data-a="${esc(x.course)}" data-n="${x.n || ""}">${esc(c.name)}</button></h3>
    ${top ? `<p class="topic was"><s>${esc(top[1])}</s></p>` : ""}${ses || top ? `<p class="topic">${x.moved ? `<span class="moved" role="img" aria-label="Changed by an earlier class" title="Changed by an earlier class">${ICON.moved}</span>` : ""}${ses ? (x.cont ? "Still on: " : "") + esc(ses[1]) : "Past the outline's last session"}${was ? `<button class="cov" data-do="covered" data-a="${esc(x.key)}" aria-label="What this class covered" title="What was covered">${ICON.edit}</button>` : ""}</p>` : ""}<p>${esc([x.room && "Room " + x.room, x.faculty].filter(Boolean).join(", "))}</p></div>
    ${said || files.length ? `<div class="reads">${said ? `<p>Read: ${esc(said)}</p>` : ""}${files.join("")}</div>` : ""}
    <ol class="stages" aria-label="Session ${x.n || "not counted"} of ${total}">${Array.from({ length: total }, (_, k) => { const y = list[k], s = y && held(y) ? y.status : ""; return `<li class="${s === "P" ? "p" : s === "A" ? "a" : ""}${x.n === k + 1 ? " cur" : ""}" aria-hidden="true">${k + 1}</li>`; }).join("")}</ol></div>
  <div class="stub">${was ? `<button class="punch" data-do="mark" data-a="P" aria-pressed="${st === "P"}" aria-label="I attended ${esc(c.name)}">Punch</button>
    ${x.sap && x.sap !== "NU" ? `<small>${x.conflict ? `SAP says ${SAID[x.sap].toLowerCase()}` : x.mark === x.sap ? "✓ SAP agrees" : "From SAP"}</small>` : `<div class="alt"><button data-do="mark" data-a="A" aria-pressed="${st === "A"}">Missed</button><button data-do="mark" data-a="X" aria-pressed="${st === "X"}">Not held</button></div>`}`
    : `<span class="num">${x.k || ""}</span><small>${x.k ? "session" : ""}</small><div class="alt"><button data-do="mark" data-a="X" aria-pressed="${st === "X"}">Called off</button></div>`}</div></article>`;
}
function summary(d) {
  const xs = (getPlan().on[d] || []).filter(x => x.status !== "X"), ev = P.eventsOn(B(), d), off = ev.find(e => e.noClass);
  if (d === today() && xs.length) {
    const m = nowMin(), on = xs.find(x => P.mins(x.start) <= m && m < P.mins(x.end)), nx = xs.find(x => P.mins(x.start) > m);
    if (on) return `${course(on.course).name} is on in Room ${on.room} until ${t12(on.end)}.${nx ? ` Then ${course(nx.course).short} at ${t12(nx.start)}${nx.room !== on.room ? ` in Room ${nx.room}` : ""}.` : " Nothing after that."}`;
    if (nx) { const w = P.mins(nx.start) - m; return `${course(nx.course).name} starts ${w < 60 ? `in ${pl(w, "minute")}` : `at ${t12(nx.start)}`} in Room ${nx.room}.`; }
    return `${pl(xs.length, "class", "classes")} done. You're free.`;
  }
  if (xs.length) return `${pl(xs.length, "class", "classes")}, ${t12(xs[0].start)} to ${t12(xs.at(-1).end)}.${ev.length ? " " + ev.map(e => e.name).join(", ") + "." : ""}`;
  return off ? `${off.name}. No classes.` : ev.length ? ev.map(e => e.name).join(", ") + "." : "No classes.";
}
function drawDay() {
  const xs = getPlan().on[sel] || [], due = dated().filter(x => x.date === sel && x.kind !== "event" && x.kind !== "break");
  const gap = i => { const a = xs[i - 1], g = a ? P.mins(xs[i].start) - P.mins(a.end) : 0; return g > 40 ? `<p class="gap">Free for ${g >= 60 ? pl(Math.floor(g / 60), "hour") + (g % 60 ? ` ${g % 60} min` : "") : g + " min"}</p>` : ""; };
  $("#day").innerHTML = xs.length ? xs.map((x, i) => gap(i) + ticket(x, i)).join("") : `<div class="quiet">${ticketSvg("happy", false)}<div><h2>${P.day(sel).getDay() ? "Nothing to punch" : "Sunday"}</h2><p class="soft">${esc(nextClass(sel))}</p></div></div>`;
  if (due.length) $("#day").insertAdjacentHTML("afterbegin", due.map(x => `<div class="note" style="margin:0"><b>${esc(x.title)}</b>${x.start ? `, ${t12(x.start)}${x.end ? " to " + t12(x.end) : ""}` : " is due"}${x.seat ? `. You're in <b>Room ${esc(x.seat)}</b>` : ""}${x.sub ? `<br>${esc(x.sub)}` : ""}${x.was !== undefined ? "<br>" + movedFrom(x) : ""}</div>`).join(""));
  $("#dayT").textContent = long(sel); $("#dayS").textContent = summary(sel); $("#toToday").hidden = sel === today() || !days().includes(today()) && sel === tapeDay(today());
}
const nextClass = d => { const x = getPlan().list.find(y => y.date > d && y.status !== "X"); return x ? `Next up: ${course(x.course).name} on ${long(x.date)} at ${t12(x.start)}.` : "That was the last class of the trimester."; };
const tapeDay = d => d < B().term.start ? B().term.start : d > B().term.end ? B().term.end : d;

let allNext = false;
const movedFrom = x => x.was === undefined ? "" : `<small class="was">Moved from <s>${x.was ? short(x.was) : "no date"}</s></small>`;
// A deadline moved by hand: a task changes itself; one from mail or the outline keeps an override in S.me.moved, dropped when the source changes.
function dueEdit(id) {
  const x = dated().find(y => y.edit === id); if (!x) return toast("That deadline is gone.");
  sheet("Change the date", x.title, `<form class="upf" data-form="due" data-a="${esc(id)}"><p class="soft">${x.was !== undefined ? `First given as ${x.was ? short(x.was) : "no date"}. ` : ""}Only your own list changes.</p>
  <div class="row" style="flex-wrap:nowrap"><label class="field" style="flex:1">Date<input type="date" name="date" required value="${esc(x.date || "")}"></label><label class="field" style="flex:1">Time<input type="time" name="time" value="${esc(x.start || "")}"></label></div>
  <div class="acts"><button class="btn">Save</button>${x.was !== undefined ? `<button type="button" class="btn quiet" data-do="dueOff" data-a="${esc(id)}">Undo my choice</button>` : ""}</div></form>`);
}
function drawNext() {
  const t = today(), every = dated(), coming = every.filter(x => x.date && (x.to || x.date) >= t), xs = allNext ? coming : coming.slice(0, 7), loose = every.filter(x => !x.date);
  const tail = x => `${movedFrom(x)}${x.seat ? `<span class="seat">Room ${esc(x.seat)}</span>` : ""}${x.check ? `<small class="check">${esc(x.check)}</small>` : ""}</div><span class="ends">${x.edit ? `<button class="cov" data-do="dueEdit" data-a="${esc(x.edit)}" aria-label="Change the date of ${esc(x.title)}" title="Change the date">${ICON.edit}</button>` : ""}${x.key ? `<button class="x" data-do="drop" data-a="${esc(x.key)}" aria-label="Remove ${esc(x.title)}">×</button>` : ""}</span></li>`, name = x => x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener">${esc(x.title)}</a>` : esc(x.title);
  $("#next").innerHTML = `<div class="row"><h2>Coming up</h2>${binButton()}</div><ul>${xs.map(x => { const n = Math.round((P.day(x.date) - P.day(t)) / 864e5); return `<li class="${n <= 3 && !["event", "break"].includes(x.kind) ? "soon" : ""}"><div class="d">${+x.date.slice(8)}<small>${fmt(x.date, { month: "short" })}</small></div><div><b>${name(x)}</b><small>${esc([n < 0 ? "On now" : n === 0 ? "Today" : n === 1 ? "Tomorrow" : `In ${n} days`, x.start && t12(x.start), x.sub].filter(Boolean).join(", "))}</small>${tail(x)}`; }).join("") || `<li style="display:block" class="soft">Nothing dated.</li>`}</ul>
  ${coming.length > 7 ? `<button class="btn" data-do="moreNext">${allNext ? "Show fewer" : `Show all ${coming.length}`}</button>` : ""}${loose.length ? `<h3>No date yet</h3><ul>${loose.map(x => `<li><div class="d">?</div><div><b>${name(x)}</b><small>${esc(x.sub)}</small>${tail(x)}`).join("")}</ul>` : ""}
  <form class="addline" data-form="task"><input name="title" required maxlength="120" placeholder="Add a deadline" aria-label="Deadline"><input name="date" type="date" required aria-label="Date" value="${sel}"><button class="btn">Add</button></form>`;
}
const TOOLS = [["free", "Free together"], ["rooms", "Rooms now"], ["marks", "Marks needed"], ["group", "Mail a group"], ["extra", "Add a class"], ["ics", "Calendar file"], ["share", "Share with a batchmate"], ["links", "My links"], ["bin", "Bin"], ["claude", "Set up with Claude"]];
let used = {}; try { used = JSON.parse(localStorage.toolUse || "{}"); } catch { /* private window */ } // how often each tool is opened here, to see which ones earn their place
function tools() {
  const n = P.noClass(B(), today()) ? 0 : P.campus(B(), new Date().getDay(), nowMin()).length, sub = { free: "An hour that suits a group", rooms: n ? `${n} rooms in use` : "Every classroom, any hour", marks: "To hit your target", group: "Copy their addresses", extra: "Extra or moved sessions", ics: "Classes in your calendar", share: "Batch pack in one file", links: pl((S.me.links || []).length, "link") + " saved", bin: binned().length ? pl(binned().length, "removed item") : "Nothing in it" };
  return `<a class="coupon" ${S.me.mail ? `href="${esc(S.me.mail)}" target="_blank" rel="noopener" data-do="seen"` : 'href="#setup"'}>${ICON.mail}<span><b>Mail dashboard</b><small>${S.feed ? `Last shared ${esc(new Date(S.feed.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: look.v.clock === "12" }))}` : S.me.mail ? "College mail, sorted" : "Add its link in Settings"}</small></span>${S.me.fresh ? `<span class="new" aria-label="${S.me.fresh} new">${S.me.fresh}</span>` : ""}</a>
  <button class="coupon" data-do="go" data-a="people">${ICON.people}<span><b>Find someone</b><small>${B().people.length} people in the batch</small></span></button>` + (ts => ts.slice(0, 2).join("") + `<details class="moretools"><summary>More tools</summary><div class="sheetlet">${ts.slice(2).join("")}</div></details>`)(TOOLS.filter(([k]) => sub[k]).sort(([a], [b]) => (used[b] || 0) - (used[a] || 0)).map(([k, a]) => `<button class="coupon" data-do="tool" data-a="${k}">${ICON[k === "extra" ? "add" : k]}<span><b>${a}</b><small>${sub[k]}</small></span></button>`));
}
function todayView() {
  const t = B().term, wk = Math.floor((P.day(tapeDay(today())) - P.day(t.start)) / 6048e5) + 1;
  $("#view").innerHTML = `<div class="top"><small>${esc(t.name)}, week ${wk}</small><button class="find" data-do="find">${ICON.find.replace("<svg", '<svg width="18" height="18"')}Search everything<kbd>Ctrl K</kbd></button><button class="btn gear" data-do="go" data-a="setup" aria-label="Settings">${ICON.setup}</button><button class="btn bell" id="bell" data-do="ups"></button></div>
  <div class="tape" id="tape" tabindex="0" role="group" aria-label="Days of the trimester. Use the left and right arrow keys."><ol>${days().map(d => { const xs = (getPlan().on[d] || []).filter(x => x.status !== "X"), ev = P.eventsOn(B(), d); return `<li class="${d < today() ? "past " : ""}${d === today() ? "now " : ""}${ev.some(e => e.type === "exam") ? "exam" : xs.length ? "" : "off"}"><button tabindex="-1" data-do="day" data-a="${d}" aria-label="${long(d)}">${+d.slice(8)}<span class="dots">${xs.map(x => `<i style="--p:${paper(x.course)}"></i>`).join("")}</span></button></li>`; }).join("")}</ol></div>
  <div class="daybar"><div><h1 id="dayT" aria-live="polite"></h1><p id="dayS"></p></div><button class="btn" id="toToday" data-do="today">Back to today</button></div>
  <div class="cols"><div class="tickets" id="day"></div><div class="side"><section class="sheetlet" aria-label="Tools">${tools()}</section><section class="next" id="next"></section></div></div>`;
  sel = tapeDay(sel); drawDay(); drawNext(); drawBell(); wireTape();
}

/* ---------- updates and to-dos ---------- */
function updates() {
  const seen = Object.fromEntries(S.od.map(u => [u.path, Date.parse(u.at)]));
  return P.updates({
    today: today(), now: nowMin(), since: S.me.since, cleared: S.me.cleared, docs, seen, items: feedItems(), mails: S.feed?.mails, dated: dated(), list: getPlan().list, ups: S.ups, links: S.links, feedAt: S.feed?.at, mail: S.me.mail, locked: !!S.dir && access !== "granted",
    low: mine().map(c => ({ id: c.id, ...statsOf(c) })).filter(s => s.pct != null && s.canMiss <= 0).map(s => ({ id: s.id, canMiss: s.canMiss, pct: Math.round(s.pct) }))
  });
}
function drawBell() {
  const b = $("#bell"); if (!b) return; const u = updates(), n = u.todo.length + u.news.length;
  b.innerHTML = ICON.bell + (n ? `<span class="new" aria-hidden="true">${n > 99 ? "99+" : n}</span>` : ""); b.setAttribute("aria-label", n ? `${pl(n, "update")}: ${pl(u.todo.length, "to-do", "to-dos")}, ${u.news.length} new` : "Updates: nothing new");
}
const WHAT = { quiz: "Quiz", exam: "Exam", deadline: "Deadline", class: "Class", cancelled: "Class called off", marks: "Marks", event: "Event" };
// What one line says: [left, title, details, red note, what a tap does]
function upText(x) {
  const c = x.id ? course(x.id).name : x.course, days = x.date ? Math.round((P.day(x.date) - P.day(today())) / 864e5) : 0, when = x.date && `${days < 1 ? "Today" : days === 1 ? "Tomorrow" : short(x.date)}${x.start ? ", " + t12(x.start) : ""}`, go = a => `data-do="go" data-a="${a}"`, date = x.date ? `${+x.date.slice(8)}<small>${fmt(x.date, { month: "short" })}</small>` : "?";
  const link = x.link ? `href="${esc(x.link)}" target="_blank" rel="noopener"` : "", came = x.at && short(P.ymd(new Date(x.at)));
  return {
    due: () => [date, x.title, [when, x.seat && "Room " + x.seat, x.sub], x.note, link], mail: () => [x.date ? date : ICON.mail, x.title, [when, c, x.from, !x.date && came], x.note, link],
    sort: () => [ICON.files, x.title, [`${pl(x.n, "file")} without a course`, x.from, came], "Open the mail to see which course they belong to.", link],
    unmarked: () => [ICON.today, `Mark attendance for ${pl(x.n, "class", "classes")}`, ["Last one on " + short(x.day)], "", go("attendance")], clash: () => [ICON.attendance, `SAP disagrees with you on ${pl(x.n, "class", "classes")}`, ["Open Attendance to see which"], "", go("attendance")],
    upload: () => [ICON.files, x.title, ["OneDrive didn't take this upload"], x.note, go("files")], locked: () => [ICON.files, "Let College read your folder again", ["Your browser asks for this now and then"], "", 'data-do="reconnect"'],
    stale: () => [ICON.mail, "Open the Mail dashboard", [`Nothing new from it since ${came}`], "", link], file: () => [esc(ext(x.p)), docName(x.p), [c || "Not matched to a course", came], "", `data-do="doc" data-a="${esc(x.p)}"`], link: () => ["link", x.title, [c || "Not matched to a course", came], "", link],
    items: () => { const [i] = x.items, n = x.items.length, cs = new Set(x.items.map(y => findCourse(B().courses, y.course)?.name || y.course)), who = cs.size === 1 ? [...cs][0] : ""; return n > 1 ? [ICON.mail, `${who ? who + ": " : ""}${n} dates added`, [[...new Set(x.items.map(y => WHAT[y.type]))].join(", "), i.from, came], "", link] : [ICON.mail, i.title, [WHAT[i.type], who, i.date && short(i.date) + (i.start ? ", " + t12(i.start) : ""), i.room && "Room " + i.room, i.from], i.check, link]; },
    low: () => [ICON.attendance, x.canMiss < 0 ? `${c} is below your attendance limit` : `You can't miss another ${c} class`, [x.pct + "% now"], "", go("attendance")]
  }[x.kind]();
}
function upLine(x, done) {
  const [r, title, sub, note, act] = upText(x), tag = act.startsWith("href") ? "a" : act ? "button" : "div";
  return `<li class="fromMail"><${tag} class="doc" ${act}><span class="r">${r}</span><span><b>${esc(title)}</b><small>${esc(sub.filter(Boolean).join(", "))}</small>${note ? `<small class="check">${esc(note)}</small>` : ""}</span></${tag}><button class="x" data-do="upClear" data-a="${esc(x.key)}" aria-label="${done ? "Done" : "Clear"}: ${esc(title)}" title="${done ? "Done" : "Clear"}">${done ? ICON.attendance : "×"}</button></li>`;
}
function drawUps() {
  const u = updates(), part = (h, a, done, none, btn = "") => `<section><div class="row"><h3>${h}${a.length ? ` (${a.length})` : ""}</h3>${btn}</div>${a.length ? `<ul class="list">${a.map(x => upLine(x, done)).join("")}</ul>` : `<p class="soft">${none}</p>`}</section>`;
  $("#ups").innerHTML = part("To do", u.todo, true, "Nothing needs you right now.") + part("New", u.news, false, "Nothing new. New files, dates and important mail show up here.", u.news.length ? '<button class="btn" data-do="upClear" data-a="">Clear all</button>' : ""); drawBell();
}
let unclear = [];
function upClear(key, b) {
  const ks = key ? [key] : updates().news.map(x => x.key), i = $$("#ups .x").indexOf(b); unclear = ks;
  S.me.cleared = [...S.me.cleared || [], ...ks].slice(-600); save("me"); drawUps(); ($$("#ups .x")[Math.max(0, i)] || $$("#ups .x").at(-1) || $("#sheet .x")).focus(); // ponytail: past 600 the oldest can come back, but by then nearly all have expired
  toast(key ? "Cleared." : `Cleared ${pl(ks.length, "update")}.`, "ups");
}
// The tape: numerals widen from condensed to ultra-wide as they reach the middle.
let spun = false, tape = null;
function wireTape() {
  const el = $("#tape"), ds = days(), lis = $$("li", el), btn = lis.map(l => l.firstElementChild); let cell, push, raf = 0, settle, quiet = true;
  const size = () => { cell = lis[0].offsetWidth; const p = btn[0]; p.style.fontVariationSettings = '"wdth" 150'; p.style.fontWeight = 900; const t = p.firstChild.data; p.firstChild.data = "28"; push = p.offsetWidth / 2 + cell * .12; p.firstChild.data = t; paint(); };
  const paint = () => {
    raf = 0; if (!el.isConnected) return; const mid = el.scrollLeft / cell, R = Math.ceil(el.clientWidth / 2 / cell) + 1, c = Math.round(mid);
    for (let i = Math.max(0, c - R); i <= Math.min(ds.length - 1, c + R); i++) {
      const d = i - mid, a = Math.abs(d), f = Math.exp(-a * a * 1.5), s = btn[i].style;
      s.fontVariationSettings = `"wdth" ${Math.round(50 + 100 * f)}`; s.fontWeight = Math.round(300 + 600 * f);
      s.transform = `translateX(${(Math.sign(d) * push * (1 - Math.exp(-a * 1.7))).toFixed(1)}px) scale(${(.3 + .7 * f).toFixed(3)})`;
    }
    const now = ds[Math.min(ds.length - 1, Math.max(0, c))];
    if (now !== sel && !quiet) { sel = now; $("#dayT").textContent = long(sel); $("#dayS").textContent = summary(sel); look.buzz(5); clearTimeout(settle); settle = setTimeout(drawDay, 110); }
  };
  const to = (d, smooth = !look.calm()) => el.scrollTo({ left: ds.indexOf(d) * cell, behavior: smooth ? "smooth" : "instant" });
  el.addEventListener("scroll", () => raf ||= requestAnimationFrame(paint), { passive: true });
  el.addEventListener("keydown", e => { const k = { ArrowRight: 1, ArrowLeft: -1, PageDown: 7, PageUp: -7 }[e.key]; if (!k) return; e.preventDefault(); const d = tapeDay(P.addDays(sel, k)); to(d); });
  // Mouse drag, with a flick. Touch uses the browser's own scrolling.
  let x0 = null, v = 0, moved = 0;
  el.addEventListener("pointerdown", e => { if (e.pointerType !== "mouse" || e.button) return; x0 = e.clientX; v = moved = 0; });
  el.addEventListener("pointermove", e => { if (x0 == null) return; const dx = e.clientX - x0; if (!el.classList.contains("drag")) { if (Math.abs(dx) < 4) return; el.classList.add("drag"); el.setPointerCapture(e.pointerId); } x0 = e.clientX; moved += Math.abs(dx); v = .7 * v + .3 * dx; el.scrollLeft -= dx / look.v.zoom; });
  const up = () => { if (x0 == null) return; x0 = null; if (!el.classList.contains("drag")) return; const i = Math.min(ds.length - 1, Math.max(0, Math.round((el.scrollLeft - v * 14) / cell))); to(ds[i]); setTimeout(() => el.classList.remove("drag"), look.calm() ? 0 : 420); };
  el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  el.addEventListener("click", e => { if (moved > 6) { e.stopPropagation(); e.preventDefault(); moved = 0; } }, true);
  const ro = new ResizeObserver(() => { if (!el.isConnected) return ro.disconnect(); const i = ds.indexOf(sel); quiet = true; size(); to(sel, false); paint(); quiet = false; }); // keeps the day on resize
  tape = { to };
  document.fonts.ready.then(() => {
    if (!el.isConnected) return; size(); const go = ds.indexOf(sel);
    if (spun || look.calm() || go < 1) { to(sel, false); paint(); quiet = false; spun = true; return ro.observe(el); }
    spun = true; el.style.scrollSnapType = "none"; const t0 = performance.now(), from = Math.max(0, go - 9) * cell, end = go * cell, T = 900;
    const roll = t => { if (!el.isConnected) return; const k = Math.min(1, (t - t0) / T); el.scrollLeft = from + (end - from) * (1 - (1 - k) ** 4); if (k < 1) return requestAnimationFrame(roll); el.style.scrollSnapType = ""; quiet = false; ro.observe(el); };
    requestAnimationFrame(roll);
  });
}
function mark(btn, v) {
  const el = btn.closest(".ticket"), key = el.dataset.key, x = getPlan().list.find(y => y.key === key); if (!x) return;
  if (x.sap && x.sap !== "NU") return toast("SAP already has this class. If it's wrong, settle it on the Attendance page.");
  const was = S.marks[key], undo = was === v; undo ? delete S.marks[key] : S.marks[key] = v;
  if (undo && x.status === "X" && !was) S.marks[key] = "";
  save("marks"); const n = getPlan().list.find(y => y.key === key) || x, st = n.status || "";
  el.className = `ticket ${st}`; el.style.animation = "none"; $$("[aria-pressed]", el).forEach(b => b.setAttribute("aria-pressed", String(b.dataset.a === st)));
  const cur = $(".stages .cur", el); if (cur) cur.className = `cur ${st === "P" ? "p" : st === "A" ? "a" : ""}`;
  if (st === "P") { el.classList.add("fresh"); look.buzz([12, 30, 18]); chad($(".punch", el), getComputedStyle(el).getPropertyValue("--p")); }
  const s = statsOf(course(x.course)); if (st === "A") toast(s.canMiss >= 0 ? `${course(x.course).short}: you can miss ${s.canMiss} more.` : `${course(x.course).short}: below the ${S.me.min || B().term.minAttendance}% limit.`);
  if (v === "X") drawDay();
}
// The paper disc that falls out of the punch
function chad(at, color) {
  if (look.calm()) return; const z = +look.v.zoom, r = at.getBoundingClientRect(), c = Object.assign(document.createElement("div"), { className: "chad" }); c.style.cssText = `left:${r.left / z}px;top:${r.top / z}px;background:${color}`; document.body.append(c);
  const dx = (Math.random() - .5) * 160; c.animate([{ transform: "none" }, { transform: `translate(${dx * .3}px,-34px) rotateX(120deg) rotate(40deg)`, offset: .25, easing: "ease-in" }, { transform: `translate(${dx}px,${(innerHeight - r.top) / z + 80}px) rotateX(900deg) rotate(220deg)` }], { duration: 1100, easing: "ease-out" }).onfinish = () => c.remove();
}

/* ---------- week ---------- */
function weekView() {
  const d0 = P.day(sel).getDay(), mon = week0 ||= P.addDays(tapeDay(sel), -((d0 + 6) % 7)), b = B(), own = weekOf === "me", who = own ? me() : { div: weekOf };
  const cols = Array.from({ length: 7 }, (_, i) => P.addDays(mon, i)), items = {};
  for (const d of cols) items[d] = own ? getPlan().on[d] || [] : P.noClass(b, d) ? [] : P.week(b, who).filter(c => c.day === P.day(d).getDay());
  const evs = own ? dated().filter(x => x.start && x.kind !== "deadline" && x.date >= mon && x.date <= cols[6]) : [];
  const show = cols.filter((d, i) => i < 6 || items[d].length || evs.some(e => e.date === d));
  const phone = matchMedia("(max-width:700px)").matches, name = c => phone ? c.name : c.short.replace(/(\w{5,7})(?=\w{5})/g, "$1\u00ad"); // soft hyphens, for words wider than a column
  const head = (d, at) => `<div class="h ${d === today() ? "t" : ""}" style="${at}"><b>${+d.slice(8)}</b>${fmt(d, { weekday: phone ? "long" : "short" })}<span>${esc(P.eventsOn(b, d).map(e => e.name).join(", "))}</span></div>`;
  const tiles = (d, s) => [...evs.filter(e => e.date === d), ...items[d]].filter(x => !s || x.start === s).sort((x, y) => x.start.localeCompare(y.start)).map(x => x.title ? `<div class="mini ev"><b>${esc(x.title)}</b>${phone ? t12(x.start) + (x.seat ? ", Room " + esc(x.seat) : "") : x.seat ? "Room " + esc(x.seat) : t12(x.start)}</div>` : `<button class="mini ${x.status === "X" ? "X" : ""}" style="--p:${paper(x.course)}" data-do="course" data-a="${esc(x.course)}" data-n="${x.k || ""}"><b>${esc(name(course(x.course)))}</b><span>${t12(x.start)}, Room ${esc(x.room || "?")}</span><span>${esc(x.faculty || "")}</span></button>`).join("");
  const grid = () => { const slots = [...new Set([...Object.values(b.grids).flatMap(g => g.cells.map(c => c[1])).filter(s => own || P.week(b, who).some(c => c.start === s)), ...show.flatMap(d => items[d].map(x => x.start)), ...evs.map(e => e.start)])].sort(); return show.map((d, c) => head(d, `grid-row:1;grid-column:${c + 2}`)).join("") + slots.map((s, r) => `<div class="s" style="grid-row:${r + 2};grid-column:1">${t12(s)}</div>` + show.map((d, c) => { const t = tiles(d, s), at = `grid-row:${r + 2};grid-column:${c + 2}`; return t ? `<div style="${at};display:grid;gap:6px">${t}</div>` : `<div class="void" style="${at}"></div>`; }).join("")).join(""); };
  $("#view").innerHTML = `<div class="top"><h1>${esc(fmt(mon, { day: "numeric", month: phone ? "short" : "long" }))} to ${esc(fmt(cols[5], { day: "numeric", month: phone ? "short" : "long" }))}</h1><div class="row"><button class="btn" data-do="wk" data-a="-7" aria-label="Week before">‹</button><button class="btn" data-do="wk" data-a="0">This week</button><button class="btn" data-do="wk" data-a="7" aria-label="Week after">›</button></div></div>
  <div class="bar"><select data-change="weekOf" aria-label="Whose timetable"><option value="me">My timetable</option>${Object.keys(b.grids).sort().map(d => `<option value="${d}" ${weekOf === d ? "selected" : ""}>Division ${d}, Room ${esc(b.grids[d].room)}</option>`).join("")}</select></div>
  ${own ? "" : '<p class="soft">Core classes only. Elective groups sit in different rooms.</p>'}
  <div class="week" style="--days:${show.length}">${phone ? show.map(d => head(d, "") + (tiles(d) || "<small>No classes</small>")).join("") : grid()}</div>`;
}

/* ---------- people ---------- */
const pf = { q: "", div: "", el: "" };
const matches = (p, q) => { const n = norm(`${p.name} ${p.roll} ${p.sap} ${p.email?.split("@")[0]} ${Object.values(p.extra || {}).join(" ")}`); return norm(q).split(" ").every(w => n.includes(w)); };
const personRow = (p, act = "person") => `<li><button class="person" data-do="${act}" data-a="${esc(uid(p))}"><span class="r">${esc(p.roll.replace("-", "\u2011") || "?")}</span><b>${esc(p.name)}</b></button></li>`;
let picking = false; const picked = new Set();
function peopleRows(all) {
  const xs = B().people.filter(p => (!pf.q || matches(p, pf.q)) && (!pf.div || p.div === pf.div) && (!pf.el || p.el?.join(" ") === pf.el)), cut = all ? xs : xs.slice(0, 60);
  $("#plist").innerHTML = cut.map(p => personRow(p)).join("") || `<li class="doc" style="display:block">No one matches. Try a roll number, SAP ID or part of a name.</li>`;
  $("#pn").textContent = pl(xs.length, "person", "people"); $("#pmore").hidden = cut.length === xs.length; drawPicks();
}
function drawPicks() {
  document.body.classList.toggle("picking", picking); const n = $("#pickN"); if (!n) return;
  n.textContent = picked.size ? `${picked.size} selected` : "Tap names"; $$(".pickbar .btn").forEach(b => b.disabled = !picked.size); $("#pickOn").style.visibility = picking ? "hidden" : "";
  for (const b of $$("#plist .person")) picking ? b.setAttribute("aria-pressed", String(picked.has(b.dataset.a))) : b.removeAttribute("aria-pressed");
}
function pick(id) { picked.has(id) ? picked.delete(id) : picked.add(id); picking = picked.size > 0; look.buzz(10); drawPicks(); }
function endPick() { picking = false; picked.clear(); drawPicks(); }
// Hold a name to start selecting, then tap to add more. A moving finger is a scroll, not a hold.
function wireHold(el) {
  let t = 0, x = 0, y = 0, done = false; const stop = () => clearTimeout(t);
  el.addEventListener("pointerdown", e => { const b = e.target.closest(".person"); done = false; stop(); if (!b || e.button || picking) return; x = e.clientX; y = e.clientY; t = setTimeout(() => { done = true; pick(b.dataset.a); }, 420); });
  el.addEventListener("pointermove", e => { if (Math.hypot(e.clientX - x, e.clientY - y) > 10) stop(); });
  for (const k of ["pointerup", "pointercancel", "pointerleave"]) el.addEventListener(k, stop);
  el.addEventListener("contextmenu", e => { if (done || picking) e.preventDefault(); });
  el.addEventListener("click", e => { const b = e.target.closest(".person"); if (!b || !done && !picking) return; e.stopPropagation(); done ? done = false : pick(b.dataset.a); }, true);
}
const card = p => [p.name, [p.roll, p.div && "Division " + p.div, p.sg && "study group " + p.sg].filter(Boolean).join(", "), p.sap && "SAP ID " + p.sap, p.email, p.cee && "CEE group " + p.cee, p.el && `${course(p.el[0]).name}, Group ${p.el[1]}`].filter(Boolean).join("\n");
const cards = ids => ids.map(byId).filter(Boolean).map(card).join("\n\n"), copied = n => `Details of ${pl(n, "person", "people")} copied.`;
async function sharePeople(ids) {
  const text = cards(ids);
  if (navigator.share) try { return await navigator.share({ title: ids.length === 1 ? byId(ids[0]).name : pl(ids.length, "person", "people"), text }); } catch (e) { if (e.name === "AbortError") return; }
  copy(text, copied(ids.length));
}
function peopleView() {
  const els = [...new Set(B().people.filter(p => p.el).map(p => p.el.join(" ")))].sort();
  $("#view").innerHTML = `<div class="top"><h1>People</h1><div class="row"><small id="pn"></small><button class="btn" id="pickOn" data-do="pickOn">Select</button></div></div><div class="bar"><input type="search" id="pq" placeholder="Name, roll number, SAP ID" aria-label="Find someone" value="${esc(pf.q)}"><select data-change="pdiv" aria-label="Division"><option value="">Every division</option>${[...new Set(B().people.map(p => p.div).filter(Boolean))].sort().map(d => `<option ${pf.div === d ? "selected" : ""} value="${esc(d)}">Division ${esc(d)}</option>`).join("")}</select><select data-change="pel" aria-label="Elective group"><option value="">Every elective</option>${els.map(e => { const [c, g] = e.split(" "); return `<option value="${esc(e)}" ${pf.el === e ? "selected" : ""}>${esc(course(c).name)} ${esc(g)}</option>`; }).join("")}</select></div><ul class="list" id="plist"></ul><p style="margin-top:12px"><button class="btn" id="pmore" data-do="pall">Show all</button></p>
  <div class="pickbar glass" role="toolbar" aria-label="Selected people"><button class="x" data-do="pickEnd" aria-label="Stop selecting">×</button><b id="pickN" aria-live="polite"></b><button class="btn" data-do="pickCopy">Copy</button><button class="btn main" data-do="pickShare">Share</button></div>`;
  wireHold($("#plist")); peopleRows(); $("#pq").oninput = e => { pf.q = e.target.value; peopleRows(); }; if (matchMedia("(hover:hover)").matches) $("#pq").focus();
}
function whereNow(p) {
  if (!p.div && !p.el) return ""; if (P.noClass(B(), today())) return "No classes today";
  const w = P.week(B(), p).filter(c => c.day === new Date().getDay()), m = nowMin(), on = w.find(c => P.mins(c.start) <= m && m < P.mins(c.end)), nx = w.find(c => P.mins(c.start) > m);
  return on ? `${course(on.course).short} in Room ${on.room} until ${t12(on.end)}` : nx ? `Free until ${t12(nx.start)}, then Room ${nx.room}` : "Done for the day";
}
function personSheet(id) {
  const p = byId(id); if (!p) return;
  const mates = B().people.filter(x => x !== p && p.div && p.sg && x.div === p.div && x.sg === p.sg), f = [["Right now", whereNow(p)], ["Roll number", p.roll], ["SAP ID", p.sap], ["Email", p.email], ["Division", p.div], ["Study group", p.sg], ["CEE group", p.cee], ["Elective", p.el && `${course(p.el[0]).name}, Group ${p.el[1]}`], ["Programme", p.prog], ...Object.entries(p.extra || {})].filter(([, v]) => v);
  sheet(p.name, p.roll || p.prog || "", `<dl class="facts">${f.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
  <div class="row"><button class="btn main" data-do="sharePerson" data-a="${esc(uid(p))}">Share</button>${p.email ? `<button class="btn" data-do="copy" data-a="${esc(p.email)}">Copy email</button><a class="btn" href="mailto:${esc(p.email)}">Write a mail</a><a class="btn" href="https://teams.microsoft.com/l/chat/0/0?users=${encodeURIComponent(p.email)}" target="_blank" rel="noopener">Chat on Teams</a>` : '<span class="soft">No email in the batch list.</span>'}${p.div ? `<button class="btn" data-do="freeWith" data-a="${esc(id)}">Find a free hour</button>` : ""}</div>
  ${mates.length ? `<h2>Study group ${esc(p.div)} ${esc(p.sg)}</h2><ul class="list" style="background:var(--well)">${mates.map(m => personRow(m)).join("")}</ul>` : ""}`);
}

/* ---------- files ---------- */
const ff = { q: "", c: "", open: "" };
// Tap a link and it opens up below: go to it, or say which reading it's for.
// The mark beside a file: a reading's session number, as most files are readings; a drawing for the other folders every course has; the first letters of a folder made by hand. A session number goes under the drawing.
const KIND = { Lectures: I('<rect x="3" y="4" width="18" height="12" rx="1.500"/><path d="M12 16v4M8 20h8M7 12l3-3 2 2 4-4"/>'), Project: I('<path d="M5 21V4h12l-2.500 4L17 12H5"/>'), Assignments: I('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 3h6v3H9zM9 13.500l2 2 4-4"/>'), Textbook: I('<path d="M3 5h6a3 3 0 0 1 3 3v12a2.500 2.500 0 0 0-2.500-2.500H3zM21 5h-6a3 3 0 0 0-3 3v12a2.500 2.500 0 0 1 2.500-2.500H21z"/>'), Notes: I('<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>'), General: I('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.300 3 14.700 0 18M12 3c-3 3.300-3 14.700 0 18"/>') };
const badge = d => { const n = d.sessions.length ? d.sessions[0] + (d.sessions.length > 1 ? "-" + d.sessions.at(-1) : "") : "", k = labelOf(d.p, d.book); if (d.outline) return "CO"; if (!k || k === "Readings") return n; return (KIND[k] ? `<span title="${esc(k)}">${KIND[k]}</span>` : `<em title="${esc(d.p.split("/")[1] || "")}">${esc(k)}</em>`) + (n ? `<i>${n}</i>` : ""); };
const fileRow = d => { const k = "f " + d.p; return `<li class="fromMail"><details name="lk" data-k="${esc(k)}" ${ff.open === k ? "open" : ""}><summary class="doc"><span class="r">${badge(d)}</span><span><b>${esc(docName(d.p))}</b><small>${esc([d.reads[0] ? "For: " + d.reads[0].t : d.outline ? "Course outline" : d.book ? "Textbook" : d.sessions.length ? "Session " + d.sessions.join(", ") : d.p.split("/").slice(0, -1).join(", "), ext(d.p)].filter(Boolean).join(", "))}</small></span></summary>${fileForm(d)}</details></li>`; };
function mailRow(f, l) {
  const face = `<span class="r">${l?.outline ? "CO" : esc(ext(f.name) || "link")}</span><span><b>${esc(f.name)}</b><small>${esc([l?.outline && "Course outline", (l?.c ? course(l.c) : findCourse(B().courses, f.course))?.name, f.from, f.at && short(f.at.slice(0, 10))].filter(Boolean).join(", "))}</small>${l?.reads[0] ? `<small>For: ${esc(l.reads[0].t)}${beaten(l) ? " (you have the file)" : ""}</small>` : ""}</span>`;
  const k = l ? l.key : "m " + f.link + f.name, bin = f.own ? "" : `<button type="button" class="btn" data-do="drop" data-a="${esc("file:file " + f.link + f.name)}">Hide</button>`;
  return `<li class="fromMail"><details name="lk" data-k="${esc(k)}" ${ff.open === k ? "open" : ""}><summary class="doc">${face}</summary>${l ? linkForm(l, bin) : `<div class="lkf"><div class="row">${bin}</div></div>`}</details></li>`;
}
const readOpt = (v, t, on) => `<option value="${esc(JSON.stringify(v))}" ${on ? "selected" : ""}>${esc(t)}</option>`;
// Session first, then only that session's readings, so the list stays short.
const sesOf = (c, v) => c?.sessions?.find(([k]) => String(k) === String(v))?.[0];
const sesOpts = (c, n = "", auto) => [["", "No session"], ...(auto ? [["auto", "Each file’s own, from its name"]] : []), ...(c?.id ? [["co", "Course outline"], ...(c.book ? [["book", "Textbook: " + c.book]] : []), ...c.sessions.map(([k, topic]) => [String(k), `Session ${k}: ${topic}`])] : [])].map(([v, t]) => `<option value="${esc(v)}" ${String(n) === v ? "selected" : ""}>${esc(t)}</option>`).join("");
const readsIn = (c, n = "", t = "") => { const k = sesOf(c, n); if (k == null) return readOpt([n, ""], "-", 1); const xs = P.readings(c, S.pins).filter(r => r.n === k && !r.book); return readOpt([k, ""], "No reading, just this session") + xs.map(r => readOpt([k, r.t], r.t, r.t === t)).join("") + readOpt([k, "", 1], "New reading…"); };
const readPick = (c, n, t) => `<label class="field" ${c?.id ? "" : "hidden"}>Session<select name="s" data-change="ses">${sesOpts(c, n)}</select></label><label class="field" ${sesOf(c, n) == null ? "hidden" : ""}>Reading<select name="r" data-change="rd">${readsIn(c, n, t)}</select></label>${nrField}`;
const pickSync = (f, c) => { f.s.parentNode.hidden = !c?.id; f.r.parentNode.hidden = sesOf(c, f.s.value) == null; nrShow(f); };
// The box for a new reading's name, shown when "New reading" is picked
const nrField = '<label class="field" hidden>New reading’s name<input name="nr" maxlength="200" autocomplete="off" placeholder="As the outline names it"></label>';
const nrShow = f => { const nw = !!JSON.parse(f.r.value || "[]")[2]; f.nr.parentNode.hidden = !nw; f.nr.required = nw; if (nw) f.nr.focus(); };
// What a form's Reading field says, adding a new reading to its session first. null if the new one has no name.
function readOf(cid, f) { const [n, t, nw] = JSON.parse(f.r || '["",""]'); if (!nw) return { n, t }; const name = (f.nr || "").trim(); if (!name) return null; const c = course(cid), v = P.addRead(c, S.pins, n, name); if (v) S.pins[P.readsKey(c, n)] = v; return { n, t: name }; }
const subjects = () => mine().length ? mine() : B().courses;
const subjectOpts = id => [...new Set([...subjects(), ...B().courses.filter(c => c.id === id)])].map(c => `<option value="${esc(c.id)}" ${c.id === id ? "selected" : ""}>${esc(c.name)}</option>`).join("");
// The same three things for a file in your folder: open it, say what it's for, or let College work it out again.
function fileForm(d, extra = "", open = true) {
  const pin = S.pins[P.pinKey(d.p)], c = d.course || (pin?.c === "-" ? "-" : ""), r = d.reads[0];
  return `<form class="lkf" data-form="fp" data-p="${esc(d.p)}">${open ? `<div class="acts"><button type="button" class="btn main" data-do="doc" data-a="${esc(d.p)}">Open file</button>${S.sync?.secret ? `<button type="button" class="btn" data-do="replace" data-a="${esc(d.p)}">Replace</button>${S.od.some(x => x.path === d.p) ? `<button type="button" class="btn quiet del" data-do="delFile" data-a="${esc(d.p)}">Delete</button>` : ""}` : ""}</div>` : ""}
  <div class="pick"><label class="field">Subject<select name="c" data-change="lkC" required><option value="">Choose a subject</option>${subjectOpts(c)}<option value="-" ${c === "-" ? "selected" : ""}>General (no subject)</option></select></label>
  ${readPick(c && c !== "-" && course(c), d.outline ? "co" : d.book ? "book" : r?.n, r?.t)}${S.sync?.secret && S.od.some(x => x.path === d.p) ? folderField(d.p) : ""}</div>
  <div class="acts"><button class="btn">Save</button>${pin ? `<button type="button" class="btn quiet" data-do="fileAuto" data-a="${esc(d.p)}">Undo my choice</button>` : ""}${extra}</div></form>`;
}
async function pinFile(p, v) {
  const was = $("#sheet").open; if (v) pinTo(p, v); else delete S.pins[P.pinKey(p)]; await save("pins"); useDocs(S.me.docs); render(); if (was) v && v.c !== "-" ? courseSheet(v.c, +v.n || undefined) : $("#sheet").close(); toast(v ? "Saved." : "Back to automatic. College works it out from the name.");
}
function linkForm(l, extra = "") {
  const r = l.reads[0];
  return `<form class="lkf" data-form="lk" data-k="${esc(l.key)}"><div class="acts"><a class="btn main" href="${esc(l.link)}" target="_blank" rel="noopener">${direct(l) ? "Open link" : "Open the mail"}</a>${extra}</div>
  <div class="pick"><label class="field">Subject<select name="c" data-change="lkC" required><option value="">Choose a subject</option>${subjectOpts(l.c)}</select></label>
  ${readPick(l.c && course(l.c), l.outline ? "co" : l.book ? "book" : r?.n, r?.t)}</div>
  <div class="acts"><button class="btn">Save</button>${l.pin ? `<button type="button" class="btn quiet" data-do="linkOff" data-a="${esc(l.key)}">${l.own ? "Remove this link" : "Undo my choice"}</button>` : ""}</div></form>`;
}
const setLink = k => { const l = linkList().find(x => x.key === k); if (l) sheet("What is this link for?", l.name, linkForm(l)); };
// "a" is the reading: { c, n, t }
const PASTE = `<label class="field">Address<input name="u" type="url" required pattern="https://.+" title="An address that starts with https://" placeholder="https://" autocomplete="off"></label><label class="field">Name, if you want one<input name="nm" maxlength="120" autocomplete="off"></label><button class="btn main">Save link</button>`;
function addLink(a) {
  const c = course(a.c), ls = linkList().filter(l => l.c === a.c && direct(l) && !S.hide.includes("file " + l.link + l.name)).sort((x, y) => y.sessions.includes(a.n) - x.sessions.includes(a.n) || (y.at || "").localeCompare(x.at || "")), j = esc(JSON.stringify(a));
  sheet("Add a link", a.t, `${ls.length ? `<h3>${esc(c.short || c.name)} links you already have</h3><ul class="list" style="background:var(--well)">${ls.map(l => `<li class="doc lkp"><span><b>${esc(l.name)}</b><small>${esc([l.from, l.at && short(l.at.slice(0, 10)), l.reads[0] ? "now for: " + l.reads[0].t : l.sessions.length ? "session " + l.sessions.join(", ") : ""].filter(Boolean).join(", "))}</small></span><a class="btn" href="${esc(l.link)}" target="_blank" rel="noopener" aria-label="Open ${esc(l.name)}">Open</a><button class="btn main" data-do="useLink" data-a="${esc(l.key)}" data-to="${j}" aria-label="Use ${esc(l.name)}">Use this</button></li>`).join("")}</ul>` : '<p class="soft">No links for this subject have come in your mail yet.</p>'}
  <h3>Paste a link</h3><form class="upf" data-form="newLink" data-to="${j}">${PASTE}</form>`);
}
// Saves and shows the result where you were: the subject's sheet if one was open, or the Files list.
async function pinLink(key, v) {
  const was = $("#sheet").open; if (v) v.keep = docs.some(d => d.course === v.c && (v.n === "book" ? d.book : v.n === "co" ? d.outline : d.reads.some(x => x.t === v.t))); if (v) S.pins[key] = { ...S.pins[key], ...v }; else delete S.pins[key]; await save("pins"); render(); if (was) v ? courseSheet(v.c, +v.n || undefined) : $("#sheet").close(); toast(v ? "Saved." : "Removed.");
}
const unwrap = u => { try { const x = new URL(u.trim()); return /\.safelinks\.protection\.outlook\.com$/i.test(x.hostname) && x.searchParams.get("url") || x.href; } catch { return ""; } }; // Outlook wraps links it copies
function fileRows() {
  const q = norm(ff.q), hit = s => !q || q.split(" ").every(w => norm(s).includes(w)), have = new Set(docs.map(d => norm(docName(d.p))));
  const links = new Map(linkList().map(l => [l.key, l])), of = f => links.get(P.linkKey(f)), mc = f => of(f)?.c || findCourse(B().courses, f.course)?.id || "", mail = mailFiles().filter(f => !have.has(norm(docName(f.name))) && !S.hide.includes("file " + f.link + f.name) && hit([f.name, f.course, of(f) && course(of(f).c).name].join(" ")) && (!ff.c || mc(f) === ff.c)).sort((a, b) => (b.at || "").localeCompare(a.at || ""));
  const way = S.ups.filter(u => u.st !== "done").concat(sending.filter(s => !S.ups.some(u => u.id === s.id)));
  const groups = [...mine(), ...B().courses.filter(c => !mine().includes(c)), { id: "", name: "Everything else" }].map(c => [c, docs.filter(d => d.course === c.id && (!ff.c || ff.c === c.id) && hit(d.p + " " + c.name)).sort((a, b) => !!b.outline - !!a.outline || (a.sessions[0] || 0) - (b.sessions[0] || 0) || a.p.localeCompare(b.p)), mail.filter(f => mc(f) === c.id).slice(0, 100)]).filter(([, d, m]) => d.length || m.length);
  $("#flist").innerHTML = (way.length ? `<section class="group"><h2>On the way to OneDrive</h2><ul class="list">${way.map(upRow).join("")}</ul></section>` : "")
    + groups.map(([c, ds, ms]) => `<section class="group"><h2>${c.id ? `<span class="paper" style="--p:${paper(c.id)}"></span>` : ""}${esc(c.name)}</h2><ul class="list">${ds.map(fileRow).join("")}${ms.map(f => mailRow(f, of(f))).join("")}</ul></section>`).join("") || `<p class="soft" style="margin-top:20px">${docs.length ? "No file matches that." : "Connect your college folder in Settings and its files show up here, sorted by course and session."}</p>`;
}
function filesView() {
  $("#view").innerHTML = `<div class="top"><h1>Files</h1><small>${pl(docs.length, "file")}${access === "granted" ? ", live from your folder" : S.od.length ? ", from OneDrive" : fromPC() ? ", as your PC last saw them" : ""}</small><div class="row">${S.sync?.secret ? '<button class="btn main" data-do="addFiles">Add files</button>' : ""}<button class="btn" data-do="linkAny">Add link</button></div></div>
  ${S.sync?.secret ? "" : '<p class="note">To upload files from here, set up “Phone and PC” in Settings.<br><button class="btn" data-do="go" data-a="setup">Open Settings</button></p>'}
  ${access !== "granted" && canDir && !fromPC() ? `<p class="note">${S.dir ? "Your browser needs a tap to read the folder again." : "Connect your trimester folder to see which files you already have."}<br><button class="btn" data-do="${S.dir ? "reconnect" : "connect"}">${S.dir ? "Reconnect" : "Connect"} folder</button></p>` : ""}
  <div class="bar"><input type="search" id="fq" placeholder="File or course" aria-label="Find a file" value="${esc(ff.q)}"><select data-change="fc" aria-label="Course"><option value="">Every course</option>${B().courses.filter(c => docs.some(d => d.course === c.id)).map(c => `<option value="${esc(c.id)}" ${ff.c === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div><div id="flist"></div>`;
  fileRows(); $("#fq").oninput = e => { ff.q = e.target.value; fileRows(); };
}

/* ---------- attendance ---------- */
const SAID = { P: "Present", A: "Absent", X: "Not held", E: "Exempt", L: "Late admission", NU: "Not updated" }, CHECK = { ok: "SAP agrees", diff: "SAP differs", ask: "SAP says absent", sap: "From SAP", skip: "Not in SAP", wait: "Waiting for SAP" };
function attRow(name, p, rows, s, min, upTo) {
  const say = s.pct == null ? "No classes marked yet." : s.need ? `Attend the next ${pl(s.need, "class", "classes")} to get back to ${min}%.` : s.canMiss < 0 ? `Below ${min}% for the trimester, even with full attendance from here.` : s.canMiss === 0 ? "You can't miss another one." : `You can miss ${s.canMiss} more.`, past = rows.filter(r => r.status || r.check);
  return `<li class="${s.pct != null && (s.pct < min || s.canMiss < 0) ? "low" : ""}" style="--p:${p}"><span class="edge"></span><div class="in"><h3>${esc(name)}</h3><p class="say">${say}</p><small>${[s.held && `${s.present} of ${s.held} held`, s.left && `${s.left} to go`, upTo && `SAP entered up to ${short(upTo)}`, s.exempt && `${s.exempt} exempt or late admission, not counted`].filter(Boolean).join(", ")}</small>
  <div class="holes" aria-hidden="true">${rows.map(r => `<i class="${["P", "A", "E", "L"].includes(r.status) ? r.status : ""} ${r.check || ""} ${r.extra ? "ex" : ""}"></i>`).join("")}</div>
  ${past.length ? `<details class="by"><summary>Class by class</summary><ul>${past.map(r => `<li class="${r.check || ""}"><span>${short(r.date)}, ${t12(r.start)}${r.extra ? " <em>Extra</em>" : ""}</span><b>${SAID[r.status] || "Not marked"}</b><small>${CHECK[r.check] || ""}</small></li>`).join("")}</ul></details>` : ""}</div><div class="big">${s.pct == null ? "" : Math.round(s.pct * 10) / 10 + "%"}</div></li>`;
}
// A browser add-on can fetch the report once you have signed in to SAP. Without it, you add the PDF yourself.
const sapOn = () => !!document.documentElement.dataset.sapButton;
addEventListener("message", e => {
  const d = e.data; if (e.source !== window || d?.college !== "sap-done") return; if (d.error) return sheet("No attendance from SAP", "", `<p>${esc(String(d.error).slice(0, 400))}</p><p class="soft">${SAPHOURS} Your attendance here is unchanged.</p>`);
  try { take([new File([Uint8Array.from(atob(d.pdf), c => c.charCodeAt(0))], "SAP attendance.pdf")], true); } catch { toast("SAP's report didn't come through. Try again."); }
});
const SAPHOURS = "The college opens SAP attendance from 6 pm to 7 am.";
const sapOpen = () => { const h = +new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(new Date()); return h >= 18 || h < 7; };
function sapGet(anyway) {
  if (!anyway && !sapOpen()) return sheet("SAP attendance is closed now", "", `<p>${SAPHOURS} Until then you can sign in, but its attendance page only shows an error.</p><button class="btn" data-do="sapGet" data-a="1">Try anyway</button>`);
  if ($("#sheet").open) $("#sheet").close(); const { name, start, end } = B().term; postMessage({ college: "sap-start", term: name, from: start, to: today() < end ? today() : end }, location.origin); toast("Sign in on the SAP tab. Your attendance comes here by itself.");
}
// How your own marks compare with SAP, then only the classes that need you
function sapPanel(v) {
  const at = S.me.sapAt && new Date(S.me.sapAt), when = at ? `${short(P.ymd(at))}, ${t12(`${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`)}` : "";
  if (!S.sap) return at ? `<p class="soft">Checked ${when}. SAP has nothing for this trimester yet.</p>` : "";
  const look = [...v.diff, ...v.ask, ...v.skip].sort((a, b) => b.date.localeCompare(a.date)), n = [["ok", v.ok.length, "SAP agrees"], ["diff", look.length, look.length === 1 ? "needs a look" : "need a look"], ["wait", v.wait.length, "waiting for SAP"], ["sap", v.sap.length, "only SAP has marked"], ["ex", v.extra.length, v.extra.length === 1 ? "extra class" : "extra classes"]];
  const act = (x, m, t) => `<button class="btn" data-do="settle" data-a="${esc(x.key)}" data-n="${m}">${t}</button>`, row = x => `<li style="--p:${paper(x.course)}"><span class="edge"></span><div><b>${esc(course(x.course).name)}</b><small>${short(x.date)}, ${t12(x.start)}${x.extra ? ", extra class" : ""}</small>${x.check === "skip" ? `<small>${x.moved ? `Probably moved to ${short(x.moved.date)}, ${t12(x.moved.start)}.` : "SAP has later classes but not this one."}</small>` : ""}</div>
    <dl><div><dt>You</dt><dd class="${x.mark || "none"}">${SAID[x.mark] || "Not marked"}</dd></div><div><dt>SAP</dt><dd class="${x.sap || "none"}">${SAID[x.sap] || "No entry"}</dd></div></dl>
    <div class="row">${x.check === "diff" ? act(x, x.sap, "SAP is right") : x.check === "ask" ? act(x, "A", "I was absent") + act(x, "P", "I was there") : act(x, "X", "It wasn't held")}</div></li>`;
  return `<section class="ver"><div class="top"><h2>Checked against SAP</h2><small>${when}</small></div><ul class="tally">${n.filter(([k, c]) => c || k === "ok").map(([k, c, t]) => `<li><i class="${k}" aria-hidden="true"></i><b>${c}</b><span>${t}</span></li>`).join("")}</ul></section>
  ${look.length ? `<section class="look"><h2>Needs a look</h2><ul>${look.map(row).join("")}</ul>${v.diff.length ? `<p class="soft">The rulebook gives you three days from publication to report a wrong entry in writing.</p><button class="btn" data-do="clash">Copy a message to send</button>` : ""}</section>` : ""}
  ${v.extra.length ? `<details class="ver by"><summary>${pl(v.extra.length, "extra class", "extra classes")} in SAP, outside your timetable</summary><ul>${v.extra.map(x => `<li class="${x.check}"><span><strong>${esc(course(x.course).name)}</strong> ${short(x.date)}, ${t12(x.start)}</span><b>${SAID[x.sap]}</b><small>${CHECK[x.check]}</small></li>`).join("")}</ul></details>` : ""}`;
}
function attendanceView() {
  const b = B(), min = S.me.min || b.term.minAttendance || 80, pl0 = getPlan().list, blank = pl0.filter(x => held(x) && !x.status), other = {}, v = S.sap ? P.verify(pl0, held) : { last: {} };
  for (const r of S.sap?.rows || []) if (!findCourse(b.courses, r.course)) (other[r.course] ||= []).push(r);
  $("#view").innerHTML = `<div class="top"><h1>Attendance</h1><div class="row"><button class="btn ${sapOn() ? "" : "main"}" data-do="pick">Add SAP report</button>${sapOn() ? '<button class="btn main" data-do="sapGet">Get from SAP</button>' : ""}</div></div>
  <p class="soft">You need ${min}% in each course to sit its term-end exam.${S.sap ? "" : " Punch tickets as you go. A SAP report then checks your marks."}</p>
  ${sapPanel(v)}
  ${blank.length ? `<div class="todo"><span><b>${pl(blank.length, "class", "classes")}</b> you haven't marked</span><button class="btn" data-do="allP">Mark all ${blank.length} as attended</button></div>` : ""}
  <ul class="att">${mine().map(c => attRow(c.name, paper(c.id), pl0.filter(x => x.course === c.id && x.status !== "X"), statsOf(c), min, v.last[c.id])).join("")}</ul>
  ${Object.keys(other).length ? `<section class="group"><h2>Also in your SAP report</h2><ul class="att">${Object.entries(other).map(([n, r]) => attRow(n, "#d5d9e0", r, P.attendance(r, { min }), min)).join("")}</ul></section>` : ""}`;
}

/* ---------- settings ---------- */
const seg = (k, name, opts) => `<fieldset class="seg"><legend>${name}</legend><div>${opts.map(([v, t]) => `<label><input type="radio" name="${k}" value="${v}" data-look ${look.v[k] === v ? "checked" : ""}><span${k === "font" ? ` style="font-family:${look.FONT[v]}"` : ""}>${t}</span></label>`).join("")}</div></fieldset>`;
// A real ticket, so every choice shows its effect at once
const sample = () => { const l = getPlan().list, x = l.find(y => !held(y)) || l[0]; return x ? ticket({ ...x, status: "" }, 0) : ""; };
const loaded = () => { const b = B(), n = b?.people.filter(x => x.el).length; return [["Batch list", b?.people.length && pl(b.people.length, "person", "people")], ["Timetable", b && Object.keys(b.grids).length && pl(Object.keys(b.grids).length, "division")], ["Elective groups", n && pl(n, "person", "people") + " placed"], ["Course outlines", b?.courses.some(c => c.sessions.length) && pl(b.courses.filter(c => c.sessions.length).length, "course")], ["SAP attendance report", S.sap && `${S.sap.session}, ${S.sap.rows.length} classes`], ["Mail dashboard feed", S.feed && pl(S.feed.items.length, "item")]]; };
const checks = (xs, hint = {}) => `<dl>${xs.map(([k, v]) => `<div><span class="${v ? "ok" : "no"}" aria-hidden="true">${v ? "✓" : "–"}</span><dt>${k}${!v && hint[k] ? `<br><small>${hint[k]}</small>` : ""}</dt><dd class="soft">${esc(v || "Not added")}</dd></div>`).join("")}</dl>`;
const dropBox = '<div class="drop" id="drop"><h2>Drop college files here</h2><p>Batch list, Broad Timetable, elective list, SAP attendance report, or a pack from a batchmate.</p><button class="btn main" data-do="pick">Choose files</button></div>';
const folderBox = () => `${canDir ? `<p class="soft">${S.dir ? access === "granted" ? `Connected to “${esc(S.dir.name)}”. New files and anything the Mail dashboard shares show up by themselves.` : `“${esc(S.dir.name)}” needs a tap to reconnect.` : "Connect your trimester folder to open files from here and pick up what the Mail dashboard shares."}</p><div class="row"><button class="btn" data-do="${S.dir && access !== "granted" ? "reconnect" : "connect"}">${S.dir ? access === "granted" ? "Choose another folder" : "Reconnect folder" : "Connect folder"}</button></div>${phone ? '<p class="soft">If the folder list on your phone doesn\'t show OneDrive, use “Phone and PC” below instead.</p>' : ""}` : '<p class="soft">Web pages can\'t read your OneDrive folder on this device. Files open from OneDrive instead.</p>'}
    <label class="field">OneDrive web address of the same folder<input data-change="odWeb" type="url" pattern="https://.+" title="An address that starts with https://" placeholder="https://…sharepoint.com/personal/…/Documents/Trimester 3" value="${esc(S.me.odWeb)}"></label>`;
const mailBox = () => `<label class="field">Mail dashboard address<input data-change="mail" type="url" pattern="https://.+" title="An address that starts with https://" placeholder="https://" value="${esc(S.me.mail)}"></label>`;
const syncBox = () => `<section class="set"><h2>Phone and PC</h2>${S.sync?.secret ? `<p class="soft">${syncErr ? `Not synced: ${esc(syncErr)}. It tries again every minute.` : synced() ? `In step at ${new Date(S.sync.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. Timetable, attendance, marks, tasks, mail items and the file list follow you.` : "Connecting…"}</p><div class="row"><button class="btn" data-do="syncNow">Sync now</button><button class="btn" data-do="syncStop">Stop on this device</button></div>` : `<p class="soft">Choose your “${SYNC_FILE}” file once on each device and they stay the same. It's in the College dashboard folder, inside your trimester folder.</p><div class="row"><button class="btn" data-do="pick">Choose sync file</button></div>`}</section>`;
const lookBox = () => `<div id="sample" inert>${sample()}</div>
    ${seg("theme", "Theme", [["system", "Same as device"], ["light", "Light"], ["dark", "Dark"]])}${seg("font", "Font", [["manrope", "Manrope"], ["system", "Device font"], ["serif", "Serif"], ["wide", "Wide"]])}
    ${seg("text", "Text size", [["0.9", "Small"], ["1", "Regular"], ["1.15", "Large"], ["1.3", "Largest"]])}${seg("zoom", "Display size", [["0.9", "Compact"], ["1", "Regular"], ["1.1", "Big"], ["1.25", "Bigger"]])}`;
const about = p => [p.div && "Division " + p.div, p.el && `${course(p.el[0]).name} Group ${p.el[1]}`].filter(Boolean).join(", ");
function setupView() {
  const b = B(), p = me();
  $("#view").innerHTML = `<div class="top"><h1>Settings</h1>${installer ? '<button class="btn main" data-do="install">Install app</button>' : ""}</div><div class="sets">
  <section class="set"><h2>You</h2><p><b>${esc(p.name)}</b>, ${esc([p.roll, about(p)].filter(Boolean).join(", "))}</p><form class="row" data-form="who"><input name="who" list="plist2" placeholder="Roll number or SAP ID" aria-label="Your roll number or SAP ID" required style="flex:1 1 220px;width:auto"><button class="btn">Change</button></form></section>
  <section class="set"><h2>Font and display</h2>${lookBox()}</section>
  <section class="set"><h2>Everyday use</h2>${seg("open", "Open on", TABS)}${seg("clock", "Time", [["12", "2:00 pm"], ["24", "14:00"]])}${seg("motion", "Motion", [["system", "Same as device"], ["less", "Less"]])}${"vibrate" in navigator ? seg("buzz", "Vibration", [["on", "On"], ["off", "Off"]]) : ""}
    <label class="field">Attendance you need, in percent<input data-change="min" type="number" min="1" max="100" value="${S.me.min || b.term?.minAttendance || 80}"></label></section>
  <section class="set"><h2>College files</h2>${dropBox}${checks(loaded())}<div class="row"><button class="btn" data-do="claude">Set up with Claude</button><button class="btn" data-do="step" data-a="1">Run setup again</button></div></section>
  <section class="set"><h2>College folder</h2>${folderBox()}${mailBox()}</section>
  ${syncBox()}
  <section class="set"><h2>Your data</h2><p class="soft">${S.sync?.secret ? "It lives in this browser. Sync keeps a locked copy that only your devices can open." : "It lives only in this browser."} Save a copy now and then, and before switching phones.</p><div class="row"><button class="btn" data-do="backup">Save a full copy</button><button class="btn" data-do="tool" data-a="share">Share with a batchmate</button><button class="btn" data-do="wipe">Erase everything here</button></div></section></div>`;
}

/* ---------- first run: four steps, and each one punches a hole in your pass ---------- */
const STEPS = ["Files", "You", "Connect", "Look"], setting = () => !me() || S.step > 0;
let punched = 0, fed = false;
function step(n) { punched = S.step && n > S.step ? S.step : 0; S.step = n; save("step"); history.pushState({ step: n }, "", "#start"); go("start", false); }
function startView() {
  S.step ||= B()?.people.length ? 2 : 1; if (S.step > 2 && !me()) S.step = 2; if (!B()) S.step = 1; // the Back button can ask for a step whose files are gone
  const k = S.step, b = B(), p = me(), ready = k === 1 ? b && (b.people.length || Object.keys(b.grids).length) : k === 2 ? p : true, wait = ["", "Add a pack, batch list or timetable first.", "Pick your name first."][k];
  if (history.state?.step !== k) history.replaceState({ step: k }, "", "#start");
  $("#view").innerHTML = `<div class="start"><div class="ticket pass" style="--p:var(--yellow);--i:0${fed ? ";animation:none" : ""}">
    <div class="face"><p class="pn">${p ? esc(p.name) : "Your trimester, punched in"}</p><p>${p ? esc(about(p)) : "Four quick steps. Your files stay on this device."}</p>
      <ol class="holes4" aria-label="Setup steps">${STEPS.map((t, i) => `<li class="${i + 1 < k ? "done" : ""}"><button data-do="step" data-a="${i + 1}" ${i + 1 > k ? "disabled" : ""} ${i + 1 === k ? 'aria-current="step"' : ""}><i>${i + 1}</i>${t}${i + 1 < k ? '<span class="sr">, done</span>' : ""}</button></li>`).join("")}</ol></div>
    <div class="stub">${p?.roll ? `<b class="num">${esc(p.roll.replace("-", "\u2011"))}</b>` : ticketSvg("idle", false).replace("<svg", '<svg class="face2"')}<small>${esc(b?.term?.name || "")}</small></div></div>${[startFiles, startYou, startConnect, startLook][k - 1](b, p)}
  <div class="foot">${k > 1 ? `<button class="btn" data-do="step" data-a="${k - 1}">Back</button>` : p ? '<button class="btn" data-do="finish">Skip setup</button>' : ""}<small id="wait">${ready ? "" : wait}</small><button class="btn main" data-do="next" ${ready ? "" : 'disabled aria-describedby="wait"'}>${k < 4 ? "Continue" : "Open my dashboard"}</button></div></div>`;
  fed = true; if (k === 2 && !p) findMe();
  if (punched) { const i = $(`.holes4 li:nth-child(${punched}) i`); look.buzz([12, 30, 18]); chad(i, "#ffd65c"); punched = 0; $("#view h1").focus({ preventScroll: true }); }
}
const startFiles = () => `<h1 tabindex="-1">Add your college files</h1><p>Got a pack from a batchmate? That one file covers everything here. If not, add these one by one or all together.</p>${dropBox}
  <section class="set">${checks(loaded().slice(0, 5), { "Batch list": "The Excel sheet with names, roll numbers and divisions", Timetable: "The Broad Timetable Excel file", "Elective groups": "The elective group list PDF. Add it after the batch list", "Course outlines": "Claude reads these for you. Press Set up with Claude", "SAP attendance report": "Optional. The PDF you download from SAP" })}<div class="row"><button class="btn" data-do="claude">Set up with Claude</button></div></section>`;
const addMe = '<form class="set" data-form="addMe"><h2>Add yourself</h2><label class="field">Your name<input name="name" required maxlength="80" autocomplete="name"></label><label class="field">Roll number, if you have one<input name="roll" maxlength="12" autocomplete="off" autocapitalize="characters"></label><button class="btn">Add me</button></form>';
function startYou(b, p) {
  if (!p) return b.people.length ? `<h1 tabindex="-1">Find yourself</h1><input type="search" id="whoq" placeholder="Your name, roll number or SAP ID" aria-label="Your name, roll number or SAP ID" autocomplete="off"><ul class="list" id="whor" aria-live="polite"></ul><details><summary>I'm not in the list</summary>${addMe}</details>` : `<h1 tabindex="-1">Who are you?</h1><p>There's no batch list yet, so type your details.</p>${addMe}`;
  const wk = P.week(b, p), divs = [...new Set([...Object.keys(b.grids), ...b.people.map(x => x.div)])].filter(Boolean).sort(), opt = (v, t, on) => `<option value="${esc(v)}" ${on ? "selected" : ""}>${esc(t)}</option>`, el = p.el?.join(" ") || "";
  return `<h1 tabindex="-1">Is this you?</h1><section class="set"><div class="two"><label class="field">Division<select data-change="myDiv">${opt("", "Not set", !p.div)}${divs.map(d => opt(d, d, d === p.div)).join("")}</select></label>${b.electives.length ? `<label class="field">Elective<select data-change="myEl">${opt("", "Not set", !el)}${b.electives.map(x => opt(`${x.course} ${x.group}`, `${course(x.course).name}, Group ${x.group}`, el === `${x.course} ${x.group}`)).join("")}</select></label>` : ""}</div>
    ${wk.length ? `<h3>Your usual week</h3><ul class="wk">${[1, 2, 3, 4, 5, 6].map(d => [d, wk.filter(x => x.day === d)]).filter(x => x[1].length).map(([d, xs]) => `<li><b>${WD[d]}</b><div>${xs.map(x => `<span style="--p:${paper(x.course)}">${t12(x.start)} ${esc(course(x.course).short)}</span>`).join("")}</div></li>`).join("")}</ul>` : `<p>${Object.keys(b.grids).length ? "There's no timetable for this division, so Today will be empty." : "There's no timetable yet, so Today will be empty. Go back to add it, or add it later in Settings."}</p>`}
    <div class="row"><button class="btn" data-do="notMe">That's not me</button></div></section>`;
}
function findMe() {
  const q = $("#whoq"); if (!q) return;
  q.oninput = () => { const v = q.value.trim(), xs = norm(v).length > 1 ? B().people.filter(x => matches(x, v)).slice(0, 8) : []; $("#whor").innerHTML = xs.map(x => personRow(x, "iAm")).join("") || (norm(v).length > 1 ? '<li class="doc" style="display:block">No one matches. Check the spelling, or try your roll number.</li>' : ""); };
  q.onkeydown = e => { const xs = $$("#whor button"); if (e.key === "Enter" && xs.length === 1) xs[0].click(); };
}
const startConnect = () => `<h1 tabindex="-1">Connect your folder and mail</h1><p>Skip anything you don't have yet. You can add it later in Settings.</p><section class="set"><h2>Trimester folder</h2>${folderBox()}</section>
  <section class="set"><h2>Mail dashboard</h2><p class="soft">It finds quizzes, seating, deadlines and cancelled classes in your college mail and sends them here.</p>${mailBox()}<div class="row"><button class="btn" data-do="paste">Paste from Mail dashboard</button></div></section>`;
const startLook = () => `<h1 tabindex="-1">Pick your look</h1><section class="set">${lookBox()}</section>${installer ? '<section class="set"><h2>Keep it on your home screen</h2><p class="soft">It opens like any other app, even offline.</p><div class="row"><button class="btn" data-do="install">Install app</button></div></section>' : ""}`;
function finish() {
  const done = S.step === 4, i = $(".holes4 li:last-child i"), out = () => { S.step = 0; save("step"); sel = tapeDay(today()); go("today"); toast(`You're set, ${me().name.split(" ")[0]}.`); };
  if (!done || look.calm()) return out();
  i.closest("li").className = "done"; chad(i, "#ffd65c"); look.buzz([12, 30, 18]); scrollTo({ top: 0 }); $(".pass").classList.add("torn"); setTimeout(out, 650);
}

/* ---------- sheets ---------- */
function sheet(title, sub, body, color) {
  const d = $("#sheet"), was = d.open; d.style.cssText = color ? `--p:${color};--pi:#000` : "";
  d.innerHTML = `<div class="head"><div><h2 id="sheetTitle">${esc(title)}</h2>${sub ? `<small>${esc(sub)}</small>` : ""}</div><button class="x" data-do="close" aria-label="Close">×</button></div><div class="body">${body}</div>`;
  if (!toastEl.isConnected) d.append(toastEl); if (!was) d.showModal(); d.scrollTop = 0; return d;
}
function morph(from, fn) {
  if (look.calm() || !document.startViewTransition || !from) return fn();
  from.style.viewTransitionName = "pick"; const d = $("#sheet");
  document.startViewTransition(() => { from.style.viewTransitionName = ""; fn(); d.style.viewTransitionName = "pick"; }).finished.catch(() => { }).finally(() => { d.style.viewTransitionName = ""; });
}
function courseSheet(id, n) {
  const c = course(id), list = getPlan().list.filter(x => x.course === id), s = mine().includes(c) ? statsOf(c) : null, fac = [...new Set(list.map(x => x.faculty).filter(Boolean))].join(", "), ls = linksOf(id), loose = [...docs.filter(d => d.course === id && !d.sessions.length && !d.outline).map(fileChip), ...ls.filter(l => !l.sessions.length && !l.outline).map(linkChip)], total = c.evaluation.reduce((a, [, w]) => a + w, 0);
  const d = sheet(c.name, [fac, c.credits && pl(c.credits, "credit")].filter(Boolean).join(", "), `${c.book ? `<p class="soft">${esc(c.book)}</p>` : ""}
  ${c.evaluation.length ? `<div><h3>How it's graded, out of ${total}</h3><ul class="evalbar">${c.evaluation.map(([k, w]) => `<li style="--w:${w / total * 100}"><i>${w}</i>${esc(k)}</li>`).join("")}</ul><button class="btn" data-do="tool" data-a="marks" data-n="${esc(id)}">Work out marks needed</button></div>` : ""}
  ${c.project || c.book ? `<div class="row">${c.book ? '<button class="btn" data-do="jump" data-a="cBook">Textbook readings</button>' : ""}${c.project ? '<button class="btn" data-do="jump" data-a="cProj">Project</button>' : ""}</div>` : ""}
  ${s?.pct != null ? `<p><b>${Math.round(s.pct)}% attendance.</b> ${s.canMiss >= 0 ? `You can miss ${s.canMiss} more.` : "Below the limit."}</p>` : ""}
  ${loose.length ? `<div class="reads">${loose.join("")}</div>` : ""}
  <div>${coRow(c, ls)}${c.sessions.length ? c.sessions.map(([k, topic, read]) => { const x = list.find(y => y.n === k), f = docsFor(id, k); return `<div class="sess ${+n === k ? "cur" : ""}"><span class="n">${k}</span><div class="sh"><div><b>${esc(topic)}</b>${x ? `<br><small>${short(x.date)}, ${t12(x.start)}</small>` : ""}</div><button class="x" data-do="editSess" data-a="${esc(id)}" data-n="${k}" aria-label="Edit the readings for session ${k}" title="Edit readings">${ICON.edit}Edit</button></div>${readRows(c, k, f, ls)}</div>`; }).join("") : '<p class="soft">No session plan loaded for this course.</p>'}</div>${bookPart(c)}${projectPart(c, list)}`, paper(id));
  const cur = $(".sess.cur", d); if (cur) d.scrollTop = cur.offsetTop - 130;
}
const readLine = r => `<li><input name="r" value="${esc(r)}" maxlength="200" aria-label="Reading" autocomplete="off"><button type="button" class="x" data-do="dropLine" aria-label="Remove this reading" title="Remove">×</button></li>`;
const exSes = c => `<option value="">Next in the outline</option>${(c?.sessions || []).map(([k, t]) => `<option value="${k}">Session ${k}: ${esc(t)}</option>`).join("")}`;
// Most classes keep to the outline, so this sits behind a small pencil on a class that has started.
function covered(key) {
  const x = getPlan().list.find(y => y.key === key); if (!x) return; const c = course(x.course), rec = S.marks[key + "|cov"] || x.ses || "";
  sheet("What did this class cover?", `${c.name}, ${short(x.date)}`, `<form class="upf" data-form="cov" data-a="${esc(key)}"><p class="soft">Classes keep to the outline unless you change one here. The next classes on Today, with their readings and files, follow on from it. Deadlines and tests still go by the outline.</p>
  <label class="field">Got up to<select name="k">${c.sessions.map(([k, t]) => `<option value="${k}" ${k === x.k ? "selected" : ""}>Session ${k}: ${esc(t)}</option>`).join("")}</select></label>
  <label class="tick"><input type="checkbox" name="go" ${rec.endsWith("~") ? "checked" : ""}> Not finished, it carries on next class</label>
  <div class="acts"><button class="btn">Save</button>${S.marks[key + "|cov"] ? `<button type="button" class="btn quiet" data-do="covOff" data-a="${esc(key)}">Undo my choice</button>` : ""}</div></form>`, paper(x.course));
}
function editSess(id, k) {
  const c = course(id), now = P.readings(c, S.pins).filter(r => r.n === k).map(r => r.t), a = `data-a="${esc(id)}" data-n="${k}"`;
  sheet(`Session ${k} readings`, c.sessions.find(s => s[0] === k)?.[1] || "", `<form class="upf" data-form="sess" ${a}><p class="soft">One reading on each line, as the outline names it. For example “Case: Seeding and Selling Asana” or “Havaldar ch. 6 (pp. 226-247)”.</p><ul class="rlist">${(now.length ? now : [""]).map(readLine).join("")}</ul><button type="button" class="add" data-do="addLine">Add a reading</button>
  <div class="row"><button class="btn main">Save</button><button type="button" class="btn" data-do="course" ${a}>Cancel</button>${S.pins[P.readsKey(c, k)] ? `<button type="button" class="btn" data-do="sessReset" ${a}>Use the outline's list</button>` : ""}</div></form>`, paper(id));
}
// A reading renamed in its own line keeps its files and links.
async function saveSess(id, k, list) {
  const c = course(id), key = P.readsKey(c, k), was = P.readings(c, S.pins).filter(r => r.n === k).map(r => r.t), orig = P.splitReads(c.sessions.find(s => s[0] === k)?.[2]);
  list = list ? list.map(x => x.trim()).filter(Boolean) : orig;
  was.forEach((r, i) => { const to = list[i]; if (to && to !== r && !was.includes(to)) for (const p of Object.values(S.pins)) if (p?.c === id && p.n === k && p.t === r) p.t = to; });
  if (same(list, orig)) delete S.pins[key]; else S.pins[key] = { c: id, r: list };
  await save("pins"); useDocs(S.me.docs); render(); courseSheet(id, k); toast("Saved.");
}
const addBtn = (c, n, t) => `<button class="add" data-do="addFiles" data-a="${esc(JSON.stringify({ c: c.id, n, t }))}" aria-label="Add a file for ${esc(t)}">Add file</button>`;
const linkBtn = (c, n, t) => `<button class="add" data-do="addLink" data-a="${esc(JSON.stringify({ c: c.id, n, t }))}" aria-label="Add a link for ${esc(t)}">Add link</button>`;
// What a reading has, then a way to add to it: the buttons while it's empty, a + after that.
const slot = (c, n, t, chips, noAdd) => { const add = addBtn(c, n, t) + linkBtn(c, n, t); return `<div class="reads">${chips.join("")}${noAdd ? "" : chips.length ? `<details class="more"><summary aria-label="Add another file or link for ${esc(t)}" title="Add another">+</summary>${add}</details>` : add}</div>`; };
const coRow = (c, ls) => `<div class="sess co"><span class="n">CO</span><div><b>Course outline</b></div>${slot(c, "co", "the course outline", [...docs.filter(d => d.outline && d.course === c.id).map(fileChip), ...ls.filter(l => l.outline).map(linkChip)])}</div>`;
function readRows(c, k, f, ls) {
  const rs = P.readings(c, S.pins).filter(r => r.n === k), book = docs.find(d => d.book && d.course === c.id), used = new Set(); ls = ls.filter(l => l.sessions.includes(k));
  const rows = rs.map(r => { const fs = r.book ? book ? [book] : [] : f.filter(d => d.reads.some(x => x.t === r.t)); const us = r.book ? [] : ls.filter(l => l.reads.some(x => x.t === r.t)); [...fs, ...us].forEach(d => used.add(d)); const show = fs.length ? us.filter(l => l.pin?.keep) : us; return `<div class="rd"><small>${esc(r.t)}</small>${slot(c, r.n, r.t, [...fs.map(fileChip), ...show.map(linkChip)], r.book)}</div>`; }).join(""), rest = [...f.filter(d => !used.has(d)).map(fileChip), ...ls.filter(l => !used.has(l)).map(linkChip)];
  return rows || rest.length ? `<div class="rds">${rows}${rest.length ? `<div class="rd"><small>${rows ? "Not matched to a reading yet" : "For this session"}</small><div class="reads">${rest.join("")}</div></div>` : ""}</div>` : "";
}
function bookPart(c) {
  if (!c.book) return ""; const rs = P.readings(c, S.pins).filter(r => r.book), ds = docs.filter(d => d.book && d.course === c.id), cut = t => t.replace(/^(pre-reading: )?\S+ /i, (_, p) => p ? "Pre-reading: " : "");
  return `<section id="cBook"><h3>Textbook readings</h3><p class="soft">${esc(c.book)}</p>${ds.length ? `<div class="reads">${ds.map(fileChip).join("")}</div>` : addBtn(c, "book", "the textbook").replace("Add file", "Add the textbook")}<ul class="pages">${rs.map(r => `<li><b>${r.n}</b><span>${esc(cut(r.t))}<small>${esc(c.sessions.find(s => s[0] === r.n)[1])}</small></span></li>`).join("")}</ul></section>`;
}
function projectPart(c, list) {
  if (!c.project) return ""; const due = (c.due || []).map(d => [d, list.find(y => y.n === d.session)]);
  return `<section id="cProj"><h3>Project and assignments</h3>${c.project.length ? c.project.map(p => `<article class="proj"><h4>${esc(p.name)}</h4><small>${esc([p.group ? "Group" : "Individual", p.marks && pl(p.marks, "mark")].filter(Boolean).join(", "))}</small><p>${esc(p.what)}</p>${p.steps?.length ? `<ul>${p.steps.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}${p.due ? `<p><b>When:</b> ${esc(p.due)}.</p>` : ""}${p.from ? `<small>From: ${esc(p.from)}.</small>` : ""}</article>`).join("") : '<p class="soft">The outline has no project for this course.</p>'}${due.length ? `<h4>Dates</h4><ul class="pages">${due.map(([d, x]) => `<li><b>${d.session}</b><span>${esc(d.name)}<small>${x ? esc(long(P.addDays(x.date, d.offset))) : "Session " + d.session}${d.offset ? `, ${pl(Math.abs(d.offset), "day")} ${d.offset < 0 ? "before" : "after"} session ${d.session}` : ""}</small></span></li>`).join("")}</ul>` : ""}</section>`;
}

/* ---------- the bin ---------- */
const toss = (k, x, v) => { const id = Math.random().toString(36).slice(2, 10); S.bin.push({ id, k, x, v: v || "", at: new Date().toISOString() }); S.bin = S.bin.slice(-300); return id; };
// Things removed before there was a bin have only their key. The mail list still has the rest.
function binned() {
  const seen = new Set(), known = new Set(S.bin.map(b => b.v)), out = S.bin.filter(b => !b.v || S.hide.includes(b.v) && !seen.has(b.v) && seen.add(b.v));
  for (const v of S.hide) { if (known.has(v) || v.startsWith("gone ") || S.hide.includes("gone " + v)) continue; const i = S.feed?.items.find(x => x.key === v), f = mailFiles().find(x => "file " + x.link + x.name === v); if (i || f) out.push({ id: "v" + v, k: i ? "item" : "file", x: i || f, v, at: "" }); }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}
const binButton = () => binned().length ? `<button class="btn" data-do="tool" data-a="bin">Bin (${binned().length})</button>` : "";
function outOfBin(b) { S.bin = S.bin.filter(x => x.id !== b.id && (!b.v || x.v !== b.v)); }
function putBack(b) {
  outOfBin(b); if (b.v) S.hide = S.hide.filter(v => v !== b.v && v !== "gone " + b.v);
  if (b.k === "task") S.tasks.push(b.x); if (b.k === "extra") S.extras.push(b.x); if (b.k === "link") (S.me.links ||= []).push(b.x);
  if (b.k === "item" && !S.feed?.items.some(i => i.key === b.v) && b.x.date) S.tasks.push({ title: b.x.title, date: b.x.date }); // its mail has left the list, so keep it as your own
  save("bin", "hide", "tasks", "extras", "me"); render(); toast("It's back.");
}

/* ---------- files to OneDrive ---------- */
// The file waits in the sync store. A Power Automate flow saves it to OneDrive within about 5 minutes, then the store deletes it.
const sending = [], MAXUP = 50 * 1024 * 1024, safe = s => s.normalize("NFC").replace(/["*:<>?/\\|#%\x00-\x1f]/g, " ").replace(/\.{2,}/g, ".").replace(/\s+/g, " ").replace(/^[\s.~]+|[\s.]+$/g, "");
const fileName = n => { const s = safe(n), m = /\.\w{1,8}$/.exec(s)?.[0] || ""; return (safe(s.slice(0, s.length - m.length).slice(0, 140)) || "File") + m; };
const subsOf = dir => { const m = new Map(); for (const p of [...docs.map(d => d.p), ...S.ups.filter(u => !u.del).map(u => u.mv || u.path)]) { const [top, sub, file] = p.split("/"); if (file && top.toLowerCase() === dir.toLowerCase() && !m.has(sub.toLowerCase())) m.set(sub.toLowerCase(), sub); } return [...m.values()].sort((a, b) => a.localeCompare(b)); };
// The folders a panel offers: the six every course has (lib/folders.js), then any others already there.
const kindsIn = dir => [...new Map([...FOLDERS, ...subsOf(dir)].map(x => [x.toLowerCase(), FOLDERS.find(y => y.toLowerCase() === x.toLowerCase()) || x])).values()];
const folderOpts = (dir, many, cur) => { const o = [...(cur ? [] : [["", "Choose a folder"]]), ...(many ? [["@", "Each file’s own, from its name"]] : []), ...kindsIn(dir).map(s => ["/" + s, s]), ["+", "New folder…"], [".", `No folder, just in “${dir}”`]]; if (cur && !o.some(([v]) => v === cur)) o.push([cur, cur.slice(1)]); return o.map(([v, t]) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(t)}</option>`).join(""); };
// A typed folder name, cleaned, as the course's own folder when one has that name in any case
const matchSub = (dir, typed) => { const n = safe(safe(typed || "").slice(0, 60)); return n && (kindsIn(dir).find(x => x.toLowerCase() === n.toLowerCase()) || n); };
const curFolder = p => { const s = p.split("/"); return s.length > 2 ? "/" + s.slice(1, -1).join("/") : "."; };
const folderField = p => `<label class="field">Folder<select name="k" data-change="fk">${folderOpts(p.split("/")[0], false, curFolder(p))}</select></label><label class="field" hidden>New folder’s name<input name="kn" maxlength="60" placeholder="PPTs" autocomplete="off"></label>`;
function folderOf(c) { if (c.id === "-") return "General"; const n = {}; for (const d of docs) { const top = d.p.split("/"); if (top.length > 1 && !/^Course Outlines$/i.test(top[0]) && P.fileCourse([c], top[0] + "/")) n[top[0]] = (n[top[0]] || 0) + 1; } return Object.keys(n).sort((a, b) => n[b] - n[a])[0] || safe(c.folder || c.name); }
async function store(body) {
  const r = await fetch(S.sync.url + "/functions/v1/up", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ i: await nameOf(S.sync.secret), ...body }), signal: AbortSignal.timeout(2e4) }).catch(e => { throw Object.assign(Error(!navigator.onLine ? "You're offline." : e.name === "TimeoutError" ? "The store didn't answer." : "The store can't be reached. It may be paused."), { lost: true }); });
  const j = await r.json().catch(() => null); if (!r.ok || !j) throw Error(j?.error || (r.ok ? "The store's answer was cut off. Try again." : `The store answered ${r.status}.`)); return j;
}
async function loadUps(force) {
  if (!S.sync?.secret || document.hidden || !force && loadUps.at > Date.now() - (S.ups.some(u => u.st === "sent") ? 5e4 : 6e5)) return; loadUps.at = Date.now();
  try { const [ups, od, links] = await Promise.all([store({ do: "list" }), store({ do: "files" }).catch(() => S.od), store({ do: "links" }).catch(() => S.links)]); if (same([ups, od, links], [S.ups, S.od, S.links])) return; Object.assign(S, { ups, od, links }); await put("ups", "od", "links"); useDocs(S.me.docs); if (view === "files") fileRows(); } catch { /* the next round tries again */ }
}
function upRow(u) {
  const s = sending.find(x => x.id === u.id), n = u.path.split("/").at(-1), c = u.path.split("/").slice(0, -1).join(", "), say = s ? s.err ? s.err : `${s.id.startsWith("new") ? "Starting" : `Uploading, ${s.pct}% of ${(s.size / 1e6).toFixed(1)} MB`}. Keep this page open.` : u.st === "sent" && (u.del || u.mv) ? (u.del ? "Deleting." : `Moving to “${u.mv.split("/").slice(1, -1).join("”, then “") || u.mv.split("/")[0]}”.`) + " OneDrive catches up within about 5 minutes." + (u.why ? " Trying again: " + u.why : "") : u.st === "sent" && /^It's open/.test(u.why || "") ? u.why : u.st === "sent" ? (Date.now() - Date.parse(u.at) > 6e5 ? "Still on the way. OneDrive can take up to 25 minutes before this shows as failed." : "Uploaded. OneDrive gets it within about 5 minutes.") + (u.why ? " Trying again: " + u.why : "") : u.st === "failed" ? /^A different file/.test(u.why || "") ? u.why + " Rename yours, then add it again." : u.why || "OneDrive didn't take it." : "The upload didn't finish. Remove it and add the file again.";
  const k = "u " + u.id, again = !s && (u.st === "failed" ? !/^A different file/.test(u.why || "") : u.st === "sent" && u.why) ? `<button type="button" class="x" data-do="upAgain" data-a="${esc(u.id)}" aria-label="Retry" title="Retry">${ICON.retry}</button>` : "", more = (s && !s.err ? "" : `<button type="button" class="btn" data-do="upDrop" data-a="${esc(u.id)}">Remove</button>`);
  return `<li class="fromMail"><details name="lk" data-k="${esc(k)}" ${ff.open === k ? "open" : ""}><summary class="doc"><span class="r">${esc(ext(n))}</span><span><b>${esc(n)}</b><small>${esc(c)}</small><small>${esc(say)}</small></span>${again}</summary>${u.del || u.mv ? `<div class="acts">${more}</div>` : fileForm(asDoc({ p: u.path }), more, false)}</details></li>`;
}
let adding = null;
function addFiles(o = {}) {
  if (!S.sync?.secret) return sheet("Add files", "", `<p>College sends files to OneDrive through your own sync store. Set up “Phone and PC” in Settings first.</p><button class="btn main" data-do="go" data-a="setup">Open Settings</button>`);
  adding = { files: [], c: "", n: "", t: "", k: "", nw: 0, ...o }; const a = adding, cs = mine().length ? mine() : B().courses; if (!a.c && a.files[0]) guess();
  function guess() {
    const ones = a.files.map(f => { const hit = cs.map(c => [c, P.fileReads(c, f.name)]).filter(([, r]) => r.book || r.reads.length); return hit.length === 1 && hit[0]; }), one = ones.find(Boolean);
    a.c = one ? one[0].id : P.fileCourse(cs, a.files[0].name)?.id || ff.c || ""; if (!one) return; if (a.files.length > 1) return void (a.n = "auto"); // each file finds its own
    a.n = one[1].book ? "book" : one[1].reads[0].n; a.t = one[1].reads[0]?.t || "";
  }
  sheet("Add files", "They go to your OneDrive folder", `<form data-form="up" class="upf"><label class="field">Files<input type="file" name="f" multiple></label><ul id="upl"></ul>
  <label class="field">Subject<select name="c" required><option value="">Choose a subject</option>${[...new Set([...cs, ...B().courses.filter(c => c.id === a.c)])].map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("")}<option value="-">General (no subject)</option></select></label>
  <label class="field">Session<select name="s"></select></label><label class="field">Reading<select name="r"></select></label>${nrField}<label class="field">Folder<select name="k"></select></label><label class="field">New folder’s name<input name="kn" maxlength="60" placeholder="PPTs" autocomplete="off"></label><p class="soft" id="upw"></p><button class="btn main">Upload</button></form>`);
  const f = $("#sheet form"), draw = () => {
    f.c.value = a.c; const c = course(a.c), opt = readOpt;
    const real = a.c && a.c !== "-" && c; f.s.innerHTML = sesOpts(real, a.n, a.files.length > 1); f.s.parentNode.hidden = !real; f.r.innerHTML = readsIn(real, a.n, a.t); if (a.nw) f.r.value = JSON.stringify([a.n, "", 1]); if (!(f.r.parentNode.hidden = sesOf(real, a.n) == null)) [, a.t, a.nw = 0] = JSON.parse(f.r.value); const ask = f.k.required = !!a.c, dir = a.c ? folderOf(c) : "";
    if (ask && !a.k) { const k = a.n === "co" ? "" : a.n === "book" ? "Textbook" : a.files.length > 1 ? "@" : kindOf(a.files[0]?.name || "", c?.book); a.k = k === "@" ? "@" : k ? "/" + k : "."; } f.k.parentNode.hidden = !ask; f.kn.parentNode.hidden = !(f.kn.required = ask && a.k === "+");
    f.k.innerHTML = folderOpts(dir, a.files.length > 1); f.k.value = a.k; if (f.k.selectedIndex < 0) f.k.value = a.k = "";
    f.nr.parentNode.hidden = !(f.nr.required = !!a.nw); const ul = $("#upl"); if (ul) ul.innerHTML = a.files.map(x => `<li>${esc(fileName(x.name))} <small>${x.size >= 1e6 ? (x.size / 1e6).toFixed(1) + " MB" : Math.ceil(x.size / 1e3) + " KB"}${x.size > MAXUP ? ", too big" : !x.size ? ", empty" : ""}</small></li>`).join("");
    $("#upw").textContent = a.files.some(x => x.size > MAXUP) ? "Files over 50 MB can't go this way. Put those in your OneDrive folder yourself, then set their reading from the Files page." : a.c && (!ask || a.k && (a.k !== "+" || subOf(a, f.kn.value))) ? (a.k === "@" ? `In “${dir}”, then the folder each name points to.` : `In “${[dir, subOf(a, f.kn.value)].filter(Boolean).join("”, then “")}”.`) : "";
  };
  f.c.onchange = () => { a.c = f.c.value; a.n = a.t = a.k = ""; a.nw = 0; draw(); }; f.s.onchange = () => { a.n = sesOf(course(a.c), f.s.value) ?? f.s.value; a.t = a.k = ""; a.nw = 0; draw(); if (a.nw) f.nr.focus(); }; f.r.onchange = () => { [, a.t, a.nw = 0] = JSON.parse(f.r.value); draw(); if (a.nw) f.nr.focus(); }; f.k.onchange = () => { a.k = f.k.value; draw(); if (a.k === "+") f.kn.focus(); }; f.kn.oninput = draw; if (f.f) f.f.onchange = () => { a.files = [...f.f.files]; a.k = ""; if (!o.c && a.files[0]) { a.n = a.t = ""; a.nw = 0; guess(); } draw(); }; draw();
}
// The subfolder to use. A typed name that's already there, in any capitals, is that folder.
const subOf = (a, typed) => a.k !== "+" ? (a.k.startsWith("/") ? a.k.slice(1) : "") : matchSub(folderOf(course(a.c)), typed);
const pinTo = (name, a) => { const k = P.pinKey(name); a.n === "auto" ? delete S.pins[k] : S.pins[k] = { c: a.c, n: a.n, t: a.t }; };
async function upload() {
  const a = adding, c = course(a.c); if (!a.c) return toast("Choose a subject.");
  const ok = a.files.filter(f => f.size && f.size <= MAXUP && !/\.json$/i.test(f.name)), top = folderOf(c), sub = subOf(a, $("#sheet form").kn.value), dirOf = f => { const s = a.k === "@" ? kindOf(f.name, c?.book) : sub; return s ? `${top}/${s}` : top; }; if (!a.k || a.k === "+" && !sub) return toast("Choose a folder, or type a name for a new one."); if (!ok.length) return toast(a.files.length ? "None of these can be uploaded." : "Choose a file first."); if (a.nw) { const r = readOf(a.c, { r: JSON.stringify([a.n, "", 1]), nr: $("#sheet form").nr.value }); if (!r) return toast("Type the new reading’s name."); a.t = r.t; a.nw = 0; } $("#sheet").close(); go("files"); let had = 0, where = "";
  for (const f of ok) {
    let name = fileName(f.name); const dir = dirOf(f), at = n => `${dir}/${n}`.toLowerCase(), taken = n => docs.find(d => d.p.toLowerCase() === at(n)) || S.ups.concat(sending).find(u => !u.del && (u.mv || u.path).toLowerCase() === at(n) && u.st !== "done"), low = `/${name}`.toLowerCase(), was = [...docs, ...S.ups, ...sending].find(d => { const p = (d.p || d.path).toLowerCase(); return d.st !== "failed" && !d.err && p.startsWith(top.toLowerCase() + "/") && p.endsWith(low) && +(d.s ?? d.size) === f.size && (d.p || d.st !== "done" && d.st !== "new"); });
    if (was) { where = was.p || was.path; pinTo(where, a); had++; continue; } // the same file again, perhaps saved from your mail: just note what it's for
    for (let i = 2; taken(name); i++) name = fileName(f.name).replace(/(\.\w+)?$/, x => ` (${i})${x}`);
    if (await sendFile(f, `${dir}/${name}`)) pinTo(`${dir}/${name}`, a);
  }
  await save("pins"); useDocs(S.me.docs); if (view === "files") fileRows(); const bad = sending.filter(s => s.err).length; toast(bad ? "Some files didn't upload. See the Files page." : had === ok.length ? `Already there, in “${where.split("/").slice(0, -1).join("”, then “")}”. Nothing was uploaded twice.` : "Uploaded. OneDrive gets it within about 5 minutes.");
}
// replace: OneDrive's copy is overwritten, so its name and place in College stay the same
async function sendFile(f, path, replace) {
    const job = { id: "new" + Math.random(), path, size: f.size, pct: 0, st: "new" }; sending.push(job); const twice = b => store(b).catch(e => { if (e.lost) return store(b); throw e; }); // a lost request gets one more go
    try {
      if (view === "files") fileRows();
      const { id, url } = await twice({ do: "new", path, size: f.size, ...(replace && { rep: true }) }); job.id = id; if (view === "files") fileRows();
      await new Promise((yes, no) => { const x = new XMLHttpRequest(); let t; const wait = () => { clearTimeout(t); t = setTimeout(() => x.abort(), 6e4); }; x.open("PUT", url); x.setRequestHeader("content-type", "application/octet-stream"); x.upload.onprogress = e => { wait(); const p = Math.floor(e.loaded / e.total * 100); if (p !== job.pct) { job.pct = p; if (view === "files") fileRows(); } }; x.onload = () => x.status < 300 ? yes() : no(Error(`The store refused the file (${x.status}).`)); x.onerror = () => no(Error("The connection dropped. Remove this and add the file again.")); x.onabort = () => no(Error("The upload stopped moving for a minute. Remove this and add the file again.")); x.onloadend = () => clearTimeout(t); wait(); x.send(f); });
      await twice({ do: "sent", id }); sending.splice(sending.indexOf(job), 1);
    } catch (e) { job.err = e.message; }
    await loadUps(true); if (view === "files") fileRows(); return !job.err;
}
async function replaceFile(p) {
  const i = Object.assign(document.createElement("input"), { type: "file" }), f = await new Promise(r => { i.onchange = () => r(i.files[0]); i.click(); }); if (!f) return;
  if (!f.size || f.size > MAXUP) return toast("This file can't be uploaded."); if (ext(f.name) !== ext(p) && !confirm(`This is a ${ext(f.name) || "different"} file. It will be saved as “${p.split("/").at(-1)}”. Go on?`)) return;
  $("#sheet").close(); go("files"); toast((await sendFile(f, p, true)) ? "Sent. OneDrive's copy is replaced within about 5 minutes." : "It didn't upload. See the Files page.");
}
// OneDrive deletes it within about 5 minutes (it keeps it in its recycle bin); the PC's copy goes at the next folder sync, backed up first.
// Inside its course only: the store asks the upload flow to move it in OneDrive, and the folder sync follows on the PC.
async function moveFile(p, k, v) {
  const s = p.split("/"), to = [s[0], ...(k === "." ? [] : [k.slice(1)]), s.at(-1)].join("/");
  try { await store({ do: "move", path: p, to }); pinTo(p, v); for (const x of S.od) if (x.path === p) x.path = to; for (const x of S.me.docs || []) if (x.p === p) x.p = to; await save("pins"); await put("od"); $("#sheet").close(); useDocs(S.me.docs); render(); toast(`Moved to “${to.split("/").slice(0, -1).join("”, then “")}”. OneDrive catches up within about 5 minutes.`); }
  catch (e) { toast(e.message || "Couldn't move it. Try again."); }
}
async function delFile(p) {
  if (!confirm(`Delete “${docName(p)}” from OneDrive and your PC folder? OneDrive keeps it in its recycle bin for 93 days.`)) return;
  try { await store({ do: "del", path: p }); S.od = S.od.filter(x => x.path !== p); S.me.docs = (S.me.docs || []).filter(x => x.p !== p); delete S.pins[P.pinKey(p)]; await save("pins"); await put("od"); $("#sheet").close(); useDocs(S.me.docs); render(); toast("Deleted. OneDrive catches up within about 5 minutes."); }
  catch (e) { toast(e.message || "Couldn't delete it. Try again."); }
}
addEventListener("beforeunload", e => { if (sending.some(s => !s.err)) e.preventDefault(); });

let circle = [], undoP = [];
const TOOL = {
  bin() {
    const L = binned(), what = { item: "From mail", file: "File in your mail", task: "Added by you", extra: "Extra class", link: "Link" };
    sheet("Bin", L.length ? "Put things back, or remove them for good" : "", `<ul class="list" style="background:var(--well)">${L.map(b => `<li class="binned"><span><b>${esc(b.x.title || b.x.name || b.x.n || course(b.x.course).name)}</b><small>${esc([what[b.k], b.x.date && short(b.x.date), b.at && "removed " + short(b.at.slice(0, 10))].filter(Boolean).join(", "))}</small></span><button class="btn" data-do="back" data-a="${esc(b.id)}">Put back</button><button class="x" data-do="purge" data-a="${esc(b.id)}" aria-label="Remove for good">×</button></li>`).join("") || '<li class="doc" style="display:block">Nothing here. Deadlines, classes, links and mail entries you remove come here first.</li>'}</ul>${L.length > 1 ? '<button class="btn" data-do="purge" data-a="all">Empty the bin</button>' : ""}`);
  },
  free(add) {
    const u = me(), id = uid; if (!circle.length) circle = (S.me.circle || [id(u)]).map(x => byId(x)).filter(Boolean).map(id); if (typeof add === "string" && add && !circle.includes(add)) circle.push(add);
    S.me.circle = circle; save("me"); const ps = circle.map(byId).filter(Boolean), g = P.freeSlots(B(), ps), q = (k, l) => u[k] ? `<button class="btn" data-do="addGroup" data-a="${k}">${l}</button>` : "";
    sheet("Free together", `${pl(ps.length, "person", "people")}`, `<div class="chips">${ps.map(p => `<button class="chip" data-do="freeDrop" data-a="${esc(id(p))}" aria-label="Remove ${esc(p.name)}">${esc(p.name.split(" ")[0])} ${esc(p.roll)} ×</button>`).join("")}</div>
    <form class="row" data-form="freeAdd"><input name="who" list="plist2" placeholder="Add by name or roll number" aria-label="Add someone" style="flex:1 1 200px;width:auto"><button class="btn">Add</button></form><div class="row">${q("sg", "My study group")}${q("cee", "My CEE group")}${circle.length > 1 ? '<button class="btn" data-do="freeClear">Just me</button>' : ""}</div>
    <div class="freegrid"><span class="l"></span>${WD.slice(1).map(d => `<span class="l">${d}</span>`).join("")}${g.slots.map(([s], i) => `<span class="l">${t12s(s)}</span>${g.days.map(d => { const busy = d.cells[i]; return busy.length ? `<span title="${esc(busy.map(p => p.name).join(", "))}">${busy.length === ps.length ? "Busy" : busy.length + " busy"}</span>` : '<span class="f">Free</span>'; }).join("")}`).join("")}</div><p class="soft">From the regular timetable. Extra classes aren't counted.</p>`);
  },
  rooms() {
    const wd = new Date().getDay() || 1, slot = P.clock(nowMin());
    sheet("Rooms", "", `<form class="row" id="rf"><select name="d" aria-label="Day" style="flex:1 1 130px;width:auto">${["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((x, i) => `<option value="${i + 1}" ${wd === i + 1 ? "selected" : ""}>${x}</option>`).join("")}</select><input name="t" type="time" value="${slot}" aria-label="Time" style="flex:1 1 110px;width:auto"><input name="q" type="search" placeholder="Faculty, course or room" aria-label="Filter" style="flex:2 1 200px;width:auto"></form><ul class="list" id="rl" style="background:var(--well)"></ul>`);
    const f = $("#rf"), go = () => { const q = norm(f.q.value), day = +f.d.value, at = P.mins(f.t.value || "08:30"), src = q ? P.allClasses(B()).filter(c => norm(`${c.faculty} ${course(c.course).name} ${c.room}`).includes(q)) : P.campus(B(), day, at); $("#rl").innerHTML = src.slice(0, 80).map(c => `<li class="doc"><span class="r">${esc(c.room)}</span><span><b><span class="paper" style="--p:${paper(c.course)}"></span>${esc(course(c.course).name)}</b><small>${esc([q && WD[c.day], `${t12(c.start)} to ${t12(c.end)}`, c.who, c.faculty].filter(Boolean).join(", "))}</small></span></li>`).join("") || `<li class="doc" style="display:block">${q ? "Nothing matches that." : "Every classroom is empty then."}</li>`; };
    f.oninput = go; f.onsubmit = e => e.preventDefault(); go();
  },
  marks(id) {
    const cs = mine().filter(c => c.evaluation.length), c = cs.find(x => x.id === id) || cs[0]; if (!c) return toast("No course outline has marks yet.");
    const g = S.got[c.id] ||= {}, sug = feedItems().filter(i => i.type === "marks" && i.score != null && findCourse(B().courses, i.course)?.id === c.id), goal = g._goal || 75;
    sheet("Marks needed", "", `<select data-change="mcourse" aria-label="Course">${cs.map(x => `<option value="${esc(x.id)}" ${x === c ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>${sug.length ? `<p class="note" style="margin:0">From mail: ${sug.map(i => `${esc(i.title)}, ${i.score}${i.max ? " out of " + i.max : ""}`).join("; ")}</p>` : ""}<form id="mf" style="display:grid;gap:8px">${c.evaluation.map(([k, w]) => `<label class="field" style="grid-template-columns:1fr 110px;align-items:center">${esc(k)}, out of ${w}<input name="${esc(k)}" type="number" inputmode="decimal" min="0" max="${w}" step="0.25" value="${esc(g[k] ?? "")}" placeholder="–"></label>`).join("")}<label class="field"><span>Target <b id="gl"></b></span><input type="range" name="_goal" min="40" max="100" value="${goal}"></label></form><p class="answer" id="ma"></p>`);
    const f = $("#mf"), go = () => { for (const i of f.elements) if (i.name) i.value === "" ? delete g[i.name] : g[i.name] = i.name === "_goal" ? +i.value : Math.max(0, Math.min(+i.max, +i.value)); save("got"); const r = P.target(c.evaluation, g, g._goal); $("#gl").textContent = g._goal + "%"; $("#ma").textContent = !r.left ? `You have ${r.have} of ${r.total}, ${Math.round(r.have / r.total * 100)}%.` : r.need <= 0 ? `Already there, with ${r.left} marks still to play for.` : r.need > r.left ? `Out of reach now. The most you can end with is ${Math.round((r.have + r.left) / r.total * 100)}%.` : `You need ${Math.ceil(r.need * 4) / 4} of the remaining ${r.left} marks, about ${Math.round(r.pct)}%.`; };
    f.oninput = go; f.onsubmit = e => e.preventDefault(); go();
  },
  group() {
    const u = me(), ps = B().people, G = [["My study group", ps.filter(p => u.sg && p.div === u.div && p.sg === u.sg)], ["My CEE group", ps.filter(p => u.cee && p.cee === u.cee)], ["My elective group", ps.filter(p => u.el && p.el?.join() === u.el.join())], ...[...new Set(ps.map(p => p.div).filter(Boolean))].sort().map(d => ["Division " + d, ps.filter(p => p.div === d)])].filter(([, x]) => x.length);
    sheet("Mail a group", "Copies addresses for the To or Bcc line", `<ul class="list" style="background:var(--well)">${G.map(([n, x]) => { const m = x.filter(p => p.email && p !== u).map(p => p.email); return `<li><button class="doc" data-do="copy" data-a="${esc(m.join("; "))}"><span class="r">${m.length}</span><span><b>${esc(n)}</b><small>${x.length - m.length - (x.includes(u) ? 1 : 0) ? `${x.length - m.length - (x.includes(u) ? 1 : 0)} without an address` : "Copy addresses"}</small></span></button></li>`; }).join("")}</ul>`);
  },
  extra() { sheet("Add a class", "", `<form class="row" data-form="extra" style="display:grid;gap:10px"><label class="field">Subject<select name="course" data-change="exC">${mine().map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("")}</select></label><label class="field" ${mine()[0]?.sessions.length ? "" : "hidden"}>Session<select name="ses">${exSes(mine()[0])}</select></label><label class="field">Date<input type="date" name="date" required value="${sel}"></label><div class="row" style="flex-wrap:nowrap"><label class="field" style="flex:1">From<input type="time" name="start" required></label><label class="field" style="flex:1">To<input type="time" name="end" required></label></div><label class="field">Room<input name="room" maxlength="20"></label><button class="btn main">Add class</button></form>${S.extras.length ? `<h3>Added by you</h3><ul class="list" style="background:var(--well)">${S.extras.map((x, i) => `<li class="doc" style="grid-template-columns:1fr auto"><span><b>${esc(course(x.course).name)}</b><small>${short(x.date)}, ${t12(x.start)}${x.ses ? ", session " + esc(String(x.ses).replace("~", "")) : ""}</small></span><button class="x" data-do="xdrop" data-a="${i}" aria-label="Remove">×</button></li>`).join("")}</ul>` : ""}`); },
  ics() { const n = getPlan().list.filter(x => x.date >= today() && x.status !== "X").length; sheet("Calendar file", "", `<p>${pl(n, "class", "classes")} from today to ${short(B().term.classesEnd)}, with rooms, faculty and session topics. Open the file in Outlook, Google Calendar or your phone's calendar.</p><p class="soft">It's a snapshot. If the timetable changes, remove the old one and save again.</p><button class="btn main" data-do="icsSave">Save calendar file</button>`); },
  share() { sheet("Share with a batchmate", "", `<p>They open this dashboard, drop the file in, and pick their own name. Their timetable, elective and courses fill in.</p><p><b>In the file:</b> the batch list with emails and SAP IDs, timetables, electives, course plans and the calendar.</p><p><b>Left out:</b> your attendance, marks, files, links and mail.</p><p class="soft">It has ${B().people.length} people's details, so send it to batchmates only.</p><button class="btn main" data-do="shareSave">Save batch pack</button>`); },
  links() { const L = S.me.links || []; sheet("My links", "", `<ul class="list" style="background:var(--well)">${L.map((l, i) => `<li class="doc" style="grid-template-columns:1fr auto"><a href="${esc(l.u)}" target="_blank" rel="noopener"><b>${esc(l.n)}</b><small>${esc(l.u.replace(/^https?:\/\//, ""))}</small></a><button class="x" data-do="ldrop" data-a="${i}" aria-label="Remove ${esc(l.n)}">×</button></li>`).join("") || '<li class="doc" style="display:block">SAP portal, student portal, library, Teams. Save the ones you keep hunting for.</li>'}</ul><form data-form="link" style="display:grid;gap:8px"><input name="n" required maxlength="60" placeholder="Name, like SAP portal" aria-label="Name"><input name="u" type="url" required placeholder="https://" aria-label="Address"><button class="btn main">Save link</button></form>`); },
  claude() { const url = new URL("SETUP-WITH-CLAUDE.md", location.href).href, t = `Help me set up my College dashboard. Read the guide at ${url} first. Then ask me for the files you need (batch list, Broad Timetable, elective list, course outlines, academic calendar), read them, and give me back one courses file or pack I can drop into the dashboard. Tell me about anything in the files that looks wrong or doesn't match.`; sheet("Set up with Claude", "", `<p>Claude can read course outlines and scanned calendars that this page can't. It asks for your files and gives back one file to drop in here.</p><textarea rows="7" readonly aria-label="Prompt">${esc(t)}</textarea><button class="btn main" data-do="copy" data-a="${esc(t)}">Copy this for Claude</button>`); }
};

/* ---------- search ---------- */
function find() {
  const d = sheet("Search", "", `<input type="search" id="sq" placeholder="A person, file, course or tool" aria-label="Search everything" autocomplete="off"><ul class="list" id="sr" style="background:var(--well)"></ul>`), q = $("#sq");
  const go = () => {
    const v = q.value.trim(), w = norm(v).split(" "), hit = s => w.every(x => norm(s).includes(x)), li = (a, b, r, t, s) => `<li><button class="doc" data-do="${a}" data-a="${esc(b)}"><span class="r">${r}</span><span><b>${esc(t)}</b>${s ? `<small>${esc(s)}</small>` : ""}</span></button></li>`;
    $("#sr").innerHTML = !v ? "" : [...B().courses.filter(c => hit(c.name + " " + (c.aliases || []).join(" "))).slice(0, 3).map(c => li("course", c.id, `<span class="paper" style="--p:${paper(c.id)};margin:0"></span>`, c.name, "Course")), ...B().people.filter(p => matches(p, v)).slice(0, 7).map(p => li("person", uid(p), esc(p.roll || "?"), p.name, "")), ...docs.filter(x => hit(x.p)).slice(0, 6).map(x => li("doc", x.p, esc(ext(x.p)), docName(x.p), course(x.course || "").name || "File")), ...TOOLS.filter(([, n]) => hit(n)).map(([k, n]) => li("tool", k, "", n, "Tool"))].join("") || '<li class="doc" style="display:block">Nothing found.</li>';
  };
  q.oninput = go; q.onkeydown = e => { if (e.key === "Enter") $("#sr button", d)?.click(); }; q.focus();
}

/* ---------- bringing files in ---------- */
async function take(files, live) { // "live" is a report fetched from SAP just now
  const got = [], bad = [], notes = [], said = [];
  toast(`Reading ${pl(files.length, "file")}…`);
  const forFolder = [];
  for (const f of files) try { if (f.size > 2e7) throw Error("it's too big to be a timetable or batch list"); got.push({ name: f.name, ...await readFile(f.name, new Uint8Array(await f.arrayBuffer())) }); } catch (e) { if (S.sync?.secret && !setting() && !/\.json$/i.test(f.name)) forFolder.push(f); else bad.push(`${f.name}: ${e.message}`); }
  if (forFolder.length && !got.length && !bad.length) { toastEl.hidden = true; return addFiles({ files: forFolder }); } if (forFolder.length) bad.push(`${forFolder.map(f => f.name).join(", ")}: to keep in your folder, use Add files on the Files page`);
  for (const g of got.sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type))) {
    const d = g.data;
    if (g.type === "pack" || g.type === "batch") {
      const nb = g.type === "pack" ? d.batch : d; if (!Array.isArray(nb?.people) || !Array.isArray(nb.courses) || !nb.grids || !nb.term?.start) { bad.push(`${g.name}: this pack is damaged or from another app`); continue; }
      if (S.batch?.people.length && !confirm(d.state?.marks || d.state?.sap ? `Restore ${g.name}? It replaces everything here, including your attendance and marks.` : `Replace the batch data here with ${g.name}? Your attendance and marks stay.`)) continue;
      S.batch = { ...emptyBatch(), ...nb, calendar: nb.calendar || [], electives: nb.electives || [] };
      if (g.type === "pack") { S.me = { ...S.me, ...d.me }; if (d.state?.look) look.set(d.state.look), S.step = 0; for (const k of ["marks", "extras", "tasks", "got", "sap", "feed", "hide", "bin", "pins"]) if (d.state?.[k]) S[k] = k === "feed" ? cleanFeed(d.state[k]) : d.state[k]; }
      said.push(`${pl(nb.people.length, "person", "people")} and ${pl(nb.courses.length, "course")}`);
    }
    if (["courses", "people", "timetable", "electives"].includes(g.type)) {
      const r = addCourses(g, notes); r.bad ? bad.push(`${g.name}: ${r.bad}`) : said.push(r.said);
    }
    if (g.type === "attendance") { const p = me(); if (live && (!p?.sap || p.sap === d.sap)) S.me.sapAt = new Date().toISOString(); if (!d.rows.length) { notes.push(`SAP has no classes marked yet${d.session ? " for " + d.session : ""}. Your attendance here is unchanged.`); continue; } if (d.missing) notes.push(`${pl(d.missing, "row")} of the SAP report couldn't be read.`); if (!p && byId(d.sap)) S.me.who = uid(byId(d.sap)); if (p?.sap && d.sap && p.sap !== d.sap && !confirm(`This attendance report is for SAP ID ${d.sap}, not you. Use it anyway?`)) continue; S.sap = d; said.push(`${d.rows.length} classes from SAP`); }
    if (g.type === "sync") { if (S.sync?.secret !== d.secret) S.sync = d; if (phone) { S.dir = null; access = ""; put("dir"); } said.push("phone and PC sync"); }
    if (g.type === "mail") said.push(takeFeed(d) ? `${pl(d.items.length, "item")} from mail` : "mail items you already have");
  }
  if (!said.length && !bad.length && !notes.length) return toast("Nothing changed.");
  if (S.batch && !S.batch.term) S.batch.term = newTerm(today(), P.addDays(today(), 100));
  await save("batch", "me", "marks", "extras", "tasks", "got", "sap", "feed", "hide", "bin", "pins", "step", "sync"); navigator.storage?.persist?.(); useDocs(S.me.docs); people();
  if (got.length) { const a = got.some(g => g.type === "attendance") && me(); go(setting() ? "start" : a ? "attendance" : view === "setup" && got.some(g => g.type === "pack") ? "today" : view); }
  if (bad.length || notes.length) toastEl.hidden = true, sheet(bad.length ? "Some files didn't go in" : "Worth checking", "", `${said.length ? `<p>Added ${esc(said.join(", "))}.</p>` : ""}<ul style="display:grid;gap:8px">${[...bad, ...notes].map(x => `<li>${esc(x)}</li>`).join("")}</ul>`); else toast(`Added ${said.join(", ")}.`);
}
const people = () => { $("#plist2")?.remove(); if (!B()) return; const d = Object.assign(document.createElement("datalist"), { id: "plist2" }); d.innerHTML = B().people.map(p => `<option value="${esc(p.roll || p.sap || p.email)}">${esc(p.name)}</option>`).join(""); document.body.append(d); };
const who = v => { const q = norm(v); return B().people.find(p => q && [p.roll, p.sap, p.email].some(x => x && norm(x) === q)) || (x => x.length === 1 ? x[0] : null)(B().people.filter(p => q && matches(p, v))); };

/* ---------- moving around ---------- */
const TABS = [["today", "Today"], ["week", "Week"], ["people", "People"], ["files", "Files"], ["attendance", "Attendance"]], VIEWS = { today: todayView, week: weekView, people: peopleView, files: filesView, attendance: attendanceView, setup: setupView, start: startView };
function drawRail() {
  const r = $("#rail"), on = String(!setting()), i = TABS.findIndex(([k]) => k === view), nav = ([k, n], c = "") => `<button class="nav ${c}" data-do="go" data-a="${k}">${ICON[k]}<span>${n}</span></button>`;
  if (r.dataset.on !== on) { r.dataset.on = on; r.innerHTML = `<button class="logo" data-do="today" aria-label="Go to today">${ticketSvg()}</button>` + (on === "true" ? `<div class="tabs glass"><i class="glide"></i>${TABS.map(t => nav(t)).join("")}</div>${nav(["setup", "Settings"], "last")}<button class="look glass" data-do="find" aria-label="Search everything">${ICON.find}</button>` : ""); }
  for (const b of $$(".nav", r)) b.dataset.a === view ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current");
  r.classList.remove("tuck"); r.classList.toggle("none", i < 0); if (i >= 0) r.style.setProperty("--i", i);
}
function render() {
  if (setting()) view = "start"; else if (view === "start") { view = "today"; history.replaceState(null, "", "#today"); } plan = null; if (view !== "people") endPick();
  drawRail(); VIEWS[view]();
}
function go(v, push = true) {
  view = VIEWS[v] ? v : "today"; week0 = null; if (push && location.hash !== "#" + view) history.pushState(null, "", "#" + view);
  const f = () => { render(); scrollTo(0, 0); }, h = document.documentElement; if (look.calm() || !document.startViewTransition || document.hidden) return f();
  h.classList.add("paging"); const t = document.startViewTransition(f); t.ready.catch(() => { }); t.finished.catch(() => { }).finally(() => h.classList.remove("paging")); // a resize mid-way cancels it
}
// The floating bar on phones: shrinks to the current tab while you scroll down, and the highlight follows a finger slid along it.
{
  const r = $("#rail"), phone = matchMedia("(max-width:700px)"); let y0 = 0, x0 = null, slid = false;
  addEventListener("scroll", () => { const d = scrollY - y0; if (Math.abs(d) < 8) return; y0 = scrollY; r.classList.toggle("tuck", d > 0 && y0 > 120 && phone.matches && !r.classList.contains("none")); }, { passive: true });
  r.addEventListener("focusin", e => { if (e.target.matches(":focus-visible")) r.classList.remove("tuck"); });
  const at = x => { const t = $(".tabs", r).getBoundingClientRect(); return Math.max(0, Math.min(TABS.length - 1, (x - t.left) / t.width * TABS.length - .5)); };
  r.addEventListener("pointerdown", e => { slid = false; x0 = e.target.closest(".tabs") && phone.matches && !r.classList.contains("tuck") ? e.clientX : null; });
  r.addEventListener("pointermove", e => { if (x0 == null || !slid && Math.abs(e.clientX - x0) < 8) return; if (!slid) { slid = true; r.setPointerCapture(e.pointerId); r.classList.add("slide"); r.classList.remove("none"); } r.style.setProperty("--i", at(e.clientX)); });
  const end = e => { if (x0 == null) return; x0 = null; r.classList.remove("slide"); if (slid) e.type === "pointerup" ? (look.buzz(8), go(TABS[Math.round(at(e.clientX))][0])) : drawRail(); };
  r.addEventListener("pointerup", end); r.addEventListener("pointercancel", end);
  r.addEventListener("click", e => { if (slid) { slid = false; e.stopPropagation(); } }, true);
}
addEventListener("popstate", e => { $("#sheet").close(); if (S.step && e.state?.step) S.step = e.state.step; go(location.hash.slice(1) || "today", false); });

let installer = null; addEventListener("beforeinstallprompt", e => { e.preventDefault(); installer = e; if (view === "setup" || S.step === 4) render(); });
const DO = {
  go: a => { if (a === view && $("#rail").classList.contains("tuck")) return $("#rail").classList.remove("tuck"); $("#sheet").close(); go(a); }, today: () => { if (view !== "today") { sel = today(); return go("today"); } tape?.to(tapeDay(today())); }, day: a => tape.to(a),
  mark: (a, b) => mark(b, a), covered: a => covered(a), dueEdit: a => dueEdit(a), dueOff: a => { delete S.me.moved?.[a]; save("me"); $("#sheet").close(); render(); toast("Back to automatic."); }, covOff: a => { delete S.marks[a + "|cov"]; save("marks"); $("#sheet").close(); render(); toast("Back to automatic."); }, doc: a => openDoc(a), find, close: () => $("#sheet").close(), tool: (a, b) => { used[a] = (used[a] || 0) + 1; try { localStorage.toolUse = JSON.stringify(used); } catch { /* private window */ } TOOL[a](b.dataset.n); }, claude: () => TOOL.claude(),
  step: a => step(+a), finish, next: () => { if ($$("#view input[type=url]").some(i => !i.reportValidity())) return; S.step < 4 ? step(S.step + 1) : finish(); }, iAm: a => { S.me.who = a; save("me"); scrollTo(0, 0); render(); $("#view h1").focus({ preventScroll: true }); }, notMe: () => { delete S.me.who; save("me"); render(); $("#whoq")?.focus(); },
  course: (a, b) => morph(b.closest(".ticket,.mini"), () => courseSheet(a, b.dataset.n)), person: a => personSheet(a), sharePerson: a => sharePeople([a]), pickOn: () => { picking = true; drawPicks(); }, pickEnd: endPick, pickCopy: () => copy(cards([...picked]), copied(picked.size)), pickShare: () => sharePeople([...picked]), copy: a => copy(a, a.includes("@") ? `${pl(a.split("; ").length, "address", "addresses")} copied.` : "Copied."),
  addFiles: a => addFiles(a ? JSON.parse(a) : {}), setRead: a => { const d = docs.find(x => x.p === a); if (d) sheet("What is this file for?", docName(a), fileForm(d)); }, fileAuto: a => pinFile(a, null), replace: a => replaceFile(a), delFile: a => delFile(a),
  editSess: (a, b) => editSess(a, +b.dataset.n), sessReset: (a, b) => saveSess(a, +b.dataset.n, null), dropLine: (a, b) => b.closest("li").remove(), addLine: (a, b) => { $(".rlist", b.form).insertAdjacentHTML("beforeend", readLine("")); $(".rlist li:last-child input", b.form).focus(); }, sapGet, setLink, addLink: a => addLink(JSON.parse(a)), linkAny: () => sheet("Add a link", "Pick what it's for, then paste it", `<form class="upf" data-form="newLink"><div class="pick"><label class="field">Subject<select name="c" data-change="lkC" required><option value="">Choose a subject</option>${subjectOpts("")}</select></label>${readPick(null)}</div>${PASTE}</form>`), useLink: (a, b) => pinLink(a, JSON.parse(b.dataset.to)),
  linkOff: a => { if (S.pins[a]?.u && !confirm(`Remove the link “${S.pins[a].nm}”? You added it yourself, so it goes for good.`)) return; pinLink(a); }, jump: a => $("#" + a).scrollIntoView({ behavior: look.calm() ? "instant" : "smooth" }),
  ups: () => { sheet("Updates", "", '<div id="ups"></div>'); drawUps(); }, upClear,
  back: a => { if (a === "allP") { for (const k of undoP) delete S.marks[k]; undoP = []; save("marks"); render(); toastEl.hidden = true; return; } if (a === "ups") { S.me.cleared = (S.me.cleared || []).filter(k => !unclear.includes(k)); save("me"); toastEl.hidden = true; return $("#ups") && $("#sheet").open ? drawUps() : drawBell(); } const b = binned().find(x => x.id === a), open = $("#sheetTitle")?.textContent === "Bin" && $("#sheet").open; if (b) putBack(b); if (open) TOOL.bin(); },
  purge: a => { const L = binned().filter(b => a === "all" || b.id === a); if (!L.length || !confirm(a === "all" ? `Remove ${pl(L.length, "item")} for good? You can't get them back.` : "Remove this for good? You can't get it back.")) return; for (const b of L) { outOfBin(b); if (b.v) S.hide.push("gone " + b.v); } save("bin", "hide"); render(); TOOL.bin(); },
  upAgain: async a => { try { await store({ do: "again", id: a }); toast("Trying again. Give it about 5 minutes."); } catch (e) { toast(e.message); } await loadUps(true); },
  upDrop: async a => { const s = sending.findIndex(x => x.id === a); if (!confirm("Remove this from the upload list? A file that's already in OneDrive stays there.")) return; try { if (!a.startsWith("new")) await store({ do: "drop", id: a }); if (s >= 0) sending.splice(s, 1); S.ups = S.ups.filter(u => u.id !== a); await put("ups"); } catch (e) { toast(e.message); } fileRows(); },
  moreNext: () => { allNext = !allNext; drawNext(); }, seen: () => { S.me.fresh = 0; save("me"); }, drop: (a, btn) => { const [k, ...r] = a.split(":"), v = r.join(":"); if (k !== "file" && !confirm(`Remove “${btn?.closest("li")?.querySelector("b")?.innerText || "this"}” from Coming up? It goes to the bin, where you can bring it back.`)) return; const id = k === "task" ? toss("task", S.tasks.splice(+v, 1)[0]) : toss(k === "file" ? "file" : "item", k === "file" ? mailFiles().find(f => "file " + f.link + f.name === v) : S.feed.items.find(i => i.key === v), v); if (k !== "task") { S.hide = S.hide.filter(x => x !== "gone " + v); S.hide.push(v); } save("bin", "tasks", "hide"); render(); toast(k === "file" ? "Hidden." : "Moved to the bin.", id); },
  wk: a => { const base = week0; go("week", false); week0 = +a ? P.addDays(base, +a) : null; if (!+a) sel = tapeDay(today()); weekView(); }, pall: () => peopleRows(true),
  freeWith: a => TOOL.free(a), freeDrop: a => { circle = circle.filter(x => x !== a); if (!circle.length) circle = [S.me.who]; TOOL.free(); }, freeClear: () => { circle = [S.me.who]; TOOL.free(); }, addGroup: k => { const u = me(); for (const p of B().people) if (p[k] && p[k] === u[k] && (k !== "sg" || p.div === u.div) && !circle.includes(uid(p))) circle.push(uid(p)); TOOL.free(); },
  xdrop: a => { const id = toss("extra", S.extras.splice(+a, 1)[0]); save("extras", "bin"); render(); TOOL.extra(); toast("Moved to the bin.", id); }, ldrop: a => { const id = toss("link", S.me.links.splice(+a, 1)[0]); save("me", "bin"); TOOL.links(); toast("Moved to the bin.", id); },
  pick: () => $("#pick").click(), paste: async () => { try { const t = await navigator.clipboard.readText(); await take([new File([t], "From the Mail dashboard.json")]); } catch { toast("Couldn't read the clipboard. In the Mail dashboard, press Copy for College first."); } },
  connect: async () => { try { S.dir = await showDirectoryPicker({ id: "college", mode: "read" }); await save("dir"); await scan(); render(); toast(`Connected. ${pl(docs.length, "file")} found.`); } catch (e) { if (e.name !== "AbortError") toast("Couldn't open that folder: " + e.message); } },
  reconnect: async () => { if (await S.dir.requestPermission({ mode: "read" }) === "granted") { await scan(); render(); if ($("#ups") && $("#sheet").open) drawUps(); } },
  syncNow: async () => { await sync(); if (view === "setup") render(); toast(syncErr ? "Couldn't sync: " + syncErr + "." : "Your devices match."); },
  syncStop: () => { if (!confirm("Stop syncing on this device? Nothing is deleted. Changes here stay here until you choose the sync file again.")) return; S.sync = { off: 1 }; put("sync"); render(); },
  allP: () => { undoP = getPlan().list.filter(x => held(x) && !x.status).map(x => x.key); for (const k of undoP) S.marks[k] = "P"; save("marks"); render(); toast(`Marked ${pl(undoP.length, "class", "classes")} as attended.`, "allP"); },
  settle: (k, btn) => { S.marks[k] = btn.dataset.n; save("marks"); render(); },
  clash: () => copy(`Dear Sir/Madam,\n\nMy attendance in the SAP report doesn't match the classes below. Could you please check them?\n\n${getPlan().list.filter(x => x.conflict).map(x => `- ${course(x.course).name}, ${short(x.date)}, ${t12(x.start)}: ${x.mark === "X" ? "this class wasn't held" : x.mark === "P" ? "I was present" : "I was absent"}; the report shows ${x.sap === "P" ? "present" : "absent"}`).join("\n")}\n\n${me().name}\n${me().roll}, SAP ID ${me().sap}`, "Message copied."),
  icsSave: () => download("classes.ics", P.ics(getPlan().list.filter(x => x.date >= today()), B().courses, me()), "text/calendar"),
  shareSave: () => download(`${B().term.name} batch pack.json`, JSON.stringify({ ...B(), v: 1, kind: "batch" })),
  backup: () => download(`College dashboard ${today()}.json`, JSON.stringify({ v: 1, kind: "pack", batch: S.batch, me: S.me, state: { marks: S.marks, extras: S.extras, tasks: S.tasks, got: S.got, sap: S.sap, feed: S.feed, hide: S.hide, bin: S.bin, pins: S.pins, look: look.v } })),
  wipe: async () => { if (!confirm("Erase your timetable, attendance, marks and batch data from this browser? This can't be undone. Files in your folder aren't touched.")) return; S.sync = null; await tx("readwrite", s => s.clear()); localStorage.removeItem("look"); location.hash = ""; location.reload(); },
  install: async () => { await installer.prompt(); installer = null; render(); }
};
document.addEventListener("click", e => { const b = e.target.closest("[data-do]"); if (b?.tagName === "BUTTON" && b.parentElement.closest("summary")) e.preventDefault(); /* a button on a row doesn't open it */ if (b) DO[b.dataset.do]?.(b.dataset.a, b); else if (e.target === $("#sheet")) $("#sheet").close(); });
document.addEventListener("submit", e => {
  const k = e.target.dataset.form; if (!k) return; e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
  if (k === "up") return void upload();
  if (k === "fp") { const r = readOf(f.c, f), p = e.target.dataset.p, n = matchSub(p.split("/")[0], f.kn), to = f.k === "+" ? n && "/" + n : f.k; if (!r) return void toast("Type the new reading’s name."); if (f.k === "+" && !n) return void toast("Type the new folder’s name."); return void (to && to !== curFolder(p) ? moveFile(p, to, { c: f.c, ...r }) : pinFile(p, { c: f.c, ...r })); }
  if (k === "cov") { const key = e.target.dataset.a, x = getPlan().list.find(y => y.key === key); if (!x) return; if (+f.k === x.plan && !f.go && !x.ses) delete S.marks[key + "|cov"]; else S.marks[key + "|cov"] = f.k + (f.go ? "~" : ""); /* the same as the outline's order: nothing to keep */ save("marks"); $("#sheet").close(); render(); return void toast("Saved."); }
  if (k === "due") {
    const id = e.target.dataset.a, x = dated().find(y => y.edit === id); if (!x || !/^\d{4}-\d\d-\d\d$/.test(f.date)) return toast("Choose a date.");
    if (id.startsWith("task:")) { const t = S.tasks[+id.slice(5)]; t.date = f.date; if (f.time) t.start = f.time; else delete t.start; save("tasks"); }
    else { const from = x.was ?? (x.date || ""), m = (S.me.moved ||= {}); if (f.date === from && (!f.time || f.time === x.start && !m[id]?.start)) delete m[id]; else m[id] = { from, date: f.date, ...(f.time && { start: f.time }) }; save("me"); }
    $("#sheet").close(); render(); return void toast("Saved.");
  }
  if (k === "sess") return void saveSess(e.target.dataset.a, +e.target.dataset.n, new FormData(e.target).getAll("r"));
  if (k === "lk") { const r = readOf(f.c, f); return void (r ? pinLink(e.target.dataset.k, { c: f.c, ...r }) : toast("Type the new reading’s name.")); }
  if (k === "newLink") { const to = e.target.dataset.to, r = !to && readOf(f.c, f), a = to ? JSON.parse(to) : r && { c: f.c, ...r, t: r.t || f.nm.trim() }, u = unwrap(f.u); if (!a) return toast("Type the new reading’s name."); if (!a.t) return toast("Give the link a name, or pick its reading."); if (!HTTPS.test(u)) return toast("That address should start with https://"); const key = P.linkKey({ link: u, name: a.t }), had = linkList().some(l => l.key === key && !l.own); return void pinLink(key, { ...a, ...(had ? {} : { u, nm: f.nm.trim() || a.t, at: new Date().toISOString() }) }); }
  if (k === "task") { S.tasks.push({ title: f.title.trim(), date: f.date }); save("tasks"); drawNext(); drawDay(); }
  if (k === "extra") { if (f.end <= f.start) return toast("The class has to end after it starts."); if (!/^\d+$/.test(f.ses || "")) delete f.ses; S.extras.push({ ...f, faculty: P.week(B(), me()).find(c => c.course === f.course)?.faculty || "" }); save("extras"); $("#sheet").close(); sel = tapeDay(f.date); render(); toast("Class added."); }
  if (k === "link") { if (!/^https?:\/\//.test(f.u)) return toast("Links start with https://"); (S.me.links ||= []).push(f); save("me"); TOOL.links(); }
  if (k === "freeAdd") { const p = who(f.who); p ? TOOL.free(uid(p)) : toast("Pick one person. Try a roll number."); }
  if (k === "addMe") { const name = f.name.trim(), roll = f.roll.trim().toUpperCase(); if (!norm(name)) return toast("Type your name."); const n = { sap: "", roll, name, div: roll.replace(/-?\d+$/, ""), sg: "", cee: "", email: "", prog: "" }; if (!B().people.some(p => uid(p) === uid(n))) B().people.push(n); save("batch"); people(); DO.iAm(uid(n)); }
  if (k === "who") { const p = who(f.who); if (!p) return toast("No single match. Use your roll number or SAP ID."); S.me.who = uid(p); save("me"); sel = today(); go("today"); toast(`Hello, ${p.name.split(" ")[0]}.`); }
});
document.addEventListener("change", e => {
  if (e.target.matches("[data-look]")) { look.set({ [e.target.name]: e.target.value }); look.buzz(10); const x = $("#sample"); if (x) x.innerHTML = sample(); return; }
  const k = e.target.dataset.change, v = e.target.value; if (!k) return;
  if (k === "myDiv" || k === "myEl") { const p = me(); if (k === "myDiv") p.div = v; else if (v) p.el = v.split(" "); else delete p.el; S.me.who = uid(p); save("batch", "me"); render(); $(`[data-change=${k}]`).focus(); return; }
  if (k === "exC") { const f = e.target.form, c = course(v); f.ses.innerHTML = exSes(c); f.ses.parentNode.hidden = !c.sessions.length; return; }
  if (k === "fk") { const n = e.target.form.kn; n.parentNode.hidden = !(n.required = v === "+"); if (v === "+") n.focus(); return; }
  if (k === "weekOf") { weekOf = v; weekView(); } if (k === "pdiv") { pf.div = v; peopleRows(); } if (k === "pel") { pf.el = v; peopleRows(); } if (k === "fc") { ff.c = v; fileRows(); } if (k === "mcourse") TOOL.marks(v); if (k === "lkC" || k === "ses") { const f = e.target.form, c = f.c.value && f.c.value !== "-" && course(f.c.value); if (k === "lkC") f.s.innerHTML = sesOpts(c); f.r.innerHTML = readsIn(c, f.s.value); pickSync(f, c); } if (k === "rd") nrShow(e.target.form);
  if (k === "odWeb" || k === "mail") { if (v && !/^https:\/\//.test(v)) return toast("That address should start with https://"); S.me[k] = v.trim().replace(/\/+$/, ""); save("me"); toast("Saved."); }
  if (k === "min") { S.me.min = Math.min(100, Math.max(1, +v || 80)); save("me"); toast("Saved."); }
});
document.addEventListener("toggle", e => { const d = e.target; if (d.matches?.(".fromMail details")) ff.open = d.open ? d.dataset.k : ff.open === d.dataset.k ? "" : ff.open; }, true);
$("#pick").onchange = e => { const f = [...e.target.files]; e.target.value = ""; if (f.length) take(f); };
addEventListener("dragover", e => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); document.body.classList.add("over"); } });
addEventListener("dragleave", e => { if (!e.relatedTarget) document.body.classList.remove("over"); });
addEventListener("drop", e => { document.body.classList.remove("over"); if (!e.dataTransfer?.files.length) return; e.preventDefault(); take([...e.dataTransfer.files]); });
addEventListener("keydown", e => { if (setting()) return; if (e.key === "Escape" && picking && !$("#sheet").open) return endPick(); const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName); if ((e.key === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !typing)) { e.preventDefault(); find(); } else if (view === "today" && !typing && !$("#sheet").open && document.activeElement !== $("#tape") && /^Arrow(Left|Right)$/.test(e.key)) $("#tape").dispatchEvent(new KeyboardEvent("keydown", { key: e.key })); });

/* ---------- start ---------- */
history.scrollRestoration = "manual";
let lastDay = today();
const found = () => JSON.stringify([access, S.feed?.at, S.me.docs, S.od]);
async function refresh() { if (document.hidden) return void sync(); if (setting()) return; const was = found(); await scan(); await sync(); await loadUps(); if (!S.me.since) { S.me.since = new Date().toISOString(); save("me"); } if (today() !== lastDay) { lastDay = sel = today(); render(); } else if (found() !== was) render(); else if (view === "today") { drawBell(); if (sel === today()) $("#dayS").textContent = summary(sel); } }
(async () => {
  for (const k of Object.keys(S)) { const v = await tx("readonly", s => s.get(k)).catch(() => undefined); if (v !== undefined) S[k] = v; }
  // On your own machine, a pack in private/ loads by itself the first time.
  if (!S.batch && ["localhost", "127.0.0.1"].includes(location.hostname)) try { const r = await fetch("private/my.pack.json"); if (r.ok) { const p = await r.json(); S.batch = p.batch; S.me = p.me; if (p.state?.feed) S.feed = cleanFeed(p.state.feed); await save("batch", "me", "feed"); } } catch { }
  if (S.dir) access = await S.dir.queryPermission({ mode: "read" }).catch(() => "");
  useDocs(S.me.docs); people(); view = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : look.v.open; render();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => { });
  // Files shared to the installed app from the phone's share menu
  if (new URLSearchParams(location.search).has("shared")) { history.replaceState(null, "", location.pathname + location.hash); const c = await caches.open("inbox"), fs = []; for (const k of await c.keys()) { const r = await c.match(k); fs.push(new File([await r.blob()], decodeURIComponent(r.headers.get("x-name") || "shared"))); await c.delete(k); } if (fs.length) take(fs); }
  document.addEventListener("visibilitychange", refresh); $("#sheet").addEventListener("close", syncSoon); setInterval(refresh, 6e4); refresh();
})();
