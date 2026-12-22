import type * as Http from "node:http";
import type { Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";

const created: Server[] = [];

// The real server, but with the instances kept so that their settings can be read.
vi.mock("node:http", async (importOriginal) => {
  const actual = await importOriginal<typeof Http>();
  return {
    ...actual,
    createServer: (...args: Parameters<typeof actual.createServer>) => {
      const made = actual.createServer(...args);
      created.push(made);
      return made;
    },
  };
});

const { startHttpServer } = await import("./httpServer");

let running: Awaited<ReturnType<typeof startHttpServer>> | null = null;

afterEach(async () => {
  await running?.close();
  running = null;
  created.length = 0;
});

describe("the listener settings", () => {
  it("gives a request 30 seconds to arrive", async () => {
    running = await startHttpServer(() => undefined, 0, "127.0.0.1");
    expect(created[0]?.requestTimeout).toBe(30_000);
  });

  it("listens on the IPv4 addresses of the container unless told otherwise", async () => {
    running = await startHttpServer(() => undefined, 0);
    expect(created[0]?.address()).toMatchObject({ address: "0.0.0.0" });
  });

  it("leaves no start-up error handler behind, so a later error is not swallowed", async () => {
    running = await startHttpServer(() => undefined, 0, "127.0.0.1");
    expect(created[0]?.listenerCount("error")).toBe(0);
  });
});
