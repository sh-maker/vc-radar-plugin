// Builds skills/vc-radar/dashboard.html: the template with src/core.js and src/ui.js inlined.
// The data placeholder (__RADAR_DATA__) stays; render.py (or Claude) fills it per run.
import { readFileSync, writeFileSync } from "node:fs";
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
console.log("built skills/vc-radar/dashboard.html (" + html.length + " bytes)");
