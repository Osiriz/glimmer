import { describe, expect, it } from "vitest";
import type { CardStyle } from "../../shared/appearance/cardStyle";
import { cardPalette } from "../cardPalette";
import { createCardColors } from "./cardColors";

const DEFAULTS: CardStyle = { hue: 132, hue2: 5, theme: "dark" };
const OWN: CardStyle = { hue: 7, hue2: 40, theme: "light" };
const APP = { primary: 150, secondary: 60 };

/**
 * The colours of a form with fake controls.
 * @returns the controls and the colours
 */
function setup() {
  const controls = {
    hueRange: Object.assign(new EventTarget(), { value: "21", disabled: false }),
    hue2Range: Object.assign(new EventTarget(), { value: "150", disabled: false }),
    themeSelect: Object.assign(new EventTarget(), { value: "dark" }),
    appColorsCheckbox: Object.assign(new EventTarget(), { checked: false }),
    swatch: { style: { background: "" } },
    swatch2: { style: { background: "" } },
  };
  const colors = createCardColors(controls, DEFAULTS);
  /**
   * What the swatches show.
   * @returns the two colours
   */
  const swatches = () => [controls.swatch.style.background, controls.swatch2.style.background];
  return { controls, colors, swatches };
}

/**
 * The colours the swatches should show for a look.
 * @param style the look
 * @returns the two colours
 */
function accents(style: CardStyle): string[] {
  const palette = cardPalette(style);
  return [palette["--accent"], palette["--accent-2"]];
}

describe("shown", () => {
  it("reads the sliders and the theme", () => {
    expect(setup().colors.shown()).toEqual({ hue: 21, hue2: 150, theme: "dark" });
  });

  it("takes the default of the card for each unreadable value", () => {
    const { controls, colors } = setup();
    controls.hueRange.value = "999";
    expect(colors.shown()).toEqual({ hue: DEFAULTS.hue, hue2: 150, theme: "dark" });
    controls.hue2Range.value = "x";
    controls.themeSelect.value = "neon";
    expect(colors.shown()).toEqual(DEFAULTS);
  });
});

describe("paint", () => {
  it("shows the accent colours of the picked look in the swatches", () => {
    const { colors, swatches } = setup();
    colors.paint();
    expect(swatches()).toEqual(accents({ hue: 21, hue2: 150, theme: "dark" }));
  });
});

describe("show", () => {
  it("shows the user's own colours and leaves the sliders free", () => {
    const { controls, colors, swatches } = setup();
    colors.show(OWN, false, APP);
    expect(colors.shown()).toEqual(OWN);
    expect(colors.followsApp()).toBe(false);
    expect([controls.hueRange.disabled, controls.hue2Range.disabled]).toEqual([false, false]);
    expect(swatches()).toEqual(accents(OWN));
    controls.hueRange.value = "99";
    expect(colors.saved()).toEqual({ ...OWN, hue: 99 });
  });

  it("shows the colours of the app, locks the sliders and keeps the own colours for saving", () => {
    const { controls, colors, swatches } = setup();
    colors.show(OWN, true, APP);
    const shown = { hue: APP.primary, hue2: APP.secondary, theme: OWN.theme };
    expect(colors.shown()).toEqual(shown);
    expect(colors.followsApp()).toBe(true);
    expect([controls.hueRange.disabled, controls.hue2Range.disabled]).toEqual([true, true]);
    expect(swatches()).toEqual(accents(shown));
    expect(colors.saved()).toEqual(OWN);
    controls.themeSelect.value = "dark";
    expect(colors.saved()).toEqual({ ...OWN, theme: "dark" });
  });
});

describe("sync", () => {
  it("follows the app while the box is ticked and brings the own colours back when it is not", () => {
    const { controls, colors } = setup();
    colors.show(OWN, false, APP);
    controls.appColorsCheckbox.checked = true;
    colors.sync(APP);
    expect(colors.shown()).toMatchObject({ hue: APP.primary, hue2: APP.secondary });
    colors.sync({ primary: 1, secondary: 2 });
    expect(colors.shown()).toMatchObject({ hue: 1, hue2: 2 });
    controls.appColorsCheckbox.checked = false;
    colors.sync({ primary: 1, secondary: 2 });
    expect(colors.shown()).toEqual(OWN);
    expect([controls.hueRange.disabled, controls.hue2Range.disabled]).toEqual([false, false]);
  });
});
