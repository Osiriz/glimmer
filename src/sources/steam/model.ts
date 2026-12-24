/**
 * Steam content source: API response schemas, the card view model shown by
 * the Steam template, and the pure mapping/formatting between them.
 *
 * Everything here is free of Electron/DOM/network access so it is unit-tested
 * in Node and shared by the main process (builds the card) and the template
 * page (renders it).
 *
 * Data comes from the official Steam Web API (user's own API key + SteamID64).
 * The response schemas are lenient: only the used fields are declared, every
 * list falls back to empty, so a privacy-restricted profile or a missing field
 * degrades the card instead of breaking it.
 */

import * as z from "zod";
import { CardImage } from "../../sourcekit/cardImage";
import { MessageCardSchema } from "../../sourcekit/messageCard";
import { isOnline } from "./format";

export { formatHours, isOnline, personaStateLabel } from "./format";

/** SteamID64: 17 decimal digits. */
export const STEAM_ID_PATTERN = /^\d{17}$/;
/** Steam Web API key: 32 hexadecimal characters. */
export const STEAM_KEY_PATTERN = /^[0-9A-Fa-f]{32}$/;
/** Friends on the card at most: as many as the longest display shows (the page hides what does not fit). */
export const MAX_FRIENDS_SHOWN = 30;
/** Steam's GetPlayerSummaries accepts at most this many IDs per call. */
export const SUMMARY_BATCH_SIZE = 100;

const NonNegativeInt = z.number().int().nonnegative();

/** One entry of ISteamUser/GetPlayerSummaries (used fields only). */
export const PlayerSummarySchema = z.object({
  steamid: z.string(),
  personaname: z.string().catch(""),
  personastate: NonNegativeInt.catch(0),
  avatarmedium: z.string().catch(""),
  avatarfull: z.string().catch(""),
  gameextrainfo: z.string().optional(),
});
export type PlayerSummary = z.infer<typeof PlayerSummarySchema>;

/** Response of ISteamUser/GetPlayerSummaries. */
export const PlayersResponseSchema = z.object({
  response: z.object({ players: z.array(PlayerSummarySchema) }),
});

/** Response of IPlayerService/GetBadges (level + XP part only). */
export const BadgesResponseSchema = z.object({
  response: z.object({
    player_level: NonNegativeInt.catch(0),
    player_xp: NonNegativeInt.catch(0),
    player_xp_needed_current_level: NonNegativeInt.catch(0),
    player_xp_needed_to_level_up: NonNegativeInt.catch(0),
  }),
});
export type BadgesResponse = z.infer<typeof BadgesResponseSchema>;

const GameSchema = z.object({
  appid: NonNegativeInt,
  name: z.string().catch(""),
  playtime_forever: NonNegativeInt.catch(0),
  playtime_2weeks: NonNegativeInt.catch(0),
});
export type Game = z.infer<typeof GameSchema>;

/** Response of IPlayerService/GetOwnedGames and GetRecentlyPlayedGames. */
export const GamesResponseSchema = z.object({
  response: z.object({ games: z.array(GameSchema).catch([]) }),
});

/** Response of ISteamUser/GetFriendList. */
export const FriendListResponseSchema = z.object({
  friendslist: z.object({ friends: z.array(z.object({ steamid: z.string() })).catch([]) }),
});

/** Result of the main-process key store query (no secrets). */
export const SteamStatusSchema = z.object({
  hasKey: z.boolean(),
  encryptionAvailable: z.boolean(),
});
export type SteamStatus = z.infer<typeof SteamStatusSchema>;

/** Longest persona name on the card (Steam allows 32 characters; the rest is margin). */
export const MAX_NAME_LENGTH = 64;
/** Longest game title on the card (longer ones are cut). */
export const MAX_GAME_LENGTH = 128;
/** One friend row on the card. */
export const FriendEntrySchema = z.object({
  name: z.string().max(MAX_NAME_LENGTH),
  state: NonNegativeInt,
  game: z.string().max(MAX_GAME_LENGTH).nullable(),
  avatar: CardImage,
});
export type FriendEntry = z.infer<typeof FriendEntrySchema>;

/** The profile card the template renders. */
export const ProfileCardSchema = z.object({
  kind: z.literal("profile"),
  name: z.string().max(MAX_NAME_LENGTH),
  state: NonNegativeInt,
  currentGame: z.string().max(MAX_GAME_LENGTH).nullable(),
  avatar: CardImage,
  level: NonNegativeInt,
  xpInto: NonNegativeInt,
  xpSpan: NonNegativeInt,
  gamesOwned: NonNegativeInt,
  minutesLast2Weeks: NonNegativeInt,
  favorite: z
    .object({ name: z.string().max(MAX_GAME_LENGTH), minutes: NonNegativeInt, cover: CardImage })
    .nullable(),
  friendsTotal: NonNegativeInt,
  friendsOnline: NonNegativeInt,
  friends: z.array(FriendEntrySchema).max(MAX_FRIENDS_SHOWN),
});
export type ProfileCard = z.infer<typeof ProfileCardSchema>;

/** Everything the template can be asked to show. */
export const SteamCardSchema = z.discriminatedUnion("kind", [ProfileCardSchema, MessageCardSchema]);
export type SteamCard = z.infer<typeof SteamCardSchema>;

/**
 * XP progress inside the current level.
 * @param badges the GetBadges response
 * @returns XP earned in this level and the XP span of the level
 */
export function xpProgress(badges: BadgesResponse): { into: number; span: number } {
  const r = badges.response;
  const into = Math.max(0, r.player_xp - r.player_xp_needed_current_level);
  return { into, span: into + r.player_xp_needed_to_level_up };
}

/**
 * The most played game (by total playtime).
 * @param games the owned games
 * @returns the game, or null when nothing was played
 */
export function pickFavorite(games: readonly Game[]): Game | null {
  let best: Game | null = null;
  for (const game of games) {
    if (game.playtime_forever > 0 && (best === null || game.playtime_forever > best.playtime_forever)) {
      best = game;
    }
  }
  return best;
}

/**
 * Total playtime of the last two weeks.
 * @param games the recently played games
 * @returns the sum in minutes
 */
export function sumRecentMinutes(games: readonly Game[]): number {
  return games.reduce((sum, game) => sum + game.playtime_2weeks, 0);
}

/**
 * Display order of a friend: playing first, then online, busy, away, snooze.
 * @param player the friend's summary
 * @returns the sort rank (lower = further up)
 */
function friendRank(player: PlayerSummary): number {
  if (player.gameextrainfo) return 0;
  if (player.personastate === 1 || player.personastate >= 5) return 1;
  return player.personastate; // 2 busy, 3 away, 4 snooze
}

/**
 * Pick the friends to show: online ones only, playing first.
 * @param players the summaries of all friends
 * @param limit the maximum number of rows
 * @returns the online count and the friends to show
 */
export function selectFriends(
  players: readonly PlayerSummary[],
  limit: number,
): { online: number; shown: PlayerSummary[] } {
  const online = players.filter((p) => isOnline(p.personastate));
  const shown = online
    .toSorted((a, b) => friendRank(a) - friendRank(b) || a.personaname.localeCompare(b.personaname, "de"))
    .slice(0, limit);
  return { online: online.length, shown };
}

/** Inputs of buildProfileCard (everything already fetched and resolved). */
export interface ProfileCardInput {
  readonly self: PlayerSummary;
  readonly badges: BadgesResponse;
  readonly owned: readonly Game[];
  readonly recent: readonly Game[];
  readonly friendsTotal: number;
  readonly friendsOnline: number;
  /** Friends to show, each with its avatar as a data URL ("" when unavailable). */
  readonly friends: readonly { readonly player: PlayerSummary; readonly avatar: string }[];
  /** The user's own avatar as a data URL ("" when unavailable). */
  readonly avatar: string;
  /** Cover of the favorite game as a data URL ("" when unavailable). */
  readonly cover: string;
}

/**
 * Cut third-party text to a length the card accepts.
 * @param value the text from the API
 * @param max the longest accepted length
 * @returns the text, shortened when it is longer than max
 */
function clip(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max).trimEnd();
}

/**
 * Assemble the profile card from the fetched data.
 * @param input the API data plus the resolved images
 * @returns the card for the template
 */
export function buildProfileCard(input: ProfileCardInput): ProfileCard {
  const { into, span } = xpProgress(input.badges);
  const favorite = pickFavorite(input.owned);
  return {
    kind: "profile",
    name: clip(input.self.personaname, MAX_NAME_LENGTH),
    state: input.self.personastate,
    currentGame: input.self.gameextrainfo ? clip(input.self.gameextrainfo, MAX_GAME_LENGTH) : null,
    avatar: input.avatar,
    level: input.badges.response.player_level,
    xpInto: into,
    xpSpan: span,
    gamesOwned: input.owned.length,
    minutesLast2Weeks: sumRecentMinutes(input.recent),
    favorite: favorite
      ? { name: clip(favorite.name, MAX_GAME_LENGTH), minutes: favorite.playtime_forever, cover: input.cover }
      : null,
    friendsTotal: input.friendsTotal,
    friendsOnline: input.friendsOnline,
    friends: input.friends.map(({ player, avatar }) => ({
      name: clip(player.personaname, MAX_NAME_LENGTH),
      state: player.personastate,
      game: player.gameextrainfo ? clip(player.gameextrainfo, MAX_GAME_LENGTH) : null,
      avatar,
    })),
  };
}
