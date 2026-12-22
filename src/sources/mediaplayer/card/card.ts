/**
 * Renders the Media player card into the static template page.
 *
 * The page receives a validated card from the main process and writes every value with
 * textContent / attributes / style properties — never as HTML. The running time and the clock are
 * evaluated on a timer while a track is shown; the main process captures the page only when its
 * content actually changed.
 */

import { MEDIAPLAYER_TICK_MS } from "../intervals";
import { buildPlayerView } from "../view";
import type { PlayerView } from "../view";
import type { MediaplayerCard } from "../model";
import { createRenderNotifier, el, fitToDisplay, mountTickingCard } from "../../../sourcekit/card/runtime";

fitToDisplay();

const coverImage = el<HTMLImageElement>("cover-img");
const ambientImage = el<HTMLImageElement>("ambient-img");

/**
 * Show an image, or hide it when there is none. The source is only touched when it differs, so the
 * tick that runs every second does not decode the cover again.
 * @param image the image element
 * @param source the data URL, "" for none
 */
function showImage(image: HTMLImageElement, source: string): void {
  image.hidden = source === "";
  if ((image.getAttribute("src") ?? "") === source) return;
  if (source === "") image.removeAttribute("src");
  else image.src = source;
}

/**
 * Write one line of text and hide it when it is empty.
 * @param id the id of the element
 * @param text the text ("" hides the element)
 */
function showText(id: string, text: string): void {
  const element = el(id);
  element.textContent = text;
  element.hidden = text === "";
}

/**
 * Write the whole track card.
 * @param view the view model
 */
function showPlayer(view: PlayerView): void {
  el("message").hidden = true;
  el("player").hidden = false;
  el("player").dataset["state"] = view.status;

  el("badge-text").textContent = view.badgeText;
  showText("app", view.appText);
  el("clock").textContent = view.clockText;

  showImage(coverImage, view.cover);
  showImage(ambientImage, view.cover);
  el("cover-empty").hidden = view.cover !== "";
  el("title").textContent = view.title;
  showText("artist", view.artist);
  showText("album", view.album);
  el("album-pill").hidden = view.album === "";

  el("progress").hidden = !view.hasTimeline;
  el("elapsed").textContent = view.elapsedText;
  el("remaining").textContent = view.remainingText;
  el("total").textContent = view.totalText;
  el("bar-fill").style.width = view.progressText;
  el("bar-knob").style.left = view.progressText;
}

/**
 * Show a status/error card.
 * @param card the message card
 */
function showMessage(card: Extract<MediaplayerCard, { kind: "message" }>): void {
  el("message-title").textContent = card.title;
  el("message-detail").textContent = card.detail;
  el("message").hidden = false;
  el("player").hidden = true;
}

const notifyRendered = createRenderNotifier(600);

mountTickingCard<MediaplayerCard, Extract<MediaplayerCard, { kind: "message" }>, PlayerView>({
  tickMs: MEDIAPLAYER_TICK_MS,
  // The cover is decoded asynchronously; capturing before that would show a gap.
  notify: () => notifyRendered([coverImage, ambientImage].filter((image) => image.hasAttribute("src"))),
  isMessage: (card): card is Extract<MediaplayerCard, { kind: "message" }> => card.kind === "message",
  showMessage,
  buildView: buildPlayerView,
  showView: showPlayer,
});
