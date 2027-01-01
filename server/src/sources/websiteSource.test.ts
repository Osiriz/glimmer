import { crc32 } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../../../src/shared/settings";
import type { AppSettings } from "../../../src/shared/settings";
import { decodePng, encodePng } from "../render/pngFrame";
import { createWebsiteSource } from "./websiteSource";
import type { SetupInput } from "./websiteSetup";
import type { WebsiteBrowser, WebsitePage } from "./websiteSource";

vi.mock("../render/pngFrame", { spy: true });

const SETTINGS: AppSettings = { ...DEFAULT_SETTINGS, websiteUrl: "https://example.com/dashboard" };

beforeEach(() => {
  vi.mocked(decodePng).mockClear();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/**
 * The same picture in a file with other bytes: a comment chunk is put in front of the end chunk.
 * @param png the PNG
 * @returns the PNG with the comment
 */
function withComment(png: Uint8Array): Uint8Array {
  const body = Buffer.from("tEXtComment\0other bytes", "latin1");
  const chunk = Buffer.alloc(body.length + 8);
  chunk.writeUInt32BE(body.length - 4, 0);
  body.copy(chunk, 4);
  chunk.writeUInt32BE(crc32(body), body.length + 4);
  return Buffer.concat([png.subarray(0, -12), chunk, png.subarray(-12)]);
}

/**
 * A browser whose pages record what they are asked to do.
 * @param options how the pages behave
 * @param options.loadFails whether loading an address fails
 * @param options.loadHangs whether loading never ends
 * @param options.closeFails whether closing a page fails
 * @returns the browser and what happened to it
 */
function fakeBrowser(
  options: { loadFails?: boolean; loadError?: string; loadHangs?: boolean; closeFails?: boolean } = {},
) {
  const pages: {
    url: string;
    scrolls: [number, number][];
    closed: boolean;
    shade: number;
    commented: boolean;
    captureFails: boolean;
    blocked: boolean;
    onCrash: () => void;
    size: { width: number; height: number };
    inputs: SetupInput[];
    position: unknown;
  }[] = [];
  const browser = { closed: false };
  const value: WebsiteBrowser = {
    newPage: async (size, events): Promise<WebsitePage> => {
      const page = {
        url: "",
        scrolls: [] as [number, number][],
        closed: false,
        shade: 10,
        commented: false,
        captureFails: false,
        blocked: false,
        onCrash: events.onCrash,
        size,
        inputs: [] as SetupInput[],
        position: { x: 0, y: 120 } as unknown,
      };
      pages.push(page);
      return {
        goto: async (url) => {
          page.url = url;
          if (options.loadHangs) await new Promise<never>(() => undefined);
          if (options.loadError !== undefined) throw new Error(options.loadError);
          if (options.loadFails)
            throw new Error("net::ERR_NAME_NOT_RESOLVED at https://secret.example/?token=1");
        },
        scrollTo: async (x, y) => {
          page.scrolls.push([x, y]);
        },
        screenshot: async () => {
          if (page.captureFails) throw new Error("no picture");
          const png = encodePng({ width: 1, height: 1, data: new Uint8Array([page.shade, 0, 0, 255]) });
          return page.commented ? withComment(png) : png;
        },
        reachedBlockedAddress: () => page.blocked,
        scrollPosition: async () => page.position,
        input: async (input) => void page.inputs.push(input),
        close: async () => {
          page.closed = true;
          if (options.closeFails) throw new Error("already closed");
        },
      };
    },
    close: async () => {
      browser.closed = true;
    },
  };
  return { value, pages, browser };
}

/**
 * A website source over a fake browser and a spy on the display.
 * @param browserOptions how the browser behaves
 * @param extra what else differs
 * @param extra.now the clock
 * @returns the source and its fakes
 */
function setup(browserOptions: Parameters<typeof fakeBrowser>[0] = {}, extra: { now?: () => number } = {}) {
  const fake = fakeBrowser(browserOptions);
  const launch = vi.fn(async () => fake.value);
  const submit = vi.fn();
  const log = { info: vi.fn(), warn: vi.fn(), debug: vi.fn() };
  const source = createWebsiteSource({
    launch,
    display: { submit, frameSize: () => ({ width: 320, height: 480 }) },
    log,
    ...extra,
  });
  return { source, launch, submit, log, ...fake };
}

describe("createWebsiteSource", () => {
  it("opens nothing until it is shown, and says whether the address is usable", async () => {
    const { source, launch } = setup();
    expect(launch).not.toHaveBeenCalled();
    expect(await source.usableModes(SETTINGS)).toEqual(["website"]);
    expect(await source.usableModes({ ...SETTINGS, websiteUrl: "" })).toEqual([]);
    expect(await source.usableModes({ ...SETTINGS, websiteUrl: "http://127.0.0.1:8080/" })).toEqual([]);
  });

  it("loads the page at the display's size and sends what changed, once a second", async () => {
    const { source, pages, submit } = setup();
    await source.show(SETTINGS, "website");
    expect(pages[0]).toMatchObject({
      url: "https://example.com/dashboard",
      size: { width: 320, height: 480 },
    });
    expect(pages[0]!.scrolls).toEqual([]);

    await vi.advanceTimersByTimeAsync(1000);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit.mock.calls[0]![0]).toMatchObject({ width: 1, height: 1 });
    // The same page again is not sent again.
    await vi.advanceTimersByTimeAsync(2000);
    expect(submit).toHaveBeenCalledTimes(1);
    pages[0]!.shade = 99;
    await vi.advanceTimersByTimeAsync(1000);
    expect(submit).toHaveBeenCalledTimes(2);
    await source.hide();
  });

  it("sends the same picture only once, also when its PNG has other bytes", async () => {
    const { source, pages, submit, log } = setup();
    await source.show(SETTINGS, "website");
    await vi.advanceTimersByTimeAsync(1000);
    pages[0]!.commented = true;
    await vi.advanceTimersByTimeAsync(1000);
    expect(log.warn).not.toHaveBeenCalled();
    expect(submit).toHaveBeenCalledTimes(1);
    await source.hide();
    // A page that is opened again is sent again.
    await source.show(SETTINGS, "website");
    await vi.advanceTimersByTimeAsync(1000);
    expect(submit).toHaveBeenCalledTimes(2);
    await source.hide();
  });

  it("decodes an unchanged picture only once", async () => {
    const { source } = setup();
    await source.show(SETTINGS, "website");
    await vi.advanceTimersByTimeAsync(3000);
    expect(decodePng).toHaveBeenCalledTimes(1);
    await source.hide();
  });

  it("warns again when a capture fails after an unchanged picture in between", async () => {
    const { source, pages, log, submit } = setup();
    await source.show(SETTINGS, "website");
    await vi.advanceTimersByTimeAsync(1000);
    pages[0]!.captureFails = true;
    await vi.advanceTimersByTimeAsync(2000);
    expect(log.warn).toHaveBeenCalledTimes(1);
    pages[0]!.captureFails = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(submit).toHaveBeenCalledTimes(1);
    pages[0]!.captureFails = true;
    await vi.advanceTimersByTimeAsync(1000);
    expect(log.warn).toHaveBeenCalledTimes(2);
    await source.hide();
  });

  it("stops capturing a page that reached an address of the server itself, and says so once", async () => {
    const { source, pages, submit, log } = setup();
    await source.show(SETTINGS, "website");
    await vi.advanceTimersByTimeAsync(1000);
    expect(submit).toHaveBeenCalledTimes(1);

    // A redirect or a WebSocket of the page went to the server itself.
    pages[0]!.blocked = true;
    pages[0]!.shade = 99;
    await vi.advanceTimersByTimeAsync(3000);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn.mock.calls[0]![0]).not.toContain("example.com");
    expect(String(log.warn.mock.calls[0]![0])).toMatch(/\S/);

    // A new page (shown again) is captured again.
    await source.hide();
    await source.show(SETTINGS, "website");
    await vi.advanceTimersByTimeAsync(1000);
    expect(submit).toHaveBeenCalledTimes(2);
    await source.hide();
  });

  it("scrolls to the position saved for this address, and only for it", async () => {
    const saved = { url: "https://example.com/dashboard", x: 0, y: 120 };
    const first = setup();
    await first.source.show({ ...SETTINGS, websiteScroll: saved }, "website");
    expect(first.pages[0]!.scrolls).toEqual([[0, 120]]);
    await first.source.hide();

    const other = setup();
    await other.source.show(
      { ...SETTINGS, websiteScroll: { ...saved, url: "https://example.com/other" } },
      "website",
    );
    expect(other.pages[0]!.scrolls).toEqual([]);
    await other.source.hide();

    const top = setup();
    await top.source.show({ ...SETTINGS, websiteScroll: { ...saved, y: 0 } }, "website");
    expect(top.pages[0]!.scrolls).toEqual([]);
    await top.source.hide();
  });

  it("refuses an address that points to the server itself, before it starts a browser", async () => {
    const { source, launch } = setup();
    await expect(
      source.show({ ...SETTINGS, websiteUrl: "http://localhost:8080/" }, "website"),
    ).rejects.toThrow();
    expect(launch).not.toHaveBeenCalled();
  });

  it("closes the page and the browser when it is taken off, and stops capturing", async () => {
    const { source, pages, browser, submit } = setup();
    await source.show(SETTINGS, "website");
    await source.hide();
    expect(pages[0]!.closed).toBe(true);
    expect(browser.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(submit).not.toHaveBeenCalled();
    // Taking it off again does nothing.
    await source.hide();
  });

  it("starts a new browser and page every time it is shown", async () => {
    const { source, pages, launch } = setup();
    await source.show(SETTINGS, "website");
    await source.hide();
    await source.show(SETTINGS, "website");
    expect(launch).toHaveBeenCalledTimes(2);
    expect(pages).toHaveLength(2);
    await source.shutdown();
  });

  it("fails without the address when the page cannot be loaded, and cleans up", async () => {
    const { source, pages, browser } = setup({ loadFails: true });
    const error = await source.show(SETTINGS, "website").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(String((error as Error).message)).not.toContain("secret.example");
    expect(pages[0]!.closed).toBe(true);
    expect(browser.closed).toBe(true);
  });

  it("cleans up when the browser cannot be started", async () => {
    const { source } = setup();
    const failing = createWebsiteSource({
      launch: async () => {
        throw new Error("no sandbox");
      },
      display: { submit: vi.fn(), frameSize: () => ({ width: 320, height: 480 }) },
      log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
    });
    await expect(failing.show(SETTINGS, "website")).rejects.toThrow("no sandbox");
    expect(source).toBeDefined();
  });

  it("closes a browser that comes up after the source was taken off, and opens no page in it", async () => {
    const { source, launch, value, pages, browser } = setup();
    let started!: () => void;
    launch.mockImplementationOnce(() => new Promise((resolve) => (started = () => resolve(value))));
    const showing = source.show(SETTINGS, "website");
    await vi.advanceTimersByTimeAsync(0);
    const hidden = source.hide();
    started();
    await Promise.all([showing, hidden]);
    expect(browser.closed).toBe(true);
    expect(pages).toHaveLength(0);
    await source.hide();
  });

  it("shows a page that is slow to load as far as it got, after the load timeout", async () => {
    const { source, pages, submit, log } = setup({ loadHangs: true });
    const shown = source.show(SETTINGS, "website");
    await vi.advanceTimersByTimeAsync(30_000);
    await shown;
    expect(pages[0]!.url).toBe("https://example.com/dashboard");
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("30 s"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(submit).toHaveBeenCalledTimes(1);
    await source.hide();
  });

  it("keeps going when a capture fails, and warns once for the series", async () => {
    const { source, pages, submit, log } = setup();
    await source.show(SETTINGS, "website");
    const page = pages[0]!;
    page.shade = 0;
    // A page that returns bytes that are no PNG.
    const broken = createWebsiteSource({
      launch: async () => ({
        newPage: async () => ({
          goto: async () => undefined,
          scrollTo: async () => undefined,
          screenshot: async () => new Uint8Array([1, 2, 3]),
          reachedBlockedAddress: () => false,
          scrollPosition: async () => null,
          input: async () => undefined,
          close: async () => undefined,
        }),
        close: async () => undefined,
      }),
      display: { submit, frameSize: () => ({ width: 320, height: 480 }) },
      log,
    });
    await broken.show(SETTINGS, "website");
    await vi.advanceTimersByTimeAsync(2000);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.debug).toHaveBeenCalled();
    await broken.hide();
    await source.hide();
  });

  it("describes a capture that fails with something that is no Error", async () => {
    const log = { info: vi.fn(), warn: vi.fn(), debug: vi.fn() };
    const source = createWebsiteSource({
      launch: async () => ({
        newPage: async () => ({
          goto: async () => undefined,
          scrollTo: async () => undefined,
          screenshot: () => Promise.reject("odd"),
          reachedBlockedAddress: () => false,
          scrollPosition: async () => null,
          input: async () => undefined,
          close: async () => undefined,
        }),
        close: async () => undefined,
      }),
      display: { submit: vi.fn(), frameSize: () => ({ width: 320, height: 480 }) },
      log,
    });
    await source.show(SETTINGS, "website");
    await vi.advanceTimersByTimeAsync(1000);
    expect(String(log.warn.mock.calls[0]?.[0])).toContain("odd");
    await source.hide();
  });

  it("ignores a picture of a page that was replaced while it was captured", async () => {
    let release!: () => void;
    const submit = vi.fn();
    const pagesMade: { crash: () => void }[] = [];
    let first = true;
    const source = createWebsiteSource({
      launch: async () => ({
        newPage: async (_size, events) => {
          pagesMade.push({ crash: events.onCrash });
          const slow = first;
          first = false;
          return {
            goto: async () => undefined,
            scrollTo: async () => undefined,
            screenshot: async () => {
              if (slow) await new Promise<void>((resolve) => (release = resolve));
              return encodePng({ width: 1, height: 1, data: new Uint8Array([5, 0, 0, 255]) });
            },
            reachedBlockedAddress: () => false,
            scrollPosition: async () => null,
            input: async () => undefined,
            close: async () => undefined,
          };
        },
        close: async () => undefined,
      }),
      display: { submit, frameSize: () => ({ width: 320, height: 480 }) },
      log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
      now: () => 100_000,
    });
    await source.show(SETTINGS, "website");
    await vi.advanceTimersByTimeAsync(1000);
    // The first page is being captured when it crashes and a new one replaces it.
    pagesMade[0]!.crash();
    await vi.advanceTimersByTimeAsync(0);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(submit).not.toHaveBeenCalled();
    await source.hide();
  });

  it("does not arm another capture when it was taken off while one was running", async () => {
    let release!: () => void;
    const submit = vi.fn();
    const source = createWebsiteSource({
      launch: async () => ({
        newPage: async () => ({
          goto: async () => undefined,
          scrollTo: async () => undefined,
          screenshot: async () => {
            await new Promise<void>((resolve) => (release = resolve));
            return encodePng({ width: 1, height: 1, data: new Uint8Array([5, 0, 0, 255]) });
          },
          reachedBlockedAddress: () => false,
          scrollPosition: async () => null,
          input: async () => undefined,
          close: async () => undefined,
        }),
        close: async () => undefined,
      }),
      display: { submit, frameSize: () => ({ width: 320, height: 480 }) },
      log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
    });
    await source.show(SETTINGS, "website");
    await vi.advanceTimersByTimeAsync(1000);
    await source.hide();
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(submit).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  describe("after a crash of the page", () => {
    it("opens a new page, scrolled to the same place", async () => {
      const { source, pages } = setup();
      await source.show(
        { ...SETTINGS, websiteScroll: { url: "https://example.com/dashboard", x: 5, y: 7 } },
        "website",
      );
      pages[0]!.onCrash();
      await vi.advanceTimersByTimeAsync(0);
      expect(pages).toHaveLength(2);
      expect(pages[0]!.closed).toBe(true);
      expect(pages[1]!.url).toBe("https://example.com/dashboard");
      expect(pages[1]!.scrolls).toEqual([[5, 7]]);
      await source.hide();
    });

    it("does not reload again within five seconds", async () => {
      let clock = 100_000;
      const { source, pages, log, submit } = setup({ closeFails: true }, { now: () => clock });
      await source.show(SETTINGS, "website");
      pages[0]!.onCrash();
      await vi.advanceTimersByTimeAsync(0);
      clock += 1000;
      pages[1]!.onCrash();
      await vi.advanceTimersByTimeAsync(0);
      expect(pages).toHaveLength(2);
      expect(log.warn).toHaveBeenCalledTimes(2);
      // With no page, the capture finds nothing to capture.
      await vi.advanceTimersByTimeAsync(3000);
      expect(submit).not.toHaveBeenCalled();
      await source.hide();
    });

    it("ignores the crash of a page that was replaced already", async () => {
      const { source, pages } = setup();
      await source.show(SETTINGS, "website");
      const old = pages[0]!.onCrash;
      old();
      await vi.advanceTimersByTimeAsync(0);
      old();
      await vi.advanceTimersByTimeAsync(0);
      expect(pages).toHaveLength(2);
      await source.hide();
    });

    it("says so when the new page cannot be loaded", async () => {
      let fail = false;
      const log = { info: vi.fn(), warn: vi.fn(), debug: vi.fn() };
      const crashes: (() => void)[] = [];
      const source = createWebsiteSource({
        launch: async () => ({
          newPage: async (_size, events) => {
            crashes.push(events.onCrash);
            return {
              goto: async () => {
                if (fail) throw new Error("offline");
              },
              scrollTo: async () => undefined,
              screenshot: async () =>
                encodePng({ width: 1, height: 1, data: new Uint8Array([1, 0, 0, 255]) }),
              reachedBlockedAddress: () => false,
              scrollPosition: async () => null,
              input: async () => undefined,
              close: async () => undefined,
            };
          },
          close: async () => undefined,
        }),
        display: { submit: vi.fn(), frameSize: () => ({ width: 320, height: 480 }) },
        log,
      });
      await source.show(SETTINGS, "website");
      fail = true;
      crashes[0]!();
      await vi.advanceTimersByTimeAsync(0);
      expect(log.warn).toHaveBeenCalledTimes(2);
      for (const call of log.warn.mock.calls) expect(String(call[0])).toMatch(/\S/);
      await source.hide();
    });
  });

  it("waits the whole load timeout, 30 s by default, and not a moment less", async () => {
    const { source, pages } = setup({ loadHangs: true });
    let done = false;
    const shown = source.show(SETTINGS, "website").then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(29_999);
    expect(pages).toHaveLength(1);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await shown;
    expect(done).toBe(true);
    await source.hide();
  });

  it("waits the load timeout that was asked for", async () => {
    const fake = fakeBrowser({ loadHangs: true });
    const source = createWebsiteSource({
      launch: async () => fake.value,
      display: { submit: vi.fn(), frameSize: () => ({ width: 320, height: 480 }) },
      log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
      loadTimeoutMs: 2000,
    });
    let done = false;
    const shown = source.show(SETTINGS, "website").then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(1999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await shown;
    expect(done).toBe(true);
    await source.hide();
  });

  it("keeps the system's error as the cause of a page that cannot be loaded", async () => {
    const { source } = setup({ loadFails: true });
    const error = (await source.show(SETTINGS, "website").catch((caught: unknown) => caught)) as Error;
    expect((error.cause as Error).message).toContain("ERR_NAME_NOT_RESOLVED");
    expect(error.message).toContain("net::ERR_NAME_NOT_RESOLVED");
    expect(error.message).toMatch(/\S/);
  });

  it("adds nothing to the message when the browser names no error code", async () => {
    const { source } = setup({ loadError: "Timeout at https://secret.example/?token=1" });
    await expect(source.show(SETTINGS, "website")).rejects.toThrow(/loaded\.$/);
  });

  it("scrolls to a position that is only to the side, too", async () => {
    const { source, pages } = setup();
    await source.show(
      {
        ...SETTINGS,
        websiteScroll: { url: "https://example.com/dashboard", x: 30, y: 0 },
      },
      "website",
    );
    expect(pages[0]!.scrolls).toEqual([[30, 0]]);
    await source.hide();
  });

  it("has no timer left once it is taken off", async () => {
    const { source } = setup();
    await source.show(SETTINGS, "website");
    expect(vi.getTimerCount()).toBe(1);
    await source.hide();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("runs one capture loop only when it is shown again while a capture of the earlier show is running", async () => {
    let release!: () => void;
    let first = true;
    const source = createWebsiteSource({
      launch: async () => ({
        newPage: async () => {
          const slow = first;
          first = false;
          return {
            goto: async () => undefined,
            scrollTo: async () => undefined,
            screenshot: async () => {
              if (slow) await new Promise<void>((resolve) => (release = resolve));
              return encodePng({ width: 1, height: 1, data: new Uint8Array([5, 0, 0, 255]) });
            },
            reachedBlockedAddress: () => false,
            scrollPosition: async () => null,
            input: async () => undefined,
            close: async () => undefined,
          };
        },
        close: async () => undefined,
      }),
      display: { submit: vi.fn(), frameSize: () => ({ width: 320, height: 480 }) },
      log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
    });
    await source.show(SETTINGS, "website");
    await vi.advanceTimersByTimeAsync(1000);
    await source.hide();
    await source.show(SETTINGS, "website");
    expect(vi.getTimerCount()).toBe(1);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(1);
    await source.hide();
  });

  describe("crashes of pages that were replaced", () => {
    it("ignores a second call of the crash signal of a page that was replaced, and leaves the new page alone", async () => {
      const { source, pages, log } = setup({}, { now: () => 100_000 });
      await source.show(SETTINGS, "website");
      const old = pages[0]!.onCrash;
      old();
      await vi.advanceTimersByTimeAsync(0);
      old();
      await vi.advanceTimersByTimeAsync(0);
      expect(pages).toHaveLength(2);
      expect(pages[1]!.closed).toBe(false);
      expect(log.warn).toHaveBeenCalledTimes(1);
      expect(String(log.warn.mock.calls[0]![0])).toMatch(/\S/);
      await source.hide();
    });

    it("ignores the crash signal of a page of an earlier show", async () => {
      const { source, pages } = setup();
      await source.show(SETTINGS, "website");
      const old = pages[0]!.onCrash;
      await source.hide();
      await source.show(SETTINGS, "website");
      old();
      await vi.advanceTimersByTimeAsync(0);
      expect(pages).toHaveLength(2);
      expect(pages[1]!.closed).toBe(false);
      await source.hide();
    });

    it("reloads after exactly the shortest time between two crashes, not before", async () => {
      let clock = 100_000;
      const { source, pages, log } = setup({}, { now: () => clock });
      await source.show(SETTINGS, "website");
      pages[0]!.onCrash();
      await vi.advanceTimersByTimeAsync(0);
      expect(pages).toHaveLength(2);
      clock += 4999;
      pages[1]!.onCrash();
      await vi.advanceTimersByTimeAsync(0);
      expect(pages).toHaveLength(2);
      expect(log.warn).toHaveBeenCalledTimes(2);
      expect(String(log.warn.mock.calls[1]![0])).toMatch(/\S/);
      await source.hide();

      const again = setup({}, { now: () => clock });
      await again.source.show(SETTINGS, "website");
      again.pages[0]!.onCrash();
      await vi.advanceTimersByTimeAsync(0);
      clock += 5000;
      again.pages[1]!.onCrash();
      await vi.advanceTimersByTimeAsync(0);
      expect(again.pages).toHaveLength(3);
      await again.source.hide();
    });

    it("opens another page when the first one crashes while it is being opened", async () => {
      let opened = 0;
      const source = createWebsiteSource({
        launch: async () => ({
          newPage: async (_size, events) => {
            opened++;
            // No page is known yet when the signal comes.
            if (opened === 1) events.onCrash();
            return {
              goto: async () => undefined,
              scrollTo: async () => undefined,
              screenshot: async () =>
                encodePng({ width: 1, height: 1, data: new Uint8Array([1, 0, 0, 255]) }),
              reachedBlockedAddress: () => false,
              scrollPosition: async () => null,
              input: async () => undefined,
              close: async () => undefined,
            };
          },
          close: async () => undefined,
        }),
        display: { submit: vi.fn(), frameSize: () => ({ width: 320, height: 480 }) },
        log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
      });
      await source.show(SETTINGS, "website");
      await vi.advanceTimersByTimeAsync(0);
      expect(opened).toBe(2);
      await source.hide();
    });

    it("closes a page that crashed while it was being opened and shows the one that replaced it", async () => {
      const made: { shade: number; closed: boolean }[] = [];
      const submit = vi.fn();
      const source = createWebsiteSource({
        launch: async () => ({
          newPage: async (_size, events) => {
            const page = { shade: made.length + 1, closed: false };
            made.push(page);
            if (made.length === 1) events.onCrash();
            return {
              goto: async () => undefined,
              scrollTo: async () => undefined,
              screenshot: async () =>
                encodePng({ width: 1, height: 1, data: new Uint8Array([page.shade, 0, 0, 255]) }),
              reachedBlockedAddress: () => false,
              scrollPosition: async () => null,
              input: async () => undefined,
              close: async () => {
                page.closed = true;
                // A page that cannot be closed any more is no reason to fail.
                throw new Error("already closed");
              },
            };
          },
          close: async () => undefined,
        }),
        display: { submit, frameSize: () => ({ width: 320, height: 480 }) },
        log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
      });
      await source.show(SETTINGS, "website");
      await vi.advanceTimersByTimeAsync(1000);
      expect(made.map((page) => page.closed)).toStrictEqual([true, false]);
      expect(submit).toHaveBeenCalledTimes(1);
      expect(submit.mock.calls[0]?.[0].data[0]).toBe(2);
      await source.hide();
    });

    it("closes a page that was still being opened when the source was hidden, and captures nothing", async () => {
      const gate = { open: () => undefined as void };
      const opening = new Promise<void>((resolve) => {
        gate.open = resolve;
      });
      const closed: boolean[] = [];
      const submit = vi.fn();
      const source = createWebsiteSource({
        launch: async () => ({
          newPage: async () => {
            await opening;
            closed.push(false);
            const index = closed.length - 1;
            return {
              goto: async () => undefined,
              scrollTo: async () => undefined,
              screenshot: async () =>
                encodePng({ width: 1, height: 1, data: new Uint8Array([1, 0, 0, 255]) }),
              reachedBlockedAddress: () => false,
              scrollPosition: async () => null,
              input: async () => undefined,
              close: async () => {
                closed[index] = true;
              },
            };
          },
          close: async () => undefined,
        }),
        display: { submit, frameSize: () => ({ width: 320, height: 480 }) },
        log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
      });
      const showing = source.show(SETTINGS, "website");
      await vi.advanceTimersByTimeAsync(0);
      await source.hide();
      gate.open();
      await showing;
      await vi.advanceTimersByTimeAsync(5000);
      expect(closed).toStrictEqual([true]);
      expect(submit).not.toHaveBeenCalled();
    });

    it("keeps its loop going without a page, also after a page was found on a refused address", async () => {
      const { source, pages, submit } = setup({}, { now: () => 100_000 });
      await source.show(SETTINGS, "website");
      pages[0]!.blocked = true;
      await vi.advanceTimersByTimeAsync(1000);
      // It crashes, is replaced, and the new one crashes within five seconds: no page is left.
      pages[0]!.onCrash();
      await vi.advanceTimersByTimeAsync(0);
      pages[1]!.onCrash();
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(3000);
      expect(submit).not.toHaveBeenCalled();
      await source.hide();
    });
  });

  it("does not mind a scroll that fails", async () => {
    const source = createWebsiteSource({
      launch: async () => ({
        newPage: async () => ({
          goto: async () => undefined,
          scrollTo: () => Promise.reject(new Error("closed")),
          screenshot: async () => encodePng({ width: 1, height: 1, data: new Uint8Array([1, 0, 0, 255]) }),
          reachedBlockedAddress: () => false,
          scrollPosition: async () => null,
          input: async () => undefined,
          close: async () => undefined,
        }),
        close: async () => undefined,
      }),
      display: { submit: vi.fn(), frameSize: () => ({ width: 320, height: 480 }) },
      log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
    });
    await source.show(
      { ...SETTINGS, websiteScroll: { url: "https://example.com/dashboard", x: 1, y: 2 } },
      "website",
    );
    await source.hide();
  });
});

/**
 * A source over a browser that a test can end, and whose answers it sets.
 * @returns the source, the ends of its browsers and what they answer
 */
function endable() {
  const answer = { status: 200 as number | undefined, fails: false };
  const lost: (() => void)[] = [];
  const crash: (() => void)[] = [];
  const launch = vi.fn(async (onLost: () => void): Promise<WebsiteBrowser> => {
    lost.push(onLost);
    return {
      newPage: async (_size, events) => {
        crash.push(events.onCrash);
        return {
          goto: async () => {
            if (answer.fails)
              throw new Error("net::ERR_CONNECTION_REFUSED at https://secret.example/?token=1");
            return answer.status;
          },
          scrollTo: async () => undefined,
          screenshot: async () => encodePng({ width: 1, height: 1, data: new Uint8Array([1, 0, 0, 255]) }),
          reachedBlockedAddress: () => false,
          scrollPosition: async () => null,
          input: async () => undefined,
          close: async () => undefined,
        };
      },
      close: async () => {
        throw new Error("already closed");
      },
    };
  });
  const log = { info: vi.fn(), warn: vi.fn(), debug: vi.fn() };
  const submit = vi.fn();
  const source = createWebsiteSource({
    launch,
    display: { submit, frameSize: () => ({ width: 320, height: 480 }) },
    log,
  });
  return { answer, crash, lost, launch, log, submit, source };
}

describe("a browser that ends on its own", () => {
  it("is started again at once, and later when the page cannot be loaded then", async () => {
    const { answer, lost, launch, log, submit, source } = endable();
    await source.show(SETTINGS, "website");
    lost[0]!();
    await vi.advanceTimersByTimeAsync(1000);
    expect(launch).toHaveBeenCalledTimes(2);
    expect(submit).toHaveBeenCalledTimes(1);
    // An old browser has nothing to say any more.
    lost[0]!();
    expect(log.warn).toHaveBeenCalledTimes(1);

    answer.fails = true;
    await vi.advanceTimersByTimeAsync(10_000);
    lost[1]!();
    await vi.advanceTimersByTimeAsync(0);
    expect(launch).toHaveBeenCalledTimes(3);
    const last = String(log.warn.mock.calls.at(-1)![0]);
    expect(last).toContain("ERR_CONNECTION_REFUSED");
    expect(last).not.toContain("secret");
    expect(last).toMatch(/\b60 s/);
    answer.fails = false;
    submit.mockClear();
    await vi.advanceTimersByTimeAsync(62_000);
    expect(submit).toHaveBeenCalledTimes(1);
    await source.hide();
  });

  it("is left alone when the source is taken off while it waits or starts", async () => {
    const waiting = endable();
    await waiting.source.show(SETTINGS, "website");
    waiting.lost[0]!();
    await vi.advanceTimersByTimeAsync(0);
    waiting.lost[1]!();
    await waiting.source.hide();
    expect(vi.getTimerCount()).toBe(0);

    const starting = endable();
    await starting.source.show(SETTINGS, "website");
    starting.lost[0]!();
    await starting.source.hide();
    await vi.advanceTimersByTimeAsync(0);
    expect(starting.launch).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not try again when a reload fails after the source was taken off", async () => {
    const { lost, launch, log, source } = endable();
    await source.show(SETTINGS, "website");
    launch.mockRejectedValueOnce(new Error("no Chromium"));
    lost[0]!();
    const hidden = source.hide();
    await vi.advanceTimersByTimeAsync(0);
    await hidden;
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is loaded once when the browser ends while a reload of a crashed page is planned", async () => {
    const { crash, lost, launch, source } = endable();
    await source.show(SETTINGS, "website");
    crash[0]!();
    await vi.advanceTimersByTimeAsync(0);
    crash[1]!();
    await vi.advanceTimersByTimeAsync(10_000);
    lost[0]!();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(launch).toHaveBeenCalledTimes(2);
    expect(crash).toHaveLength(3);
    await source.hide();
  });
});

describe("a page that answers with an error", () => {
  it("is shown, and its status is logged once until a load works", async () => {
    const { answer, log, source } = endable();
    const load = async (status: number | undefined): Promise<void> => {
      answer.status = status;
      await source.show(SETTINGS, "website");
      await source.hide();
    };
    await load(404);
    await load(404);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("404"));
    await load(399);
    await load(400);
    expect(log.warn).toHaveBeenCalledTimes(2);
    await load(undefined);
    expect(log.warn).toHaveBeenCalledTimes(2);
  });
});

describe("the remote of the website source", () => {
  it("shows, scrolls and enters into the page on the display", async () => {
    const { source, pages } = setup();
    await source.show(SETTINGS, "website");
    expect(decodePng((await source.remote!.picture())!).data[0]).toBe(10);
    await source.remote!.input({ type: "key", key: "Enter" });
    expect(pages[0]!.inputs).toEqual([{ type: "key", key: "Enter" }]);
    expect(await source.remote!.scrollPosition()).toEqual({ x: 0, y: 120 });
    pages[0]!.position = { x: "far", y: -1 };
    expect(await source.remote!.scrollPosition()).toBeNull();
    await source.hide();
  });

  it("has nothing to show and takes no input without a page", async () => {
    const { source } = setup();
    expect(await source.remote!.picture()).toBeNull();
    expect(await source.remote!.scrollPosition()).toBeNull();
    await expect(source.remote!.input({ type: "text", text: "a" })).resolves.toBeUndefined();
  });

  it("neither shows nor enters into a page that reached a refused address", async () => {
    const { source, pages } = setup();
    await source.show(SETTINGS, "website");
    pages[0]!.blocked = true;
    expect(await source.remote!.picture()).toBeNull();
    await source.remote!.input({ type: "click", x: 1, y: 1 });
    expect(pages[0]!.inputs).toEqual([]);
    await source.hide();
  });
});
