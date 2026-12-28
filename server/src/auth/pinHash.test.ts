import { randomBytes, scryptSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createPinRecord, isPin, parsePinRecord, PIN_HASH_COST, PIN_RECORD_PATTERN } from "./pinHash";
import { CODE_PATTERN, PIN_PATTERN } from "./pinRules";

describe("the rules", () => {
  it.each(["1234", "12345678", "0000"])("take %s as a PIN", (pin) => {
    expect(PIN_PATTERN.test(pin)).toBe(true);
  });

  it.each(["", "123", "123456789", "12a4", " 1234", "1234\n", "١٢٣٤"])("do not take %j", (pin) => {
    expect(PIN_PATTERN.test(pin)).toBe(false);
  });

  it("take six digits as a setup code", () => {
    expect(["012345", "12345", "1234567"].map((code) => CODE_PATTERN.test(code))).toEqual([
      true,
      false,
      false,
    ]);
  });
});

describe("the record of a PIN", () => {
  it("knows its PIN and no other, and does not hold it", () => {
    const record = createPinRecord("471108", randomBytes);
    expect(record.text).toMatch(PIN_RECORD_PATTERN);
    expect(record.text.startsWith(`1:${PIN_HASH_COST}:6:`)).toBe(true);
    expect(record.text).not.toContain("471108");
    expect(record.digits).toBe(6);
    expect(isPin(record, "471108")).toBe(true);
    for (const wrong of ["471109", "4711", "4711080"]) expect(isPin(record, wrong)).toBe(false);
  });

  it("holds a hash of exactly the cost it names, so that every later version can read it", () => {
    const salt = Buffer.alloc(16, 7);
    const hash = scryptSync("4711", salt, 32, { N: 2 ** 3, r: 8, p: 1 });
    expect(createPinRecord("4711", () => salt, 3).text).toBe(
      `1:3:4:${salt.toString("hex")}:${hash.toString("hex")}`,
    );
  });

  it("is another one for the same PIN every time, and so is its id", () => {
    const [one, two] = [createPinRecord("4711", randomBytes, 1), createPinRecord("4711", randomBytes, 1)];
    expect(one.text).not.toBe(two.text);
    expect(one.id).not.toBe(two.id);
    expect(one.id).toMatch(/^[0-9a-f]{8}$/);
    expect(one.text).not.toContain(one.id);
  });

  it("is the same after it was stored, whatever its cost", () => {
    const record = createPinRecord("12345678", randomBytes, 2);
    const read = parsePinRecord(record.text);
    expect(read).toEqual(record);
    expect(isPin(read, "12345678")).toBe(true);
  });

  it.each(["", "1:15:3:aa:bb", "2:15:6:" + "a".repeat(32) + ":" + "b".repeat(64)])(
    "is not read from %j",
    (text) => {
      expect(PIN_RECORD_PATTERN.test(text)).toBe(false);
    },
  );
});
