import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls, bridge } = vi.hoisted(() => {
  // Minimal stand-in for a DOM control that can fire events.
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
      openrouterClearKeyBtn: new FakeControl(),
      openrouterForm: new FakeControl(),
      openrouterBudgetInput: new FakeControl(),
      openrouterKeyInput: new FakeControl(),
      openrouterLoadBtn: new FakeControl(),
      openrouterStatus: new FakeControl(),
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
vi.mock("./bridge", () => ({ openrouter: bridge }));
vi.mock("../../../renderer/elements", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../sourcekit/options/templateCard", () => ({
  removeStoredSecret: vi.fn(() => Promise.resolve()),
  startTemplateCard: vi.fn(() => Promise.resolve()),
  wireCardSignals: vi.fn(),
}));
vi.mock("../../../renderer/trayModes", () => ({ setSecretStored: vi.fn() }));
vi.mock("../../../renderer/settings", () => ({ saveSettings: vi.fn() }));

import { logger } from "../../../renderer/elements";
import { saveSettings } from "../../../renderer/settings";
import {
  autoLoadOpenrouter,
  loadOpenrouter,
  readBudget,
  refreshOpenrouterStatus,
  wireOpenrouterControls,
} from "./options";
import {
  removeStoredSecret,
  startTemplateCard,
  wireCardSignals,
} from "../../../sourcekit/options/templateCard";
import { setSecretStored } from "../../../renderer/trayModes";

const KEY = `sk-or-v1-${"a1B2_-".repeat(10)}`;
const STORED = { hasKey: true, encryptionAvailable: true };

// Let pending promises finish.
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

// The spec the last card start was given.
function lastSpec() {
  return vi.mocked(startTemplateCard).mock.calls.at(-1)![0];
}

// Submit the form.
async function submit() {
  const event = new Event("submit", { cancelable: true });
  controls.openrouterForm.dispatchEvent(event);
  await settle();
  return event;
}

beforeEach(() => {
  vi.clearAllMocks();
  controls.openrouterBudgetInput.value = "";
  controls.openrouterKeyInput.value = "";
  controls.openrouterClearKeyBtn.hidden = false;
  bridge.status.mockResolvedValue({ hasKey: false, encryptionAvailable: true });
});

describe("refreshOpenrouterStatus", () => {
  it("shows a stored key and tells the tray menu", async () => {
    bridge.status.mockResolvedValue(STORED);
    expect(await refreshOpenrouterStatus()).toEqual(STORED);
    expect(controls.openrouterClearKeyBtn.hidden).toBe(false);
    expect(controls.openrouterKeyInput.placeholder).not.toBe("");
    expect(setSecretStored).toHaveBeenCalledWith("openrouter", true);
  });

  it("shows that no key is stored", async () => {
    const placeholderWithKey = await (async () => {
      bridge.status.mockResolvedValue(STORED);
      await refreshOpenrouterStatus();
      return controls.openrouterKeyInput.placeholder;
    })();
    bridge.status.mockResolvedValue({ hasKey: false, encryptionAvailable: true });
    await refreshOpenrouterStatus();
    expect(controls.openrouterClearKeyBtn.hidden).toBe(true);
    expect(controls.openrouterKeyInput.placeholder).not.toBe(placeholderWithKey);
    expect(setSecretStored).toHaveBeenLastCalledWith("openrouter", false);
  });

  it("returns null and warns when the status cannot be read", async () => {
    bridge.status.mockRejectedValue(new Error("no ipc"));
    expect(await refreshOpenrouterStatus()).toBeNull();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("returns null for a malformed status", async () => {
    bridge.status.mockResolvedValue({ nonsense: 1 });
    expect(await refreshOpenrouterStatus()).toBeNull();
  });
});

describe("readBudget", () => {
  it.each([
    ["", null],
    ["  ", null],
    ["25", 25],
    [" 24,50 ", 24.5],
    ["24.5", 24.5],
  ])("reads %j as %j and clears the complaint", (text, expected) => {
    controls.openrouterBudgetInput.value = text;
    expect(readBudget()).toBe(expected);
    expect(controls.openrouterBudgetInput.setCustomValidity).toHaveBeenLastCalledWith("");
  });

  it.each(["abc", "0", "-5", "1e3", "12345678"])("refuses %j with a message", (text) => {
    controls.openrouterBudgetInput.value = text;
    expect(readBudget()).toBeUndefined();
    expect(controls.openrouterBudgetInput.setCustomValidity).toHaveBeenLastCalledWith(
      expect.stringMatching(/\S/),
    );
  });
});

describe("loadOpenrouter", () => {
  it("starts the OpenRouter card with the budget", async () => {
    await loadOpenrouter(25);
    expect(lastSpec()).toMatchObject({ mode: "openrouter", bridge });
    await lastSpec().start();
    expect(bridge.start).toHaveBeenCalledWith(25);
    lastSpec().setStatus("hello");
    expect(controls.openrouterStatus.textContent).toBe("hello");
  });

  it("starts without a budget", async () => {
    await loadOpenrouter(null);
    await lastSpec().start();
    expect(bridge.start).toHaveBeenCalledWith(null);
  });
});

describe("autoLoadOpenrouter", () => {
  it("starts the card with a stored key and the saved budget", async () => {
    bridge.status.mockResolvedValue(STORED);
    controls.openrouterBudgetInput.value = "25";
    await autoLoadOpenrouter();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
    await lastSpec().start();
    expect(bridge.start).toHaveBeenCalledWith(25);
  });

  it("starts without a budget when the field is no amount, and leaves no complaint", async () => {
    bridge.status.mockResolvedValue(STORED);
    controls.openrouterBudgetInput.value = "abc";
    await autoLoadOpenrouter();
    await lastSpec().start();
    expect(bridge.start).toHaveBeenCalledWith(null);
    expect(controls.openrouterBudgetInput.setCustomValidity).toHaveBeenLastCalledWith("");
  });

  it.each([
    ["no key", { hasKey: false, encryptionAvailable: true }],
    ["an unreadable status", { nonsense: 1 }],
  ])("does not start with %s", async (_name, status) => {
    bridge.status.mockResolvedValue(status);
    await autoLoadOpenrouter();
    expect(startTemplateCard).not.toHaveBeenCalled();
  });
});

wireOpenrouterControls();
const wiredSignals = vi.mocked(wireCardSignals).mock.calls[0];

describe("the form", () => {
  it("wires the card signals of the OpenRouter bridge", () => {
    expect(wiredSignals).toEqual(["openrouter", bridge]);
  });

  it("asks for an amount first and neither saves nor starts", async () => {
    controls.openrouterBudgetInput.value = "abc";
    controls.openrouterKeyInput.value = KEY;
    const event = await submit();
    expect(event.defaultPrevented).toBe(true);
    expect(controls.openrouterBudgetInput.reportValidity).toHaveBeenCalledTimes(1);
    expect(controls.openrouterBudgetInput.focus).toHaveBeenCalledTimes(1);
    expect(saveSettings).not.toHaveBeenCalled();
    expect(bridge.saveSecret).not.toHaveBeenCalled();
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("keeps the budget as soon as it is submitted, even when the card never starts", async () => {
    controls.openrouterBudgetInput.value = "25";
    await submit();
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("refuses a malformed key", async () => {
    for (const bad of [
      "sk-or-short",
      "sk-ant-oat01-aaaaaaaaaaaaaaaaaaaaaaaa",
      "has space sk-or-v1-aaaaaaaaaaaaaaaaaaaa",
    ]) {
      controls.openrouterKeyInput.value = bad;
      await submit();
    }
    expect(bridge.saveSecret).not.toHaveBeenCalled();
    expect(controls.openrouterKeyInput.reportValidity).toHaveBeenCalledTimes(3);
    expect(controls.openrouterKeyInput.focus).toHaveBeenCalledTimes(3);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("stores a new key (trimmed), forgets it in the field and starts the card with the budget", async () => {
    controls.openrouterBudgetInput.value = "25";
    controls.openrouterKeyInput.value = `  ${KEY}\n`;
    bridge.status.mockResolvedValue(STORED);
    await submit();
    expect(bridge.saveSecret).toHaveBeenCalledWith(KEY);
    expect(controls.openrouterKeyInput.value).toBe("");
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
    await lastSpec().start();
    expect(bridge.start).toHaveBeenCalledWith(25);
  });

  it("shows why the key could not be stored and does not start", async () => {
    controls.openrouterKeyInput.value = KEY;
    bridge.saveSecret.mockRejectedValue(new Error("encryption unavailable"));
    await submit();
    expect(controls.openrouterStatus.textContent).not.toBe("");
    expect(controls.openrouterKeyInput.value).toBe(KEY);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("starts with the key that is already stored", async () => {
    bridge.status.mockResolvedValue(STORED);
    await submit();
    expect(bridge.saveSecret).not.toHaveBeenCalled();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
    await lastSpec().start();
    expect(bridge.start).toHaveBeenCalledWith(null);
  });

  it("asks for a key when none is stored", async () => {
    await submit();
    expect(controls.openrouterStatus.textContent).not.toBe("");
    expect(controls.openrouterKeyInput.focus).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("clears the validity message while typing", () => {
    controls.openrouterBudgetInput.dispatchEvent(new Event("input"));
    controls.openrouterKeyInput.dispatchEvent(new Event("input"));
    expect(controls.openrouterBudgetInput.setCustomValidity).toHaveBeenCalledWith("");
    expect(controls.openrouterKeyInput.setCustomValidity).toHaveBeenCalledWith("");
  });

  it("removes the stored key", async () => {
    controls.openrouterClearKeyBtn.dispatchEvent(new Event("click"));
    await settle();
    const spec = vi.mocked(removeStoredSecret).mock.calls[0]![0];
    await spec.clear();
    expect(bridge.clearSecret).toHaveBeenCalledTimes(1);
    expect(spec.refresh).toBe(refreshOpenrouterStatus);
  });
});

describe("details of the OpenRouter form", () => {
  it("shows a hint for the key field while no key is stored", async () => {
    await refreshOpenrouterStatus();
    expect(controls.openrouterKeyInput.placeholder).not.toBe("");
  });

  it("asks for a key when the key status cannot be read on submit", async () => {
    bridge.status.mockRejectedValue(new Error("no ipc"));
    await submit();
    expect(controls.openrouterStatus.textContent).not.toBe("");
    expect(controls.openrouterKeyInput.focus).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("marks a malformed key with a message and clears the mark for a good one", async () => {
    controls.openrouterKeyInput.value = "short";
    await submit();
    expect(controls.openrouterKeyInput.setCustomValidity).toHaveBeenLastCalledWith(
      expect.stringMatching(/\S/),
    );
    vi.clearAllMocks();
    bridge.status.mockResolvedValue(STORED);
    controls.openrouterKeyInput.value = KEY;
    await submit();
    expect(controls.openrouterKeyInput.setCustomValidity).toHaveBeenLastCalledWith("");
  });

  it("does not start the card when the key could not be stored, even if one is stored already", async () => {
    controls.openrouterKeyInput.value = KEY;
    bridge.status.mockResolvedValue(STORED);
    bridge.saveSecret.mockRejectedValue(new Error("encryption unavailable"));
    await submit();
    expect(controls.openrouterStatus.textContent).toContain("encryption unavailable");
    expect(startTemplateCard).not.toHaveBeenCalled();
    expect(controls.openrouterKeyInput.value).toBe(KEY);
  });
});
