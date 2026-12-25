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
      adguardhomeClearLoginBtn: new FakeControl(),
      adguardhomeForm: new FakeControl(),
      adguardhomeUrlInput: new FakeControl(),
      adguardhomeUserInput: new FakeControl(),
      adguardhomePasswordInput: new FakeControl(),
      adguardhomeLoadBtn: new FakeControl(),
      adguardhomeStatus: new FakeControl(),
    },
    bridge: { status: vi.fn(), saveSecret: vi.fn(), clearSecret: vi.fn(), start: vi.fn() },
  };
});

vi.mock("./elements", () => controls);
vi.mock("./bridge", () => ({ adguardhome: bridge }));
vi.mock("../../../renderer/elements", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../sourcekit/options/templateCard", () => ({
  startTemplateCard: vi.fn(() => Promise.resolve()),
  wireCardSignals: vi.fn(),
}));
vi.mock("./loginHint", () => ({ updateAdguardhomeLoginHint: vi.fn() }));
vi.mock("../../../renderer/settings", () => ({ saveSettings: vi.fn() }));

import { logger } from "../../../renderer/elements";
import { saveSettings } from "../../../renderer/settings";
import { state } from "../../../renderer/state";
import { startTemplateCard, wireCardSignals } from "../../../sourcekit/options/templateCard";
import { updateAdguardhomeLoginHint } from "./loginHint";
import {
  autoLoadAdguardhome,
  loadAdguardhome,
  parseAdguardhomeUrl,
  refreshAdguardhomeStatus,
  wireAdguardhomeControls,
} from "./options";

const URL_TEXT = "192.168.1.2:3000";
const ORIGIN = "http://192.168.1.2:3000";
const STORED = { hasKey: true, encryptionAvailable: true };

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
  controls.adguardhomeForm.dispatchEvent(event);
  await settle();
  return event;
}

/** Press the button that removes the login. */
async function removeLogin(): Promise<void> {
  controls.adguardhomeClearLoginBtn.dispatchEvent(new Event("click"));
  await settle();
}

// Wire the controls once; the listeners stay for every test.
wireAdguardhomeControls();
const signalWiring = [...vi.mocked(wireCardSignals).mock.calls];

beforeEach(() => {
  vi.clearAllMocks();
  controls.adguardhomeUrlInput.value = URL_TEXT;
  controls.adguardhomeUserInput.value = "";
  controls.adguardhomePasswordInput.value = "";
  controls.adguardhomeStatus.textContent = "";
  bridge.status.mockResolvedValue({ hasKey: false, encryptionAvailable: true });
  bridge.saveSecret.mockResolvedValue(undefined);
  bridge.clearSecret.mockResolvedValue(undefined);
  Object.assign(state, { screenMode: "test", websiteLoaded: false });
});

describe("refreshAdguardhomeStatus", () => {
  it("shows in the form whether a login is stored", async () => {
    const hints = () => [
      controls.adguardhomeUserInput.placeholder,
      controls.adguardhomePasswordInput.placeholder,
    ];
    await refreshAdguardhomeStatus();
    expect(controls.adguardhomeClearLoginBtn.hidden).toBe(true);
    const empty = hints();
    bridge.status.mockResolvedValue(STORED);
    expect(await refreshAdguardhomeStatus()).toEqual(STORED);
    expect(controls.adguardhomeClearLoginBtn.hidden).toBe(false);
    for (const [index, hint] of hints().entries()) {
      expect(hint).not.toBe("");
      expect(empty[index]).not.toBe("");
      expect(hint).not.toBe(empty[index]);
    }
  });

  it("returns null and warns when the status cannot be read", async () => {
    bridge.status.mockRejectedValueOnce(new Error("no ipc"));
    expect(await refreshAdguardhomeStatus()).toBeNull();
    bridge.status.mockResolvedValueOnce({ nonsense: 1 });
    expect(await refreshAdguardhomeStatus()).toBeNull();
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });
});

describe("parseAdguardhomeUrl", () => {
  it("returns the origin and clears the complaint, or complains", () => {
    expect(parseAdguardhomeUrl()).toBe(ORIGIN);
    expect(controls.adguardhomeUrlInput.setCustomValidity).toHaveBeenLastCalledWith("");
    controls.adguardhomeUrlInput.value = "ftp://x";
    expect(parseAdguardhomeUrl()).toBeNull();
    expect(controls.adguardhomeUrlInput.setCustomValidity).toHaveBeenLastCalledWith(
      expect.stringMatching(/\S/),
    );
  });
});

describe("starting the card", () => {
  it("opens the template for the origin", async () => {
    await loadAdguardhome(ORIGIN);
    expect(lastSpec()).toMatchObject({ mode: "adguardhome", bridge });
    expect(lastSpec().loadButton).toBe(controls.adguardhomeLoadBtn);
    await lastSpec().start();
    expect(bridge.start).toHaveBeenCalledWith(ORIGIN);
    lastSpec().setStatus("hello");
    expect(controls.adguardhomeStatus.textContent).toBe("hello");
  });

  it("happens by itself with a usable address, a login is not needed", async () => {
    await autoLoadAdguardhome();
    expect(bridge.status).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("does not happen without an address, and shows no complaint", async () => {
    controls.adguardhomeUrlInput.value = "";
    await autoLoadAdguardhome();
    expect(startTemplateCard).not.toHaveBeenCalled();
    expect(controls.adguardhomeUrlInput.setCustomValidity).toHaveBeenLastCalledWith("");
  });

  it("wires the card signals of its own bridge", () => {
    expect(signalWiring).toEqual([["adguardhome", bridge]]);
  });
});

describe("the form", () => {
  it("keeps the address and starts without a login", async () => {
    const event = await submit();
    expect(event.defaultPrevented).toBe(true);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(bridge.saveSecret).not.toHaveBeenCalled();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("asks for a usable address first", async () => {
    controls.adguardhomeUrlInput.value = "";
    await submit();
    expect(controls.adguardhomeUrlInput.reportValidity).toHaveBeenCalledTimes(1);
    expect(controls.adguardhomeUrlInput.focus).toHaveBeenCalledTimes(1);
    expect(saveSettings).not.toHaveBeenCalled();
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("stores a new login before the start and shows it as stored", async () => {
    controls.adguardhomeUserInput.value = "admin";
    controls.adguardhomePasswordInput.value = " p:w ";
    bridge.status.mockResolvedValue(STORED);
    await submit();
    expect(bridge.saveSecret).toHaveBeenCalledWith("admin", " p:w ");
    expect(controls.adguardhomePasswordInput.value).toBe("");
    expect(controls.adguardhomeClearLoginBtn.hidden).toBe(false);
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("does not start with half a login, and marks what is missing", async () => {
    controls.adguardhomeUserInput.value = "admin";
    await submit();
    expect(controls.adguardhomePasswordInput.setCustomValidity).toHaveBeenLastCalledWith(
      expect.stringMatching(/\S/),
    );
    controls.adguardhomeUserInput.value = "a:b";
    await submit();
    expect(controls.adguardhomeUserInput.setCustomValidity).toHaveBeenLastCalledWith(
      expect.stringMatching(/\S/),
    );
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("shows why the login could not be stored and does not start", async () => {
    controls.adguardhomeUserInput.value = "admin";
    controls.adguardhomePasswordInput.value = "pw";
    bridge.saveSecret.mockRejectedValue(new Error("encryption unavailable"));
    await submit();
    expect(controls.adguardhomeStatus.textContent).toContain("encryption unavailable");
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("clears complaints while typing and updates the plain-http warning", () => {
    const inputs = [
      controls.adguardhomeUrlInput,
      controls.adguardhomeUserInput,
      controls.adguardhomePasswordInput,
    ];
    for (const input of inputs) {
      input.dispatchEvent(new Event("input"));
      expect(input.setCustomValidity).toHaveBeenCalledWith("");
    }
    expect(updateAdguardhomeLoginHint).toHaveBeenCalledTimes(1);
  });
});

describe("removing the login", () => {
  it("restarts a card that is shown", async () => {
    Object.assign(state, { screenMode: "adguardhome", websiteLoaded: true });
    await removeLogin();
    expect(bridge.clearSecret).toHaveBeenCalledTimes(1);
    expect(controls.adguardhomeStatus.textContent).not.toBe("");
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it.each([
    { title: "another source is shown", screenMode: "test", websiteLoaded: true },
    { title: "the card is not loaded", screenMode: "adguardhome", websiteLoaded: false },
  ])("starts nothing when $title", async ({ screenMode, websiteLoaded }) => {
    Object.assign(state, { screenMode, websiteLoaded });
    await removeLogin();
    expect(bridge.status).toHaveBeenCalled();
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("shows why it could not be deleted", async () => {
    bridge.clearSecret.mockRejectedValue(new Error("disk"));
    await removeLogin();
    expect(controls.adguardhomeStatus.textContent).toContain("disk");
  });
});
