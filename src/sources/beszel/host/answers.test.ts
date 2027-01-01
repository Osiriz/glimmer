import { describe, expect, it } from "vitest";
import { SmartRecordSchema, StatsRecordSchema, StatsSchema, SystemRecordSchema, recordsOf } from "./answers";

describe("the records of the hub", () => {
  it("leave out a record that does not match, not the whole page", () => {
    const page = { items: [{ id: "a", name: "NAS" }, { id: "a b" }, "x", { id: "c" }] };
    expect(
      recordsOf(SystemRecordSchema)
        .parse(page)
        .map(({ id }) => id),
    ).toEqual(["a", "c"]);
    expect(recordsOf(SystemRecordSchema).safeParse({ message: "no list" }).success).toBe(false);
  });

  it("have null for what is missing or has another type", () => {
    const system = SystemRecordSchema.parse({
      id: "a",
      name: 5,
      status: "asleep",
      info: { cpu: "12", mp: 3 },
    });
    expect(system).toMatchObject({ name: "", status: "pending", updated: "" });
    expect(system.info).toEqual({ u: null, cpu: null, mp: 3, dp: null, rdn: "", c: null });
    const unread = SystemRecordSchema.parse({ id: "a", info: "none" }).info;
    expect(unread).toEqual({ u: null, cpu: null, mp: null, dp: null, rdn: "", c: null });
    const drive = { name: "/dev/sda", state: "PASSED", temp: 38 };
    expect(SmartRecordSchema.parse(drive)).toEqual(drive);
    const stats = StatsSchema.parse({ cpu: "a lot", la: "x", t: [], g: { 0: { n: "GPU", u: true } } });
    expect(stats).toMatchObject({ cpu: null, la: [], t: {}, efs: {}, g: { 0: { n: "GPU", u: null } } });
  });

  it("read the time PocketBase writes, and refuse values without one", () => {
    const at = StatsRecordSchema.parse({ created: "2026-06-17 09:41:00.123Z", stats: {} }).created;
    expect(at).toBe(Date.UTC(2026, 5, 17, 9, 41, 0, 123));
    expect(StatsRecordSchema.safeParse({ created: "yesterday", stats: {} }).success).toBe(false);
  });
});
