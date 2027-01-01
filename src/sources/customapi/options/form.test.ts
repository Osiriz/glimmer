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
      customapiRoundField: { hidden: false },
      customapiRoundSection: {
        value: "",
        options: [] as FakeOption[],
        replaceChildren(...options: FakeOption[]) {
          this.options = options;
          this.value = "";
        },
      },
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
import { ownCard, pathOf, valuesSetup } from "../testData";
import {
  changeRoundSection,
  customapiColors,
  listOwnCards,
  readCustomapiSettings,
  showCustomapiSettings,
  showOwnCard,
  shownRoundSection,
} from "./form";
import { customapiState } from "./state";

const SOLAR = ownCard("main", "Solar", { hue: 5, hue2: 6, theme: "light" });
const HEATING = ownCard("00000001", "Heating", { hue: 7, hue2: 8, useAppColors: false });

beforeEach(() => {
  vi.stubGlobal("document", {
    createElement: (tag: string) => (tag === "option" ? { value: "", textContent: "" } : undefined),
  });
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
    expect(readCustomapiSettings()).toEqual({
      customapiCards: [SOLAR, { ...HEATING, roundSection: 0 }],
    });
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
      customapiCards: [
        { ...SOLAR, roundSection: 0 },
        { ...HEATING, hue: 99, theme: "light", roundSection: 0 },
      ],
    });
    expect(customapiState.inForm).toBeNull();
  });

  it("are saved while their card is still the chosen one", () => {
    showOwnCard("customapi:00000001");
    controls.customapiHueRange.value = "99";
    expect(readCustomapiSettings()).toEqual({
      customapiCards: [SOLAR, { ...HEATING, hue: 99, roundSection: 0 }],
    });
  });

  it("come with an empty status line, as the old one was about another card", () => {
    controls.customapiStatus.textContent = "problem";
    showOwnCard("customapi:main");
    expect(controls.customapiStatus.textContent).toBe("");
  });
});

describe("the round section of the form", () => {
  const FIELD = { label: "Power", path: pathOf("power"), display: { kind: "text" } } as const;
  const ROOF_FIELD = { label: "Roof", path: pathOf("roof"), display: { kind: "text" } } as const;
  const SOLAR_SECTION = { type: "values" as const, title: "Solar", fields: [FIELD] };
  const ROOF_SECTION = { type: "values" as const, title: "Roof", fields: [ROOF_FIELD] };
  const TWO_SECTIONS = {
    ...ownCard("main", "Solar"),
    roundSection: 1,
    setup: { ...valuesSetup([FIELD]), cards: [SOLAR_SECTION, ROOF_SECTION] },
  };
  const ONE_SECTION = ownCard("00000001", "Heating");

  it("lists the sections of the chosen card and is shown with more than one", () => {
    showCustomapiSettings({ customapiCards: [TWO_SECTIONS, ONE_SECTION] });
    showOwnCard("customapi:main");
    expect(
      controls.customapiRoundSection.options.map(({ value, textContent }) => [value, textContent]),
    ).toEqual([
      ["0", "Solar"],
      ["1", "Roof"],
    ]);
    expect([controls.customapiRoundSection.value, controls.customapiRoundField.hidden]).toEqual(["1", false]);
    expect(shownRoundSection()).toBe(1);
  });

  it("stays away with a single section", () => {
    showOwnCard("customapi:00000001");
    expect(controls.customapiRoundField.hidden).toBe(true);
    expect(controls.customapiRoundSection.options).toEqual([{ value: "0", textContent: "Solar" }]);
  });

  it("takes the picked one into the card, and only into it", () => {
    showCustomapiSettings({ customapiCards: [TWO_SECTIONS, ONE_SECTION] });
    showOwnCard("customapi:main");
    controls.customapiRoundSection.value = "0";
    changeRoundSection();
    // At once, not only when the settings are read.
    expect(customapiState.cards[0]).toMatchObject({ roundSection: 0 });
    expect(readCustomapiSettings()).toEqual({
      customapiCards: [{ ...TWO_SECTIONS, roundSection: 0 }, ONE_SECTION],
    });
  });

  it("is listed anew after the editor saved the card, and keeps the picked one", () => {
    showCustomapiSettings({ customapiCards: [TWO_SECTIONS, ONE_SECTION] });
    showOwnCard("customapi:main");
    controls.customapiRoundSection.value = "1";
    changeRoundSection();
    // The editor save shows the same card again; its first section is renamed.
    const renamed = {
      ...TWO_SECTIONS,
      setup: {
        ...TWO_SECTIONS.setup,
        cards: [{ ...SOLAR_SECTION, title: "Wall box" }, ROOF_SECTION],
      },
    };
    customapiState.cards = [renamed, ONE_SECTION];
    showOwnCard("customapi:main");
    expect(controls.customapiRoundSection.options.map(({ textContent }) => textContent)).toEqual([
      "Wall box",
      "Roof",
    ]);
    expect(controls.customapiRoundSection.value).toBe("1");
  });

  it("falls back to the last section when the card lost the picked one", () => {
    showCustomapiSettings({ customapiCards: [{ ...TWO_SECTIONS, roundSection: 2 }, ONE_SECTION] });
    showOwnCard("customapi:main");
    expect(controls.customapiRoundSection.value).toBe("1");
  });

  it("shows nothing while no card of the source is chosen", () => {
    showOwnCard("clock");
    expect(controls.customapiRoundField.hidden).toBe(true);
    expect(shownRoundSection()).toBe(0);
  });
});

describe("the room for cards", () => {
  it("counts also those this version cannot read", () => {
    const customapiCards = Array.from({ length: OWN_CARDS_MAX - 1 }, (_, index) =>
      ownCard(`0000000${index}`),
    );
    customapiState.kept = [{ id: "0000000f", name: "" }];
    showCustomapiSettings({ customapiCards });
    expect(controls.ownCardNewBtn.disabled).toBe(true);
    customapiState.kept = [];
  });
});
