/**
 * The names of the card sources. Without any import, because the preload script bundles this file.
 *
 * A name is the folder of the source, its content mode, the prefix of its IPC channels, its settings and its texts.
 */

/** The card sources, in menu order. A new source starts here; the compiler then asks for its entry in every table. */
export const TEMPLATE_MODES = [
  "clock",
  "steam",
  "openrouter",
  "unraid",
  "weather",
  "lhm",
  "rss",
  "calendar",
  "discord",
  "pihole",
  "adguardhome",
  "uptimekuma",
  "beszel",
  "customapi",
  "mediaplayer",
] as const;
export type TemplateMode = (typeof TEMPLATE_MODES)[number];
