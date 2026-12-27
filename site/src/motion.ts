/** Whether the visitor wants things to move. */

const query = window.matchMedia("(prefers-reduced-motion: reduce)");

/**
 * Whether the system of the visitor asks for less motion.
 * @returns true when it does
 */
export const reducedMotion = (): boolean => query.matches;
