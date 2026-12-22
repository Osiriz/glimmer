/**
 * Call a function at most once per interval: the first call runs at once, calls during the interval are folded into
 * one more call at its end. The preview event uses it, so a clock card that paints every second tells the pages once
 * a second and a card that paints in bursts tells them no more often than that.
 */

/**
 * Make a throttled version of a function.
 * @param run the function
 * @param intervalMs the shortest time between two calls
 * @returns the throttled function
 */
export function throttle(run: () => void, intervalMs: number): () => void {
  let waiting = false;
  let again = false;
  const arm = (): void => {
    waiting = true;
    setTimeout(() => {
      waiting = false;
      if (again) {
        again = false;
        run();
        arm();
      }
    }, intervalMs);
  };
  return () => {
    if (waiting) {
      again = true;
      return;
    }
    run();
    arm();
  };
}
