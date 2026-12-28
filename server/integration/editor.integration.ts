/** The editor of the Custom API and the own cards in a real browser. The unit tests cover what the editor decides. */

import { readdir, readFile } from "node:fs/promises";
import type { Locator, Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import type { MessageKey } from "../../src/shared/i18n/messages";
import { t } from "../../src/shared/i18n/translate";
import { sourceFileText } from "../../src/sources/customapi/sourceFile";
import { pathOf, valuesSetup } from "../../src/sources/customapi/testData";
import { eventually } from "../src/testUtils";
import { withEditor } from "./editorSteps";
import type { OpenEditor } from "./editorSteps";
import {
  addOwnCard,
  choose,
  fakeApi,
  openPage,
  PASSWORD,
  removeOwnCards,
  saveSettings,
  settingsFile,
  site,
  stateOf,
  submit,
  useServer,
} from "./testServer";

useServer();

/** The dialog of a new source, in which nothing is filled in yet. */
interface NewSource {
  readonly page: Page;
  /** The address of an API that wants the token. */
  readonly url: string;
  readonly dialog: Locator;
  /** The line at the bottom that says what happened last. */
  readonly message: Locator;
  readonly name: Locator;
  readonly address: Locator;
  /** The field of a token that goes into the address. */
  readonly token: Locator;
  /** What "Save as a file" and "Text for an AI" open, and what a loaded file says. */
  readonly card: Locator;
  /** Ask the API. */
  readonly load: () => Promise<void>;
  /**
   * @param key the text of a button
   * @returns the button
   */
  readonly named: (key: MessageKey) => Locator;
  /**
   * Load a file.
   * @param content its text
   */
  readonly upload: (content: string) => Promise<void>;
}

/**
 * Open the editor for a new source, use it, and delete what was saved. With a loaded sample: {@link withEditor}.
 * @param use what is done with the dialog
 */
async function withNewSource(use: (source: NewSource) => Promise<void>): Promise<void> {
  const api = await fakeApi();
  try {
    const { page, problems } = await openPage();
    const dialog = page.locator(".capi-dialog");
    await page.locator("#own-card-new").click();
    await use({
      page,
      url: api.url,
      dialog,
      message: dialog.locator(".capi-footer .form-status"),
      name: dialog.getByLabel(t("customapi.name"), { exact: true }),
      address: dialog.locator(".capi-address input"),
      token: dialog.locator('.capi-source .field:not([hidden]) input[type="password"]'),
      card: dialog.locator(".capi-file"),
      load: () => dialog.locator(".capi-source button[type=submit]").click(),
      named: (key) => dialog.getByRole("button", { name: t(key), exact: true }),
      upload: (content) =>
        dialog.locator('input[type="file"]').setInputFiles({
          name: "source.json",
          mimeType: "application/json",
          buffer: Buffer.from(content),
        }),
    });
    expect(problems).toEqual([]);
  } finally {
    api.close();
    await removeOwnCards();
  }
}

/**
 * Load the sample with the token in the address, and use its first value.
 * @param source the dialog of a new source
 */
async function useFirstValue(source: NewSource): Promise<void> {
  const { dialog, url, address, token, load } = source;
  await address.fill(`${url}?key={token}`);
  await dialog.locator(".capi-source select").first().selectOption("address");
  await token.fill(PASSWORD);
  await load();
  await dialog.locator('.capi-row [data-focus^="add"]').first().click();
}

const NOTE = "First\nsecond <b>line</b>";

/** A file with a note, one value, and an address with gaps. */
const FILE = sourceFileText({
  setup: {
    ...valuesSetup([{ label: "Level", path: pathOf("battery", "level"), display: { kind: "text" } }]),
    title: "Café",
    note: NOTE,
  },
  version: "1.0.0",
  address: { address: "http://{host}/status?city={city}&key={token}", placeholders: ["host", "city"] },
  login: { type: "address" },
});

/**
 * Put values on the first section and the list "rooms" on a second one, which stays open.
 * @param editor the editor
 * @param names the names of the values
 */
async function fillSections(editor: OpenEditor, names: readonly string[]): Promise<void> {
  const { dialog, toggle } = editor;
  for (const name of names) await toggle(name);
  await dialog.locator(".capi-tab-new").click();
  await toggle("rooms");
}

it("keeps an own content source that a newer version saved, until it is deleted", async () => {
  const { page, problems } = await openPage();
  const kept = page.locator(".kept-card");
  await kept.waitFor();
  expect(await kept.textContent()).toContain("Garden");
  const erase = kept.getByRole("button", { name: t("customapi.remove") });
  await erase.click();
  await kept.getByRole("button", { name: t("customapi.keep") }).click();
  await saveSettings({ clockMinimal: true });
  // As it was saved, with what this version does not know.
  expect(await settingsFile()).toContain('"visual": "bars"');
  await erase.click();
  // The question has a button of the same name.
  await erase.click();
  await eventually(async () => expect(await kept.count()).toBe(0));
  expect(await settingsFile()).not.toContain("Garden");
  expect(problems).toEqual([]);
});

describe("the editor of the Custom API", () => {
  it("moves a key out of the address into the hidden field and asks with it", () =>
    withNewSource(async ({ url, dialog, name, address, token, load, named }) => {
      const move = named("customapi.moveToken");
      await address.fill(url);
      expect(await move.isVisible()).toBe(false);
      await address.fill(`${url}?key=${PASSWORD}`);
      await move.click();
      expect(await move.isVisible()).toBe(false);
      expect(await address.inputValue()).toBe(`${url}?key={token}`);
      expect(await dialog.locator(".capi-source select").first().inputValue()).toBe("address");
      expect(await token.count()).toBe(1);
      expect(await token.inputValue()).toBe(PASSWORD);
      expect(await dialog.getByText(t("customapi.loginOpen")).isVisible()).toBe(true);
      await load();
      await dialog.locator('.capi-row [data-focus^="add"]').first().click();
      // Without the place for the token nothing is asked; it is said at the address.
      await address.fill(url);
      await load();
      const state = dialog.locator(".capi-state.form-status-error");
      await eventually(async () => expect(await state.textContent()).toBe(t("customapi.tokenPlaceMissing")));
      await address.fill(`${url}?key={token}`);
      await name.fill("Keyed");
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () => {
        const now = await stateOf();
        expect(now.settings.customapiCards.map(({ setup }) => setup.title)).toEqual(["Keyed"]);
        expect(JSON.stringify(now)).not.toMatch(/private-path|integration-test-password/);
      });
    }));

  it("takes back a list that was doubled and an attribute that was taken off", () =>
    withEditor({}, async ({ dialog, message, fields, control, toggle, undo }) => {
      await toggle("rooms");
      // The copy looks like the list itself, so it is said.
      await control("duplicate").first().click();
      expect(await fields.count()).toBe(2);
      expect(await message.textContent()).toBe(t("customapi.duplicated"));
      await undo();
      expect(await fields.count()).toBe(1);
      const attribute = dialog.locator(".capi-part .capi-field");
      await attribute.locator('[data-focus$=" remove"]').click();
      expect(await attribute.count()).toBe(0);
      await undo();
      expect(await attribute.count()).toBe(1);
    }));

  it("turns the texts of a list into coloured dots, also behind an expression", () => {
    const titles = ["[NEW] [HIGH] a", "[NEW] [CRITICAL] b", "[NEW] [HIGH] c", "[NEW] [LOW] d"];
    const reports = titles.map((title, index) => ({ name: `R${index}`, title }));
    return withEditor({ reports }, async ({ dialog, fields, toggle, save }) => {
      await toggle("reports");
      const column = fields.locator(".capi-field").first();
      await column.locator('[data-focus$=" look"]').selectOption("colors");
      if ((await column.locator(".capi-colors").count()) === 0)
        await column.locator('[data-focus$="more"]').click();
      const texts = column.locator('[data-focus$="customapi.colorText"]');
      await column.locator('[data-focus$="customapi.pattern"]').fill("\\] \\[(\\w+)");
      // What was filled in are the whole titles; they are of no use any more.
      while ((await texts.count()) > 0) await column.locator('[data-focus$="0 remove"]').click();
      expect(await dialog.locator(".capi-hint.is-error").count()).toBeGreaterThan(0);
      for (let index = 0; index < 3; index += 1) await column.locator('[data-focus$="addColor"]').click();
      const found = await Promise.all([0, 1, 2].map((index) => texts.nth(index).inputValue()));
      expect(found).toEqual(["HIGH", "CRITICAL", "LOW"]);
      for (const [at, color] of ["orange", "red", "green"].entries())
        await column.locator('[data-focus$="customapi.color"]').nth(at).selectOption(color);
      expect(await column.locator(".capi-now .capi-dot").getAttribute("data-tone")).toBe("orange");
      expect(await dialog.locator(".capi-hint.is-error").count()).toBe(0);
      expect(JSON.stringify(await save())).toContain('{"text":"CRITICAL","color":"red"}');
    });
  });

  it("copies a text for an AI with the values of the sample, but not where they are from", () =>
    withNewSource(async (source) => {
      const { page, card, named } = source;
      // Without a sample there is nothing to copy.
      expect(await named("customapi.aiOpen").isDisabled()).toBe(true);
      await useFirstValue(source);
      await named("customapi.aiOpen").click();
      const text = await card.locator("textarea").inputValue();
      expect(text).toContain("Cellar");
      expect(text).not.toMatch(/private-path|integration-test-password|\d+\.\d+\.\d+\.\d+/);
      // A page without https has no clipboard.
      await page.evaluate('Object.defineProperty(navigator, "clipboard", { value: undefined })');
      await named("customapi.aiCopy").click();
      await eventually(async () => expect(await card.textContent()).toContain(t("customapi.aiCopied")));
    }));

  it("saves a source as a file without anything private, and reads that file again", () =>
    withNewSource(async (source) => {
      const { page, url, dialog, message, name, card, named, upload } = source;
      await useFirstValue(source);
      await named("customapi.fileSave").click();
      await card.locator("textarea").fill(NOTE);
      await card.locator('input[type="text"]').fill(`${url}?city=London&key=${PASSWORD}`);
      // The host is one of a home network and the key is the token of the login; the city can be shown.
      const city = card.locator(".capi-parts label", { hasText: "city=London" }).locator("input");
      expect(await city.isChecked()).toBe(true);
      expect(await card.locator(".capi-result").textContent()).toContain("?city={city}&key={token}");
      // Without a name it is not saved.
      await named("customapi.fileSaveNow").click();
      await eventually(async () => expect(await message.textContent()).toBe(t("customapi.nameMissing")));
      await name.fill("Café");
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        named("customapi.fileSaveNow").click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/^Cafe_Glimmer-[\w-]+\.json$/);
      const written = await readFile(await download.path(), "utf8");
      expect(written).not.toMatch(/integration-test-password|London|Cellar|\d+\.\d+\.\d+\.\d+/);
      expect(JSON.parse(written)).toMatchObject({
        placeholders: ["host", "city"],
        login: { type: "token" },
      });

      await page.keyboard.press("Escape");
      await named("customapi.discard").click();
      await dialog.waitFor({ state: "detached" });
      await page.locator("#own-card-new").click();
      await upload(written);
      expect(await card.locator(".capi-note").textContent()).toBe(NOTE);
      expect(await name.inputValue()).toBe("Café");
      expect(await dialog.locator(".capi-field").count()).toBe(1);
    }));

  it("says what is wrong with a file, what it leaves out and what its address lacks", () =>
    withNewSource(async ({ dialog, message, name, card, load, upload }) => {
      await upload("{");
      await eventually(async () =>
        expect(await message.textContent()).toBe(t("customapi.fileProblem.noJson")),
      );
      const file = JSON.parse(FILE) as { setup: { cards: object[] } };
      file.setup.cards.push({ type: "map", title: "Later" });
      await upload(JSON.stringify(file));
      await eventually(async () =>
        expect(await card.locator("li").allTextContents()).toEqual([expect.stringContaining("Later")]),
      );
      // The rest of it is there.
      expect(await name.inputValue()).toBe("Café");
      expect(await dialog.locator(".capi-field").count()).toBe(1);
      await load();
      const state = dialog.locator(".capi-state.form-status-error");
      await eventually(async () => expect(await state.textContent()).toContain("{host}, {city}"));
    }));

  it("takes a loaded file back, but not an address the user typed", () =>
    withNewSource(async ({ dialog, name, address, named, upload }) => {
      const loaded = () => eventually(async () => expect(await name.inputValue()).toBe("Café"));
      await upload(FILE);
      await loaded();
      await named("customapi.undo").click();
      expect([await name.inputValue(), await address.inputValue()]).toEqual(["", ""]);
      expect(await dialog.locator(".capi-field").count()).toBe(0);
      await address.fill("https://mine.example/");
      await upload(FILE);
      await loaded();
      await named("customapi.undo").click();
      expect([await name.inputValue(), await address.inputValue()]).toEqual(["", "https://mine.example/"]);
    }));

  it("says where the token goes with the address of a file, until that address has answered", () =>
    withNewSource(async ({ url, dialog, address, token, upload, load }) => {
      await upload(FILE);
      await eventually(async () => expect(await address.inputValue()).toContain("{host}"));
      await address.fill(`${url}?city=London&key={token}`);
      const hint = dialog.locator(".capi-origin");
      expect(await hint.textContent()).toContain(new URL(url).host);
      await token.fill(PASSWORD);
      await load();
      await eventually(async () => expect(await hint.isVisible()).toBe(false));
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () => {
        const [saved] = (await stateOf()).settings.customapiCards;
        expect(saved?.setup).toMatchObject({ title: "Café", note: NOTE });
      });
    }));

  it("loads a sample with a login, saves two sections and never shows the address or the token again", () =>
    withNewSource(async ({ url, dialog, message, name, address, load }) => {
      await address.fill(url);
      await load();
      // Refused: said right below the address.
      await dialog.locator(".capi-state.form-status-error").waitFor();
      await dialog.locator(".capi-source select").first().selectOption("header");
      const login = dialog.locator(".capi-source .field:not([hidden]) input");
      await login.nth(2).fill("X-API-Key");
      await login.nth(3).fill(PASSWORD);
      await load();
      // A value, and the list on a second card; its options are open at once.
      await dialog.locator('.capi-row [data-focus^="add"]').first().click();
      await dialog.locator(".capi-tab-new").click();
      await dialog.locator(".capi-row", { hasText: "rooms" }).locator('[data-focus^="add"]').click();
      expect(await dialog.locator(".capi-part").count()).toBe(2);
      expect(await dialog.locator(".capi-part .capi-field").count()).toBe(1);
      // Without a name it is not saved: the menus show it.
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () => expect(await message.textContent()).toBe(t("customapi.nameMissing")));
      expect((await stateOf()).settings.customapiCards).toEqual([]);
      await name.fill("House");
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () => {
        const state = await stateOf();
        const [card] = state.settings.customapiCards;
        expect(state.mode).toBe(`customapi:${card?.id}`);
        expect(card?.setup.title).toBe("House");
        expect(card?.setup.cards).toMatchObject([
          { type: "values", fields: [{ label: "Level", path: [{ key: "battery" }, { key: "level" }] }] },
          {
            fields: [
              {
                label: "Rooms",
                display: { kind: "entries", show: "table", columns: [{ path: [{ key: "humidity" }] }] },
              },
            ],
          },
        ]);
        expect(JSON.stringify(state)).not.toMatch(/private-path|integration-test-password/);
      });
      await eventually(async () => expect(await message.textContent()).toBe(t("customapi.savedAndShown")));
      expect(site.output).not.toMatch(/private-path|integration-test-password/);
    }));

  it("does not save options that contradict each other, and shows them, whichever section is open", () =>
    withEditor({}, async (editor) => {
      const { dialog, message, control, save } = editor;
      await fillSections(editor, ["level"]);
      await save();
      await control("tab 0").click();
      await control(" look").selectOption("bar");
      await control(" more").click();
      await control(" customapi.barEmpty").fill("100");
      await control(" customapi.barFull").fill("50");
      const wrong = dialog.locator('.capi-field [aria-invalid="true"]');
      expect(await wrong.count()).toBe(2);
      await control("tab 1").click();
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () =>
        expect(await message.textContent()).toBe(t("customapi.barRange", { from: 100, to: 50 })),
      );
      expect(await control("tab 0").getAttribute("aria-pressed")).toBe("true");
      expect((await stateOf()).settings.customapiCards[0]?.setup.cards).toMatchObject([
        { fields: [{ display: { show: "figure" } }] },
        { fields: [{ display: { kind: "entries" } }] },
      ]);
      // A mark ends with the mistake, also after a text that is no number.
      await control(" customapi.barEmpty").fill("x");
      await control(" customapi.barEmpty").fill("0");
      expect(await wrong.count()).toBe(0);
      await save();
    }));

  it("keeps a number that cannot be used marked, and takes a typed one along to another look", () =>
    withEditor({}, async ({ dialog, message, control, toggle }) => {
      await toggle("level");
      await control(" look").selectOption("bar");
      await control(" more").click();
      const warn = control(" customapi.warn");
      const unusable = dialog.locator("[data-unusable]");
      await warn.fill("8x");
      await control(" look").selectOption("graph");
      expect([await warn.inputValue(), await unusable.count()]).toEqual(["8x", 1]);
      await control(" more").click();
      expect(await unusable.count()).toBe(1);
      await dialog.locator(".capi-footer .btn-primary").click();
      expect(await message.textContent()).toBe(t("customapi.numberInvalid"));
      await warn.fill("80");
      await control(" look").selectOption("bar");
      expect(await warn.inputValue()).toBe("80");
    }));

  it("takes a part out of a text with an expression, and does not save a wrong one", () =>
    withEditor({}, async (editor) => {
      const { dialog, message, fields, control, save } = editor;
      await fillSections(editor, ["level", "step"]);
      await control(" entryName customapi.pattern").fill("^(.)");
      expect(await dialog.locator(".capi-name-now").textContent()).toBe("C");
      await control("tab 0").click();
      const text = fields.last();
      await text.locator('[data-focus$=" more"]').click();
      const pattern = text.locator('[data-focus$=" customapi.pattern"]');
      await pattern.fill("(");
      expect(await pattern.getAttribute("aria-invalid")).toBe("true");
      await dialog.locator(".capi-footer .btn-primary").click();
      expect(await message.textContent()).toBe(t("customapi.patternInvalid"));
      await pattern.fill("Phase (\\d+)");
      expect(await text.locator(".capi-hint").first().textContent()).toBe(t("customapi.patternMissed"));
      await pattern.fill("Phase (\\w+)");
      expect(await text.locator(".capi-now").textContent()).toBe("Rinse");
      expect(await text.locator(".capi-hint").first().isHidden()).toBe(true);
      expect((await save()).cards).toMatchObject([
        { fields: [{}, { display: { kind: "text", pattern: "Phase (\\w+)" } }] },
        { fields: [{ display: { name: { display: { pattern: "^(.)" } } } }] },
      ]);
    }));

  it("gives a number and a state a history, which stays while other options change", () =>
    withEditor({}, async ({ fields, control, toggle, save }) => {
      await toggle("level");
      await control(" look").selectOption("history");
      await toggle("step");
      const text = fields.last();
      await text.locator('[data-focus$=" more"]').click();
      await text.locator('[data-focus$=" customapi.pattern"]').fill("Phase (\\w+)");
      await text.locator('[data-focus$=" look"]').selectOption("status");
      await text.locator('[data-focus$=" customapi.history"]').selectOption("on");
      await text.locator('[data-focus$=" customapi.goodText"]').fill("Spin");
      expect((await save()).cards[0]).toMatchObject({
        fields: [
          { display: { kind: "number", show: "history" } },
          { display: { kind: "status", good: "Spin", pattern: "Phase (\\w+)", history: true } },
        ],
      });
    }));

  it("gives a ring the ends of a bar, and keeps the attributes of a list shown as columns", () =>
    withEditor({}, async (editor) => {
      const { dialog, control, toggle, save } = editor;
      await toggle("level");
      await control(" look").selectOption("ring");
      await control(" more").click();
      expect(await control(" customapi.barFull").count()).toBe(1);
      await fillSections(editor, ["step"]);
      await control(" look").first().selectOption("chart");
      expect(await dialog.getByText(t("customapi.chartInfo")).count()).toBe(1);
      expect((await save()).cards).toMatchObject([
        { fields: [{ display: { show: "ring" } }, {}] },
        { fields: [{ display: { show: "chart", columns: [{ path: [{ key: "humidity" }] }] } }] },
      ]);
    }));

  it("saves the wished size, width and number of columns, and says which wish has no room", () =>
    withEditor({}, async (editor) => {
      const { dialog, fields, control, toggle, save } = editor;
      await toggle("level");
      await control(" look").selectOption("ring");
      await fillSections(editor, ["step"]);
      await control("card 1 width").selectOption("wide");
      const columns = dialog.locator('[data-focus="columns"]');
      const refused = dialog.locator(".capi-pane-display .capi-hint");
      // Two columns are too narrow on this display, which is said at the choice.
      await columns.selectOption("2");
      expect(await refused.textContent()).toBe(
        t("customapi.wishRefused", { wish: t("customapi.columnsTwo") }),
      );
      expect(await columns.getAttribute("aria-describedby")).toBe(await refused.getAttribute("id"));
      await columns.selectOption("1");
      expect(await refused.isHidden()).toBe(true);
      await control("tab 0").click();
      for (const field of await fields.all()) await field.locator('[data-focus$=" more"]').click();
      // The whole text would be too long for the large size.
      await control(" customapi.pattern").fill("Phase (\\w+)");
      // A ring has no size, and what the display has room for is not complained about.
      const size = control(" size");
      await size.selectOption("large");
      expect(await size.count()).toBe(1);
      expect(await size.getAttribute("aria-describedby")).toBeNull();
      expect(await save()).toMatchObject({
        columns: 1,
        cards: [{ fields: [{}, { size: "large" }] }, { wide: true }],
      });
    }));

  it("closes with Esc, but asks before a change is lost", () =>
    withEditor({}, async ({ page, dialog, control, toggle, save }) => {
      await toggle("level");
      await save();
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
      // The form of the new card is there; its button opens the editor again.
      await page.getByRole("button", { name: t("customapi.edit") }).click();
      await control("card 0 name").fill("Changed");
      await page.keyboard.press("Escape");
      await dialog.locator(".capi-question").waitFor();
      // Esc takes the question back, it does not answer it.
      await page.keyboard.press("Escape");
      await dialog.locator(".capi-question").waitFor({ state: "detached" });
      expect(await dialog.count()).toBe(1);
      await page.keyboard.press("Escape");
      await dialog.locator(".capi-danger").click();
      await dialog.waitFor({ state: "detached" });
      expect((await stateOf()).settings.customapiCards[0]?.setup.cards[0]?.title).toBe("");
    }));
});

/**
 * The names in the group of the own cards.
 * @param page the page
 * @returns the names, in order
 */
function listed(page: Page): Promise<string[]> {
  return page.locator(`#screen-mode optgroup[label="${t("customapi.group")}"] option`).allTextContents();
}

describe("the own cards", () => {
  it("are added, renamed, coloured, rotated and deleted like sources of their own", async () => {
    const api = await fakeApi();
    try {
      await addOwnCard("00000001", "Solar", api.url);
      const { page, problems } = await openPage();
      const other = await openPage();
      expect(await listed(page)).toEqual(["Solar"]);
      // Another page adds one; it appears here as well.
      await addOwnCard("00000002", "Heating", api.url);
      await eventually(async () => expect(await listed(page)).toEqual(["Solar", "Heating"]));
      // The colours of one leave the other alone, and loading shows it.
      await choose(page, "customapi:00000001");
      await page.locator("#source-form select").selectOption("light");
      await submit(page);
      await eventually(async () => {
        const { mode, settings } = await stateOf();
        expect(mode).toBe("customapi:00000001");
        expect(settings.customapiCards.map(({ theme }) => theme)).toEqual(["light", "dark"]);
      });
      await eventually(async () => expect(await page.locator("#preview-title").textContent()).toBe("Solar"));
      // A new name appears in every page; one that is taken is refused.
      const dialog = page.locator(".capi-dialog");
      const save = dialog.locator(".capi-footer .btn-primary");
      const message = dialog.locator(".capi-footer .form-status");
      await page.getByRole("button", { name: t("customapi.edit") }).click();
      const name = dialog.getByLabel(t("customapi.name"), { exact: true });
      await name.fill("heating");
      await save.click();
      await eventually(async () => expect(await message.textContent()).toBe(t("customapi.nameTaken")));
      await name.fill("Roof");
      await save.click();
      await eventually(async () => expect(await listed(other.page)).toEqual(["Roof", "Heating"]));
      // It has its place in the rotation, until it is deleted. The clock is shown then.
      await saveSettings({ switcherOrder: ["customapi:00000001", "customapi:00000002", "clock"] });
      await dialog
        .locator(".capi-footer")
        .getByRole("button", { name: t("customapi.remove") })
        .click();
      await dialog.locator(".capi-danger").click();
      await dialog.waitFor({ state: "detached" });
      await eventually(async () => {
        const { mode, settings, secrets } = await stateOf();
        expect(mode).toBe("clock");
        expect(settings.switcherOrder).toEqual(["customapi:00000002", "clock"]);
        expect(secrets.customapi?.stored).toEqual(["00000002"]);
      });
      expect(await listed(page)).toEqual(["Heating"]);
      await eventually(async () => expect(await listed(other.page)).toEqual(["Heating"]));
      expect(await readdir(site.dataDir)).not.toContain("customapi-00000001.bin");
      expect([...problems, ...other.problems]).toEqual([]);
      // No name in the log.
      expect(site.output).not.toMatch(/Solar|Roof|Heating/);
    } finally {
      api.close();
      await removeOwnCards();
    }
  });
});
