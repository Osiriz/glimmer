import { describe, expect, it, vi } from "vitest";
import { createNvidiaReader, NVIDIA_RETRY_MS, outputRunner, parseNvidiaSmi } from "./nvidiaSmi";
import type { ExecFileWithOutput } from "./nvidiaSmi";

/** The output format of `nvidia-smi --query-gpu=... --format=csv,noheader,nounits` (made-up values). */
const OUTPUT = [
  "NVIDIA GeForce RTX 4080, 37, 61, 5120, 16376, 212.45, 2505, 10501",
  "NVIDIA T400 4GB, [N/A], 40, 120, 4096, [Not Supported], 1590, 5001",
].join("\n");

describe("parseNvidiaSmi", () => {
  it("reads one GPU per line, with [N/A] and [Not Supported] as no value", () => {
    const gpus = parseNvidiaSmi(OUTPUT);
    expect(gpus).toHaveLength(2);
    expect(gpus[0]).toEqual({
      maker: "nvidia",
      index: 0,
      name: "NVIDIA GeForce RTX 4080",
      loadPercent: 37,
      tempC: 61,
      hotSpotC: null,
      memTempC: null,
      memUsedMb: 5120,
      memTotalMb: 16376,
      powerW: 212.45,
      clockMhz: 2505,
      memClockMhz: 10501,
    });
    expect(gpus[1]).toMatchObject({ index: 1, loadPercent: null, powerW: null, memTotalMb: 4096 });
  });

  it("skips lines with the wrong number of fields, without a name, and values that are no numbers", () => {
    const gpus = parseNvidiaSmi(
      [
        "",
        "Only, three, fields",
        ", 1, 2, 3, 4, 5, 6, 7",
        "GPU, -3, 1e5, 4, 5, 6, 7, 8",
        "Fine\u00e9, 1, 2, 3, 4, 5, 6, 7",
      ].join("\r\n"),
    );
    expect(gpus.map((gpu) => gpu.name)).toEqual(["GPU", "Fine"]);
    expect(gpus[0]).toMatchObject({ loadPercent: null, tempC: null, memUsedMb: 4 });
  });

  it("reads at most 16 GPUs and shortens long names", () => {
    const lines = Array.from({ length: 20 }, () => `${"G".repeat(100)}, 1, 2, 3, 4, 5, 6, 7`);
    const gpus = parseNvidiaSmi(lines.join("\n"));
    expect(gpus).toHaveLength(16);
    expect(gpus[0]?.name).toHaveLength(64);
  });
});

describe("createNvidiaReader", () => {
  it("calls nvidia-smi with the query and gives its GPUs", async () => {
    const run = vi.fn(async () => OUTPUT);
    const read = createNvidiaReader(run, () => 0);
    expect(await read()).toHaveLength(2);
    expect(run).toHaveBeenCalledWith("nvidia-smi", [
      expect.stringContaining("--query-gpu=name,"),
      "--format=csv,noheader,nounits",
    ]);
  });

  it("never calls again when the program does not exist", async () => {
    const run = vi.fn(async () => {
      throw Object.assign(new Error("spawn nvidia-smi ENOENT"), { code: "ENOENT" });
    });
    const read = createNvidiaReader(run, () => 0);
    expect(await read()).toEqual([]);
    expect(await read()).toEqual([]);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("does not call again when the program does not exist, however long it waits", async () => {
    let ms = 0;
    const run = vi.fn(async () => {
      throw Object.assign(new Error("spawn nvidia-smi ENOENT"), { code: "ENOENT" });
    });
    const read = createNvidiaReader(run, () => ms);
    await read();
    ms += NVIDIA_RETRY_MS * 10;
    expect(await read()).toEqual([]);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("waits before it calls again after another failure, then tries once more", async () => {
    let ms = 1000;
    let fail = true;
    const run = vi.fn(async () => {
      if (fail) throw new Error("NVIDIA-SMI has failed");
      return OUTPUT;
    });
    const read = createNvidiaReader(run, () => ms);
    expect(await read()).toEqual([]);
    ms += NVIDIA_RETRY_MS - 1;
    expect(await read()).toEqual([]);
    expect(run).toHaveBeenCalledTimes(1);
    fail = false;
    ms += 1;
    expect(await read()).toHaveLength(2);
    expect(run).toHaveBeenCalledTimes(2);
  });
});

// An `execFile` that answers "out" and checks the limits it was given.
const succeeding: ExecFileWithOutput = (file, args, options, callback) => {
  expect(file).toBe("nvidia-smi");
  expect(args).toEqual(["-x"]);
  // below the 3 s the LHM client waits, and room for the lines of 16 GPUs
  expect(options.timeout).toBeGreaterThan(0);
  expect(options.timeout).toBeLessThan(3000);
  expect(options.maxBuffer).toBeGreaterThanOrEqual(16 * 1024);
  expect(options.encoding).toBe("utf8");
  callback(null, "out");
};

// An `execFile` whose program exits with an error.
const failing: ExecFileWithOutput = (_file, _args, _options, callback) => callback(new Error("exit 9"), "");

describe("outputRunner", () => {
  it("resolves with the output and passes the limits to execFile", async () => {
    expect(await outputRunner(succeeding)("nvidia-smi", ["-x"])).toBe("out");
  });

  it("rejects when the program fails", async () => {
    await expect(outputRunner(failing)("nvidia-smi", [])).rejects.toThrow();
  });
});
