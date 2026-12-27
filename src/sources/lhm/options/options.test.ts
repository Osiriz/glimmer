import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls, bridge, form, app } = vi.hoisted(() => {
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
      lhmAppColorsCheckbox: new FakeControl(),
      lhmClearLoginBtn: new FakeControl(),
      lhmHistoryCheckbox: new FakeControl(),
      lhmForm: new FakeControl(),
      lhmHostInput: new FakeControl(),
      lhmHue2Range: new FakeControl(),
      lhmHueRange: new FakeControl(),
      lhmLoadBtn: new FakeControl(),
      lhmPasswordInput: new FakeControl(),
      lhmPortInput: new FakeControl(),
      lhmStatus: new FakeControl(),
      lhmThemeSelect: new FakeControl(),
      lhmUserInput: new FakeControl(),
    },
    bridge: {
      status: vi.fn(),
      saveSecret: vi.fn(),
      clearSecret: vi.fn(),
      start: vi.fn(),
      setStyle: vi.fn(),
      setLayout: vi.fn(),
      setHistory: vi.fn(),
    },
    form: {
      origin: vi.fn((): string | null => "http://localhost:8085"),
      port: vi.fn(() => 8085),
      followsApp: vi.fn(() => false),
      syncColors: vi.fn(),
    },
    // The colours of the app: what the window shows, and who asked to hear about changes.
    app: {
      style: { primary: 150, secondary: 60 },
      listeners: [] as Array<(style: { primary: number; secondary: number }, cycleStep: boolean) => void>,
    },
  };
});

vi.mock("./elements", () => controls);
vi.mock("./bridge", () => ({ lhm: bridge }));
vi.mock("../../../renderer/elements", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../sourcekit/options/templateCard", () => ({
  startTemplateCard: vi.fn(() => Promise.resolve()),
  wireCardSignals: vi.fn(),
}));
vi.mock("../../../renderer/settings", () => ({ saveSettings: vi.fn() }));
vi.mock("./cards", () => ({ wireLhmCards: vi.fn() }));
vi.mock("./form", () => ({
  lhmColors: {
    controls: {
      hueRange: controls.lhmHueRange,
      hue2Range: controls.lhmHue2Range,
      themeSelect: controls.lhmThemeSelect,
      appColorsCheckbox: controls.lhmAppColorsCheckbox,
    },
    shown: vi.fn(() => ({ hue: 10, hue2: 40, theme: "light" })),
    followsApp: form.followsApp,
    sync: form.syncColors,
    paint: vi.fn(),
  },
  lhmOrigin: form.origin,
  readLhmPort: form.port,
  updateLhmLoginHint: vi.fn(),
}));
vi.mock("../../../renderer/appThemeForm", () => ({
  readAppStyle: vi.fn(() => app.style),
  onAppStyleChange: vi.fn(
    (listener: (style: { primary: number; secondary: number }, cycleStep: boolean) => void) => {
      app.listeners.push(listener);
    },
  ),
}));

import { logger } from "../../../renderer/elements";
import { autoLoadLhm, loadLhm, parseLhmEndpoint, refreshLhmStatus, wireLhmControls } from "./options";
import { lhmColors, updateLhmLoginHint } from "./form";
import { saveSettings } from "../../../renderer/settings";
import { state } from "../../../renderer/state";
import { startTemplateCard, wireCardSignals } from "../../../sourcekit/options/templateCard";
import { lhmState } from "./state";

const ENDPOINT = { host: "localhost", port: 8085 };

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
  controls.lhmForm.dispatchEvent(event);
  await settle();
  return event;
}

// Wire the controls once; the listeners stay for every test.
wireLhmControls();
const signalWiring = [...vi.mocked(wireCardSignals).mock.calls];

beforeEach(() => {
  vi.clearAllMocks();
  controls.lhmHostInput.value = " localhost ";
  controls.lhmPortInput.value = "8085";
  controls.lhmUserInput.value = "";
  controls.lhmPasswordInput.value = "";
  controls.lhmClearLoginBtn.hidden = false;
  form.origin.mockReturnValue("http://localhost:8085");
  form.port.mockReturnValue(8085);
  bridge.status.mockResolvedValue({ hasKey: false, encryptionAvailable: true });
  bridge.saveSecret.mockResolvedValue(undefined);
  bridge.clearSecret.mockResolvedValue(undefined);
  Object.assign(state, { screenMode: "test", activeView: null });
  Object.assign(lhmState, { configured: false });
});

describe("refreshLhmStatus", () => {
  it("shows a stored login", async () => {
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    expect(await refreshLhmStatus()).toEqual({ hasKey: true, encryptionAvailable: true });
    expect(controls.lhmClearLoginBtn.hidden).toBe(false);
    expect(controls.lhmUserInput.placeholder).not.toBe("");
    expect(controls.lhmPasswordInput.placeholder).not.toBe("");
  });

  it("shows that no login is stored", async () => {
    await refreshLhmStatus();
    expect(controls.lhmClearLoginBtn.hidden).toBe(true);
  });

  it("returns null and warns when the status cannot be read or is malformed", async () => {
    bridge.status.mockRejectedValue(new Error("no ipc"));
    expect(await refreshLhmStatus()).toBeNull();
    bridge.status.mockResolvedValue({ nonsense: 1 });
    expect(await refreshLhmStatus()).toBeNull();
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });
});

describe("parseLhmEndpoint", () => {
  it("returns host and port and clears the complaints", () => {
    expect(parseLhmEndpoint()).toEqual(ENDPOINT);
    expect(controls.lhmHostInput.setCustomValidity).toHaveBeenCalledWith("");
    expect(controls.lhmPortInput.setCustomValidity).toHaveBeenCalledWith("");
  });

  it("blames the port for an empty or out-of-range port", () => {
    form.origin.mockReturnValue(null);
    for (const text of ["", "70000"]) {
      vi.clearAllMocks();
      controls.lhmPortInput.value = text;
      expect(parseLhmEndpoint()).toBeNull();
      expect(controls.lhmPortInput.setCustomValidity).toHaveBeenLastCalledWith(expect.stringMatching(/\S/));
      expect(controls.lhmHostInput.setCustomValidity).toHaveBeenLastCalledWith("");
    }
  });

  it("blames the host when the port is fine", () => {
    form.origin.mockReturnValue(null);
    expect(parseLhmEndpoint()).toBeNull();
    expect(controls.lhmHostInput.setCustomValidity).toHaveBeenLastCalledWith(expect.stringMatching(/\S/));
  });
});

describe("loadLhm", () => {
  it("starts the card with host, port, colours and cards and marks the source as set up", async () => {
    await loadLhm(ENDPOINT);
    expect(lastSpec()).toMatchObject({ mode: "lhm", bridge });
    lhmState.layout = ["drives", "cpu"];
    lhmState.history = true;
    await lastSpec().start();
    expect(bridge.start).toHaveBeenCalledWith("localhost", 8085, 10, 40, "light", ["drives", "cpu"], true);
    lastSpec().onStarted?.();
    expect(lhmState.configured).toBe(true);
    lastSpec().setStatus("hello");
    expect(controls.lhmStatus.textContent).toBe("hello");
  });
});

describe("autoLoadLhm", () => {
  it("does not start a source that was never loaded", async () => {
    await autoLoadLhm();
    expect(bridge.status).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("starts a source that was loaded before", async () => {
    lhmState.configured = true;
    await autoLoadLhm();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("stays quiet with an unusable endpoint", async () => {
    lhmState.configured = true;
    form.origin.mockReturnValue(null);
    await autoLoadLhm();
    expect(startTemplateCard).not.toHaveBeenCalled();
    expect(controls.lhmHostInput.setCustomValidity).toHaveBeenLastCalledWith("");
    expect(controls.lhmPortInput.setCustomValidity).toHaveBeenLastCalledWith("");
  });
});

describe("the form", () => {
  it("starts the card without a login", async () => {
    const event = await submit();
    expect(event.defaultPrevented).toBe(true);
    expect(bridge.saveSecret).not.toHaveBeenCalled();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("refuses an unusable endpoint", async () => {
    form.origin.mockReturnValue(null);
    await submit();
    expect(controls.lhmHostInput.reportValidity).toHaveBeenCalled();
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("stores a new login, clears the fields, then starts", async () => {
    controls.lhmUserInput.value = " admin ";
    controls.lhmPasswordInput.value = "p w";
    await submit();
    expect(bridge.saveSecret).toHaveBeenCalledWith("admin", "p w");
    expect(controls.lhmUserInput.value).toBe("");
    expect(controls.lhmPasswordInput.value).toBe("");
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("asks for a user name and a password when one of them is missing or invalid", async () => {
    controls.lhmPasswordInput.value = "pw";
    await submit();
    expect(controls.lhmUserInput.reportValidity).toHaveBeenCalled();
    controls.lhmUserInput.value = "ad:min";
    await submit();
    expect(controls.lhmUserInput.reportValidity).toHaveBeenCalledTimes(2);
    controls.lhmUserInput.value = "admin";
    controls.lhmPasswordInput.value = "";
    await submit();
    expect(controls.lhmPasswordInput.reportValidity).toHaveBeenCalled();
    expect(bridge.saveSecret).not.toHaveBeenCalled();
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("shows why the login could not be stored and does not start", async () => {
    controls.lhmUserInput.value = "admin";
    controls.lhmPasswordInput.value = "pw";
    bridge.saveSecret.mockRejectedValue(new Error("no encryption"));
    await submit();
    expect(controls.lhmStatus.textContent).not.toBe("");
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("clears complaints while typing and updates the login hint", () => {
    for (const input of [
      controls.lhmHostInput,
      controls.lhmPortInput,
      controls.lhmUserInput,
      controls.lhmPasswordInput,
    ]) {
      input.dispatchEvent(new Event("input"));
      expect(input.setCustomValidity).toHaveBeenCalledWith("");
    }
    expect(updateLhmLoginHint).toHaveBeenCalledTimes(1);
  });
});

describe("removing the login", () => {
  it("deletes the login and restarts a running card", async () => {
    Object.assign(state, { screenMode: "lhm", activeView: "lhm" });
    controls.lhmClearLoginBtn.dispatchEvent(new Event("click"));
    await settle();
    expect(bridge.clearSecret).toHaveBeenCalledTimes(1);
    expect(controls.lhmStatus.textContent).not.toBe("");
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("does not start a card that is not shown, and reports a failure", async () => {
    bridge.clearSecret.mockRejectedValue(new Error("disk"));
    controls.lhmClearLoginBtn.dispatchEvent(new Event("click"));
    await settle();
    expect(controls.lhmStatus.textContent).not.toBe("");
    expect(bridge.status).toHaveBeenCalled();
    expect(startTemplateCard).not.toHaveBeenCalled();

    Object.assign(state, { screenMode: "lhm", activeView: "lhm" });
    form.origin.mockReturnValue(null);
    bridge.clearSecret.mockResolvedValue(undefined);
    controls.lhmClearLoginBtn.dispatchEvent(new Event("click"));
    await settle();
    expect(startTemplateCard).not.toHaveBeenCalled();
  });
});

describe("the colours", () => {
  it("previews while dragging and recolours the card on release", () => {
    controls.lhmHueRange.dispatchEvent(new Event("input"));
    expect(lhmColors.paint).toHaveBeenCalledTimes(1);
    expect(bridge.setStyle).not.toHaveBeenCalled();
    controls.lhmHueRange.dispatchEvent(new Event("change"));
    expect(bridge.setStyle).toHaveBeenCalledWith(10, 40, "light");
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("does the same for the secondary colour", () => {
    controls.lhmHue2Range.dispatchEvent(new Event("input"));
    expect(lhmColors.paint).toHaveBeenCalledTimes(1);
    expect(bridge.setStyle).not.toHaveBeenCalled();
    controls.lhmHue2Range.dispatchEvent(new Event("change"));
    expect(bridge.setStyle).toHaveBeenCalledWith(10, 40, "light");
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("recolours the card when the theme changes", () => {
    controls.lhmThemeSelect.dispatchEvent(new Event("change"));
    expect(lhmColors.paint).toHaveBeenCalledTimes(1);
    expect(bridge.setStyle).toHaveBeenCalledTimes(1);
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("wires the card signals", () => {
    expect(signalWiring).toEqual([["lhm", bridge]]);
  });
});

describe("the history switch", () => {
  it("turns the history on or off in the running card and saves the choice", () => {
    for (const checked of [true, false]) {
      Object.assign(controls.lhmHistoryCheckbox, { checked });
      controls.lhmHistoryCheckbox.dispatchEvent(new Event("change"));
      expect(lhmState.history).toBe(checked);
      expect(bridge.setHistory).toHaveBeenLastCalledWith(checked);
    }
    expect(bridge.setHistory).toHaveBeenCalledTimes(2);
    expect(saveSettings).toHaveBeenCalledTimes(2);
  });
});

describe("the colour of the app", () => {
  it("ticking or clearing the box shows the matching colour and recolours the card", () => {
    controls.lhmAppColorsCheckbox.dispatchEvent(new Event("change"));
    expect(form.syncColors).toHaveBeenCalledWith(app.style);
    expect(bridge.setStyle).toHaveBeenCalledWith(10, 40, "light");
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("follows a change of the app colours while the box is ticked", () => {
    form.followsApp.mockReturnValue(true);
    const changed = { primary: 1, secondary: 2 };
    for (const listener of app.listeners) listener(changed, false);
    expect(form.syncColors).toHaveBeenCalledWith(changed);
    expect(bridge.setStyle).toHaveBeenCalledWith(10, 40, "light");
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("recolours the card on a step of the colour cycle without saving", () => {
    form.followsApp.mockReturnValue(true);
    const changed = { primary: 1, secondary: 2 };
    for (const listener of app.listeners) listener(changed, true);
    expect(form.syncColors).toHaveBeenCalledWith(changed);
    expect(bridge.setStyle).toHaveBeenCalledWith(10, 40, "light");
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("ignores a change of the app colours while the box is cleared", () => {
    form.followsApp.mockReturnValue(false);
    for (const listener of app.listeners) listener({ primary: 1, secondary: 2 }, false);
    expect(form.syncColors).not.toHaveBeenCalled();
    expect(bridge.setStyle).not.toHaveBeenCalled();
    expect(saveSettings).not.toHaveBeenCalled();
  });
});

describe("details of the form checks", () => {
  it("offers a hint in both login fields when no login is stored", async () => {
    await refreshLhmStatus();
    const emptyUser = controls.lhmUserInput.placeholder;
    const emptyPassword = controls.lhmPasswordInput.placeholder;
    expect(emptyUser).not.toBe("");
    expect(emptyPassword).not.toBe("");
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    await refreshLhmStatus();
    expect(controls.lhmUserInput.placeholder).not.toBe(emptyUser);
    expect(controls.lhmPasswordInput.placeholder).not.toBe(emptyPassword);
  });

  it.each(["", "   "])("blames the port, not the host, for the blank port %j", (text) => {
    // A blank port reads as the number 0, which the port reader may well agree with.
    form.origin.mockReturnValue(null);
    form.port.mockReturnValue(0);
    controls.lhmPortInput.value = text;
    expect(parseLhmEndpoint()).toBeNull();
    expect(controls.lhmPortInput.setCustomValidity).toHaveBeenLastCalledWith(expect.stringMatching(/\S/));
    expect(controls.lhmHostInput.setCustomValidity).toHaveBeenLastCalledWith("");
  });

  it("marks the port field too when the endpoint is refused", async () => {
    form.origin.mockReturnValue(null);
    await submit();
    expect(controls.lhmPortInput.reportValidity).toHaveBeenCalled();
  });

  it("clears the earlier complaints of the login fields when the login is fine", async () => {
    controls.lhmUserInput.value = "admin";
    controls.lhmPasswordInput.value = "pw";
    await submit();
    expect(controls.lhmUserInput.setCustomValidity).toHaveBeenLastCalledWith("");
    expect(controls.lhmPasswordInput.setCustomValidity).toHaveBeenLastCalledWith("");
  });

  it("complains about the user name, marks the field and puts the cursor there", async () => {
    controls.lhmUserInput.value = "ad:min";
    controls.lhmPasswordInput.value = "pw";
    await submit();
    expect(controls.lhmUserInput.setCustomValidity).not.toHaveBeenLastCalledWith("");
    expect(controls.lhmUserInput.focus).toHaveBeenCalledTimes(1);
    expect(controls.lhmPasswordInput.focus).not.toHaveBeenCalled();
  });

  it("complains about the password, marks the field and puts the cursor there", async () => {
    controls.lhmUserInput.value = "admin";
    controls.lhmPasswordInput.value = "";
    await submit();
    expect(controls.lhmPasswordInput.setCustomValidity).not.toHaveBeenLastCalledWith("");
    expect(controls.lhmPasswordInput.focus).toHaveBeenCalledTimes(1);
    expect(controls.lhmUserInput.focus).not.toHaveBeenCalled();
  });
});

describe("restarting the card after the login was removed", () => {
  it.each([
    { title: "another source is shown", mode: "test", loaded: true },
    { title: "the card is not loaded", mode: "lhm", loaded: false },
  ])("does nothing when $title", async ({ mode, loaded }) => {
    Object.assign(state, { screenMode: mode, activeView: loaded ? mode : null });
    controls.lhmClearLoginBtn.dispatchEvent(new Event("click"));
    await settle();
    expect(bridge.clearSecret).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });
});
