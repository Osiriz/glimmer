/** What a problem report says about this window's display and its connection. */

import { ConnectionFacts } from "../shared/diagnostics/connectionFacts";

/** The record of this window. */
export const connectionFacts = new ConnectionFacts(() => Date.now());
