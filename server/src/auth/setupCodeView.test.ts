import * as path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { CardPageEvents } from "../render/chromiumCardHost";
import { encodePng } from "../render/pngFrame";
import { eventually } from "../testUtils";
import { SETUP_CODE_PAGE, SetupCodeCardSchema, SetupCodeView } from "./setupCodeView";

/** @returns a view over a browser whose pages paint on request */
function setup() {
  const pages: {
    events: CardPageEvents;
    size: unknown;
    round: boolean | undefined;
    urls: string[];
    closed: boolean;
  }[] = [];
  const cards: unknown[] = [];
  const gate = { shot: Promise.resolve() };
  const goto = vi.fn(async () => undefined);
  const browser = {
    newPage: async (size: { width: number; height: number }, events: CardPageEvents, round?: boolean) => {
      const page = { events, size, round, urls: [] as string[], closed: false };
      pages.push(page);
      return {
        goto: async (url: string) => {
          page.urls.push(url);
          await goto();
        },
        deliver: async (card: unknown) => void cards.push(card),
        screenshot: async () => {
          await gate.shot;
          return encodePng({ ...size, data: new Uint8Array(size.width * size.height * 4).fill(9) });
        },
        setViewport: async () => undefined,
        close: async () => {
          page.closed = true;
        },
      };
    },
  };
  const display = {
    showOverlay: vi.fn(),
    frameSize: vi.fn(() => ({ width: 2, height: 3 })),
    capabilities: {} as { round?: true },
  };
  const log = { warn: vi.fn(), debug: vi.fn() };
  const view = new SetupCodeView({ templatesDir: path.resolve("templates"), minutes: 10, display, log });
  return { view, browser, pages, cards, gate, goto, display, log };
}

describe("the setup code on the display", () => {
  it("lies over the content until it is taken away", async () => {
    const { view, browser, pages, cards, display } = setup();
    view.start(browser);
    expect(pages).toHaveLength(0);
    view.show("482913");
    await eventually(() => expect(cards).toEqual([{ code: "482913", minutes: 10 }]));
    expect(SetupCodeCardSchema.safeParse(cards[0]).success).toBe(true);
    expect(pages[0]?.urls[0]).toContain(`/${SETUP_CODE_PAGE}/index.html`);
    pages[0]?.events.onRendered();
    await eventually(() =>
      expect(display.showOverlay).toHaveBeenCalledWith(expect.objectContaining({ width: 2, height: 3 })),
    );
    view.show(null);
    expect(display.showOverlay).toHaveBeenLastCalledWith(null);
    await eventually(() => expect(pages[0]?.closed).toBe(true));
  });

  it("waits for Chromium", async () => {
    const { view, browser, cards, log } = setup();
    view.show("482913");
    view.start(browser);
    await eventually(() => expect(cards).toHaveLength(1));
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("does not come back through a picture that was being taken when it was withdrawn", async () => {
    const { view, browser, pages, cards, gate, display } = setup();
    view.start(browser);
    view.show("482913");
    await eventually(() => expect(cards).toHaveLength(1));
    let release!: () => void;
    gate.shot = new Promise((resolve) => (release = resolve));
    pages[0]?.events.onRendered();
    view.show(null);
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(display.showOverlay.mock.calls).toEqual([[null]]);
  });

  it("is drawn again at the size of another display", async () => {
    const { view, browser, pages, cards, display } = setup();
    view.start(browser);
    view.show("482913");
    await eventually(() => expect(cards).toHaveLength(1));
    display.frameSize.mockReturnValue({ width: 4, height: 5 });
    view.redraw();
    await eventually(() => expect(cards).toHaveLength(2));
    expect(pages.map(({ size }) => size)).toEqual([
      { width: 2, height: 3 },
      { width: 4, height: 5 },
    ]);
    expect(pages[0]?.closed).toBe(true);
    view.show(null);
  });

  it("opens its page as round on a round display, also when that one comes later", async () => {
    const { view, browser, pages, cards, display } = setup();
    view.start(browser);
    view.show("482913");
    await eventually(() => expect(cards).toHaveLength(1));
    display.capabilities = { round: true };
    view.redraw();
    await eventually(() => expect(cards).toHaveLength(2));
    expect(pages.map(({ round }) => round)).toEqual([false, true]);
    view.show(null);
  });

  it("says in the log when it cannot be shown", async () => {
    const { view, browser, goto, log } = setup();
    goto.mockRejectedValueOnce(new Error("no page"));
    view.start(browser);
    view.show("482913");
    await eventually(() => expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("no page")));
  });
});
