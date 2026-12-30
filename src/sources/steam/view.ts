/**
 * Round view model of the Steam card: a ring with one piece per friend
 * online (playing friends first, in a brighter green) and the three most
 * interesting friends as rows.
 *
 * Pure mapping only, like view models elsewhere: no DOM, no clock, so the
 * template page can repaint it on a resize without a same-data check.
 */

import type { RoundStroke } from "../../sourcekit/roundShapes";
import { ROUND_TRACK, arcPath, ringPieces } from "../../sourcekit/roundShapes";
import type { FriendEntry, ProfileCard } from "./model";
import { isOnline, personaStateLabel } from "./format";

/** Radius of the round ring on the 480 px circle. */
const ROUND_RING_RADIUS = 224;
/** Width of the round ring on the 480 px circle. */
const ROUND_RING_WIDTH = 16;
/** Above this many online friends the ring becomes one arc per state. */
const ROUND_MAX_PIECES = 24;
/** How many friends the round list shows. */
const ROUND_SHOWN = 3;

/** One friend row of the round view. */
export interface SteamRoundFriend {
  readonly name: string;
  /** Avatar as a data URL ("" when unavailable). */
  readonly avatar: string;
  /** Whether the friend is in a game (brighter ring piece, brighter row). */
  readonly playing: boolean;
  /** Second line: the game, or the persona state label. */
  readonly text: string;
}

/** The round view the Steam template shows on the round display. */
export interface SteamRoundView {
  readonly kind: "round";
  /** The count of friends online, as a number without a unit. */
  readonly countText: string;
  /** Up to three friend rows, playing friends first. */
  readonly friends: readonly SteamRoundFriend[];
  /** "+N more" for the friends beyond the three rows ("" when there are none). */
  readonly moreText: string;
  /** Note that replaces the list area when nobody is online ("" otherwise). */
  readonly note: string;
  /** Ring pieces, drawn back to front by drawStrokes. */
  readonly strokes: readonly RoundStroke[];
}

/**
 * Display order of a friend: playing first, then online, busy, away, snooze.
 * @param friend the friend entry of the card
 * @returns the sort rank (lower = further up)
 */
function friendRank(friend: FriendEntry): number {
  if (friend.game !== null) return 0;
  if (friend.state === 1 || friend.state >= 5) return 1;
  return friend.state;
}

/**
 * Build the round view of the Steam card.
 * @param card the profile card
 * @returns the round view
 */
export function buildSteamRoundView(card: ProfileCard): SteamRoundView {
  const online = card.friends
    .filter((friend) => isOnline(friend.state))
    .toSorted((a, b) => friendRank(a) - friendRank(b) || a.name.localeCompare(b.name, "de"));
  // Friends beyond the 30-name list count as online, plain.
  const unseen = Math.max(0, card.friendsOnline - online.length);
  const friends = online.slice(0, ROUND_SHOWN).map((friend): SteamRoundFriend => ({
    name: friend.name,
    avatar: friend.avatar,
    playing: friend.game !== null,
    text: friend.game ?? personaStateLabel(friend.state),
  }));
  const more = Math.max(0, card.friendsOnline - friends.length);
  const playing = online.filter((friend) => friend.game !== null).length;
  const strokes: RoundStroke[] = [];
  if (card.friendsOnline === 0) {
    strokes.push({ d: arcPath(ROUND_RING_RADIUS, 0, 360), color: ROUND_TRACK, width: ROUND_RING_WIDTH });
  } else if (card.friendsOnline > ROUND_MAX_PIECES) {
    strokes.push(
      ...ringPieces(["var(--round-ingame)", "var(--online)"], ROUND_RING_RADIUS, ROUND_RING_WIDTH, [
        playing,
        card.friendsOnline - playing,
      ]),
    );
  } else {
    const colors = online.map((friend) => (friend.game !== null ? "var(--round-ingame)" : "var(--online)"));
    strokes.push(
      ...ringPieces(
        [...colors, ...Array.from({ length: unseen }, () => "var(--online)")],
        ROUND_RING_RADIUS,
        ROUND_RING_WIDTH,
        Array.from({ length: colors.length + unseen }, () => 1),
      ),
    );
  }
  return {
    kind: "round",
    countText: String(card.friendsOnline),
    friends,
    moreText: more > 0 ? `+${more} more` : "",
    note:
      card.friendsOnline === 0
        ? card.friendsTotal === 0
          ? "No one is online right now."
          : "No friends online"
        : "",
    strokes,
  };
}
