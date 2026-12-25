import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../../../src/shared/settings";
import { pathOf, valuesSetup } from "../../../../src/sources/customapi/testData";
import { checkCustomapi, editorSave } from "./check";

const SETUP = valuesSetup([{ label: "Power", path: pathOf("power"), display: { kind: "text" } }]);

describe("the form of the Custom API", () => {
  it("sends its colours only: the cards are saved by the editor", () => {
    const look = {
      customapiTheme: "light",
      customapiUseAppColors: false,
      customapiHue: 11,
      customapiHue2: 12,
    } as const;
    expect(checkCustomapi({ ...DEFAULT_SETTINGS, ...look, customapiSetup: SETUP }, true)).toEqual({
      ok: true,
      patch: look,
      secrets: [],
    });
  });

  it("says that nothing is set up without an address or without cards", () => {
    const missing = { ok: false, errors: { setup: "customapi.notSetUp" } };
    expect(checkCustomapi({ ...DEFAULT_SETTINGS, customapiSetup: SETUP }, false)).toEqual(missing);
    expect(checkCustomapi(DEFAULT_SETTINGS, true)).toEqual(missing);
  });
});

describe("the editor", () => {
  it("saves the cards, and the address only when a new one was typed", () => {
    expect(editorSave(SETUP, null)).toEqual({ ok: true, patch: { customapiSetup: SETUP }, secrets: [] });
    expect(editorSave(SETUP, "text").secrets).toEqual([{ channel: "customapi:saveSecret", args: ["text"] }]);
  });
});
