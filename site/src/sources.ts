/** The content sources on the website: what each shows and needs, in the words of the README. */

import type { CardName } from "./demo";
import { landscape } from "./scenery";

/** A content source in the list. */
export interface Source {
  readonly id: string;
  readonly name: string;
  readonly shows: string;
  readonly needs: string;
  /** The variant that needs it, when the other one does not: it is named and the sentence stands out. */
  readonly neededBy?: string;
  /** Not in the version to download yet: the page says so. Taken out with the release (docs/releasing.md). */
  readonly upcoming?: true;
  /** Which card of the app it has, or what stands in for one. */
  readonly view: { readonly card: CardName } | { readonly url: string } | { readonly image: () => string };
  /** Whether the card takes the colours of the visitor. */
  readonly colored?: true;
  /** Whether its values move every two seconds. */
  readonly moves?: true;
}

export const SOURCES: readonly Source[] = [
  {
    id: "lhm",
    name: "PC sensors",
    shows: "Load, temperature and power of CPU, GPU and RAM, plus drives and network.",
    needs: "LibreHardwareMonitor with its web server on.",
    neededBy: "The Windows app",
    view: { card: "lhm" },
    colored: true,
    moves: true,
  },
  {
    id: "clock",
    name: "Clock",
    shows: "Time, date, calendar week, and how much of the day and the year is gone.",
    needs: "nothing.",
    view: { card: "clock" },
    colored: true,
  },
  {
    id: "weather",
    name: "Weather",
    shows: "The forecast, and the rain of the next two hours.",
    needs: "a place. The data comes from Open-Meteo, without a key.",
    view: { card: "weather" },
  },
  {
    id: "mediaplayer",
    name: "Media player",
    shows: "The track Windows is playing, with its cover.",
    needs: "nothing. Windows app only.",
    view: { card: "mediaplayer" },
  },
  {
    id: "uptimekuma",
    name: "Uptime Kuma",
    shows: "The monitors of a status page and their last checks, problems first.",
    needs: "the address of the status page.",
    view: { card: "uptimekuma" },
    colored: true,
    moves: true,
  },
  {
    id: "unraid",
    name: "Unraid",
    shows: "CPU, RAM, array, cache, Docker and VMs of your server.",
    needs: "a read-only API key.",
    view: { card: "unraid" },
    moves: true,
  },
  {
    id: "beszel",
    name: "Beszel",
    shows:
      "A server that runs around the clock: memory, containers, network, drives and more, problems first.",
    needs: "the address of the hub and a user that may see the server.",
    upcoming: true,
    view: { card: "beszel" },
    colored: true,
  },
  {
    id: "pihole",
    name: "Pi-hole",
    shows: "Queries, the blocked share, and who asks for what.",
    needs: "Pi-hole v6 and its password.",
    view: { card: "pihole" },
    moves: true,
  },
  {
    id: "adguardhome",
    name: "AdGuard Home",
    shows: "Queries, the blocked share, threats and top lists.",
    needs: "its address, and its login if it has one.",
    view: { card: "adguardhome" },
    moves: true,
  },
  {
    id: "steam",
    name: "Steam",
    shows: "Your profile, your playtime and the friends who are online.",
    needs: "your own Web API key.",
    view: { card: "steam" },
  },
  {
    id: "discord",
    name: "Discord",
    shows: "Voice channels, the newest message and who is around on your server.",
    needs: "your own bot.",
    view: { card: "discord" },
  },
  {
    id: "calendar",
    name: "Calendar",
    shows: "The next events of up to eight calendars.",
    needs: "ICS addresses or files.",
    view: { card: "calendar" },
    colored: true,
  },
  {
    id: "rss",
    name: "RSS",
    shows: "The newest entries of up to eight feeds.",
    needs: "the addresses of the feeds.",
    view: { card: "rss" },
    colored: true,
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    shows: "What your AI models cost, day by day and model by model.",
    needs: "a management key.",
    view: { card: "openrouter" },
  },
  {
    id: "customapi",
    name: "Your own APIs",
    shows: "Any values of a JSON or XML address, in up to eight sources of your own.",
    needs: "the address, and its login if it has one.",
    view: { card: "customapi" },
    colored: true,
    moves: true,
  },
  {
    id: "gallery",
    name: "Pictures",
    shows: "The pictures of a folder, one after the other.",
    needs: "a folder.",
    view: { image: () => landscape("ember", 480, 480) },
  },
  {
    id: "website",
    name: "Any webpage",
    shows: "A page of your choice, laid out at the size of the display. Yes, that is this one.",
    needs: "its address.",
    view: { url: "./?mini" },
  },
];
