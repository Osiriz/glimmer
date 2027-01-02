import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CAPABILITIES } from "../../../src/shared/display/panelDriver";
import { DEFAULT_SETTINGS } from "../../../src/shared/settings";
import { SECRET_MODES } from "../../../src/sources/registry";
import { availableSources } from "../sources/sourceTable";
import { ownCard } from "../../../src/sources/customapi/testData";
import { buildState } from "./stateReport";
import type { StateDeps } from "./stateReport";

/**
 * Dependencies of a server with the given answers.
 * @param answers `<name>:status` → answer, or an Error to throw
 * @returns the dependencies
 */
function deps(answers: Record<string, unknown> = {}): StateDeps {
  return {
    version: "1.2.3",
    language: "de",
    target: "/dev/ttyACM0",
    display: {
      state: "connected",
      frameSize: () => ({ width: 320, height: 480 }),
      capabilities: { ...DEFAULT_CAPABILITIES, dimming: false },
      usb: false,
      retentionRemainingMs: 1500,
    },
    wallClock: () => 42,
    displayIds: () => null,
    settings: () => DEFAULT_SETTINGS,
    current: () => "clock",
    usableModes: async () => ["clock", "weather"],
    websiteRetrying: () => true,
    updates: () => ({ automatic: true, available: "1.3.0" }),
    invoke: vi.fn(async (channel: string) => {
      const answer = answers[channel];
      if (answer instanceof Error) throw answer;
      return answer;
    }),
    hostNetwork: false,
    galleryRoots: ["/data", "/media"],
    transfers: () => [],
  };
}

/** @returns the USB IDs of a cooler with a round panel */
const displayIds = () => ({ vendor: 0x1cbe, product: 0xa021 });

describe("buildState", () => {
  it("reports the display, the settings and which sources are set up", async () => {
    const state = await buildState(deps());
    expect(state).toMatchObject({
      version: "1.2.3",
      language: "de",
      display: {
        state: "connected",
        target: "/dev/ttyACM0",
        width: 320,
        height: 480,
        dimming: false,
        leds: false,
        partial: true,
        fullFrameBytes: 320 * 480 * 2 + 6,
        baud: 115200,
        retentionRemainingMs: 1500,
      },
      mode: "clock",
      websiteRetrying: true,
      updates: { automatic: true, available: "1.3.0" },
      settings: DEFAULT_SETTINGS,
      hostNetwork: false,
      galleryRoots: ["/data", "/media"],
      transfers: [],
      now: 42,
    });
    expect(state.modes.map((entry) => entry.mode)).toEqual(
      availableSources().filter((source) => source !== "customapi"),
    );
    expect(state.modes.filter((entry) => entry.usable).map((entry) => entry.mode)).toEqual([
      "clock",
      "weather",
    ]);
    expect(state.modes.some((entry) => entry.mode === "mediaplayer")).toBe(false);
  });

  it("lists every own card, and says which ones have an address", async () => {
    const customapiCards = [ownCard("main"), ownCard("00000001")];
    const status = {
      hasKey: true,
      encryptionAvailable: true,
      stored: ["00000001"],
      kept: [{ id: "main", name: "Solar", value: {} }],
      path: "/data",
    };
    const state = await buildState({
      ...deps({ "customapi:status": status }),
      settings: () => ({ ...DEFAULT_SETTINGS, customapiCards }),
      usableModes: async () => ["customapi:00000001"],
    });
    expect(state.modes.slice(-2)).toEqual([
      { mode: "customapi:main", usable: false },
      { mode: "customapi:00000001", usable: true },
    ]);
    expect(state.secrets.customapi).toEqual({
      hasKey: true,
      encryptionAvailable: true,
      stored: ["00000001"],
      kept: [{ id: "main", name: "Solar" }],
    });
  });

  it("says to close the maker's software while a recognised display is not open, the corners only when it is", async () => {
    const base = deps();
    const display = { ...base.display, capabilities: { ...DEFAULT_CAPABILITIES, round: true as const } };
    const failed = await buildState({ ...base, displayIds, display: { ...display, state: "error" } });
    expect(failed.display).toMatchObject({ makerSoftware: true, round: false });
    const connected = await buildState({ ...base, displayIds, display });
    expect(connected.display).toMatchObject({ makerSoftware: true, round: true });
    expect((await buildState(base)).display.makerSoftware).toBe(false);
  });

  it("names no speed for a display without a serial port", async () => {
    const base = deps();
    const state = await buildState({ ...base, display: { ...base.display, usb: true } });
    expect(state.display.baud).toBeNull();
  });

  it("names the options the server does not offer", async () => {
    expect((await buildState(deps())).unavailable).toEqual({
      appUseWindowColors: "windowsAccentColor",
      mediaplayerPriority: "windowsMediaSessions",
    });
  });

  it("asks every source with a secret, and reports two booleans, never the secret", async () => {
    const answers = Object.fromEntries(
      SECRET_MODES.map((mode) => [
        `${mode}:status`,
        { hasKey: mode === "steam", encryptionAvailable: true, key: "s3cr3t-value" },
      ]),
    );
    const state = await buildState(deps(answers));
    expect(Object.keys(state.secrets)).toEqual([...SECRET_MODES]);
    expect(state.secrets.steam).toEqual({ hasKey: true, encryptionAvailable: true });
    expect(state.secrets.lhm).toEqual({ hasKey: false, encryptionAvailable: true });
    expect(JSON.stringify(state)).not.toContain("s3cr3t-value");
  });

  it("counts a source that cannot answer as having no secret", async () => {
    const state = await buildState(
      deps({ "steam:status": new Error("no handler"), "discord:status": "nonsense" }),
    );
    expect(state.secrets.steam).toEqual({ hasKey: false, encryptionAvailable: false });
    expect(state.secrets.discord).toEqual({ hasKey: false, encryptionAvailable: false });
  });
});
