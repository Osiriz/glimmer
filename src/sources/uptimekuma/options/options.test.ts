import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls, bridge, colors } = vi.hoisted(() => {
  /** Minimal stand-in for a DOM control that can fire events. */
  class FakeControl extends EventTarget {
    value = "";
    textContent = "";
    focus = vi.fn();
    reportValidity = vi.fn();
    setCustomValidity = vi.fn();
  }
  return {
    controls: {
      uptimekumaForm: new FakeControl(),
      uptimekumaUrlInput: new FakeControl(),
      uptimekumaLoadBtn: new FakeControl(),
      uptimekumaStatus: new FakeControl(),
    },
    bridge: { start: vi.fn(), setStyle: vi.fn() },
    colors: { shown: () => ({ hue: 10, hue2: 40, theme: "light" }) },
  };
});

vi.mock("./elements", () => controls);
vi.mock("./bridge", () => ({ uptimekuma: bridge }));
vi.mock("./form", () => ({ uptimekumaColors: colors }));
vi.mock("../../../sourcekit/options/templateCard", () => ({
  startTemplateCard: vi.fn(() => Promise.resolve()),
  wireCardSignals: vi.fn(),
}));
vi.mock("../../../sourcekit/options/cardColorsWiring", () => ({ wireCardColors: vi.fn() }));

import { wireCardColors } from "../../../sourcekit/options/cardColorsWiring";
import { startTemplateCard, wireCardSignals } from "../../../sourcekit/options/templateCard";
import { autoLoadUptimekuma, loadUptimekuma, parseUptimekumaUrl, wireUptimekumaControls } from "./options";

const URL_TEXT = "192.168.1.10:3001/status/home";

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
async function submit(): Promise<Event> {
  const event = new Event("submit", { cancelable: true });
  controls.uptimekumaForm.dispatchEvent(event);
  await new Promise((resolve) => setTimeout(resolve, 0));
  return event;
}

// Wire the controls once; the listeners stay for every test.
wireUptimekumaControls();
const signalWiring = [...vi.mocked(wireCardSignals).mock.calls];
const colorWiring = [...vi.mocked(wireCardColors).mock.calls];

beforeEach(() => {
  vi.clearAllMocks();
  controls.uptimekumaUrlInput.value = ` ${URL_TEXT} `;
  controls.uptimekumaStatus.textContent = "";
});

describe("wireUptimekumaControls", () => {
  it("connects the card signals and the colours to its own bridge", () => {
    expect(signalWiring).toEqual([["uptimekuma", bridge]]);
    expect(colorWiring).toEqual([[colors, bridge]]);
  });

  it("clears the complaint while typing", () => {
    controls.uptimekumaUrlInput.dispatchEvent(new Event("input"));
    expect(controls.uptimekumaUrlInput.setCustomValidity).toHaveBeenLastCalledWith("");
  });
});

describe("parseUptimekumaUrl", () => {
  it("returns the address as typed and clears the complaint", () => {
    expect(parseUptimekumaUrl()).toBe(URL_TEXT);
    expect(controls.uptimekumaUrlInput.setCustomValidity).toHaveBeenLastCalledWith("");
  });

  it.each(["", "ftp://x", "http://u:p@kuma.example/status/home", "http://kuma.example/dashboard"])(
    "complains about %j",
    (text) => {
      controls.uptimekumaUrlInput.value = text;
      expect(parseUptimekumaUrl()).toBeNull();
      expect(controls.uptimekumaUrlInput.setCustomValidity).toHaveBeenLastCalledWith(
        expect.stringMatching(/\S/),
      );
    },
  );
});

describe("starting the card", () => {
  it("opens the template with the address and the shown colours", async () => {
    await loadUptimekuma(URL_TEXT);
    expect(lastSpec()).toMatchObject({ mode: "uptimekuma", bridge });
    expect(lastSpec().loadButton).toBe(controls.uptimekumaLoadBtn);
    await lastSpec().start();
    expect(bridge.start).toHaveBeenCalledWith(URL_TEXT, 10, 40, "light");
    lastSpec().setStatus("hello");
    expect(controls.uptimekumaStatus.textContent).toBe("hello");
  });

  it("happens by itself with a usable address", async () => {
    await autoLoadUptimekuma();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("does not happen without an address, and shows no complaint", async () => {
    controls.uptimekumaUrlInput.value = "";
    await autoLoadUptimekuma();
    expect(startTemplateCard).not.toHaveBeenCalled();
    expect(controls.uptimekumaUrlInput.setCustomValidity).toHaveBeenLastCalledWith("");
  });

  it("happens on submit", async () => {
    const event = await submit();
    expect(event.defaultPrevented).toBe(true);
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
    expect(controls.uptimekumaUrlInput.reportValidity).not.toHaveBeenCalled();
  });

  it("asks for a usable address first", async () => {
    controls.uptimekumaUrlInput.value = "ftp://x";
    const event = await submit();
    expect(event.defaultPrevented).toBe(true);
    expect(controls.uptimekumaUrlInput.reportValidity).toHaveBeenCalledTimes(1);
    expect(controls.uptimekumaUrlInput.focus).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });
});
