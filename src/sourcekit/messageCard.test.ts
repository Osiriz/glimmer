import { describe, expect, it } from "vitest";
import { MessageCardSchema, MessageReasonSchema, messageCard } from "./messageCard";

describe("message reasons", () => {
  const REASONS = [
    "no-credential",
    "unauthorized",
    "forbidden",
    "not-found",
    "offline",
    "rate-limited",
    "unresponsive",
    "internal",
    "idle",
    "unsupported",
  ] as const;

  it.each(REASONS)("accepts the reason %s on a message card", (reason) => {
    expect(MessageCardSchema.safeParse(messageCard(reason, "T", "D")).success).toBe(true);
  });

  it("knows exactly these reasons", () => {
    expect(
      MessageCardSchema.safeParse({ kind: "message", reason: "", title: "T", detail: "D" }).success,
    ).toBe(false);
    expect(MessageReasonSchema.options.toSorted()).toEqual([...REASONS].toSorted());
  });
});
