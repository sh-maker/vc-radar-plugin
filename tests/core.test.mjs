// node --test "tests/*.test.mjs"
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const C = require("../src/core.js");

const brief = { sector: "Healthcare", oneliner: "AI scribe and EMR for clinics", stage: "Pre-seed",
  investors_from: "India", lead: "Need a lead" };
const deal = (o) => Object.assign({ company: "X", month: "2026-10", link: "https://news.example.com/x", round: "Seed",
  role: "participant", description: "", sector: "" }, o);

test("generic words like 'ai' are not a sector match", () => {
  const inv = { name: "F", hq_country: "India", deals: [deal({ description: "AI for payments", sector: "Fintech" })] };
  const p = C.prepare({ version: 1, brief, investors: [inv] }, "2026-12-08");
  assert.equal(p.investors[0].reasons.find((r) => r.label === "Sector of recent deals").points, 0);
});

test("sector and stage shares use the deals found", () => {
  const inv = { name: "H", hq_country: "India", deals: [deal({ description: "clinic EMR", round: "Pre-seed", role: "lead" })] };
  const r = C.prepare({ version: 1, brief, investors: [inv] }, "2026-12-08").investors[0].reasons;
  assert.equal(r.find((x) => x.label === "Sector of recent deals").points, 15);
  assert.equal(r.find((x) => x.label === "Stage of recent deals").points, 15);
});

test("a sourced new fund counts as recent activity", () => {
  const inv = { name: "N", deals: [deal({ month: "2024-06" })], new_fund: { month: "2026-09", link: "https://news.example.com/fund" } };
  assert.equal(C.prepare({ version: 1, brief, investors: [inv] }, "2026-12-08").investors[0].status, "ACTIVE");
});

test("items without a link or month are dropped", () => {
  const p = C.prepare({ version: 1, brief, companies: [{ name: "A", month: "2026", link: "https://x.example.com" }] }, "2026-12-08");
  assert.equal(p.companies.length, 0);
});

test("Excel workbook: named sheets, no formulas, valid zip", () => {
  const data = { version: 1, brief: { company: "S", stage: "Seed" }, investors: [
    { name: "=HYPERLINK(\"x\")", group: "private_vc", deals: [deal({})] }, { name: "G", group: "gov_public", deals: [] }] };
  const bytes = C.toXLSX(C.prepare(data, "2026-12-08"));
  assert.equal(bytes[0], 0x50); assert.equal(bytes[1], 0x4b); // "PK"
  const text = Buffer.from(bytes).toString("utf8");
  for (const n of ["1 How to read", "2 Private VC", "3 Government &amp; Public Funds", "4 Other Investors", "10 Sources"]) assert.ok(text.includes(n), n);
  assert.ok(!text.includes("<f>"), "no formulas");
  assert.ok(text.includes("=HYPERLINK(&quot;x&quot;)"), "kept as text");
});

test("glossary covers every term the views mark", () => {
  for (const k of ["tier", "fit", "status", "lead", "stage", "partner", "warm", "stealth", "aggregator", "review", "fingerprint"]) assert.ok(C.GLOSS[k], k);
});
