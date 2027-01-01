import { describe, expect, it } from "vitest";
import { isMessageKey } from "../../shared/i18n/messages";
import {
  BESZEL_CARD_IDS,
  BESZEL_CARD_TITLE_KEYS,
  BESZEL_DEFAULT_LAYOUT,
  BESZEL_ID_PATTERN,
  BESZEL_MAX_CARDS,
  BeszelLayoutSchema,
  BeszelListSchema,
  BeszelStatusSchema,
  BeszelSystemStateSchema,
  normalizeBeszelUrl,
} from "./model";
import { beszelSettings } from "./settings";

it("reduces the address of the hub to its origin", () => {
  expect(normalizeBeszelUrl(" 192.168.1.10:8090/system/homelab ")).toBe("http://192.168.1.10:8090");
  expect(normalizeBeszelUrl("https://beszel.example.test/")).toBe("https://beszel.example.test");
  for (const input of ["", "ftp://hub", "http://me:pw@hub", "http://"])
    expect(normalizeBeszelUrl(input), input).toBeNull();
});

it("accepts as an ID only what cannot change a filter", () => {
  for (const id of ["abc123def456ghi", "a", "A-b_9", "x".repeat(64)])
    expect(BESZEL_ID_PATTERN.test(id)).toBe(true);
  for (const id of ["", 'a"||id!="', "a b", "a\n", "../x", "x".repeat(65)])
    expect(BESZEL_ID_PATTERN.test(id)).toBe(false);
});

describe("the cards on the screen", () => {
  it("are one to four different ones", () => {
    expect(BeszelLayoutSchema.parse(["ram", "cpu", "ram"])).toEqual(["ram", "cpu"]);
    expect(BeszelLayoutSchema.parse(BESZEL_DEFAULT_LAYOUT)).toEqual(BESZEL_DEFAULT_LAYOUT);
    expect(BeszelLayoutSchema.safeParse([]).success).toBe(false);
    expect(BeszelLayoutSchema.safeParse(BESZEL_CARD_IDS.slice(0, BESZEL_MAX_CARDS + 1)).success).toBe(false);
    expect(BeszelLayoutSchema.safeParse(["storage"]).success).toBe(false);
  });

  it("have a label each", () => {
    const keys = BESZEL_CARD_IDS.map((id) => BESZEL_CARD_TITLE_KEYS[id]);
    expect(keys.every((key) => isMessageKey(key))).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

it("starts without an address and a server", () => {
  expect(beszelSettings.beszelUrl.parse(undefined)).toBe("");
  expect(beszelSettings.beszelSystem.parse(undefined)).toBe("");
  expect(beszelSettings.beszelSystem.parse("")).toBe("");
});

it("knows every state of a server", () => {
  for (const state of ["up", "down", "paused", "pending"])
    expect(BeszelSystemStateSchema.parse(state)).toBe(state);
});

it("knows the answers to the form", () => {
  expect(BeszelStatusSchema.safeParse({ hasKey: true, encryptionAvailable: true }).success).toBe(true);
  expect(BeszelStatusSchema.safeParse({ hasKey: 1 }).success).toBe(false);
  expect(BeszelListSchema.safeParse({ ok: true, items: [{ id: "a", name: "NAS" }] }).success).toBe(true);
  expect(BeszelListSchema.safeParse({ ok: true, items: [{ id: "a b", name: "NAS" }] }).success).toBe(false);
  expect(BeszelListSchema.safeParse({ ok: false, reason: "rejected" }).success).toBe(true);
  expect(BeszelListSchema.safeParse({ ok: false, reason: "whatever" }).success).toBe(false);
});
