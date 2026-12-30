/**
 * The form of an own card: the button that opens the editor, and the colours. Thin DOM code: what is sent is in
 * `check.ts`, and the editor is the one of the Windows app (`src/sources/customapi/editor/`).
 */

import { t } from "../../../../src/shared/i18n/translate";
import { openCustomapiEditor } from "../../../../src/sources/customapi/editor/dialog";
import { editedCard } from "../../../../src/sources/customapi/editor/editedCard";
import { cardOf, NEW_CARD_LOOK, newCardId, ownMode } from "../../../../src/sources/customapi/ownCards";
import type { OwnCard, OwnCardLook } from "../../../../src/sources/customapi/ownCards";
import { mountKeptCards } from "../../../../src/sources/customapi/form/form";
import { sectionLabel } from "../../../../src/sources/customapi/form/roundSection";
import type { KeptName } from "../../../../src/sources/customapi/keptCards";
import { SampleAnswerSchema } from "../../../../src/sources/customapi/sample";
import type { Context } from "../../ui/context";
import { dropdown } from "../../../../src/sourcekit/form/controls";
import { button, el } from "../../../../src/sourcekit/form/dom";
import { themes } from "../../../../src/sourcekit/form/formParts";
import { byId } from "../../ui/dom";
import { failure, type FormKit, type SourceForm } from "../../ui/formKit";
import type { PageState } from "../../state";
import { afterExists, cardLook, savedCard } from "./check";

/** The id of the button that opens the editor. */
const OPEN_ID = "customapi-open";

/** The server is told this often that the editor is still open (it waits for a minute). */
const STILL_OPEN_MS = 20_000;

/**
 * Show the picture of the display: a copy of the one on the page.
 * @param place where it goes
 * @returns ends it
 */
function mountPicture(place: HTMLElement): () => void {
  const image = byId<HTMLImageElement>("preview");
  const canvas = el("canvas");
  place.append(canvas);
  const copy = (): void => {
    const { naturalWidth, naturalHeight } = image;
    if (naturalWidth === 0) return;
    canvas.width = naturalWidth;
    canvas.height = naturalHeight;
    canvas.getContext("2d")?.drawImage(image, 0, 0);
  };
  copy();
  image.addEventListener("load", copy);
  return () => image.removeEventListener("load", copy);
}

/**
 * The own cards the server cannot read.
 * @param state what the server said
 * @returns their ids and names
 */
export const keptCards = (state: PageState): readonly KeptName[] => state.secrets["customapi"]?.kept ?? [];

/**
 * Prepare the list of these cards.
 * @param ctx the shared parts of the page
 * @returns shows them
 */
export function keptCardList(ctx: Context): (kept: readonly KeptName[]) => void {
  const remove = async (id: string): Promise<string | null> => {
    const answer = await ctx.api.ownCard({ action: "remove", id });
    if (!answer.ok) return failure(answer.problem);
    await ctx.refresh();
    return null;
  };
  return mountKeptCards(byId("own-cards-kept"), remove, byId("own-card-new"));
}

/**
 * Open the editor.
 * @param ctx the shared parts of the page
 * @param card the card, undefined for a new one
 */
export function openOwnCard(ctx: Context, card?: OwnCard): void {
  let timer: ReturnType<typeof setInterval> | undefined;
  const cards = (): readonly OwnCard[] => ctx.state().settings.customapiCards;
  const stored = (): readonly string[] => ctx.state().secrets["customapi"]?.stored ?? [];
  const newId = (): string => newCardId([...cards(), ...keptCards(ctx.state())], stored());
  let id = card?.id ?? newId();
  let isNew = card === undefined;
  openCustomapiEditor({
    // Others can open this page: the server never asks itself.
    allowLoopback: false,
    ...editedCard(() => id, cards, stored),
    version: () => Promise.resolve(ctx.state().version),
    loadSample: async (connection, patterns) => {
      const answer = await ctx.api.call("customapi:sample", [id, connection, patterns]);
      if (!answer.ok) return failure(answer.problem);
      const sample = SampleAnswerSchema.safeParse(answer.value);
      return sample.success ? sample.data : failure({ kind: "other" });
    },
    save: async (setup, connection) => {
      const send = (): ReturnType<typeof ctx.api.ownCard> =>
        ctx.api.ownCard(savedCard(id, isNew, setup, connection));
      let answer = await send();
      if (!answer.ok && answer.problem.kind === "ownCardExists") {
        await ctx.refresh();
        const way = afterExists(cards(), id, setup.title, connection);
        if (way === "update") isNew = false;
        else if (way === "newId") id = newId();
        if (way !== null) answer = await send();
      }
      if (answer.ok) {
        if (isNew) ctx.choose(ownMode(id));
        isNew = false;
      }
      ctx.notify(ownMode(id), "", false);
      await ctx.refresh();
      return answer.ok
        ? { saved: true, problem: answer.value.startError }
        : { saved: false, problem: failure(answer.problem) };
    },
    remove: async () => {
      const answer = await ctx.api.ownCard({ action: "remove", id });
      if (!answer.ok) return failure(answer.problem);
      ctx.choose(null);
      await ctx.refresh();
      return null;
    },
    displaySize: () => ctx.state().display,
    mountPicture,
    onOpen: () => {
      void ctx.api.setEditor(true);
      timer = setInterval(() => void ctx.api.setEditor(true), STILL_OPEN_MS);
    },
    onClose: () => {
      clearInterval(timer);
      void ctx.api.setEditor(false);
      // Saving can build the form anew: then the button that had the focus before is gone.
      if (document.activeElement !== document.body) return;
      (document.getElementById(OPEN_ID) ?? byId("own-card-new")).focus();
    },
  });
}

/**
 * The theme, the colours and the section of an own card.
 * @param kit what the form is built with
 * @param look its look; it is changed
 * @param sections the sections of its setup
 * @returns the nodes
 */
function lookControls(
  kit: FormKit,
  look: { -readonly [K in keyof OwnCardLook]: OwnCardLook[K] },
  sections: readonly { title: string }[],
): HTMLElement[] {
  const theme = dropdown(t("common.theme"), themes(), look.theme, (value) => {
    look.theme = value;
    kit.touched();
  });
  const colors = { follow: look.useAppColors, primary: look.hue, secondary: look.hue2 };
  const colour = kit.colorControls(colors, ({ follow, primary, secondary }) => {
    Object.assign(look, { useAppColors: follow, hue: primary, hue2: secondary });
    kit.touched();
  });
  if (sections.length < 2) return [theme.root, ...colour];
  const section = dropdown(
    t("customapi.roundSection"),
    sections.map((one, index) => ({ value: index, text: sectionLabel(one, index) })),
    Math.min(look.roundSection, sections.length - 1),
    (value) => {
      look.roundSection = value;
      kit.touched();
    },
  );
  // Only while a round display is connected, like the field of the app.
  section.root.classList.add("round-hint");
  return [theme.root, ...colour, section.root];
}

/**
 * Build the form of an own card.
 * @param kit what it is built with
 * @returns the fields and what to send
 */
export function customapiForm(kit: FormKit): SourceForm {
  const { ctx, mode } = kit;
  // The editor saves on its own, and a form with changed colours is not built anew: the card is read each time.
  const card = (): OwnCard | undefined => cardOf(ctx.state().settings.customapiCards, mode);
  const { id = "", ...saved } = card() ?? {};
  const look = { ...NEW_CARD_LOOK, ...saved };
  const open = button(t("customapi.edit"), () => openOwnCard(ctx, card()), {
    class: "btn-primary btn-block",
  });
  open.id = OPEN_ID;
  return {
    nodes: [open, ...lookControls(kit, look, card()?.setup.cards ?? [])],
    check: () => ({ ok: true, patch: {}, secrets: [] }),
    send: () => ctx.api.ownCard(cardLook(id, look)),
  };
}
