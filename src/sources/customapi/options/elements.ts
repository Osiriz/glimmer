/** The form of an own card (options.html), and what is above the dropdown for all of them (index.html). */

import { mustGet } from "../../../renderer/dom";

export const ownCardsGroup = mustGet("own-cards", HTMLOptGroupElement);
export const ownCardNewBtn = mustGet("own-card-new", HTMLButtonElement);
export const ownCardsKept = mustGet("own-cards-kept", HTMLUListElement);
export const customapiForm = mustGet("customapi-form", HTMLFormElement);
export const customapiEditBtn = mustGet("customapi-edit", HTMLButtonElement);
export const customapiThemeSelect = mustGet("customapi-theme", HTMLSelectElement);
export const customapiAppColorsCheckbox = mustGet("customapi-app-colors", HTMLInputElement);
export const customapiHueRange = mustGet("customapi-hue", HTMLInputElement);
export const customapiSwatch = mustGet("customapi-swatch", HTMLSpanElement);
export const customapiHue2Range = mustGet("customapi-hue2", HTMLInputElement);
export const customapiSwatch2 = mustGet("customapi-swatch2", HTMLSpanElement);
export const customapiRoundField = mustGet("customapi-round-field", HTMLDivElement);
export const customapiRoundSection = mustGet("customapi-round-section", HTMLSelectElement);
export const customapiLoadBtn = mustGet("customapi-load", HTMLButtonElement);
export const customapiStatus = mustGet("customapi-status", HTMLParagraphElement);
