// Enforces that every exported function, class and arrow-function constant in
// src/**/*.ts carries a JSDoc comment block (`/** ... */`) directly above.
//
// oxlint's jsdoc plugin validates JSDoc *quality* (params/returns/tags), but it
// has no `require-jsdoc` rule that mandates the block itself. This check closes
// that gap: it scans the TypeScript source (not the compiled output) and fails
// the build when an exported declaration is undocumented.
//
// Scope: exported declarations only. Internal (non-exported) helpers and
// trivial accessors inside classes are exempt — the convention documented in
// the README is "document the public API, not every internal helper".
//
// Usage: node scripts/check-jsdoc.mjs [folder]
//   folder  the folder to scan (default: src/ of this package); the server package passes its own src/
"use strict";

import { readdirSync, readFileSync, statSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const srcDir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, "src");

function collectTsFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...collectTsFiles(full));
    } else if (entry.endsWith(".ts") && !entry.endsWith(".test.ts") && !entry.endsWith(".d.ts")) {
      out.push(full);
    }
  }
  return out;
}

/** True when the export statement has a JSDoc block immediately above it. */
function hasDocAbove(lines, declIndex) {
  // Start at the line ABOVE the declaration and skip blank lines.
  let i = declIndex - 1;
  while (i >= 0 && lines[i].trim() === "") i--;
  if (i < 0) return false;

  const prev = lines[i].trim();
  // Single-line block: /** ... */
  if (prev.startsWith("/**") && prev.endsWith("*/")) return true;
  // Any JSDoc block line (content, or closing "*/" possibly trailing content).
  if (prev.startsWith("*") && prev.endsWith("*/")) {
    let j = i - 1;
    while (j >= 0) {
      const line = lines[j].trim();
      if (line.startsWith("/**")) return true;
      // JSDoc block lines continue until the opener; a non-comment line ends it.
      if (!line.startsWith("*") && line !== "") return false;
      j--;
    }
  }
  return false;
}

/** Find exported declarations that lack JSDoc. Returns [{ file, line, name }]. */
function findUndocumentedExports(file, source) {
  const lines = source.split("\n");
  const violations = [];
  const exportRe = /^export\s+(async\s+)?(function|class)\s+([A-Za-z_$][\w$]*)/;
  const exportConstRe = /^export\s+const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(/;

  lines.forEach((line, idx) => {
    const fnMatch = line.match(exportRe);
    const constMatch = line.match(exportConstRe);
    const name = fnMatch?.[3] ?? constMatch?.[1];
    if (!name) return;
    if (!hasDocAbove(lines, idx)) {
      violations.push({ file, line: idx + 1, name });
    }
  });
  return violations;
}

const files = collectTsFiles(srcDir);
const all = [];
for (const file of files) {
  all.push(...findUndocumentedExports(file, readFileSync(file, "utf8")));
}

if (all.length > 0) {
  console.error(`check-jsdoc: ${all.length} exported declaration(s) without JSDoc:`);
  for (const v of all) {
    console.error(`  ${path.relative(process.cwd(), v.file)}:${v.line}  ${v.name}`);
  }
  process.exit(1);
}
console.log(`check-jsdoc: OK (${files.length} files scanned)`);
