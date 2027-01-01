import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { DataValue } from "../answer";
import { DisplaySchema, NumberFormatSchema } from "../model";
import type { Sample } from "../sample";
import { readSourceFile } from "../sourceFile";
import { aiText as textFor, SOURCE_GUIDE } from "./aiText";

const KEY = "a1B2c3D4e5F6g7H8i9J0k1L2m3";
const sampleOf = (data: DataValue, format: Sample["format"] = "json"): Sample => ({
  ok: true,
  host: "secret-host.example",
  format,
  data,
  cut: false,
  slow: [],
});

const aiText = (sample: Sample, width = 480, height = 320): string => textFor(sample, { width, height });

/**
 * The part about the display.
 * @param width its width
 * @param height its height
 * @returns the text
 */
const room = (width: number, height: number): string =>
  aiText(sampleOf(1), width, height).split("## Room")[1]!.split("## The file")[0]!;

/**
 * The same without the size.
 * @param width its width
 * @param height its height
 * @returns the text
 */
const shape = (width: number, height: number): string =>
  room(width, height).replace(`${width} x ${height}`, "");

/**
 * The sample in a text.
 * @param text the text
 * @returns the last block of JSON
 */
const dataIn = (text: string): unknown => JSON.parse(text.split("```json\n").at(-1)!.split("\n```")[0]!);

/**
 * Every word a schema accepts for something that has fixed ones.
 * @param schema the schema
 * @returns the words
 */
function wordsOf(schema: unknown): string[] {
  const words = new Set<string>();
  const collect = (part: unknown): void => {
    if (typeof part !== "object" || part === null) return;
    const { type, values, entries } = part as { type?: string; values?: unknown[]; entries?: object };
    const found = type === "literal" ? values : type === "enum" ? Object.values(entries ?? {}) : [];
    for (const word of found ?? []) if (typeof word === "string") words.add(word);
    for (const each of Object.values(part)) collect((each as { def?: unknown } | null)?.def ?? null);
    for (const list of [
      Object.values((part as { shape?: object }).shape ?? {}),
      (part as { options?: unknown[] }).options,
    ])
      for (const each of list ?? []) collect((each as { def?: unknown }).def);
  };
  collect((schema as { def: unknown }).def);
  return [...words];
}

describe("the guide", () => {
  it("has an example that is right in full", () => {
    const [, example = ""] = /```json\n([\s\S]*?)\n```/.exec(SOURCE_GUIDE) ?? [];
    expect(readSourceFile(example)).toMatchObject({ leftOut: [], address: { placeholders: ["city"] } });
  });

  it("names every word a file can use", () => {
    const words = [...wordsOf(DisplaySchema), ...wordsOf(NumberFormatSchema)];
    expect(words).toEqual(expect.arrayContaining(["ring", "isNot", "tiles", "avg", "KB"]));
    // Up to 0.19.0 a list could only be counted; it is still read.
    const missing = words.filter((word) => !new RegExp(`[\`"]${word}[\`"]`).test(SOURCE_GUIDE));
    expect(missing).toEqual([]);
  });

  it("shows how every kind of display is written", () => {
    const kinds = DisplaySchema.options.map((option) => option.shape.kind.value);
    expect(kinds).toEqual(expect.arrayContaining(["number", "count", "entries"]));
    for (const kind of kinds) expect(SOURCE_GUIDE, kind).toContain(`"kind": "${kind}"`);
  });

  it("is the one in the docs", () => {
    const page = readFileSync(new URL("../../../../docs/source-format.md", import.meta.url), "utf8");
    expect(page.replaceAll("\r\n", "\n")).toContain(SOURCE_GUIDE);
  });
});

describe("the text for an AI", () => {
  it("has the guide and a short sample, without the host", () => {
    const text = aiText(sampleOf({ list: [1, 2, 3, 4], text: "t".repeat(200), on: true }));
    expect(text).toContain(SOURCE_GUIDE);
    expect(text).not.toContain("secret-host");
    expect(dataIn(text)).toEqual({ list: [1, 2, 3], text: "t".repeat(80), on: true });
  });

  it("tells the size of the display, and that a very wide one has more room", () => {
    expect(room(480, 320)).toContain("480 x 320");
    expect(shape(1920, 1080)).toBe(shape(320, 480));
    expect(shape(480, 1920)).toBe(shape(1920, 480));
    expect(shape(1920, 480)).not.toBe(shape(480, 320));
    expect(shape(960, 320)).toBe(shape(1920, 480));
    const values = (width: number, height: number): number =>
      Number(/together (\d+) single/.exec(shape(width, height))?.[1]);
    expect(values(1920, 480)).toBeGreaterThan(values(480, 320));
  });

  it("hides keys and private addresses", () => {
    const data = {
      next: `https://example.com/list?key=${KEY}`,
      id: KEY,
      apiKey: "short",
      api_token: 1234,
      token: { x: "y", isValid: true },
      credentials: [{ user: "me", id: 7 }],
      wifiPwd: "abc",
      access_pin: 1234,
      camera: "rtsp://me:abc@192.0.2.1/live",
      at: "2026-12-28T15:45:58Z",
    };
    expect(dataIn(aiText(sampleOf(data)))).toEqual({
      next: "https://example.com/list?key={key}",
      id: "{key}",
      apiKey: "{hidden}",
      api_token: "{hidden}",
      token: { x: "{hidden}", isValid: true },
      credentials: [{ user: "{hidden}", id: "{hidden}" }],
      wifiPwd: "{hidden}",
      access_pin: "{hidden}",
      camera: "{address}",
      at: "2026-12-28T15:45:58Z",
    });
  });

  it.each([
    "password",
    "client_secret",
    "api key",
    "access-key",
    "privateKey",
    "encryption_key",
    "Authorization",
    "credential",
    "session-id",
    "session_id",
    "sessionId",
    "pwd",
    "pass",
    "pin",
    "auth",
    "cookie",
    "cookies",
    "jwt",
    "user_pass",
    "pin_code",
  ])("hides the value of %s", (name) => {
    expect(dataIn(aiText(sampleOf({ [name]: "abc" })))).toEqual({ [name]: "{hidden}" });
  });

  it("hides everything below such a name, also a number of tokens", () => {
    const data = { credentials: { tokens: 12, name: "me" } };
    expect(dataIn(aiText(sampleOf(data)))).toEqual({ credentials: { tokens: "{hidden}", name: "{hidden}" } });
  });

  it("leaves words that only have a secret one in them, and how many tokens were used", () => {
    const data = { passengers: 3, pinned: "yes", author: "me", compass: "N", tokens: { used: 12 } };
    expect(dataIn(aiText(sampleOf(data)))).toEqual(data);
    expect(dataIn(aiText(sampleOf({ tokens: ["abc"] })))).toEqual({ tokens: ["{hidden}"] });
  });

  it("hides names as well, and keeps them apart", () => {
    const data = { "192.0.2.1": 1, "192.0.2.2": 2, "192.0.2.3": 3, "aa:bb:cc:dd:ee:ff": { on: true } };
    const shown = { "{ip}": 1, "{ip} 2": 2, "{ip} 3": 3, "{mac}": { on: true } };
    expect(dataIn(aiText(sampleOf(data)))).toEqual(shown);
  });

  it("stays short for a large answer and says when it was XML", () => {
    const row = Object.fromEntries(Array.from({ length: 60 }, (_, at) => [`n${at}`, "word ".repeat(20)]));
    const large = aiText(sampleOf([row, row, row, row]));
    expect((dataIn(large) as object[]).map((each) => Object.keys(each).length)).toEqual([40, 40, 40]);
    const tables = Array.from({ length: 40 }, (_, at) => [`t${at}`, row] as const);
    const largest = aiText(sampleOf(Object.fromEntries(tables)));
    expect(largest.length - aiText(sampleOf(1)).length).toBeLessThan(20_001);
    // Still complete JSON, only with fewer names.
    expect(Object.keys(dataIn(largest) as object)).toHaveLength(12);
    let deep: DataValue = "word ".repeat(20);
    for (let depth = 0; depth < 5; depth += 1)
      deep = Object.fromEntries(Array.from({ length: 5 }, (_, at) => [`n${at}`, deep]));
    expect(aiText(sampleOf(deep)).length - aiText(sampleOf(1)).length).toBeLessThan(20_001);
    expect(aiText(sampleOf(1, "xml"))).toContain("XML; ");
    expect(aiText(sampleOf(1))).not.toContain("XML; ");
  });
});

it("hides a secret word behind a number or written in capitals", () => {
  const text = aiText(sampleOf({ wifi2Pin: "q1", PIN: "q2" }));
  expect(dataIn(text)).toEqual({ wifi2Pin: "{hidden}", PIN: "{hidden}" });
});

/**
 * An object with many texts.
 * @param count how many
 * @param length the length of each
 * @returns the object
 */
const filled = (count: number, length: number): DataValue =>
  Object.fromEntries(
    Array.from({ length: count }, (_, index) => [`n${index}`, "ab ".repeat(27).slice(0, length)]),
  );

/**
 * A sample of texts that are all short enough to be kept as they are.
 * @param last the length of the last text, which makes up the exact length
 * @returns the sample
 */
const sample = (last: number): DataValue => ({
  list: [1, 2, 3],
  ...Object.fromEntries(Array.from({ length: 6 }, (_, group) => [`g${group}`, filled(40, 68)])),
  more: filled(6, 68),
  last: "x ".repeat(40).slice(0, last),
});

it("keeps three entries up to the longest sample, and no longer one", () => {
  const rest = 20_000 - JSON.stringify(sample(0), null, 1).length;
  expect(rest).toBeGreaterThan(0);
  expect(rest).toBeLessThan(80);
  expect(dataIn(aiText(sampleOf(sample(rest))))).toHaveProperty("list.length", 3);
  expect(dataIn(aiText(sampleOf(sample(rest + 1))))).toHaveProperty("list.length", 1);
});
