import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls, bridge } = vi.hoisted(() => {
  /** Minimal stand-in for a DOM control that can fire events. */
  class FakeControl extends EventTarget {
    value = "";
    textContent = "";
    placeholder = "";
    hidden = false;
    focus = vi.fn();
    reportValidity = vi.fn();
    setCustomValidity = vi.fn();
  }
  return {
    controls: {
      steamClearKeyBtn: new FakeControl(),
      steamForm: new FakeControl(),
      steamIdInput: new FakeControl(),
      steamKeyInput: new FakeControl(),
      steamLoadBtn: new FakeControl(),
      steamStatus: new FakeControl(),
    },
    bridge: {
      status: vi.fn(),
      saveSecret: vi.fn(),
      clearSecret: vi.fn(),
      start: vi.fn(),
    },
  };
});

vi.mock("./elements", () => controls);
vi.mock("./bridge", () => ({ steam: bridge }));
vi.mock("../../../renderer/elements", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../sourcekit/options/templateCard", () => ({
  removeStoredSecret: vi.fn(() => Promise.resolve()),
  startTemplateCard: vi.fn(() => Promise.resolve()),
  wireCardSignals: vi.fn(),
}));
vi.mock("../../../renderer/trayModes", () => ({ setSecretStored: vi.fn() }));

import { logger } from "../../../renderer/elements";
import { autoLoadSteam, loadSteamId, parseSteamId, refreshSteamStatus, wireSteamControls } from "./options";
import {
  removeStoredSecret,
  startTemplateCard,
  wireCardSignals,
} from "../../../sourcekit/options/templateCard";
import { setSecretStored } from "../../../renderer/trayModes";

const STEAM_ID = "76561198000000000";
const KEY = "0123456789ABCDEF0123456789ABCDEF";

/** Let pending promises finish. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * The spec the last card start was given.
 * @returns the spec passed to startTemplateCard
 */
function lastSpec() {
  return vi.mocked(startTemplateCard).mock.calls.at(-1)![0];
}

/**
 * Submit the form.
 * @returns the submit event
 */
async function submit() {
  const event = new Event("submit", { cancelable: true });
  controls.steamForm.dispatchEvent(event);
  await settle();
  return event;
}

beforeEach(() => {
  vi.clearAllMocks();
  controls.steamIdInput.value = "";
  controls.steamKeyInput.value = "";
  controls.steamClearKeyBtn.hidden = false;
  bridge.status.mockResolvedValue({ hasKey: false, encryptionAvailable: true });
});

describe("refreshSteamStatus", () => {
  it("shows a stored key and tells the tray menu", async () => {
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    expect(await refreshSteamStatus()).toEqual({ hasKey: true, encryptionAvailable: true });
    expect(controls.steamClearKeyBtn.hidden).toBe(false);
    expect(controls.steamKeyInput.placeholder).not.toBe("");
    expect(setSecretStored).toHaveBeenCalledWith("steam", true);
  });

  it("shows that no key is stored", async () => {
    await refreshSteamStatus();
    expect(controls.steamClearKeyBtn.hidden).toBe(true);
    expect(setSecretStored).toHaveBeenCalledWith("steam", false);
  });

  it("returns null and warns when the status cannot be read", async () => {
    bridge.status.mockRejectedValue(new Error("no ipc"));
    expect(await refreshSteamStatus()).toBeNull();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("returns null for a malformed status", async () => {
    bridge.status.mockResolvedValue({ nonsense: 1 });
    expect(await refreshSteamStatus()).toBeNull();
  });
});

describe("parseSteamId", () => {
  it("returns a valid SteamID64 and clears the complaint", () => {
    controls.steamIdInput.value = ` ${STEAM_ID} `;
    expect(parseSteamId()).toBe(STEAM_ID);
    expect(controls.steamIdInput.setCustomValidity).toHaveBeenCalledWith("");
  });

  it("refuses anything else with a message", () => {
    controls.steamIdInput.value = "123";
    expect(parseSteamId()).toBeNull();
    expect(controls.steamIdInput.setCustomValidity).toHaveBeenLastCalledWith(expect.stringMatching(/\S/));
  });
});

describe("loadSteamId", () => {
  it("starts the Steam card with the SteamID", async () => {
    await loadSteamId(STEAM_ID);
    expect(lastSpec()).toMatchObject({ mode: "steam", bridge });
    await lastSpec().start();
    expect(bridge.start).toHaveBeenCalledWith(STEAM_ID);
    lastSpec().setStatus("hello");
    expect(controls.steamStatus.textContent).toBe("hello");
  });
});

describe("autoLoadSteam", () => {
  it("starts the card with a stored key and a valid SteamID", async () => {
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    controls.steamIdInput.value = STEAM_ID;
    await autoLoadSteam();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["no key", { hasKey: false, encryptionAvailable: true }, STEAM_ID],
    ["no valid SteamID", { hasKey: true, encryptionAvailable: true }, "x"],
  ])("does not start with %s and clears the complaint", async (_name, status, id) => {
    bridge.status.mockResolvedValue(status);
    controls.steamIdInput.value = id;
    await autoLoadSteam();
    expect(startTemplateCard).not.toHaveBeenCalled();
    expect(controls.steamIdInput.setCustomValidity).toHaveBeenLastCalledWith("");
  });
});

wireSteamControls();
const wiredSignals = vi.mocked(wireCardSignals).mock.calls[0];

describe("the form", () => {
  it("wires the card signals of the Steam bridge", () => {
    expect(wiredSignals).toEqual(["steam", bridge]);
  });

  it("asks for a valid SteamID first", async () => {
    controls.steamIdInput.value = "bad";
    const event = await submit();
    expect(event.defaultPrevented).toBe(true);
    expect(controls.steamIdInput.reportValidity).toHaveBeenCalledTimes(1);
    expect(controls.steamIdInput.focus).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("refuses a malformed key", async () => {
    controls.steamIdInput.value = STEAM_ID;
    controls.steamKeyInput.value = "short";
    await submit();
    expect(bridge.saveSecret).not.toHaveBeenCalled();
    expect(controls.steamKeyInput.reportValidity).toHaveBeenCalledTimes(1);
    expect(controls.steamKeyInput.focus).toHaveBeenCalledTimes(1);
  });

  it("stores a new key, forgets it in the field and starts the card", async () => {
    controls.steamIdInput.value = STEAM_ID;
    controls.steamKeyInput.value = ` ${KEY} `;
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    await submit();
    expect(bridge.saveSecret).toHaveBeenCalledWith(KEY);
    expect(controls.steamKeyInput.value).toBe("");
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("shows why the key could not be stored and does not start", async () => {
    controls.steamIdInput.value = STEAM_ID;
    controls.steamKeyInput.value = KEY;
    bridge.saveSecret.mockRejectedValue(new Error("encryption unavailable"));
    await submit();
    expect(controls.steamStatus.textContent).not.toBe("");
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("starts with the key that is already stored", async () => {
    controls.steamIdInput.value = STEAM_ID;
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    await submit();
    expect(bridge.saveSecret).not.toHaveBeenCalled();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("asks for a key when none is stored", async () => {
    controls.steamIdInput.value = STEAM_ID;
    await submit();
    expect(controls.steamStatus.textContent).not.toBe("");
    expect(controls.steamKeyInput.focus).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("clears the validity message while typing", () => {
    controls.steamIdInput.dispatchEvent(new Event("input"));
    controls.steamKeyInput.dispatchEvent(new Event("input"));
    expect(controls.steamIdInput.setCustomValidity).toHaveBeenCalledWith("");
    expect(controls.steamKeyInput.setCustomValidity).toHaveBeenCalledWith("");
  });

  it("removes the stored key", async () => {
    controls.steamClearKeyBtn.dispatchEvent(new Event("click"));
    await settle();
    const spec = vi.mocked(removeStoredSecret).mock.calls[0]![0];
    await spec.clear();
    expect(bridge.clearSecret).toHaveBeenCalledTimes(1);
    expect(spec.refresh).toBe(refreshSteamStatus);
  });
});

describe("details of the Steam form", () => {
  it("shows a hint for the key field while no key is stored", async () => {
    await refreshSteamStatus();
    const empty = controls.steamKeyInput.placeholder;
    expect(empty).not.toBe("");
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    await refreshSteamStatus();
    expect(controls.steamKeyInput.placeholder).not.toBe(empty);
  });

  it("stays quiet and clears the complaint when the key status cannot be read", async () => {
    bridge.status.mockRejectedValue(new Error("no ipc"));
    controls.steamIdInput.value = STEAM_ID;
    await expect(autoLoadSteam()).resolves.toBeUndefined();
    expect(startTemplateCard).not.toHaveBeenCalled();
    expect(controls.steamIdInput.setCustomValidity).toHaveBeenLastCalledWith("");
  });

  it("asks for a key when the key status cannot be read on submit", async () => {
    bridge.status.mockRejectedValue(new Error("no ipc"));
    controls.steamIdInput.value = STEAM_ID;
    await submit();
    expect(controls.steamStatus.textContent).not.toBe("");
    expect(controls.steamKeyInput.focus).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("marks a malformed key with a message and clears the mark for a good one", async () => {
    controls.steamIdInput.value = STEAM_ID;
    controls.steamKeyInput.value = "short";
    await submit();
    expect(controls.steamKeyInput.setCustomValidity).toHaveBeenLastCalledWith(expect.stringMatching(/\S/));
    vi.clearAllMocks();
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    controls.steamKeyInput.value = KEY;
    await submit();
    expect(controls.steamKeyInput.setCustomValidity).toHaveBeenLastCalledWith("");
  });

  it("does not start the card when the key could not be stored, even if one is stored already", async () => {
    controls.steamIdInput.value = STEAM_ID;
    controls.steamKeyInput.value = KEY;
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    bridge.saveSecret.mockRejectedValue(new Error("encryption unavailable"));
    await submit();
    expect(controls.steamStatus.textContent).toContain("encryption unavailable");
    expect(startTemplateCard).not.toHaveBeenCalled();
    expect(controls.steamKeyInput.value).toBe(KEY);
  });
});
