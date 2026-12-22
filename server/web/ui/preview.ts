/**
 * The preview card: the picture the server draws, in the bezel of the Windows app, with the size of the display, the
 * state of the connection and the button that loads the picture again. Thin DOM code: what the texts say comes from
 * `view.ts`, the scale from `previewScale.ts` (both tested).
 */

import { t } from "../../../src/shared/i18n/translate";
import { screenModeTitle } from "../../../src/shared/settings";
import type { FormMode } from "../formModes";
import { previewScaleDivisor } from "../previewScale";
import type { PageState } from "../state";
import { byId } from "./dom";

/** The preview card. */
export interface PreviewCard {
  /**
   * Show the state: the size, the title and whether the display is live.
   * @param state the state of the page
   */
  readonly show: (state: PageState) => void;
  /** Load the picture again. */
  readonly reload: () => void;
}

/**
 * Wire the preview card of the shell.
 * @returns the card
 */
export function mountPreview(): PreviewCard {
  const image = byId<HTMLImageElement>("preview");
  const wrapper = byId("preview-wrapper");
  const viewport = byId("screen-viewport");
  let size = { width: 0, height: 0 };

  const layout = (): void => {
    const { width, height } = size;
    if (width === 0) return;
    const divisor = previewScaleDivisor(width, height, window.innerWidth);
    image.style.width = `${width}px`;
    image.style.height = `${height}px`;
    wrapper.style.width = `${width}px`;
    wrapper.style.height = `${height}px`;
    wrapper.style.transformOrigin = "top left";
    wrapper.style.transform = divisor === 1 ? "none" : `scale(${1 / divisor})`;
    viewport.style.width = `${width / divisor}px`;
    viewport.style.height = `${height / divisor}px`;
    // The page makes room for the box: the column of the preview is as wide as the box needs.
    document.documentElement.style.setProperty("--preview-w", `${width / divisor}px`);
  };
  window.addEventListener("resize", layout);
  // Before the first picture the server answers 404: show the black screen, not a broken image.
  image.addEventListener("error", () => {
    image.style.visibility = "hidden";
  });
  image.addEventListener("load", () => {
    image.style.visibility = "visible";
  });

  const reload = (): void => {
    image.src = `preview.png?t=${Date.now()}`;
  };

  return {
    show: (state) => {
      const changed = size.width !== state.display.width || size.height !== state.display.height;
      size = { width: state.display.width, height: state.display.height };
      if (changed) layout();
      const live = state.display.state === "connected";
      viewport.dataset["live"] = String(live);
      byId("live-badge").textContent = t(live ? "connection.live" : "connection.off");
      byId("connected-badge").hidden = !live;
      byId("telemetry-res").textContent = `${size.width}×${size.height}`;
      byId("preview-title").textContent = state.mode === null ? "" : screenModeTitle(state.mode as FormMode);
      byId("preview-url-label").textContent = state.display.target;
      image.alt = t("web.preview");
    },
    reload,
  };
}
