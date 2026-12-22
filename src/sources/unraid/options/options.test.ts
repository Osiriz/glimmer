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
      unraidClearKeyBtn: new FakeControl(),
      unraidForm: new FakeControl(),
      unraidUrlInput: new FakeControl(),
      unraidKeyInput: new FakeControl(),
      unraidLoadBtn: new FakeControl(),
      unraidStatus: new FakeControl(),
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
vi.mock("./bridge", () => ({ unraid: bridge }));
vi.mock("../../../renderer/elements", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../sourcekit/options/templateCard", () => ({
  removeStoredSecret: vi.fn(() => Promise.resolve()),
  startTemplateCard: vi.fn(() => Promise.resolve()),
  wireCardSignals: vi.fn(),
}));
vi.mock("../../../renderer/trayModes", () => ({ setSecretStored: vi.fn() }));
vi.mock("./loginHint", () => ({ updateUnraidLoginHint: vi.fn() }));
vi.mock("../../../renderer/settings", () => ({ saveSettings: vi.fn() }));

import { logger } from "../../../renderer/elements";
import { updateUnraidLoginHint } from "./loginHint";
import { saveSettings } from "../../../renderer/settings";
import {
  autoLoadUnraid,
  loadUnraid,
  parseUnraidUrl,
  refreshUnraidStatus,
  wireUnraidControls,
} from "./options";
import {
  removeStoredSecret,
  startTemplateCard,
  wireCardSignals,
} from "../../../sourcekit/options/templateCard";
import { setSecretStored } from "../../../renderer/trayModes";

const URL_TEXT = "192.168.1.10";
const ORIGIN = "http://192.168.1.10";
const KEY = "abcdefgh12345678";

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
  controls.unraidForm.dispatchEvent(event);
  await settle();
  return event;
}

beforeEach(() => {
  vi.clearAllMocks();
  controls.unraidUrlInput.value = "";
  controls.unraidKeyInput.value = "";
  controls.unraidClearKeyBtn.hidden = false;
  bridge.status.mockResolvedValue({ hasKey: false, encryptionAvailable: true });
});

describe("refreshUnraidStatus", () => {
  it("shows a stored key and tells the tray menu", async () => {
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    expect(await refreshUnraidStatus()).toEqual({ hasKey: true, encryptionAvailable: true });
    expect(controls.unraidClearKeyBtn.hidden).toBe(false);
    expect(controls.unraidKeyInput.placeholder).not.toBe("");
    expect(setSecretStored).toHaveBeenCalledWith("unraid", true);
  });

  it("shows that no key is stored", async () => {
    await refreshUnraidStatus();
    expect(controls.unraidClearKeyBtn.hidden).toBe(true);
    expect(setSecretStored).toHaveBeenCalledWith("unraid", false);
  });

  it("returns null and warns when the status cannot be read", async () => {
    bridge.status.mockRejectedValue(new Error("no ipc"));
    expect(await refreshUnraidStatus()).toBeNull();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("returns null for a malformed status", async () => {
    bridge.status.mockResolvedValue({ nonsense: 1 });
    expect(await refreshUnraidStatus()).toBeNull();
  });
});

describe("parseUnraidUrl", () => {
  it("returns the server origin and clears the complaint", () => {
    controls.unraidUrlInput.value = ` ${URL_TEXT} `;
    expect(parseUnraidUrl()).toBe(ORIGIN);
    expect(controls.unraidUrlInput.setCustomValidity).toHaveBeenCalledWith("");
  });

  it("refuses anything else with a message", () => {
    controls.unraidUrlInput.value = "";
    expect(parseUnraidUrl()).toBeNull();
    expect(controls.unraidUrlInput.setCustomValidity).toHaveBeenLastCalledWith(expect.stringMatching(/\S/));
  });
});

describe("loadUnraid", () => {
  it("starts the Unraid card with the UnraidID", async () => {
    await loadUnraid(ORIGIN);
    expect(lastSpec()).toMatchObject({ mode: "unraid", bridge });
    await lastSpec().start();
    expect(bridge.start).toHaveBeenCalledWith(ORIGIN);
    lastSpec().setStatus("hello");
    expect(controls.unraidStatus.textContent).toBe("hello");
  });
});

describe("autoLoadUnraid", () => {
  it("starts the card with a stored key and a valid UnraidID", async () => {
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    controls.unraidUrlInput.value = URL_TEXT;
    await autoLoadUnraid();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["no key", { hasKey: false, encryptionAvailable: true }, URL_TEXT],
    ["no usable URL", { hasKey: true, encryptionAvailable: true }, ""],
  ])("does not start with %s and clears the complaint", async (_name, status, id) => {
    bridge.status.mockResolvedValue(status);
    controls.unraidUrlInput.value = id;
    await autoLoadUnraid();
    expect(startTemplateCard).not.toHaveBeenCalled();
    expect(controls.unraidUrlInput.setCustomValidity).toHaveBeenLastCalledWith("");
  });
});

wireUnraidControls();
const wiredSignals = vi.mocked(wireCardSignals).mock.calls[0];

describe("the form", () => {
  it("wires the card signals of the Unraid bridge", () => {
    expect(wiredSignals).toEqual(["unraid", bridge]);
  });

  it("keeps the address as soon as it is submitted, even when the card never starts", async () => {
    controls.unraidUrlInput.value = URL_TEXT;
    bridge.status.mockResolvedValue({ hasKey: false, encryptionAvailable: true });
    await submit();
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("saves nothing for an unusable address", async () => {
    controls.unraidUrlInput.value = "";
    await submit();
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("asks for a usable server URL first", async () => {
    controls.unraidUrlInput.value = "";
    const event = await submit();
    expect(event.defaultPrevented).toBe(true);
    expect(controls.unraidUrlInput.reportValidity).toHaveBeenCalledTimes(1);
    expect(controls.unraidUrlInput.focus).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("refuses a malformed key", async () => {
    controls.unraidUrlInput.value = URL_TEXT;
    controls.unraidKeyInput.value = "short";
    await submit();
    expect(bridge.saveSecret).not.toHaveBeenCalled();
    expect(controls.unraidKeyInput.reportValidity).toHaveBeenCalledTimes(1);
    expect(controls.unraidKeyInput.focus).toHaveBeenCalledTimes(1);
  });

  it("stores a new key, forgets it in the field and starts the card", async () => {
    controls.unraidUrlInput.value = URL_TEXT;
    controls.unraidKeyInput.value = ` ${KEY} `;
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    await submit();
    expect(bridge.saveSecret).toHaveBeenCalledWith(KEY);
    expect(controls.unraidKeyInput.value).toBe("");
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("shows why the key could not be stored and does not start", async () => {
    controls.unraidUrlInput.value = URL_TEXT;
    controls.unraidKeyInput.value = KEY;
    bridge.saveSecret.mockRejectedValue(new Error("encryption unavailable"));
    await submit();
    expect(controls.unraidStatus.textContent).not.toBe("");
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("starts with the key that is already stored", async () => {
    controls.unraidUrlInput.value = URL_TEXT;
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    await submit();
    expect(bridge.saveSecret).not.toHaveBeenCalled();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("asks for a key when none is stored", async () => {
    controls.unraidUrlInput.value = URL_TEXT;
    await submit();
    expect(controls.unraidStatus.textContent).not.toBe("");
    expect(controls.unraidKeyInput.focus).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("clears the validity message while typing", () => {
    controls.unraidUrlInput.dispatchEvent(new Event("input"));
    controls.unraidKeyInput.dispatchEvent(new Event("input"));
    expect(controls.unraidUrlInput.setCustomValidity).toHaveBeenCalledWith("");
    expect(controls.unraidKeyInput.setCustomValidity).toHaveBeenCalledWith("");
  });

  it("updates the plain-http warning while the address is typed", () => {
    controls.unraidUrlInput.dispatchEvent(new Event("input"));
    expect(updateUnraidLoginHint).toHaveBeenCalledTimes(1);
  });

  it("removes the stored key", async () => {
    controls.unraidClearKeyBtn.dispatchEvent(new Event("click"));
    await settle();
    const spec = vi.mocked(removeStoredSecret).mock.calls[0]![0];
    await spec.clear();
    expect(bridge.clearSecret).toHaveBeenCalledTimes(1);
    expect(spec.refresh).toBe(refreshUnraidStatus);
  });
});

describe("details of the Unraid form", () => {
  it("shows a hint for the key field while no key is stored", async () => {
    await refreshUnraidStatus();
    const empty = controls.unraidKeyInput.placeholder;
    expect(empty).not.toBe("");
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    await refreshUnraidStatus();
    expect(controls.unraidKeyInput.placeholder).not.toBe(empty);
  });

  it("stays quiet and clears the complaint when the key status cannot be read", async () => {
    bridge.status.mockRejectedValue(new Error("no ipc"));
    controls.unraidUrlInput.value = URL_TEXT;
    await expect(autoLoadUnraid()).resolves.toBeUndefined();
    expect(startTemplateCard).not.toHaveBeenCalled();
    expect(controls.unraidUrlInput.setCustomValidity).toHaveBeenLastCalledWith("");
  });

  it("asks for a key when the key status cannot be read on submit", async () => {
    bridge.status.mockRejectedValue(new Error("no ipc"));
    controls.unraidUrlInput.value = URL_TEXT;
    await submit();
    expect(controls.unraidStatus.textContent).not.toBe("");
    expect(controls.unraidKeyInput.focus).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("marks a malformed key with a message and clears the mark for a good one", async () => {
    controls.unraidUrlInput.value = URL_TEXT;
    controls.unraidKeyInput.value = "short";
    await submit();
    expect(controls.unraidKeyInput.setCustomValidity).toHaveBeenLastCalledWith(expect.stringMatching(/\S/));
    vi.clearAllMocks();
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    controls.unraidKeyInput.value = KEY;
    await submit();
    expect(controls.unraidKeyInput.setCustomValidity).toHaveBeenLastCalledWith("");
  });

  it("does not start the card when the key could not be stored, even if one is stored already", async () => {
    controls.unraidUrlInput.value = URL_TEXT;
    controls.unraidKeyInput.value = KEY;
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    bridge.saveSecret.mockRejectedValue(new Error("encryption unavailable"));
    await submit();
    expect(controls.unraidStatus.textContent).toContain("encryption unavailable");
    expect(startTemplateCard).not.toHaveBeenCalled();
    expect(controls.unraidKeyInput.value).toBe(KEY);
  });
});
