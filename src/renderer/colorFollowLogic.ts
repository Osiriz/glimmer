/**
 * The "take the colours of somewhere else" switch that the app window (the Windows colours) and the
 * Clock, LibreHardwareMonitor and RSS forms (the app colours) share. While the switch is on, the
 * sliders show and lock the borrowed colours; the colours the user picked are remembered and come
 * back when the switch is turned off, and they are what gets saved. DOM-free: the form hands in how
 * to read, write and lock its sliders.
 */

/** What a form lets the logic do to its sliders. */
export interface ColorControls<T> {
  /** The colours the sliders show now. */
  read(): T;
  /** Move the sliders (and paint their swatches) to the colours. */
  write(colors: T): void;
  /** Lock the sliders (while borrowed colours are shown) or unlock them. */
  lock(locked: boolean): void;
}

/** Shows the borrowed or the own colours and remembers the own ones. */
export interface ColorFollower<T> {
  /**
   * Show the right colours for the state of the switch.
   * @param follow whether the switch is on
   * @param borrowed the colours to show while it is (they may have changed since the last call)
   */
  sync(follow: boolean, borrowed: T): void;
  /**
   * The colours to save: the ones the user picked, also while borrowed colours are shown.
   * @returns the user's own colours
   */
  saved(): T;
  /**
   * Take saved own colours into the sliders. The switch is off afterwards; call `sync` to turn it on.
   * @param colors the saved own colours
   */
  load(colors: T): void;
}

/**
 * A follower for one set of sliders; the colours they show now count as the own ones.
 * @param controls how to read, write and lock the sliders
 * @returns the follower
 */
export function createColorFollower<T>(controls: ColorControls<T>): ColorFollower<T> {
  let own = controls.read();
  let following = false;
  return {
    sync(follow, borrowed) {
      if (follow) {
        // The sliders still hold the user's own colours until the first borrowed ones are written.
        if (!following) own = controls.read();
        controls.write(borrowed);
      } else if (following) {
        controls.write(own);
      }
      following = follow;
      controls.lock(follow);
    },
    saved() {
      return following ? own : controls.read();
    },
    load(colors) {
      own = colors;
      following = false;
      controls.write(colors);
      controls.lock(false);
    },
  };
}
