/** What the Media Player form asks of the main process. */

import { cardBridge, invokeSource, sendToSource } from "../../../sourcekit/options/cardBridge";

export const mediaplayer = {
  ...cardBridge("mediaplayer"),
  // Open the template and start listening to the media sessions of Windows.
  start: () => invokeSource("mediaplayer:start"),
  // Turn the playback report on or off (the priority option); on starts listening even while the card is not shown.
  watch: (enabled: boolean) => sendToSource("mediaplayer:watch", enabled),
  // Called when media starts playing (true) or has stopped (false); only while watching.
  onPlaying: (callback: (playing: boolean) => void) =>
    window.cardSources.on("mediaplayer:playing", (playing) => callback(playing === true)),
};
