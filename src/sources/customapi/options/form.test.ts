import { beforeEach, describe, expect, it, vi } from "vitest";

interface FakeOption {
  value: string;
  textContent: string;
}

const { controls, screenModeSelect } = vi.hoisted(() => {
  const select = { value: "" };
  return {
    screenModeSelect: select,
    controls: {
      customapiAppColorsCheckbox: { checked: false },
      customapiHueRange: { value: "", disabled: false },
      customapiHue2Range: { value: "", disabled: false },
      customapiThemeSelect: { value: "" },
      customapiSwatch: { style: { background: "" } },
      customapiSwatch2: { style: { background: "" } },
      customapiStatus: { textContent: "" },
      ownCardNewBtn: { disabled: false },
      ownCardsGroup: {
        hidden: false,
        options: [] as FakeOption[],
        // Like the browser: a select loses its choice with the option.
        replaceChildren(...options: FakeOption[]) {
          this.options = options;
          select.value = "";
        },
      },
    },
  };
});

vi.mock("./elements", () => controls);
vi.mock("../../../renderer/elements", () => ({ screenModeSelect }));
vi.mock("../../../renderer/appThemeForm", () => ({ readAppStyle: () => ({ primary: 150, secondary: 60 }) }));

import { OWN_CARDS_MAX } from "../ownCards";
import { ownCard } from "../testData";
import {
  customapiColors,
  listOwnCards,
  readCustomapiSettings,
  showCustomapiSettings,
  showOwnCard,
} from "./form";
import { customapiState } from "./state";

const SOLAR = ownCard("main", "Solar", { hue: 5, hue2: 6, theme: "light" });
const HEATING = ownCard("00000001", "Heating", { hue: 7, hue2: 8, useAppColors: false });

beforeEach(() => {
  vi.stubGlobal("document", { createElement: () => ({ value: "", textContent: "" }) });
  screenModeSelect.value = "";
  showCustomapiSettings({ customapiCards: [SOLAR, HEATING] });
});

describe("the dropdown", () => {
  it("lists the cards by name and keeps the choice", () => {
    screenModeSelect.value = "customapi:main";
    listOwnCards();
    expect(controls.ownCardsGroup.options.map(({ value, textContent }) => [value, textContent])).toEqual([
      ["customapi:main", "Solar"],
      ["customapi:00000001", "Heating"],
    ]);
    expect(screenModeSelect.value).toBe("customapi:main");
    expect([controls.ownCardsGroup.hidden, controls.ownCardNewBtn.disabled]).toEqual([false, false]);
  });

  it("has no group without cards and no new card beyond the limit", () => {
    showCustomapiSettings({ customapiCards: [] });
    expect(controls.ownCardsGroup.hidden).toBe(true);
    const customapiCards = Array.from({ length: OWN_CARDS_MAX }, (_, index) => ownCard(`0000000${index}`));
    showCustomapiSettings({ customapiCards });
    expect(controls.ownCardNewBtn.disabled).toBe(true);
  });
});

describe("the colours in the form", () => {
  it("are those of the chosen card, or of the app for one that follows it", () => {
    showOwnCard("customapi:main");
    expect(customapiColors.shown()).toEqual({ hue: 150, hue2: 60, theme: "light" });
    showOwnCard("customapi:00000001");
    expect(customapiColors.shown()).toEqual({ hue: 7, hue2: 8, theme: HEATING.theme });
    expect(readCustomapiSettings()).toEqual({ customapiCards: [SOLAR, HEATING] });
  });

  it("go into the card they were changed for, also when another one is chosen then", () => {
    showOwnCard("customapi:00000001");
    controls.customapiHueRange.value = "99";
    controls.customapiThemeSelect.value = "light";
    // Shown again, nothing is taken back.
    showOwnCard("customapi:00000001");
    showOwnCard("customapi:main");
    showOwnCard("clock");
    expect(readCustomapiSettings()).toEqual({
      customapiCards: [SOLAR, { ...HEATING, hue: 99, theme: "light" }],
    });
    expect(customapiState.inForm).toBeNull();
  });

  it("are saved while their card is still the chosen one", () => {
    showOwnCard("customapi:00000001");
    controls.customapiHueRange.value = "99";
    expect(readCustomapiSettings()).toEqual({ customapiCards: [SOLAR, { ...HEATING, hue: 99 }] });
  });

  it("come with an empty status line, as the old one was about another card", () => {
    controls.customapiStatus.textContent = "problem";
    showOwnCard("customapi:main");
    expect(controls.customapiStatus.textContent).toBe("");
  });
});
