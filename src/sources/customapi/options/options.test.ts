import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls, bridge, order } = vi.hoisted(() => {
  /** Minimal stand-in for a DOM control that can fire events. */
  class FakeControl extends EventTarget {
    textContent = "";
  }
  return {
    order: [] as string[],
    controls: {
      customapiForm: new FakeControl(),
      customapiEditBtn: new FakeControl(),
      customapiLoadBtn: new FakeControl(),
      customapiStatus: new FakeControl(),
    },
    bridge: { status: vi.fn(), saveSecret: vi.fn(), clearSecret: vi.fn(), sample: vi.fn(), start: vi.fn() },
  };
});

vi.mock("./elements", () => controls);
vi.mock("./bridge", () => ({ customapi: bridge }));
vi.mock("./form", () => ({
  customapiColors: { shown: () => ({ hue: 1, hue2: 2, theme: "dark" }) },
  showCustomapiSummary: vi.fn(),
}));
vi.mock("./picture", () => ({ mountDisplayPicture: vi.fn() }));
vi.mock("../editor/dialog", () => ({ openCustomapiEditor: vi.fn() }));
vi.mock("../../../renderer/contentHold", () => ({ holdContent: vi.fn(), releaseContent: vi.fn() }));
vi.mock("../../../renderer/elements", () => ({
  connectedBadge: { hidden: false },
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../renderer/sceneCore", () => ({ frameSize: vi.fn(() => ({ w: 480, h: 320 })) }));
vi.mock("../../../renderer/settings", () => ({ saveSettings: vi.fn(() => void order.push("settings")) }));
vi.mock("../../../renderer/trayModes", () => ({ setSecretStored: vi.fn() }));
vi.mock("../../../sourcekit/options/cardColorsWiring", () => ({ wireCardColors: vi.fn() }));
vi.mock("../../../sourcekit/options/templateCard", async (original) => ({
  removeStoredSecret: (await original<typeof TemplateCard>()).removeStoredSecret,
  startTemplateCard: vi.fn(() => {
    order.push("start");
    return Promise.resolve(null);
  }),
  wireCardSignals: vi.fn(),
}));
// What the real removeStoredSecret pulls in.
vi.mock("../../../renderer/scene", () => ({}));
vi.mock("../../../renderer/website", () => ({}));

import { holdContent, releaseContent } from "../../../renderer/contentHold";
import { logger } from "../../../renderer/elements";
import { saveSettings } from "../../../renderer/settings";
import { setSecretStored } from "../../../renderer/trayModes";
import type * as TemplateCard from "../../../sourcekit/options/templateCard";
import { startTemplateCard, wireCardSignals } from "../../../sourcekit/options/templateCard";
import { openCustomapiEditor } from "../editor/dialog";
import { pathOf, valuesSetup } from "../testData";
import {
  autoLoadCustomapi,
  loadCustomapiSample,
  refreshCustomapiStatus,
  removeCustomapi,
  saveCustomapi,
  wireCustomapiControls,
} from "./options";
import { mountDisplayPicture } from "./picture";
import { customapiState } from "./state";

const SETUP = valuesSetup([{ label: "Power", path: pathOf("power"), display: { kind: "text" } }]);
const STORED = { hasKey: true, encryptionAvailable: true };
const NOTHING = { hasKey: false, encryptionAvailable: true };

/** Let pending promises finish. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * The last card start.
 * @returns what startTemplateCard was given
 */
function lastSpec() {
  const spec = vi.mocked(startTemplateCard).mock.calls.at(-1)?.[0];
  if (spec === undefined) throw new Error("no start");
  return spec;
}

/**
 * Submit the form.
 * @returns the submit event
 */
async function submit(): Promise<Event> {
  const event = new Event("submit", { cancelable: true });
  controls.customapiForm.dispatchEvent(event);
  await settle();
  return event;
}

wireCustomapiControls();
const signals = [...vi.mocked(wireCardSignals).mock.calls];

beforeEach(() => {
  vi.clearAllMocks();
  order.length = 0;
  controls.customapiStatus.textContent = "";
  Object.assign(customapiState, { setup: null, hasConnection: false });
  bridge.status.mockResolvedValue(STORED);
  bridge.saveSecret.mockImplementation(() => {
    order.push("secret");
    return Promise.resolve();
  });
  bridge.clearSecret.mockResolvedValue(undefined);
});

describe("refreshCustomapiStatus", () => {
  it("remembers whether an address is stored", async () => {
    expect(await refreshCustomapiStatus()).toEqual(STORED);
    expect(customapiState.hasConnection).toBe(true);
    expect(setSecretStored).toHaveBeenCalledWith("customapi", true);
  });

  it("returns null and warns when the status cannot be read", async () => {
    bridge.status.mockRejectedValueOnce(new Error("no ipc"));
    expect(await refreshCustomapiStatus()).toBeNull();
    bridge.status.mockResolvedValueOnce({ nonsense: 1 });
    expect(await refreshCustomapiStatus()).toBeNull();
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });
});

describe("starting the card", () => {
  it("happens by itself only with an address and cards", async () => {
    await autoLoadCustomapi();
    customapiState.setup = SETUP;
    bridge.status.mockResolvedValueOnce(NOTHING);
    await autoLoadCustomapi();
    expect(startTemplateCard).not.toHaveBeenCalled();
    await autoLoadCustomapi();
    expect(lastSpec()).toMatchObject({ mode: "customapi", bridge, loadButton: controls.customapiLoadBtn });
    await lastSpec().start();
    expect(bridge.start).toHaveBeenCalledWith(SETUP, 1, 2, "dark");
    expect(signals).toEqual([["customapi", bridge]]);
  });
});

describe("the form", () => {
  it("starts the card on submit, and opens the editor when nothing is set up", async () => {
    expect((await submit()).defaultPrevented).toBe(true);
    customapiState.hasConnection = true;
    await submit();
    expect(openCustomapiEditor).toHaveBeenCalledTimes(2);
    expect(startTemplateCard).not.toHaveBeenCalled();
    customapiState.setup = SETUP;
    await submit();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
    expect(openCustomapiEditor).toHaveBeenCalledTimes(2);
  });

  it("hands the editor what is saved now, and the size and picture of the display", () => {
    controls.customapiEditBtn.dispatchEvent(new Event("click"));
    const host = vi.mocked(openCustomapiEditor).mock.calls[0]?.[0];
    expect(host).toMatchObject({
      allowLoopback: true,
      loadSample: loadCustomapiSample,
      save: saveCustomapi,
      remove: removeCustomapi,
      mountPicture: mountDisplayPicture,
      onOpen: holdContent,
      onClose: releaseContent,
    });
    expect(host?.displaySize()).toEqual({ width: 480, height: 320 });
    Object.assign(customapiState, { setup: SETUP, hasConnection: true });
    expect([host?.saved(), host?.hasConnection()]).toEqual([SETUP, true]);
  });
});

describe("a sample", () => {
  it("comes from the typed address or the stored one", async () => {
    const answer = { ok: true, host: "api.example", format: "json", data: { a: 1 }, cut: false };
    bridge.sample.mockResolvedValue(answer);
    expect(await loadCustomapiSample("text")).toEqual(answer);
    expect(await loadCustomapiSample(null)).toEqual(answer);
    expect(bridge.sample.mock.calls).toEqual([["text"], [null]]);
  });

  it("says why it could not be loaded", async () => {
    bridge.sample.mockRejectedValue(new Error("no ipc"));
    expect(await loadCustomapiSample(null)).toContain("no ipc");
  });
});

describe("saving", () => {
  it("stores a typed address first, then the cards, then starts", async () => {
    expect(await saveCustomapi(SETUP, "text")).toEqual({ saved: true, problem: null });
    expect(bridge.saveSecret).toHaveBeenCalledWith("text");
    expect(order).toEqual(["secret", "settings", "start"]);
    expect(customapiState).toEqual({ setup: SETUP, hasConnection: true });
  });

  it("keeps the stored address when none was typed", async () => {
    await saveCustomapi(SETUP, null);
    expect(bridge.saveSecret).not.toHaveBeenCalled();
  });

  it("changes nothing when the address cannot be stored", async () => {
    bridge.saveSecret.mockRejectedValue(new Error("no encryption"));
    expect(await saveCustomapi(SETUP, "text")).toEqual({
      saved: false,
      problem: expect.stringContaining("no encryption"),
    });
    expect(customapiState.setup).toBeNull();
    expect(order).toEqual([]);
  });

  it("is done also when the card does not start, and says why", async () => {
    vi.mocked(startTemplateCard).mockImplementationOnce((spec) => {
      spec.setStatus("no view");
      return Promise.resolve("no view");
    });
    expect(await saveCustomapi(SETUP, null)).toEqual({ saved: true, problem: "no view" });
    expect(customapiState.setup).toBe(SETUP);
  });
});

describe("deleting", () => {
  beforeEach(() => {
    customapiState.setup = SETUP;
  });

  it("removes the address and the cards", async () => {
    bridge.status.mockResolvedValue(NOTHING);
    expect(await removeCustomapi()).toBeNull();
    expect(bridge.clearSecret).toHaveBeenCalledTimes(1);
    expect(customapiState).toEqual({ setup: null, hasConnection: false });
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("keeps the cards when the address could not be deleted", async () => {
    bridge.clearSecret.mockRejectedValue(new Error("disk"));
    expect(await removeCustomapi()).toContain("disk");
    expect(customapiState.setup).toBe(SETUP);
    expect(saveSettings).not.toHaveBeenCalled();
  });
});
