import { describe, expect, it, vi } from "vitest";
import { BodyTooLargeError, discardBody, readBodyBytes, readJsonBody } from "./http";
import type { FetchResponse } from "./http";

const enc = new TextEncoder();

// A response served through arrayBuffer() only (no stream).
function plain(text: string, headers: Record<string, string> = {}): FetchResponse {
  return {
    ok: true,
    status: 200,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () => Promise.resolve(enc.encode(text).buffer),
  };
}

// A response served as a stream of chunks; `cancel` records an early stop.
function streamed(chunks: (Uint8Array | undefined)[]): { response: FetchResponse; cancel: () => number } {
  let index = 0;
  let cancelled = 0;
  const response: FetchResponse = {
    ...plain(""),
    arrayBuffer: () => Promise.reject(new Error("arrayBuffer() must not be used")),
    body: {
      getReader: () => ({
        read: () => {
          if (index >= chunks.length) return Promise.resolve({ done: true });
          return Promise.resolve({ done: false, value: chunks[index++] });
        },
        cancel: () => {
          cancelled++;
          return Promise.resolve();
        },
      }),
    },
  };
  return { response, cancel: () => cancelled };
}

describe("readBodyBytes", () => {
  it("reads a body without a stream through arrayBuffer()", async () => {
    expect(Buffer.from(await readBodyBytes(plain("abc"), 10)).toString()).toBe("abc");
  });

  it("accepts a body of exactly the limit and refuses one byte more", async () => {
    await expect(readBodyBytes(plain("abcd"), 4)).resolves.toHaveLength(4);
    await expect(readBodyBytes(plain("abcde"), 4)).rejects.toBeInstanceOf(BodyTooLargeError);
  });

  it("refuses a declared content-length above the limit without reading", async () => {
    const response = plain("x", { "content-length": "5" });
    const read = vi.spyOn(response, "arrayBuffer");
    await expect(readBodyBytes(response, 4)).rejects.toBeInstanceOf(BodyTooLargeError);
    expect(read).not.toHaveBeenCalled();
  });

  it("releases the stream of a body whose declared length is above the limit", async () => {
    const { response, cancel } = streamed([enc.encode("x")]);
    const declared: FetchResponse = { ...response, headers: { get: () => "5" } };
    await expect(readBodyBytes(declared, 4)).rejects.toBeInstanceOf(BodyTooLargeError);
    expect(cancel()).toBe(1);
  });

  it("joins the chunks of a streamed body, skipping empty reads", async () => {
    const { response } = streamed([enc.encode("ab"), undefined, enc.encode("cd")]);
    expect(Buffer.from(await readBodyBytes(response, 10)).toString()).toBe("abcd");
  });

  it("cancels a stream as soon as it exceeds the limit", async () => {
    const { response, cancel } = streamed([enc.encode("abc"), enc.encode("def"), enc.encode("ghi")]);
    await expect(readBodyBytes(response, 5)).rejects.toBeInstanceOf(BodyTooLargeError);
    expect(cancel()).toBe(1);
  });

  it("passes a read failure through", async () => {
    const response: FetchResponse = {
      ...plain(""),
      arrayBuffer: () => Promise.reject(new TypeError("terminated")),
    };
    await expect(readBodyBytes(response, 10)).rejects.toBeInstanceOf(TypeError);
  });

  it("still reports the size error when cancelling the stream fails", async () => {
    const { response } = streamed([enc.encode("abcdef")]);
    response.body!.getReader = () => ({
      read: () => Promise.resolve({ done: false, value: enc.encode("abcdef") }),
      cancel: () => Promise.reject(new Error("already closed")),
    });
    await expect(readBodyBytes(response, 3)).rejects.toBeInstanceOf(BodyTooLargeError);
    // The same when the declared length is already too large.
    const declared: FetchResponse = { ...response, headers: { get: () => "5" } };
    await expect(readBodyBytes(declared, 3)).rejects.toBeInstanceOf(BodyTooLargeError);
  });
});

describe("readJsonBody", () => {
  it("parses a JSON body", async () => {
    await expect(readJsonBody(plain('{"a":1}'), 100)).resolves.toEqual({ a: 1 });
  });

  it("throws a SyntaxError for a body that is not JSON", async () => {
    await expect(readJsonBody(plain("<html>"), 100)).rejects.toBeInstanceOf(SyntaxError);
  });

  it("throws BodyTooLargeError for an oversized body", async () => {
    await expect(readJsonBody(plain('{"a":1}'), 3)).rejects.toBeInstanceOf(BodyTooLargeError);
  });
});

describe("readBodyBytes limits and error identity", () => {
  it("accepts a streamed body of exactly the limit", async () => {
    const { response, cancel } = streamed([enc.encode("abc"), enc.encode("de")]);
    expect(Buffer.from(await readBodyBytes(response, 5)).toString()).toBe("abcde");
    expect(cancel()).toBe(0);
  });

  it("names the size error and gives it a message", () => {
    const error = new BodyTooLargeError();
    expect(error.name).toBe("BodyTooLargeError");
    expect(error.message).not.toBe("");
  });
});

describe("discardBody", () => {
  it("cancels the stream of a body that is not read", async () => {
    const { response, cancel } = streamed([enc.encode("x")]);
    await discardBody(response);
    expect(cancel()).toBe(1);
  });

  it("does nothing without a stream and ignores a stream that cannot be cancelled", async () => {
    await expect(discardBody(plain("x"))).resolves.toBeUndefined();
    const locked: FetchResponse = {
      ...plain(""),
      body: {
        getReader: () => {
          throw new TypeError("locked");
        },
      },
    };
    await expect(discardBody(locked)).resolves.toBeUndefined();
  });
});
