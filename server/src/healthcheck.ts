/**
 * Entry of Docker's HEALTHCHECK (`node dist/healthcheck.mjs`): exit 0 when the server answers `/healthz`,
 * 1 otherwise. The decision is in health/healthProbe.ts and config/env.ts, both tested.
 */

import { parseServerEnv } from "./config/env";
import { probeHealth } from "./health/healthProbe";

const parsed = parseServerEnv(process.env);
const port = parsed.ok ? parsed.config.PORT : 8080;
const address = parsed.ok ? parsed.config.BIND_ADDRESS : undefined;
process.exit((await probeHealth(fetch, port, address)) ? 0 : 1);
