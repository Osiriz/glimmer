/**
 * How many lines of the DOM modules of the editor the browser tests run: the files that the unit tests leave out
 * (`coverage.exclude` in vitest.config.mts). Vitest runs this once around all test files (`globalSetup`). The page is
 * tested as it was built, without a source map: the same build is made again in memory, with one.
 */

import { globSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { SourceMap } from "node:module";
import type { SourceMapPayload } from "node:module";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { build } from "esbuild";
import type { TestProject } from "vitest/node";
import unitTests from "../../vitest.config.mjs";
import type { PageRecord } from "./pageCoverage";

declare module "vitest" {
  interface ProvidedContext {
    /** Where the tests put what their pages ran. */
    coverageFolder: string;
  }
}

/** At least this share of the lines of each file, in percent. */
const MINIMUM = 95;
const EDITOR = "src/sources/customapi/editor/";
const PAGE_SCRIPT = "dist/web/web.js";

/** The lines of a file that have code, and whether they ran. */
type Lines = Map<number, boolean>;

/** @returns the measured files, from the root of the repository */
function measuredFiles(): string[] {
  const patterns = (unitTests.test?.coverage?.exclude ?? []).filter((pattern) => pattern.startsWith(EDITOR));
  const files = globSync(patterns, { cwd: ".." }).map((file) => file.replaceAll("\\", "/"));
  if (files.length === 0) throw new Error(`vitest.config.mts excludes no file of ${EDITOR} any more.`);
  return files.toSorted();
}

/**
 * Build the page script again as scripts/build.mjs does, with a source map.
 * @returns the script that was tested and its source map
 */
async function pageScript(): Promise<{ code: string; map: SourceMap }> {
  const tested = await readFile(PAGE_SCRIPT, "utf8");
  // The image has the minified page, a build by hand usually not.
  for (const minify of [true, false]) {
    const { outputFiles } = await build({
      entryPoints: ["web/ui/main.ts"],
      outfile: PAGE_SCRIPT,
      bundle: true,
      platform: "browser",
      format: "iife",
      target: "es2022",
      sourcemap: "external",
      minify,
      legalComments: "none",
      write: false,
    });
    const map = outputFiles.find((file) => file.path.endsWith(".map"));
    const script = outputFiles.find((file) => file !== map);
    if (map !== undefined && script?.text === tested)
      return { code: tested, map: new SourceMap(JSON.parse(map.text) as SourceMapPayload) };
  }
  throw new Error(
    `The coverage cannot be measured: ${PAGE_SCRIPT} is not what its sources give. Build the server again; when that does not help, the options in integration/coverageReport.ts differ from those in scripts/build.mjs.`,
  );
}

/**
 * @param records what the pages ran
 * @param length the length of the script
 * @returns for every character of the script, 1 when a page ran it
 */
function ranCharacters(records: readonly PageRecord[], length: number): Uint8Array {
  const ran = new Uint8Array(length);
  for (const functions of records.flat()) {
    const once = new Uint8Array(length);
    // An inner range comes after the one around it, and is the one that counts.
    for (const { count, startOffset, endOffset } of functions.flatMap(({ ranges }) => ranges))
      once.fill(count > 0 ? 1 : 0, startOffset, endOffset);
    for (const [at, value] of once.entries()) if (value === 1) ran[at] = 1;
  }
  return ran;
}

/**
 * @param files the measured files
 * @param records what the pages ran
 * @returns the lines of each file; one counts as run when anything of it ran
 */
async function linesOf(
  files: readonly string[],
  records: readonly PageRecord[],
): Promise<Map<string, Lines>> {
  const { code, map } = await pageScript();
  const ran = ranCharacters(records, code.length);
  const lines = new Map(files.map((file): [string, Lines] => [file, new Map()]));
  let start = 0;
  for (const [row, text] of code.split("\n").entries()) {
    for (let column = 0; column < text.length; column++) {
      const entry = map.findEntry(row, column);
      // Only where a piece of a source begins.
      if (!("originalSource" in entry) || entry.generatedLine !== row || entry.generatedColumn !== column)
        continue;
      const file = lines.get(path.posix.join("server/dist/web", entry.originalSource));
      const line = entry.originalLine + 1;
      file?.set(line, file.get(line) === true || ran[start + column] === 1);
    }
    start += text.length + 1;
  }
  return lines;
}

/**
 * @param lines the lines of a file
 * @returns those that did not run, such as "12-15 30"
 */
function missedLines(lines: Lines): string {
  const groups: { from: number; to: number }[] = [];
  let group: { from: number; to: number } | undefined;
  for (const [line, ran] of [...lines].toSorted(([a], [b]) => a - b)) {
    if (ran) group = undefined;
    else if (group !== undefined) group.to = line;
    else groups.push((group = { from: line, to: line }));
  }
  return groups.map(({ from, to }) => (from === to ? `${from}` : `${from}-${to}`)).join(" ");
}

/**
 * @param project the test run
 * @returns why the minimum says nothing about this run, if so
 */
async function whyNotChecked(project: TestProject): Promise<string | undefined> {
  const modules = project.vitest.state.getTestModules();
  const ran = new Set(modules.map(({ moduleId }) => moduleId));
  const { testFiles } = await project.globTestFiles();
  if (project.vitest.getGlobalTestNamePattern() !== undefined || testFiles.some((file) => !ran.has(file)))
    return "only a part of the tests ran";
  return modules.every((module) => module.ok()) ? undefined : "a test failed";
}

/**
 * Print the table, and fail the run when a file is below the minimum.
 * @param project the test run
 * @param folder what the pages ran
 */
async function report(project: TestProject, folder: string): Promise<void> {
  const names = await readdir(folder);
  const notChecked = await whyNotChecked(project);
  if (names.length === 0 && notChecked !== undefined) return;
  const records = await Promise.all(
    names.map(async (name) => JSON.parse(await readFile(path.join(folder, name), "utf8")) as PageRecord),
  );
  const low: string[] = [];
  console.log(`\nLines of ${EDITOR} that the browser tests ran`);
  for (const [file, lines] of await linesOf(measuredFiles(), records)) {
    const count = [...lines.values()].filter(Boolean).length;
    // A file without a line is not in the page at all.
    const percent = lines.size === 0 ? 0 : (100 * count) / lines.size;
    if (percent < MINIMUM) low.push(file);
    const numbers = `${percent.toFixed(1).padStart(5)} %  ${`${count}/${lines.size}`.padStart(7)}`;
    console.log(`  ${path.basename(file).padEnd(20)} ${numbers}  ${missedLines(lines)}`.trimEnd());
  }
  if (notChecked !== undefined) console.log(`The minimum of ${MINIMUM} % is not checked: ${notChecked}.`);
  else if (low.length > 0)
    throw new Error(`Below the minimum of ${MINIMUM} % of the lines: ${low.join(", ")}`);
}

/**
 * Prepare the folder for what the pages run.
 * @param project the test run
 * @returns what Vitest calls when all tests are done
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const folder = await mkdtemp(path.join(tmpdir(), "glimmer-coverage-"));
  project.provide("coverageFolder", folder);
  return async () => {
    try {
      await report(project, folder);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  };
}
