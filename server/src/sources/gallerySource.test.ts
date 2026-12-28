import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../../../src/shared/settings";
import type { AppSettings } from "../../../src/shared/settings";
import { GALLERY_MAX_TRIES } from "../../../src/shared/content/galleryLogic";
import type { CardBrowser, CardPage, CardPageEvents } from "../render/chromiumCardHost";
import { encodePng } from "../render/pngFrame";
import { createGallerySource, GalleryCardSchema, isAllowedGalleryFolder } from "./gallerySource";

// A real folder tree: the allowed root, a gallery below it, and a folder next to it that is not allowed.
let base = "";
let root = "";
let outside = "";
let gallery = "";
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64",
);

beforeAll(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), "glimmer-gallery-"));
  root = path.join(base, "media");
  outside = path.join(base, "other");
  gallery = path.join(root, "holiday");
  await fs.mkdir(gallery, { recursive: true });
  await fs.mkdir(outside, { recursive: true });
  for (const name of ["b.png", "a.png", "c.PNG"]) await fs.writeFile(path.join(gallery, name), PIXEL);
  await fs.writeFile(path.join(gallery, "notes.txt"), "not an image");
  await fs.writeFile(path.join(outside, "x.png"), PIXEL);
});

afterAll(async () => {
  await fs.rm(base, { recursive: true, force: true });
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
});

/**
 * A browser with pages that record the cards they get.
 * @returns the browser and its pages
 */
function fakeBrowser() {
  const pages: {
    url: string;
    cards: { src: string; cover: boolean }[];
    events: CardPageEvents;
    closed: boolean;
  }[] = [];
  const browser: CardBrowser = {
    newPage: async (_size, events): Promise<CardPage> => {
      const page = { url: "", cards: [] as { src: string; cover: boolean }[], events, closed: false };
      pages.push(page);
      return {
        goto: async (url) => {
          page.url = url;
        },
        deliver: async (card) => {
          page.cards.push(card as { src: string; cover: boolean });
        },
        screenshot: async () =>
          encodePng({ width: 1, height: 1, data: new Uint8Array([page.cards.length, 0, 0, 255]) }),
        setViewport: async () => undefined,
        close: async () => {
          page.closed = true;
        },
      };
    },
  };
  return { browser, pages };
}

/**
 * A gallery over the real folders and a fake browser.
 * @param roots the allowed roots
 * @returns the gallery and its fakes
 */
function setup(roots: readonly string[] = [root]) {
  const { browser, pages } = fakeBrowser();
  const submit = vi.fn();
  const log = { info: vi.fn(), warn: vi.fn(), debug: vi.fn() };
  const source = createGallerySource({
    browser,
    templatesDir: "/app/dist/templates",
    display: { submit, frameSize: () => ({ width: 320, height: 480 }) },
    log,
    fs,
    roots,
  });
  return { source, pages, submit, log };
}

/**
 * Let the real file system work: each turn waits for one real read (the fake timers stand still), until a condition
 * holds or the turns are used up.
 * @param done the condition
 * @param turns how many turns at most
 */
async function settle(done: () => boolean, turns = 200): Promise<void> {
  for (let turn = 0; turn < turns && !done(); turn++) await fs.stat(base);
}

const settings = (overrides: Partial<AppSettings> = {}): AppSettings => ({
  ...DEFAULT_SETTINGS,
  galleryFolder: gallery,
  galleryDurationSec: 10,
  ...overrides,
});

/**
 * How many images a page was given, by the data it holds.
 * @param cards the cards of a page
 * @returns the cards' sources
 */
const sources = (cards: { src: string }[]): string[] => cards.map((card) => card.src);

describe("createGallerySource", () => {
  it("shows the images of the folder one after the other in natural order, and wraps around", async () => {
    const { source, pages } = setup();
    await source.show(settings(), "gallery");
    expect(pages[0]!.url).toMatch(/\/templates\/gallery\/index\.html$/);
    await vi.waitFor(() => expect(pages[0]!.cards).toHaveLength(1));
    const first = pages[0]!.cards[0]!;
    expect(first.src.startsWith("data:image/png;base64,")).toBe(true);
    expect(first.cover).toBe(false);
    for (let image = 2; image <= 4; image++) {
      await vi.advanceTimersByTimeAsync(10_000);
      await vi.waitFor(() => expect(pages[0]!.cards).toHaveLength(image));
    }
    // Three images: the fourth card is the first again.
    expect(new Set(sources(pages[0]!.cards)).size).toBe(1);
    await source.hide();
  });

  it("fills the display when the setting says so, and hands the picture it paints on", async () => {
    const { source, pages, submit } = setup();
    await source.show(settings({ galleryCover: true }), "gallery");
    await vi.waitFor(() => expect(pages[0]!.cards).toHaveLength(1));
    expect(pages[0]!.cards[0]!.cover).toBe(true);
    pages[0]!.events.onRendered();
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    await source.hide();
  });

  it("is set up when a folder is named", async () => {
    const { source } = setup();
    expect(await source.usableModes(settings())).toEqual(["gallery"]);
    expect(await source.usableModes(settings({ galleryFolder: "  " }))).toEqual([]);
  });

  it("refuses a folder outside the allowed roots, without naming it", async () => {
    const { source, pages } = setup();
    const error = await source
      .show(settings({ galleryFolder: outside }), "gallery")
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toContain(outside);
    expect(pages).toHaveLength(0);
  });

  it("refuses a path that only starts like a root, and one that climbs out of it", async () => {
    const { source } = setup();
    const sibling = `${root}-more`;
    await fs.mkdir(sibling, { recursive: true });
    await expect(source.show(settings({ galleryFolder: sibling }), "gallery")).rejects.toThrow();
    await expect(
      source.show(settings({ galleryFolder: path.join(gallery, "..", "..", "other") }), "gallery"),
    ).rejects.toThrow();
  });

  it("allows the root itself", async () => {
    await fs.writeFile(path.join(root, "top.png"), PIXEL);
    const { source, pages } = setup();
    await source.show(settings({ galleryFolder: root }), "gallery");
    await vi.waitFor(() => expect(pages[0]!.cards).toHaveLength(1));
    await source.hide();
    await fs.rm(path.join(root, "top.png"));
  });

  it("refuses an empty setting, a missing folder, a folder without images and a relative path", async () => {
    const { source } = setup();
    await expect(source.show(settings({ galleryFolder: "" }), "gallery")).rejects.toThrow();
    await expect(
      source.show(settings({ galleryFolder: path.join(root, "missing") }), "gallery"),
    ).rejects.toThrow();
    const empty = path.join(root, "empty");
    await fs.mkdir(empty, { recursive: true });
    await expect(source.show(settings({ galleryFolder: empty }), "gallery")).rejects.toThrow();
    await expect(source.show(settings({ galleryFolder: "holiday" }), "gallery")).rejects.toThrow();
  });

  it("says that a folder cannot be read when it vanishes after the check", async () => {
    const errors: string[] = [];
    const flaky = {
      ...fs,
      readdir: async () => {
        throw new Error(`EIO: ${gallery}`);
      },
    } as unknown as typeof fs;
    const { browser } = fakeBrowser();
    const source = createGallerySource({
      browser,
      templatesDir: "/app/dist/templates",
      display: { submit: vi.fn(), frameSize: () => ({ width: 320, height: 480 }) },
      log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
      fs: flaky,
      roots: [root],
    });
    await source.show(settings(), "gallery").catch((error: Error) => errors.push(error.message));
    expect(errors).toHaveLength(1);
    expect(errors[0]).not.toContain(gallery);
  });

  it("skips an image that cannot be read, says so once, and goes on", async () => {
    const dir = path.join(root, "mixed");
    await fs.mkdir(dir, { recursive: true });
    // A folder that has an image's name cannot be read as an image.
    await fs.mkdir(path.join(dir, "a.png"));
    await fs.writeFile(path.join(dir, "b.png"), PIXEL);
    const { source, pages, log } = setup();
    await source.show(settings({ galleryFolder: dir }), "gallery");
    await vi.waitFor(() => expect(pages[0]!.cards).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.waitFor(() => expect(pages[0]!.cards).toHaveLength(2));
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(String(log.warn.mock.calls[0]![0])).toMatch(/\S/);
    await source.hide();
  });

  it("keeps the picture and tries again when no image can be read any more", async () => {
    const dir = path.join(root, "unreadable");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "a.png"), PIXEL);
    const { source, pages, log } = setup();
    await source.show(settings({ galleryFolder: dir }), "gallery");
    await vi.waitFor(() => expect(pages[0]!.cards).toHaveLength(1));
    await fs.rm(path.join(dir, "a.png"));
    await vi.advanceTimersByTimeAsync(10_000);
    // The timer's read fails on a later turn of the event loop, and the next one is armed.
    await settle(() => vi.getTimerCount() > 0);
    expect(vi.getTimerCount()).toBe(1);
    expect(pages[0]!.cards).toHaveLength(1);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("ENOENT"));
    await source.hide();
  });

  it("closes the page when it is taken off and stops its timer, also when an image was being read", async () => {
    const { source, pages } = setup();
    await source.show(settings(), "gallery");
    await source.hide();
    expect(pages[0]!.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pages[0]!.cards.length).toBeLessThanOrEqual(1);
    // Taking it off again, or ending it, does nothing more.
    await source.shutdown();

    const second = setup();
    await second.source.show(settings(), "gallery");
    await vi.advanceTimersByTimeAsync(10_000);
    // The timer's read is under way when it is taken off.
    await second.source.hide();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("drops the image it was reading when it is taken off meanwhile", async () => {
    let held: Promise<void> | null = null;
    let release!: () => void;
    const gated = {
      ...fs,
      open: async (...args: Parameters<typeof fs.open>) => {
        await held;
        return fs.open(...args);
      },
    } as unknown as typeof fs;
    const { browser, pages } = fakeBrowser();
    const source = createGallerySource({
      browser,
      templatesDir: "/app/dist/templates",
      display: { submit: vi.fn(), frameSize: () => ({ width: 320, height: 480 }) },
      log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
      fs: gated,
      roots: [root],
    });
    await source.show(settings(), "gallery");
    await vi.waitFor(() => expect(pages[0]!.cards).toHaveLength(1));
    held = new Promise<void>((resolve) => (release = resolve));
    await vi.advanceTimersByTimeAsync(10_000);
    await source.hide();
    release();
    // The file system answers on later turns of the event loop.
    await settle(() => false, 30);
    expect(pages[0]!.cards).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);

    // The same while the first image is read.
    held = new Promise<void>((resolve) => (release = resolve));
    const starting = source.show(settings(), "gallery");
    await vi.waitFor(() => expect(pages).toHaveLength(2));
    await settle(() => false, 30);
    await source.hide();
    release();
    await starting;
    expect(pages[1]!.cards).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("takes itself off again when its page cannot be opened", async () => {
    const closed: string[] = [];
    const browser: CardBrowser = {
      newPage: async () => {
        closed.push("tried");
        throw new Error("no page");
      },
    };
    const source = createGallerySource({
      browser,
      templatesDir: "/app/dist/templates",
      display: { submit: vi.fn(), frameSize: () => ({ width: 320, height: 480 }) },
      log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
      fs,
      roots: [root],
    });
    await expect(source.show(settings(), "gallery")).rejects.toThrow("no page");
    expect(closed).toEqual(["tried"]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

/**
 * Write a folder of images that differ from each other (the shade of the one pixel is the file's number).
 * @param name the folder below the root
 * @param shades the shade of each file, a.png first
 * @returns the folder
 */
async function distinctFolder(name: string, shades: number[]): Promise<string> {
  const dir = path.join(root, name);
  await fs.mkdir(dir, { recursive: true });
  for (const [index, shade] of shades.entries()) {
    const png = encodePng({ width: 1, height: 1, data: new Uint8Array([shade, 0, 0, 255]) });
    await fs.writeFile(path.join(dir, `${String.fromCharCode(97 + index)}.png`), png);
  }
  return dir;
}

describe("createGallerySource: order and timing", () => {
  it("shows the images in order, each for the whole time per image, and wraps around", async () => {
    const dir = await distinctFolder("ordered", [10, 20, 30]);
    const { source, pages } = setup();
    await source.show(settings({ galleryFolder: dir, galleryDurationSec: 10 }), "gallery");
    await vi.waitFor(() => expect(pages[0]!.cards).toHaveLength(1));
    // Not early: the time per image is in seconds (waitFor moves the fake clock a little itself).
    await vi.advanceTimersByTimeAsync(5_000);
    await settle(() => false, 30);
    expect(pages[0]!.cards).toHaveLength(1);
    for (let image = 2; image <= 4; image++) {
      await vi.advanceTimersByTimeAsync(image === 2 ? 5_000 : 10_000);
      await vi.waitFor(() => expect(pages[0]!.cards).toHaveLength(image));
    }
    const [a, b, c, again] = sources(pages[0]!.cards);
    expect(new Set([a, b, c]).size).toBe(3);
    expect(again).toBe(a);
    await source.hide();
  });

  it("goes on after the first image that could be read, not from the start", async () => {
    const dir = await distinctFolder("skipfirst", [0, 20, 30]);
    // a.png is a folder, so the first readable image is the second one.
    await fs.rm(path.join(dir, "a.png"));
    await fs.mkdir(path.join(dir, "a.png"));
    const { source, pages } = setup();
    await source.show(settings({ galleryFolder: dir }), "gallery");
    await vi.waitFor(() => expect(pages[0]!.cards).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.waitFor(() => expect(pages[0]!.cards).toHaveLength(2));
    const [b, c] = sources(pages[0]!.cards);
    expect(c).not.toBe(b);
    await source.hide();
  });

  it("tries every image once, not one more, when none can be read", async () => {
    const dir = path.join(root, "twounreadable");
    await fs.mkdir(path.join(dir, "a.png"), { recursive: true });
    await fs.mkdir(path.join(dir, "b.png"), { recursive: true });
    const asked: string[] = [];
    const counting = {
      ...fs,
      realpath: async (target: string) => {
        asked.push(target);
        return fs.realpath(target);
      },
    } as unknown as typeof fs;
    const { browser } = fakeBrowser();
    const source = createGallerySource({
      browser,
      templatesDir: "/app/dist/templates",
      display: { submit: vi.fn(), frameSize: () => ({ width: 320, height: 480 }) },
      log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
      fs: counting,
      roots: [root],
    });
    // A gallery without a readable image does not start, so that the page can say so.
    await expect(source.show(settings({ galleryFolder: dir }), "gallery")).rejects.toThrow();
    expect(vi.getTimerCount()).toBe(0);
    expect(asked.filter((target) => target.endsWith(".png"))).toHaveLength(2);
    await source.hide();
  });

  it("starts with the first readable image, however many before it are broken", async () => {
    const dir = await distinctFolder("brokenstart", [10]);
    await fs.rename(path.join(dir, "a.png"), path.join(dir, "z.png"));
    for (let file = 0; file < GALLERY_MAX_TRIES + 1; file++) {
      await fs.mkdir(path.join(dir, `${String.fromCharCode(97 + file)}.png`));
    }
    const { source, pages } = setup();
    await source.show(settings({ galleryFolder: dir }), "gallery");
    await vi.waitFor(() => expect(pages[0]!.cards).toHaveLength(1));
    await source.hide();
  });

  it("tries a limited number of images per switch, and goes on behind them with the next one", async () => {
    const count = GALLERY_MAX_TRIES + 3;
    const dir = await distinctFolder(
      "vanishing",
      Array.from({ length: count }, (_, index) => index),
    );
    const names = Array.from({ length: count }, (_, index) => `${String.fromCharCode(97 + index)}.png`);
    let broken = false;
    const asked: string[] = [];
    const flaky = {
      ...fs,
      realpath: async (target: string) => {
        if (broken && target.endsWith(".png")) {
          asked.push(path.basename(target));
          throw new Error("EIO");
        }
        return fs.realpath(target);
      },
    } as unknown as typeof fs;
    const { browser, pages } = fakeBrowser();
    const source = createGallerySource({
      browser,
      templatesDir: "/app/dist/templates",
      display: { submit: vi.fn(), frameSize: () => ({ width: 320, height: 480 }) },
      log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
      fs: flaky,
      roots: [root],
    });
    await source.show(settings({ galleryFolder: dir }), "gallery");
    await vi.waitFor(() => expect(pages[0]!.cards).toHaveLength(1));
    broken = true;
    await vi.advanceTimersByTimeAsync(10_000);
    await settle(() => vi.getTimerCount() > 0);
    expect(asked).toEqual(names.slice(1, 1 + GALLERY_MAX_TRIES));
    asked.length = 0;
    await vi.advanceTimersByTimeAsync(10_000);
    await settle(() => vi.getTimerCount() > 0);
    expect(asked.slice(0, 3)).toEqual([...names.slice(1 + GALLERY_MAX_TRIES), names[0]]);
    expect(asked).toHaveLength(GALLERY_MAX_TRIES);
    await source.hide();
  });

  it("tells the four ways a folder is refused apart, each with a message", async () => {
    const dir = path.join(root, "noimages");
    await fs.mkdir(dir, { recursive: true });
    const flaky = {
      ...fs,
      readdir: async () => {
        throw new Error("EIO");
      },
    } as unknown as typeof fs;
    const { browser } = fakeBrowser();
    const unreadable = createGallerySource({
      browser,
      templatesDir: "/app/dist/templates",
      display: { submit: vi.fn(), frameSize: () => ({ width: 320, height: 480 }) },
      log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
      fs: flaky,
      roots: [root],
    });
    const { source } = setup();
    const messages: string[] = [];
    for (const attempt of [
      // Called one after the other: a rejection nobody awaits yet would fail the whole run.
      () => source.show(settings({ galleryFolder: "" }), "gallery"),
      () => source.show(settings({ galleryFolder: outside }), "gallery"),
      () => unreadable.show(settings(), "gallery"),
      () => source.show(settings({ galleryFolder: dir }), "gallery"),
    ]) {
      messages.push(((await attempt().catch((caught: unknown) => caught)) as Error).message);
    }
    for (const message of messages) expect(message).toMatch(/\S/);
    expect(new Set(messages).size).toBe(4);
  });

  it("has no timer left once it is taken off", async () => {
    const { source } = setup();
    await source.show(settings(), "gallery");
    expect(vi.getTimerCount()).toBe(1);
    await source.hide();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("takes a folder with spaces around it from the settings", async () => {
    const { source, pages } = setup();
    expect(await source.usableModes(settings({ galleryFolder: `  ${gallery}  ` }))).toEqual(["gallery"]);
    await source.show(settings({ galleryFolder: `  ${gallery}  ` }), "gallery");
    await vi.waitFor(() => expect(pages[0]!.cards).toHaveLength(1));
    await source.hide();
  });

  it("keeps the system's error as the cause when the folder cannot be read", async () => {
    const flaky = {
      ...fs,
      readdir: async () => {
        throw new Error("EIO");
      },
    } as unknown as typeof fs;
    const { browser } = fakeBrowser();
    const source = createGallerySource({
      browser,
      templatesDir: "/app/dist/templates",
      display: { submit: vi.fn(), frameSize: () => ({ width: 320, height: 480 }) },
      log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
      fs: flaky,
      roots: [root],
    });
    const error = (await source.show(settings(), "gallery").catch((caught: unknown) => caught)) as Error;
    expect((error.cause as Error).message).toBe("EIO");
  });

  it("ignores an image that was being read for an earlier show, when it is shown again meanwhile", async () => {
    let held: Promise<void> | null = null;
    let release!: () => void;
    let waiting = 0;
    const gated = {
      ...fs,
      open: async (...args: Parameters<typeof fs.open>) => {
        if (held !== null) waiting++;
        await held;
        return fs.open(...args);
      },
    } as unknown as typeof fs;
    const { browser, pages } = fakeBrowser();
    const source = createGallerySource({
      browser,
      templatesDir: "/app/dist/templates",
      display: { submit: vi.fn(), frameSize: () => ({ width: 320, height: 480 }) },
      log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
      fs: gated,
      roots: [root],
    });
    await source.show(settings(), "gallery");
    await vi.waitFor(() => expect(pages[0]!.cards).toHaveLength(1));
    held = new Promise<void>((resolve) => (release = resolve));
    await vi.advanceTimersByTimeAsync(10_000);
    // Only now is the old image really being read.
    await settle(() => waiting > 0);
    expect(waiting).toBe(1);
    await source.hide();
    held = null;
    await source.show(settings(), "gallery");
    await vi.waitFor(() => expect(pages[1]!.cards).toHaveLength(1));
    release();
    await settle(() => false, 30);
    // The old read neither paints on the new page nor arms a second timer.
    expect(pages[1]!.cards).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(1);
    await source.hide();
  });
});

describe("isAllowedGalleryFolder", () => {
  it("judges by real paths: a folder that does not exist, a missing root and a network path are refused", async () => {
    expect(await isAllowedGalleryFolder(fs, gallery, [path.join(base, "nothing"), root])).toBe(true);
    expect(await isAllowedGalleryFolder(fs, gallery, [path.join(base, "nothing")])).toBe(false);
    expect(await isAllowedGalleryFolder(fs, path.join(root, "gone"), [root])).toBe(false);
    expect(await isAllowedGalleryFolder(fs, "//server/share/pictures", [root])).toBe(false);
    expect(await isAllowedGalleryFolder(fs, gallery, [])).toBe(false);
  });

  it("refuses a relative path and a network path before it asks the file system", async () => {
    // A file system that would call anything a folder inside the root: only the checks on the path refuse these.
    const lenient = { realpath: async () => gallery };
    expect(await isAllowedGalleryFolder(lenient, gallery, [root])).toBe(true);
    expect(await isAllowedGalleryFolder(lenient, "holiday", [root])).toBe(false);
    expect(await isAllowedGalleryFolder(lenient, "//server/share/pictures", [root])).toBe(false);
    expect(await isAllowedGalleryFolder(lenient, "\\\\server\\share", [root])).toBe(false);
  });

  it("does not follow a link out of the root", async () => {
    const link = path.join(root, "escape");
    try {
      await fs.symlink(outside, link, "junction");
    } catch {
      // A system that does not allow links cannot show this case.
      return;
    }
    expect(await isAllowedGalleryFolder(fs, link, [root])).toBe(false);
    await fs.rm(link, { recursive: true, force: true });
  });
});

describe("GalleryCardSchema", () => {
  it("takes an image as a data URL and nothing else", () => {
    expect(GalleryCardSchema.safeParse({ src: "data:image/png;base64,AAAA", cover: true }).success).toBe(
      true,
    );
    expect(GalleryCardSchema.safeParse({ src: "https://example.com/a.png", cover: true }).success).toBe(
      false,
    );
    expect(GalleryCardSchema.safeParse({ src: "data:text/html;base64,AAAA", cover: true }).success).toBe(
      false,
    );
    expect(GalleryCardSchema.safeParse({ src: "data:image/png;base64,AAAA" }).success).toBe(false);
  });
});
