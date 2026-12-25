/**
 * The picture of every card page in the Chromium and with the fonts of the image, upright and sideways, against the
 * reference pictures in `references/`. Runs in the image only (`npm run test:integration`): another Chromium or other
 * fonts draw other pixels. After a wanted change: `npm run test:integration -- --update`, look at the new pictures,
 * commit them.
 */

import { EventEmitter, once } from "node:events";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { imageToRgb565LE } from "../../src/shared/display/rgb565";
import type { RgbaImage } from "../../src/shared/display/rgb565";
import { SOURCES } from "../../src/sources/registry";
import { SETUP_CODE_PAGE, SetupCodeCardSchema } from "../src/auth/setupCodeView";
import type { SetupCodeCard } from "../src/auth/setupCodeView";
import { launchCardBrowser } from "../src/render/chromiumBrowser";
import type { RunningCardBrowser } from "../src/render/chromiumBrowser";
import { ChromiumCardHost } from "../src/render/chromiumCardHost";
import type { ChromiumCardHostOptions } from "../src/render/chromiumCardHost";
import { decodePng, encodePng, rgb565ToRgba } from "../src/render/pngFrame";
import { CARD_EXAMPLES, LOCALE, NOW, TIME_ZONE } from "./cards";
import { differentShare, MAX_DIFFERENT_SHARE } from "./compare";

const REFERENCES = path.resolve("integration/references");
/** Where the pictures of this run go when they differ, or as the new references (scripts/integration.mjs copies them). */
const OUTPUT = process.env["INTEGRATION_OUTPUT"] ?? path.join(tmpdir(), "glimmer-integration");
const UPDATE = process.env["UPDATE_REFERENCES"] === "1";
const SIZES = {
  portrait: { width: 320, height: 480 },
  landscape: { width: 480, height: 320 },
} as const;

let browser: RunningCardBrowser;
let templates: string;

beforeAll(async () => {
  await mkdir(OUTPUT, { recursive: true });
  // The built pages with a clock that stands still: a line in front of each page script.
  templates = await mkdtemp(path.join(tmpdir(), "glimmer-cards-"));
  await cp(path.resolve("dist/templates"), templates, { recursive: true });
  for (const { templateDir } of CARD_EXAMPLES.map(({ mode }) => SOURCES[mode])) {
    const script = path.resolve("dist/templates", templateDir, "card.js");
    await writeFile(
      path.join(templates, templateDir, "card.js"),
      `Date.now = () => ${NOW};\n${await readFile(script, "utf8")}`,
    );
  }
  browser = await launchCardBrowser({ locale: LOCALE, timezoneId: TIME_ZONE });
});

afterAll(async () => {
  await browser?.close();
  await rm(templates, { recursive: true, force: true });
});

/** A card and the page that shows it. */
interface PageExample {
  readonly name: string;
  readonly card: unknown;
  readonly templateDir: string;
  readonly cardSchema: ChromiumCardHostOptions["cardSchema"];
}

/** Every picture: the cards of the sources, and the code for setting up the PIN. */
const EXAMPLES: readonly PageExample[] = [
  ...CARD_EXAMPLES.map(({ name, card, mode }) => {
    const { templateDir, cardSchema } = SOURCES[mode];
    return { name, card, templateDir, cardSchema };
  }),
  {
    name: "setupcode",
    card: { code: "482913", minutes: 10 } satisfies SetupCodeCard,
    templateDir: SETUP_CODE_PAGE,
    cardSchema: SetupCodeCardSchema,
  },
];

/**
 * Show a card and take its picture, in the colours of the display.
 * @param example the card and its page
 * @param size the size of the page
 * @returns the picture
 */
async function pictureOf(example: PageExample, size: { width: number; height: number }): Promise<RgbaImage> {
  const { templateDir, cardSchema } = example;
  const warnings: string[] = [];
  const paints = new EventEmitter();
  const firstPaint = once(paints, "paint");
  const host = new ChromiumCardHost({
    browser,
    indexPath: path.join(templates, templateDir, "index.html"),
    cardSchema,
    size: () => size,
    onRendered: () => paints.emit("paint"),
    log: { warn: (message) => warnings.push(message), debug: (message) => warnings.push(message) },
  });
  try {
    host.sendCard(example.card);
    await host.open();
    await firstPaint;
    const frame = await host.capture();
    expect(warnings).toEqual([]);
    if (!frame?.changed) throw new Error("The page gave no picture.");
    return rgb565ToRgba(imageToRgb565LE(frame), frame.width, frame.height);
  } finally {
    host.close();
  }
}

describe.each(EXAMPLES)("the picture of $name", (example) => {
  it.each(["portrait", "landscape"] as const)("%s", async (orientation) => {
    const file = `${example.name}-${orientation}.png`;
    const picture = await pictureOf(example, SIZES[orientation]);
    if (UPDATE) {
      await writeFile(path.join(OUTPUT, file), encodePng(picture));
      return;
    }
    const reference = await readFile(path.join(REFERENCES, file)).catch(() => null);
    const share = reference === null ? 1 : differentShare(picture, decodePng(reference));
    if (share > MAX_DIFFERENT_SHARE) await writeFile(path.join(OUTPUT, file), encodePng(picture));
    expect(share, `${file}: share of different pixels (1: no reference)`).toBeLessThanOrEqual(
      MAX_DIFFERENT_SHARE,
    );
  });
});

describe("the comparison", () => {
  it("accepts one step of the display's colours and notices a changed word", () => {
    const { width, height } = SIZES.portrait;
    const plain = { data: new Uint8Array(width * height * 4).fill(100), width, height };
    const step = { ...plain, data: plain.data.map((value) => value + 8) };
    expect(differentShare(plain, step)).toBe(0);
    // About the area of a short word: 20 x 10 pixels.
    const word = { ...plain, data: plain.data.slice() };
    for (let row = 0; row < 10; row++) word.data.fill(255, row * width * 4, (row * width + 20) * 4);
    expect(differentShare(plain, word)).toBeGreaterThan(MAX_DIFFERENT_SHARE);
    expect(differentShare(plain, { ...plain, width: height, height: width })).toBe(1);
  });
});
