/**
 * Renders the Media player card into the static template page.
 *
 * The page receives a validated card from the main process and writes every value with
 * textContent / attributes / style properties — never as HTML. The running time and the clock are
 * evaluated on a timer while a track is shown; the main process captures the page only when its
 * content actually changed.
 */

import { MEDIAPLAYER_TICK_MS } from "../intervals";
import { buildPlayerRoundView, buildPlayerView } from "../view";
import type { PlayerRoundView, PlayerView } from "../view";
import type { MediaplayerCard } from "../model";
import { drawStrokes } from "../../../sourcekit/card/roundDraw";
import {
  createRenderNotifier,
  el,
  fitToDisplay,
  mountTickingCard,
  setRoundMessage,
} from "../../../sourcekit/card/runtime";

type PlayerLiveCard = Exclude<MediaplayerCard, { kind: "message" }>;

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
  setRoundMessage(false);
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
  liveCard = null;
  setRoundMessage(true);
  el("message-title").textContent = card.title;
  el("message-detail").textContent = card.detail;
  el("message").hidden = false;
  el("player").hidden = true;
}

const notifyRendered = createRenderNotifier(600);

const roundCoverImage = el<HTMLImageElement>("round-cover-img");

/** The live card on the screen; mountTickingCard keeps its own copy private, so a resize needs this one to redraw. */
let liveCard: PlayerLiveCard | null = null;

/**
 * All cover images with a source, for the decode wait of the notifier.
 * @returns the images whose src is set
 */
const covers = (): HTMLImageElement[] =>
  [coverImage, ambientImage, roundCoverImage].filter((image) => image.hasAttribute("src"));

window.addEventListener("resize", () => {
  // A shape change re-lays out the page: draw the present card again, in the new shape from the start.
  if (liveCard !== null) {
    if (document.documentElement.hasAttribute("data-round"))
      showRound(buildPlayerRoundView(liveCard, Date.now()));
    else showPlayer(buildPlayerView(liveCard, Date.now()));
  }
  notifyRendered(covers());
});

/**
 * Write the whole track card into the round page.
 * @param view the round view model
 */
function showRound(view: PlayerRoundView): void {
  setRoundMessage(false);
  drawStrokes(el("round-ring"), view.strokes);
  roundCoverImage.hidden = view.cover === "";
  if (view.cover === "") roundCoverImage.removeAttribute("src");
  else if (roundCoverImage.getAttribute("src") !== view.cover) roundCoverImage.src = view.cover;
  el("round-title").textContent = view.title;
  const artist = el("round-artist");
  artist.textContent = view.artist;
  artist.hidden = view.artist === "";
  el("round-time").textContent = view.timeText;
  // An SVG element has no `hidden` property, only the attribute.
  el("round-knob").toggleAttribute("hidden", view.knob === "");
  if (view.knob !== "") {
    const [x, y] = view.knob.split(" ");
    el("round-knob").setAttribute("cx", x ?? "");
    el("round-knob").setAttribute("cy", y ?? "");
  }
}

mountTickingCard<
  MediaplayerCard,
  Extract<MediaplayerCard, { kind: "message" }>,
  PlayerView | PlayerRoundView
>({
  tickMs: MEDIAPLAYER_TICK_MS,
  // The cover is decoded asynchronously; capturing before that would show a gap.
  notify: () => notifyRendered(covers()),
  isMessage: (card): card is Extract<MediaplayerCard, { kind: "message" }> => card.kind === "message",
  showMessage,
  buildView: (card, nowMs) => {
    liveCard = card;
    return document.documentElement.hasAttribute("data-round")
      ? buildPlayerRoundView(card, nowMs)
      : buildPlayerView(card, nowMs);
  },
  showView: (view) => {
    if (view.kind === "round") showRound(view);
    else showPlayer(view);
  },
});
