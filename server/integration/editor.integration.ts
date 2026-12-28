/** The editor of the Custom API and the own cards in a real browser. The unit tests cover what the editor decides. */

import { readdir, readFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import type { MessageKey } from "../../src/shared/i18n/messages";
import { t } from "../../src/shared/i18n/translate";
import { eventually } from "../src/testUtils";
import { addOwnCard, choose, fakeApi, openPage, PASSWORD, removeOwnCards, saveSettings, settingsFile, site, stateOf, submit, useServer } from "./testServer";

useServer();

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
  it("moves a key out of the address into the hidden field and asks with it", async () => {
    const api = await fakeApi();
    try {
      const { page, problems } = await openPage();
      const dialog = page.locator(".capi-dialog");
      await page.locator("#own-card-new").click();
      const address = dialog.locator(".capi-address input");
      const move = dialog.getByRole("button", { name: t("customapi.moveToken") });
      await address.fill(api.url);
      expect(await move.isVisible()).toBe(false);
      await address.fill(`${api.url}?key=${PASSWORD}`);
      await move.click();
      expect(await move.isVisible()).toBe(false);
      expect(await address.inputValue()).toBe(`${api.url}?key={token}`);
      expect(await dialog.locator(".capi-source select").first().inputValue()).toBe("address");
      const token = dialog.locator('.capi-source .field:not([hidden]) input[type="password"]');
      expect(await token.count()).toBe(1);
      expect(await token.inputValue()).toBe(PASSWORD);
      expect(await dialog.getByText(t("customapi.loginOpen")).isVisible()).toBe(true);
      await dialog.locator(".capi-source button[type=submit]").click();
      await dialog.locator('.capi-row [data-focus^="add"]').first().click();
      // Without the place for the token nothing is asked; it is said at the address.
      await address.fill(api.url);
      await dialog.locator(".capi-source button[type=submit]").click();
      const state = dialog.locator(".capi-state.form-status-error");
      await eventually(async () => expect(await state.textContent()).toBe(t("customapi.tokenPlaceMissing")));
      await address.fill(`${api.url}?key={token}`);
      await dialog.getByLabel(t("customapi.name"), { exact: true }).fill("Keyed");
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () => {
        const now = await stateOf();
        expect(now.settings.customapiCards.map(({ setup }) => setup.title)).toEqual(["Keyed"]);
        expect(JSON.stringify(now)).not.toMatch(/private-path|integration-test-password/);
      });
      expect(problems).toEqual([]);
    } finally {
      await removeOwnCards();
      api.close();
    }
  });

  it("turns the texts of a list into coloured dots, also behind an expression", async () => {
    const titles = ["[NEW] [HIGH] a", "[NEW] [CRITICAL] b", "[NEW] [HIGH] c", "[NEW] [LOW] d"];
    const api = await fakeApi({ reports: titles.map((title, index) => ({ name: `R${index}`, title })) });
    try {
      const { page, problems } = await openPage();
      const dialog = page.locator(".capi-dialog");
      await page.locator("#own-card-new").click();
      await dialog.getByLabel(t("customapi.name"), { exact: true }).fill("Reports");
      await dialog.locator(".capi-address input").fill(`${api.url}?key=${PASSWORD}`);
      await dialog.locator(".capi-source button[type=submit]").click();
      await dialog.locator(".capi-row", { hasText: "reports" }).locator('[data-focus^="add"]').click();
      const list = dialog.locator(".capi-field.is-list");
      if ((await list.locator(".capi-part").count()) === 0)
        await list.locator('[data-focus$="more"]').first().click();
      // The same list once more is said and can be taken back: the copy looks like the list itself.
      await list.locator('[data-focus$="duplicate"]').click();
      expect(await list.count()).toBe(2);
      const message = dialog.locator(".capi-footer .form-status");
      expect(await message.textContent()).toBe(t("customapi.duplicated"));
      await dialog.getByRole("button", { name: t("customapi.undo"), exact: true }).click();
      expect(await list.count()).toBe(1);
      const column = list.locator(".capi-field").first();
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
      const pick = (at: number, color: string) =>
        column.locator('[data-focus$="customapi.color"]').nth(at).selectOption(color);
      await pick(0, "orange");
      await pick(1, "red");
      await pick(2, "green");
      expect(await column.locator(".capi-now .capi-dot").getAttribute("data-tone")).toBe("orange");
      expect(await dialog.locator(".capi-hint.is-error").count()).toBe(0);
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () => {
        const [saved] = (await stateOf()).settings.customapiCards;
        expect(JSON.stringify(saved?.setup)).toContain('{"text":"CRITICAL","color":"red"}');
      });
      expect(problems).toEqual([]);
    } finally {
      await removeOwnCards();
      api.close();
    }
  });

  it("saves a source as a file without anything private, and loads it into a new one", async () => {
    const api = await fakeApi();
    try {
      const { page, problems } = await openPage();
      const dialog = page.locator(".capi-dialog");
      const named = (key: MessageKey) => dialog.getByRole("button", { name: t(key), exact: true });
      const card = dialog.locator(".capi-file");
      const message = dialog.locator(".capi-footer .form-status");
      await page.locator("#own-card-new").click();
      const address = dialog.locator(".capi-address input");
      // Without a sample there is nothing to copy.
      expect(await named("customapi.aiOpen").isDisabled()).toBe(true);
      await address.fill(`${api.url}?key={token}`);
      await dialog.locator(".capi-source select").first().selectOption("address");
      await dialog.locator('.capi-source .field:not([hidden]) input[type="password"]').fill(PASSWORD);
      await dialog.locator(".capi-source button[type=submit]").click();
      await dialog.locator('.capi-row [data-focus^="add"]').first().click();
      // The text for an AI has the values of the sample, but not where they are from.
      await named("customapi.aiOpen").click();
      const text = await card.locator("textarea").inputValue();
      expect(text).toContain("Cellar");
      expect(text).not.toMatch(/private-path|integration-test-password|\d+\.\d+\.\d+\.\d+/);
      // A page without https has no clipboard.
      await page.evaluate('Object.defineProperty(navigator, "clipboard", { value: undefined })');
      await named("customapi.aiCopy").click();
      await eventually(async () => expect(await card.textContent()).toContain(t("customapi.aiCopied")));

      await named("customapi.fileSave").click();
      await card.locator("textarea").fill("First\nsecond <b>line</b>");
      await card.locator('input[type="text"]').fill(`${api.url}?city=London&key=${PASSWORD}`);
      // The host is one of a home network and the key is the token of the login; the city can be shown.
      const city = card.locator(".capi-parts label", { hasText: "city=London" }).locator("input");
      expect(await city.isChecked()).toBe(true);
      expect(await card.locator(".capi-result").textContent()).toContain("?city={city}&key={token}");
      // Without a name it is not saved.
      await named("customapi.fileSaveNow").click();
      await eventually(async () => expect(await message.textContent()).toBe(t("customapi.nameMissing")));
      await dialog.getByLabel(t("customapi.name"), { exact: true }).fill("Café");
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        named("customapi.fileSaveNow").click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/^Cafe_Glimmer-[\w-]+\.json$/);
      const written = await readFile(await download.path(), "utf8");
      expect(written).not.toMatch(/integration-test-password|London|Cellar|\d+\.\d+\.\d+\.\d+/);
      const file = JSON.parse(written) as { setup: { cards: object[] } };
      expect(file).toMatchObject({ placeholders: ["host", "city"], login: { type: "token" } });

      // Loaded into another source: something of it is not known, and the address still has gaps.
      await page.keyboard.press("Escape");
      await named("customapi.discard").click();
      await dialog.waitFor({ state: "detached" });
      await page.locator("#own-card-new").click();
      file.setup.cards.push({ type: "map", title: "Later" });
      const upload = (content: string): Promise<void> =>
        dialog.locator('input[type="file"]').setInputFiles({
          name: "source.json",
          mimeType: "application/json",
          buffer: Buffer.from(content),
        });
      await upload("{");
      await eventually(async () =>
        expect(await message.textContent()).toBe(t("customapi.fileProblem.noJson")),
      );
      await upload(JSON.stringify(file));
      expect(await card.locator(".capi-note").textContent()).toBe("First\nsecond <b>line</b>");
      expect(await card.locator("li").allTextContents()).toEqual([expect.stringContaining("Later")]);
      const name = dialog.getByLabel(t("customapi.name"), { exact: true });
      expect(await name.inputValue()).toBe("Café");
      expect(await dialog.locator(".capi-field").count()).toBe(1);
      await dialog.locator(".capi-source button[type=submit]").click();
      const state = dialog.locator(".capi-state.form-status-error");
      await eventually(async () => expect(await state.textContent()).toContain("{host}, {city}"));
      await named("customapi.undo").click();
      expect([await name.inputValue(), await address.inputValue()]).toEqual(["", ""]);
      expect(await dialog.locator(".capi-field").count()).toBe(0);

      // An address the user typed stays, also when the file is undone.
      await address.fill("https://mine.example/");
      await upload(JSON.stringify(file));
      await eventually(async () => expect(await name.inputValue()).toBe("Café"));
      await named("customapi.undo").click();
      expect([await name.inputValue(), await address.inputValue()]).toEqual(["", "https://mine.example/"]);
      await address.fill("");

      // Filled in, it says where the token goes until the address has answered.
      await upload(JSON.stringify(file));
      await eventually(async () => expect(await address.inputValue()).toContain("{host}"));
      await address.fill(`${api.url}?city=London&key={token}`);
      const hint = dialog.locator(".capi-origin");
      expect(await hint.textContent()).toContain(new URL(api.url).host);
      await dialog.locator('.capi-source .field:not([hidden]) input[type="password"]').fill(PASSWORD);
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () => {
        const [saved] = (await stateOf()).settings.customapiCards;
        expect(saved?.setup).toMatchObject({ title: "Café", note: "First\nsecond <b>line</b>" });
      });
      await eventually(async () => expect(await hint.isVisible()).toBe(false));
      expect(problems).toEqual([]);
    } finally {
      await removeOwnCards();
      api.close();
    }
  });

  it("loads a sample, puts values on cards, saves them and never shows the address or the token again", async () => {
    const api = await fakeApi();
    try {
      const { page, problems } = await openPage();
      const open = page.locator("#own-card-new");
      const dialog = page.locator(".capi-dialog");
      const load = dialog.locator(".capi-source button[type=submit]");
      const message = dialog.locator(".capi-footer .form-status");
      await open.click();
      const name = dialog.getByLabel(t("customapi.name"), { exact: true });
      await dialog.locator(".capi-address input").fill(api.url);
      await load.click();
      // Refused: said right below the address.
      await dialog.locator(".capi-state.form-status-error").waitFor();
      await dialog.locator(".capi-source select").first().selectOption("header");
      const login = dialog.locator(".capi-source .field:not([hidden]) input");
      await login.nth(2).fill("X-API-Key");
      await login.nth(3).fill(PASSWORD);
      await load.click();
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
      // Options that contradict each other are not saved, whichever card is open: the wrong one is shown.
      await dialog.locator('[data-focus="tab 0"]').click();
      await dialog.locator('.capi-field [data-focus$=" look"]').selectOption("bar");
      await dialog.locator('.capi-field [data-focus$=" more"]').click();
      const empty = dialog.locator('[data-focus$=" customapi.barEmpty"]');
      await empty.fill("100");
      await dialog.locator('[data-focus$=" customapi.barFull"]').fill("50");
      const wrong = dialog.locator('.capi-field [aria-invalid="true"]');
      expect(await wrong.count()).toBe(2);
      await dialog.locator('[data-focus="tab 1"]').click();
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () =>
        expect(await message.textContent()).toBe(t("customapi.barRange", { from: 100, to: 50 })),
      );
      expect(await dialog.locator('[data-focus="tab 0"]').getAttribute("aria-pressed")).toBe("true");
      expect((await stateOf()).settings.customapiCards[0]?.setup.cards).toMatchObject([
        { fields: [{ display: { show: "figure" } }] },
        { fields: [{ display: { kind: "entries" } }] },
      ]);
      // A mark ends with the mistake, also after a text that is no number.
      await empty.fill("x");
      await empty.fill("0");
      expect(await wrong.count()).toBe(0);
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () => expect(await message.textContent()).toBe(t("customapi.savedAndShown")));
      // A number that cannot be used stays marked, whatever else is clicked, and is never saved over.
      const warn = dialog.locator('[data-focus$=" customapi.warn"]');
      const unusable = dialog.locator("[data-unusable]");
      await warn.fill("8x");
      await dialog.locator('.capi-field [data-focus$=" look"]').selectOption("graph");
      expect([await warn.inputValue(), await unusable.count()]).toEqual(["8x", 1]);
      await dialog.locator('.capi-field [data-focus$=" more"]').click();
      expect(await unusable.count()).toBe(1);
      await dialog.locator(".capi-footer .btn-primary").click();
      expect(await message.textContent()).toBe(t("customapi.numberInvalid"));
      // What was typed just before goes along to another look.
      await warn.fill("80");
      await dialog.locator('.capi-field [data-focus$=" look"]').selectOption("bar");
      expect(await warn.inputValue()).toBe("80");
      await warn.fill("");
      // An attribute of a list that is taken off can be had back.
      await dialog.locator('[data-focus="tab 1"]').click();
      const attribute = dialog.locator(".capi-part .capi-field");
      await attribute.locator('[data-focus$=" remove"]').click();
      expect(await attribute.count()).toBe(0);
      await dialog.getByRole("button", { name: t("customapi.undo") }).click();
      expect(await attribute.count()).toBe(1);
      // An expression takes a part out of a text, for the name of an entry and for a value; a wrong one is not saved.
      await dialog.locator('[data-focus$=" entryName customapi.pattern"]').fill("^(.)");
      expect(await dialog.locator(".capi-name-now").textContent()).toBe("C");
      await dialog.locator('[data-focus="tab 0"]').click();
      await dialog.locator(".capi-row", { hasText: "step" }).locator('[data-focus^="add"]').click();
      const text = dialog.locator(".capi-field").last();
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
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () => expect(await message.textContent()).toBe(t("customapi.savedAndShown")));
      expect((await stateOf()).settings.customapiCards[0]?.setup.cards).toMatchObject([
        { fields: [{}, { display: { kind: "text", pattern: "Phase (\\w+)" } }] },
        { fields: [{ display: { name: { display: { pattern: "^(.)" } } } }] },
      ]);
      // A state can have a history, which stays while its other options change; a number has it as a look.
      await text.locator('[data-focus$=" look"]').selectOption("status");
      await text.locator('[data-focus$=" customapi.history"]').selectOption("on");
      await text.locator('[data-focus$=" customapi.goodText"]').fill("Spin");
      await dialog.locator('.capi-field [data-focus$=" look"]').first().selectOption("history");
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () =>
        expect((await stateOf()).settings.customapiCards[0]?.setup.cards[0]).toMatchObject({
          fields: [
            { display: { kind: "number", show: "history" } },
            { display: { kind: "status", good: "Spin", pattern: "Phase (\\w+)", history: true } },
          ],
        }),
      );
      await eventually(async () => expect(await message.textContent()).toBe(t("customapi.savedAndShown")));
      // A ring has the ends of a bar; a list as columns keeps its attributes and says which of them it draws.
      await dialog.locator('.capi-field [data-focus$=" look"]').first().selectOption("ring");
      expect(await dialog.locator('[data-focus$=" customapi.barFull"]').first().count()).toBe(1);
      await dialog.locator('[data-focus="tab 1"]').click();
      await dialog.locator('.capi-field [data-focus$=" look"]').first().selectOption("chart");
      expect(await dialog.getByText(t("customapi.chartInfo")).count()).toBe(1);
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () =>
        expect((await stateOf()).settings.customapiCards[0]?.setup.cards).toMatchObject([
          { fields: [{ display: { show: "ring" } }, {}] },
          { fields: [{ display: { show: "chart", columns: [{ path: [{ key: "humidity" }] }] } }] },
        ]),
      );
      await eventually(async () => expect(await message.textContent()).toBe(t("customapi.savedAndShown")));
      // The layout can be asked for: the size of a value, the width of a section and the number of columns.
      await dialog.locator('[data-focus="card 1 width"]').selectOption("wide");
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
      await dialog.locator('[data-focus="tab 0"]').click();
      const size = text.locator('[data-focus$=" size"]');
      await size.selectOption("large");
      // A ring has no size, and what the display has room for is not complained about.
      expect(await dialog.locator('[data-focus$=" size"]').count()).toBe(1);
      expect(await size.getAttribute("aria-describedby")).toBeNull();
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () =>
        expect((await stateOf()).settings.customapiCards[0]?.setup).toMatchObject({
          columns: 1,
          cards: [{ fields: [{}, { size: "large" }] }, { wide: true }],
        }),
      );
      await eventually(async () => expect(await message.textContent()).toBe(t("customapi.savedAndShown")));
      // Nothing is unsaved: Esc closes. A change is not lost by it.
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
      // The form of the new card is there; its button opens the editor again.
      await page.getByRole("button", { name: t("customapi.edit") }).click();
      await dialog.locator('[data-focus="card 0 name"]').fill("Changed");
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
      expect(problems).toEqual([]);
      expect(site.output).not.toMatch(/private-path|integration-test-password/);
    } finally {
      api.close();
      await removeOwnCards();
    }
  });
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
