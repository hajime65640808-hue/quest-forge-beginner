import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
const root = path.resolve(new URL("..", import.meta.url).pathname);
const required = ["index.html","styles.css","app.js","cloud.js","service-worker.js","manifest.webmanifest","api/ai.js","api/config.js","supabase/schema.sql"];
let failed = false;
for (const file of required) {
  if (!fs.existsSync(path.join(root,file))) { console.error(`MISSING ${file}`); failed = true; }
}
for (const file of ["app.js","cloud.js","service-worker.js","api/ai.js","api/config.js","server-push.js","api/push/morning.js","api/push/evening.js"]) {
  try { execFileSync(process.execPath,["--check",path.join(root,file)],{stdio:"pipe"}); console.log(`OK ${file}`); }
  catch (error) { console.error(`SYNTAX ERROR ${file}\n${error.stderr?.toString()||error.message}`); failed=true; }
}
const html=fs.readFileSync(path.join(root,"index.html"),"utf8");
for (const id of ["auth-dialog","cloud-status","notification-settings-form","push-status"]) {
  if (!html.includes(`id=\"${id}\"`)) { console.error(`MISSING HTML ID ${id}`); failed=true; }
}
if (failed) process.exit(1);
console.log("QUEST FORGE 3 project checks passed.");
