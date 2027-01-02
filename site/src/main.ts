/** The website: the display at the top, the content list, the colours, the own API and the comparison. */

import type { DataValue } from "../../src/sources/customapi/answer";
import { accentPalette } from "../../src/shared/appearance/accentPalette";
import { cycleStyle, msToNextStep } from "../../src/shared/appearance/colorCycle";
import { DARK_PREVIEW_FILTER } from "../../src/shared/display/darkMode";
import { mountCheck } from "./check";
import { mountDelta } from "./delta";
import { CARDS } from "./demo";
import type { Look } from "./demo";
import { PixelField } from "./field";
import type { Rgb } from "./field";
import { ALLOW_SCENES, mountGuide, SETUP_SCENES } from "./guide";
import { reducedMotion } from "./motion";
import { Screen } from "./screen";
import type { Content, Orientation } from "./screen";
import { ANSWER, SolarFeed } from "./solar";
import type { SolarAnswer } from "./solar";
import { SOURCES } from "./sources";
import type { Source } from "./sources";
import { mountSystems } from "./systems";

/** How long a source stays while the page rotates through some of them. */
const ROTATION_MS = 6000;
/** The sources that are shown in turn before the visitor picks one. */
const ROTATION = ["lhm", "weather", "uptimekuma", "mediaplayer", "customapi", "unraid", "clock"];
/** How often the values of a card move. */
const STEP_MS = 2000;
/** The depth of the case, in layers. */
const SHELLS = 14;

/**
 * Look up an element of the page.
 * @param id its id
 * @returns the element
 */
function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} is missing.`);
  return found as T;
}

const root = document.documentElement;
/** The page inside the display of itself: without a display of its own. */
const mini = new URLSearchParams(location.search).has("mini");
root.classList.add("js");
root.classList.toggle("mini", mini);

let look: Look = { hue: 78, hue2: 140, theme: "dark" };
let source: Source | null = null;
let orientation: Orientation = "portrait";
let round = false;
let step = 0;
let paused = false;
let picked = false;
let cycleSince: number | null = null;
let cycleTimer = 0;

const device = el("device");
const scene = el("scene");
const screen = new Screen(el("screen"));
const apiScreen = new Screen(el("api-screen"));
const feed = new SolarFeed();
let answer: DataValue = ANSWER;

const WIDE = window.matchMedia("(min-width: 960px)");

const field = new PixelField(el("field"), () => {
  const box = device.getBoundingClientRect();
  const frame = el("field").getBoundingClientRect();
  return {
    x: box.left + box.width / 2 - frame.left,
    y: box.top + box.height / 2 - frame.top,
    radius: Math.max(box.width, box.height) * 0.72,
    ...(WIDE.matches ? { calmUntil: frame.width * 0.52 } : {}),
  };
});
const finale = new PixelField(
  el("finale-field"),
  () => {
    const { clientWidth, clientHeight } = el("finale-field");
    const wide = WIDE.matches;
    return {
      x: clientWidth * (wide ? 0.76 : 0.5),
      y: clientHeight * (wide ? 0.5 : 0.27),
      radius: Math.min(clientWidth * (wide ? 0.17 : 0.3), clientHeight * (wide ? 0.3 : 0.2)),
    };
  },
  true,
);
const runDelta = mountDelta(
  {
    root: el("delta"),
    whole: el<HTMLCanvasElement>("delta-whole"),
    changes: el<HTMLCanvasElement>("delta-changes"),
    bytes: el("delta-bytes"),
    time: el("delta-time"),
    saved: el("delta-saved"),
  },
  () => getComputedStyle(root).getPropertyValue("--primary"),
);
const systems = mountSystems(el("systems"));
const guides = [
  mountGuide(el("guide"), [...el("clicks").children], ALLOW_SCENES),
  mountGuide(el("setup-guide"), [...el("setup-steps").children], SETUP_SCENES),
];

/** On a small window the lights stay with the display, which stays below the bar. */
function placeField(): void {
  (WIDE.matches ? el("stage") : scene).prepend(el("field"));
}
WIDE.addEventListener("change", placeField);
placeField();

// ---- Colours ----------------------------------------------------------------------------------

const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });

/**
 * A CSS colour as numbers.
 * @param color the colour
 * @returns red, green and blue
 */
function rgbOf(color: string): Rgb {
  if (!probe) return [82, 255, 46];
  probe.fillStyle = color;
  probe.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = probe.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}

let repaint = 0;

/** Color the page, the lights and the cards. */
function applyLook(): void {
  const palette = accentPalette({ primary: look.hue, secondary: look.hue2 });
  for (const [name, value] of Object.entries(palette)) root.style.setProperty(name, value);
  const colors = [rgbOf(palette["--primary"]), rgbOf(palette["--secondary"])] as const;
  field.recolor(...colors);
  finale.recolor(...colors);
  systems.recolor(...colors);
  el<HTMLInputElement>("hue").value = String(look.hue);
  el<HTMLInputElement>("hue2").value = String(look.hue2);
  // One new card per picture is enough, however fast the slider moves.
  cancelAnimationFrame(repaint);
  repaint = requestAnimationFrame(() => {
    if (source?.colored) screen.refresh();
    apiScreen.refresh();
  });
}

/** Go on with the colour cycle, as the app does: one step every second. */
function runCycle(): void {
  clearTimeout(cycleTimer);
  if (cycleSince === null || paused) return;
  const now = Date.now();
  const { primary, secondary } = cycleStyle(cycleFrom, cycleSince, now);
  look = { ...look, hue: primary, hue2: secondary };
  applyLook();
  cycleTimer = setTimeout(runCycle, msToNextStep(cycleSince, now));
}
let cycleFrom = look.hue;

/** Say why the colours stand still, or that the card on the display has colours of its own. */
function showHint(): void {
  if (paused && cycleSince !== null) {
    el("look-hint").textContent =
      "All motion is paused. Press play below the display to start the color cycle.";
    return;
  }
  el("look-hint").textContent =
    source && !source.colored
      ? `${source.name} keeps its own colors. The sensors, the clock, Beszel, Uptime Kuma, the calendar, RSS and your own APIs take yours.`
      : "";
}

// ---- The display ------------------------------------------------------------------------------

/**
 * What the display gets for a source.
 * @param of the source
 * @returns the content
 */
function contentOf(of: Source): Content {
  const { view } = of;
  if ("url" in view) return view;
  if ("image" in view) return { image: view.image(), alt: "An invented picture of a sunset over water" };
  return { page: view.card, card: () => CARDS[view.card](look, Date.now(), step), round };
}

/**
 * Show a source on the display.
 * @param next the source
 */
function show(next: Source): void {
  source = next;
  for (const button of el("names").querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(button.dataset["source"] === next.id));
  }
  const detail = el("detail");
  const shows = document.createElement("span");
  shows.textContent = next.here ? `${next.shows} ${next.here}` : next.shows;
  const needs = document.createElement("span");
  needs.className = "needs";
  needs.textContent = next.neededBy ? `${next.neededBy} needs ${next.needs}` : `Needs ${next.needs}`;
  needs.toggleAttribute("data-important", next.neededBy !== undefined);
  detail.replaceChildren(shows, " ", needs);
  // Only what the visitor asked for is read out, not the rotation.
  detail.setAttribute("aria-live", picked ? "polite" : "off");
  showHint();
  if (mini) return;
  void screen.show(contentOf(next), `${next.name} card with invented data`, () => {
    // Here and not only for the click on "Turn it sideways": a source picked right after it takes the place of its picture.
    const shape = round ? "round" : "rect";
    if (device.dataset["orientation"] !== orientation || device.dataset["shape"] !== shape) {
      device.dataset["orientation"] = orientation;
      device.dataset["shape"] = shape;
      fit();
    }
    field.wave();
  });
}

const byId = (id: string | undefined): Source | undefined => SOURCES.find((entry) => entry.id === id);

/** Rotate to the next source, until the visitor picks one. */
function rotate(): void {
  if (
    picked ||
    paused ||
    document.hidden ||
    reducedMotion() ||
    mini ||
    window.scrollY > window.innerHeight * 3
  )
    return;
  const next = byId(ROTATION[(ROTATION.indexOf(source?.id ?? "") + 1) % ROTATION.length]);
  if (next) show(next);
}

el("names").addEventListener("click", (event) => {
  const button = event.target instanceof Element ? event.target.closest("button") : null;
  const next = byId(button?.dataset["source"]);
  if (!next) return;
  picked = true;
  if (next !== source) show(next);
});

/** Fit the displays to their places: the pages in them keep the size of the real one and are enlarged. */
function fit(): void {
  const wide = WIDE.matches;
  const place = scene.getBoundingClientRect();
  const sideways = orientation === "landscape";
  const [width, height] =
    device.dataset["shape"] === "round" ? [540, 540] : sideways ? [548, 380] : [380, 548];
  const unit = Math.min(
    (place.width - (wide ? 40 : 24)) / width,
    (place.height - (wide ? 170 : 48)) / height,
    1.3,
  );
  device.style.setProperty("--u", unit.toFixed(4));
  const flat = el("api-device");
  flat.style.setProperty("--u", (flat.clientWidth / (480 + 40)).toFixed(4));
}
new ResizeObserver(fit).observe(scene);
new ResizeObserver(fit).observe(el("api-device"));

const pose = { x: 0, y: 0 };
const pointer = { x: 0, y: 0 };
let posing = 0;

/** Turn the display towards the pointer, and to the front while the page moves on. */
function posture(): void {
  posing = 0;
  const wide = WIDE.matches;
  const gone = Math.min(1, window.scrollY / (window.innerHeight * 0.8));
  const goal = {
    x: (wide ? 9 : 5) * (1 - gone * 0.7) - pointer.y * 7,
    y: (wide ? -27 : -16) * (1 - gone * 0.72) + pointer.x * 10,
  };
  const pace = reducedMotion() ? 1 : 0.09;
  pose.x += (goal.x - pose.x) * pace;
  pose.y += (goal.y - pose.y) * pace;
  scene.style.setProperty("--tilt-x", `${pose.x.toFixed(2)}deg`);
  scene.style.setProperty("--tilt-y", `${pose.y.toFixed(2)}deg`);
  scene.style.setProperty("--shine", `${(pose.y * 2.4).toFixed(1)}%`);
  if (Math.abs(goal.x - pose.x) + Math.abs(goal.y - pose.y) > 0.05) askPosture();
}

/** Turn the display with the next picture of the browser. */
function askPosture(): void {
  if (posing === 0) posing = requestAnimationFrame(posture);
}

window.addEventListener("scroll", askPosture, { passive: true });
window.addEventListener("resize", askPosture);
window.addEventListener("pointermove", (event) => {
  if (event.pointerType === "touch" || paused || reducedMotion()) return;
  pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
  pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
  askPosture();
});

for (let i = 1; i <= SHELLS; i++) {
  const shell = document.createElement("i");
  shell.style.setProperty("--i", String(i));
  el("shells").append(shell);
}

// ---- The switches -----------------------------------------------------------------------------

/** Keep a card on the display that takes the colours: who changes them wants to see it. */
function showColors(): void {
  picked = true;
  const sensors = byId("lhm");
  if (!source?.colored && sensors) show(sensors);
}

for (const [id, key] of [
  ["hue", "hue"],
  ["hue2", "hue2"],
] as const) {
  el<HTMLInputElement>(id).addEventListener("input", (event) => {
    if (!(event.target instanceof HTMLInputElement)) return;
    cycleSince = null;
    el("cycle").setAttribute("aria-pressed", "false");
    look = { ...look, [key]: event.target.valueAsNumber };
    applyLook();
    showColors();
    showHint();
  });
}

el("cycle").addEventListener("click", () => {
  cycleSince = cycleSince === null ? Date.now() : null;
  cycleFrom = look.hue;
  el("cycle").setAttribute("aria-pressed", String(cycleSince !== null));
  runCycle();
  if (cycleSince !== null) showColors();
  showHint();
});

el("theme").addEventListener("click", () => {
  const light = look.theme === "dark";
  look = { ...look, theme: light ? "light" : "dark" };
  el("theme").setAttribute("aria-pressed", String(light));
  applyLook();
  showColors();
});

el("dark").addEventListener("click", () => {
  const dark = el("dark").getAttribute("aria-pressed") !== "true";
  el("dark").setAttribute("aria-pressed", String(dark));
  // As in the preview of the app: every picture in dimmed grey, whatever the source.
  for (const glass of [el("screen"), el("api-screen")]) glass.style.filter = dark ? DARK_PREVIEW_FILTER : "";
});

el("turn").addEventListener("click", () => {
  picked = true;
  orientation = orientation === "portrait" ? "landscape" : "portrait";
  el("turn").setAttribute("aria-pressed", String(orientation === "landscape"));
  if (source) show(source);
});

el("round").addEventListener("click", () => {
  picked = true;
  round = !round;
  // A circle has no sideways.
  if (round) orientation = "portrait";
  el("round").setAttribute("aria-pressed", String(round));
  el("turn").setAttribute("aria-pressed", String(orientation === "landscape"));
  el<HTMLButtonElement>("turn").disabled = round;
  if (source) show(source);
});

el("pause").addEventListener("click", () => {
  paused = !paused;
  el("pause").setAttribute("aria-pressed", String(paused));
  root.classList.toggle("paused", paused);
  field.run(!paused);
  finale.run(!paused);
  systems.run(!paused);
  runDelta(!paused);
  for (const run of guides) run(!paused);
  runCycle();
  showHint();
});

el("copy").addEventListener("click", () => {
  const button = el("copy");
  void navigator.clipboard.writeText(el("commands").textContent ?? "").then(
    () => {
      button.textContent = "Copied";
      setTimeout(() => (button.textContent = "Copy"), 2000);
    },
    () => getSelection()?.selectAllChildren(el("commands")),
  );
});

// ---- Does yours work? -------------------------------------------------------------------------

mountCheck({
  button: el<HTMLButtonElement>("check-button"),
  list: el<HTMLSelectElement>("check-list"),
  result: el("check-result"),
  note: el("check-note"),
  lineup: document.querySelector(".lineup"),
});

// ---- The own API ------------------------------------------------------------------------------

const input = el<HTMLTextAreaElement>("answer");

/**
 * The answer as the visitor sees it, one room per line.
 * @param value the answer
 * @returns the text
 */
const answerText = (value: DataValue): string =>
  JSON.stringify(value, null, 2).replace(
    /\{\s+"name": ("[^"]*"),\s+"humidity": ([^\s}]+)\s+\}/g,
    '{ "name": $1, "humidity": $2 }',
  );

/** Take what is in the text field as the answer of the API. */
function takeAnswer(): void {
  const verdict = el("verdict");
  try {
    answer = JSON.parse(input.value) as DataValue;
    verdict.textContent = "";
    input.removeAttribute("aria-invalid");
  } catch {
    verdict.textContent = "Not valid JSON yet. The card keeps the last answer.";
    input.setAttribute("aria-invalid", "true");
    return;
  }
  apiScreen.refresh();
}

/** What the buttons above the text field do with the answer. */
const TRIES: Readonly<Record<string, (value: SolarAnswer) => SolarAnswer>> = {
  sun: (value) => ({ ...value, power: 5480 }),
  battery: (value) => ({ ...value, battery: 7 }),
  grid: (value) => ({ ...value, grid: false }),
  cellar: (value) => ({
    ...value,
    rooms: value.rooms.map((room, i) => (i === 0 ? { ...room, humidity: 97 } : room)),
  }),
};

input.value = answerText(ANSWER);
input.addEventListener("input", takeAnswer);
el("tries").addEventListener("click", (event) => {
  const button = event.target instanceof HTMLElement ? event.target.closest("button") : null;
  const change = TRIES[button?.dataset["try"] ?? ""];
  if (!change || !button) return;
  const on = button.getAttribute("aria-pressed") !== "true";
  button.setAttribute("aria-pressed", String(on));
  // The answer from the start with everything that is switched on.
  let next = ANSWER;
  for (const pressed of el("tries").querySelectorAll<HTMLElement>('[aria-pressed="true"]')) {
    next = TRIES[pressed.dataset["try"] ?? ""]?.(next) ?? next;
  }
  input.value = answerText(next);
  takeAnswer();
});

// ---- Start ------------------------------------------------------------------------------------

applyLook();
posture();
fit();
const first = byId("lhm");
if (first) show(first);

if (!mini) {
  setInterval(rotate, ROTATION_MS);
  setInterval(() => {
    if (paused || document.hidden || reducedMotion()) return;
    step++;
    if (source?.moves && window.scrollY < window.innerHeight * 4) screen.refresh();
  }, STEP_MS);
  // The second display is only needed further down.
  const near = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      near.disconnect();
      void apiScreen.show(
        { page: "customapi", card: () => feed.card(answer, look) },
        "Card of your own API with invented data",
      );
    },
    { rootMargin: "600px" },
  );
  near.observe(el("api"));
}
