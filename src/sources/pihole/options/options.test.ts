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
      piholeClearPasswordBtn: new FakeControl(),
      piholeForm: new FakeControl(),
      piholeUrlInput: new FakeControl(),
      piholePasswordInput: new FakeControl(),
      piholeLoadBtn: new FakeControl(),
      piholeStatus: new FakeControl(),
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
vi.mock("./bridge", () => ({ pihole: bridge }));
vi.mock("../../../renderer/elements", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../sourcekit/options/templateCard", () => ({
  removeStoredSecret: vi.fn(() => Promise.resolve()),
  startTemplateCard: vi.fn(() => Promise.resolve()),
  wireCardSignals: vi.fn(),
}));
vi.mock("../../../renderer/trayModes", () => ({ setSecretStored: vi.fn() }));
vi.mock("./loginHint", () => ({ updatePiholeLoginHint: vi.fn() }));
vi.mock("../../../renderer/settings", () => ({ saveSettings: vi.fn() }));

import { logger } from "../../../renderer/elements";
import { updatePiholeLoginHint } from "./loginHint";
import { saveSettings } from "../../../renderer/settings";
import {
  autoLoadPihole,
  loadPihole,
  parsePiholeUrl,
  refreshPiholeStatus,
  wirePiholeControls,
} from "./options";
import {
  removeStoredSecret,
  startTemplateCard,
  wireCardSignals,
} from "../../../sourcekit/options/templateCard";
import { setSecretStored } from "../../../renderer/trayModes";

const URL_TEXT = "192.168.1.53";
const ORIGIN = "http://192.168.1.53";
const KEY = " pässword with space ";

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
  controls.piholeForm.dispatchEvent(event);
  await settle();
  return event;
}

beforeEach(() => {
  vi.clearAllMocks();
  controls.piholeUrlInput.value = "";
  controls.piholePasswordInput.value = "";
  controls.piholeClearPasswordBtn.hidden = false;
  bridge.status.mockResolvedValue({ hasKey: false, encryptionAvailable: true });
});

describe("refreshPiholeStatus", () => {
  it("shows a stored password and tells the tray menu", async () => {
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    expect(await refreshPiholeStatus()).toEqual({ hasKey: true, encryptionAvailable: true });
    expect(controls.piholeClearPasswordBtn.hidden).toBe(false);
    expect(controls.piholePasswordInput.placeholder).not.toBe("");
    expect(setSecretStored).toHaveBeenCalledWith("pihole", true);
  });

  it("shows that no password is stored", async () => {
    await refreshPiholeStatus();
    expect(controls.piholeClearPasswordBtn.hidden).toBe(true);
    expect(setSecretStored).toHaveBeenCalledWith("pihole", false);
  });

  it("returns null and warns when the status cannot be read", async () => {
    bridge.status.mockRejectedValue(new Error("no ipc"));
    expect(await refreshPiholeStatus()).toBeNull();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("returns null for a malformed status", async () => {
    bridge.status.mockResolvedValue({ nonsense: 1 });
    expect(await refreshPiholeStatus()).toBeNull();
  });
});

describe("parsePiholeUrl", () => {
  it("returns the Pi-hole origin and clears the complaint", () => {
    controls.piholeUrlInput.value = ` ${URL_TEXT} `;
    expect(parsePiholeUrl()).toBe(ORIGIN);
    expect(controls.piholeUrlInput.setCustomValidity).toHaveBeenCalledWith("");
  });

  it("refuses anything else with a message", () => {
    controls.piholeUrlInput.value = "";
    expect(parsePiholeUrl()).toBeNull();
    expect(controls.piholeUrlInput.setCustomValidity).toHaveBeenLastCalledWith(expect.stringMatching(/\S/));
  });
});

describe("loadPihole", () => {
  it("starts the Pi-hole card with the origin", async () => {
    await loadPihole(ORIGIN);
    expect(lastSpec()).toMatchObject({ mode: "pihole", bridge });
    await lastSpec().start();
    expect(bridge.start).toHaveBeenCalledWith(ORIGIN);
    lastSpec().setStatus("hello");
    expect(controls.piholeStatus.textContent).toBe("hello");
  });
});

describe("autoLoadPihole", () => {
  it("starts the card with a stored password and a usable address", async () => {
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    controls.piholeUrlInput.value = URL_TEXT;
    await autoLoadPihole();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["no password", { hasKey: false, encryptionAvailable: true }, URL_TEXT],
    ["no usable URL", { hasKey: true, encryptionAvailable: true }, ""],
  ])("does not start with %s and clears the complaint", async (_name, status, id) => {
    bridge.status.mockResolvedValue(status);
    controls.piholeUrlInput.value = id;
    await autoLoadPihole();
    expect(startTemplateCard).not.toHaveBeenCalled();
    expect(controls.piholeUrlInput.setCustomValidity).toHaveBeenLastCalledWith("");
  });
});

wirePiholeControls();
const wiredSignals = vi.mocked(wireCardSignals).mock.calls[0];

describe("the form", () => {
  it("wires the card signals of the Pi-hole bridge", () => {
    expect(wiredSignals).toEqual(["pihole", bridge]);
  });

  it("keeps the address as soon as it is submitted, even when the card never starts", async () => {
    controls.piholeUrlInput.value = URL_TEXT;
    bridge.status.mockResolvedValue({ hasKey: false, encryptionAvailable: true });
    await submit();
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("saves nothing for an unusable address", async () => {
    controls.piholeUrlInput.value = "";
    await submit();
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("asks for a usable address first", async () => {
    controls.piholeUrlInput.value = "";
    const event = await submit();
    expect(event.defaultPrevented).toBe(true);
    expect(controls.piholeUrlInput.reportValidity).toHaveBeenCalledTimes(1);
    expect(controls.piholeUrlInput.focus).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("refuses a malformed password", async () => {
    controls.piholeUrlInput.value = URL_TEXT;
    controls.piholePasswordInput.value = "line\nbreak";
    await submit();
    expect(bridge.saveSecret).not.toHaveBeenCalled();
    expect(controls.piholePasswordInput.reportValidity).toHaveBeenCalledTimes(1);
    expect(controls.piholePasswordInput.focus).toHaveBeenCalledTimes(1);
  });

  it("stores a new password as typed (not trimmed), forgets it in the field and starts the card", async () => {
    controls.piholeUrlInput.value = URL_TEXT;
    controls.piholePasswordInput.value = KEY;
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    await submit();
    expect(bridge.saveSecret).toHaveBeenCalledWith(KEY);
    expect(controls.piholePasswordInput.value).toBe("");
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("shows why the password could not be stored and does not start", async () => {
    controls.piholeUrlInput.value = URL_TEXT;
    controls.piholePasswordInput.value = KEY;
    bridge.saveSecret.mockRejectedValue(new Error("encryption unavailable"));
    await submit();
    expect(controls.piholeStatus.textContent).not.toBe("");
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("starts with the password that is already stored", async () => {
    controls.piholeUrlInput.value = URL_TEXT;
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    await submit();
    expect(bridge.saveSecret).not.toHaveBeenCalled();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("asks for a password when none is stored", async () => {
    controls.piholeUrlInput.value = URL_TEXT;
    await submit();
    expect(controls.piholeStatus.textContent).not.toBe("");
    expect(controls.piholePasswordInput.focus).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("clears the validity message while typing", () => {
    controls.piholeUrlInput.dispatchEvent(new Event("input"));
    controls.piholePasswordInput.dispatchEvent(new Event("input"));
    expect(controls.piholeUrlInput.setCustomValidity).toHaveBeenCalledWith("");
    expect(controls.piholePasswordInput.setCustomValidity).toHaveBeenCalledWith("");
  });

  it("updates the plain-http warning while the address is typed", () => {
    controls.piholeUrlInput.dispatchEvent(new Event("input"));
    expect(updatePiholeLoginHint).toHaveBeenCalledTimes(1);
  });

  it("removes the stored password", async () => {
    controls.piholeClearPasswordBtn.dispatchEvent(new Event("click"));
    await settle();
    const spec = vi.mocked(removeStoredSecret).mock.calls[0]![0];
    await spec.clear();
    expect(bridge.clearSecret).toHaveBeenCalledTimes(1);
    expect(spec.refresh).toBe(refreshPiholeStatus);
  });
});

describe("details of the Pi-hole form", () => {
  it("shows a hint for the password field while no password is stored", async () => {
    await refreshPiholeStatus();
    const empty = controls.piholePasswordInput.placeholder;
    expect(empty).not.toBe("");
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    await refreshPiholeStatus();
    expect(controls.piholePasswordInput.placeholder).not.toBe(empty);
  });

  it("stays quiet and clears the complaint when the password status cannot be read", async () => {
    bridge.status.mockRejectedValue(new Error("no ipc"));
    controls.piholeUrlInput.value = URL_TEXT;
    await expect(autoLoadPihole()).resolves.toBeUndefined();
    expect(startTemplateCard).not.toHaveBeenCalled();
    expect(controls.piholeUrlInput.setCustomValidity).toHaveBeenLastCalledWith("");
  });

  it("asks for a password when the password status cannot be read on submit", async () => {
    bridge.status.mockRejectedValue(new Error("no ipc"));
    controls.piholeUrlInput.value = URL_TEXT;
    await submit();
    expect(controls.piholeStatus.textContent).not.toBe("");
    expect(controls.piholePasswordInput.focus).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("marks a malformed password with a message and clears the mark for a good one", async () => {
    controls.piholeUrlInput.value = URL_TEXT;
    controls.piholePasswordInput.value = "line\nbreak";
    await submit();
    expect(controls.piholePasswordInput.setCustomValidity).toHaveBeenLastCalledWith(
      expect.stringMatching(/\S/),
    );
    vi.clearAllMocks();
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    controls.piholePasswordInput.value = KEY;
    await submit();
    expect(controls.piholePasswordInput.setCustomValidity).toHaveBeenLastCalledWith("");
  });

  it("does not start the card when the password could not be stored, even if one is stored already", async () => {
    controls.piholeUrlInput.value = URL_TEXT;
    controls.piholePasswordInput.value = KEY;
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    bridge.saveSecret.mockRejectedValue(new Error("encryption unavailable"));
    await submit();
    expect(controls.piholeStatus.textContent).toContain("encryption unavailable");
    expect(startTemplateCard).not.toHaveBeenCalled();
    // What was typed stays in the field so nothing is lost.
    expect(controls.piholePasswordInput.value).toBe(KEY);
  });
});
