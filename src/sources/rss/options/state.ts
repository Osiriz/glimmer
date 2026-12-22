/** What the RSS form remembers besides its controls. */

export const rssState: {
  /** The feed addresses; each was checked when it was added (saved). */
  feeds: string[];
} = { feeds: [] };
