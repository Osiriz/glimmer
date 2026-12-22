/** What the Media Player form remembers besides its controls. */

export const mediaplayerState: {
  /** Whether the card takes the display while media plays (saved). */
  priority: boolean;
  /** Whether media plays now, as the main process reported it. */
  playing: boolean;
} = { priority: false, playing: false };
