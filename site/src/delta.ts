/**
 * The comparison of the two ways to send a picture. The pictures are recorded frames of the sensor card, the changed
 * regions come from the code of the app, and the time from the speed that was measured on the real display (D87).
 */

import { PixelDiff } from "../../src/shared/display/pixelDiff";
import { imageToRgb565LE } from "../../src/shared/display/rgb565";
import { reducedMotion } from "./motion";

const WIDTH = 320;
const HEIGHT = 480;
const FRAMES = 8;
const BYTES_PER_PIXEL = 2;
/** What the display takes, in bytes per second. */
const SPEED = 160_000;
const FULL_BYTES = WIDTH * HEIGHT * BYTES_PER_PIXEL;
/** The sensors are read every two seconds. */
const INTERVAL_MS = 2000;
/** How long the outlines of the changed regions stay. */
const OUTLINE_MS = 900;

interface Region {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A recorded picture and what changed since the one before. */
interface Step {
  readonly image: HTMLImageElement;
  readonly regions: readonly Region[];
  readonly bytes: number;
}

/**
 * Load the recorded pictures and compare each with the one before.
 * @returns the steps, in a circle
 */
async function prepare(): Promise<Step[]> {
  const images = await Promise.all(
    Array.from({ length: FRAMES }, async (_, i) => {
      const image = new Image();
      image.src = `images/frames/${i}.png`;
      await image.decode();
      return image;
    }),
  );
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("No canvas");
  const pixels = images.map((image) => {
    context.drawImage(image, 0, 0);
    return imageToRgb565LE(context.getImageData(0, 0, WIDTH, HEIGHT));
  });
  const diff = new PixelDiff(WIDTH, HEIGHT, { merge: "tiles" });
  const last = pixels.at(-1);
  if (last) diff.synchronize(last);
  return images.map((image, i) => {
    const commands = diff.update(pixels[i] ?? new Uint8Array(FULL_BYTES));
    const regions = commands.flatMap((command) =>
      command.type === "full" ? [command.rectangle] : command.rects,
    );
    return {
      image,
      regions: regions.map(({ x, y, w, h }) => ({ x, y, w, h })),
      bytes: regions.reduce((sum, { pixels: sent }) => sum + sent.byteLength, 0),
    };
  });
}

/** The elements of the comparison. */
export interface DeltaElements {
  readonly root: HTMLElement;
  readonly whole: HTMLCanvasElement;
  readonly changes: HTMLCanvasElement;
  readonly bytes: HTMLElement;
  readonly time: HTMLElement;
  readonly saved: HTMLElement;
}

/**
 * Run the comparison while it can be seen.
 * @param elements where to draw and write
 * @param color gives the colour of the outlines
 * @returns lets it run or stand still
 */
export function mountDelta(elements: DeltaElements, color: () => string): (running: boolean) => void {
  const whole = elements.whole.getContext("2d");
  const changes = elements.changes.getContext("2d");
  if (!whole || !changes) return () => undefined;
  let steps: Step[] | null = null;
  let visible = false;
  let running = true;
  let index = 0;
  let started = 0;
  let handle = 0;

  const write = ({ bytes }: Step): void => {
    elements.bytes.textContent = `${Math.max(1, Math.round(bytes / 1000))} KB`;
    elements.time.textContent = `${(bytes / SPEED).toFixed(2)} s`;
    elements.saved.textContent = `${Math.round((1 - bytes / FULL_BYTES) * 100)}%`;
  };

  const draw = (now: number): void => {
    handle = 0;
    if (!steps || !visible || !running) return;
    if (now - started >= INTERVAL_MS) {
      index = (index + 1) % steps.length;
      started = now;
      const next = steps[index];
      if (next) write(next);
    }
    const step = steps[index];
    const before = steps.at(index - 1);
    if (step && before) {
      const sent = ((now - started) / 1000) * SPEED;
      const rows = Math.min(HEIGHT, Math.floor((sent / FULL_BYTES) * HEIGHT));
      whole.drawImage(before.image, 0, 0);
      if (rows > 0) whole.drawImage(step.image, 0, 0, WIDTH, rows, 0, 0, WIDTH, rows);
      if (rows < HEIGHT) {
        whole.fillStyle = color();
        whole.fillRect(0, rows, WIDTH, 2);
      }
      changes.drawImage(before.image, 0, 0);
      let left = sent;
      for (const { x, y, w, h } of step.regions) {
        const lines = Math.min(h, Math.floor(left / (w * BYTES_PER_PIXEL)));
        if (lines <= 0) break;
        changes.drawImage(step.image, x, y, w, lines, x, y, w, lines);
        left -= w * h * BYTES_PER_PIXEL;
      }
      const fade = 1 - (now - started) / OUTLINE_MS;
      if (fade > 0) {
        changes.globalAlpha = fade;
        changes.strokeStyle = color();
        changes.lineWidth = 2;
        for (const { x, y, w, h } of step.regions)
          changes.strokeRect(x + 1, y + 1, w - 2, Math.max(1, h - 2));
        changes.globalAlpha = 1;
      }
    }
    handle = requestAnimationFrame(draw);
  };

  const start = (): void => {
    if (!steps || handle !== 0) return;
    if (reducedMotion()) {
      const [step] = steps;
      if (!step) return;
      write(step);
      whole.drawImage(step.image, 0, 0);
      changes.drawImage(step.image, 0, 0);
      changes.strokeStyle = color();
      changes.lineWidth = 2;
      for (const { x, y, w, h } of step.regions) changes.strokeRect(x + 1, y + 1, w - 2, Math.max(1, h - 2));
      return;
    }
    handle = requestAnimationFrame(draw);
  };

  let asked = false;
  new IntersectionObserver(
    (entries) => {
      visible = entries.at(-1)?.isIntersecting ?? false;
      if (visible && !asked) {
        asked = true;
        void prepare().then(
          (ready) => {
            steps = ready;
            const [first] = ready;
            if (first) write(first);
            started = performance.now();
            start();
          },
          () => elements.root.classList.add("failed"),
        );
      }
      if (visible) start();
    },
    { rootMargin: "300px" },
  ).observe(elements.root);

  return (on) => {
    running = on;
    start();
  };
}
