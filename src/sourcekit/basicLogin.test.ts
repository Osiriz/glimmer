import { describe, expect, it } from "vitest";
import { BASIC_LOGIN_PATTERN, BasicPasswordSchema, BasicUserSchema } from "./basicLogin";

describe("login rules", () => {
  it("accepts a Basic Auth user and password and refuses colons in the user and control characters", () => {
    expect(BasicUserSchema.safeParse("admin").success).toBe(true);
    expect(BasicUserSchema.safeParse("ad:min").success).toBe(false);
    expect(BasicUserSchema.safeParse("").success).toBe(false);
    expect(BasicPasswordSchema.safeParse("p:a ss").success).toBe(true);
    expect(BasicPasswordSchema.safeParse("tab\there").success).toBe(false);
    expect(BASIC_LOGIN_PATTERN.test("admin:p:a ss")).toBe(true);
    expect(BASIC_LOGIN_PATTERN.test("admin")).toBe(false);
    expect(BASIC_LOGIN_PATTERN.test(":pw")).toBe(false);
    expect(BASIC_LOGIN_PATTERN.test("admin:")).toBe(false);
  });

  it("accepts a stored login only as a whole and within its lengths", () => {
    expect(BASIC_LOGIN_PATTERN.test("u".repeat(128) + ":" + "p".repeat(256))).toBe(true);
    expect(BASIC_LOGIN_PATTERN.test("u".repeat(129) + ":" + "p".repeat(1))).toBe(false);
    expect(BASIC_LOGIN_PATTERN.test("u".repeat(1) + ":" + "p".repeat(257))).toBe(false);
    expect(BASIC_LOGIN_PATTERN.test("admin:pass\tword")).toBe(false);
    expect(BASIC_LOGIN_PATTERN.test(String.fromCharCode(1) + "admin:pw")).toBe(false);
  });
});
