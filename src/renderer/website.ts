/**
 * Website mode: loads a validated URL into the website page (offscreen, at the display's size, D54) and
 * captures its frames for the smart screen display; "Set up page" opens it in a window of the display's
 * size first, to log in or close a cookie banner.
 */

import { isViewOpen } from "./activeView";
import { t } from "../shared/i18n/translate";
import {
  logger,
  previewTitle,
  previewUrlLabel,
  websiteCapture,
  websiteLoadBtn,
  websiteSetupBtn,
  websiteStatus,
  websiteUrlInput,
} from "./elements";
import { drawPreview, frameSize, prepareWebsiteScene, resetPixelDiff, sendChangedFrame } from "./scene";
import { ipcErrorMessage } from "./ipcErrors";
import type { WebsiteScroll } from "../shared/settings";
import { screenModeTitle, WebsiteScrollSchema } from "../shared/settings";
import { saveSettings } from "./settings";
import { sceneState } from "./sceneState";
import { websiteState } from "./websiteState";
import { state } from "./state";
import { viewBridgeFor } from "./viewBridge";
import { describeDuration } from "../shared/diagnostics/duration";
import { bgraToRgba } from "../shared/display/bgra";
import { websiteRetryDelayMs } from "../shared/content/websiteRetry";
import { WebsiteCaptureResultSchema } from "../shared/ipc";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** How long a freshly switched HTML screen may render before it is sent to the device. */
export const VIEW_SETTLE_MS = 1000;

/** How long the display keeps its old picture at most while a card waits for its first data. */
export const CARD_WAIT_MS = 5000;

/** How long a card may take from "painted" until a capture shows it: the signal can be a moment ahead of the picture. */
export const CARD_SETTLE_MS = 150;

let holdTimer: ReturnType<typeof setTimeout> | null = null;

/** The capture that checks the first picture of a card once more. */
let checkTimer: ReturnType<typeof setTimeout> | null = null;

/** The end of the hold that waits for the first painted card, null when none does. */
let cardHoldUntil: number | null = null;

/** The RGBA copy of the last capture, reused while the capture keeps its size. */
let rgbaBuffer: Uint8ClampedArray<ArrayBuffer> | null = null;

/** The next try of a page that could not be loaded. */
let retryTimer: ReturnType<typeof setTimeout> | null = null;

/** The address whose loads fail in a row: how often, since when and the reason in the log. It outlives a mode switch:
 *  the Content Source Switcher comes back to the page again and again, and an unreachable one must not be logged with
 *  every rotation. */
let failing: { readonly href: string; readonly since: number; count: number; reason: string } | null = null;

/** The load that is running: an older one that ends later must not touch the page of the newer one. */
let currentLoad = 0;

/**
 * Keep frames off the device for a moment after a screen switch, so the
 * webpage can render completely first; otherwise the
 * display briefly shows black or only the background colors. When the hold
 * ends, a fresh frame is captured and sent. Calling it again extends the hold.
 * A card says when it is painted: see holdForCard.
 * @param ms how long to hold from now (default VIEW_SETTLE_MS)
 */
export function holdDeviceFrames(ms: number = VIEW_SETTLE_MS): void {
  // A monotonic clock: a wall clock set back would freeze the display for as long as the jump.
  sceneState.holdUntil = Math.max(sceneState.holdUntil, performance.now() + ms);
  if (holdTimer) clearTimeout(holdTimer);
  const release = (): void => {
    const remaining = sceneState.holdUntil - performance.now();
    if (remaining > 0) {
      holdTimer = setTimeout(release, remaining);
      return;
    }
    holdTimer = null;
    // The capture sends its frame, or the one that was captured during the hold. When it is still running (or found
    // nothing yet) the scene is the black placeholder, which is never sent (see renderDiff).
    void captureWebsiteFrame().then(() => {
      if (!sceneState.viewFrameDrawn)
        logger.debug("View not captured yet after the settle time; the frame follows with the capture.");
    });
  };
  holdTimer = setTimeout(release, sceneState.holdUntil - performance.now());
}

/**
 * Keep frames off the device until the first card of a source is painted (cardPainted), so the display goes from the
 * old picture straight to the finished card and never shows an empty one. A source that has nothing to show after
 * CARD_WAIT_MS replaces the old picture anyway: it would pass for the new source.
 */
export function holdForCard(): void {
  endCardHold();
  holdDeviceFrames(CARD_WAIT_MS);
  cardHoldUntil = sceneState.holdUntil;
}

/** Stop waiting for a card, because another card or mode takes over. A hold of somebody else (the hardware test) stays. */
export function endCardHold(): void {
  if (checkTimer) clearTimeout(checkTimer);
  checkTimer = null;
  if (cardHoldUntil !== null && sceneState.holdUntil === cardHoldUntil) {
    if (holdTimer) clearTimeout(holdTimer);
    holdTimer = null;
    sceneState.holdUntil = 0;
  }
  cardHoldUntil = null;
}

/**
 * The card of the shown source was painted: capture and send it. The first one ends the wait of holdForCard after
 * CARD_SETTLE_MS, and is captured once more later: a source that rarely has something new must not leave an
 * unfinished picture on the display.
 * @returns a promise that resolves once the capture ended
 */
export async function cardPainted(): Promise<void> {
  if (cardHoldUntil !== null && sceneState.holdUntil === cardHoldUntil) {
    endCardHold();
    holdDeviceFrames(CARD_SETTLE_MS);
    checkTimer = setTimeout(() => void captureWebsiteFrame(), CARD_SETTLE_MS + VIEW_SETTLE_MS);
  }
  await captureWebsiteFrame();
}

/** A capture ended: send its frame right away. */
function sendCapturedFrame(): void {
  try {
    sendChangedFrame();
  } catch {
    // The frame is still marked as changed: the render loop tries it again and logs the error once.
  }
}

/** Capture the current frame of the active page (the website or a
 *  template view) into the scene canvas and send it to the display.
 *  @returns true when a new frame was drawn */
export async function captureWebsiteFrame(): Promise<boolean> {
  if (!isViewOpen() || !sceneState.canvas || !sceneState.context) return false;
  if (websiteState.captureInProgress) {
    // A card that reports "painted" while the capture before it is still waiting for the view would be
    // lost (cards are not polled): the running capture may end without a frame, so ask for one more.
    websiteState.captureQueued = true;
    return false;
  }

  websiteState.captureInProgress = true;
  const mode = state.screenMode;
  const scene = sceneState.context;
  try {
    const raw = await viewBridgeFor(mode).capture();
    // The mode or the scene changed during the capture: the frame belongs to the old one.
    if (state.screenMode !== mode || sceneState.context !== scene) return false;
    // null: no view / no frame within the retry window (not an error).
    if (raw === null) return false;
    const parsed = WebsiteCaptureResultSchema.safeParse(raw);
    if (!parsed.success) {
      if (!websiteState.captureErrorLogged) {
        websiteState.captureErrorLogged = true;
        logger.error(`Invalid capture result from the main process: ${parsed.error.message}`);
      }
      return false;
    }
    const result = parsed.data;
    if (!result.changed) return false;

    const { w, h } = frameSize(state.currentOrientation);
    const { width: capW, height: capH, data } = result;

    if (data.length !== capW * capH * 4) {
      if (!websiteState.captureErrorLogged) {
        websiteState.captureErrorLogged = true;
        logger.error(`Capture bitmap of ${data.length} bytes does not match ${capW}×${capH}.`);
      }
      return false;
    }

    // Diagnostic: if the captured frame's aspect ratio differs from the target
    // frame, the preview/device image gets distorted (height mismatch). Log it
    // once per URL so we can pinpoint the cause.
    if (!websiteState.sizeMismatchLogged) {
      const capAspect = capW / capH;
      const wantedAspect = w / h;
      if (Math.abs(capAspect - wantedAspect) > 0.01) {
        websiteState.sizeMismatchLogged = true;
        logger.warn(
          `Webview capture ${capW}×${capH} (aspect ratio ${capAspect.toFixed(3)}) instead of ${w}×${h} (${wantedAspect.toFixed(3)}) — height will be distorted.`,
        );
      }
    }

    // The main process hands over raw bitmap bytes (BGRA on Windows,
    // electron#12625). ImageData expects RGBA, so swap the R/B channels into one buffer that is
    // reused for every frame (a new 600 KB array per capture only makes work for the garbage collector).
    if (rgbaBuffer?.length !== data.length) rgbaBuffer = new Uint8ClampedArray(data.length);
    bgraToRgba(data, rgbaBuffer);

    // Draw the native-size bitmap through a scratch canvas so drawImage scales
    // it exactly like the old Image-decode path (no GPU re-upload of a decode).
    let scratch: HTMLCanvasElement | null = websiteState.scratchCanvas;
    if (!scratch) {
      scratch = document.createElement("canvas");
      websiteState.scratchCanvas = scratch;
    }
    if (scratch.width !== capW) scratch.width = capW;
    if (scratch.height !== capH) scratch.height = capH;
    const sctx = scratch.getContext("2d", { willReadFrequently: false })!;
    sctx.putImageData(new ImageData(rgbaBuffer, capW, capH), 0, 0);

    scene.clearRect(0, 0, w, h);
    scene.drawImage(scratch, 0, 0, capW, capH, 0, 0, w, h);
    drawPreview();
    websiteState.captureErrorLogged = false;
    sceneState.frameDirty = true;
    sceneState.viewFrameDrawn = true;
    return true;
  } catch (error) {
    if (!websiteState.captureErrorLogged) {
      websiteState.captureErrorLogged = true;
      logger.error(`Capturing the ${mode} view failed: ${ipcErrorMessage(error)}`);
    }
    return false;
  } finally {
    websiteState.captureInProgress = false;
    if (websiteState.captureQueued) {
      websiteState.captureQueued = false;
      void captureWebsiteFrame();
    } else {
      sendCapturedFrame();
    }
  }
}

/** Parse and validate the website URL input (http/https only).
 *  @returns the parsed URL, or null when invalid (with validity message set) */
export function parseWebsiteUrl(): URL | null {
  websiteUrlInput.setCustomValidity("");
  try {
    const url = new URL(websiteUrlInput.value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      websiteUrlInput.setCustomValidity(t("website.onlyHttp"));
      return null;
    }
    return url;
  } catch {
    websiteUrlInput.setCustomValidity(t("website.enterFullUrl"));
    return null;
  }
}

/** Where the page of an address is scrolled to: the position saved with that address, else the top.
 *  @param url the page's address
 *  @returns the scroll position */
function scrollFor(url: URL): WebsiteScroll {
  const saved = websiteState.scroll;
  return saved?.url === url.href ? { x: saved.x, y: saved.y } : { x: 0, y: 0 };
}

/** Handle the website form submit: validate and load the entered URL.
 *  @param event the submit event (prevented by default) */
export async function loadWebsite(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  const url = parseWebsiteUrl();
  if (!url) {
    websiteUrlInput.reportValidity();
    websiteUrlInput.focus();
    return;
  }
  // The user asks for it: a failure counts, and is logged, from the beginning again.
  failing = null;
  await loadWebsiteUrl(url);
}

/** Do not try the failed page again: another mode, load or the setup window takes over. */
export function cancelWebsiteRetry(): void {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  websiteStatus.textContent = "";
}

/**
 * Tell the user that the page could not be loaded and try it again later (at the start of Windows the network is
 * often not up yet).
 * @param url the address that failed
 * @param error why
 */
function retryLater(url: URL, error: unknown): void {
  if (failing?.href !== url.href) failing = { href: url.href, since: Date.now(), count: 0, reason: "" };
  failing.count++;
  const reason = ipcErrorMessage(error);
  if (reason !== failing.reason) logger.error(`Webpage could not be loaded, trying again: ${reason}`);
  failing.reason = reason;
  websiteStatus.textContent = t("website.loadFailed");
  const typed = websiteUrlInput.value;
  const wait = websiteRetryDelayMs(failing.count);
  const retry = (): void => {
    // The user is typing another address: do not lock the form for the old one.
    if (websiteUrlInput.value === typed) void loadWebsiteUrl(url);
    else retryTimer = setTimeout(retry, wait);
  };
  retryTimer = setTimeout(retry, wait);
}

/** Load a validated website URL into the offscreen website page and start
 *  capturing it for the display. Shared by the form submit and the automatic
 *  startup load. A page that cannot be loaded is tried again until another mode or address takes over.
 *  @param url the validated target URL */
export async function loadWebsiteUrl(url: URL): Promise<void> {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  const load = ++currentLoad;
  // Neither a second load nor a setup while this one runs: both would load into the same page.
  websiteLoadBtn.disabled = true;
  websiteSetupBtn.disabled = true;
  state.screenMode = "website";
  state.activeView = null;
  websiteState.url = url.href;
  holdDeviceFrames();
  prepareWebsiteScene();
  resetPixelDiff();
  try {
    const { x, y } = scrollFor(url);
    await websiteCapture.load(websiteState.url, x, y);
    // The mode was switched while loading; leave the other mode's state alone.
    if (state.screenMode !== "website" || load !== currentLoad) return;
    holdDeviceFrames();
    state.activeView = "website";
    websiteStatus.textContent = "";
    if (failing?.href === url.href) {
      const duration = describeDuration(Date.now() - failing.since);
      logger.notice(`Webpage loads again (failed attempts: ${failing.count}, first one ${duration} ago).`);
    }
    failing = null;
    await sleep(1500);
    if (state.screenMode !== "website") return;
    await captureWebsiteFrame();
    saveSettings();
    previewTitle.textContent = screenModeTitle("website", []);
    previewUrlLabel.textContent = url.host;
    // Only the host: the path and query may carry a token (no URLs in logs, AGENTS.md).
    logger.info(`Webpage loaded: ${url.host}`);
  } catch (error) {
    if (state.screenMode !== "website" || load !== currentLoad) return;
    state.activeView = null;
    websiteCapture.clear();
    retryLater(url, error);
  } finally {
    if (load === currentLoad) {
      websiteLoadBtn.disabled = false;
      websiteSetupBtn.disabled = false;
    }
  }
}

/** Open the page of the URL input in the setup window (the display's size, modal) so the user can log in or
 *  close a cookie banner. When the user closes the window, the page is loaded for the display as it was set
 *  up (the cookies and stored settings of the page carry over). */
export async function setupWebsite(): Promise<void> {
  const url = parseWebsiteUrl();
  if (!url) {
    websiteUrlInput.reportValidity();
    websiteUrlInput.focus();
    return;
  }
  cancelWebsiteRetry();
  websiteSetupBtn.disabled = true;
  websiteLoadBtn.disabled = true;
  // The Content Source Switcher and the Media Player priority wait meanwhile (the caller catches up).
  websiteState.setupOpen = true;
  try {
    const { x, y } = scrollFor(url);
    const left = WebsiteScrollSchema.nullable().safeParse(await websiteCapture.setup(url.href, x, y));
    // Unknown (the window was closed by the app, or the page did not answer): keep the position there was.
    // A known one is saved at once: the load below may fail, or not happen at all when the mode was switched.
    if (left.success && left.data) {
      websiteState.scroll = { url: url.href, ...left.data };
      saveSettings();
    }
  } catch (error) {
    websiteStatus.textContent = t("website.setupFailed");
    logger.error(`Webpage could not be set up: ${ipcErrorMessage(error)}`);
    return;
  } finally {
    websiteState.setupOpen = false;
    websiteSetupBtn.disabled = false;
    websiteLoadBtn.disabled = false;
  }
  // The mode was switched meanwhile (from the tray menu): the setup window was closed with it, and the page
  // is loaded the next time the website is shown.
  if (state.screenMode !== "website") return;
  await loadWebsiteUrl(url);
}
