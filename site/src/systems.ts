/** "Choose your system": two cards, and the guide of the chosen one unfolds below them. */

import { PixelField } from "./field";
import type { Rgb } from "./field";

/** What the page can do with the lights of the cards. */
export interface SystemLights {
  recolor(primary: Rgb, secondary: Rgb): void;
  /** Lets the lights move or stand still. */
  run(on: boolean): void;
}

/**
 * The lights of a card. They gather around its symbol, as those of the page top around the display.
 * @param card the card
 * @returns the lights
 */
function lightsOf(card: HTMLElement): PixelField {
  const place = document.createElement("span");
  place.className = "field";
  card.prepend(place);
  const symbol = card.querySelector("svg");
  return new PixelField(place, () => {
    const frame = place.getBoundingClientRect();
    const box = symbol?.getBoundingClientRect() ?? frame;
    return {
      x: box.left + box.width / 2 - frame.left,
      y: box.top + box.height / 2 - frame.top,
      radius: box.width * 1.15,
    };
  });
}

/**
 * Bring the cards to life.
 * @param cards the element with the buttons; each names its guide in `aria-controls`
 * @returns the lights of all cards
 */
export function mountSystems(cards: HTMLElement): SystemLights {
  const systems = [...cards.querySelectorAll("button")].flatMap((button) => {
    const guide = document.getElementById(button.getAttribute("aria-controls") ?? "");
    return guide ? [{ button, guide, lights: lightsOf(button) }] : [];
  });
  let current: HTMLElement | null = null;
  let running = true;

  /** Only the chosen card glimmers, and the one under the pointer; before the choice both do. */
  const light = (): void => {
    for (const { button, guide, lights } of systems) {
      lights.run(running && (current === null || current === guide || button.matches(":hover")));
    }
  };

  /**
   * Unfold one guide and fold the other.
   * @param chosen the guide, null folds both
   * @param atOnce without the motion, when the page has to know its new height now
   */
  const open = (chosen: HTMLElement | null, atOnce = false): void => {
    current = chosen;
    for (const { button, guide, lights } of systems) {
      const on = guide === chosen;
      guide.classList.toggle("at-once", atOnce);
      guide.classList.toggle("open", on);
      button.setAttribute("aria-expanded", String(on));
      if (on) lights.wave();
    }
    cards.toggleAttribute("data-chosen", chosen !== null);
    light();
  };

  /**
   * Unfold the guide a link leads into, so that its target can be scrolled to.
   * @param hash the end of the address, with "#"
   * @returns the target, null when it is in no guide
   */
  const openFor = (hash: string): HTMLElement | null => {
    const target = document.getElementById(hash.slice(1));
    const guide = systems.find((system) => system.guide.contains(target))?.guide;
    if (guide && guide !== current) open(guide, true);
    return guide ? target : null;
  };

  for (const { button, guide } of systems) {
    button.addEventListener("click", () => open(guide === current ? null : guide));
    button.addEventListener("pointerenter", light);
    button.addEventListener("pointerleave", light);
  }
  // Before the browser follows the link.
  document.addEventListener("click", (event) => {
    const link = event.target instanceof Element ? event.target.closest("a") : null;
    const hash = link?.getAttribute("href") ?? "";
    if (hash.startsWith("#")) openFor(hash);
  });
  window.addEventListener("hashchange", () => openFor(location.hash)?.scrollIntoView());
  openFor(location.hash)?.scrollIntoView();

  return {
    recolor: (primary, secondary) => {
      for (const { lights } of systems) lights.recolor(primary, secondary);
    },
    run: (on) => {
      running = on;
      light();
    },
  };
}
