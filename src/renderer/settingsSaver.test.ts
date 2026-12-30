import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../shared/settings";
import type { AppSettings } from "../shared/settings";
import type { OwnCardOutcome } from "../sources/customapi/cardChange";
import { ownCard } from "../sources/customapi/testData";
import { SettingsSaver } from "./settingsSaver";
import type { SettingsPatch } from "./settingsSaver";

const SOLAR = ownCard("main", "Solar", { hue: 1 });
const HEATING = ownCard("00000001", "Heating");
const START: AppSettings = { ...DEFAULT_SETTINGS, customapiCards: [SOLAR, HEATING] };

const save = vi.fn((_patch: SettingsPatch) => Promise.resolve(true));
const saveLook = vi.fn((_card: object): Promise<OwnCardOutcome> => Promise.reject(new Error("not expected")));
const onSaved = vi.fn();
let saver: SettingsSaver;

/**
 * The main process saved a card.
 * @param cards the cards afterwards
 * @returns its answer
 */
const cardsSaved = (cards: AppSettings["customapiCards"]): OwnCardOutcome => ({
  ok: true,
  changed: ["customapiCards"],
  settings: { customapiCards: cards, screenMode: "customapi:main", switcherOrder: [] },
});

beforeEach(() => {
  vi.resetAllMocks();
  save.mockResolvedValue(true);
  saver = new SettingsSaver({ save, saveLook, onSaved });
  saver.start(START);
});

describe("SettingsSaver", () => {
  it("sends only what is different, and nothing twice", async () => {
    saver.save({ ...START, brightness: 20, screenMode: "rss" });
    await saver.idle();
    saver.save({ ...START, brightness: 20, screenMode: "rss" });
    await saver.idle();
    saver.save({ ...START, brightness: 21, screenMode: "rss" });
    await saver.idle();
    expect(save.mock.calls).toEqual([[{ brightness: 20, screenMode: "rss" }], [{ brightness: 21 }]]);
    expect(onSaved.mock.calls).toEqual([[true], [true], [true]]);
  });

  it("saves nothing before the window shows the settings", async () => {
    const early = new SettingsSaver({ save, saveLook, onSaved });
    early.took({ customapiCards: [], screenMode: "clock", switcherOrder: [] });
    early.save({ ...START, brightness: 20 });
    await early.idle();
    expect(save).not.toHaveBeenCalled();
    expect(early.start(START)).toBe(true);
    expect(saver.start(START)).toBe(false);
  });

  it("makes one call at a time; what changes meanwhile goes together with the next", async () => {
    const held: { answer?: (saved: boolean) => void } = {};
    save.mockImplementationOnce(() => new Promise((resolve) => (held.answer = resolve)));
    for (const brightness of [20, 21, 22]) saver.save({ ...START, brightness });
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    held.answer?.(true);
    await saver.idle();
    expect(save.mock.calls).toEqual([[{ brightness: 20 }], [{ brightness: 22 }]]);
  });

  it("sends what could not be saved with the next change", async () => {
    save.mockResolvedValueOnce(false);
    saver.save({ ...START, brightness: 20 });
    await saver.idle();
    const failure = new Error("no ipc");
    save.mockRejectedValueOnce(failure);
    saver.save({ ...START, brightness: 20, galleryCover: true });
    await saver.idle();
    saver.save({ ...START, brightness: 20, galleryCover: true, orientation: "landscape" });
    await saver.idle();
    expect(save).toHaveBeenLastCalledWith({ brightness: 20, galleryCover: true, orientation: "landscape" });
    expect(onSaved.mock.calls).toEqual([[false], [false, failure], [true]]);
  });

  it("sends the look of a card on its own, before the rest", async () => {
    const look = { hue: 9, hue2: 8, theme: "light", useAppColors: false, roundSection: 2 } as const;
    const blue = { ...SOLAR, ...look };
    saveLook.mockResolvedValueOnce(cardsSaved([blue, HEATING]));
    saver.save({ ...START, customapiCards: [blue, HEATING], screenMode: "clock" });
    await saver.idle();
    expect(saveLook.mock.calls).toEqual([[{ id: "main", ...look }]]);
    // Saving the colours selected the card; the window shows the clock.
    expect(save.mock.calls).toEqual([[{ screenMode: "clock" }]]);
    saver.save({ ...START, customapiCards: [blue, HEATING], screenMode: "clock" });
    await saver.idle();
    expect(saveLook).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("tries colours again that could not be saved, and saves the rest meanwhile", async () => {
    const wanted = { ...START, customapiCards: [{ ...SOLAR, hue: 9 }, HEATING], brightness: 20 };
    saveLook.mockResolvedValueOnce({ ok: false, error: "writeFailed", message: "" });
    saver.save(wanted);
    await saver.idle();
    expect(save).toHaveBeenCalledWith({ brightness: 20 });
    expect(onSaved).toHaveBeenLastCalledWith(false);
    saveLook.mockResolvedValueOnce(cardsSaved(wanted.customapiCards));
    saver.save({ ...wanted, screenMode: "customapi:main" });
    await saver.idle();
    expect(onSaved).toHaveBeenLastCalledWith(true);
    expect(saveLook).toHaveBeenCalledTimes(2);
  });

  it("does not send again what the main process saved with a card, nor a card it does not know", async () => {
    const roof = ownCard("00000002", "Roof");
    const list = {
      customapiCards: [HEATING, roof],
      screenMode: "customapi:00000002",
      switcherOrder: [],
    } as const;
    saver.save({ ...START, customapiCards: [...START.customapiCards, roof] });
    await saver.idle();
    saver.took({ ...list, customapiCards: [...list.customapiCards], switcherOrder: [] });
    saver.save({ ...START, ...list, customapiCards: [HEATING, roof], switcherOrder: [] });
    await saver.idle();
    expect(save).not.toHaveBeenCalled();
    expect(saveLook).not.toHaveBeenCalled();
  });
});
