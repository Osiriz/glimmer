// Writes the licence texts of the packages that a build carries inside itself (bundled by esbuild or packed into the
// app) into one file: their licences ask for the notice to travel with every copy.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import * as path from "node:path";

/**
 * Write the notices file. Fails when a package has no licence file, so that a new dependency cannot be forgotten.
 * @param {string} packageRoot the folder whose node_modules holds the packages
 * @param {readonly string[]} packages the package names
 * @param {string} outFile the file to write
 */
export function writeThirdPartyNotices(packageRoot, packages, outFile) {
  const sections = packages.map((name) => {
    const folder = path.join(packageRoot, "node_modules", name);
    const { version, license } = JSON.parse(readFileSync(path.join(folder, "package.json"), "utf8"));
    const file = readdirSync(folder).find((entry) => /^licen[cs]e/i.test(entry));
    if (file === undefined) throw new Error(`${name} has no licence file.`);
    return `${name} ${version} (${license})\n\n${readFileSync(path.join(folder, file), "utf8").trim()}\n`;
  });
  mkdirSync(path.dirname(outFile), { recursive: true });
  writeFileSync(
    outFile,
    `Glimmer contains the following third-party software.\n\n${sections.join(`\n${"-".repeat(80)}\n\n`)}`,
  );
}
