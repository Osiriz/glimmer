/** The contract of `SourceEnvironment.fetchFn`: Node's `fetch` on the server, Electron's `net.fetch` in the app. */

import * as assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createServer } from "node:http";
import type { IncomingHttpHeaders, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { isRedirectError } from "../core/http";
import type { FetchLike } from "../core/http";
import type { ContractCase } from "./contract";

/** A request as the test server saw it. */
interface SeenRequest {
  readonly method: string | undefined;
  readonly path: string | undefined;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

/** A local web server whose answers the cases choose by the path. */
export interface ContractServer {
  readonly origin: string;
  readonly seen: SeenRequest[];
  /** Resolves when the client has closed the connection of `/endless`. */
  readonly dropped: Promise<void>;
  close(): Promise<void>;
}

/** What a fetch case gets. */
export interface FetchSubject {
  readonly fetchFn: FetchLike;
  readonly server: ContractServer;
}

/**
 * Start the test server on this computer.
 * @returns the running server
 */
export async function startContractServer(): Promise<ContractServer> {
  const seen: SeenRequest[] = [];
  const events = new EventEmitter();
  const dropped = new Promise<void>((resolve) => {
    events.once("dropped", resolve);
  });
  const answers: Record<string, (response: ServerResponse) => void> = {
    "/json": (response) => {
      response.writeHead(200, { "content-type": "application/json", "x-answer": "yes" });
      response.end('{"text":"grün"}');
    },
    "/broken": (response) => {
      response.writeHead(503).end("{}");
    },
    "/moved": (response) => {
      response.writeHead(302, { location: "/json" }).end();
    },
    // Never answers.
    "/silent": () => undefined,
    // Sends the start of a body and never its end. With a type: without one Chromium waits for more bytes to guess it.
    "/endless": (response) => {
      response.on("close", () => events.emit("dropped"));
      response.writeHead(200, { "content-type": "application/json" }).write("first");
    },
  };
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const { method, url, headers } = request;
      seen.push({ method, path: url, headers, body: Buffer.concat(chunks).toString("utf8") });
      answers[url ?? ""]?.(response);
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    seen,
    dropped,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

const never = (): AbortSignal => new AbortController().signal;

/** What the API clients of the sources rely on. */
export const FETCH_CONTRACT: readonly ContractCase<FetchSubject>[] = [
  {
    name: "hands over the status, a header by its name and the body",
    check: async ({ fetchFn, server }) => {
      const response = await fetchFn(`${server.origin}/json`, { signal: never(), redirect: "error" });
      assert.equal(response.status, 200);
      assert.equal(response.ok, true);
      assert.equal(response.headers.get("X-Answer"), "yes");
      assert.equal(response.headers.get("x-missing"), null);
      assert.equal(Buffer.from(await response.arrayBuffer()).toString("utf8"), '{"text":"grün"}');
    },
  },
  {
    name: "sends the method, the headers and the body",
    check: async ({ fetchFn, server }) => {
      const init = { method: "POST", headers: { "x-api-key": "abc" }, body: '{"a":"ü"}' } as const;
      await fetchFn(`${server.origin}/json`, { ...init, signal: never() });
      const request = server.seen.at(-1);
      assert.equal(request?.method, "POST");
      assert.equal(request?.headers["x-api-key"], "abc");
      assert.equal(request?.body, init.body);
    },
  },
  {
    name: "resolves with an error status instead of rejecting",
    check: async ({ fetchFn, server }) => {
      const response = await fetchFn(`${server.origin}/broken`, { signal: never() });
      assert.equal(response.status, 503);
      assert.equal(response.ok, false);
    },
  },
  {
    name: 'refuses a redirect with redirect: "error" and never asks the new address (a key must not follow it)',
    check: async ({ fetchFn, server }) => {
      const before = server.seen.length;
      // Recognized as a redirect: the Custom API says so instead of "unreachable".
      await assert.rejects(
        fetchFn(`${server.origin}/moved`, { signal: never(), redirect: "error" }),
        (error) => isRedirectError(error),
      );
      assert.deepEqual(
        server.seen.slice(before).map((request) => request.path),
        ["/moved"],
      );
    },
  },
  {
    name: "rejects when it is aborted before the answer",
    check: async ({ fetchFn, server }) => {
      const abort = new AbortController();
      const request = fetchFn(`${server.origin}/silent`, { signal: abort.signal });
      setTimeout(() => abort.abort(), 50);
      await assert.rejects(request);
    },
  },
  {
    name: "rejects when it is aborted while the body arrives",
    check: async ({ fetchFn, server }) => {
      const abort = new AbortController();
      const response = await fetchFn(`${server.origin}/endless`, { signal: abort.signal });
      setTimeout(() => abort.abort(), 50);
      await assert.rejects(response.arrayBuffer());
    },
  },
  {
    name: "hands over a body piece by piece and closes the connection when the rest is not wanted",
    check: async ({ fetchFn, server }) => {
      const response = await fetchFn(`${server.origin}/endless`, { signal: never() });
      const reader = response.body?.getReader();
      assert.ok(reader);
      const { value } = await reader.read();
      assert.equal(Buffer.from(value ?? []).toString("utf8"), "first");
      await reader.cancel();
      await server.dropped;
    },
  },
  {
    name: "rejects when nobody answers",
    check: async ({ fetchFn }) => {
      const gone = await startContractServer();
      await gone.close();
      await assert.rejects(fetchFn(`${gone.origin}/json`, { signal: never() }));
    },
  },
];
