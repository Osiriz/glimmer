/** The files of the editor of the Custom API and the text for an AI, in a real browser: saved, loaded and copied. */

import { readFile } from "node:fs/promises";
import type { Locator, Route } from "playwright-core";
import { describe, expect, it } from "vitest";
import type { MessageKey } from "../../src/shared/i18n/messages";
import { t } from "../../src/shared/i18n/translate";
import { SOURCE_FILE_MAX_BYTES, sourceFileText } from "../../src/sources/customapi/sourceFile";
import type { SourceFileParts } from "../../src/sources/customapi/sourceFile";
import { numberDisplay, pathOf, valuesSetup } from "../../src/sources/customapi/testData";
import { eventually } from "../src/testUtils";
import { withEditor } from "./editorSteps";
import type { OpenEditor } from "./editorSteps";
import { site, useServer } from "./testServer";

useServer();

const POWER = { label: "Power", path: pathOf("power"), display: numberDisplay("figure") };
const SETUP = valuesSetup([POWER]);

/**
 * The text of a file.
 * @param changes what differs from a file with one value and no address
 * @returns the text
 */
function fileText(changes: Partial<SourceFileParts> = {}): string {
  return sourceFileText({ setup: SETUP, version: "0.1.0", address: null, login: null, ...changes });
}

/**
 * Pick a file, whatever comes of it.
 * @param editor the editor
 * @param text the text of the file
 */
async function pick(editor: OpenEditor, text: string): Promise<void> {
  const file = { name: "source.json", mimeType: "application/json", buffer: Buffer.from(text) };
  await editor.dialog.locator('input[type="file"]').setInputFiles(file);
}

/**
 * Load a file and wait until it is there.
 * @param editor the editor
 * @param text the text of the file
 * @param said what is said then: whether its address was taken
 */
async function load(
  editor: OpenEditor,
  text: string,
  said: MessageKey = "customapi.fileLoadedKept",
): Promise<void> {
  await pick(editor, text);
  await eventually(async () => expect(await editor.message.textContent()).toBe(t(said)));
}

/**
 * @param place where the button is
 * @param key its text
 * @returns the button
 */
function named(place: Locator, key: MessageKey): Locator {
  return place.getByRole("button", { name: t(key), exact: true });
}

/** The parts of the card that saves a file. */
interface SaveCard {
  readonly card: Locator;
  readonly address: Locator;
  /** The address as it goes into the file. */
  readonly result: Locator;
}

/**
 * Open the card that saves a file.
 * @param editor the editor
 * @returns its parts
 */
async function openSave(editor: OpenEditor): Promise<SaveCard> {
  await named(editor.dialog, "customapi.fileSave").click();
  const card = editor.dialog.locator(".capi-file");
  return { card, address: card.locator('input[type="text"]'), result: card.locator(".capi-result") };
}

/**
 * Save the file.
 * @param editor the editor
 * @returns what is in it
 */
async function saveFile(editor: OpenEditor): Promise<unknown> {
  const [download] = await Promise.all([
    editor.page.waitForEvent("download"),
    named(editor.dialog, "customapi.fileSaveNow").click(),
  ]);
  return JSON.parse(await readFile(await download.path(), "utf8"));
}

/**
 * Open the text and press the button that copies it.
 * @param editor the editor
 * @returns the card, and the text
 */
async function copy(editor: OpenEditor): Promise<{ card: Locator; text: string }> {
  const card = editor.dialog.locator(".capi-file");
  await named(editor.dialog, "customapi.aiOpen").click();
  const text = await card.locator("textarea").inputValue();
  expect(text).toContain("Cellar");
  await named(card, "customapi.aiCopy").click();
  return { card, text };
}

describe("saving a source as a file", () => {
  it("is refused with an address that is not one", () =>
    withEditor({}, async (editor) => {
      const { page, message, toggle } = editor;
      const downloads: string[] = [];
      page.on("download", (download) => downloads.push(download.suggestedFilename()));
      await toggle("step");
      const { card, address } = await openSave(editor);
      await address.fill("no address");
      await named(card, "customapi.fileSaveNow").click();
      expect(await message.textContent()).toBe(t("customapi.addressInvalid"));
      expect(await address.and(page.locator(":focus")).getAttribute("aria-invalid")).toBe("true");
      await address.fill("https://api.example.com/");
      expect(await address.getAttribute("aria-invalid")).toBeNull();
      expect(await saveFile(editor)).toMatchObject({ address: "https://api.example.com/" });
      expect(downloads).toHaveLength(1);
    }));

  it("writes a hidden part of the address once the user shows it", () =>
    withEditor({}, async (editor) => {
      await editor.toggle("step");
      const { card, address, result } = await openSave(editor);
      await address.fill("https://api.example.com/status?city=London&unit=metric");
      const city = card.locator(".capi-parts label", { hasText: "city=London" }).locator("input");
      const hidden = "https://api.example.com/status?city={city}&unit={unit}";
      const shown = "https://api.example.com/status?city=London&unit={unit}";
      expect(await result.textContent()).toBe(hidden);
      await city.uncheck();
      expect(await result.textContent()).toBe(shown);
      await city.check();
      expect(await result.textContent()).toBe(hidden);
      await city.uncheck();
      expect(await saveFile(editor)).toMatchObject({ address: shown, placeholders: ["unit"] });
    }));

  it("names the header of the login, not its token", () =>
    withEditor({}, async (editor) => {
      const { dialog, toggle } = editor;
      await toggle("step");
      await dialog.locator(".capi-source select").first().selectOption("header");
      await dialog.getByLabel(t("customapi.header"), { exact: true }).fill("X-Station");
      await dialog.getByLabel(t("customapi.token"), { exact: true }).fill("typed-token");
      const { card } = await openSave(editor);
      const login = `${t("customapi.login.header")}, X-Station`;
      expect(await card.textContent()).toContain(t("customapi.fileLogin", { login }));
      const file = await saveFile(editor);
      expect(file).toMatchObject({ login: { type: "header", name: "X-Station" } });
      expect(JSON.stringify(file)).not.toContain("typed-token");
    }));

  it("warns while something in the note may be private", () =>
    withEditor({}, async (editor) => {
      const { card } = await openSave(editor);
      const warning = card.locator(".capi-hint");
      const note = card.locator("textarea");
      expect(await warning.getAttribute("hidden")).toBe("");
      await note.fill("Ask http://192.168.1.10/status");
      expect(await warning.textContent()).toBe(t("customapi.fileNotePrivate"));
      expect(await warning.isVisible()).toBe(true);
      await note.fill("Ask your own station");
      expect(await warning.getAttribute("hidden")).toBe("");
    }));

  it.each([
    ["the button that opened it", "customapi.fileSave"],
    ["its own button", "common.close"],
  ] as const)("ends with %s, and nothing of a typed address stays in the page", (_name, key) =>
    withEditor({}, async (editor) => {
      const { page, dialog } = editor;
      const { card, address } = await openSave(editor);
      await address.fill("https://api.example.com/my-street");
      expect(await page.content()).toContain("my-street");
      await named(key === "common.close" ? card : dialog, key).click();
      expect(await card.isVisible()).toBe(false);
      expect(await page.content()).not.toContain("my-street");
      expect(await named(dialog, "customapi.fileSave").and(page.locator(":focus")).count()).toBe(1);
      const again = await openSave(editor);
      expect(await again.address.inputValue()).toBe("");
    }),
  );

  it("closes the card and gives the focus back to its button", () =>
    withEditor({}, async (editor) => {
      const { page, dialog, toggle } = editor;
      await toggle("step");
      const { card } = await openSave(editor);
      await saveFile(editor);
      await eventually(async () => expect(await card.isVisible()).toBe(false));
      expect(await named(dialog, "customapi.fileSave").and(page.locator(":focus")).count()).toBe(1);
    }));
});

describe("loading a file", () => {
  it("refuses one that is too large and changes nothing", () =>
    withEditor({}, async (editor) => {
      const { message, fields, toggle } = editor;
      await toggle("step");
      await pick(editor, fileText() + " ".repeat(SOURCE_FILE_MAX_BYTES));
      await eventually(async () =>
        expect(await message.textContent()).toBe(t("customapi.fileProblem.tooLarge")),
      );
      expect(await fields.locator(".capi-path").allTextContents()).toEqual(["step"]);
    }));

  it("takes the same file again", () =>
    withEditor({}, async (editor) => {
      const { dialog, control } = editor;
      await dialog.locator(".capi-address input").fill("");
      await load(editor, fileText(), "customapi.fileLoaded");
      // A browser tells nothing when the picked file is the one that is picked already.
      expect(await dialog.locator('input[type="file"]').inputValue()).toBe("");
      await control("card 0 name").fill("Changed");
      await load(editor, fileText(), "customapi.fileLoaded");
      expect(await control("card 0 name").inputValue()).toBe("Solar");
    }));

  it("opens no card without a note and with nothing left out, and closes the one that is open", () =>
    withEditor({}, async (editor) => {
      const { card } = await openSave(editor);
      await load(editor, fileText());
      await eventually(async () => expect(await card.isVisible()).toBe(false));
    }));

  it("takes over the interval, the columns and the note", () =>
    withEditor({ power: 40 }, async (editor) => {
      const { dialog, control, save } = editor;
      const [card] = SETUP.cards;
      const cards = [card!, card!];
      const setup = { ...SETUP, intervalS: 300, columns: 2, note: "Ask your station", cards } as const;
      await load(editor, fileText({ setup }));
      expect(await dialog.getByLabel(t("customapi.interval")).inputValue()).toBe("300");
      expect(await control("columns").inputValue()).toBe("2");
      const { card: saving } = await openSave(editor);
      expect(await saving.locator("textarea").inputValue()).toBe("Ask your station");
      expect(await save()).toEqual({ ...setup, title: "Test" });
    }));

  it("puts its address in the place of that of the file before, and undo brings that back", () =>
    withEditor({}, async (editor) => {
      const { dialog, undo } = editor;
      const typed = dialog.locator(".capi-address input");
      const login = dialog.locator(".capi-source select").first();
      await typed.fill("");
      const first = { address: "https://one.example.com/{id}", placeholders: ["id"] };
      const second = { address: "https://two.example.com/", placeholders: [] };
      await load(editor, fileText({ address: first, login: { type: "basic" } }), "customapi.fileLoaded");
      expect([await typed.inputValue(), await login.inputValue()]).toEqual([first.address, "basic"]);
      await load(editor, fileText({ address: second }), "customapi.fileLoaded");
      await eventually(async () => expect(await typed.inputValue()).toBe(second.address));
      expect(await login.inputValue()).toBe("none");
      await undo();
      expect([await typed.inputValue(), await login.inputValue()]).toEqual([first.address, "basic"]);
    }));

  it("ends the mark on a missing address when it brings one", () =>
    withEditor({ power: 40 }, async (editor) => {
      const address = editor.dialog.locator(".capi-address input");
      await address.fill("");
      await editor.dialog.locator(".capi-source button[type=submit]").click();
      expect(await address.getAttribute("aria-invalid")).toBe("true");
      const from = { address: "https://api.example.com/", placeholders: [] };
      await load(editor, fileText({ address: from }), "customapi.fileLoaded");
      expect(await address.inputValue()).toBe(from.address);
      expect(await address.getAttribute("aria-invalid")).toBeNull();
      expect(await address.getAttribute("aria-describedby")).toBeNull();
    }));

  it("closes the options that were open", () =>
    withEditor({ power: 40 }, async (editor) => {
      const { dialog, control, toggle } = editor;
      await toggle("power");
      await control(" more").click();
      expect(await dialog.locator(".capi-details").count()).toBe(1);
      await load(editor, fileText());
      expect(await dialog.locator(".capi-details").count()).toBe(0);
    }));

  it("keeps the stored address of a source", () =>
    withEditor({ power: 40 }, async (editor) => {
      const { dialog, fields, toggle, save } = editor;
      const typed = dialog.locator(".capi-address input");
      await toggle("step");
      await save();
      const address = { address: "https://other.example.com/", placeholders: [] };
      await load(editor, fileText({ address, login: { type: "basic" } }));
      expect(await typed.inputValue()).toBe("");
      // The sample is asked for at the stored address, which knows this value.
      await dialog.locator(".capi-source button[type=submit]").click();
      await eventually(async () => expect(await fields.locator(".capi-now").textContent()).toBe("40"));
    }));

  it("can be undone while a sample for it is on its way", () =>
    withEditor({}, async (editor) => {
      const { page, dialog, fields, toggle, undo } = editor;
      const ask = dialog.locator(".capi-source button[type=submit]");
      await toggle("step");
      await load(editor, fileText());
      const held: Route[] = [];
      await page.route("**/api/customapi:sample", (route) => void held.push(route));
      await ask.click();
      await eventually(() => expect(held).toHaveLength(1));
      expect(await ask.isDisabled()).toBe(true);
      await undo();
      expect(await ask.isDisabled()).toBe(false);
      // The late answer is for nobody: the sample from before is still there.
      const late = page.waitForResponse("**/api/customapi:sample");
      await Promise.all(held.map((route) => route.continue()));
      await (await late).finished();
      expect(await fields.locator(".capi-now").textContent()).toBe("Phase Rinse, 12 min");
      expect(await ask.isDisabled()).toBe(false);
    }));
});

describe("the text for an AI", () => {
  it("is copied to the clipboard", () =>
    withEditor({}, async (editor) => {
      const { page } = editor;
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: site.origin });
      const { card, text } = await copy(editor);
      await eventually(async () =>
        expect(await card.locator('[role="status"]').textContent()).toBe(t("customapi.aiCopied")),
      );
      const copied = String(await page.evaluate("navigator.clipboard.readText()"));
      expect(copied.replaceAll("\r\n", "\n")).toBe(text);
    }));

  it("stays selected for the keyboard when it cannot be copied, which is said", () =>
    withEditor({}, async (editor) => {
      const { page } = editor;
      await page.evaluate(`
        navigator.clipboard.writeText = () => Promise.reject(new Error("refused"));
        document.execCommand = () => false;
      `);
      const { card, text } = await copy(editor);
      await eventually(async () =>
        expect(await card.locator('[role="status"]').textContent()).toBe(t("customapi.aiNotCopied")),
      );
      expect(
        await page.evaluate(
          "((area) => area.value.slice(area.selectionStart, area.selectionEnd))(document.querySelector('.capi-file textarea'))",
        ),
      ).toBe(text);
    }));
});
