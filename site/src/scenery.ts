/** Invented pictures for the cards: drawn here, so the page needs no photos of others. */

/** The colours of a landscape. */
interface Palette {
  readonly sky: readonly [string, string, string];
  readonly sun: string;
  readonly far: string;
  readonly near: string;
  readonly water: string;
}

const PALETTES = {
  dusk: {
    sky: ["#1b1145", "#8a2a7c", "#ff8a6b"],
    sun: "#ffd27a",
    far: "#43206b",
    near: "#1c1038",
    water: "#2a1650",
  },
  aurora: {
    sky: ["#04121f", "#0b4a55", "#4fe0a0"],
    sun: "#e8fff0",
    far: "#0c3a45",
    near: "#051a22",
    water: "#072a33",
  },
  dawn: {
    sky: ["#2b4a8a", "#e88fa0", "#ffe0a8"],
    sun: "#fff6dc",
    far: "#6b6aa8",
    near: "#2c3566",
    water: "#50609c",
  },
  ember: {
    sky: ["#200a12", "#8c1f1f", "#ff9a3c"],
    sun: "#ffe08a",
    far: "#5a1a22",
    near: "#1c080e",
    water: "#3a1018",
  },
} as const satisfies Record<string, Palette>;

export type Scene = keyof typeof PALETTES;

/**
 * A landscape with a low sun over water.
 * @param scene the colours
 * @param width the width
 * @param height the height
 * @returns the picture as a data URL
 */
export function landscape(scene: Scene, width: number, height: number): string {
  const { sky, sun, far, near, water } = PALETTES[scene];
  const horizon = Math.round(height * 0.64);
  const middle = width / 2;
  const radius = Math.min(width, height) * 0.19;
  const ridge = (base: number, peaks: readonly number[]): string =>
    `M0 ${horizon}${peaks.map((peak, i) => `L${(i / (peaks.length - 1)) * width} ${horizon - peak * base}`).join("")}L${width} ${horizon}Z`;
  const stars = Array.from({ length: 34 }, (_, i) => {
    const x = (i * 137.5) % width;
    const y = ((i * 71.3) % 100) * 0.0036 * height;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${0.6 + (i % 3) * 0.4}"/>`;
  }).join("");
  const glints = Array.from({ length: 9 }, (_, i) => {
    const y = horizon + 6 + i * ((height - horizon) / 9.5);
    const half = radius * (1.05 - i * 0.075) * (i % 2 === 0 ? 1 : 0.72);
    return `<rect x="${middle - half}" y="${y}" width="${half * 2}" height="${Math.max(2, height * 0.008)}" rx="2" opacity="${(0.85 - i * 0.08).toFixed(2)}"/>`;
  }).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
<defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="${sky[0]}"/><stop offset=".6" stop-color="${sky[1]}"/><stop offset="1" stop-color="${sky[2]}"/></linearGradient>
<linearGradient id="w" x2="0" y2="1"><stop stop-color="${water}"/><stop offset="1" stop-color="${near}"/></linearGradient>
<radialGradient id="g"><stop stop-color="${sun}" stop-opacity=".55"/><stop offset="1" stop-color="${sun}" stop-opacity="0"/></radialGradient></defs>
<rect width="${width}" height="${horizon}" fill="url(#s)"/><g fill="#fff" opacity=".6">${stars}</g>
<circle cx="${middle}" cy="${horizon - radius * 0.7}" r="${radius * 2.4}" fill="url(#g)"/>
<circle cx="${middle}" cy="${horizon - radius * 0.7}" r="${radius}" fill="${sun}"/>
<path d="${ridge(height, [0.05, 0.2, 0.1, 0.24, 0.09, 0.03, 0.07, 0.19, 0.12, 0.22, 0.06])}" fill="${far}"/>
<path d="${ridge(height, [0.15, 0.08, 0.13, 0.05, 0.02, 0.015, 0.02, 0.06, 0.12, 0.07, 0.16])}" fill="${near}"/>
<rect y="${horizon}" width="${width}" height="${height - horizon}" fill="url(#w)"/><g fill="${sun}">${glints}</g></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/**
 * An avatar: a plain pattern of the kind web services make for new accounts.
 * @param seed tells two apart
 * @returns the picture as a data URL
 */
export function avatar(seed: number): string {
  const hue = (seed * 67) % 360;
  let cells = "";
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 3; x++) {
      if (((seed * 31 + 7) >> ((x * 5 + y) % 11)) % 2 === 0) continue;
      cells += `<rect x="${x + 1}" y="${y + 1}" width="1.02" height="1.02"/>`;
      if (x < 2) cells += `<rect x="${5 - x}" y="${y + 1}" width="1.02" height="1.02"/>`;
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 7 7" width="184" height="184"><rect width="7" height="7" fill="hsl(${hue} 45% 22%)"/><g fill="hsl(${hue} 80% 68%)">${cells}</g></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
