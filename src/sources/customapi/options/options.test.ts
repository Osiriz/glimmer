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
      ownCardNewBtn: new FakeControl(),
    },
    bridge: {
      status: vi.fn(),
      saveSecret: vi.fn(),
      clearSecret: vi.fn(),
      sample: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    },
  };
});

vi.mock("./elements", () => controls);
vi.mock("./bridge", () => ({ customapi: bridge }));
vi.mock("./form", async () => {
  const { customapiState: state } = await import("./state");
  return {
    customapiColors: { shown: () => ({ hue: 1, hue2: 2, theme: "dark" }) },
    listOwnCards: vi.fn(),
    readCustomapiSettings: () => ({ customapiCards: [...state.cards] }),
  };
});
vi.mock("./picture", () => ({ mountDisplayPicture: vi.fn() }));
vi.mock("../editor/dialog", () => ({ openCustomapiEditor: vi.fn() }));
vi.mock("../../../renderer/contentHold", () => ({ holdContent: vi.fn(), releaseContent: vi.fn() }));
vi.mock("../../../renderer/controls/switcherSettings", () => ({ showSwitcherSettings: vi.fn() }));
vi.mock("../../../renderer/elements", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../renderer/sceneCore", () => ({ frameSize: vi.fn(() => ({ w: 480, h: 320 })) }));
vi.mock("../../../renderer/settings", () => ({
  applyScreenModeUi: vi.fn(),
  saveSettings: vi.fn(() => void order.push("settings")),
}));
vi.mock("../../../renderer/trayModes", () => ({ syncTrayModes: vi.fn() }));
vi.mock("../../../sourcekit/options/cardColorsWiring", () => ({ wireCardColors: vi.fn() }));
vi.mock("../../../sourcekit/options/templateCard", () => ({
  setCardConnected: vi.fn(),
  startTemplateCard: vi.fn(() => {
    order.push("start");
    return Promise.resolve(null);
  }),
  wireCardSignals: vi.fn(),
}));

import { holdContent, releaseContent } from "../../../renderer/contentHold";
import { showSwitcherSettings } from "../../../renderer/controls/switcherSettings";
import { logger } from "../../../renderer/elements";
import { applyScreenModeUi, saveSettings } from "../../../renderer/settings";
import { switcherState } from "../../../renderer/switcherState";
import { state } from "../../../renderer/state";
import { syncTrayModes } from "../../../renderer/trayModes";
import type { ScreenModeSetting } from "../../../shared/settings";
import {
  setCardConnected,
  startTemplateCard,
  wireCardSignals,
} from "../../../sourcekit/options/templateCard";
import { openCustomapiEditor } from "../editor/dialog";
import { NEW_CARD_LOOK } from "../ownCards";
import { ownCard } from "../testData";
import { listOwnCards } from "./form";
import { autoLoadCustomapi, onOwnCardShown, refreshCustomapiStatus, wireCustomapiControls } from "./options";
import { mountDisplayPicture } from "./picture";
import { customapiState } from "./state";

const SOLAR = ownCard("main", "Solar", { hue: 9 });
const HEATING = ownCard("00000001", "Heating");
const statusOf = (...stored: string[]) => ({ hasKey: stored.length > 0, encryptionAvailable: true, stored });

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
 * Open the editor.
 * @param button the button that is pressed
 * @returns what the editor was given
 */
function opened(button: EventTarget) {
  button.dispatchEvent(new Event("click"));
  const host = vi.mocked(openCustomapiEditor).mock.calls.at(-1)?.[0];
  if (host === undefined) throw new Error("no editor");
  return host;
}
const edit = () => opened(controls.customapiEditBtn);
const create = () => opened(controls.ownCardNewBtn);

/** Like the dropdown: the mode is chosen, then its content is loaded. */
const showMode = vi.fn(async (mode: ScreenModeSetting) => {
  state.screenMode = mode;
  await autoLoadCustomapi();
});

wireCustomapiControls();
onOwnCardShown(showMode);
const signals = [...vi.mocked(wireCardSignals).mock.calls];

beforeEach(async () => {
  Object.assign(customapiState, { cards: [], stored: [], inForm: null });
  state.screenMode = "clock";
  switcherState.order = [];
  bridge.status.mockResolvedValue(statusOf("main", "00000001"));
  vi.clearAllMocks();
  order.length = 0;
  controls.customapiStatus.textContent = "";
  bridge.saveSecret.mockImplementation(() => {
    order.push("secret");
    return Promise.resolve();
  });
  bridge.clearSecret.mockResolvedValue(undefined);
  await settle();
});

describe("refreshCustomapiStatus", () => {
  it("remembers the cards with a stored address and tells the tray menu", async () => {
    await refreshCustomapiStatus();
    expect(customapiState.stored).toEqual(["main", "00000001"]);
    expect(syncTrayModes).toHaveBeenCalledTimes(1);
  });

  it("warns and keeps what is known when the status cannot be read", async () => {
    customapiState.stored = ["main"];
    bridge.status.mockRejectedValueOnce(new Error("no ipc"));
    await refreshCustomapiStatus();
    bridge.status.mockResolvedValueOnce({ nonsense: 1 });
    await refreshCustomapiStatus();
    expect(logger.warn).toHaveBeenCalledTimes(2);
    expect(customapiState.stored).toEqual(["main"]);
  });
});

describe("starting the chosen card", () => {
  beforeEach(() => {
    customapiState.cards = [SOLAR, HEATING];
  });

  it("needs a card and its address", async () => {
    await autoLoadCustomapi();
    expect(bridge.status).not.toHaveBeenCalled();
    state.screenMode = "customapi:main";
    bridge.status.mockResolvedValueOnce(statusOf("00000001"));
    await autoLoadCustomapi();
    expect(startTemplateCard).not.toHaveBeenCalled();
    expect(controls.customapiStatus.textContent).not.toBe("");
    await autoLoadCustomapi();
    expect(lastSpec()).toMatchObject({
      mode: "customapi:main",
      bridge,
      loadButton: controls.customapiLoadBtn,
    });
    await lastSpec().start();
    expect(bridge.start).toHaveBeenCalledWith("main", SOLAR.setup, 1, 2, "dark");
    lastSpec().setStatus("");
    expect(controls.customapiStatus.textContent).toBe("");
    expect(signals).toEqual([["customapi", bridge]]);
  });

  it("closes the page of another own card first, not its own", async () => {
    await showMode("customapi:main");
    vi.clearAllMocks();
    await showMode("customapi:main");
    expect(bridge.stop).not.toHaveBeenCalled();
    await showMode("customapi:00000001");
    expect(bridge.stop).toHaveBeenCalledTimes(1);
    expect(setCardConnected).toHaveBeenCalledWith(false);
  });

  it("is given up when another source was chosen meanwhile", async () => {
    for (const other of ["customapi:00000001", "clock"] as const) {
      state.screenMode = "customapi:main";
      const loading = autoLoadCustomapi();
      state.screenMode = other;
      await loading;
    }
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("happens on submit", async () => {
    state.screenMode = "customapi:main";
    const event = new Event("submit", { cancelable: true });
    controls.customapiForm.dispatchEvent(event);
    await settle();
    expect(event.defaultPrevented).toBe(true);
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });
});

describe("the editor", () => {
  it("opens for the chosen card with the names of the others, and the size and picture of the display", () => {
    Object.assign(customapiState, { cards: [SOLAR, HEATING], stored: ["main"] });
    state.screenMode = "customapi:main";
    const host = edit();
    expect(host).toMatchObject({
      allowLoopback: true,
      mountPicture: mountDisplayPicture,
      onOpen: holdContent,
      onClose: releaseContent,
    });
    expect(host.draftKey()).toBe("main");
    expect(host.displaySize()).toEqual({ width: 480, height: 320 });
    expect([host.saved(), host.hasConnection(), host.otherNames()]).toEqual([SOLAR.setup, true, ["Heating"]]);
  });

  it("starts empty for a new card, whatever is chosen", () => {
    Object.assign(customapiState, { cards: [SOLAR], stored: ["main"] });
    state.screenMode = "customapi:main";
    const host = create();
    expect([host.draftKey(), host.saved(), host.hasConnection(), host.otherNames()]).toEqual([
      "new",
      null,
      false,
      ["Solar"],
    ]);
  });

  it("gets a sample from the typed address or the stored one of its card", async () => {
    const answer = { ok: true, host: "api.example", format: "json", data: { a: 1 }, cut: false };
    bridge.sample.mockResolvedValue(answer);
    customapiState.cards = [SOLAR];
    state.screenMode = "customapi:main";
    const host = edit();
    expect(await host.loadSample("text")).toEqual(answer);
    expect(await host.loadSample(null)).toEqual(answer);
    expect(bridge.sample.mock.calls).toEqual([
      ["main", "text"],
      ["main", null],
    ]);
    bridge.sample.mockRejectedValue(new Error("no ipc"));
    expect(await host.loadSample(null)).toContain("no ipc");
  });
});

describe("saving", () => {
  it("adds a new card with its address, lists it and shows it", async () => {
    customapiState.cards = [SOLAR];
    const host = create();
    bridge.status.mockImplementation(() =>
      Promise.resolve(statusOf(...bridge.saveSecret.mock.calls.map(([id]) => String(id)))),
    );
    expect(await host.save(HEATING.setup, "text")).toEqual({ saved: true, problem: null });
    const [first, added] = customapiState.cards;
    expect(first).toBe(SOLAR);
    expect(added).toMatchObject({ setup: HEATING.setup, ...NEW_CARD_LOOK });
    expect(bridge.saveSecret).toHaveBeenCalledWith(added?.id, "text");
    expect(showMode).toHaveBeenCalledWith(`customapi:${added?.id}`);
    expect(order).toEqual(["secret", "start"]);
    expect(listOwnCards).toHaveBeenCalledTimes(1);
    expect(showSwitcherSettings).toHaveBeenCalledTimes(1);
    // The same dialog saves the same card again.
    await host.save(SOLAR.setup, null);
    expect(customapiState.cards).toHaveLength(2);
  });

  it("changes the chosen card in its place and keeps its colours and stored address", async () => {
    customapiState.cards = [SOLAR, HEATING];
    state.screenMode = "customapi:main";
    expect(await edit().save(HEATING.setup, null)).toEqual({ saved: true, problem: null });
    expect(bridge.saveSecret).not.toHaveBeenCalled();
    expect(customapiState.cards).toEqual([{ ...SOLAR, setup: HEATING.setup }, HEATING]);
    expect(applyScreenModeUi).toHaveBeenCalledTimes(1);
    expect(order).toEqual(["settings", "start"]);
    expect(showMode).not.toHaveBeenCalled();
  });

  it("changes nothing when the address cannot be stored", async () => {
    bridge.saveSecret.mockRejectedValue(new Error("no encryption"));
    expect(await create().save(SOLAR.setup, "text")).toEqual({
      saved: false,
      problem: expect.stringContaining("no encryption"),
    });
    expect(customapiState.cards).toEqual([]);
    expect(order).toEqual([]);
  });

  it("is done also when the card does not start, and says why", async () => {
    vi.mocked(startTemplateCard).mockResolvedValueOnce("no view").mockResolvedValueOnce("no view");
    customapiState.cards = [HEATING];
    state.screenMode = "customapi:00000001";
    expect(await edit().save(SOLAR.setup, null)).toEqual({ saved: true, problem: "no view" });
    customapiState.stored = ["main"];
    expect(await create().save(SOLAR.setup, null)).toEqual({ saved: true, problem: "no view" });
    expect(customapiState.cards).toHaveLength(2);
  });
});

describe("deleting", () => {
  beforeEach(() => {
    Object.assign(customapiState, { cards: [SOLAR, HEATING], stored: ["main", "00000001"] });
    switcherState.order = ["customapi:main", "rss", "customapi:00000001"];
    state.screenMode = "customapi:main";
  });

  it("removes the card with its address and place in the rotation; the clock is shown instead", async () => {
    expect(await edit().remove()).toBeNull();
    expect(bridge.clearSecret).toHaveBeenCalledWith("main");
    expect(customapiState).toMatchObject({ cards: [HEATING], stored: ["00000001"] });
    expect(switcherState.order).toEqual(["rss", "customapi:00000001"]);
    expect(showMode).toHaveBeenCalledWith("clock");
    expect(showSwitcherSettings).toHaveBeenCalledTimes(1);
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("leaves another source on the display alone", async () => {
    const host = edit();
    state.screenMode = "rss";
    expect(await host.remove()).toBeNull();
    expect(showMode).not.toHaveBeenCalled();
  });

  it("keeps the card when its address could not be deleted", async () => {
    bridge.clearSecret.mockRejectedValue(new Error("disk"));
    expect(await edit().remove()).toContain("disk");
    expect(customapiState.cards).toEqual([SOLAR, HEATING]);
    expect(saveSettings).not.toHaveBeenCalled();
  });
});
