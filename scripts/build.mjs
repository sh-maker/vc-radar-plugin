// Builds skills/vc-radar/dashboard.html: the template with src/core.js and src/ui.js inlined.
// The data placeholder (__RADAR_DATA__) stays; render.py (or Claude) fills it per run.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const safe = (js) => js.replace(/<\/script/gi, "<\\/script"); // a script body must never close early

let html = read("src/dashboard.template.html");
for (const [mark, file] of [["/*__RADAR_CORE__*/", "src/core.js"], ["/*__RADAR_UI__*/", "src/ui.js"]]) {
  if (!html.includes(mark)) throw new Error("template is missing " + mark);
  html = html.split(mark).join(safe(read(file)));
}
writeFileSync(join(ROOT, "skills/vc-radar/dashboard.html"), html);
// A copy of core.js beside render.py, so the CSV step still works when the skill folder is used on its own.
writeFileSync(join(ROOT, "skills/vc-radar/core.cjs"), read("src/core.js"));
// The design lock: fingerprints of the master template and engine (line endings normalised, so a Windows checkout
// matches). render.py refuses to build a dashboard from a template that no longer matches, so an edited copy of
// the template, or of any output, can never change the design of later searches.
const sha = (p) => createHash("sha256").update(read(p).replace(/\r\n/g, "\n"), "utf8").digest("hex");
const version = JSON.parse(read(".claude-plugin/plugin.json")).version;
writeFileSync(join(ROOT, "skills/vc-radar/template.lock.json"), JSON.stringify({
  version, note: "Written by npm run build. Do not edit: render.py checks these fingerprints before every dashboard.",
  files: { "dashboard.html": sha("skills/vc-radar/dashboard.html"), "core.cjs": sha("skills/vc-radar/core.cjs") }
}, null, 2) + "\n");
console.log("built skills/vc-radar/dashboard.html (" + html.length + " bytes)");
