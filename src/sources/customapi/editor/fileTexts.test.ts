import { describe, expect, it } from "vitest";
import { t } from "../../../shared/i18n/translate";
import type { LeftOut } from "../sourceFile";
import { leftOutTexts, tellsPrivate } from "./fileTexts";

const PART: LeftOut = { what: "value", name: "Power", place: ["Solar"] };

/**
 * What is said about a file with one part left out.
 * @param savedWith the version that wrote it
 * @returns the reason
 */
const reason = (savedWith: string | null): string | undefined =>
  leftOutTexts({ leftOut: [PART], savedWith }, "0.22.0")?.reason;

/**
 * What is listed for a file.
 * @param count how many parts were left out
 * @returns the lines
 */
const texts = (count: number): readonly string[] =>
  leftOutTexts({ leftOut: Array.from({ length: count }, () => PART), savedWith: null }, "0.22.0")!.parts;

describe("what was left out of a file", () => {
  it("is said with its place", () => {
    const { parts } = leftOutTexts({ leftOut: [PART], savedWith: null }, "0.22.0")!;
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatch(/^Solar › .*Power/);
    expect(leftOutTexts({ leftOut: [], savedWith: "9.0.0" }, "0.22.0")).toBeNull();
  });

  it("is explained with the version only when the file is from a newer one", () => {
    expect(reason("0.23.0")).toContain("0.23.0");
    for (const version of ["0.22.0", "0.9.0", "dev", "dev-9.0.0", null])
      expect(reason(version)).toBe(t("customapi.fileLeft"));
  });

  it("is a short list", () => {
    expect(texts(12)).toHaveLength(12);
    expect(texts(15)).toHaveLength(13);
    expect(texts(15).at(-1)).toContain("3");
  });
});

it("finds what belongs to one user only in a note", () => {
  expect(tellsPrivate("Create a key at https://example.com/account.")).toBe(false);
  expect(tellsPrivate("Use http://192.168.1.10/api")).toBe(true);
  expect(tellsPrivate("My key: a1B2c3D4e5F6g7H8i9J0k1L2m3")).toBe(true);
});
