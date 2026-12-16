// Phone and PC sync. Everything is locked here, on the device; the store (tools/sync.sql) only holds unreadable text under a long random name.
import { findCourse, uid } from "./parse.js";
const b64 = u => { let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); }, un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const sha = t => crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)), keyOf = async secret => crypto.subtle.importKey("raw", await sha("key " + secret), "AES-GCM", false, ["encrypt", "decrypt"]);
export const nameOf = async (secret, what = "name") => [...new Uint8Array(await sha(what + " " + secret))].map(b => b.toString(16).padStart(2, "0")).join("");
export async function lock(secret, text) { const iv = crypto.getRandomValues(new Uint8Array(12)); return b64(iv) + "." + b64(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyOf(secret), new TextEncoder().encode(text)))); }
export async function unlock(secret, t) { const [iv, d] = t.split(".").map(un64); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await keyOf(secret), d)); }
export async function ask(c, fn, body) {
  const r = await fetch(`${c.url}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: c.key, "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw Error(`the store answered ${r.status}`); return r.json();
}
// The small file that pairs a device. It holds the key, so it stays in your own folder.
export function cleanSync(j) {
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(j?.url) || !/^[\w.-]{20,400}$/.test(j.key) || !/^[\w-]{43}$/.test(j.secret)) throw Error("This sync file is damaged.");
  return { url: j.url, key: j.key, secret: j.secret };
}

/* ---------- combining two devices ---------- */
const obj = x => x && typeof x === "object" && !Array.isArray(x);
const flat = v => JSON.stringify(v ?? null, (_, x) => obj(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, x[k]])) : x);
export const same = (a, b) => flat(a) === flat(b);
// "base" is what both devices last agreed on. A change on one side wins over no change; if both changed, lists and groups are combined and a single value stays as it is here.
export function merge(base, mine, theirs) {
  if (same(mine, theirs) || same(theirs, base)) return mine; if (same(mine, base)) return theirs;
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    const set = x => new Set((Array.isArray(x) ? x : []).map(flat)), b = set(base), m = set(mine), t = set(theirs);
    return [...mine.filter(x => t.has(flat(x)) || !b.has(flat(x))), ...theirs.filter(x => !m.has(flat(x)) && !b.has(flat(x)))];
  }
  if (obj(mine) && obj(theirs)) { const out = {}; for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) { const v = merge(obj(base) ? base[k] : undefined, mine[k], theirs[k]); if (v !== undefined) out[k] = v; } return out; }
  return mine ?? theirs;
}
export const SHARED = ["me", "marks", "extras", "tasks", "got", "sap", "feed", "hide", "bin", "pins"];
export const planOf = b => ({ term: b.term, calendar: b.calendar, courses: b.courses, grids: b.grids, electives: b.electives }); // not b.people: other people's details stay on the device
const whole = (b, m, t, newer) => same(t, b) ? m : same(m, b) || newer(t, m) ? t : m, fuller = (t, m) => flat(t).length > flat(m).length; // a timetable, report or file list is never mixed from two
// A course can have a different id on each device, from before and after its outline was added. Marks move to the ids of the list that's kept.
export const renamer = (old, now) => k => { const o = old?.find(c => c.id === k), c = o && findCourse(now || [], o.name); return c ? c.id : k; };
export const renamed = (x, id) => ({ ...x, marks: Object.fromEntries(Object.entries(x.marks || {}).map(([k, v]) => { const a = k.split("|"); if (a[2]) a[2] = id(a[2]); return [a.join("|"), v]; })), got: Object.fromEntries(Object.entries(x.got || {}).map(([k, v]) => [id(k), v])), extras: (x.extras || []).map(e => ({ ...e, course: id(e.course) })), pins: Object.fromEntries(Object.entries(x.pins || {}).map(([k, v]) => [k, { ...v, c: id(v.c) }])) });
const withEl = (p, id) => p?.el ? { ...p, el: [id(p.el[0]), p.el[1]] } : p;
export function mergeAll(base, mine, theirs) {
  const plan = whole(base?.plan, mine.plan, theirs.plan, fuller), fix = x => { if (!x?.plan || same(x.plan.courses, plan.courses)) return x || {}; const id = renamer(x.plan.courses, plan.courses); return { ...renamed(x, id), self: withEl(x.self, id) }; };
  const b = fix(base); mine = fix(mine); theirs = fix({ ...base, ...theirs }); const out = Object.fromEntries(SHARED.map(k => [k, merge(b[k], mine[k], theirs[k])]));
  out.sap = whole(b.sap, mine.sap, theirs.sap, (t, m) => (t?.rows?.length || 0) > (m?.rows?.length || 0)); out.feed = whole(null, mine.feed, theirs.feed, (t, m) => (t?.at || "") > (m?.at || "")); out.docs = whole(b.docs, mine.docs, theirs.docs, () => false);
  out.plan = plan; out.self = whole(b.self, mine.self, theirs.self, fuller); if (out.self) out.me = { ...out.me, who: uid(out.self) };
  return out;
}
// Puts the shared timetable, courses and your own entry into this device's batch. Everyone else in it stays.
export function takePlan(b, was, { plan, self }) {
  const id = renamer(b.courses, plan.courses), at = b.people.find(p => uid(p) === uid(self)) || was;
  return { ...b, ...plan, people: b.people.map(p => p === at ? self : withEl(p, id)) };
}
