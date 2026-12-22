/**
 * NVIDIA GPUs through `nvidia-smi`. The program exists in the container only with
 * the NVIDIA Container Toolkit and `gpus: all` in compose.yaml; then the toolkit puts it there. Without it the first
 * call fails with ENOENT and the reader never calls again. Any other failure (a driver that does not answer) is
 * retried after a pause, so a broken driver does not start a process every two seconds.
 *
 * The values are untested on real NVIDIA hardware.
 */

import type { HostGpu } from "./hostGpu";

/** Runs a program and gives its standard output; rejects when it cannot run, fails or takes too long. */
export type RunForOutput = (program: string, args: readonly string[]) => Promise<string>;

/** The part of `child_process.execFile` the runner needs. */
export type ExecFileWithOutput = (
  file: string,
  args: string[],
  options: { readonly timeout: number; readonly maxBuffer: number; readonly encoding: "utf8" },
  callback: (error: Error | null, stdout: string) => void,
) => unknown;

/** The fields asked for, in this order. */
export const NVIDIA_QUERY = [
  "name",
  "utilization.gpu",
  "temperature.gpu",
  "memory.used",
  "memory.total",
  "power.draw",
  "clocks.gr",
  "clocks.mem",
] as const;

/** The arguments of the call (also used by the diagnostics). */
export const NVIDIA_ARGS = [`--query-gpu=${NVIDIA_QUERY.join(",")}`, "--format=csv,noheader,nounits"];
/** Shorter than the 3 s the LHM client waits for its answer. */
const RUN_TIMEOUT_MS = 2000;
const MAX_OUTPUT_BYTES = 64 * 1024;
/** How long to wait after a failure that may pass. */
export const NVIDIA_RETRY_MS = 60_000;
/** More GPUs than one host has. */
const MAX_GPUS = 16;
const NUMBER = /^\d{1,7}(\.\d{1,3})?$/;
const MAX_NAME = 64;

/**
 * A {@link RunForOutput} over `execFile`.
 * @param execFile node's `child_process.execFile`
 * @returns the runner
 */
export function outputRunner(execFile: ExecFileWithOutput): RunForOutput {
  return (program, args) =>
    new Promise((resolve, reject) => {
      execFile(
        program,
        [...args],
        { timeout: RUN_TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES, encoding: "utf8" },
        (error, stdout) => {
          if (error) reject(error);
          else resolve(stdout);
        },
      );
    });
}

/**
 * A value of the CSV output.
 * @param text one field (`[N/A]` and `[Not Supported]` stand for no value)
 * @returns the number, or null
 */
function value(text: string): number | null {
  return NUMBER.test(text) ? Number(text) : null;
}

/**
 * Parse the output of `nvidia-smi --query-gpu=... --format=csv,noheader,nounits`.
 * @param output the standard output
 * @returns one GPU per well-formed line
 */
export function parseNvidiaSmi(output: string): HostGpu[] {
  const gpus: HostGpu[] = [];
  for (const line of output.split(/\r?\n/)) {
    const fields = line.split(",").map((field) => field.trim());
    if (fields.length !== NVIDIA_QUERY.length || gpus.length >= MAX_GPUS) continue;
    const [name = "", load = "", temp = "", used = "", total = "", power = "", clock = "", memClock = ""] =
      fields;
    const cleanName = name.replaceAll(/[^\x20-\x7e]/g, "").slice(0, MAX_NAME);
    if (cleanName === "") continue;
    gpus.push({
      maker: "nvidia",
      index: gpus.length,
      name: cleanName,
      loadPercent: value(load),
      tempC: value(temp),
      hotSpotC: null,
      memTempC: null,
      memUsedMb: value(used),
      memTotalMb: value(total),
      powerW: value(power),
      clockMhz: value(clock),
      memClockMhz: value(memClock),
    });
  }
  return gpus;
}

/**
 * A reader that calls `nvidia-smi` while it exists.
 * @param run runs the program
 * @param now a monotonic clock in milliseconds
 * @returns a function that gives the NVIDIA GPUs; none without the program, after a failure or while waiting to retry
 */
export function createNvidiaReader(run: RunForOutput, now: () => number): () => Promise<HostGpu[]> {
  let missing = false;
  let retryAt = Number.NEGATIVE_INFINITY;
  return async () => {
    if (missing || now() < retryAt) return [];
    try {
      return parseNvidiaSmi(await run("nvidia-smi", NVIDIA_ARGS));
    } catch (error) {
      if ((error as { code?: unknown }).code === "ENOENT") missing = true;
      else retryAt = now() + NVIDIA_RETRY_MS;
      return [];
    }
  };
}
