import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls, bridge, order, showKept, styleTarget } = vi.hoisted(() => {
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
      customapiRoundSection: new FakeControl(),
      customapiStatus: new FakeControl(),
      ownCardNewBtn: new FakeControl(),
      ownCardsKept: {},
    },
    showKept: vi.fn(),
    /** What wireCardColors received as its target, kept across the mock clearing. */
    styleTarget: { current: null as { setStyle: (hue: number, hue2: number, theme: string) => void } | null },
    bridge: {
      status: vi.fn(),
      change: vi.fn(),
      sample: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      setStyle: vi.fn(),
    },
  };
});

vi.mock("./elements", () => controls);
vi.mock("./bridge", () => ({ customapi: bridge }));
vi.mock("./form", () => ({
  customapiColors: { shown: () => ({ hue: 1, hue2: 2, theme: "dark" }) },
  listOwnCards: vi.fn(),
  offerNewCard: vi.fn(),
  changeRoundSection: vi.fn(),
  shownRoundSection: vi.fn(() => 0),
}));
vi.mock("../form/form", () => ({ mountKeptCards: vi.fn(() => showKept) }));
vi.mock("./picture", () => ({ mountDisplayPicture: vi.fn() }));
vi.mock("../editor/dialog", () => ({ openCustomapiEditor: vi.fn() }));
vi.mock("../../../renderer/contentHold", () => ({ holdContent: vi.fn(), releaseContent: vi.fn() }));
vi.mock("../../../renderer/controls/switcherSettings", () => ({ showSwitcherSettings: vi.fn() }));
vi.mock("../../../renderer/elements", () => ({
  appInfo: { getVersion: () => Promise.resolve("0.22.0") },
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../renderer/sceneCore", () => ({ frameSize: vi.fn(() => ({ w: 480, h: 320 })) }));
vi.mock("../../../renderer/settings", () => ({
  applyScreenModeUi: vi.fn(),
  saveSettings: vi.fn(),
  tookOwnCards: vi.fn(),
}));
vi.mock("../../../renderer/trayModes", () => ({ syncTrayModes: vi.fn() }));
vi.mock("../../../sourcekit/options/cardColorsWiring", () => ({
  wireCardColors: vi.fn(
    (_colors: unknown, target: { setStyle: (hue: number, hue2: number, theme: string) => void }) => {
      styleTarget.current = target;
    },
  ),
}));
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
import { applyScreenModeUi, saveSettings, tookOwnCards } from "../../../renderer/settings";
import { switcherState } from "../../../renderer/switcherState";
import { state } from "../../../renderer/state";
import { syncTrayModes } from "../../../renderer/trayModes";
import { t } from "../../../shared/i18n/translate";
import type { ScreenModeSetting } from "../../../shared/settings";
import {
  setCardConnected,
  startTemplateCard,
  wireCardSignals,
} from "../../../sourcekit/options/templateCard";
import { openCustomapiEditor } from "../editor/dialog";
import type { OwnCardChange } from "../cardChange";
import { createCardChanges } from "../host/cardChanges";
import { mountKeptCards } from "../form/form";
import { takeOutKeptCards } from "../keptCards";
import type { KeptName } from "../keptCards";
import { NEW_CARD_LOOK } from "../ownCards";
import type { OwnCard } from "../ownCards";
import { newerCard, ownCard } from "../testData";
import { memorySettings } from "../host/testSettings";
import { changeRoundSection, listOwnCards, offerNewCard } from "./form";
import { autoLoadCustomapi, onOwnCardShown, refreshCustomapiStatus, wireCustomapiControls } from "./options";
import { mountDisplayPicture } from "./picture";
import { customapiState } from "./state";

const SOLAR = ownCard("main", "Solar", { hue: 9 });
const HEATING = ownCard("00000001", "Heating");
const statusOf = (...stored: string[]) => ({
  hasKey: stored.length > 0,
  encryptionAvailable: true,
  stored,
  kept: [] as KeptName[],
});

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
const removeKept = vi.mocked(mountKeptCards).mock.calls[0]![1];

/** The main process: its settings and the addresses it stores. */
let main = memorySettings();
const saveAddress = vi.fn((_id: string, _connection: string) => Promise.resolve());
const deleteAddress = vi.fn((_id: string) => Promise.resolve());

/**
 * Start with saved cards, in the main process and in the window.
 * @param cards the cards
 * @param chosen the chosen source
 */
function saved(cards: OwnCard[], chosen: ScreenModeSetting = "clock"): void {
  main = memorySettings(cards, { screenMode: chosen, switcherOrder: switcherState.order });
  const change = createCardChanges({ settings: main, saveAddress, deleteAddress });
  bridge.change.mockImplementation((wanted: OwnCardChange) => {
    order.push(wanted.action);
    return change(wanted);
  });
  customapiState.cards = cards;
  state.screenMode = chosen;
}

beforeEach(async () => {
  Object.assign(customapiState, { cards: [], stored: [], kept: [], inForm: null });
  state.screenMode = "clock";
  switcherState.order = [];
  bridge.status.mockResolvedValue(statusOf("main", "00000001"));
  vi.clearAllMocks();
  order.length = 0;
  controls.customapiStatus.textContent = "";
  saved([]);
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

describe("the cards this version cannot read", () => {
  const GARDEN = { id: "0000000a", name: "Garden" };

  it("are listed, and leave less room for new ones", async () => {
    bridge.status.mockResolvedValueOnce({ ...statusOf(), kept: [GARDEN] });
    await refreshCustomapiStatus();
    expect(customapiState.kept).toEqual([GARDEN]);
    expect(showKept).toHaveBeenLastCalledWith([GARDEN]);
    expect(offerNewCard).toHaveBeenCalledTimes(1);
  });

  it("keep their id: a new card gets another one", async () => {
    customapiState.kept = [{ id: "main", name: "" }];
    // The address of the kept card is stored; without the card it would wait for a new one.
    customapiState.stored = ["main"];
    await create().save(SOLAR.setup, "address");
    expect(saveAddress.mock.calls[0]![0]).not.toBe("main");
  });

  it("can be deleted, and leave the source on the display alone", async () => {
    saved([SOLAR], "customapi:main");
    main.world.kept = takeOutKeptCards({ customapiCards: [newerCard(GARDEN.id)] }).kept;
    const other = { id: "0000000b", name: "Yard" };
    Object.assign(customapiState, { kept: [GARDEN, other], stored: ["main", GARDEN.id] });
    deleteAddress.mockRejectedValueOnce(new Error("disk"));
    expect(await removeKept(GARDEN.id)).toContain("disk");
    expect(customapiState.kept).toEqual([GARDEN, other]);
    vi.mocked(offerNewCard).mockClear();
    expect(await removeKept(GARDEN.id)).toBeNull();
    expect(bridge.change).toHaveBeenLastCalledWith({ action: "remove", id: GARDEN.id });
    expect(customapiState).toMatchObject({ kept: [other], stored: ["main"], cards: [SOLAR] });
    expect(showKept).toHaveBeenLastCalledWith([other]);
    // There is room for one more now.
    expect(offerNewCard).toHaveBeenCalled();
    expect(main.world.kept).toEqual([]);
    expect(showMode).not.toHaveBeenCalled();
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
    expect(bridge.start).toHaveBeenCalledWith("main", SOLAR.setup, 1, 2, "dark", 0);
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

  it("sends the picked section and the colours again when it changes", async () => {
    const event = new Event("change");
    controls.customapiRoundSection.dispatchEvent(event);
    await settle();
    expect(bridge.setStyle).toHaveBeenCalledWith(1, 2, "dark", 0);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(changeRoundSection).toHaveBeenCalledTimes(1);
  });

  it("hands the shown section over when the card colours change", () => {
    const target = styleTarget.current;
    if (!target) throw new Error("wireCardColors was not called");
    target.setStyle(1, 2, "dark");
    expect(bridge.setStyle).toHaveBeenCalledWith(1, 2, "dark", 0);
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

  it("knows the version for a file", async () => {
    expect(await create().version()).toBe("0.22.0");
  });

  it("gets a sample from the typed address or the stored one of its card", async () => {
    const answer = { ok: true, host: "api.example", format: "json", data: { a: 1 }, cut: false, slow: [] };
    bridge.sample.mockResolvedValue(answer);
    customapiState.cards = [SOLAR];
    state.screenMode = "customapi:main";
    const host = edit();
    expect(await host.loadSample("text", ["a+"])).toEqual(answer);
    expect(await host.loadSample(null, [])).toEqual(answer);
    expect(bridge.sample.mock.calls).toEqual([
      ["main", "text", ["a+"]],
      ["main", null, []],
    ]);
    bridge.sample.mockRejectedValue(new Error("no ipc"));
    expect(await host.loadSample(null, [])).toContain("no ipc");
  });
});

describe("saving", () => {
  it("adds a new card with its address, lists it and shows it", async () => {
    saved([SOLAR]);
    const host = create();
    bridge.status.mockImplementation(() =>
      Promise.resolve(statusOf(...saveAddress.mock.calls.map(([id]) => id))),
    );
    expect(await host.save(HEATING.setup, "text")).toEqual({ saved: true, problem: null });
    const [first, added] = customapiState.cards;
    expect(first).toEqual(SOLAR);
    expect(added).toMatchObject({ setup: HEATING.setup, ...NEW_CARD_LOOK });
    expect(saveAddress).toHaveBeenCalledWith(added?.id, "text");
    expect(showMode).toHaveBeenCalledWith(`customapi:${added?.id}`);
    expect(order).toEqual(["save", "start"]);
    expect(listOwnCards).toHaveBeenCalledTimes(1);
    expect(showSwitcherSettings).toHaveBeenCalledTimes(1);
    // What is saved now must not be sent again.
    expect(tookOwnCards).toHaveBeenCalledWith(
      expect.objectContaining({ customapiCards: customapiState.cards, screenMode: `customapi:${added?.id}` }),
    );
    // The same dialog saves the same card again.
    expect(await host.save(ownCard("x", "Roof").setup, null)).toMatchObject({ saved: true });
    expect(customapiState.cards).toHaveLength(2);
  });

  it("changes the chosen card in its place and keeps its colours and stored address", async () => {
    saved([SOLAR, HEATING], "customapi:main");
    const { setup } = ownCard("x", "Roof");
    expect(await edit().save(setup, null)).toEqual({ saved: true, problem: null });
    expect(saveAddress).not.toHaveBeenCalled();
    expect(customapiState.cards).toEqual([{ ...SOLAR, setup }, HEATING]);
    expect(lastSpec().mode).toBe("customapi:main");
    expect(applyScreenModeUi).toHaveBeenCalledTimes(1);
    expect(order).toEqual(["save", "start"]);
    expect(showMode).not.toHaveBeenCalled();
  });

  it("changes nothing when it fails, and says why for every reason", async () => {
    saveAddress.mockRejectedValueOnce(new Error("no encryption"));
    expect(await create().save(SOLAR.setup, "text")).toMatchObject({ saved: false });
    saveAddress.mockRejectedValueOnce(new Error("no encryption"));
    const problems = [(await create().save(SOLAR.setup, "text")).problem];
    main.world.failWrite = true;
    problems.push((await create().save(SOLAR.setup, "text")).problem);
    bridge.change.mockRejectedValueOnce(new Error("no ipc"));
    problems.push((await create().save(SOLAR.setup, "text")).problem);
    saved([SOLAR]);
    problems.push((await create().save(SOLAR.setup, "text")).problem);
    expect(problems[0]).toContain("no encryption");
    expect(problems[2]).toContain("no ipc");
    expect(problems[1]).toBe(t("settings.saveFailed"));
    expect(new Set(problems).size).toBe(4);
    expect(customapiState.cards).toEqual([SOLAR]);
    expect(tookOwnCards).not.toHaveBeenCalled();
    expect(order).not.toContain("start");
  });

  it("is done also when the card does not start, and says why", async () => {
    vi.mocked(startTemplateCard).mockResolvedValueOnce("no view").mockResolvedValueOnce("no view");
    saved([HEATING], "customapi:00000001");
    expect(await edit().save(SOLAR.setup, null)).toEqual({ saved: true, problem: "no view" });
    customapiState.stored = ["main"];
    expect(await create().save(HEATING.setup, null)).toEqual({ saved: true, problem: "no view" });
    expect(customapiState.cards).toHaveLength(2);
  });
});

describe("deleting", () => {
  beforeEach(() => {
    switcherState.order = ["customapi:main", "rss", "customapi:00000001"];
    saved([SOLAR, HEATING], "customapi:main");
    customapiState.stored = ["main", "00000001"];
  });

  it("removes the card with its address and place in the rotation; the clock is shown instead", async () => {
    expect(await edit().remove()).toBeNull();
    expect(deleteAddress).toHaveBeenCalledWith("main");
    expect(customapiState).toMatchObject({ cards: [HEATING], stored: ["00000001"] });
    expect(switcherState.order).toEqual(["rss", "customapi:00000001"]);
    expect(showMode).toHaveBeenCalledWith("clock");
    expect(showSwitcherSettings).toHaveBeenCalledTimes(1);
  });

  it("leaves another source on the display alone", async () => {
    const host = edit();
    state.screenMode = "rss";
    expect(await host.remove()).toBeNull();
    expect(showMode).not.toHaveBeenCalled();
  });

  it("keeps the card when its address could not be deleted", async () => {
    deleteAddress.mockRejectedValueOnce(new Error("disk"));
    expect(await edit().remove()).toContain("disk");
    expect(customapiState.cards).toEqual([SOLAR, HEATING]);
    expect(showMode).not.toHaveBeenCalled();
  });
});
