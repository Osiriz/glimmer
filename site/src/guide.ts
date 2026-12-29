/** The moving guides for Windows and Docker: one scene after the other. How a scene looks is in styles.css. */

import { reducedMotion } from "./motion";

/** The scenes: name, how long each stays, and the step of the text it belongs to. */
type Scenes = readonly (readonly [name: string, ms: number, step: number])[];

/** "How to allow the file" on Windows, drawn in allow.mjs. */
export const ALLOW_SCENES: Scenes = [
  ["idle", 900, 0],
  ["file", 900, 0],
  ["menu", 1100, 0],
  ["choose", 1300, 0],
  ["dialog", 1300, 1],
  ["aim", 900, 1],
  ["ticked", 1500, 1],
  ["ok", 1100, 1],
  ["closed", 1000, 2],
  ["start", 2200, 2],
];

/** From the terminal to the PIN with Docker, drawn in setup.mjs. */
export const SETUP_SCENES: Scenes = [
  ["shell", 900, 0],
  ["command", 1700, 0],
  ["output", 2200, 0],
  ["running", 1500, 0],
  ["browser", 1200, 1],
  ["address", 1800, 1],
  ["code", 2000, 2],
  ["enter", 2600, 2],
  ["newpin", 1000, 3],
  ["choose-pin", 2800, 3],
  ["save", 1400, 3],
  ["ready", 3000, 3],
];

/**
 * Bring the guide to life. It runs only while it can be seen.
 * @param guide the drawing
 * @param steps the steps of the text, the current one is marked
 * @param scenes what it shows, in this order
 * @returns switches the motion on and off
 */
export function mountGuide(
  guide: HTMLElement,
  steps: readonly Element[],
  scenes: Scenes,
): (on: boolean) => void {
  let index = 0;
  let timer = 0;
  let visible = false;
  let running = true;

  const play = (): void => {
    clearTimeout(timer);
    if (!visible || !running || reducedMotion()) return;
    const scene = scenes[index];
    if (!scene) return;
    const [name, ms, current] = scene;
    guide.dataset["scene"] = name;
    steps.forEach((step, i) => step.classList.toggle("now", i === current));
    timer = setTimeout(() => {
      index = (index + 1) % scenes.length;
      play();
    }, ms);
  };

  new IntersectionObserver(
    (entries) => {
      const seen = entries.at(-1)?.isIntersecting ?? false;
      // Who comes to it sees it from the start.
      if (seen && !visible) index = 0;
      visible = seen;
      play();
    },
    { threshold: 0.35 },
  ).observe(guide);

  return (on) => {
    running = on;
    play();
  };
}
