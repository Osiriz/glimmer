import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BuiltInModeSchema } from "../../../src/shared/settings";
import { availableSources, SOURCE_TABLE, sourceOf } from "./sourceTable";
import type { ServerSource, SourceRow } from "./sourceTable";

describe("the source table", () => {
  it("names exactly the screen modes of the app, without the test pattern, and one source for all own cards", () => {
    const modes = BuiltInModeSchema.options.filter((mode) => mode !== "test");
    expect(Object.keys(SOURCE_TABLE).toSorted()).toEqual([...modes, "customapi"].toSorted());
  });

  it("finds the source of a screen mode", () => {
    expect(sourceOf("clock")).toBe("clock");
    expect(sourceOf("customapi:main")).toBe("customapi");
  });

  it("gives every unavailable source a reason", () => {
    for (const row of Object.values(SOURCE_TABLE)) {
      if (row.kind === "unavailable") expect(row.reason).toMatch(/^[a-z][A-Za-z]+$/);
    }
  });

  it("names the kind of the website and of the gallery, and the card page that exists for a page source", () => {
    expect(SOURCE_TABLE.website).toEqual({ kind: "website" });
    const gallery = SOURCE_TABLE.gallery;
    expect(gallery.kind).toBe("page");
    if (gallery.kind === "page") {
      expect(existsSync(join(__dirname, "../../pages", gallery.pageDir, "index.html"))).toBe(true);
    }
  });

  it("does not offer the Media Player, which needs Windows", () => {
    expect(SOURCE_TABLE.mediaplayer).toEqual({ kind: "unavailable", reason: "windowsMediaSessions" });
  });

  it("offers every source but the Media Player, in the order of the app", () => {
    expect(availableSources()).toEqual([
      "clock",
      "website",
      "gallery",
      "steam",
      "openrouter",
      "unraid",
      "weather",
      "lhm",
      "rss",
      "calendar",
      "discord",
      "pihole",
      "adguardhome",
      "uptimekuma",
      "customapi",
    ]);
  });

  it("lists the available modes of any table in its order", () => {
    const unavailable: SourceRow = { kind: "unavailable", reason: "notYetPorted" };
    const table = Object.fromEntries(Object.keys(SOURCE_TABLE).map((mode) => [mode, unavailable])) as Record<
      ServerSource,
      SourceRow
    >;
    table.lhm = { kind: "template", templateDir: "lhm" };
    table.clock = { kind: "template", templateDir: "clock" };
    table.gallery = { kind: "page", pageDir: "gallery" };
    table.website = { kind: "website" };
    expect(availableSources(table)).toEqual(["clock", "website", "gallery", "lhm"]);
  });
});
