import { describe, expect, it, vi } from "vitest";
import * as z from "zod";
import type { DisplaySize } from "../../../src/shared/display/panelDriver";
import { ChromiumCardHost } from "./chromiumCardHost";
import type { CardBrowser, CardPage, CardPageEvents, ChromiumCardHostOptions } from "./chromiumCardHost";
import { encodePng } from "./pngFrame";

const CardSchema = z.object({ text: z.string() });

/**
 * A PNG of 2×1 pixels in one colour.
 * @param red the red of the colour
 * @returns the PNG
 */
function png(red: number): Uint8Array {
  return encodePng({ width: 2, height: 1, data: new Uint8Array([red, 0, 0, 255, red, 0, 0, 255]) });
}

/** A page that records what it gets. */
class FakePage implements CardPage {
  readonly delivered: unknown[] = [];
  readonly goto = vi.fn(async (_url: string) => undefined);
  readonly setViewport = vi.fn(async (_size: DisplaySize) => undefined);
  readonly close = vi.fn(async () => undefined);
  shot: () => Promise<Uint8Array> = async () => png(10);
  events: CardPageEvents | null = null;

  async deliver(card: unknown): Promise<void> {
    this.delivered.push(card);
  }

  screenshot(): Promise<Uint8Array> {
    return this.shot();
  }
}

/**
 * A host over a browser whose pages are handed out in order.
 * @param pages the pages the browser opens, in order
 * @param overrides options that differ
 * @returns the host, its options and the browser
 */
function setup(pages: FakePage[], overrides: Partial<ChromiumCardHostOptions> = {}) {
  let next = 0;
  const browser: CardBrowser = {
    newPage: vi.fn(async (_size: DisplaySize, events: CardPageEvents) => {
      const page = pages[next++]!;
      page.events = events;
      return page;
    }),
  };
  const options: ChromiumCardHostOptions = {
    browser,
    indexPath: "/app/dist/templates/clock/index.html",
    cardSchema: CardSchema,
    size: () => ({ width: 320, height: 480 }),
    onRendered: vi.fn(),
    log: { warn: vi.fn(), debug: vi.fn() },
    ...overrides,
  };
  return { host: new ChromiumCardHost(options), options, browser };
}

/**
 * Let pending promise callbacks run.
 * @returns resolves on the next turn of the event loop
 */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("opening", () => {
  it("opens the page with the shape of the display", async () => {
    const { host, browser } = setup([new FakePage()], { round: () => true });
    await host.open();
    expect(vi.mocked(browser.newPage).mock.calls[0]![2]).toBe(true);
  });

  it("loads the template as a file URL at the display's size, once, and replays the latest card", async () => {
    const page = new FakePage();
    const { host, browser } = setup([page]);
    host.sendCard({ text: "early" });
    await Promise.all([host.open(), host.open()]);
    await host.open();
    expect(browser.newPage).toHaveBeenCalledTimes(1);
    expect(vi.mocked(browser.newPage).mock.calls[0]![0]).toEqual({ width: 320, height: 480 });
    expect(page.goto.mock.calls[0]![0]).toMatch(/^file:\/\/.*\/templates\/clock\/index\.html$/);
    await settle();
    expect(page.delivered).toEqual([{ text: "early" }]);
    host.sendCard({ text: "next" });
    await settle();
    expect(page.delivered).toEqual([{ text: "early" }, { text: "next" }]);
  });

  it("drops a card that does not match the schema", async () => {
    const page = new FakePage();
    const { host, options } = setup([page]);
    await host.open();
    expect(host.sendCard({ text: 42 })).toBe(false);
    await settle();
    expect(page.delivered).toEqual([]);
    expect(options.log.warn).toHaveBeenCalledTimes(1);
  });

  it("reports a repeated rejection once, and again after a good card", () => {
    const { host, options } = setup([]);
    host.sendCard({ text: 42 });
    host.sendCard({ text: 43 });
    expect(options.log.warn).toHaveBeenCalledTimes(1);
    expect(options.log.warn).toHaveBeenCalledWith(expect.stringContaining("at text (invalid_type)"));
    expect(host.sendCard({ text: "good" })).toBe(true);
    host.sendCard({ text: 42 });
    expect(options.log.warn).toHaveBeenCalledTimes(2);
  });

  it("copes with a schema that does not say why", () => {
    const { host, options } = setup([], { cardSchema: { safeParse: () => ({ success: false }) } });
    expect(host.sendCard({ text: "x" })).toBe(false);
    expect(options.log.warn).toHaveBeenCalledTimes(1);
  });

  it("closes a page that failed to load, so that the next open starts afresh", async () => {
    const broken = new FakePage();
    broken.goto.mockRejectedValueOnce(new Error("net::ERR_FILE_NOT_FOUND"));
    // A page that cannot even be closed any more is forgotten all the same.
    broken.close.mockRejectedValueOnce(new Error("Target closed"));
    const good = new FakePage();
    const { host } = setup([broken, good]);
    await expect(host.open()).rejects.toThrow("ERR_FILE_NOT_FOUND");
    expect(broken.close).toHaveBeenCalled();
    await host.open();
    expect(good.goto).toHaveBeenCalled();
  });

  it("closes a page that opened after a close, and does not mark a page loaded after a close", async () => {
    let release!: (page: CardPage) => void;
    const late = new FakePage();
    late.close.mockRejectedValueOnce(new Error("Target closed"));
    const browser: CardBrowser = { newPage: () => new Promise((resolve) => (release = resolve)) };
    const { host } = setup([], { browser });
    const opening = host.open();
    host.close();
    release(late);
    await opening;
    expect(late.close).toHaveBeenCalled();
    expect(await host.capture()).toBeNull();

    let loaded!: () => void;
    const slow = new FakePage();
    slow.goto.mockImplementationOnce(() => new Promise((resolve) => (loaded = () => resolve(undefined))));
    const second = setup([slow]);
    second.host.sendCard({ text: "x" });
    const loading = second.host.open();
    await settle();
    second.host.close();
    loaded();
    await loading;
    expect(slow.delivered).toEqual([]);

    const failing = new FakePage();
    let fail!: () => void;
    failing.goto.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (fail = () => reject(new Error("aborted")))),
    );
    const third = setup([failing, new FakePage()]);
    const failingOpen = third.host.open();
    await settle();
    third.host.close();
    third.host.close();
    fail();
    await expect(failingOpen).rejects.toThrow("aborted");
  });
});

it("loads a page of its own when it is opened again while the closed one was still loading", async () => {
  const aborted = new FakePage();
  let fail!: () => void;
  aborted.goto.mockImplementationOnce(
    () => new Promise((_resolve, reject) => (fail = () => reject(new Error("Target closed")))),
  );
  const next = new FakePage();
  let loaded!: () => void;
  next.goto.mockImplementationOnce(() => new Promise((resolve) => (loaded = () => resolve(undefined))));
  const { host, browser } = setup([aborted, next]);
  const first = host.open();
  await settle();
  host.close();
  const second = host.open();
  fail();
  await expect(first).rejects.toThrow("Target closed");
  await settle();
  // The end of the first load does not take the second one for finished.
  const third = host.open();
  loaded();
  await Promise.all([second, third]);
  expect(browser.newPage).toHaveBeenCalledTimes(2);
  expect(await host.capture()).toMatchObject({ changed: true });
});

it("opens one page when it is opened twice after a close, whatever the closed load does meanwhile", async () => {
  const aborted = new FakePage();
  let fail!: () => void;
  aborted.goto.mockImplementationOnce(
    () => new Promise((_resolve, reject) => (fail = () => reject(new Error("Target closed")))),
  );
  const next = new FakePage();
  let opened!: () => void;
  const newPage = vi
    .fn<CardBrowser["newPage"]>()
    .mockResolvedValueOnce(aborted)
    .mockImplementationOnce(() => new Promise((resolve) => (opened = () => resolve(next))))
    .mockResolvedValue(new FakePage());
  const { host } = setup([], { browser: { newPage } });
  const first = host.open();
  await settle();
  host.close();
  const second = host.open();
  fail();
  await expect(first).rejects.toThrow("Target closed");
  await settle();
  // The second page is still being opened: this call has to wait for the same one.
  const third = host.open();
  opened();
  await Promise.all([second, third]);
  expect(newPage).toHaveBeenCalledTimes(2);
  expect(next.goto).toHaveBeenCalledTimes(1);
});

describe("rendered and capture", () => {
  it("passes on the page's painted signal and captures it as RGBA, then reports an unchanged frame", async () => {
    const page = new FakePage();
    const { host, options } = setup([page]);
    expect(await host.capture()).toBeNull();
    await host.open();
    page.events!.onRendered();
    expect(options.onRendered).toHaveBeenCalledTimes(1);
    const first = await host.capture();
    expect(first).toEqual({
      changed: true,
      width: 2,
      height: 1,
      data: new Uint8Array([10, 0, 0, 255, 10, 0, 0, 255]),
    });
    expect(await host.capture()).toEqual({ changed: false });
    page.shot = async () => png(20);
    expect(await host.capture()).toMatchObject({ changed: true });
    expect(host.isTemplateContents()).toBe(false);
  });

  it("returns null when the screenshot fails or the page was replaced meanwhile", async () => {
    const page = new FakePage();
    const { host, options } = setup([page]);
    await host.open();
    page.shot = async () => {
      throw new Error("Target closed");
    };
    expect(await host.capture()).toBeNull();
    expect(options.log.warn).toHaveBeenCalledTimes(1);

    let taken!: (bytes: Uint8Array) => void;
    page.shot = () => new Promise((resolve) => (taken = resolve));
    const capturing = host.capture();
    host.close();
    taken(png(10));
    expect(await capturing).toBeNull();
  });

  it("ignores the signals of a page that was closed", async () => {
    const page = new FakePage();
    const { host, options, browser } = setup([page]);
    await host.open();
    host.close();
    page.events!.onRendered();
    page.events!.onCrash();
    expect(options.onRendered).not.toHaveBeenCalled();
    expect(browser.newPage).toHaveBeenCalledTimes(1);
  });

  it("resizes the page and captures the next frame as changed", async () => {
    const page = new FakePage();
    const { host, options } = setup([page]);
    host.resize({ width: 480, height: 320 });
    await host.open();
    await host.capture();
    host.resize({ width: 480, height: 320 });
    expect(page.setViewport).toHaveBeenCalledWith({ width: 480, height: 320 });
    expect(await host.capture()).toMatchObject({ changed: true });
    page.setViewport.mockRejectedValueOnce(new Error("closed"));
    host.resize({ width: 320, height: 480 });
    await settle();
    expect(options.log.warn).toHaveBeenCalledTimes(1);
  });

  it("warns about the first failed capture of a series only, and again after one that worked", async () => {
    const page = new FakePage();
    const { host, options } = setup([page]);
    await host.open();
    const works = page.shot;
    const fails = vi.fn().mockRejectedValue(new Error("Target closed"));
    page.shot = fails;
    await host.capture();
    await host.capture();
    expect(options.log.warn).toHaveBeenCalledTimes(1);
    expect(options.log.debug).toHaveBeenCalledTimes(1);
    page.shot = works;
    expect(await host.capture()).not.toBeNull();
    page.shot = fails;
    await host.capture();
    expect(options.log.warn).toHaveBeenCalledTimes(2);
  });

  it("logs a card that could not be delivered", async () => {
    const page = new FakePage();
    let gone = true;
    page.deliver = async () => {
      if (gone) throw "gone";
    };
    const { host, options } = setup([page]);
    await host.open();
    const deliver = async (): Promise<void> => {
      host.sendCard({ text: "x" });
      await settle();
    };
    await deliver();
    expect(vi.mocked(options.log.warn).mock.calls[0]![0]).toContain("gone");
    // The next failures of the series are no warning, one after a delivery that worked is.
    await deliver();
    expect(options.log.warn).toHaveBeenCalledTimes(1);
    expect(options.log.debug).toHaveBeenCalledTimes(1);
    gone = false;
    await deliver();
    gone = true;
    await deliver();
    expect(options.log.warn).toHaveBeenCalledTimes(2);
  });

  it("logs the first failed script of a page, without paths", async () => {
    const page = new FakePage();
    const { host, options } = setup([page]);
    await host.open();
    page.events!.onError("cannot read '/app/x.js'");
    page.events!.onError("again");
    expect(options.log.warn).toHaveBeenCalledTimes(1);
    expect(options.log.warn).not.toHaveBeenCalledWith(expect.stringContaining("/app"));
    // The log keeps what the script said.
    expect(options.log.warn).toHaveBeenCalledWith(expect.stringContaining("cannot read"));
  });
});

describe("crash", () => {
  it("replaces a crashed page and replays the card, but not twice within 5 s", async () => {
    let now = 100_000;
    const first = new FakePage();
    const second = new FakePage();
    const { host, options, browser } = setup([first, second], { now: () => now });
    host.sendCard({ text: "card" });
    await host.open();
    first.events!.onCrash();
    expect(first.close).toHaveBeenCalled();
    await settle();
    expect(browser.newPage).toHaveBeenCalledTimes(2);
    expect(second.delivered).toEqual([{ text: "card" }]);

    now += 1000;
    second.events!.onCrash();
    await settle();
    expect(browser.newPage).toHaveBeenCalledTimes(2);
    expect(options.log.warn).toHaveBeenCalledTimes(2);
  });

  it("logs a reload that fails", async () => {
    const first = new FakePage();
    const broken = new FakePage();
    broken.goto.mockRejectedValueOnce(new Error("no file"));
    const { host, options } = setup([first, broken]);
    await host.open();
    first.events!.onCrash();
    await settle();
    await settle();
    expect(vi.mocked(options.log.warn).mock.calls.at(-1)![0]).toContain("no file");
  });
});

describe("pages that were replaced", () => {
  it("ignore the signals of a page that was closed and opened again, and of one that crashed and was reloaded", async () => {
    const first = new FakePage();
    const second = new FakePage();
    const third = new FakePage();
    const fourth = new FakePage();
    let now = 100_000;
    const { host, options, browser } = setup([first, second, third, fourth], { now: () => now });
    await host.open();
    host.close();
    await host.open();
    // The first page was replaced by a close: it neither paints nor crashes any more.
    first.events!.onRendered();
    first.events!.onCrash();
    await settle();
    expect(options.onRendered).not.toHaveBeenCalled();
    expect(browser.newPage).toHaveBeenCalledTimes(2);
    expect(second.close).not.toHaveBeenCalled();

    now += 10_000;
    second.events!.onCrash();
    await settle();
    expect(browser.newPage).toHaveBeenCalledTimes(3);
    // The second page was replaced by a crash reload: the same holds for it.
    second.events!.onRendered();
    second.events!.onCrash();
    await settle();
    expect(options.onRendered).not.toHaveBeenCalled();
    expect(browser.newPage).toHaveBeenCalledTimes(3);
    expect(third.close).not.toHaveBeenCalled();
    third.events!.onRendered();
    expect(options.onRendered).toHaveBeenCalledTimes(1);
  });
});

describe("a page that is still loading", () => {
  it("is not captured and gets no card until it has loaded", async () => {
    let loaded!: () => void;
    const page = new FakePage();
    page.goto.mockImplementationOnce(() => new Promise((resolve) => (loaded = () => resolve(undefined))));
    const shot = vi.fn(async () => png(10));
    page.shot = shot;
    const { host } = setup([page]);
    const opening = host.open();
    await settle();
    host.sendCard({ text: "early" });
    expect(await host.capture()).toBeNull();
    expect(shot).not.toHaveBeenCalled();
    expect(page.delivered).toEqual([]);
    loaded();
    await opening;
    await settle();
    expect(page.delivered).toEqual([{ text: "early" }]);
    expect(await host.capture()).toMatchObject({ changed: true });
    expect(shot).toHaveBeenCalledTimes(1);
  });
});

/** @returns a page whose load ends when asked to */
function slowPage() {
  const page = new FakePage();
  let loaded!: () => void;
  page.goto.mockImplementationOnce(() => new Promise((resolve) => (loaded = () => resolve(undefined))));
  return { page, load: () => loaded() };
}

describe("a page that replaces another one", () => {
  it("gets no card before it has loaded, after a crash", async () => {
    const first = new FakePage();
    const next = slowPage();
    const { host } = setup([first, next.page]);
    await host.open();
    first.events!.onCrash();
    await settle();
    host.sendCard({ text: "meanwhile" });
    expect(next.page.delivered).toEqual([]);
    next.load();
    await settle();
    expect(next.page.delivered).toEqual([{ text: "meanwhile" }]);
  });

  it("is not taken for loaded when the closed one finishes loading", async () => {
    const closed = slowPage();
    const next = slowPage();
    const { host } = setup([closed.page, next.page]);
    const first = host.open();
    await settle();
    host.close();
    const second = host.open();
    await settle();
    closed.load();
    await first;
    host.sendCard({ text: "card" });
    expect(next.page.delivered).toEqual([]);
    next.load();
    await second;
    await settle();
    expect(next.page.delivered).toEqual([{ text: "card" }]);
  });
});

describe("a page that cannot be kept up", () => {
  it("is loaded again after a wait, longer each time, until it works", async () => {
    vi.useFakeTimers();
    try {
      const [first, second, broken, good] = [new FakePage(), new FakePage(), new FakePage(), new FakePage()];
      broken.goto.mockRejectedValueOnce(new Error("no file"));
      const { host, browser, options } = setup([first, second, broken, good]);
      host.sendCard({ text: "card" });
      await host.open();
      first.events!.onCrash();
      // The first crash is answered at once, without a timer.
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(0);
      second.events!.onCrash();
      expect(vi.mocked(options.log.warn).mock.calls.at(-1)![0]).toMatch(/\b60 s/);
      await vi.advanceTimersByTimeAsync(59_999);
      expect(browser.newPage).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(browser.newPage).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(good.delivered).toEqual([{ text: "card" }]);
      host.close();
    } finally {
      vi.useRealTimers();
    }
  });

  it("is not loaded again once it was closed, also when its reload was running", async () => {
    vi.useFakeTimers();
    try {
      const [first, second, slow] = [new FakePage(), new FakePage(), new FakePage()];
      let fail!: () => void;
      slow.goto.mockImplementationOnce(
        () => new Promise((_resolve, reject) => (fail = () => reject(new Error("closed")))),
      );
      const { host, options } = setup([first, second, slow]);
      await host.open();
      first.events!.onCrash();
      await vi.advanceTimersByTimeAsync(0);
      second.events!.onCrash();
      host.close();
      expect(vi.getTimerCount()).toBe(0);

      const other = setup([new FakePage(), slow]);
      await other.host.open();
      (await vi.mocked(other.browser.newPage).mock.results[0]!.value).events.onCrash();
      await vi.advanceTimersByTimeAsync(0);
      other.host.close();
      fail();
      await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBe(0);
      expect(other.options.log.warn).toHaveBeenCalledTimes(1);
      expect(options.log.warn).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the time between two crash reloads", () => {
  it("reloads after exactly the minimum time", async () => {
    let now = 100_000;
    const pages = [new FakePage(), new FakePage(), new FakePage()];
    const { host, browser } = setup(pages, { now: () => now, minCrashIntervalMs: 5000 });
    await host.open();
    pages[0]!.events!.onCrash();
    await settle();
    now += 5000;
    pages[1]!.events!.onCrash();
    await settle();
    expect(browser.newPage).toHaveBeenCalledTimes(3);
  });
});

describe("what is logged", () => {
  it("says why a card was rejected, a resize or a capture failed, and which kind of crash it was", async () => {
    let now = 100_000;
    const first = new FakePage();
    const second = new FakePage();
    const { host, options } = setup([first, second], { now: () => now });
    await host.open();
    host.sendCard({ text: 1 });
    first.setViewport.mockRejectedValueOnce(new Error("viewport gone"));
    host.resize({ width: 480, height: 320 });
    first.shot = async () => {
      throw new Error("screenshot gone");
    };
    await host.capture();
    await settle();
    const warns = vi.mocked(options.log.warn).mock.calls.map(([message]) => message);
    expect(warns[0]).toMatch(/\S/);
    expect(warns).toHaveLength(3);
    expect(warns).toContainEqual(expect.stringContaining("viewport gone"));
    expect(warns).toContainEqual(expect.stringContaining("screenshot gone"));

    first.events!.onCrash();
    await settle();
    now += 1000;
    second.events!.onCrash();
    await settle();
    const crashWarns = vi
      .mocked(options.log.warn)
      .mock.calls.map(([message]) => message)
      .slice(3);
    expect(crashWarns).toHaveLength(2);
    expect(crashWarns[0]).toMatch(/\S/);
    expect(crashWarns[1]).toMatch(/\S/);
    expect(crashWarns[0]).not.toBe(crashWarns[1]);
  });
});
