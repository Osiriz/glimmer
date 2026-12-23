/**
 * The worker thread of the Media player source: it listens to the media sessions of Windows through
 * the `@coooookies/windows-smtc-monitor` library (a native N-API module) and reports every change
 * to the main process as a message (see wire.ts). It runs in a worker because the library's calls
 * block the thread they run on, which would freeze Electron's main process.
 *
 * Bundled to `dist/mediaplayerWorker.js` by scripts/build.mjs; the library stays external (a
 * native module cannot be bundled). The decisions are in wire.ts (covered by tests); this file only
 * connects the library's events to them.
 */

import { parentPort } from "node:worker_threads";
import type * as SmtcLibrary from "@coooookies/windows-smtc-monitor";
import type { SMTCMonitor } from "@coooookies/windows-smtc-monitor";
import { toCoverMessage, toFatalMessage, toWireSession } from "./wire";
import type { SessionInfoLike } from "./wire";

/** Start listening; does nothing when the file is not run as a worker. */
function run(): void {
  const port = parentPort;
  if (port === null) return;
  let monitor: SMTCMonitor;
  let current: string;
  try {
    // Loaded here, not with a top-level import: a native module that does not load (missing binary for this
    // architecture, unpacking failed) must end as "fatal", not as a worker error that is restarted forever.
    const library = require("@coooookies/windows-smtc-monitor") as typeof SmtcLibrary;
    monitor = new library.SMTCMonitor();
    current = library.SMTCMonitor.getCurrentMediaSession()?.sourceAppId ?? "";
  } catch (error) {
    port.postMessage(toFatalMessage(error));
    return;
  }

  const sendCover = (info: SessionInfoLike): void => {
    const message = toCoverMessage(info);
    if (message) port.postMessage(message);
  };
  const sendSessions = (): void => {
    port.postMessage({ type: "sessions", current, sessions: monitor.sessions.map(toWireSession) });
  };
  /**
   * Report the cover of a session whose media properties changed, then the sessions.
   * @param appId the session's app id
   */
  const mediaChanged = (appId: string): void => {
    const info = monitor.sessions.find((session) => session.sourceAppId === appId);
    if (info) sendCover(info);
    sendSessions();
  };

  monitor.on("session-added", mediaChanged);
  monitor.on("session-media-changed", mediaChanged);
  monitor.on("session-removed", sendSessions);
  monitor.on("session-playback-changed", sendSessions);
  monitor.on("session-timeline-changed", sendSessions);
  monitor.on("current-session-changed", (appId) => {
    current = appId;
    sendSessions();
  });
  for (const info of monitor.sessions) sendCover(info);
  sendSessions();
}

run();
