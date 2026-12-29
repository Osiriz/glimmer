/** The one memory of failed handshakes of the app: it lives as long as the window, which is as long as Glimmer runs. */

import { HandshakeGate } from "../shared/display/handshakeGate";

export const handshakeGate = new HandshakeGate();
