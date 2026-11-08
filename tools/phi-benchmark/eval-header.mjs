// Header rules against the curators' changes: which tags did they change or remove, and did the rules flag them?
// Prints tag numbers, VRs and counts only; no values.
// usage: node eval-header.mjs <dataRoot> <pairs.json> [rulesDir] [-v]
import fs from "node:fs";
import path from "node:path";
import { parseFile } from "./dicomio.mjs";
const [root, pairsPath, rulesDirArg] = process.argv.slice(2);
const rulesDir = rulesDirArg && !rulesDirArg.startsWith("-") ? rulesDirArg : new URL("../../src/features/phi", import.meta.url).pathname;
const verbose = process.argv.includes("-v");
const scratch = fs.mkdtempSync("results/rules-");
fs.copyFileSync(path.join(rulesDir, "textPatterns.js"), `${scratch}/textPatterns.mjs`);
fs.writeFileSync(`${scratch}/dicomHeaderRules.mjs`, fs.readFileSync(path.join(rulesDir, "dicomHeaderRules.js"), "utf8").replace('"./textPatterns"', '"./textPatterns.mjs"'));
const { scanDicomHeader } = await import(new URL(`${scratch}/dicomHeaderRules.mjs`, `file://${process.cwd()}/`).href);
const pairs = JSON.parse(fs.readFileSync(pairsPath));
const perTag = new Map();
const entry = (tag, vr) => { if (!perTag.has(tag)) perTag.set(tag, { tag, vr: vr ?? "", changed: 0, flagged: 0, flaggedButKept: 0 }); return perTag.get(tag); };
const leaf = (t) => t.split(".").at(-1);
const isGenerated = (t) => t.vr === "UI" || leaf(t.tag).startsWith("x0002");
let files = 0;
// An error can carry the file's path, so only its kind is counted.
const failures = {};
for (const p of pairs) {
  let flagged;
  try {
    flagged = new Set(scanDicomHeader(parseFile(path.join(root, p.file))).filter((f) => f.tag).map((f) => f.tag));
  } catch (error) {
    const kind = error?.constructor?.name ?? typeof error;
    failures[kind] = (failures[kind] ?? 0) + 1;
    continue;
  }
  const changed = new Set();
  for (const t of p.tags) { if (isGenerated(t)) continue; const k = leaf(t.tag); changed.add(k); entry(k, t.vr).changed++; }
  for (const k of flagged) { const e = entry(k); if (changed.has(k)) e.flagged++; else e.flaggedButKept++; }
  files++;
}
const all = [...perTag.values()];
const sum = (f) => all.reduce((n, e) => n + f(e), 0);
console.log(`files ${files}; unreadable ${JSON.stringify(failures)}; tags changed by curators ${all.filter((e) => e.changed).length}; flagged-and-changed (file count) ${sum((e) => e.flagged)} of ${sum((e) => e.changed)}; flagged but kept by curators ${sum((e) => e.flaggedButKept)}`);
const missed = all.filter((e) => e.changed > e.flagged).sort((a, b) => (b.changed - b.flagged) - (a.changed - a.flagged));
console.log(`tags with misses: ${missed.length}`);
console.log(missed.slice(0, verbose ? 300 : 40).map((e) => `${e.tag.slice(1)}${e.vr ? `(${e.vr})` : ""} ${e.flagged}/${e.changed}`).join("  "));
const kept = all.filter((e) => e.flaggedButKept).sort((a, b) => b.flaggedButKept - a.flaggedButKept);
console.log(`flagged though kept: ${kept.slice(0, 25).map((e) => `${e.tag.slice(1)}:${e.flaggedButKept}`).join(" ")}`);
fs.rmSync(scratch, { recursive: true });
