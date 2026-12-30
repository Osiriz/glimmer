/**
 * The preview card: the picture the server draws, in the bezel of the Windows app, with the size of the display, the
 * state of the connection and the button that loads the picture again. Thin DOM code: what the texts say comes from
 * `view.ts`, the scale from `previewScale.ts` (both tested).
 */

import { t } from "../../../src/shared/i18n/translate";
import { screenModeTitle } from "../../../src/shared/settings";
import { ownNames } from "../../../src/sources/customapi/ownCards";
import type { PageMode } from "../formModes";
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

/** The time of day over the preview is looked at this often. */
const TIME_CHECK_MS = 1000;

/** Show the time of day over the preview. */
function showTime(): void {
  byId("preview-time").textContent = new Date().toTimeString().slice(0, 5);
}

/**
 * Wire the preview card of the shell.
 * @param onPicture called when a new picture is on the page
 * @returns the card
 */
export function mountPreview(onPicture: () => void): PreviewCard {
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
  image.addEventListener("error", () => loaded("hidden"));
  image.addEventListener("load", () => {
    loaded("visible");
    onPicture();
  });

  // One picture at a time: on a slow connection the next one would cancel the one on its way, and none would arrive.
  let loading = false;
  let again = false;
  const reload = (): void => {
    if (loading) {
      again = true;
      return;
    }
    loading = true;
    image.src = `preview.png?t=${Date.now()}`;
  };
  const loaded = (visibility: "hidden" | "visible"): void => {
    image.style.visibility = visibility;
    loading = false;
    if (!again) return;
    again = false;
    reload();
  };

  showTime();
  setInterval(showTime, TIME_CHECK_MS);

  return {
    show: (state) => {
      const changed = size.width !== state.display.width || size.height !== state.display.height;
      size = { width: state.display.width, height: state.display.height };
      if (changed) layout();
      viewport.toggleAttribute("data-round", state.display.round);
      document.documentElement.toggleAttribute("data-round-display", state.display.round);
      const live = state.display.state === "connected";
      viewport.dataset["live"] = String(live);
      byId("live-badge").textContent = t(live ? "connection.live" : "connection.off");
      byId("connected-badge").hidden = !live;
      byId("telemetry-res").textContent = `${size.width}×${size.height}`;
      const { baud } = state.display;
      byId("telemetry-link").textContent = baud === null ? t("telemetry.usb") : t("telemetry.baud", { baud });
      byId("preview-title").textContent =
        state.mode === null
          ? ""
          : screenModeTitle(state.mode as PageMode, ownNames(state.settings.customapiCards));
      byId("preview-url-label").textContent = state.display.target;
      image.alt = t("web.preview");
    },
    reload,
  };
}
