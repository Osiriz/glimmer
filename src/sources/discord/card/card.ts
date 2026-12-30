/**
 * Renders the Discord card into the static template page.
 *
 * All dynamic strings (server, channel and member names, activities, the message) are third-party
 * data and are only ever written with textContent / data-URL image sources — never as HTML. The
 * texts that depend on the time (how long an activity runs, how old the message is) are
 * re-evaluated on a slow timer; the main process captures the page only when they changed.
 * Rows and voice channels that do not fit the screen are hidden after layout; long and wide displays
 * show more of them.
 */

import { buildDiscordRoundView, buildDiscordView } from "../view";
import type { DiscordPersonView, DiscordRoundView, DiscordView, DiscordVoiceView } from "../view";
import type { DiscordCard, DiscordServerCard } from "../model";
import { drawStrokes } from "../../../sourcekit/card/roundDraw";
import {
  childElements,
  createRenderNotifier,
  el,
  fitToDisplay,
  hideOverflow,
  mountTickingCard,
  ROW_SIZES,
  setRoundMessage,
} from "../../../sourcekit/card/runtime";

type MessageCard = Extract<DiscordCard, { kind: "message" }>;

/** How often the time texts are re-evaluated (they change once a minute). */
const TICK_MS = 20_000;

/** Voice channels that are shown whenever they fit, however little room is left for the online list. */
const BASE_VOICE_CHANNELS = 3;

/** From so many visible rows on, a list with more members than fit is spread down to its bottom. */
const MIN_SPREAD_ROWS = 5;

/** Images whose source was set during the current render (decoded before the frame is captured). */
let imagesToDecode: HTMLImageElement[] = [];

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
 * A copy of a <template>'s first element.
 * @param id the template id
 * @returns the element
 */
function fromTemplate(id: string): HTMLElement {
  const node = el<HTMLTemplateElement>(id).content.firstElementChild?.cloneNode(true);
  if (!(node instanceof HTMLElement)) throw new Error(`Template #${id} is empty.`);
  return node;
}

/**
 * A required part of a row.
 * @param row the row
 * @param selector the class selector
 * @returns the part
 */
function part<T extends HTMLElement = HTMLElement>(row: HTMLElement, selector: string): T {
  const found = row.querySelector<T>(selector);
  if (!found) throw new Error(`Row part ${selector} is missing.`);
  return found;
}

/**
 * One row of the online list.
 * @param person the row's texts
 * @returns the list item
 */
function personRow(person: DiscordPersonView): HTMLElement {
  const row = fromTemplate("person");
  row.dataset["status"] = person.status;
  setImage(part<HTMLImageElement>(row, ".person-avatar"), person.avatar);
  part(row, ".person-name").textContent = person.name;
  part(row, ".person-sub").textContent = person.text;
  part(row, ".person-elapsed").textContent = person.elapsed;
  return row;
}

/**
 * One active voice channel with its members' avatars.
 * @param channel the channel's texts and members
 * @returns the list item
 */
function voiceRow(channel: DiscordVoiceView): HTMLElement {
  const row = fromTemplate("voice-channel");
  part(row, ".vc-name").textContent = channel.name;
  part(row, ".vc-count").textContent = channel.countText;
  part(row, ".vc-live").hidden = !channel.live;
  const members = channel.members.map((member) => {
    const wrap = document.createElement("span");
    wrap.className = "vm";
    wrap.dataset["live"] = String(member.live);
    const avatar = document.createElement("img");
    avatar.className = "vm-avatar";
    avatar.alt = "";
    setImage(avatar, member.avatar);
    wrap.append(avatar);
    if (member.muted || member.deafened) {
      const flag = document.createElement("span");
      flag.className = "vm-flag";
      wrap.append(flag);
    }
    return wrap;
  });
  const more = document.createElement("span");
  more.className = "vm-more";
  more.textContent = channel.moreText;
  // The members not shown by the data; fitMembers adds the avatars it has to hide for lack of width.
  more.dataset["base"] = String(Number.parseInt(channel.moreText.slice(1), 10) || 0);
  part(row, ".vc-members").replaceChildren(...members, more);
  return row;
}

/**
 * Hide the last avatars of a voice channel that do not fit its width (a narrow column, many members) and
 * count them in its "+N" instead, so the number is never cut off. Nothing changes while everything fits.
 * @param members the channel's avatar row (.vc-members)
 */
function fitMembers(members: HTMLElement): void {
  const avatars = [...members.querySelectorAll<HTMLElement>(".vm")];
  const more = members.querySelector<HTMLElement>(".vm-more");
  if (!more) return;
  for (const avatar of avatars) avatar.hidden = false;
  const base = Number(more.dataset["base"] ?? "0");
  more.textContent = base > 0 ? `+${base}` : "";
  let hidden = 0;
  // The first avatar always stays.
  for (const avatar of avatars.slice(1).toReversed()) {
    if (members.scrollWidth <= members.clientWidth) break;
    avatar.hidden = true;
    hidden++;
    more.textContent = `+${base + hidden}`;
  }
}

/**
 * Hide the voice channels that do not fit their column. In portrait the column sits above the online list,
 * so more than three channels are only shown while they leave the list most of the room.
 */
function fitChannels(): void {
  const column = el("voice").closest<HTMLElement>(".col");
  const channels = childElements(el("voice"));
  for (const channel of channels) channel.hidden = false;
  const columns = column?.parentElement;
  if (!column || !columns) return;
  const stacked = getComputedStyle(columns).flexDirection === "column";
  for (let i = channels.length - 1; i > 0; i--) {
    const crowded = stacked && i >= BASE_VOICE_CHANNELS && column.offsetHeight > columns.clientHeight * 0.45;
    if (!crowded && column.scrollHeight <= column.clientHeight) break;
    channels[i]!.hidden = true;
  }
}

/**
 * Hide the members below the bottom of the online list.
 * @param rows the rows of the list
 * @returns whether all of them fit
 */
function fitPeople(rows: readonly HTMLElement[]): boolean {
  const people = el("people");
  people.dataset["full"] = "false";
  const fits = hideOverflow(people, rows);
  // Only a few rows would be spread far apart.
  people.dataset["full"] = String(!fits && rows.filter((row) => !row.hidden).length >= MIN_SPREAD_ROWS);
  return fits;
}

/** Fit the avatars and the voice channels into the voice column. */
function fitVoice(): void {
  for (const members of el("voice").querySelectorAll<HTMLElement>(".vc-members")) fitMembers(members);
  fitChannels();
}

/**
 * Fit the voice channels and the online list into the screen. A display larger than the 3.5" takes the
 * biggest rows that show all members, and in landscape a bigger voice column while nothing is lost by it.
 */
function fitRows(): void {
  const people = el("people");
  const largest = ROW_SIZES.indexOf(getComputedStyle(people).getPropertyValue("--largest").trim());
  const activity = el("voice").closest<HTMLElement>(".col");
  if (activity) {
    activity.dataset["large"] = String(largest >= 0);
    fitVoice();
    if (largest >= 0 && el("voice").querySelector(".vc[hidden], .vm[hidden]")) {
      activity.dataset["large"] = "false";
      fitVoice();
    }
  }
  const rows = childElements(people);
  for (const size of largest < 0 ? [] : ROW_SIZES.slice(largest)) {
    people.dataset["size"] = size;
    if (fitPeople(rows)) return;
  }
  people.dataset["size"] = "s";
  fitPeople(rows);
}

/**
 * Write the whole live card.
 * @param view the view model
 */
function showServer(view: DiscordView): void {
  imagesToDecode = [];
  el("message").hidden = true;
  el("server").hidden = false;

  setImage(el<HTMLImageElement>("icon"), view.icon);
  el("icon-fallback").textContent = view.name.slice(0, 2).toUpperCase();
  el("name").textContent = view.name;
  el("badge").dataset["state"] = view.live ? "live" : "stale";
  el("online").textContent = view.onlineText;

  el("voice").replaceChildren(...view.voice.map(voiceRow));
  el("voice-empty").hidden = view.voice.length > 0;

  const channel = view.channel;
  el("channel").hidden = channel === null;
  if (channel) {
    el("channel").dataset["empty"] = String(channel.empty);
    el("channel-name").textContent = channel.name;
    el("channel-ago").textContent = channel.ago;
    setImage(el<HTMLImageElement>("message-avatar"), channel.avatar);
    el("message-author").textContent = channel.author;
    el("message-text").textContent = channel.text;
  }

  el("people-title").textContent = view.peopleTitle;
  el("people").replaceChildren(...view.people.map(personRow));
  // Without rows the empty list would push the note to the bottom of the screen.
  el("people").hidden = view.people.length === 0;
  el("people-empty").hidden = view.people.length > 0;
  fitRows();
}

/**
 * Show a waiting/status/error card.
 * @param card the message card
 */
function showMessage(card: MessageCard): void {
  imagesToDecode = [];
  currentCard = null;
  setRoundMessage(true);
  el("message-title").textContent = card.title;
  el("message-detail").textContent = card.detail;
  // The dots say "still trying": only while there is no connection.
  el("message-dots").hidden = card.reason !== "offline" && card.reason !== "rate-limited";
  el("message").hidden = false;
  el("server").hidden = true;
}

/** Upper bound for the whole wait (decode + frames); covers a page without animation frames. */
const RENDER_TIMEOUT_MS = 1000;
fitToDisplay();
const notifyRendered = createRenderNotifier(RENDER_TIMEOUT_MS);

/** The live server card on the screen, null while a message is shown (also the source of the round view). */
let currentCard: DiscordServerCard | null = null;

/**
 * Draw the compact round view without touching the normal card.
 * @param view the round view model
 */
function drawRound(view: DiscordRoundView): void {
  imagesToDecode = [];
  drawStrokes(el("round-ring"), view.strokes);
  setImage(el<HTMLImageElement>("round-icon"), view.icon);
  el("round-fallback").textContent = view.initial;
  el("round-name").textContent = view.name;
  el("round-online").textContent = view.onlineText;
  el("round-online").dataset["tone"] = view.nobody ? "none" : "good";
  el("round-people").replaceChildren(
    ...view.people.map((person) => {
      const row = fromTemplate("round-person");
      row.dataset["status"] = person.status;
      row.dataset["plain"] = String(person.text === "");
      setImage(part<HTMLImageElement>(row, ".round-person-avatar"), person.avatar);
      part(row, ".round-person-name").textContent = person.name;
      part(row, ".round-person-sub").textContent = person.text;
      return row;
    }),
  );
  const bottom = el("round-bottom");
  bottom.hidden = view.nobody && !view.stale;
  bottom.dataset["tone"] = view.stale ? "stale" : "voice";
  el("round-voice-name").textContent = view.stale ? "" : view.voiceName;
  el("round-voice-count").textContent = view.stale || view.voiceCount === 0 ? "" : String(view.voiceCount);
  el("round-stale").hidden = !view.stale;
}

/**
 * Show the compact round view.
 * @param view the round view model
 */
function showRound(view: DiscordRoundView): void {
  setRoundMessage(false);
  drawRound(view);
}

mountTickingCard<DiscordCard, MessageCard, DiscordView | DiscordRoundView>({
  tickMs: TICK_MS,
  notify: () => notifyRendered(imagesToDecode),
  isMessage: (card): card is MessageCard => card.kind === "message",
  showMessage,
  buildView: (card, nowMs) => {
    currentCard = card;
    return document.documentElement.hasAttribute("data-round")
      ? buildDiscordRoundView(card)
      : buildDiscordView(card, nowMs);
  },
  showView: (view) => {
    if (view.kind === "round") showRound(view);
    else showServer(view);
  },
});

// A resize (orientation change) re-lays out the page: draw the present card again, in the new
// shape from the start (mountTickingCard reports the repaint).
window.addEventListener("resize", () => {
  if (currentCard !== null) {
    if (document.documentElement.hasAttribute("data-round")) drawRound(buildDiscordRoundView(currentCard));
    else showServer(buildDiscordView(currentCard, Date.now()));
  }
  notifyRendered(imagesToDecode);
});
