// Supabase function "up": holds a file until the OneDrive flow has saved it, then deletes it. Deploy with JWT checking off, because it checks its own long random names.
import { createClient } from "npm:@supabase/supabase-js@2";
const env = (k: string) => Deno.env.get(k)!, db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY")), box = db.storage.from("inbox"), table = () => db.from("uploads"), files = () => db.from("files"), links = () => db.from("links");
const MAX = 50 * 1024 * 1024, HEX = /^[0-9a-f]{64}$/, ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/, ago = (days: number) => new Date(Date.now() - days * 864e5).toISOString();
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, apikey", "access-control-allow-methods": "GET, POST, OPTIONS" };
const json = (x: unknown, status = 200) => Response.json(x, { status, headers: cors }), no = (why: string, status = 400) => json({ error: why }, status);
const xml = (s: unknown) => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const goodPath = (p: unknown) => typeof p === "string" && p.length < 300 && /^[^/]+(\/[^/]+){1,2}$/.test(p) && !/["*:<>?\\|#%\x00-\x1f]|\.\.|^[\s.]|[\s.]$|[\s.]\/|\/[\s.]|\s\s/.test(p);
const to64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, ""); // the key the list flow makes: path|size
const un64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0))); // URL-safe base64, as the flows send it
const must = async (q: any) => { const { data, error } = await q; if (error) throw error; return data; };

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try { return req.method === "POST" ? await app(await req.json()) : await flow(new URL(req.url).searchParams); }
  catch (e) { console.error(e); return no("The store had a problem. Try again.", 500); }
});

// The College app: new (get a link to upload to; rep overwrites the file at that path), del (delete a file OneDrive has listed), move (to another folder of its course), sent (it's all there), list, again, drop
async function app(b: any) {
  if (!HEX.test(b?.i) || !await must(db.rpc("up_owner", { i: b.i, f: null }))) return no("This device isn't paired.", 403);
  const mine = (cols: string) => table().select(cols).eq("owner", b.i);
  // 15 waiting at most, and one change at a time to a file: the reason it can't go now, or ""
  const busy = async (same: (u: any) => boolean, why = "This file is already being changed.") => { const w = await must(mine("path, st").in("st", ["new", "sent"])); return w.length >= 15 ? "15 files are already waiting. Let those finish first." : w.some(same) ? why : ""; };
  if (b.do === "new") {
    if (!goodPath(b.path) || !Number.isSafeInteger(b.size) || b.size < 1 || b.size > MAX) return no("That file's name or size can't be used.");
    const why = await busy((u: any) => u.st === "sent" && u.path.toLowerCase() === b.path.toLowerCase(), "A file with this name is already on its way."); if (why) return no(why);
    const { id } = await must(table().insert({ owner: b.i, path: b.path, size: b.size, rep: b.rep === true }).select("id").single()); return json({ id, url: (await must(box.createSignedUploadUrl(id))).signedUrl });
  }
  // Only a file the OneDrive list has, at the size it has there, so a file changed since can't be deleted by mistake.
  if (b.do === "del") {
    const had = typeof b.path === "string" && await must(files().select("path, size").eq("owner", b.i).eq("path", b.path).maybeSingle()); if (!had) return no("OneDrive hasn't listed this file yet. Try again in about 15 minutes.");
    const why = await busy((u: any) => u.path === b.path); if (why) return no(why);
    await must(table().insert({ owner: b.i, path: had.path, size: had.size, del: true, st: "sent" })); return json({ ok: true });
  }
  // Move: the same file name, in another folder of the same course, and nothing listed there with that name yet.
  if (b.do === "move") {
    const from = typeof b.path === "string" ? b.path.split("/") : [], to = typeof b.to === "string" ? b.to.split("/") : [];
    if (!goodPath(b.to) || to[0] !== from[0] || to.at(-1) !== from.at(-1)) return no("A file moves only to another folder of its own course.");
    const had = await must(files().select("path, size").eq("owner", b.i).eq("path", b.path).maybeSingle()); if (!had) return no("OneDrive hasn't listed this file yet. Try again in about 15 minutes.");
    if (await must(files().select("path").eq("owner", b.i).ilike("path", b.to.replace(/[%_\\]/g, "\\$&")).maybeSingle())) return no("A file with this name is already in that folder.");
    const why = await busy((u: any) => u.path === b.path); if (why) return no(why);
    await must(table().insert({ owner: b.i, path: had.path, size: had.size, mv: b.to, st: "sent" })); return json({ ok: true });
  }
  if (b.do === "links") return json(await must(links().select("url, name, course, mail, at, seen").eq("owner", b.i).order("at", { ascending: false }).limit(500)));
  if (b.do === "files") return json(await must(files().select("path, size, at").eq("owner", b.i).order("path")));
  if (b.do === "list") return json(await must(mine("id, path, size, st, why, at, del, mv").order("at", { ascending: false }).limit(50)));
  if (!ID.test(b.id)) return no("Unknown file."); const u = await must(mine("*").eq("id", b.id).maybeSingle()); if (!u) return no("That file is gone.", 404);
  if (b.do === "sent" || b.do === "again") {
    if (u.st === "done") return json({ ok: true }); const o = (await must(box.list("", { search: u.id, limit: 1 })))[0]; if (o?.name !== u.id || o.metadata?.size !== u.size) return no("The file didn't arrive whole. Upload it again.");
    await must(table().update({ st: "sent", tries: 0, why: null }).eq("id", u.id)); return json({ ok: true });
  }
  if (b.do === "drop") { await must(box.remove([u.id])); await must(table().delete().eq("id", u.id)); return json({ ok: true }); }
  return no("Unknown request.");
}

// A link from the link flow: URL-safe base64 of {u, a (the text it shows), s (the mail's subject), c (course, or empty), at}. Only what College shows is kept.
function linkOf(ml: string, owner: string) {
  if (!/^[\w-]{8,4000}$/.test(ml)) throw new Error("bad link");
  const x = JSON.parse(un64(ml)), s = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const url = s(x.u, 2000), shown = s(x.a, 200), mail = s(x.s, 200), at = new Date(x.at); if (!/^https:\/\//.test(url) || isNaN(+at)) throw new Error("bad link");
  // A link that shows only its address gets the mail's subject and the end of the address, until the Mail dashboard names it better.
  const name = shown.length > 1 && !/^https?:/i.test(shown) ? shown : `${mail || "Link"} (${url.replace(/[?#].*/, "").split("/").filter(Boolean).at(-1)})`;
  return { owner, url, name, course: s(x.c, 120), mail, at: at.toISOString() };
}

// The OneDrive flow. It reads a list in RSS form, because that's the one web reader the college's Power Automate plan has. It reports back the same way.
async function flow(q: URLSearchParams) {
  const f = q.get("f") || "", owner = HEX.test(f) && await must(db.rpc("up_owner", { i: null, f })); if (!owner) return no("Not allowed.", 403);
  const id = q.get("ok") || q.get("no"), add = q.get("add"), gone = q.get("gone"), ml = q.get("ml"); let items: any[] = [];
  // What's in OneDrive: the flow asks for the list it sent before (have), then reports only the differences. A key is the file's path, then | and its size, all in URL-safe base64, because the web reader undoes %20 and the like on the way.
  // ponytail: the store answers with 1,000 rows at most. Past that, files are sent again each time, which changes nothing.
  // Is a file with this name and size already anywhere in this folder? has = URL-safe base64 of folder|name|size. One item back means yes.
  if (q.has("has")) {
    const [, dir, name, size] = /^([^|]*)\|([^|]+)\|(\d{1,12})$/.exec(un64(q.get("has") || "")) || [];
    const there = dir && name && (await must(files().select("path").eq("owner", owner).eq("size", +size))).some((x: any) => { const p = x.path.toLowerCase(); return p.startsWith(dir.toLowerCase() + "/") && p.endsWith("/" + name.toLowerCase()); });
    if (there) items = [{ id: "has", path: "file", url: "https://example.com/", size, at: new Date().toISOString() }];
  } else if (q.has("have")) items = (await must(files().select("key, at").eq("owner", owner).order("path"))).map((x: any) => ({ id: x.key, path: "file", url: "https://example.com/", size: 0, at: x.at }));
  else if (ml) await must(links().upsert(linkOf(ml, owner)));
  else if (gone) await must(files().delete().eq("owner", owner).eq("key", gone));
  else if (add) {
    if (!/^[\w-]{4,2000}$/.test(add)) return no("That path can't be used.");
    const text = un64(add), [, path, size] = /^([^|]+)\|(\d{1,12})$/.exec(text) || []; if (!path || path.length > 400 || /[\x00-\x1f]|^\/|(^|\/)\.\.?(\/|$)/.test(path)) return no("That path can't be used.");
    await must(files().upsert({ owner, path, key: add, size: +size, at: new Date().toISOString() }));
  } else if (id) {
    const u = ID.test(id) && await must(table().select("*").eq("id", id).eq("owner", owner).eq("st", "sent").maybeSingle()), taken = q.get("why") === "taken";
    if (u && q.get("ok") && q.get("size") === String(u.size)) { await must(table().update({ st: "done", why: null, at: new Date().toISOString() }).eq("id", u.id)); if (u.del) await must(files().delete().eq("owner", owner).eq("path", u.path)); else if (u.mv) { await must(files().delete().eq("owner", owner).eq("path", u.mv)); await must(files().update({ path: u.mv, key: to64(u.mv + "|" + u.size) }).eq("owner", owner).eq("path", u.path)); } else await must(box.remove([u.id])); }
    else if (u) { const changed = q.get("why") === "changed", locked = q.get("why") === "locked", stop = taken || changed || u.tries >= (locked ? 24 : 4); /* an open file is tried for about 2 hours */ await must(table().update({ tries: u.tries + 1, why: changed ? `The file changed in OneDrive, so it wasn't ${u.mv ? "moved" : "deleted"}.` : taken ? "A different file with this name is already in that folder." : locked ? "It's open somewhere (PowerPoint, Word or OneDrive online), so OneDrive can't replace it yet. Close it and College tries again." : u.del ? "OneDrive didn't delete it." : u.mv ? "OneDrive didn't move it." : "OneDrive didn't take it.", st: stop ? "failed" : "sent" }).eq("id", u.id)); }
  } else {
    await must(links().delete().lt("at", ago(150)));
    const old = await must(table().delete().or(`and(st.eq.new,at.lt.${ago(1)}),and(st.in.(done,failed),at.lt.${ago(14)})`).select("id")); if (old.length) await must(box.remove(old.map((o: any) => o.id)));
    const waiting = await must(table().select("*").eq("owner", owner).eq("st", "sent").order("at").limit(10));
    items = await Promise.all(waiting.map(async (u: any) => ({ ...u, url: u.del ? "https://example.com/" : u.mv ? "https://example.com/#" + encodeURIComponent(u.mv) : (await box.createSignedUrl(u.id, 3600)).data?.signedUrl })));
  }
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>College uploads</title><link>https://example.com/</link><description>Files waiting for OneDrive</description>${items.filter(u => u.url).map(u => `<item><guid isPermaLink="false">${xml(u.id)}</guid><title>${xml(u.path)}</title><link>${xml(u.url)}</link><description>${u.size}</description>${u.rep ? "<category>replace</category>" : ""}${u.del ? "<category>delete</category>" : ""}${u.mv ? "<category>move</category>" : ""}<pubDate>${new Date(u.at).toUTCString()}</pubDate></item>`).join("")}</channel></rss>`, { headers: { "content-type": "application/rss+xml; charset=utf-8", "cache-control": "no-store" } });
}
