/**
 * How the app renders: with the graphics card (default) or in software (less memory, more
 * processor load). The choice only takes effect at the next start, so the settings show two
 * values: the one that is saved and the one this run was started with.
 */

import * as z from "zod";

/** The answer of the main process (the renderer validates it). */
export const RenderingStatusSchema = z.object({
  /** The saved choice (used at the next start). */
  saved: z.boolean(),
  /** What this run was started with. */
  running: z.boolean(),
});
export type RenderingStatus = z.infer<typeof RenderingStatusSchema>;

/**
 * Whether the app has to be restarted for the saved choice to apply.
 * @param status the saved and the running choice
 * @returns true when they differ
 */
export function restartNeeded(status: RenderingStatus): boolean {
  return status.saved !== status.running;
}
