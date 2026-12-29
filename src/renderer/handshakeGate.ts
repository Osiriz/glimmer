/**
 * The one memory of failed handshakes of the app. It is kept in `sessionStorage`, so it lasts as long as Glimmer runs: it
 * survives a reload of the page (another language, a crashed renderer) and is empty after a restart of the app.
 */

import { HandshakeGate } from "../shared/display/handshakeGate";

const STORAGE_KEY = "glimmer.handshakeGate";

export const handshakeGate = new HandshakeGate({
  load: () => sessionStorage.getItem(STORAGE_KEY),
  save: (text) => sessionStorage.setItem(STORAGE_KEY, text),
});
