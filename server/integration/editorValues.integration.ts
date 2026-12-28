/** The values and sections in the editor of the Custom API, in a real browser: what is typed, moved and taken off. */

import type { Locator } from "playwright-core";
import { describe, expect, it } from "vitest";
import { t } from "../../src/shared/i18n/translate";
import { CUSTOMAPI_MAX_COLORS, CUSTOMAPI_MAX_FIELDS } from "../../src/sources/customapi/constants";
import { PLACEHOLDER } from "../../src/sourcekit/format";
import { eventually } from "../src/testUtils";
import { withEditor } from "./editorSteps";
import type { OpenEditor } from "./editorSteps";
import { saveSettings, stateOf, useServer } from "./testServer";

useServer();

const HOUSE = { traffic: 1_536_000, temp: 21.456, flag: true, boiler: -1 };

/**
 * What stands in fields.
 * @param fields fields with a text
 * @returns their texts, in order
 */
async function textsIn(fields: Locator): Promise<string[]> {
  return Promise.all((await fields.all()).map((field) => field.inputValue()));
}

/**
 * The names of the values.
 * @param editor the editor
 * @returns the names of the values on the open section, in order
 */
function namesOf(editor: OpenEditor): Promise<string[]> {
  return textsIn(editor.fields.locator('[data-focus$=" name"]'));
}

/**
 * The tabs of the sections.
 * @param editor the editor
 * @returns the tabs of the sections, without the one for a new section
 */
function tabsOf(editor: OpenEditor): Locator {
  return editor.dialog.locator(".capi-tab:not(.capi-tab-new)");
}

/**
 * Where the focus is.
 * @param editor the editor
 * @returns the end of the key of the control that has the focus
 */
async function focusOf(editor: OpenEditor): Promise<string | undefined> {
  return (await editor.page.locator(":focus").getAttribute("data-focus"))?.split(" ").at(-1);
}

/**
 * Put a value on the open section and open its options.
 * @param editor the editor
 * @param name its name in the list of the values
 */
async function withOptions(editor: OpenEditor, name: string): Promise<void> {
  await editor.toggle(name);
  await editor.control(" more").click();
}

/**
 * Put two values on two sections; the second one is open.
 * @param editor the editor
 */
async function twoSections(editor: OpenEditor): Promise<void> {
  const { dialog, toggle, control } = editor;
  await toggle("traffic");
  await control("card 0 name").fill("One");
  await dialog.locator(".capi-tab-new").click();
  await toggle("temp");
  await control("card 1 name").fill("Two");
}

/**
 * Type a limit for a plain number and pick another format.
 * @param editor the editor
 * @returns tells whether the hint about it is seen
 */
async function withOldLimit(editor: OpenEditor): Promise<() => Promise<boolean>> {
  await withOptions(editor, "traffic");
  await editor.control("customapi.warn").fill("1000");
  await editor.control("customapi.format").selectOption("bytes");
  return () => editor.fields.getByText(t("customapi.limitsKept")).isVisible();
}

/**
 * Put the text on the section, as dots with its options open.
 * @param editor the editor
 */
async function asDots(editor: OpenEditor): Promise<void> {
  await editor.toggle("step");
  await editor.control(" look").selectOption("colors");
  await editor.control(" more").click();
}

describe("the values of a section", () => {
  it("are saved with the name that was typed, and undo brings it back", () =>
    withEditor(HOUSE, async (editor) => {
      const { fields, message, toggle, undo, save } = editor;
      for (const name of ["traffic", "temp"]) await toggle(name);
      await fields.first().locator('[data-focus$=" name"]').fill("Net");
      await fields.first().locator('[data-focus$=" remove"]').click();
      expect(await message.textContent()).toBe(t("customapi.removed", { name: "Net" }));
      expect(await namesOf(editor)).toEqual(["Temp"]);
      await undo();
      expect(await namesOf(editor)).toEqual(["Net", "Temp"]);
      expect((await save()).cards).toMatchObject([
        { fields: [{ label: "Net", path: [{ key: "traffic" }] }, { label: "Temp" }] },
      ]);
    }));

  it("are taken off in the list of the sample, and undo puts them back in their place", () =>
    withEditor(HOUSE, async (editor) => {
      const { fields, toggle, undo } = editor;
      for (const name of ["traffic", "temp"]) await toggle(name);
      await fields.first().locator('[data-focus$=" name"]').fill("Net");
      await toggle("traffic");
      expect(await namesOf(editor)).toEqual(["Temp"]);
      await undo();
      expect(await namesOf(editor)).toEqual(["Net", "Temp"]);
    }));

  it("move with the arrow keys on the grip, which keeps the focus", () =>
    withEditor(HOUSE, async (editor) => {
      const { page, fields, toggle, save } = editor;
      for (const name of ["traffic", "temp", "flag"]) await toggle(name);
      await fields.nth(2).locator('[data-focus$=" grip"]').press("ArrowUp");
      expect(await namesOf(editor)).toEqual(["Traffic", "Flag", "Temp"]);
      // The second one goes to the row that moved; at the top there is nowhere to go.
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("ArrowUp");
      expect(await namesOf(editor)).toEqual(["Flag", "Traffic", "Temp"]);
      await page.keyboard.press("ArrowDown");
      expect(await namesOf(editor)).toEqual(["Traffic", "Flag", "Temp"]);
      expect((await save()).cards).toMatchObject([
        { fields: [{ label: "Traffic" }, { label: "Flag" }, { label: "Temp" }] },
      ]);
    }));

  it("move with the buttons; at an end the focus goes to the button for the other way", () =>
    withEditor(HOUSE, async (editor) => {
      const { fields, control, toggle } = editor;
      for (const name of ["traffic", "temp", "flag"]) await toggle(name);
      await fields.nth(1).locator('[data-focus$=" more"]').click();
      await control(" down").click();
      expect(await namesOf(editor)).toEqual(["Traffic", "Flag", "Temp"]);
      expect([await control(" down").isDisabled(), await focusOf(editor)]).toEqual([true, "up"]);
      await control(" up").click();
      expect([await namesOf(editor), await focusOf(editor)]).toEqual([["Traffic", "Temp", "Flag"], "up"]);
      await control(" up").click();
      expect(await namesOf(editor)).toEqual(["Temp", "Traffic", "Flag"]);
      expect([await control(" up").isDisabled(), await focusOf(editor)]).toEqual([true, "down"]);
    }));

  it("move by dragging the grip", () =>
    withEditor(HOUSE, async (editor) => {
      const { fields, toggle } = editor;
      for (const name of ["traffic", "temp", "flag"]) await toggle(name);
      const drag = (from: number, to: number) =>
        fields.nth(from).locator('[data-focus$=" grip"]').dragTo(fields.nth(to).locator(".capi-path"));
      await drag(2, 0);
      expect(await namesOf(editor)).toEqual(["Flag", "Traffic", "Temp"]);
      await drag(0, 1);
      expect(await namesOf(editor)).toEqual(["Traffic", "Flag", "Temp"]);
    }));
});

describe("the sections", () => {
  it("are saved with their names and in the order they were moved to", () =>
    withEditor(HOUSE, async (editor) => {
      const { control, save } = editor;
      const tabs = tabsOf(editor);
      await twoSections(editor);
      await control("card left").click();
      expect(await tabs.allTextContents()).toEqual(["Two", "One"]);
      // The moved one stays open; at the left end it stays where it is.
      await control("card left").click();
      expect(await tabs.allTextContents()).toEqual(["Two", "One"]);
      expect([await tabs.first().getAttribute("aria-pressed"), await namesOf(editor)]).toEqual([
        "true",
        ["Temp"],
      ]);
      expect((await save()).cards).toMatchObject([
        { title: "Two", fields: [{ label: "Temp" }] },
        { title: "One", fields: [{ label: "Traffic" }] },
      ]);
      await control("card right").click();
      expect(await tabs.allTextContents()).toEqual(["One", "Two"]);
    }));

  it("can be had back after they were removed", () =>
    withEditor(HOUSE, async (editor) => {
      const { control, message, undo } = editor;
      const tabs = tabsOf(editor);
      await twoSections(editor);
      await control("card remove").click();
      expect(await message.textContent()).toBe(t("customapi.removed", { name: "Two" }));
      expect([await tabs.allTextContents(), await namesOf(editor)]).toEqual([["One"], ["Traffic"]]);
      await undo();
      expect([await tabs.allTextContents(), await namesOf(editor)]).toEqual([["One", "Two"], ["Temp"]]);
      expect(await tabs.nth(1).getAttribute("aria-pressed")).toBe("true");
    }));

  it("take a number that cannot be used along when they move, and lose it when they are removed", () =>
    withEditor(HOUSE, async (editor) => {
      const { dialog, control, toggle, undo } = editor;
      const tabs = tabsOf(editor);
      const warn = control("customapi.warn");
      const shown = async () => [await tabs.allTextContents(), await warn.inputValue()];
      // The same value on both: what is typed for the one must not end up at the other.
      await withOptions(editor, "temp");
      await warn.fill("5");
      await control("card 0 name").fill("One");
      await dialog.locator(".capi-tab-new").click();
      await toggle("temp");
      await control("card 1 name").fill("Two");
      await warn.fill("9x");
      await control("card left").click();
      expect(await shown()).toEqual([["Two", "One"], "9x"]);
      expect(await warn.getAttribute("aria-invalid")).toBe("true");
      await control("card remove").click();
      expect(await shown()).toEqual([["One"], "5"]);
      await warn.fill("8x");
      await undo();
      expect(await shown()).toEqual([["Two", "One"], ""]);
      expect(await dialog.locator("[data-unusable]").count()).toBe(0);
    }));

  it("are left out when they are empty, and the open one stays open", () =>
    withEditor(HOUSE, async (editor) => {
      const { dialog, control, message, toggle } = editor;
      await toggle("traffic");
      for (let count = 0; count < 2; count += 1) await dialog.locator(".capi-tab-new").click();
      await toggle("temp");
      await control("card 2 name").fill("Last");
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () =>
        expect(await message.textContent()).toBe(t("customapi.savedWithoutEmpty")),
      );
      expect((await stateOf()).settings.customapiCards.at(-1)?.setup.cards).toMatchObject([
        { fields: [{ label: "Traffic" }] },
        { title: "Last", fields: [{ label: "Temp" }] },
      ]);
      expect(await tabsOf(editor).count()).toBe(2);
      expect(await tabsOf(editor).nth(1).getAttribute("aria-pressed")).toBe("true");
      expect(await namesOf(editor)).toEqual(["Temp"]);
    }));
});

describe("a number", () => {
  it("is written with its unit, its factor and its decimals", () =>
    withEditor(HOUSE, async (editor) => {
      const { fields, control, save } = editor;
      const now = fields.locator(".capi-now");
      await withOptions(editor, "temp");
      await control(" unit").fill("kW");
      await control("customapi.factor").fill("0,5");
      await control("customapi.decimals").selectOption("2");
      expect(await now.textContent()).toBe("10.73 kW");
      expect((await save()).cards).toMatchObject([
        { fields: [{ display: { format: { type: "plain", unit: "kW", factor: 0.5, decimals: 2 } } }] },
      ]);
    }));

  it("has its unit, its factor and its decimals again when it goes back from another format", () =>
    withEditor(HOUSE, async (editor) => {
      const { fields, control } = editor;
      const now = fields.locator(".capi-now");
      await withOptions(editor, "traffic");
      await control(" unit").fill("req");
      await control("customapi.factor").fill("0.001");
      await control("customapi.decimals").selectOption("0");
      const before = await now.textContent();
      await control("customapi.format").selectOption("megabytes");
      expect([await control(" unit").count(), await now.textContent()]).toEqual([0, "1.5 TB"]);
      await control("customapi.format").selectOption("plain");
      expect([
        await control(" unit").inputValue(),
        await control("customapi.factor").inputValue(),
        await control("customapi.decimals").inputValue(),
        await now.textContent(),
      ]).toEqual(["req", "0.001", "0", before]);
    }));

  it("warns above or below its limits", () =>
    withEditor(HOUSE, async (editor) => {
      const { fields, control, save } = editor;
      const level = () => fields.locator(".capi-now").getAttribute("data-level");
      await withOptions(editor, "temp");
      await control("customapi.warn").fill("20");
      expect(await level()).toBe("warn");
      await control("customapi.critical").fill("21");
      expect(await level()).toBe("critical");
      await control("customapi.critical").fill("10");
      await control("customapi.alertWhen").selectOption("below");
      expect(await level()).toBe("normal");
      expect((await save()).cards).toMatchObject([
        { fields: [{ display: { alert: { when: "below", warn: 20, critical: 10 } } }] },
      ]);
    }));

  it("is unknown when it is the one that stands for it", () =>
    withEditor(HOUSE, async (editor) => {
      const { fields, control, save } = editor;
      const now = fields.locator(".capi-now");
      await withOptions(editor, "boiler");
      expect(await now.textContent()).toBe("-1");
      await control("customapi.unknown").fill("-1");
      expect(await now.textContent()).toBe(PLACEHOLDER);
      expect((await save()).cards).toMatchObject([{ fields: [{ display: { unknown: -1 } }] }]);
    }));

  it("says when it is beyond the ends of its bar", () =>
    withEditor(HOUSE, async (editor) => {
      const { fields, control, save } = editor;
      const hint = fields.locator(".capi-hint").first();
      await withOptions(editor, "temp");
      await control(" look").selectOption("bar");
      expect(await hint.isVisible()).toBe(false);
      await control("customapi.barFull").fill("20");
      expect(await hint.textContent()).toBe(t("customapi.barStaysFull", { limit: 20 }));
      await control("customapi.barFull").fill("30");
      await control("customapi.barEmpty").fill("10");
      expect(await hint.isVisible()).toBe(false);
      expect((await save()).cards).toMatchObject([
        { fields: [{ display: { show: "bar", min: 10, max: 30 } }] },
      ]);
    }));
});

describe("the hint about limits that were typed for another unit", () => {
  it("ends when a limit is typed anew", () =>
    withEditor(HOUSE, async (editor) => {
      const isSeen = await withOldLimit(editor);
      expect(await isSeen()).toBe(true);
      await editor.control("customapi.warn").fill("2000");
      expect(await isSeen()).toBe(false);
    }));

  it("ends with the format they were typed for", () =>
    withEditor(HOUSE, async (editor) => {
      const isSeen = await withOldLimit(editor);
      await editor.control("customapi.format").selectOption("s");
      expect(await isSeen()).toBe(true);
      await editor.control("customapi.format").selectOption("plain");
      expect(await isSeen()).toBe(false);
    }));

  it("ends when they are saved as they are", () =>
    withEditor(HOUSE, async (editor) => {
      const isSeen = await withOldLimit(editor);
      expect(await isSeen()).toBe(true);
      expect((await editor.save()).cards).toMatchObject([
        { fields: [{ display: { format: { type: "bytes" }, alert: { warn: 1000 } } }] },
      ]);
      expect(await isSeen()).toBe(false);
    }));
});

describe("a text as coloured dots", () => {
  it("keeps the picked colours while texts are typed", () =>
    withEditor(HOUSE, async (editor) => {
      const { fields, control, save } = editor;
      const dot = fields.locator(".capi-now .capi-dot");
      await asDots(editor);
      await control("color0 customapi.color").selectOption("purple");
      expect(await dot.getAttribute("data-tone")).toBe("purple");
      await control("color0 customapi.colorText").fill("Rinse");
      await control("other customapi.color").selectOption("blue");
      expect(await dot.getAttribute("data-tone")).toBe("blue");
      await control("addColor").click();
      await control("color1 customapi.colorText").fill("Spin");
      await control("color1 customapi.color").selectOption("green");
      expect((await save()).cards).toMatchObject([
        {
          fields: [
            {
              display: {
                kind: "colors",
                other: "blue",
                colors: [
                  { text: "Rinse", color: "purple" },
                  { text: "Spin", color: "green" },
                ],
              },
            },
          ],
        },
      ]);
    }));

  it("has a size only with its text", () =>
    withEditor(HOUSE, async (editor) => {
      const { fields, control, save } = editor;
      const now = fields.locator(".capi-now");
      await asDots(editor);
      expect([await now.textContent(), await control(" size").count()]).toEqual(["", 0]);
      await control("customapi.colorShow").selectOption("text");
      expect(await now.textContent()).toBe("Phase Rinse, 12 min");
      await control(" size").selectOption("small");
      expect((await save()).cards).toMatchObject([
        { fields: [{ size: "small", display: { withText: true } }] },
      ]);
      await control("customapi.colorShow").selectOption("dot");
      expect([await now.textContent(), await control(" size").count()]).toEqual(["", 0]);
    }));

  it("has at most so many texts, until one is removed", () =>
    withEditor(HOUSE, async (editor) => {
      const { control } = editor;
      const add = control("addColor");
      const texts = control("customapi.colorText");
      await asDots(editor);
      for (let count = 1; count < CUSTOMAPI_MAX_COLORS; count += 1) {
        expect(await add.isDisabled()).toBe(false);
        await add.click();
        await texts.last().fill(`Text ${count}`);
      }
      expect([await texts.count(), await add.isDisabled()]).toEqual([CUSTOMAPI_MAX_COLORS, true]);
      await control("color1 remove").click();
      const left = await textsIn(texts);
      expect([left.length, left[1], await add.isDisabled()]).toEqual([
        CUSTOMAPI_MAX_COLORS - 1,
        "Text 2",
        false,
      ]);
    }));
});

describe("the history of a state", () => {
  it.each([
    { name: "flag", look: "bad", kind: "boolean" },
    { name: "step", look: "status", kind: "status" },
  ])("is turned on and off again for a $kind", ({ name, look, kind }) =>
    withEditor(HOUSE, async (editor) => {
      const { control, toggle, save } = editor;
      const history = control("customapi.history");
      await toggle(name);
      await control(" look").selectOption(look);
      await control(" more").click();
      await history.selectOption("on");
      expect(await history.inputValue()).toBe("on");
      expect((await save()).cards).toMatchObject([{ fields: [{ display: { kind, history: true } }] }]);
      await history.selectOption("off");
      expect(await history.inputValue()).toBe("off");
      expect(JSON.stringify((await save()).cards)).not.toContain("history");
    }),
  );
});

describe("the list of the sample", () => {
  const NAMES = Array.from({ length: CUSTOMAPI_MAX_FIELDS + 1 }, (_value, index) => `v${index}`);

  it("folds and unfolds what is inside of a value", () =>
    withEditor(HOUSE, async ({ dialog }) => {
      const names = dialog.locator(".capi-row .capi-name");
      const all = await names.allTextContents();
      const fold = dialog.getByRole("button", {
        name: t("customapi.expand", { name: "battery" }),
        exact: true,
      });
      expect([all.includes("level"), await fold.getAttribute("aria-expanded")]).toEqual([true, "true"]);
      await fold.click();
      expect(await names.allTextContents()).toEqual(all.filter((name) => name !== "level"));
      expect(await fold.getAttribute("aria-expanded")).toBe("false");
      await fold.click();
      expect(await names.allTextContents()).toEqual(all);
    }));

  it("shows what is searched for, by its name or its value, or that there is nothing", () =>
    withEditor(HOUSE, async ({ dialog }) => {
      const names = dialog.locator(".capi-row .capi-name");
      const all = await names.count();
      const search = dialog.getByLabel(t("customapi.search"), { exact: true });
      await search.fill("LEVEL");
      expect(await names.allTextContents()).toEqual(["battery", "level"]);
      await search.fill("rinse");
      expect(await names.allTextContents()).toEqual(["step"]);
      await search.fill("nothing like it");
      expect(await names.count()).toBe(0);
      expect(await dialog.locator(".capi-tree").textContent()).toBe(t("customapi.nothingFound"));
      await search.fill("");
      expect(await names.count()).toBe(all);
    }));

  it("marks the values of the open section", () =>
    withEditor(HOUSE, async (editor) => {
      const { dialog, control, toggle } = editor;
      const used = dialog.locator(".capi-row.is-used .capi-name");
      const takeOff = dialog.getByRole("button", {
        name: t("customapi.takeOff", { name: "temp" }),
        exact: true,
      });
      await twoSections(editor);
      expect([await used.allTextContents(), await takeOff.count()]).toEqual([["temp"], 1]);
      await control("tab 0").click();
      expect([await used.allTextContents(), await takeOff.count()]).toEqual([["traffic"], 0]);
      await toggle("traffic");
      expect(await used.count()).toBe(0);
    }));

  it("says that a section is full, which stays as it is", () =>
    withEditor(Object.fromEntries(NAMES.map((name, index) => [name, index])), async (editor) => {
      const { dialog, fields, message, toggle } = editor;
      for (const name of NAMES) await toggle(name);
      expect(await message.textContent()).toBe(t("customapi.full", { max: CUSTOMAPI_MAX_FIELDS }));
      expect(await fields.count()).toBe(CUSTOMAPI_MAX_FIELDS);
      // There is room on another one.
      await dialog.locator(".capi-tab-new").click();
      await toggle(NAMES.at(-1)!);
      expect(await fields.count()).toBe(1);
    }));
});

describe("without enough room on the display", () => {
  const LONG = {
    devices: Array.from({ length: 40 }, (_value, index) => ({ name: `Device ${index}`, load: index })),
  };

  it("the tab and the line below the picture say how much is left out", () =>
    withEditor({ ...HOUSE, ...LONG }, async (editor) => {
      const { dialog, control, toggle } = editor;
      const fits = dialog.locator(".capi-fits").first();
      const tab = tabsOf(editor).first();
      await toggle("devices");
      await control("card 0 name").fill("Devices");
      const [, left] = /^Devices \+(\d+)$/.exec((await tab.textContent()) ?? "") ?? [];
      const count = Number(left);
      expect(count).toBeGreaterThan(0);
      expect(await tab.getAttribute("title")).toBe(t("customapi.tabHidden", { count }));
      expect(await fits.textContent()).toBe(t("customapi.fitsNot", { count }));
      await toggle("devices");
      await toggle("temp");
      expect(await tab.textContent()).toBe("Devices");
      expect(await fits.textContent()).toBe(t("customapi.fits"));
    }));

  it("the size of a value says that it is refused, until there is room for it", () =>
    withEditor({ ...HOUSE, log: "A long message ".repeat(12) }, async (editor) => {
      const { fields, control, toggle, save } = editor;
      const size = control(" size").last();
      const refused = fields.getByText(t("customapi.wishRefused", { wish: t("customapi.sizeLarge") }));
      await toggle("temp");
      await toggle("log");
      await control(" more").last().click();
      await size.selectOption("large");
      expect(await refused.isVisible()).toBe(true);
      expect(await size.getAttribute("aria-describedby")).toBe(await refused.getAttribute("id"));
      await control("customapi.pattern").fill("^A (\\w+)");
      expect([await refused.count(), await size.getAttribute("aria-describedby")]).toEqual([0, null]);
      // The wish is still there.
      expect((await save()).cards).toMatchObject([{ fields: [{ label: "Temp" }, { size: "large" }] }]);
    }));

  it("the width of a section says that it is refused, until there is room for it", async () => {
    await saveSettings({ orientation: "landscape" });
    const many = Object.fromEntries(Array.from({ length: 6 }, (_value, index) => [`v${index}`, index]));
    await withEditor(many, async (editor) => {
      const { dialog, control, toggle, save } = editor;
      const width = control("card 0 width");
      const refused = dialog.getByText(t("customapi.wishRefused", { wish: t("customapi.widthFull") }));
      for (let section = 0; section < 4; section += 1) {
        if (section > 0) await dialog.locator(".capi-tab-new").click();
        for (const name of Object.keys(many)) await toggle(name);
      }
      await control("tab 0").click();
      await width.selectOption("wide");
      expect(await refused.isVisible()).toBe(true);
      expect(await width.getAttribute("aria-describedby")).toBe(await refused.getAttribute("id"));
      for (let section = 3; section > 1; section -= 1) {
        await control(`tab ${section}`).click();
        await control("card remove").click();
      }
      await control("tab 0").click();
      for (const name of Object.keys(many).slice(1)) await toggle(name);
      expect([await refused.count(), await width.getAttribute("aria-describedby")]).toEqual([0, null]);
      expect((await save()).cards).toMatchObject([{ wide: true }, {}]);
    });
  });
});
