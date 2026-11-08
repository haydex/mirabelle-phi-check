// The app's detector modules as one file, for tools that run it under Node. Every
// top-level name is exported, since training and diagnostics reach inside it.
// usage: node bundle-detector.mjs [out.mjs]
import fs from "node:fs";
import path from "node:path";

const SOURCE = new URL("../../src/features/phi/", import.meta.url).pathname;
const MODULES = [
  "textShapes.js",
  "textLines.js",
  "patientMap.js",
  "textModels.js",
  "burnedInText.js",
];
const out = process.argv[2] ?? ".build/detector.mjs";

const body = MODULES.map((file) =>
  fs
    .readFileSync(path.join(SOURCE, file), "utf8")
    .replace(/^import\s[\s\S]*?;\s*$/gm, "")
    .replace(/^(function|const|let|class) /gm, "export $1 "),
).join("\n");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, body);
