import { describe, expect, it, vi } from "vitest";
import type { SafeStorageLike } from "../../../src/core/keyStore";
import { DEFAULT_SETTINGS } from "../../../src/shared/settings";
import type { DisplaySize } from "../../../src/shared/display/panelDriver";
import type { CardBrowser, CardPage, CardPageEvents } from "../render/chromiumCardHost";
import { encodePng } from "../render/pngFrame";
import { InProcessIpc } from "./inProcessIpc";
import { nodeSourceEnvironment } from "./nodeEnvironment";
import { memorySettings } from "../../../src/sources/customapi/host/testSettings";
import { sourceCatalog } from "./sourceCatalog";
import { createTemplateSource } from "./templateSource";
import type { TemplateSourceSpec } from "./templateSource";

/**
 * A browser whose pages record the cards and the URL they got.
 * @returns the browser and its pages
 */
function fakeBrowser() {
  const gate = { wait: null as Promise<void> | null };
  const pages: {
    url: string;
    cards: unknown[];
    events: CardPageEvents;
    size: DisplaySize;
    closed: boolean;
  }[] = [];
  const browser: CardBrowser = {
    newPage: async (size, events): Promise<CardPage> => {
      const page = { url: "", cards: [] as unknown[], events, size, closed: false };
      pages.push(page);
      return {
        goto: async (url) => {
          page.url = url;
        },
        deliver: async (card) => {
          page.cards.push(card);
        },
        screenshot: async () => {
          await gate.wait;
          return encodePng({ width: 1, height: 1, data: new Uint8Array([page.cards.length, 0, 0, 255]) });
        },
        setViewport: async () => undefined,
        close: async () => {
          page.closed = true;
        },
      };
    },
  };
  return { browser, pages, gate };
}

/**
 * A clock source over a fake browser and a spy on the display.
 * @param spec the source (default: the clock)
 * @returns the source and its fakes
 */
function setup(spec: TemplateSourceSpec = sourceCatalog({ tree: async () => ({}) }).clock.spec) {
  const { browser, pages, gate } = fakeBrowser();
  const ipc = new InProcessIpc();
  const submit = vi.fn();
  const log = { info: vi.fn(), notice: vi.fn(), warn: vi.fn(), debug: vi.fn() };
  const source = createTemplateSource(
    {
      ipc,
      env: nodeSourceEnvironment({
        ipc,
        dataDir: "/data",
        safeStorage: {} as SafeStorageLike,
        settings: memorySettings(),
      }),
      browser,
      templatesDir: "/app/dist/templates",
      display: { submit, frameSize: () => ({ width: 480, height: 320 }) },
      log,
    },
    spec,
  );
  return { source, pages, submit, ipc, gate, log };
}

const SETTINGS = {
  ...DEFAULT_SETTINGS,
  clockUseAppColors: false,
  clockHuePrimary: 10,
  clockHueSecondary: 200,
};

describe("createTemplateSource", () => {
  it("opens nothing until it is shown", () => {
    const { pages } = setup();
    expect(pages).toHaveLength(0);
  });

  it("shows the module's card on a page of the display's size and feeds what it paints to the display", async () => {
    const { source, pages, submit } = setup();
    await source.show({ ...SETTINGS, clockMinimal: true }, "clock");
    const page = pages[0]!;
    expect(page.url).toMatch(/\/templates\/clock\/index\.html$/);
    expect(page.size).toEqual({ width: 480, height: 320 });
    await vi.waitFor(() =>
      expect(page.cards).toEqual([{ style: { primary: 10, secondary: 200 }, minimal: true }]),
    );
    page.events.onRendered();
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(submit.mock.calls[0]![0]).toMatchObject({ width: 1, height: 1 });
  });

  it("can be recoloured over the module's own channel, as the exe's renderer does", async () => {
    const { source, pages, ipc } = setup();
    await source.show(SETTINGS, "clock");
    ipc.send("clock:setStyle", 30, 60, false);
    await vi.waitFor(() => expect(pages[0]!.cards).toHaveLength(2));
  });

  it("recolours the card that is shown when the colours of the app move on, without starting it again", async () => {
    const { source, pages } = setup();
    await source.show({ ...SETTINGS, clockUseAppColors: true }, "clock");
    await vi.waitFor(() => expect(pages[0]!.cards).toHaveLength(1));
    source.restyle({ ...SETTINGS, clockUseAppColors: true, appHuePrimary: 30, appHueSecondary: 60 });
    await vi.waitFor(() => expect(pages[0]!.cards).toHaveLength(2));
    expect(pages[0]!.cards[1]).toEqual({ style: { primary: 30, secondary: 60 }, minimal: false });
    expect(pages).toHaveLength(1);
  });

  it("leaves a card alone that has colours of its own", async () => {
    const { source, pages } = setup();
    await source.show(SETTINGS, "clock");
    await vi.waitFor(() => expect(pages[0]!.cards).toHaveLength(1));
    source.restyle({ ...SETTINGS, appHuePrimary: 30, appHueSecondary: 60 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(pages[0]!.cards).toHaveLength(1);
  });

  it("does not recolour a source that is not shown", async () => {
    const { source, pages, ipc } = setup();
    const send = vi.spyOn(ipc, "send");
    source.restyle({ ...SETTINGS, clockUseAppColors: true });
    expect(send).not.toHaveBeenCalled();
    await source.show({ ...SETTINGS, clockUseAppColors: true }, "clock");
    await source.hide();
    send.mockClear();
    source.restyle({ ...SETTINGS, clockUseAppColors: true });
    expect(send).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(pages).toHaveLength(1);
    expect(pages[0]!.cards).toHaveLength(1);
  });

  it("does nothing for a shown source whose colours cannot change while it runs", async () => {
    const { name, prefix, templateDir, cardSchema, register } = sourceCatalog({ tree: async () => ({}) })
      .clock.spec;
    const fixed: TemplateSourceSpec = {
      name,
      prefix,
      templateDir,
      cardSchema,
      register,
      start: (ipc) => ipc.invoke("clock:start", 1, 2, false),
    };
    const { source, ipc } = setup(fixed);
    await source.show(SETTINGS, "clock");
    const send = vi.spyOn(ipc, "send");
    source.restyle({ ...SETTINGS, clockUseAppColors: true });
    expect(send).not.toHaveBeenCalled();
  });

  it("closes the page when it is taken off, and drops a picture that was still being captured", async () => {
    const { source, pages, submit, gate } = setup();
    await source.show(SETTINGS, "clock");
    let release!: () => void;
    gate.wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    pages[0]!.events.onRendered();
    const hidden = source.hide();
    release();
    await hidden;
    expect(pages[0]!.closed).toBe(true);
    expect(submit).not.toHaveBeenCalled();
  });

  it("can be shown again after it was taken off, on a new page", async () => {
    const { source, pages } = setup();
    await source.show(SETTINGS, "clock");
    await source.hide();
    await source.show(SETTINGS, "clock");
    expect(pages).toHaveLength(2);
    expect(pages[1]!.closed).toBe(false);
  });

  it("does nothing when it is taken off without being shown", async () => {
    const { source, pages, ipc } = setup();
    const send = vi.spyOn(ipc, "send");
    await source.hide();
    expect(pages).toHaveLength(0);
    expect(send).not.toHaveBeenCalled();
  });

  it("stops the module once when it is taken off, however often it is asked to", async () => {
    const { source, ipc } = setup();
    await source.show(SETTINGS, "clock");
    const send = vi.spyOn(ipc, "send");
    await source.hide();
    await source.hide();
    expect(send.mock.calls).toEqual([["clock:stop"]]);
  });

  it("says that it started, with its name", async () => {
    const { source, log } = setup();
    await source.show(SETTINGS, "clock");
    expect(log.info).toHaveBeenCalledTimes(1);
    expect(String(log.info.mock.calls[0]![0])).toContain("Clock");
  });

  it("takes itself off again when its start fails, and throws", async () => {
    const spec: TemplateSourceSpec = {
      ...sourceCatalog({ tree: async () => ({}) }).clock.spec,
      start: async () => {
        throw new Error("no key");
      },
    };
    const { source, submit, pages } = setup(spec);
    await expect(source.show(SETTINGS, "clock")).rejects.toThrow("no key");
    expect(pages).toHaveLength(0);
    expect(submit).not.toHaveBeenCalled();
  });

  it("closes the page for good on shutdown", async () => {
    const { source, pages } = setup();
    await source.show(SETTINGS, "clock");
    await source.shutdown();
    expect(pages[0]!.closed).toBe(true);
  });

  it("closes a page of the module on shutdown even when the module was started without it", async () => {
    const { source, pages, ipc } = setup();
    await ipc.invoke("clock:start", 1, 2, false);
    expect(pages[0]!.closed).toBe(false);
    await source.shutdown();
    expect(pages[0]!.closed).toBe(true);
  });

  it("gives the module the environment the spec asks for", async () => {
    const seen: unknown[] = [];
    const base = sourceCatalog({ tree: async () => ({}) }).clock.spec;
    setup({
      ...base,
      environment: (env) => ({ ...env, dataDir: "/other" }),
      register: (options, env) => {
        seen.push(env.dataDir);
        return base.register(options, env);
      },
    });
    expect(seen).toEqual(["/other"]);
  });
});
