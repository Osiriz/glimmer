/**
 * The labels of the sections of a card, for the dropdown that picks the one a round display shows.
 */

import { t } from "../../../shared/i18n/translate";

/**
 * The label of a section: its title, or the number of the card while it has none.
 * @param section the section
 * @param index its position in the card
 * @returns the label
 */
export function sectionLabel(section: { title: string }, index: number): string {
  return section.title.trim() !== "" ? section.title : t("customapi.cardNumber", { number: index + 1 });
}
