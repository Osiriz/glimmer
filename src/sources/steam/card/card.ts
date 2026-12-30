/**
 * Renders the Steam profile card into the static template page.
 *
 * All dynamic strings (profile and friend names, game titles) are third-party
 * data and are only ever written with textContent / data-URL image sources —
 * never as HTML.
 */

import { isLowUprightPage } from "../../../shared/display/displayScale";
import { formatInteger } from "../../../sourcekit/format";
import { drawStrokes } from "../../../sourcekit/card/roundDraw";
import { formatHours, isOnline, personaStateLabel, FRIENDS_SINGLE_COLUMN_MAX } from "../format";
import type { FriendEntry, ProfileCard, SteamCard } from "../model";
import {
  childElements,
  createRenderNotifier,
  el,
  fitToDisplay,
  hideOverflow,
  ROW_SIZES,
  setRoundMessage,
} from "../../../sourcekit/card/runtime";
import type { SteamRoundView } from "../view";
import { buildSteamRoundView } from "../view";

type Tone = "online" | "ingame" | "away" | "offline";

/**
 * Colour tone of a persona state.
 * @param state the Steam persona state
 * @param playing whether the user is in a game
 * @returns the tone used by the CSS
 */
function toneOf(state: number, playing: boolean): Tone {
  if (playing) return "ingame";
  if (!isOnline(state)) return "offline";
  return state === 1 ? "online" : "away";
}

/** Images whose source was set during the current render (decoded before the frame is captured). */
let imagesToDecode: HTMLImageElement[] = [];

/** The profile on the screen, null while a message is shown. */
let current: ProfileCard | null = null;
/** The round view last drawn, so the same card is not drawn again. */
let lastRound: SteamRoundView | null = null;

/**
 * A copy of a template of the page.
 * @param id the id of the template
 * @returns the element
 */
function copyOf(id: string): HTMLElement {
  const copy = el<HTMLTemplateElement>(id).content.firstElementChild?.cloneNode(true);
  if (!(copy instanceof HTMLElement)) throw new Error(`Template #${id} is empty.`);
  return copy;
}

/**
 * A part of a template.
 * @param parent the element made from it
 * @param selector the class of the part
 * @returns the part
 */
function part(parent: HTMLElement, selector: string): HTMLElement {
  const found = parent.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`Template part ${selector} is missing.`);
  return found;
}

/**
 * Set or clear an image source (data URL).
 * @param img the image element
 * @param src the data URL, or "" for none
 */
function setImage(img: HTMLImageElement, src: string): void {
  if (src) {
    img.src = src;
    imagesToDecode.push(img);
  } else img.removeAttribute("src");
}

/**
 * Build one friend row.
 * @param friend the friend entry
 * @returns the list item
 */
function friendRow(friend: FriendEntry): HTMLLIElement {
  const tone = toneOf(friend.state, friend.game !== null);
  const li = document.createElement("li");
  li.className = "friend";
  li.dataset["tone"] = tone;

  const avatar = document.createElement("img");
  avatar.className = "friend-avatar";
  avatar.alt = "";
  setImage(avatar, friend.avatar);

  const name = document.createElement("span");
  name.className = "friend-name";
  name.textContent = friend.name;
  const sub = document.createElement("span");
  sub.className = "friend-sub";
  sub.textContent = friend.game ?? personaStateLabel(friend.state);
  const text = document.createElement("div");
  text.className = "friend-text";
  text.append(name, sub);

  li.append(avatar, text);
  return li;
}

/** The biggest rows get a second column only from this list width on (layout px): else most names would be cut. */
const XL_COLUMNS_WIDTH = 350;

/** Friends that fit every layout without looking. */
const ALWAYS_FITTING = 8;

/**
 * Fit the friends into their list: two columns for more than a few. A display larger than the 3.5" takes the
 * biggest rows that show all friends, in one column if they fit that way.
 */
function fitFriends(): void {
  const list = el("friends");
  const many = list.children.length > FRIENDS_SINGLE_COLUMN_MAX ? "2" : "1";
  const largest = ROW_SIZES.indexOf(getComputedStyle(list).getPropertyValue("--largest").trim());
  // So few always fit, except on a low upright page. Not measuring them also leaves the rasterising of their
  // pictures as it was.
  const low = isLowUprightPage(window.innerWidth, window.innerHeight);
  if (largest < 0 && list.children.length <= ALWAYS_FITTING && !low) {
    list.dataset["size"] = "s";
    list.dataset["columns"] = many;
    for (const row of list.children) if (row instanceof HTMLElement) row.hidden = false;
    return;
  }
  const bigger = largest < 0 ? [] : ROW_SIZES.slice(largest);
  const tries: [size: string, columns: string][] = [
    ...bigger.flatMap((size): [string, string][] => [
      [size, "1"],
      [size, "2"],
    ]),
    ["s", many],
  ];
  const rows = childElements(list);
  for (const [size, columns] of tries) {
    if (size === "xl" && columns === "2" && list.clientWidth < XL_COLUMNS_WIDTH) continue;
    list.dataset["size"] = size;
    list.dataset["columns"] = columns;
    list.dataset["full"] = "false";
    const fits = hideOverflow(list, rows);
    list.dataset["full"] = String(!fits);
    if (fits) return;
  }
}

/**
 * Show a status/error card.
 * @param card the message card
 */
function showMessage(card: Extract<SteamCard, { kind: "message" }>): void {
  current = null;
  lastRound = null;
  setRoundMessage(true);
  el("message-title").textContent = card.title;
  el("message-detail").textContent = card.detail;
  el("message").hidden = false;
  el("profile").hidden = true;
}

/**
 * Show the profile card.
 * @param card the profile card
 */
function showProfile(card: ProfileCard): void {
  current = card;
  lastRound = null;
  setRoundMessage(false);
  el("message").hidden = true;
  el("profile").hidden = false;

  setImage(el<HTMLImageElement>("avatar"), card.avatar);
  el("name").textContent = card.name;
  const tone = toneOf(card.state, card.currentGame !== null);
  el("state-dot").dataset["tone"] = tone;
  el("state-text").parentElement?.setAttribute("data-tone", tone);
  el("state-text").textContent = card.currentGame
    ? `Playing ${card.currentGame}`
    : personaStateLabel(card.state);

  el("level").textContent = String(card.level);
  el("xp-text").textContent = `${formatInteger(card.xpInto)} / ${formatInteger(card.xpSpan)} XP`;
  const fraction = card.xpSpan > 0 ? Math.min(1, card.xpInto / card.xpSpan) : 0;
  el("xp-fill").style.width = `${Math.round(fraction * 100)}%`;

  el("recent-hours").textContent = formatHours(card.minutesLast2Weeks);
  el("games-owned").textContent = formatInteger(card.gamesOwned);

  el("friends-count").textContent =
    `${formatInteger(card.friendsOnline)} / ${formatInteger(card.friendsTotal)}`;
  el("friends").replaceChildren(...card.friends.map(friendRow));
  // Without rows the empty list would push the note to the bottom of the panel.
  el("friends").hidden = card.friends.length === 0;
  el("friends-empty").hidden = card.friends.length > 0;

  const favorite = card.favorite;
  el("favorite").hidden = favorite === null;
  if (favorite) {
    setImage(el<HTMLImageElement>("favorite-img"), favorite.cover);
    el("favorite-fallback").textContent = favorite.name;
    el("favorite-name").textContent = favorite.name;
    el("favorite-hours").textContent = formatHours(favorite.minutes);
  }
  // Last: the room of the list depends on everything around it.
  fitFriends();
}

/**
 * One friend row of the round list.
 * @param friend the friend of the round view
 * @returns the list item
 */
function roundFriend(friend: SteamRoundView["friends"][number]): HTMLElement {
  const row = copyOf("round-friend");
  row.dataset["tone"] = friend.playing ? "ingame" : "online";
  const avatar = part(row, ".round-friend-avatar");
  if (!(avatar instanceof HTMLImageElement)) throw new Error("Round friend avatar is not an image.");
  setImage(avatar, friend.avatar);
  part(row, ".round-friend-name").textContent = friend.name;
  part(row, ".round-friend-sub").textContent = friend.text;
  return row;
}

/**
 * Write the compact round view without touching the normal card.
 * @param view the round view of the profile
 */
function drawRound(view: SteamRoundView): void {
  drawStrokes(el("round-ring"), view.strokes);
  el("round-count").textContent = view.countText;
  const bottom = el("round-more");
  bottom.textContent = view.note !== "" ? view.note : view.moreText;
  bottom.toggleAttribute("data-note", view.note !== "");
  el("round-friends").replaceChildren(...view.friends.map(roundFriend));
}

/**
 * Show the profile on the round display. The same view is not drawn again, so a repeated card costs nothing.
 * @param card the profile card
 */
function showRound(card: ProfileCard): void {
  current = card;
  setRoundMessage(false);
  const view = buildSteamRoundView(card);
  if (JSON.stringify(view) === JSON.stringify(lastRound)) return;
  lastRound = view;
  drawRound(view);
}

fitToDisplay();

/** Upper bound for the whole wait (decode + frames); covers a page without animation frames. */
const RENDER_TIMEOUT_MS = 1000;
const notifyRendered = createRenderNotifier(RENDER_TIMEOUT_MS);

window.templateBridge.onCard((raw) => {
  const card = raw as SteamCard;
  imagesToDecode = [];
  if (card.kind === "message") showMessage(card);
  else if (document.documentElement.hasAttribute("data-round")) showRound(card);
  else showProfile(card);
  notifyRendered(imagesToDecode);
});

// A resize (orientation change) re-lays out the page: draw the profile again in the new shape, and capture.
window.addEventListener("resize", () => {
  imagesToDecode = [];
  if (current !== null) {
    if (document.documentElement.hasAttribute("data-round")) drawRound(buildSteamRoundView(current));
    else showProfile(current);
  }
  notifyRendered(imagesToDecode);
});
