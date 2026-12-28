/** What the tests of the editor of the Custom API have in common: an editor with a loaded sample, and how to use it. */

import type { Locator, Page } from "playwright-core";
import { expect } from "vitest";
import { t } from "../../src/shared/i18n/translate";
import type { CustomapiSetup } from "../../src/sources/customapi/model";
import { eventually } from "../src/testUtils";
import { fakeApi, openPage, PASSWORD, removeOwnCards, site, stateOf } from "./testServer";

/** An open editor. */
export interface OpenEditor {
  readonly page: Page;
  /** What went wrong in the page: it has to stay empty. */
  readonly problems: readonly string[];
  readonly dialog: Locator;
  /** The line at the bottom that says what happened last. */
  readonly message: Locator;
  /** The values and lists of the open section. */
  readonly fields: Locator;
  /**
   * @param suffix the end of the key of a control (`data-focus`), such as "filter0 value"
   * @returns the controls with it
   */
  readonly control: (suffix: string) => Locator;
  /**
   * Put a value of the sample on the open section, or take it off.
   * @param name its name in the list of the values
   */
  readonly toggle: (name: string) => Promise<void>;
  /**
   * Save and wait until it is done.
   * @returns the saved setup
   */
  readonly save: () => Promise<CustomapiSetup>;
  /** Press "Undo". */
  readonly undo: () => Promise<void>;
}

/**
 * Open the editor for a new source with the name "Test", load a sample, use it, and delete what was saved.
 * @param answer what the API answers besides the usual (see {@link fakeApi})
 * @param use what is done with the editor
 */
export async function withEditor(answer: object, use: (editor: OpenEditor) => Promise<void>): Promise<void> {
  const api = await fakeApi(answer);
  try {
    const { page, problems } = await openPage();
    const dialog = page.locator(".capi-dialog");
    const message = dialog.locator(".capi-footer .form-status");
    await page.locator("#own-card-new").click();
    await dialog.getByLabel(t("customapi.name"), { exact: true }).fill("Test");
    await dialog.locator(".capi-address input").fill(`${api.url}?key=${PASSWORD}`);
    await dialog.locator(".capi-source button[type=submit]").click();
    await dialog.locator(".capi-row").first().waitFor();
    await use({
      page,
      problems,
      dialog,
      message,
      fields: dialog.locator(".capi-card > .capi-fields > .capi-field"),
      control: (suffix) => dialog.locator(`[data-focus$="${suffix}"]`),
      toggle: (name) =>
        dialog
          .locator(".capi-row", { has: page.locator(".capi-name").getByText(name, { exact: true }) })
          .locator('[data-focus^="add"]')
          .first()
          .click(),
      save: async () => {
        await dialog.locator(".capi-footer .btn-primary").click();
        await eventually(async () => expect(await message.textContent()).toBe(t("customapi.savedAndShown")));
        return (await stateOf()).settings.customapiCards.at(-1)!.setup;
      },
      undo: () => dialog.getByRole("button", { name: t("customapi.undo"), exact: true }).click(),
    });
    expect(problems).toEqual([]);
    // Neither the address nor the key is ever in the log.
    expect(site.output).not.toMatch(/private-path|integration-test-password/);
  } finally {
    api.close();
    await removeOwnCards();
  }
}
