import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOG_MESSAGE_MAX_CHARS, tryParseIpcArgs } from "../shared/ipc";
import type { LogLevel } from "../shared/diagnostics/logger";
import { RSS_DEFAULT_PAGE_SECONDS, RSS_PAGE_SECONDS } from "../sources/rss/model";
import { BuiltInModeSchema } from "../shared/settings";
import { appPage, appStyles } from "../../scripts/source-pages.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SOURCES = fileURLToPath(new URL("../sources", import.meta.url));
// Each source folder looks up the elements of its own options.
const OPTIONS = readdirSync(SOURCES)
  .map((name) => `${SOURCES}/${name}/options/elements.ts`)
  .filter((file) => existsSync(file));

/** Stands in for every DOM element class the module asks for. */
class FakeElement {
  readonly id: string;
  /** @param id the id it was looked up by */
  constructor(id: string) {
    this.id = id;
  }

  /**
   * @param args what the module asked for
   * @returns a fake 2D context, or null when the test took it away
   */
  getContext(...args: unknown[]): object | null {
    contextRequests.push(args);
    return context.available ? { fake: "2d" } : null;
  }
}

const context = { available: true };
const contextRequests: unknown[][] = [];
const requested: string[] = [];
const bridges = {
  websiteCapture: { name: "websiteCapture" },
  gallery: { name: "gallery" },
  startup: { name: "startup" },
  tray: { name: "tray" },
  logger: { append: vi.fn() },
  system: { name: "system" },
  appInfo: { name: "appInfo" },
  updates: { name: "updates" },
};

/**
 * A fresh load of the module against the fake page.
 * @returns the module's exports
 */
async function load() {
  vi.resetModules();
  requested.length = 0;
  contextRequests.length = 0;
  return import("./elements");
}

/**
 * A fresh load of the module and of the elements of every source folder.
 * @returns the exports of all of them
 */
async function loadAll(): Promise<Record<string, unknown>> {
  const all: Record<string, unknown> = { ...(await load()) };
  for (const file of OPTIONS) Object.assign(all, await import(file));
  return all;
}

beforeEach(() => {
  context.available = true;
  for (const name of [
    "HTMLCanvasElement",
    "HTMLDivElement",
    "HTMLSelectElement",
    "HTMLButtonElement",
    "HTMLFormElement",
    "HTMLInputElement",
    "HTMLParagraphElement",
    "HTMLSpanElement",
    "HTMLUListElement",
    "HTMLElement",
    "HTMLDialogElement",
    "HTMLFieldSetElement",
    "HTMLOptGroupElement",
  ]) {
    vi.stubGlobal(name, FakeElement);
  }
  vi.stubGlobal("document", {
    getElementById: (id: string) => {
      requested.push(id);
      return new FakeElement(id);
    },
  });
  vi.stubGlobal("window", bridges);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the page's content security policy", () => {
  it("allows nothing by default: no network, no files beyond the app's own scripts, styles and images", () => {
    const markup = appPage(ROOT);
    const policy = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(markup)?.[1] ?? "";
    expect(policy).toContain("default-src 'none'");
    expect(policy).not.toContain("connect-src");
  });
});

describe("the DOM references", () => {
  it("only asks for ids that exist in the page", async () => {
    await loadAll();
    const markup = appPage(ROOT);
    const ids = new Set([...markup.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
    expect(requested.length).toBeGreaterThan(50);
    expect(requested.filter((id) => !ids.has(id))).toEqual([]);
  });

  it("offers every content mode in the mode dropdown, the clock first, the test pattern only hidden", () => {
    const markup = appPage(ROOT);
    const select = /<select id="screen-mode">([\s\S]*?)<\/select>/.exec(markup)?.[1] ?? "";
    const options = [...select.matchAll(/<option value="([^"]+)"([^>]*)>/g)].map((match) => ({
      value: match[1],
      hidden: /\bhidden\b/.test(match[2] ?? ""),
    }));
    expect(options.map((option) => option.value).toSorted()).toEqual(
      [...BuiltInModeSchema.options].toSorted(),
    );
    expect(options[0]).toEqual({ value: "clock", hidden: false });
    // The test pattern stays selectable from code (hardware test) but is not listed.
    expect(options.filter((option) => option.hidden)).toEqual([{ value: "test", hidden: true }]);
  });

  it("offers the allowed page times in the RSS form, the default first", () => {
    const markup = appPage(ROOT);
    const select = /<select id="rss-page-seconds"[^>]*>([\s\S]*?)<\/select>/.exec(markup)?.[1] ?? "";
    const values = [...select.matchAll(/<option value="([^"]+)"/g)].map((match) => Number(match[1]));
    expect(values).toEqual([...RSS_PAGE_SECONDS]);
    expect(values[0]).toBe(RSS_DEFAULT_PAGE_SECONDS);
  });

  it("asks for every id once", async () => {
    await loadAll();
    expect(new Set(requested).size).toBe(requested.length);
  });

  it("hands out the elements it looked up", async () => {
    const elements = await load();
    expect(elements.canvas).toMatchObject({ id: "preview" });
    expect(elements.btnConnect).toMatchObject({ id: "btn-connect" });
    expect(elements.ctx).toEqual({ fake: "2d" });
  });

  it("fails at start-up when the preview canvas has no 2D context", async () => {
    context.available = false;
    await expect(load()).rejects.toThrow("2D context");
  });
});

describe("the preload bridges", () => {
  it("passes through what the preload exposed", async () => {
    const elements = await loadAll();
    expect(elements.websiteCapture).toBe(bridges.websiteCapture);
    expect(elements.gallery).toBe(bridges.gallery);
    expect(elements.startup).toBe(bridges.startup);
    expect(elements.trayBridge).toBe(bridges.tray);
    expect(elements.systemBridge).toBe(bridges.system);
    expect(elements.appInfo).toBe(bridges.appInfo);
    expect(elements.updates).toBe(bridges.updates);
  });
});

describe("the logger", () => {
  it("forwards every record to the main process", async () => {
    const { logger } = await load();
    bridges.logger.append.mockClear();
    logger.warn("careful");
    expect(bridges.logger.append).toHaveBeenCalledWith("warn", "careful");
  });

  it("cuts a message to the length the main process accepts", async () => {
    const { logger } = await load();
    bridges.logger.append.mockClear();
    logger.error("x".repeat(LOG_MESSAGE_MAX_CHARS + 10));
    const [level, message] = bridges.logger.append.mock.calls[0] as [LogLevel, string];
    expect(tryParseIpcArgs("log:append", [level, message])).not.toBeNull();
    expect(message).toHaveLength(LOG_MESSAGE_MAX_CHARS);
  });
});

describe("the preview canvas context", () => {
  it("is a 2D context that is read often", async () => {
    await load();
    expect(contextRequests).toEqual([["2d", { willReadFrequently: true }]]);
  });
});

it("the style sheet holds the styles of the app first, then those of the editors", () => {
  const styles = appStyles(ROOT);
  expect(styles.indexOf(".form-status")).toBeGreaterThan(-1);
  expect(styles.indexOf(".capi-dialog")).toBeGreaterThan(styles.indexOf(".form-status"));
});
