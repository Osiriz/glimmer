/** What the editor of the Custom API does so that nothing is lost, in a real browser. */

import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import { t } from "../../src/shared/i18n/translate";
import { digitGroups } from "../../src/testUtils";
import { eventually } from "../src/testUtils";
import { withEditor } from "./editorSteps";
import type { OpenEditor } from "./editorSteps";
import { stateOf, useServer } from "./testServer";

useServer();

const HOUR_MS = 3_600_000;
/** What the page says when the settings could not be written. */
const WRITE_FAILED = "web.error.writeFailed";

/**
 * Close the editor as a browser can force it: without a question.
 * @param editor the editor
 */
async function forceClose(editor: OpenEditor): Promise<void> {
  await editor.page.evaluate("document.querySelector('.capi-dialog').close()");
  await editor.dialog.waitFor({ state: "detached" });
}

/**
 * Let every change of an own card fail on the server.
 * @param page the page
 * @returns ends it
 */
async function failChanges(page: Page): Promise<() => Promise<void>> {
  const url = "**/api/own-card";
  // With a status that is an error the browser itself would complain as well.
  await page.route(url, (route) => route.fulfill({ json: { ok: false, error: "writeFailed" } }));
  return () => page.unroute(url);
}

describe("a number that cannot be used", () => {
  const LEAVING = {
    "another section": '[data-focus="tab 0"]',
    "a new section": ".capi-tab-new",
    "closing its options": '[data-focus$=" more"]',
    saving: ".capi-footer .btn-primary",
  };

  it.each(Object.entries(LEAVING))("refuses %s and gets the focus", (_name, way) =>
    withEditor({ power: 40 }, async ({ page, dialog, message, control, toggle }) => {
      await toggle("step");
      await dialog.locator(".capi-tab-new").click();
      await toggle("power");
      await control(" more").click();
      const warn = control("customapi.warn");
      await warn.fill("8x");
      await dialog.locator(way).click();
      expect(await message.textContent()).toBe(t("customapi.numberInvalid"));
      expect(await warn.and(page.locator(":focus")).inputValue()).toBe("8x");
      expect(await control("tab 1").getAttribute("aria-pressed")).toBe("true");
      expect(await dialog.locator(".capi-tab:not(.capi-tab-new)").count()).toBe(2);
      expect((await stateOf()).settings.customapiCards).toEqual([]);
    }),
  );
});

describe("unsaved changes", () => {
  it("are there again after the dialog was closed without a decision", () =>
    withEditor({}, async (editor) => {
      const { page, dialog, fields, toggle } = editor;
      await toggle("step");
      await forceClose(editor);
      await page.locator("#own-card-new").click();
      expect(await dialog.getByLabel(t("customapi.name"), { exact: true }).inputValue()).toBe("Test");
      expect(await fields.count()).toBe(1);
    }));

  it("are gone after they were given up", () =>
    withEditor({}, async ({ page, dialog, fields, toggle }) => {
      await toggle("step");
      await page.keyboard.press("Escape");
      await dialog.locator(".capi-danger").click();
      await dialog.waitFor({ state: "detached" });
      await page.locator("#own-card-new").click();
      expect(await dialog.getByLabel(t("customapi.name"), { exact: true }).inputValue()).toBe("");
      expect(await fields.count()).toBe(0);
    }));

  it("do not appear in another source", () =>
    withEditor({}, async (editor) => {
      const { page, dialog, fields, control, toggle, save } = editor;
      await toggle("step");
      await save();
      await control("card 0 name").fill("Unsaved");
      await forceClose(editor);
      await page.locator("#own-card-new").click();
      expect(await control("card 0 name").inputValue()).toBe("");
      expect(await dialog.getByLabel(t("customapi.name"), { exact: true }).inputValue()).toBe("");
      expect(await fields.count()).toBe(0);
    }));
});

it("closes an open info text with Esc first, not the editor", () =>
  withEditor({}, async ({ page, dialog }) => {
    const info = dialog.locator(":popover-open");
    await dialog.locator(".info-btn").first().click();
    expect(await info.count()).toBe(1);
    await page.keyboard.press("Escape");
    expect(await info.count()).toBe(0);
    expect(await dialog.locator(".capi-question").count()).toBe(0);
    await page.keyboard.press("Escape");
    expect(await dialog.locator(".capi-question").count()).toBe(1);
  }));

describe("the offer to undo", () => {
  it("ends with the next message", () =>
    withEditor({ power: 40 }, async ({ dialog, control, toggle, save }) => {
      const undo = dialog.getByRole("button", { name: t("customapi.undo"), exact: true });
      await toggle("step");
      await toggle("power");
      await control(" remove").last().click();
      expect(await undo.isVisible()).toBe(true);
      await save();
      expect(await undo.isVisible()).toBe(false);
    }));

  it("brings a section back without a wrong number that was typed since", () =>
    withEditor({ power: 40 }, async ({ dialog, control, toggle, undo }) => {
      const warn = control("customapi.warn");
      await toggle("power");
      await dialog.locator(".capi-tab-new").click();
      // The same value: its fields are found under the same names.
      await toggle("power");
      await control("tab 0").click();
      await control(" more").click();
      await warn.fill("30");
      await control("card remove").click();
      await warn.fill("9x");
      await undo();
      expect(await warn.inputValue()).toBe("30");
      expect(await warn.getAttribute("aria-invalid")).toBeNull();
      expect(await dialog.locator("[data-unusable]").count()).toBe(0);
    }));
});

it("offers to delete a new source once it is saved, also when the state is read twice meanwhile", () =>
  withEditor({}, async ({ page, dialog, toggle, save }) => {
    const held: (() => void)[] = [];
    let isHolding = true;
    await page.route("**/api/state", async (route) => {
      if (isHolding) await new Promise<void>((resolve) => held.push(resolve));
      await route.continue();
    });
    await toggle("step");
    const stored = page.waitForResponse("**/api/own-card");
    const saved = save();
    await (await stored).finished();
    await eventually(() => expect(held.length).toBeGreaterThan(0));
    // The newest read is answered last.
    const before = held.length;
    await page.evaluate("document.getElementById('refresh-preview-btn').click()");
    await eventually(() => expect(held.length).toBeGreaterThan(before));
    const last = held.pop();
    for (const goOn of held.splice(0)) goOn();
    await page.evaluate("new Promise((resolve) => setTimeout(resolve, 100))");
    isHolding = false;
    last?.();
    for (const goOn of held) goOn();
    await saved;
    expect(await dialog.locator(".capi-danger").isVisible()).toBe(true);
  }));

describe("when the server fails", () => {
  it("a save is said to have failed, loses nothing and works the next time", () =>
    withEditor({}, async ({ page, dialog, message, control, toggle, save }) => {
      const address = dialog.locator(".capi-address input");
      const typed = await address.inputValue();
      await toggle("step");
      await control("card 0 name").fill("Later");
      const goOn = await failChanges(page);
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () => expect(await message.textContent()).toBe(t(WRITE_FAILED)));
      expect(await message.getAttribute("class")).toContain("form-status-error");
      expect(await control("card 0 name").inputValue()).toBe("Later");
      expect(await address.inputValue()).toBe(typed);
      expect((await stateOf()).settings.customapiCards).toEqual([]);
      await goOn();
      expect((await save()).cards).toMatchObject([{ title: "Later", fields: [{ label: "Step" }] }]);
    }));

  it("deleting is said to have failed, loses nothing and works the next time", () =>
    withEditor({}, async ({ page, dialog, message, fields, toggle, save }) => {
      const erase = async (): Promise<void> => {
        await dialog.locator(".capi-danger").click();
        // The question has a button of the same kind.
        await dialog.locator(".capi-question ~ .capi-danger").click();
      };
      await toggle("step");
      await save();
      const goOn = await failChanges(page);
      await erase();
      await eventually(async () => expect(await message.textContent()).toBe(t(WRITE_FAILED)));
      expect(await message.getAttribute("class")).toContain("form-status-error");
      expect(await fields.count()).toBe(1);
      expect((await stateOf()).settings.customapiCards).toHaveLength(1);
      await goOn();
      await erase();
      await dialog.waitFor({ state: "detached" });
      expect((await stateOf()).settings.customapiCards).toEqual([]);
    }));
});

it("loads a sample with Enter in the address, not in the name", () =>
  withEditor({}, async ({ page, dialog }) => {
    const asked: string[] = [];
    page.on("request", (request) => {
      if (request.url().endsWith("/api/customapi:sample")) asked.push(request.postData() ?? "");
    });
    await dialog.getByLabel(t("customapi.name"), { exact: true }).press("Enter");
    const address = dialog.locator(".capi-address input");
    // Tells the two apart: a second request would not be sent while the first one is on its way.
    await address.fill(`${await address.inputValue()}&from=address`);
    await address.press("Enter");
    await eventually(() => expect(asked.length).toBeGreaterThan(0));
    expect(asked).toEqual([expect.stringContaining("from=address")]);
  }));

describe("options that contradict each other", () => {
  it("are opened when saving is refused, and the wrong field has the focus and its hint", () =>
    withEditor({ power: 40 }, async ({ page, dialog, message, control, toggle }) => {
      await toggle("power");
      await control(" look").selectOption("bar");
      await control(" more").click();
      await control("customapi.barEmpty").fill("100");
      await control("customapi.barFull").fill("50");
      await control(" more").click();
      await dialog.locator(".capi-tab-new").click();
      await toggle("step");
      expect(await control("customapi.barEmpty").count()).toBe(0);
      await dialog.locator(".capi-footer .btn-primary").click();
      const text = t("customapi.barRange", { from: 100, to: 50 });
      expect(await message.textContent()).toBe(text);
      expect(await control("tab 0").getAttribute("aria-pressed")).toBe("true");
      const wrong = control("customapi.barEmpty").and(page.locator(":focus"));
      expect(await wrong.getAttribute("aria-invalid")).toBe("true");
      const hint = dialog.locator(`[id="${await wrong.getAttribute("aria-describedby")}"]`);
      expect(await hint.isVisible()).toBe(true);
      expect(await hint.textContent()).toBe(text);
    }));

  it("are also opened when they belong to an attribute of a list", () =>
    withEditor({ devices: [{ name: "Alpha", power: 40 }] }, async ({ page, dialog, control, toggle }) => {
      await toggle("devices");
      const column = dialog.locator(".capi-part .capi-field");
      await column.locator('[data-focus$=" more"]').click();
      await column.locator('[data-focus$="customapi.warn"]').fill("90");
      await column.locator('[data-focus$="customapi.critical"]').fill("80");
      await column.locator('[data-focus$=" more"]').click();
      await control(" more").first().click();
      expect(await column.count()).toBe(0);
      await dialog.locator(".capi-footer .btn-primary").click();
      const wrong = control("customapi.warn").and(page.locator(":focus"));
      expect(await wrong.getAttribute("aria-invalid")).toBe("true");
      expect(await wrong.inputValue()).toBe("90");
    }));
});

it("writes the current values again as time goes by", () =>
  withEditor({ seen: new Date(Date.now() - 3.1 * HOUR_MS).toISOString() }, async (editor) => {
    const { page, dialog, control, toggle, save } = editor;
    const now = dialog.locator(".capi-now");
    await toggle("seen");
    await control(" look").selectOption("relative");
    await save();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    // The clock has to be there before the editor is opened.
    await page.clock.install();
    await page.getByRole("button", { name: t("customapi.edit") }).click();
    await eventually(async () => expect(digitGroups((await now.textContent()) ?? "")).toEqual(["3"]));
    await page.clock.fastForward(HOUR_MS);
    await eventually(async () => expect(digitGroups((await now.textContent()) ?? "")).toEqual(["4"]));
  }));

it("warns about a login without encryption only while there is one", () =>
  withEditor({}, async ({ dialog }) => {
    const warning = dialog.locator(".capi-source > .capi-hint:not(.capi-origin)");
    const login = dialog.locator(".capi-source select").first();
    // Not isVisible(): a line without a text is not visible, but it takes room.
    expect(await warning.getAttribute("hidden")).toBe("");
    await login.selectOption("basic");
    expect(await warning.isVisible()).toBe(true);
    expect(await warning.textContent()).toBe(t("customapi.loginOpen"));
    await dialog.locator(".capi-address input").fill("https://api.example.com/");
    expect(await warning.getAttribute("hidden")).toBe("");
    await dialog.locator(".capi-address input").fill("http://api.example.com/");
    expect(await warning.isVisible()).toBe(true);
    await login.selectOption("none");
    expect(await warning.getAttribute("hidden")).toBe("");
  }));
