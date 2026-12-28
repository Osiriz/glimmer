/** The lists in the editor of the Custom API, in a real browser: which entries, and what is shown of each. */

import { describe, expect, it } from "vitest";
import { t } from "../../src/shared/i18n/translate";
import { withEditor } from "./editorSteps";
import { useServer } from "./testServer";

useServer();

const DEVICES = [
  { name: "Alpha", power: 120, room: "Hall" },
  { name: "Bravo", power: 40, room: "Attic" },
  { name: "Charlie", power: 300, room: "Hall" },
];

describe("the conditions of a list", () => {
  it("keep a typed value when another comparison is picked", () =>
    withEditor({ devices: DEVICES }, async ({ dialog, control, toggle, save }) => {
      const counted = dialog.locator(".capi-counted");
      await toggle("devices");
      await control("addFilter").click();
      await control("filter0 path").selectOption({ label: "power" });
      await control("filter0 op").selectOption("above");
      await control("filter0 value").fill("100");
      expect(await counted.textContent()).toBe(t("customapi.entriesOf", { shown: 2, total: 3 }));
      await control("filter0 op").focus();
      await control("filter0 op").selectOption("below");
      expect(await control("filter0 value").inputValue()).toBe("100");
      expect(await counted.textContent()).toBe(t("customapi.entriesOf", { shown: 1, total: 3 }));
      expect((await save()).cards).toMatchObject([
        {
          fields: [{ display: { filters: [{ path: [{ key: "power" }], op: "below", value: "100" }] } }],
        },
      ]);
    }));
});
