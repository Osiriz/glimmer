/**
 * The field of pixels behind the page: a grid of small lights, one canvas pixel per light, enlarged by the style sheet.
 * They glimmer on their own, glow around the display, follow the pointer and pass on a wave when the display changes.
 */

import { reducedMotion } from "./motion";

/** The edge of a light with its gap, in CSS pixels. */
export const CELL = 12;
const FRAME_MS = 1000 / 30;
const WAVE_MS = 1700;

export type Rgb = readonly [number, number, number];

/** Where the lights gather, in CSS pixels of the canvas. */
export interface Glow {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  /** Left of this the lights are dimmed, because text stands there. */
  readonly calmUntil?: number;
}

/** The sparkle of the logo, five by five. */
const SPARKLE = ["..#..", ".###.", "#####", ".###.", "..#.."];

/** A field of lights. */
export class PixelField {
  private readonly place: HTMLElement;
  private readonly canvas = document.createElement("canvas");
  private readonly context: CanvasRenderingContext2D;
  private readonly glowOf: () => Glow;
  private readonly logo: boolean;
  private image: ImageData | null = null;
  private phases = new Float32Array(0);
  private speeds = new Float32Array(0);
  private colors: readonly [Rgb, Rgb] = [
    [82, 255, 46],
    [58, 194, 248],
  ];
  private pointer: { x: number; y: number; power: number } = { x: 0, y: 0, power: 0 };
  private waveAt = -WAVE_MS;
  private visible = false;
  private running = true;
  /** The time of the picture on the canvas; before the first one, lights at some moment of theirs. */
  private shown = 4000;
  private last = 0;
  private handle = 0;

  /**
   * @param place what the lights fill
   * @param glowOf where the lights gather, asked for every picture
   * @param logo whether the lights show the sparkle of the logo there
   */
  constructor(place: HTMLElement, glowOf: () => Glow, logo = false) {
    const context = this.canvas.getContext("2d");
    if (!context) throw new Error("No canvas");
    this.place = place;
    place.append(this.canvas);
    this.context = context;
    this.glowOf = glowOf;
    this.logo = logo;
    new ResizeObserver(() => this.resize()).observe(place);
    new IntersectionObserver((entries) => {
      this.visible = entries.at(-1)?.isIntersecting ?? false;
      if (this.visible) this.schedule();
    }).observe(place);
    window.addEventListener("pointermove", (event) => {
      if (event.pointerType === "touch") return;
      const box = place.getBoundingClientRect();
      this.pointer = { x: event.clientX - box.left, y: event.clientY - box.top, power: 1 };
    });
  }

  /**
   * Take other colours.
   * @param primary the first
   * @param secondary the second
   */
  recolor(primary: Rgb, secondary: Rgb): void {
    this.colors = [primary, secondary];
    if (!this.running || reducedMotion()) this.draw(this.shown);
  }

  /** Send a wave out from where the lights gather. */
  wave(): void {
    this.waveAt = performance.now();
  }

  /**
   * Let the lights move or stand still.
   * @param running whether they move
   */
  run(running: boolean): void {
    this.running = running;
    this.schedule();
  }

  private resize(): void {
    const columns = Math.max(1, Math.ceil(this.place.clientWidth / CELL));
    const rows = Math.max(1, Math.ceil(this.place.clientHeight / CELL));
    if (this.canvas.width === columns && this.canvas.height === rows && this.image) return;
    this.canvas.width = columns;
    this.canvas.height = rows;
    // Whole lights only: a size in between would not fit the gaps of the mask.
    this.canvas.style.width = `${columns * CELL}px`;
    this.canvas.style.height = `${rows * CELL}px`;
    this.image = this.context.createImageData(columns, rows);
    this.phases = Float32Array.from({ length: columns * rows }, () => Math.random() * Math.PI * 2);
    this.speeds = Float32Array.from({ length: columns * rows }, () => 0.25 + Math.random() * 0.9);
    this.draw(this.shown);
  }

  private schedule(): void {
    if (this.handle !== 0 || !this.visible || !this.running || reducedMotion()) return;
    this.handle = requestAnimationFrame((now) => {
      this.handle = 0;
      if (now - this.last >= FRAME_MS - 2) {
        this.last = now;
        this.draw(now);
      }
      this.schedule();
    });
  }

  private draw(now: number): void {
    const { image } = this;
    if (!image) return;
    this.shown = now;
    const { width, height, data } = image;
    const glow = this.glowOf();
    const [a, b] = this.colors;
    const time = now / 1000;
    const wave = (now - this.waveAt) / WAVE_MS;
    const waveRadius = wave * 1100;
    this.pointer.power *= 0.965;
    const part = glow.radius / 2.6;
    for (let row = 0, i = 0; row < height; row++) {
      const y = (row + 0.5) * CELL;
      for (let column = 0; column < width; column++, i++) {
        const x = (column + 0.5) * CELL;
        const dx = x - glow.x;
        const dy = y - glow.y;
        const distance = Math.sqrt(dx * dx + dy * dy);
        const pulse = 0.5 + 0.5 * Math.sin(time * (this.speeds[i] ?? 0) * 2 + (this.phases[i] ?? 0));
        // Few lights are bright at a time, everywhere.
        let light = pulse ** 18 * 0.34;
        const near = Math.exp(-((distance / glow.radius) ** 2));
        light += near * (0.07 + 0.55 * pulse * pulse);
        if (this.logo) {
          const cell = SPARKLE[Math.floor(dy / part + 2.5)]?.[Math.floor(dx / part + 2.5)];
          if (cell === "#") light = 0.55 + 0.45 * pulse;
          else light *= 0.55;
        }
        if (glow.calmUntil !== undefined && x < glow.calmUntil) {
          light *= 0.22 + 0.78 * Math.max(0, x / glow.calmUntil) ** 5;
        }
        if (this.pointer.power > 0.02) {
          const px = x - this.pointer.x;
          const py = y - this.pointer.y;
          light += this.pointer.power * Math.exp(-(px * px + py * py) / 9000) * (0.06 + 0.4 * pulse);
        }
        if (wave >= 0 && wave < 1) {
          light += Math.exp(-(((distance - waveRadius) / 60) ** 2)) * (1 - wave) * (0.15 + 0.6 * pulse);
        }
        const mix = Math.min(1, Math.max(0, 0.5 + (dx + dy) / 1100 + 0.18 * Math.sin(time * 0.3 + y / 160)));
        const at = i * 4;
        data[at] = a[0] + (b[0] - a[0]) * mix;
        data[at + 1] = a[1] + (b[1] - a[1]) * mix;
        data[at + 2] = a[2] + (b[2] - a[2]) * mix;
        data[at + 3] = Math.min(1, light) * 255;
      }
    }
    this.context.putImageData(image, 0, 0);
  }
}
