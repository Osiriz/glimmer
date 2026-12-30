/**
 * The cards the user set up for own APIs. Each one is a content source of its own: it has a content mode, a name, an
 * address and colours. The id stays the same when the name changes, so the selection and the rotation keep the card.
 */

import * as z from "zod";
import { CardThemeSchema, HueSchema } from "../../shared/appearance/cardStyle";
import { t } from "../../shared/i18n/translate";
import { CUSTOMAPI_NAME_MAX_LENGTH } from "./constants";
import { CUSTOMAPI_DEFAULT_STYLE, CustomapiSetupSchema, fitsSettings, RoundSectionSchema } from "./model";
import type { CustomapiSetup } from "./model";

/** The most own cards. */
export const OWN_CARDS_MAX = 8;

/** The id of the card that a version with a single one had; the variable of the container sets its address. */
export const FIRST_CARD_ID = "main";

/** The id of an own card. */
export const OwnCardIdSchema = z.string().regex(/^(?:main|[0-9a-f]{8})$/);

/** What the content mode of every own card starts with. */
const MODE_PREFIX = "customapi:";

/** The content mode of an own card. */
export type OwnMode = `${typeof MODE_PREFIX}${string}`;

/**
 * Whether a content mode is that of an own card.
 * @param mode the content mode
 * @returns true for `customapi:<id>`
 */
export function isOwnMode(mode: string): mode is OwnMode {
  return mode.startsWith(MODE_PREFIX);
}

/** The content mode of an own card, checked. */
export const OwnModeSchema = z.custom<OwnMode>(
  (value) =>
    typeof value === "string" &&
    isOwnMode(value) &&
    OwnCardIdSchema.safeParse(value.slice(MODE_PREFIX.length)).success,
);

/** One own card. The address and the login are a secret, not a setting. */
export const OwnCardSchema = z.object({
  id: OwnCardIdSchema,
  // Its title is the name of the card, in the menus as on the display.
  setup: CustomapiSetupSchema.refine((setup) => setup.title.trim() !== "" && fitsSettings(setup)),
  hue: HueSchema,
  hue2: HueSchema,
  theme: CardThemeSchema,
  // Whether the card takes the colours of the app. The sliders keep its own colours meanwhile.
  useAppColors: z.boolean(),
  // The section of the card that a round display shows.
  roundSection: RoundSectionSchema.default(0),
});
export type OwnCard = z.infer<typeof OwnCardSchema>;

/** The look of an own card. */
export type OwnCardLook = Pick<OwnCard, "hue" | "hue2" | "theme" | "useAppColors" | "roundSection">;

/** The look of a new card. */
export const NEW_CARD_LOOK: OwnCardLook = { ...CUSTOMAPI_DEFAULT_STYLE, useAppColors: true, roundSection: 0 };

/** The saved cards: an id twice is refused. */
export const OwnCardsSchema = z
  .array(OwnCardSchema)
  .max(OWN_CARDS_MAX)
  .refine((cards) => new Set(cards.map(({ id }) => id)).size === cards.length);

/** The saved cards when they are read: a damaged one is dropped, the others stay. */
export const SavedOwnCardsSchema = z.array(OwnCardSchema.nullable().catch(null)).transform((cards) =>
  cards
    .filter((card) => card !== null)
    .filter((card, index, all) => all.findIndex(({ id }) => id === card.id) === index)
    .slice(0, OWN_CARDS_MAX),
);

/** The name of an own card, for the menus. */
export const OwnNameSchema = z.object({ mode: OwnModeSchema, name: z.string().max(200) });
export type OwnName = z.infer<typeof OwnNameSchema>;

/**
 * The content mode of a card.
 * @param id its id
 * @returns the mode
 */
export function ownMode(id: string): OwnMode {
  return `${MODE_PREFIX}${id}`;
}

/**
 * The content modes of the cards.
 * @param cards the cards
 * @returns the modes, in order
 */
export function ownModes(cards: readonly Pick<OwnCard, "id">[]): OwnMode[] {
  return cards.map(({ id }) => ownMode(id));
}

/**
 * The content modes of the cards that can be started: those with a stored address.
 * @param cards the cards
 * @param stored the ids an address is stored for
 * @returns the modes, in order
 */
export function startableModes(cards: readonly Pick<OwnCard, "id">[], stored: readonly string[]): OwnMode[] {
  return ownModes(cards.filter(({ id }) => stored.includes(id)));
}

/**
 * The names of the cards.
 * @param cards the cards
 * @returns the name per mode, in order
 */
export function ownNames(cards: readonly OwnCard[]): OwnName[] {
  return cards.map(({ id, setup }) => ({ mode: ownMode(id), name: setup.title }));
}

/**
 * The card of a content mode.
 * @param cards the cards
 * @param mode the mode
 * @returns the card, undefined for another source and a card that is gone
 */
export function cardOf(cards: readonly OwnCard[], mode: string | null): OwnCard | undefined {
  return cards.find(({ id }) => ownMode(id) === mode);
}

/**
 * The id of a new card.
 * @param cards the cards there are, also the ones this version cannot read
 * @param stored the ids an address is stored for
 * @returns the id of an address that is waiting for its card (the container can bring one), else a new one
 */
export function newCardId(cards: readonly Pick<OwnCard, "id">[], stored: readonly string[]): string {
  const isFree = (id: string): boolean => cards.every((card) => card.id !== id);
  if (stored.includes(FIRST_CARD_ID) && isFree(FIRST_CARD_ID)) return FIRST_CARD_ID;
  for (;;) {
    // Not randomUUID: the page of the server is often opened without https, where it does not exist.
    const bytes = crypto.getRandomValues(new Uint8Array(4));
    const id = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    if (isFree(id)) return id;
  }
}

/**
 * A name as it is compared.
 * @param name the name
 * @returns it without the spaces around it, in lower case
 */
const plain = (name: string): string => name.trim().toLowerCase();

/** Why a name cannot be taken. */
export type NameProblem = "nameMissing" | "nameTaken";

/**
 * Check the name of a card: it tells the cards apart in the menus.
 * @param name the name
 * @param others the names of the other cards
 * @returns what is wrong, null when it is fine
 */
export function nameProblem(name: string, others: readonly string[]): NameProblem | null {
  if (plain(name) === "") return "nameMissing";
  return others.some((other) => plain(other) === plain(name)) ? "nameTaken" : null;
}

/**
 * A name that no other card has.
 * @param name the wanted name
 * @param others the names of the other cards
 * @returns the name, with a number when it is taken
 */
export function freeName(name: string, others: readonly string[]): string {
  let free = name;
  for (let count = 2; nameProblem(free, others) === "nameTaken"; count += 1) {
    const number = ` (${count})`;
    free = name.trim().slice(0, CUSTOMAPI_NAME_MAX_LENGTH - number.length) + number;
  }
  return free;
}

/**
 * Put a card into the list: in place of the one with its id, else at the end.
 * @param cards the cards
 * @param card the card
 * @returns the new list
 */
export function withCard(cards: readonly OwnCard[], card: OwnCard): OwnCard[] {
  return cards.some(({ id }) => id === card.id)
    ? cards.map((each) => (each.id === card.id ? card : each))
    : [...cards, card];
}

/**
 * A card with what the editor hands over; its colours stay.
 * @param cards the cards
 * @param id the id of the card
 * @param setup what it shows
 * @returns the card, one that is not in the list with the look of a new one
 */
export function cardWithSetup(cards: readonly OwnCard[], id: string, setup: CustomapiSetup): OwnCard {
  return { ...(cards.find((card) => card.id === id) ?? NEW_CARD_LOOK), id, setup };
}

/** The fields of a version with a single card. */
const OldFieldsSchema = z.object({
  customapiSetup: CustomapiSetupSchema.nullable().catch(null),
  customapiHue: HueSchema.catch(NEW_CARD_LOOK.hue),
  customapiHue2: HueSchema.catch(NEW_CARD_LOOK.hue2),
  customapiTheme: CardThemeSchema.catch(NEW_CARD_LOOK.theme),
  customapiUseAppColors: z.boolean().catch(NEW_CARD_LOOK.useAppColors),
});

/**
 * The only card of an older version.
 * @param raw the saved settings, unvalidated
 * @returns the card, null when none was set up
 */
function oldCard(raw: object): OwnCard | null {
  const old = OldFieldsSchema.parse(raw);
  const setup: CustomapiSetup | null = old.customapiSetup;
  if (setup === null) return null;
  return {
    id: FIRST_CARD_ID,
    setup: { ...setup, title: setup.title.trim() || t("mode.customapi") },
    hue: old.customapiHue,
    hue2: old.customapiHue2,
    theme: old.customapiTheme,
    useAppColors: old.customapiUseAppColors,
    roundSection: 0,
  };
}

/**
 * Turn the settings of a version with a single card into those of today: the card keeps its colours and its place in
 * the selection and the rotation.
 * @param raw the saved settings, unvalidated
 * @returns the settings to read, the same ones when there is nothing to do
 */
export function withOwnCards(raw: object): object {
  if ("customapiCards" in raw || !("customapiSetup" in raw)) return raw;
  const card = oldCard(raw);
  const values: Readonly<Record<string, unknown>> = { ...raw };
  const { screenMode, switcherOrder } = values;
  const mode = card === null ? null : ownMode(card.id);
  return {
    ...values,
    customapiCards: card === null ? [] : [card],
    ...(screenMode === "customapi" ? { screenMode: mode ?? "clock" } : {}),
    ...(Array.isArray(switcherOrder)
      ? {
          switcherOrder: switcherOrder
            .map((entry: unknown) => (entry === "customapi" ? mode : entry))
            .filter((entry) => entry !== null),
        }
      : {}),
  };
}
