/**
 * The display models the user can pick in the settings. "auto" leaves it to the identity of the device. The names stand in
 * the two pages (`src/renderer/index.html`, `server/web/index.html`); what a choice means is in `panelModels.ts`.
 */
export const DISPLAY_MODELS = [
  "auto",
  "turing-3.5",
  "xuanfang-3.5",
  "turing-2.1",
  "turing-5",
  "turing-8.8",
  "trofeo-6.86",
] as const;

/** One choice of the setting `displayModel`. */
export type DisplayModel = (typeof DISPLAY_MODELS)[number];

/** A model that is not "auto". */
export type NamedDisplayModel = Exclude<DisplayModel, "auto">;
