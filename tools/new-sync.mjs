// Makes the file that pairs a person's devices:  node tools/new-sync.mjs <project url> <publishable key> <file to write>
// Then run the line it prints in your Supabase project. The file holds the key to the data, so never share or commit it.
import fs from "fs"; import { cleanSync, nameOf } from "../lib/sync.js";
const [url, key, file] = process.argv.slice(2); if (!file) throw "Usage: node tools/new-sync.mjs <project url> <publishable key> <file to write>";
const c = cleanSync({ url, key, secret: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url") });
fs.writeFileSync(file, JSON.stringify({ kind: "sync", v: 1, ...c }, null, 1), { flag: "wx" });
console.log(`insert into private.sync (id) values ('${await nameOf(c.secret)}');`);
