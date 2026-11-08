// A detector over the extra real images, per collection: boxes and time. No ground truth here. Numbers only.
// usage: node eval-extra.mjs <detector.js> <name>
import { spawnSync } from "node:child_process";
import fs from "node:fs";
const [det, name] = process.argv.slice(2);
for (const col of fs.readdirSync("data-extra", { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)) {
  const out = spawnSync("node", ["eval-slices.mjs", "data-extra", col, det, `${name}-${col}`, "3", "3"], { encoding: "utf8" }).stdout;
  console.log(`=== ${col}`);
  console.log(out.split("\n").filter((l) => /^(mod|[A-Z]{2,3} )/.test(l)).join("\n"));
}
