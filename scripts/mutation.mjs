// Mutation testing in small parts (docs/testing.md, section 9; D98). Stryker writes its result only at the very end, so
// one run over the whole project shows nothing for an hour or more and loses everything when it is interrupted. This
// script cuts the work into parts, keeps the result of every part at once, goes on after an interruption, says every
// minute where it stands and lists at the end first what is new since the last full run.
//
// Usage: node scripts/mutation.mjs <app|server> [files...] [--all] [--base=<ref>] [--workers=<n>] [--fresh] [--plan]
//   (nothing)      the files changed since the branch left main, also the uncommitted ones; a changed test counts for its source
//   files...       these files only
//   --all          every file; the score must reach `thresholds.break` of the configuration (a release)
//   --base=<ref>   compare with another commit than the merge base with main
//   --workers=<n>  how many cores to use (default: all but one); fewer keep the computer usable meanwhile
//   --fresh        forget the finished parts of an interrupted run
//   --plan         only say what would run
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const CONFIGS = { app: "stryker.config.json", server: "stryker.server.config.json" };
/** The work of one part: a mutant counts 1, one that survived last time 15 more (it runs the whole suite). */
const PART_WEIGHT = 1200;
const SURVIVOR_WEIGHT = 15;
/** Bytes of source per unit of work, for a file without an earlier result. */
const BYTES_PER_WEIGHT = 40;
const PROGRESS_MS = 60_000;
const SILENT_MS = 5 * 60_000;
const STRYKER = "node_modules/@stryker-mutator/core/bin/stryker.js";

const [target, ...args] = process.argv.slice(2);
const configFile = CONFIGS[target];
const flags = args.filter((arg) => arg.startsWith("--"));
const named = args.filter((arg) => !arg.startsWith("--")).map((file) => path.relative("", file).replaceAll("\\", "/"));
const unknown = flags.filter((flag) => !/^--(all|fresh|plan|base=.+|workers=[1-9]\d*)$/.test(flag));
if (!configFile || unknown.length > 0) {
  console.error(`Usage: node scripts/mutation.mjs <app|server> [files...] [--all] [--base=<ref>] [--workers=<n>] [--fresh] [--plan] ${unknown.join(" ")}`);
  process.exit(2);
}
const all = flags.includes("--all");
const option = (name) => flags.find((flag) => flag.startsWith(`--${name}=`))?.slice(name.length + 3);
const base = option("base");
const config = JSON.parse(fs.readFileSync(configFile, "utf8"));
const root = `reports/mutation/${target}`;
const baselineFile = `${root}/baseline.json`;

const git = (...gitArgs) => execFileSync("git", gitArgs, { encoding: "utf8", maxBuffer: 1e8 }).split("\n").filter(Boolean);
const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null);
const matches = (file, globs) => globs.some((glob) => path.posix.matchesGlob(file, glob));
const time = () => new Date().toTimeString().slice(0, 5);
const minutes = (ms) => `${Math.max(1, Math.round(ms / 60_000))} min`;

/** The files Stryker may change, of the ones given (a test stands for its source). */
function mutable(files) {
  const excluded = config.mutate.filter((glob) => glob.startsWith("!")).map((glob) => glob.slice(1));
  const included = config.mutate.filter((glob) => !glob.startsWith("!"));
  const sources = files.map((file) => file.replace(/\.test\.ts$/, ".ts"));
  return [...new Set(sources)].filter((file) => fs.existsSync(file) && matches(file, included) && !matches(file, excluded)).toSorted();
}

/** The files to test. */
function selection() {
  const known = git("ls-files", "-co", "--exclude-standard");
  if (all) return mutable(known);
  if (named.length > 0) {
    const files = mutable(named);
    if (files.length < named.length) console.log("Some of the named files are not mutated (see `mutate` in the configuration) or do not exist.");
    return files;
  }
  const from = base ?? git("merge-base", "main", "HEAD")[0];
  return mutable([...git("diff", "--name-only", from), ...git("ls-files", "-o", "--exclude-standard")]);
}

/** A hash of the selection and of everything that decides the result: a finished part counts only for the same state. */
function fingerprint(files) {
  const hash = createHash("sha256").update(files.join("\n"));
  for (const file of git("ls-files", "-co", "--exclude-standard").toSorted()) {
    if (/\.md$|^docs\/|^scripts\//.test(file) || !fs.existsSync(file)) continue;
    hash.update(file).update(fs.readFileSync(file));
  }
  return hash.digest("hex").slice(0, 12);
}

/** Cut the files into parts of about the same work, the heaviest file first. */
function plan(files, baseline) {
  const weight = (file) => {
    const mutants = baseline?.files[file]?.mutants;
    if (!mutants) return fs.statSync(file).size / BYTES_PER_WEIGHT;
    return mutants.length + SURVIVOR_WEIGHT * mutants.filter(isMissed).length;
  };
  const weighed = files.map((file) => ({ file, weight: weight(file) })).toSorted((a, b) => b.weight - a.weight);
  const total = weighed.reduce((sum, entry) => sum + entry.weight, 0);
  const parts = Array.from({ length: Math.min(files.length, Math.ceil(total / PART_WEIGHT)) }, () => ({ weight: 0, files: [] }));
  for (const entry of weighed) {
    const lightest = parts.reduce((a, b) => (b.weight < a.weight ? b : a));
    lightest.files.push(entry.file);
    lightest.weight += entry.weight;
  }
  return parts;
}

function isMissed(mutant) {
  return mutant.status === "Survived" || mutant.status === "NoCoverage";
}

const files = selection();
if (files.length === 0) {
  console.log("Nothing to test: no mutated file changed. `--all` tests every file.");
  process.exit(0);
}
const dir = `${root}/${all ? "all" : "some"}-${fingerprint(files)}`;
if (flags.includes("--fresh")) fs.rmSync(dir, { recursive: true, force: true });
const planFile = `${dir}/plan.json`;
const parts = readJson(planFile) ?? plan(files, readJson(baselineFile));
const cores = Math.min(os.availableParallelism(), Number(option("workers") ?? Math.max(1, os.availableParallelism() - 1)));
// Parts side by side: while one waits for its last slow mutants, the others keep the cores busy.
const lanes = Math.min(parts.length, cores >= 11 ? 3 : cores >= 5 ? 2 : 1);
const concurrency = Math.floor(cores / lanes);
const resultFile = (index) => `${dir}/part-${index}.json`;
const open = parts.map((_, index) => index).filter((index) => !fs.existsSync(resultFile(index)));
console.log(`${files.length} file(s) in ${parts.length} part(s), ${parts.length - open.length} finished already; ${lanes} at a time with ${concurrency} worker(s) each.`);
if (flags.includes("--plan")) {
  parts.forEach((part, index) => console.log(`part ${index}: ${part.files.join(" ")}`));
  process.exit(0);
}
if (!fs.existsSync(planFile)) {
  fs.mkdirSync(dir, { recursive: true });
  // The state to compare with stays the same when the run is interrupted and goes on.
  if (fs.existsSync(baselineFile)) fs.copyFileSync(baselineFile, `${dir}/before.json`);
  fs.writeFileSync(planFile, JSON.stringify(parts));
}

const running = new Map();
const failed = [];
const started = Date.now();
let doneWeight = 0;

/** Run one part; its result gets its final name only when it is complete. */
function runPart(index) {
  const partConfig = `${dir}/part-${index}.config.json`;
  const partial = `${dir}/part-${index}.partial.json`;
  const { $schema: _schema, ...rest } = config;
  fs.writeFileSync(
    partConfig,
    JSON.stringify({
      ...rest,
      mutate: parts[index].files,
      concurrency,
      reporters: ["progress-append-only", "json", "html"],
      jsonReporter: { fileName: partial },
      htmlReporter: { fileName: `${dir}/part-${index}.html` },
      thresholds: { ...config.thresholds, break: null },
    }),
  );
  return new Promise((resolve) => {
    const log = fs.createWriteStream(`${dir}/part-${index}.log`);
    const child = spawn(process.execPath, [STRYKER, "run", partConfig], { stdio: ["ignore", "pipe", "pipe"] });
    const status = { child, last: Date.now(), text: "starting" };
    running.set(index, status);
    for (const stream of [child.stdout, child.stderr]) {
      stream.on("data", (chunk) => {
        log.write(chunk);
        status.last = Date.now();
        const progress = [...String(chunk).matchAll(/(\d+\/\d+) tested \((\d+) survived/g)].at(-1);
        if (progress) status.text = `${progress[1]}, ${progress[2]} survived`;
      });
    }
    child.on("close", (code) => {
      log.end();
      running.delete(index);
      if (code === 0 && fs.existsSync(partial)) {
        fs.renameSync(partial, resultFile(index));
        doneWeight += parts[index].weight;
        console.log(`${time()} part ${index} finished: ${describe(score(readJson(resultFile(index)).files))}`);
      } else {
        failed.push(index);
        console.error(`${time()} part ${index} FAILED (exit code ${code}), see ${dir}/part-${index}.log`);
      }
      resolve();
    });
  });
}

/** Say where the run stands. */
function progress() {
  const left = open.reduce((sum, index) => sum + parts[index].weight, 0) - doneWeight;
  const estimate = doneWeight > 0 ? `, about ${minutes(((Date.now() - started) / doneWeight) * left)} left` : "";
  const finished = parts.filter((_, index) => fs.existsSync(resultFile(index))).length;
  const now = [...running].map(([index, { text, last }]) => {
    const silent = Date.now() - last;
    return `part ${index}: ${text}${silent > SILENT_MS ? ` (SILENT for ${minutes(silent)})` : ""}`;
  });
  console.log(`${time()} ${finished}/${parts.length} parts, ${minutes(Date.now() - started)}${estimate} | ${now.join(" | ")}`);
}

/** Count the results of some files. */
function score(results) {
  const mutants = Object.values(results).flatMap((file) => file.mutants);
  const count = (status) => mutants.filter((mutant) => mutant.status === status).length;
  const timeouts = count("Timeout");
  const caught = count("Killed") + timeouts;
  const missed = mutants.filter(isMissed).length;
  return { missed, timeouts, percent: caught + missed === 0 ? 100 : (100 * caught) / (caught + missed) };
}

function describe({ percent, missed, timeouts }) {
  return `${percent.toFixed(2)} %, ${missed} survived, ${timeouts} timed out`;
}

/** A mutant by its code instead of its line number, which moves with every edit above it. */
function identity(source, { location: { start, end }, mutatorName, replacement }) {
  const lines = source.split("\n");
  const code = lines[start.line - 1].slice(start.column - 1, start.line === end.line ? end.column - 1 : undefined);
  return { code, key: JSON.stringify([lines[start.line - 1].trim(), code, mutatorName, replacement]) };
}

/** Write the summary: the survivors that are new since the last full run first, they are the ones to read. */
function summarize(results, before) {
  const fresh = [];
  const known = [];
  for (const [file, { source, mutants }] of Object.entries(results)) {
    const old = before?.files[file];
    const seen = new Set(old?.mutants.filter(isMissed).map((mutant) => identity(old.source, mutant).key));
    for (const mutant of mutants.filter(isMissed)) {
      const { code, key } = identity(source, mutant);
      const line = `- ${file}:${mutant.location.start.line} ${mutant.mutatorName}: \`${code.slice(0, 100)}\` => \`${(mutant.replacement ?? "").replaceAll(/\s+/g, " ").slice(0, 100)}\``;
      (seen.has(key) ? known : fresh).push(line);
    }
  }
  const total = score(results);
  fs.writeFileSync(
    `${dir}/summary.md`,
    [`# Mutation run: ${target}`, "", describe(total), "", `## New survivors (${fresh.length})`, "", ...fresh, "", `## Known survivors (${known.length})`, "", ...known, ""].join("\n"),
  );
  console.log(`\n${describe(total)}; ${fresh.length} new since the last full run.`);
  fresh.slice(0, 40).forEach((line) => console.log(line));
  if (fresh.length > 40) console.log(`... and ${fresh.length - 40} more`);
  console.log(`Read ${dir}/summary.md; the part-*.html files show the code.`);
  return total;
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    for (const { child } of running.values()) child.kill();
    console.log("\nInterrupted. The finished parts are kept: the same command goes on from there.");
    process.exit(130);
  });
}

const timer = setInterval(progress, PROGRESS_MS);
const queue = [...open];
await Promise.all(
  Array.from({ length: lanes }, async () => {
    for (let index = queue.shift(); index !== undefined; index = queue.shift()) await runPart(index);
  }),
);
clearInterval(timer);
if (failed.length > 0) {
  console.error(`Part(s) ${failed.join(", ")} failed. The others are kept: the same command runs only the failed ones again.`);
  process.exit(1);
}

const results = Object.assign({}, ...parts.map((_, index) => readJson(resultFile(index)).files));
const total = summarize(results, readJson(`${dir}/before.json`));
// Only a full run becomes the state to compare with: a gap a small run found stays "new" until it is dealt with.
if (all) fs.writeFileSync(baselineFile, JSON.stringify({ files: results }));
if (all && total.percent < config.thresholds.break) {
  console.error(`The score is below ${config.thresholds.break} %.`);
  process.exit(1);
}
