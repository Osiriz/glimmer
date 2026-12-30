/**
 * The bridge of a card page inside the website: in the app the preload script hands the cards over, here the page around
 * it does, with a message. The page itself is the one of the app, unchanged.
 */

let latest: unknown = null;
let handler: ((card: unknown) => void) | null = null;

window.addEventListener("message", (event: MessageEvent<unknown>) => {
  if (event.origin !== location.origin || event.source !== window.parent) return;
  latest = event.data;
  handler?.(latest);
});
const bridge: TemplateBridge = {
  // A round display is named in the address of the frame; it does not change while the page is open.
  onRound: (callback) => {
    if (new URLSearchParams(location.search).has("round")) callback(true);
  },
  onCard: (callback) => {
    handler = callback;
    if (latest) callback(latest);
    window.parent.postMessage("ready", location.origin);
  },
  rendered: () => {
    if (latest) window.parent.postMessage("rendered", location.origin);
  },
};

Object.defineProperty(window, "templateBridge", { value: bridge });
