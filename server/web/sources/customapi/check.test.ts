import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../../../../src/shared/settings";
import { pathOf, valuesSetup } from "../../../../src/sources/customapi/testData";
import type { Api, Result, SaveOutcome } from "../../api";
import { checkCustomapi, saveEditor } from "./check";

const SETUP = valuesSetup([{ label: "Power", path: pathOf("power"), display: { kind: "text" } }]);

describe("the form of the Custom API", () => {
  it("sends its colours only: the cards are saved by the editor", () => {
    const look = {
      customapiTheme: "light",
      customapiUseAppColors: false,
      customapiHue: 11,
      customapiHue2: 12,
    } as const;
    expect(checkCustomapi({ ...DEFAULT_SETTINGS, ...look }, SETUP)).toEqual({
      ok: true,
      patch: look,
      secrets: [],
    });
  });

  it("says that nothing is set up without cards", () => {
    expect(checkCustomapi(DEFAULT_SETTINGS, null)).toEqual({
      ok: false,
      errors: { setup: "customapi.notSetUp" },
    });
  });
});

describe("saveEditor", () => {
  const saved: Result<SaveOutcome> = {
    ok: true,
    value: { shown: "customapi", changed: [], startError: null },
  };
  const failed = { ok: false, problem: { kind: "network" } } as const;
  const calls = (stored: Awaited<ReturnType<Api["call"]>> = { ok: true, value: null }) => ({
    call: vi.fn<Api["call"]>(async () => stored),
    saveSettings: vi.fn<Api["saveSettings"]>(async () => saved),
  });
  const patch = { customapiSetup: SETUP, screenMode: "customapi" };

  it("saves only the cards when no address was typed", async () => {
    const api = calls();
    expect(await saveEditor(api, SETUP, null)).toEqual(saved);
    expect(api.call).not.toHaveBeenCalled();
    expect(api.saveSettings.mock.calls).toEqual([[patch]]);
  });

  it("stores the address first, and then the cards once", async () => {
    const api = calls();
    expect(await saveEditor(api, SETUP, "text")).toEqual(saved);
    expect(api.call.mock.calls).toEqual([["customapi:saveSecret", ["text"], {}]]);
    expect(api.saveSettings.mock.calls).toEqual([[patch]]);
    expect(Number(api.call.mock.invocationCallOrder[0])).toBeLessThan(
      Number(api.saveSettings.mock.invocationCallOrder[0]),
    );
  });

  it("does not save the cards for an address that could not be stored", async () => {
    const api = calls(failed);
    expect(await saveEditor(api, SETUP, "text")).toEqual(failed);
    expect(api.saveSettings).not.toHaveBeenCalled();
  });
});
