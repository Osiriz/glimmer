/**
 * The own cards in the dropdown and the colours of the chosen one in the form: reading and showing them. Kept
 * apart from options.ts so the settings module can use it without an import cycle (options.ts saves the settings).
 */

import { readAppStyle } from "../../../renderer/appThemeForm";
import { screenModeSelect } from "../../../renderer/elements";
import { createCardColors } from "../../../sourcekit/options/cardColors";
import { CUSTOMAPI_DEFAULT_STYLE } from "../model";
import type { CustomapiSettings } from "../settings";
import { cardOf, OWN_CARDS_MAX, ownNames } from "../ownCards";
import type { OwnCard } from "../ownCards";
import { sectionLabel } from "../form/roundSection";
import {
  customapiAppColorsCheckbox,
  customapiHue2Range,
  customapiHueRange,
  customapiRoundField,
  customapiRoundSection,
  customapiStatus,
  customapiSwatch,
  customapiSwatch2,
  customapiThemeSelect,
  ownCardNewBtn,
  ownCardsGroup,
} from "./elements";
import { customapiState } from "./state";

/** The colours of the form. */
export const customapiColors = createCardColors(
  {
    hueRange: customapiHueRange,
    hue2Range: customapiHue2Range,
    themeSelect: customapiThemeSelect,
    appColorsCheckbox: customapiAppColorsCheckbox,
    swatch: customapiSwatch,
    swatch2: customapiSwatch2,
  },
  CUSTOMAPI_DEFAULT_STYLE,
);

/** The section of the card in the form that a round display shows. */
let shownSection = 0;

/** Take the colours of the form into the card they belong to. */
function keepColors(): void {
  const { hue, hue2, theme } = customapiColors.saved();
  const useAppColors = customapiColors.followsApp();
  customapiState.cards = customapiState.cards.map((card) =>
    card.id === customapiState.inForm
      ? { ...card, hue, hue2, theme, useAppColors, roundSection: shownSection }
      : card,
  );
}

/** Offer to set up a card as long as there is room for one. */
export function offerNewCard(): void {
  const { cards, kept } = customapiState;
  ownCardNewBtn.disabled = cards.length + kept.length >= OWN_CARDS_MAX;
}

/** List the cards in the dropdown; the chosen source stays chosen. */
export function listOwnCards(): void {
  const chosen = screenModeSelect.value;
  ownCardsGroup.replaceChildren(
    ...ownNames(customapiState.cards).map(({ mode, name }) => {
      const option = document.createElement("option");
      option.value = mode;
      option.textContent = name;
      return option;
    }),
  );
  ownCardsGroup.hidden = customapiState.cards.length === 0;
  offerNewCard();
  screenModeSelect.value = chosen;
}

/**
 * Fill the dropdown with the sections of the card in the form, and show it only with more than one.
 * @param card the card in the form, if the mode is one
 */
function showRoundSection(card: OwnCard | undefined): void {
  const sections = card?.setup.cards ?? [];
  customapiRoundSection.replaceChildren(
    ...sections.map((section, index) => {
      const option = document.createElement("option");
      option.value = String(index);
      option.textContent = sectionLabel(section, index);
      return option;
    }),
  );
  customapiRoundSection.value = String(Math.min(shownSection, Math.max(sections.length - 1, 0)));
  customapiRoundField.hidden = sections.length < 2;
}

/**
 * Take the picked section of the form into the card it belongs to.
 */
export function changeRoundSection(): void {
  shownSection = Number(customapiRoundSection.value);
  keepColors();
}

/**
 * The section of the card in the form that a round display shows.
 * @returns the section
 */
export function shownRoundSection(): number {
  return shownSection;
}

/**
 * Show the colours of the chosen card in the form.
 * @param mode the content mode
 */
export function showOwnCard(mode: string): void {
  const card = cardOf(customapiState.cards, mode);
  if (card?.id === customapiState.inForm) {
    showRoundSection(card);
    return;
  }
  keepColors();
  customapiState.inForm = card?.id ?? null;
  shownSection = card?.roundSection ?? 0;
  customapiStatus.textContent = "";
  if (card) customapiColors.show(card, card.useAppColors, readAppStyle());
  showRoundSection(card);
}

/**
 * Read the settings from the form.
 * @returns the settings to save: the user's own colours, also while the ones of the app are shown
 */
export function readCustomapiSettings(): CustomapiSettings {
  keepColors();
  return { customapiCards: [...customapiState.cards] };
}

/**
 * Show saved settings: the cards are listed, and the form waits for one to be chosen.
 * @param saved the saved settings
 */
export function showCustomapiSettings(saved: CustomapiSettings): void {
  customapiState.cards = saved.customapiCards;
  customapiState.inForm = null;
  listOwnCards();
}
